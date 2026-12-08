// 유튜브 영상 ID → 영어 자막 조각 [{s,e,t}]
// 자막은 Supadata 무료 API(월 100건)로 받는다. 키는 Netlify 환경변수 SUPADATA_API_KEY.
// 같은 영상은 Netlify CDN에 1년 저장(durable) → 영상 하나당 한 번만 한도를 쓴다. 실패는 저장하지 않는다.
const ok = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: {
  "access-control-allow-origin": "*", "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=3600", "netlify-cdn-cache-control": "public, durable, max-age=31536000" } });
const fail = (msg, status = 502) => new Response(JSON.stringify({ error: msg }), { status, headers: {
  "access-control-allow-origin": "*", "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function supadata(videoId, key, lang) {
  const u = new URL("https://api.supadata.ai/v1/youtube/transcript");
  u.searchParams.set("videoId", videoId);
  if (lang) u.searchParams.set("lang", lang);
  const r = await fetch(u, { headers: { "x-api-key": key } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { status: r.status });
  return j;
}

export default async (req) => {
  const id = new URL(req.url).searchParams.get("v") || "";
  if (!/^[\w-]{11}$/.test(id)) return fail("bad video id", 400);
  const key = process.env.SUPADATA_API_KEY;
  if (!key) return fail("자막 API 키가 아직 설정되지 않았어요", 503);
  try {
    let j = await supadata(id, key, "en");
    const items = Array.isArray(j.content) ? j.content : [];
    if (!items.length) throw new Error("영어 자막이 없어요");
    const segs = items.map(c => ({ s: +(c.offset / 1000).toFixed(2), e: +((c.offset + (c.duration || 0)) / 1000).toFixed(2), t: String(c.text || "").replace(/\s+/g, " ").trim() }))
                      .filter(x => x.t);
    return ok({ lang: j.lang || "en", segs });
  } catch (e) {
    if (e.status === 429 || e.status === 402) return fail("이번 달 무료 자막 한도를 다 썼어요. 유튜브 스크립트를 붙여 넣어 주세요.", 429);
    return fail("자막을 못 받았어요: " + e.message);
  }
};
