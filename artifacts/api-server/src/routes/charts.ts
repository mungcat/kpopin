import { Router, type IRouter } from "express";
import { db, chartsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";

const router: IRouter = Router();

function getWeekKey(): string {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const sunday = new Date(now);
  sunday.setDate(now.getDate() - dayOfWeek);
  sunday.setHours(0, 0, 0, 0);
  const weekNum = Math.floor(sunday.getTime() / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}

function weeklyScore(weeklyLikes: Record<string, number>, weeklyPlays: Record<string, number>, week: string): number {
  return (weeklyLikes[week] ?? 0) * 5 + (weeklyPlays[week] ?? 0);
}

function toPublic(c: typeof chartsTable.$inferSelect) {
  return {
    id: c.id,
    title: c.title,
    artist: c.artist,
    bpm: c.bpm,
    videoId: c.videoId,
    noteCount: c.noteCount,
    keyMode: c.keyMode,
    shareUrl: c.shareUrl,
    publishedAt: Number(c.publishedAt),
    likes: c.likes,
    weeklyLikes: (c.weeklyLikes as Record<string, number>) ?? {},
    plays: c.plays ?? 0,
    weeklyPlays: (c.weeklyPlays as Record<string, number>) ?? {},
  };
}

router.get("/charts", async (_req, res) => {
  try {
    const rows = await db.select().from(chartsTable).orderBy(desc(chartsTable.publishedAt));
    res.json(rows.map(toPublic));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.get("/charts/top", async (_req, res) => {
  try {
    const rows = await db.select().from(chartsTable).orderBy(desc(chartsTable.publishedAt));
    const week = getWeekKey();
    const sorted = rows
      .map(toPublic)
      .sort((a, b) => {
        const aScore = weeklyScore(a.weeklyLikes, a.weeklyPlays, week);
        const bScore = weeklyScore(b.weeklyLikes, b.weeklyPlays, week);
        if (bScore !== aScore) return bScore - aScore;
        return b.publishedAt - a.publishedAt;
      })
      .slice(0, 3);
    res.json(sorted);
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post("/charts", async (req, res) => {
  const { title, artist, bpm, videoId, noteCount, keyMode, shareUrl } = req.body;
  if (!title || !shareUrl) {
    res.status(400).json({ error: "title and shareUrl are required" });
    return;
  }
  try {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const [row] = await db
      .insert(chartsTable)
      .values({
        id,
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
        plays: 0,
        weeklyPlays: {},
      })
      .returning();
    res.status(201).json(toPublic(row));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post("/charts/:id/like", async (req, res) => {
  const { id } = req.params;
  try {
    const [chart] = await db.select().from(chartsTable).where(eq(chartsTable.id, id));
    if (!chart) {
      res.status(404).json({ error: "Chart not found" });
      return;
    }
    const week = getWeekKey();
    const weeklyLikes = (chart.weeklyLikes as Record<string, number>) ?? {};
    weeklyLikes[week] = (weeklyLikes[week] ?? 0) + 1;
    const newLikes = (chart.likes ?? 0) + 1;
    await db
      .update(chartsTable)
      .set({ likes: newLikes, weeklyLikes })
      .where(eq(chartsTable.id, id));
    res.json({ likes: newLikes, weeklyLikes: weeklyLikes[week] });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post("/charts/:id/play", async (req, res) => {
  const { id } = req.params;
  try {
    const [chart] = await db.select().from(chartsTable).where(eq(chartsTable.id, id));
    if (!chart) {
      res.status(404).json({ error: "Chart not found" });
      return;
    }
    const week = getWeekKey();
    const weeklyPlays = (chart.weeklyPlays as Record<string, number>) ?? {};
    weeklyPlays[week] = (weeklyPlays[week] ?? 0) + 1;
    const newPlays = (chart.plays ?? 0) + 1;
    await db
      .update(chartsTable)
      .set({ plays: newPlays, weeklyPlays })
      .where(eq(chartsTable.id, id));
    res.json({ plays: newPlays });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.get("/og-image", async (_req, res) => {
  try {
    const week = getWeekKey();
    const rows = await db.select().from(chartsTable).orderBy(desc(chartsTable.publishedAt));
    const top = rows.map(toPublic).sort((a, b) =>
      weeklyScore(b.weeklyLikes, b.weeklyPlays, week) - weeklyScore(a.weeklyLikes, a.weeklyPlays, week)
    )[0];
    const fallback = "https://img.youtube.com/vi/jN104kieDsY/maxresdefault.jpg";
    const imageUrl = top?.videoId
      ? `https://img.youtube.com/vi/${top.videoId}/maxresdefault.jpg`
      : fallback;
    res.redirect(302, imageUrl);
  } catch {
    res.redirect(302, "https://img.youtube.com/vi/jN104kieDsY/maxresdefault.jpg");
  }
});

router.get("/share", (req, res) => {
  const videoId = String(req.query.v || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20);
  const rawTitle = String(req.query.t || "BMS.tube").slice(0, 100);

  const safeTitle = rawTitle.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
