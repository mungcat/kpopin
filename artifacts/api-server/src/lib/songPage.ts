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
  videoId: string;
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
    videoId: c.videoId ?? "",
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

/** 게임플레이 소개 스크린샷 — 레포 docs/screenshots (커밋 고정 raw URL) */
const GAMEPLAY_SHOT =
  "https://raw.githubusercontent.com/mungcat/kpopin/6c61a3a0fcc6febea5f9db646f3edee07f97f7ef/docs/screenshots/02-gameplay.png";

/**
 * 🔎 검색엔진 Referer → 유입경로 태그 (2026-12-18)
 * 구글 검색으로 곡 페이지에 들어오면 ref 파라미터가 없어 직접 유입으로 잡혔다.
 * → Referer 호스트가 검색엔진이면 그 태그를 플레이/카드 링크에 실어 보낸다.
 */
function searchRefFromReferer(referer: unknown): string {
  try {
    const host = new URL(String(referer ?? "")).hostname.toLowerCase();
    if (/(^|\.)google\.[a-z.]+$/.test(host)) return "google";
    if (host === "bing.com" || host.endsWith(".bing.com")) return "bing";
    if (host === "duckduckgo.com" || host.endsWith(".duckduckgo.com"))
      return "duckduckgo";
    if (host === "search.naver.com") return "naver";
    if (/^search\.yahoo\.[a-z.]+$/.test(host)) return "yahoo";
  } catch {
    /* Referer 없음/파싱 불가 — 직접 유입 */
  }
  return "";
}

/** 다른 곡 썸네일 카드 그리드 — 모바일 2열, 넓은 화면 4열. 카드 전체가 링크(SEO 내부 링크 유지) */
function songCards(rows: ChartSummary[], ref = ""): string {
  const cards = rows
    .map((r) => {
      const label = `${esc(r.artist)} '${esc(r.title)}'`;
      const thumb = r.videoId
        ? `<img src="https://img.youtube.com/vi/${esc(r.videoId)}/hqdefault.jpg" alt="${label} music video thumbnail" loading="lazy" style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#241536" />`
        : `<div style="width:100%;aspect-ratio:16/9;background:#241536;display:flex;align-items:center;justify-content:center;font-size:32px">🎵</div>`;
      return `<a href="/song/${esc(r.id)}${ref ? `?ref=${esc(ref)}` : ""}" style="display:block;background:#1e1230;border:1px solid #33204f;border-radius:16px;overflow:hidden;text-decoration:none;color:#e9e4f5">
            ${thumb}
            <span style="display:block;padding:10px 12px 12px">
              <span style="display:block;font-size:15px;font-weight:800;line-height:1.35">${label}</span>
              <span style="display:block;font-size:12px;color:#c9bfe0;margin-top:4px">rhythm game · ${r.plays.toLocaleString("en-US")} plays</span>
            </span>
          </a>`;
    })
    .join("\n          ");
  return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;text-align:left">
          ${cards}
        </div>`;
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
  if (durationSec) stats.push(`⏱ ${fmtDuration(durationSec)}`);
  if (chart.noteCount) stats.push(`🎵 ${chart.noteCount} notes`);
  if (chart.keyMode) stats.push(`🎹 ${chart.keyMode}-key`);
  if (chart.bpm) stats.push(`${Math.round(chart.bpm)} BPM`);
  if (chart.plays) stats.push(`▶ ${chart.plays.toLocaleString("en-US")} plays`);
  if (chart.likes) stats.push(`♥ ${chart.likes.toLocaleString("en-US")} likes`);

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

  // 유입경로(ref)는 플레이 링크까지 실어 보낸다 (공유 페이지와 같은 규칙).
  // ref 파라미터가 없으면 검색엔진 Referer로 판정한다 (구글 검색 유입 측정, 2026-12-18).
  // 기존 ref 파라미터가 있으면 그걸 우선한다.
  const refRaw =
    cleanId(req.query.ref).slice(0, 32) ||
    searchRefFromReferer(req.headers.referer);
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
  <style>
    * { box-sizing: border-box; }
    body { background:#150a1e; color:#e9e4f5; font-family:system-ui,sans-serif; margin:0; }
    .chip { background:#241536; border:1px solid #3a2658; border-radius:999px; padding:8px 14px; font-size:14px; font-weight:700; }
    .card-grid a:active { transform:scale(.98); }
  </style>
</head>
<body>
  <main style="max-width:720px;margin:0 auto;padding:20px 16px 48px">
    <p style="margin:0 0 14px"><a href="/${refRaw ? `?ref=${refRaw}` : ""}" style="color:#c9bfe0;text-decoration:none;font-weight:800;font-size:17px">K-pop'in 🎮🎶</a></p>

    <!-- 히어로: 뮤비 썸네일 + 플레이 버튼, 전체 클릭 시 플레이 진입 -->
    <a href="${playUrl}" aria-label="Play ${safeTitle} now — free" style="position:relative;display:block;border-radius:20px;overflow:hidden;text-decoration:none;border:1px solid #33204f">
      ${
        chart.videoId
          ? `<img src="https://img.youtube.com/vi/${esc(chart.videoId)}/maxresdefault.jpg" onerror="this.onerror=null;this.src='https://img.youtube.com/vi/${esc(chart.videoId)}/hqdefault.jpg'" alt="${artist ? `${safeArtist} ` : ""}'${safeTitle}' music video thumbnail — play it as a rhythm game on K-pop'in" style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#241536" />`
          : `<img src="${GAMEPLAY_SHOT}" alt="K-pop'in rhythm game gameplay" style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#241536" />`
      }
      <span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">
        <span style="width:84px;height:84px;border-radius:50%;background:rgba(21,10,30,.72);border:2px solid rgba(255,255,255,.85);display:flex;align-items:center;justify-content:center;color:#fff;font-size:34px;padding-left:6px">▶</span>
      </span>
      <span style="position:absolute;left:14px;bottom:14px;background:#ff5fa2;color:#fff;font-weight:900;font-size:15px;padding:9px 16px;border-radius:999px">▶ Play free</span>
    </a>

    <h1 style="font-size:30px;line-height:1.25;margin:20px 0 6px">${artist ? `${safeArtist} '${safeTitle}'` : `'${safeTitle}'`} Rhythm Game</h1>
    <p style="line-height:1.6;color:#c9bfe0;margin:0 0 14px;font-size:16px">
      Play ${artist ? `${safeArtist} '${safeTitle}'` : `'${safeTitle}'`} as a rhythm game, free in your browser.
      The official music video plays while you tap every beat with your fingers — no install, no app store,
      and it works on your phone and desktop.
    </p>
    ${
      stats.length
        ? `<div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px">${stats
            .map((t) => `<span class="chip">${esc(t)}</span>`)
            .join("")}</div>`
        : ""
    }
    <p style="margin:0 0 30px">
      <a href="${playUrl}" style="display:block;background:#ff5fa2;color:#fff;font-weight:900;text-decoration:none;padding:18px 28px;border-radius:16px;font-size:20px;text-align:center">▶ Play ${safeTitle} now — free</a>
    </p>

    <!-- 게임 소개: 실제 플레이 화면 -->
    <section style="display:flex;gap:18px;align-items:center;background:#1e1230;border:1px solid #33204f;border-radius:20px;padding:18px;margin:0 0 8px">
      <img src="${GAMEPLAY_SHOT}" alt="K-pop'in gameplay — notes falling over the music video, tap every beat" loading="lazy" style="width:132px;max-width:38%;border-radius:16px;border:1px solid #33204f;display:block" />
      <div>
        <h2 style="font-size:19px;margin:0 0 8px">How it plays</h2>
        <p style="line-height:1.6;color:#c9bfe0;margin:0;font-size:15px">
          Notes fall in time with the music video — tap the lanes on the beat to build your combo.
          Every chart has its own rankings and weekly leaderboard.
        </p>
        <p style="line-height:1.6;color:#c9bfe0;margin:10px 0 0;font-size:15px">
          설치 없이 브라우저에서 즐기는 케이팝 리듬게임 — 뮤직비디오를 보며 비트를 직접 쳐보세요.
        </p>
      </div>
    </section>
    ${
      related.length
        ? `<h2 style="font-size:20px;margin:30px 0 12px">More ${safeArtist} rhythm game charts</h2>
    <div class="card-grid">${songCards(related, refRaw)}</div>`
        : ""
    }
    ${
      popular.length
        ? `<h2 style="font-size:20px;margin:30px 0 12px">Popular K-pop rhythm game charts</h2>
    <div class="card-grid">${songCards(popular, refRaw)}</div>`
        : ""
    }
    <p style="margin:34px 0 0;text-align:center"><a href="/${refRaw ? `?ref=${refRaw}` : ""}" style="color:#ff5fa2;font-weight:800;font-size:17px">Browse all K-pop songs on K-pop'in →</a></p>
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
