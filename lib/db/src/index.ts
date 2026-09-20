/**
 * 로컬 SQLite 데이터 레이어 (Node.js 24 내장 node:sqlite 사용)
 *
 * - 네이티브 컴파일/외부 서비스 의존성 0개 (Docker·Postgres·Supabase 불필요)
 * - DB 파일 위치: <repo root>/data/bms.db (환경변수 DB_PATH로 재정의 가능)
 */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

/** cwd에서 위로 올라가며 pnpm-workspace.yaml(=repo root)을 찾는다.
 *  esbuild 번들 후에도 import.meta.url이 dist/를 가리키는 문제를 피하기 위함. */
function findRepoRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return start;
}

const repoRoot = findRepoRoot(process.cwd());
export const DB_FILE =
  process.env.DB_PATH && process.env.DB_PATH.trim().length > 0
    ? path.resolve(process.env.DB_PATH)
    : path.join(repoRoot, "data", "bms.db");

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

export const db = new DatabaseSync(DB_FILE);
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA busy_timeout = 5000");

/** charts 테이블 보장 (컬럼 드리프트 없이 한 곳에서 정의) */
export function ensureSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS charts (
      id           TEXT PRIMARY KEY,
      title        TEXT    NOT NULL,
      artist       TEXT    NOT NULL DEFAULT 'Unknown',
      bpm          INTEGER NOT NULL DEFAULT 120,
      video_id     TEXT,
      note_count   INTEGER NOT NULL DEFAULT 0,
      key_mode     INTEGER NOT NULL DEFAULT 5,
      share_url    TEXT    NOT NULL,
      published_at INTEGER NOT NULL,
      likes        INTEGER NOT NULL DEFAULT 0,
      weekly_likes TEXT    NOT NULL DEFAULT '{}',
      plays        INTEGER NOT NULL DEFAULT 0,
      weekly_plays TEXT    NOT NULL DEFAULT '{}'
    );
  `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS charts_published_at_idx ON charts (published_at DESC);`,
  );

  // 좋아요/재생 중복 방지용 (IP+채보+종류+날짜 단위로 하루 1회)
  db.exec(`
        CREATE TABLE IF NOT EXISTS interactions (
          ip       TEXT NOT NULL,
          chart_id TEXT NOT NULL,
          kind     TEXT NOT NULL,
          day      TEXT NOT NULL,
          PRIMARY KEY (ip, chart_id, kind, day)
        );
      `);
}

export interface ChartRow {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  videoId: string | null;
  noteCount: number;
  keyMode: number;
  shareUrl: string;
  publishedAt: number;
  likes: number;
  weeklyLikes: Record<string, number>;
  plays: number;
  weeklyPlays: Record<string, number>;
}

export interface InsertChartInput {
  title: string;
  artist?: string | null;
  bpm?: number | null;
  videoId?: string | null;
  noteCount?: number | null;
  keyMode?: number | null;
  shareUrl: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapRow(r: any): ChartRow {
  const parse = (v: unknown): Record<string, number> => {
    try {
      const parsed = JSON.parse(String(v ?? "{}"));
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, number>)
        : {};
    } catch {
      return {};
    }
  };
  return {
    id: String(r.id),
    title: String(r.title),
    artist: String(r.artist ?? "Unknown"),
    bpm: Number(r.bpm ?? 120),
    videoId: r.video_id == null ? null : String(r.video_id),
    noteCount: Number(r.note_count ?? 0),
    keyMode: Number(r.key_mode ?? 5),
    shareUrl: String(r.share_url),
    publishedAt: Number(r.published_at),
    likes: Number(r.likes ?? 0),
    weeklyLikes: parse(r.weekly_likes),
    plays: Number(r.plays ?? 0),
    weeklyPlays: parse(r.weekly_plays),
  };
}

const SELECT_ALL = `SELECT * FROM charts`;

export function listCharts(): ChartRow[] {
  return (
    db.prepare(`${SELECT_ALL} ORDER BY published_at DESC`).all() as any[]
  ).map(mapRow);
}

export function getChart(id: string): ChartRow | null {
  const row = db.prepare(`${SELECT_ALL} WHERE id = ?`).get(id) as any;
  return row ? mapRow(row) : null;
}

export function countCharts(): { charts: number } {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM charts`).get() as any;
  return { charts: Number(row?.n ?? 0) };
}

export function insertChart(input: InsertChartInput): ChartRow {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  db.prepare(
    `INSERT INTO charts
      (id, title, artist, bpm, video_id, note_count, key_mode, share_url,
       published_at, likes, weekly_likes, plays, weekly_plays)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 0, '{}')`,
  ).run(
    id,
    String(input.title).slice(0, 80),
    String(input.artist || "Unknown").slice(0, 60),
    Number(input.bpm) || 120,
    input.videoId ? String(input.videoId).slice(0, 20) : null,
    Number(input.noteCount) || 0,
    input.keyMode === 5 ? 5 : 7,
    String(input.shareUrl).slice(0, 8000),
    Date.now(),
  );
  const created = getChart(id);
  if (!created) throw new Error("insert failed");
  return created;
}

function bumpWeekly(
  current: Record<string, number>,
  week: string,
): Record<string, number> {
  const next = { ...current };
  next[week] = (next[week] ?? 0) + 1;
  return next;
}

/** 주간 카운터와 누적 카운터를 함께 증가 (likes / plays 공용) */
export function incrementCounter(
  id: string,
  field: "likes" | "plays",
  week: string,
): ChartRow | null {
  const chart = getChart(id);
  if (!chart) return null;

  const isLike = field === "likes";
  const weekly = isLike ? chart.weeklyLikes : chart.weeklyPlays;
  const nextWeekly = bumpWeekly(weekly, week);
  const nextTotal = (isLike ? chart.likes : chart.plays) + 1;

  const weeklyCol = isLike ? "weekly_likes" : "weekly_plays";
  const totalCol = isLike ? "likes" : "plays";

  db.prepare(
    `UPDATE charts SET ${totalCol} = ?, ${weeklyCol} = ? WHERE id = ?`,
  ).run(nextTotal, JSON.stringify(nextWeekly), id);

  return getChart(id);
}

export function getDbMeta(): { file: string; exists: boolean } {
  return { file: DB_FILE, exists: fs.existsSync(DB_FILE) };
}

/* ------------------------------------------------------------------ */
/* 좋아요/재생 중복 방지 (IP + 채보 + 종류 + 날짜 단위로 하루 1회)      */
/* ------------------------------------------------------------------ */

export type InteractionKind = "like" | "play";

/** 오늘 하루 처음 발생한 상호작용이면 true (중복이면 false) */
export function bumpOncePerDay(
  kind: InteractionKind,
  ip: string,
  chartId: string,
  day: string,
): boolean {
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO interactions (ip, chart_id, kind, day) VALUES (?, ?, ?, ?)`,
    )
    .run(ip, chartId, kind, day);
  return Number(info.changes ?? 0) > 0;
}
