import { Router, type IRouter } from "express";
import {
  listCharts,
  getChart,
  insertChart,
  incrementCounter,
  type ChartRow,
} from "@workspace/db";

const router: IRouter = Router();

/** 주차 키: 일요일 시작 기준 (기존 로직과 동일하게 유지) */
function getWeekKey(): string {
  const now = new Date();
  const sunday = new Date(now);
  sunday.setDate(now.getDate() - now.getDay());
  sunday.setHours(0, 0, 0, 0);
  const weekNum = Math.floor(sunday.getTime() / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}

function weeklyScore(
  weeklyLikes: Record<string, number>,
  weeklyPlays: Record<string, number>,
  week: string,
): number {
  return (weeklyLikes[week] ?? 0) * 5 + (weeklyPlays[week] ?? 0);
}

/** DB row → API 응답 (기존 응답 스키마와 100% 동일하게 유지) */
function toPublic(c: ChartRow) {
  return {
    id: c.id,
    title: c.title,
    artist: c.artist,
    bpm: c.bpm,
    videoId: c.videoId,
    noteCount: c.noteCount,
    keyMode: c.keyMode,
    shareUrl: c.shareUrl,
    publishedAt: c.publishedAt,
    likes: c.likes,
    weeklyLikes: c.weeklyLikes,
    plays: c.plays,
    weeklyPlays: c.weeklyPlays,
  };
}

router.get("/charts", (_req, res) => {
  try {
    res.json(listCharts().map(toPublic));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.get("/charts/top", (_req, res) => {
  try {
    const week = getWeekKey();
    const sorted = listCharts()
      .sort((a, b) => {
        const aScore = weeklyScore(a.weeklyLikes, a.weeklyPlays, week);
        const bScore = weeklyScore(b.weeklyLikes, b.weeklyPlays, week);
        if (bScore !== aScore) return bScore - aScore;
        return b.publishedAt - a.publishedAt;
      })
      .slice(0, 3);
    res.json(sorted.map(toPublic));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post("/charts", (req, res) => {
  const { title, artist, bpm, videoId, noteCount, keyMode, shareUrl } = req.body ?? {};
  if (!title || !shareUrl) {
    res.status(400).json({ error: "title and shareUrl are required" });
    return;
  }
  try {
    const row = insertChart({ title, artist, bpm, videoId, noteCount, keyMode, shareUrl });
    res.status(201).json(toPublic(row));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post("/charts/:id/like", (req, res) => {
  try {
    const row = incrementCounter(req.params.id, "likes", getWeekKey());
    if (!row) {
      res.status(404).json({ error: "Chart not found" });
      return;
    }
    res.json({ likes: row.likes, weeklyLikes: row.weeklyLikes[getWeekKey()] ?? 0 });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post("/charts/:id/play", (req, res) => {
  try {
    const row = incrementCounter(req.params.id, "plays", getWeekKey());
    if (!row) {
      res.status(404).json({ error: "Chart not found" });
      return;
    }
    res.json({ plays: row.plays });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.get("/og-image", (_req, res) => {
  const fallback = "https://img.youtube.com/vi/jN104kieDsY/maxresdefault.jpg";
  try {
    const week = getWeekKey();
    const top = listCharts().sort(
      (a, b) =>
        weeklyScore(b.weeklyLikes, b.weeklyPlays, week) -
        weeklyScore(a.weeklyLikes, a.weeklyPlays, week),
    )[0];
    res.redirect(
      302,
      top?.videoId ? `https://img.youtube.com/vi/${top.videoId}/maxresdefault.jpg` : fallback,
    );
  } catch {
    res.redirect(302, fallback);
  }
});

router.get("/share", (req, res) => {
  const videoId = String(req.query.v || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 20);
  const rawTitle = String(req.query.t || "BMS.tube").slice(0, 100);

  const safeTitle = rawTitle
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const thumbnail = videoId
    ? `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`
    : "https://img.youtube.com/vi/dQw4w9WgXcQ/maxresdefault.jpg";
  const description = "BMS.tube에서 유튜브 음악을 5K/7K 리듬게임으로 즐겨보세요!";
  const dest = "/";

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
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="🎶 ${safeTitle} - BMS.tube" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${thumbnail}" />
  <meta http-equiv="refresh" content="0;url=${dest}" />
</head>
<body style="background:#050510;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
  <div style="text-align:center;">
    <p style="font-size:2rem;">🎶</p>
    <p style="color:rgba(255,255,255,0.6);font-size:0.9rem;">BMS.tube로 이동 중...</p>
    <a href="${dest}" style="color:#00f5ff;font-size:0.8rem;">바로 이동하기</a>
  </div>
  <script>window.location.replace("${dest}");</script>
</body>
</html>`);
});

export default router;
