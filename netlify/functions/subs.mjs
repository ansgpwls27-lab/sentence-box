// 유튜브 영상 ID → 영어 자막 조각 [{s,e,t}] (브라우저는 CORS 때문에 유튜브 자막을 직접 못 받는다)
const CLIENTS = [
  { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip" },
  { clientName: "IOS", clientVersion: "20.10.4", deviceModel: "iPhone16,2", ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)" },
  { clientName: "WEB", clientVersion: "2.20250312.04.00", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0 Safari/537.36" },
];
const cors = { "access-control-allow-origin": "*", "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=86400" };
const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });

async function tracks(videoId) {
  let lastErr = "";
  for (const c of CLIENTS) {
    const { ua, ...client } = c;
    try {
      const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": ua },
        body: JSON.stringify({ context: { client: { ...client, hl: "en", gl: "US" } }, videoId }),
      });
      const j = await r.json();
      const list = j?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (list?.length) return { list, title: j?.videoDetails?.title || "" };
      lastErr = j?.playabilityStatus?.reason || j?.playabilityStatus?.status || "no captions";
    } catch (e) { lastErr = String(e) }
  }
  throw new Error(lastErr);
}

export async function fetchSubs(videoId) {
  const { list, title } = await tracks(videoId);
  const en = list.filter(t => /^en/.test(t.languageCode));
  // 사람이 단 영어 자막 → 자동 영어 자막 → 아무 자막을 영어로 자동 번역
  const pick = en.find(t => t.kind !== "asr") || en.find(t => t.kind === "asr");
  let url = pick ? pick.baseUrl : list[0].baseUrl + "&tlang=en";
  url = url.replace(/&fmt=[^&]*/, "") + "&fmt=json3";
  const r = await fetch(url, { headers: { "user-agent": CLIENTS[0].ua } });
  const txt = await r.text();
  if (!txt) throw new Error("empty caption response");
  const events = JSON.parse(txt).events || [];
  const segs = [];
  for (const e of events) {
    const t = (e.segs || []).map(s => s.utf8 || "").join("").replace(/\n/g, " ").trim();
    if (!t) continue;
    const s = e.tStartMs / 1000, d = (e.dDurationMs || 0) / 1000;
    segs.push({ s: +s.toFixed(2), e: +(s + d).toFixed(2), t });
  }
  return { title, kind: pick ? (pick.kind === "asr" ? "auto" : "manual") : "translated", segs };
}

export default async (req) => {
  const id = new URL(req.url).searchParams.get("v") || "";
  if (!/^[\w-]{11}$/.test(id)) return reply({ error: "bad video id" }, 400);
  try { return reply(await fetchSubs(id)) }
  catch (e) { return reply({ error: "자막을 못 받았어요: " + e.message }, 502) }
};
