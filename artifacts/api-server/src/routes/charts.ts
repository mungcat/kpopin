import { Router, type IRouter } from "express";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";

const router: IRouter = Router();
const CHARTS_FILE = join(process.cwd(), "data", "charts.json");

interface PublishedChart {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  videoId: string | null;
  noteCount: number;
  keyMode: 5 | 7;
  shareUrl: string;
  publishedAt: number;
  likes: number;
  weeklyLikes: Record<string, number>;
}

function getWeekKey(): string {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const sunday = new Date(now);
  sunday.setDate(now.getDate() - dayOfWeek);
  sunday.setHours(0, 0, 0, 0);
  const weekNum = Math.floor(sunday.getTime() / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}

function loadCharts(): PublishedChart[] {
  try {
    if (existsSync(CHARTS_FILE)) {
      const raw = JSON.parse(readFileSync(CHARTS_FILE, "utf-8")) as PublishedChart[];
      return raw.map((c) => ({
        ...c,
        likes: c.likes ?? 0,
        weeklyLikes: c.weeklyLikes ?? {},
      }));
    }
  } catch {}
  return [];
}

function saveCharts(charts: PublishedChart[]): void {
  try {
    const dir = dirname(CHARTS_FILE);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(CHARTS_FILE, JSON.stringify(charts, null, 2), "utf-8");
  } catch {}
}

let charts: PublishedChart[] = loadCharts();

router.get("/charts", (_req, res) => {
  res.json(charts.slice().reverse());
});

router.get("/charts/top", (_req, res) => {
  const week = getWeekKey();
  const sorted = charts
    .slice()
    .sort((a, b) => {
      const aLikes = a.weeklyLikes[week] ?? 0;
      const bLikes = b.weeklyLikes[week] ?? 0;
      if (bLikes !== aLikes) return bLikes - aLikes;
      return b.publishedAt - a.publishedAt;
    })
    .slice(0, 3);
  res.json(sorted);
});

router.post("/charts", (req, res) => {
  const { title, artist, bpm, videoId, noteCount, keyMode, shareUrl } = req.body;
  if (!title || !shareUrl) {
    res.status(400).json({ error: "title and shareUrl are required" });
    return;
  }
  const chart: PublishedChart = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: String(title).slice(0, 80),
    artist: String(artist || "Unknown").slice(0, 60),
    bpm: Number(bpm) || 120,
    videoId: videoId ? String(videoId).slice(0, 20) : null,
    noteCount: Number(noteCount) || 0,
    keyMode: keyMode === 5 ? 5 : 7,
    shareUrl: String(shareUrl).slice(0, 8000),
    publishedAt: Date.now(),
    likes: 0,
    weeklyLikes: {},
  };
  charts.push(chart);
  saveCharts(charts);
  res.status(201).json(chart);
});

router.post("/charts/:id/like", (req, res) => {
  const { id } = req.params;
  const chart = charts.find((c) => c.id === id);
  if (!chart) {
    res.status(404).json({ error: "Chart not found" });
    return;
  }
  const week = getWeekKey();
  chart.likes = (chart.likes ?? 0) + 1;
  chart.weeklyLikes = chart.weeklyLikes ?? {};
  chart.weeklyLikes[week] = (chart.weeklyLikes[week] ?? 0) + 1;
  saveCharts(charts);
  res.json({ likes: chart.likes, weeklyLikes: chart.weeklyLikes[week] });
});

router.get("/og-image", (_req, res) => {
  const week = getWeekKey();
  const top = charts.slice().sort((a, b) => {
    return (b.weeklyLikes[week] ?? 0) - (a.weeklyLikes[week] ?? 0);
  })[0];
  const fallback = "https://img.youtube.com/vi/jN104kieDsY/maxresdefault.jpg";
  const imageUrl = top?.videoId
    ? `https://img.youtube.com/vi/${top.videoId}/maxresdefault.jpg`
    : fallback;
  res.redirect(302, imageUrl);
});

router.get("/share", (req, res) => {
  const videoId = String(req.query.v || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20);
  const rawTitle = String(req.query.t || "BMS.tube").slice(0, 100);
  const backUrl = String(req.query.back || `/?v=${videoId}`);

  const safeTitle = rawTitle.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const thumbnail = videoId
    ? `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`
    : "https://img.youtube.com/vi/dQw4w9WgXcQ/maxresdefault.jpg";
  const description = "BMS.tube에서 유튜브 음악을 5K/7K 리듬게임으로 즐겨보세요!";
  const safeBack = backUrl.startsWith("http") ? backUrl : `/?v=${videoId}`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>🎶 ${safeTitle} - BMS.tube</title>
  <meta name="description" content="${description}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="BMS.tube" />
  <meta property="og:title" content="🎶 ${safeTitle} - BMS.tube" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${thumbnail}" />
  <meta property="og:image:width" content="1280" />
  <meta property="og:image:height" content="720" />
  <meta property="og:url" content="${safeBack}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="🎶 ${safeTitle} - BMS.tube" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${thumbnail}" />
  <meta http-equiv="refresh" content="0;url=${safeBack}" />
</head>
<body style="background:#050510;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <div style="text-align:center;">
    <p style="font-size:2rem;">🎶</p>
    <p style="color:rgba(255,255,255,0.6);font-size:0.9rem;">BMS.tube로 이동 중...</p>
    <a href="${safeBack}" style="color:#00f5ff;font-size:0.8rem;">바로 이동하기</a>
  </div>
  <script>window.location.replace("${safeBack}");</script>
</body>
</html>`);
});

export default router;
