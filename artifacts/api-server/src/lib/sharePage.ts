import type { Request, Response } from "express";
import { getChart, type ChartRow } from "@workspace/db";
import { pickLang, msg } from "../i18n";

/**
 * 🔗 공유 페이지 — 그 곡의 OG 태그 + **그 곡 플레이로 직행** (2026-11-10 종호님)
 *
 * · `GET /s/<채보id>` (신규·짧은 링크) 와 `GET /api/share?c=<채보id>` (구 링크) 둘 다 이 함수를 쓴다.
 * · 크롤러(텔레그램·디스코드 등)에게는 **그 곡의** 제목·설명·썸네일(유튜브 썸네일)을 보여주고,
 *   사람에게는 JS 로 `/?json=/api/charts/<id>/chart` 로 보내 **바로 그 곡 플레이**를 시작시킨다.
 *
 * 🚨 `<meta http-equiv="refresh">` 를 **쓰지 말 것** — 크롤러가 그 리다이렉트를 따라가서
 *    index.html 의 OG(일반 K-pop'in 문구 + 엉뚱한 썸네일)를 읽어버린다(2026-11-10 실측 제보:
 *    코르티스 릴레이댄스 썸네일이 떴다). 리다이렉트는 **JS 로만** 한다(크롤러는 JS 를 실행하지 않는다).
 */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const FALLBACK_THUMB = "https://img.youtube.com/vi/dQw4w9WgXcQ/maxresdefault.jpg";

export function sharePageHandler(req: Request, res: Response): void {
  const rawId = String(req.params?.id ?? req.query.c ?? "");
  const chartId = rawId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60);
  let chart: ChartRow | null = null;
  if (chartId) {
    try {
      chart = getChart(chartId);
    } catch {
      chart = null;
    }
  }
  const qVideoId = String(req.query.v ?? "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 20);
  const videoId = String(chart?.videoId || qVideoId || "").trim();
  const song = String(chart?.title || req.query.t || "K-pop'in").slice(0, 100).trim();
  const artist = String(chart?.artist || "").trim();

  const safeSong = esc(song);
  const safeArtist = esc(artist);
  // 🇬🇧 공유 문구는 영어 고정 — 타깃이 해외 케이팝 팬이다 ("누구의 무슨곡, 너도 플레이 해봐!")
  const ogTitle = artist
    ? `Play ${safeArtist} '${safeSong}' — your turn!`
    : `Play '${safeSong}' — your turn!`;
  const shareText = artist
    ? `I played ${artist} '${song}' on K-pop'in 🎮 Your turn — tap the rhythm!`
    : `I played '${song}' on K-pop'in 🎮 Your turn — tap the rhythm!`;
  const description =
    "A browser rhythm game you play with your fingers. Paste any YouTube MV and the chart builds itself in ~2 minutes — free, no install, works on your phone.";
  const thumbnail = videoId
    ? `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`
    : FALLBACK_THUMB;

  // 🎯 도착지 = 그 곡 채보의 **바로 재생**(앱이 `?json=` 을 읽어 자동 시작). 채보가 없으면 홈.
  // 🛣 유입경로(2026-12-05) — 공유 링크로 들어온 사람을 세려고 `ref` 를 **도착지까지 그대로 실어 보낸다**.
  //    (여기서 떨어뜨리면 `/s/<id>` 로 온 유입이 전부 'direct' 로 잡힌다)
  const refRaw = String(req.query.ref ?? "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 32);
  const base = chartId && chart ? `/?json=/api/charts/${chartId}/chart` : "/";
  const dest = refRaw ? `${base}${base.includes("?") ? "&" : "?"}ref=${refRaw}` : base;
  const lang = pickLang(req);

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.send(`<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>🎶 ${ogTitle}</title>
  <meta name="description" content="${esc(shareText)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="K-pop'in" />
  <meta property="og:title" content="🎶 ${ogTitle}" />
  <meta property="og:description" content="${esc(shareText)}" />
  <meta property="og:image" content="${thumbnail}" />
  <meta property="og:image:secure_url" content="${thumbnail}" />
  <meta property="og:image:width" content="1280" />
  <meta property="og:image:height" content="720" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="🎶 ${ogTitle}" />
  <meta name="twitter:description" content="${esc(shareText)}" />
  <meta name="twitter:image" content="${thumbnail}" />
</head>
<body style="background:#150a1e;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <div style="text-align:center;padding:0 24px;">
    <p style="font-size:2.2rem;margin:0 0 6px;">🎶</p>
    <p style="font-weight:800;font-size:1.05rem;margin:0 0 4px;">${ogTitle}</p>
    <p style="color:rgba(255,255,255,0.55);font-size:0.85rem;margin:0 0 18px;">${esc(msg(lang, "K-pop'in으로 이동 중...", "Taking you to K-pop'in..."))}</p>
    <a href="${dest}" style="display:inline-block;background:linear-gradient(90deg,#ff5fa2,#a855f7);color:#fff;font-weight:900;text-decoration:none;padding:14px 22px;border-radius:14px;">▶ ${esc(msg(lang, "바로 플레이", "Play now"))}</a>
  </div>
  <script>setTimeout(function(){window.location.replace(${JSON.stringify(dest)});},120);</script>
</body>
</html>`);
}
