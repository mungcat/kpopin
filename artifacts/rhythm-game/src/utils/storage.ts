import type { ChartNote } from "../store/gameStore";

const PREFIX = "keybeat_";

function key(k: string) {
  return PREFIX + k;
}

function read<T>(k: string): T | null {
  try {
    const raw = localStorage.getItem(key(k));
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function write(k: string, value: unknown): void {
  try {
    localStorage.setItem(key(k), JSON.stringify(value));
  } catch {}
}

function remove(k: string): void {
  try {
    localStorage.removeItem(key(k));
  } catch {}
}

export function saveChart(songId: string, chart: ChartNote[]): void {
  write(`chart_${songId}`, chart);
}

export function loadChart(songId: string): ChartNote[] | null {
  const data = read<ChartNote[]>(`chart_${songId}`);
  if (!Array.isArray(data) || data.length === 0) return null;
  return data;
}

export function saveChartJson(songId: string, json: string): void {
  try {
    localStorage.setItem(PREFIX + `chartraw_${songId}`, json);
  } catch {}
}

export function loadChartJson(songId: string): string | null {
  try {
    return localStorage.getItem(PREFIX + `chartraw_${songId}`);
  } catch {
    return null;
  }
}

export function deleteChart(songId: string): void {
  remove(`chart_${songId}`);
}

export function saveHighScore(songId: string, score: number): void {
  const current = loadHighScore(songId);
  if (score > current) {
    write(`hs_${songId}`, score);
  }
}

export function loadHighScore(songId: string): number {
  return read<number>(`hs_${songId}`) ?? 0;
}

export function saveEditorDraft(chart: ChartNote[]): void {
  write("editor_draft", chart);
}

export function loadEditorDraft(): ChartNote[] | null {
  const data = read<ChartNote[]>("editor_draft");
  if (!Array.isArray(data) || data.length === 0) return null;
  return data;
}

export function clearEditorDraft(): void {
  remove("editor_draft");
}

export function getSongId(videoId: string | null): string {
  return videoId ?? "demo";
}

export interface StorageAdapter {
  getChart(songId: string): Promise<ChartNote[] | null>;
  saveChart(songId: string, chart: ChartNote[]): Promise<void>;
  getHighScore(songId: string): Promise<number>;
  saveHighScore(songId: string, score: number): Promise<void>;
}

export const localStorageAdapter: StorageAdapter = {
  async getChart(songId) {
    return loadChart(songId);
  },
  async saveChart(songId, chart) {
    saveChart(songId, chart);
  },
  async getHighScore(songId) {
    return loadHighScore(songId);
  },
  async saveHighScore(songId, score) {
    saveHighScore(songId, score);
  },
};
