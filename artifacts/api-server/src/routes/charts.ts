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
}

function loadCharts(): PublishedChart[] {
  try {
    if (existsSync(CHARTS_FILE)) {
      return JSON.parse(readFileSync(CHARTS_FILE, "utf-8"));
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
  };
  charts.push(chart);
  saveCharts(charts);
  res.status(201).json(chart);
});

export default router;
