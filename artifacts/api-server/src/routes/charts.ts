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

export default router;
