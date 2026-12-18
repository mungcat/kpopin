import type { Request, Response } from "express";
import { getChart, listCharts, type ChartRow } from "@workspace/db";

/**
 * 🔎 곡별 검색 페이지 — `GET /song/<채보id>` (2026-12-18)
 *
 * 배경: 차트가 쿼리 딥링크(`?json=/api/charts/<id>/chart`)뿐이라
 * "ILLIT Magnetic rhythm game" 같은 곡별 검색에 걸릴 주소·제목이 없었다.
 * → 곡마다 전용 URL + 곡명 제목/설명/본문을 서버에서 내려줘 롱테일 검색을 잡는다.
 *
 * · URL은 `/song/<id>` 단순형 (슬러그 없음 — 파싱 견고성 우선, 검색어는 title/본문이 담당)
 * · 자동 리다이렉트는 하지 않는다 (크롤러가 리다이렉트로 처리하면 색인이 안 된다).
 *   대신 큰 플레이 버튼이 기존 딥링크로 바로 그 곡 플레이에 진입시킨다.
 * · 없는 id는 404 + 홈 링크.
 * · 캐시는 index.html/share 페이지와 동일하게 no-store (2026-12-16 빈 화면 버그 교훈).
 */

const ORIGIN = "https://kpopin.fly.dev";

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const cleanId = (raw: unknown) =>
  String(raw ?? "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 60);

interface ChartSummary {
  id: string;
  title: string;
  artist: string;
  plays: number;
  publishedAt: number;
  updatedAt: number;
}

/**
 * 전체 차트 요약 캐시 — listCharts()는 채보 본문까지 들고 오므로
 * 곡 페이지/사이트맵 요청마다 부르지 않고 5분 캐시한다.
 */
let summaryCache: { at: number; rows: ChartSummary[] } | null = null;

function chartSummaries(): ChartSummary[] {
  const now = Date.now();
  if (summaryCache && now - summaryCache.at < 5 * 60 * 1000) {
    return summaryCache.rows;
  }
  const rows = listCharts().map((c) => ({
    id: c.id,
    title: c.title,
    artist: c.artist,
    plays: c.plays ?? 0,
    publishedAt: c.publishedAt ?? 0,
    updatedAt: c.updatedAt ?? 0,
  }));
  summaryCache = { at: now, rows };
  return rows;
}

/** 채보 길이(초) — 마지막 노트 끝 시각 (routes/charts.ts와 같은 기준) */
function chartDurationSec(c: ChartRow): number | null {
  try {
    if (!c.chartData) return null;
    const j = JSON.parse(c.chartData) as {
      notes?: { time?: number; duration?: number }[];
    };
    let max: number | null = null;
    for (const n of j.notes ?? []) {
      const end = (Number(n.time) || 0) + (Number(n.duration) || 0);
      if (max === null || end > max) max = end;
    }
    return max === null ? null : Math.round(max);
  } catch {
    return null;
  }
}

const fmtDuration = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

function songLinks(rows: ChartSummary[]): string {
  return rows
    .map(
      (r) =>
        `<li><a href="/song/${esc(r.id)}" style="color:#ff5fa2">${esc(r.artist)} '${esc(r.title)}' rhythm game</a></li>`,
    )
    .join("\n          ");
}

export function songPageHandler(req: Request, res: Response): void {
  const chartId = cleanId(req.params?.id);
  let chart: ChartRow | null = null;
  if (chartId) {
    try {
      chart = getChart(chartId);
    } catch {
      chart = null;
    }
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, max-age=0",
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  if (!chart) {
    res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Song not found | K-pop'in</title>
  <meta name="robots" content="noindex" />
</head>
<body style="background:#150a1e;color:#e9e4f5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100dvh;margin:0;text-align:center;padding:24px;box-sizing:border-box">
  <main>
    <h1 style="font-size:24px">This song chart was not found</h1>
    <p style="color:#c9bfe0">It may have been removed. Browse hundreds of other K-pop rhythm game charts instead.</p>
    <p><a href="/" style="color:#ff5fa2;font-weight:800">Play K-pop'in — free in your browser</a></p>
  </main>
</body>
</html>`);
    return;
  }

  const artist = String(chart.artist || "").trim();
  const title = String(chart.title || "").trim();
  const safeArtist = esc(artist);
  const safeTitle = esc(title);
  const pageTitle = artist
    ? `${safeArtist} '${safeTitle}' Rhythm Game — Play Free in Your Browser | K-pop'in`
    : `'${safeTitle}' Rhythm Game — Play Free in Your Browser | K-pop'in`;
  const description = artist
    ? `Play ${artist} '${title}' as a rhythm game, free in your browser. Tap every beat while the official music video plays — no install, no app store, works on your phone.`
    : `Play '${title}' as a rhythm game, free in your browser. Tap every beat while the official music video plays — no install, no app store, works on your phone.`;
  const canonical = `${ORIGIN}/song/${chart.id}`;
  const thumbnail = chart.videoId
    ? `https://img.youtube.com/vi/${esc(chart.videoId)}/maxresdefault.jpg`
    : `${ORIGIN}/api/og-image`;

  const durationSec = chartDurationSec(chart);
  const stats: string[] = [];
  if (durationSec) stats.push(`Chart length ${fmtDuration(durationSec)}`);
  if (chart.noteCount) stats.push(`${chart.noteCount} notes`);
  if (chart.keyMode) stats.push(`${chart.keyMode}-key lanes`);
  if (chart.bpm) stats.push(`${Math.round(chart.bpm)} BPM`);
  if (chart.plays) stats.push(`${chart.plays.toLocaleString("en-US")} plays`);
  if (chart.likes) stats.push(`${chart.likes.toLocaleString("en-US")} likes`);

  // 내부 링크 — 같은 아티스트 다른 곡 + 인기곡 (크롤 경로 + 탐색)
  let related: ChartSummary[] = [];
  let popular: ChartSummary[] = [];
  try {
    const rows = chartSummaries().filter((r) => r.id !== chart.id);
    const byPlays = (a: ChartSummary, b: ChartSummary) => b.plays - a.plays;
    related = rows
      .filter((r) => artist && r.artist === artist)
      .sort(byPlays)
      .slice(0, 4);
    const shown = new Set(related.map((r) => r.id));
    popular = rows
      .filter((r) => !shown.has(r.id))
      .sort(byPlays)
      .slice(0, 4);
  } catch {
    related = [];
    popular = [];
  }

  // 유입경로(ref)는 플레이 링크까지 실어 보낸다 (공유 페이지와 같은 규칙)
  const refRaw = cleanId(req.query.ref).slice(0, 32);
  const playUrl = `/?json=/api/charts/${chart.id}/chart${refRaw ? `&ref=${refRaw}` : ""}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VideoGame",
    name: artist ? `${artist} '${title}' — K-pop'in` : `${title} — K-pop'in`,
    url: canonical,
    description,
    genre: ["Rhythm", "Music"],
    gamePlatform: "Web browser",
    applicationCategory: "Game",
    operatingSystem: "Any (web browser)",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#150a1e" />
  <title>${pageTitle}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="K-pop'in" />
  <meta property="og:title" content="${pageTitle}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="${thumbnail}" />
  <meta property="og:image:width" content="1280" />
  <meta property="og:image:height" content="720" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${pageTitle}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${thumbnail}" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body style="background:#150a1e;color:#e9e4f5;font-family:system-ui,sans-serif;margin:0">
  <main style="max-width:640px;margin:0 auto;padding:40px 24px;text-align:center;box-sizing:border-box">
    <p style="margin:0 0 8px"><a href="/" style="color:#c9bfe0;text-decoration:none;font-weight:800">K-pop'in 🎮🎶</a></p>
    <h1 style="font-size:28px;line-height:1.3;margin:0 0 12px">${artist ? `${safeArtist} '${safeTitle}'` : `'${safeTitle}'`} Rhythm Game</h1>
    <p style="line-height:1.6;color:#c9bfe0;margin:0 0 12px">
      Play ${artist ? `${safeArtist} '${safeTitle}'` : `'${safeTitle}'`} as a rhythm game, free in your browser.
      The official music video plays while you tap every beat with your fingers — no install, no app store,
      and it works on your phone and desktop.
    </p>
    ${stats.length ? `<p style="line-height:1.6;color:#c9bfe0;margin:0 0 20px">${esc(stats.join(" · "))}</p>` : ""}
    <p style="margin:0 0 28px">
      <a href="${playUrl}" style="display:inline-block;background:linear-gradient(90deg,#ff5fa2,#a855f7);color:#fff;font-weight:900;text-decoration:none;padding:16px 28px;border-radius:14px;font-size:18px">▶ Play ${safeTitle} now — free</a>
    </p>
    <p style="line-height:1.6;color:#c9bfe0;margin:0 0 12px">
      Every chart on K-pop'in has its own rankings and weekly leaderboard.
      설치 없이 브라우저에서 즐기는 케이팝 리듬게임 — 뮤직비디오를 보며 비트를 직접 쳐보세요.
    </p>
    ${
      related.length
        ? `<h2 style="font-size:18px;margin:28px 0 8px">More ${safeArtist} rhythm game charts</h2>
    <ul style="list-style:none;padding:0;margin:0;line-height:2">
          ${songLinks(related)}
    </ul>`
        : ""
    }
    ${
      popular.length
        ? `<h2 style="font-size:18px;margin:28px 0 8px">Popular K-pop rhythm game charts</h2>
    <ul style="list-style:none;padding:0;margin:0;line-height:2">
          ${songLinks(popular)}
    </ul>`
        : ""
    }
    <p style="margin:32px 0 0"><a href="/" style="color:#ff5fa2;font-weight:800">Browse all K-pop songs on K-pop'in</a></p>
  </main>
</body>
</html>`);
}

/**
 * 🗺️ 동적 사이트맵 — 홈 + 발행된 전체 차트의 /song/<id> (2026-12-18)
 * 정적 public/sitemap.xml(홈만)을 대체한다. app.ts에서 정적 서빙보다 먼저 등록할 것.
 */
export function sitemapHandler(_req: Request, res: Response): void {
  let rows: ChartSummary[] = [];
  try {
    rows = chartSummaries();
  } catch {
    rows = [];
  }
  const lastmod = (ms: number) =>
    ms > 0 ? new Date(ms).toISOString().slice(0, 10) : null;
  const urls = [
    `  <url>\n    <loc>${ORIGIN}/</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...rows.map((r) => {
      const lm = lastmod(Math.max(r.publishedAt, r.updatedAt));
      return `  <url>\n    <loc>${ORIGIN}/song/${esc(r.id)}</loc>${lm ? `\n    <lastmod>${lm}</lastmod>` : ""}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`;
    }),
  ];
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
  );
}
