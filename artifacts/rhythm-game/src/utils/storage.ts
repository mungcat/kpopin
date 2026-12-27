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

/**
 * 🎹 같은 영상의 5K/7K 편집 초안은 분리한다 (2026-12-28 7키 시범운영).
 * 5K는 기존 키를 그대로 써서 이전 초안을 잃지 않고, 7K만 새 키를 쓴다.
 */
export function editDraftKey(videoId: string, keyMode: 5 | 7): string {
  return keyMode === 7 ? `${videoId}_7k_draft` : `${videoId}_draft`;
}
export function editStateId(videoId: string, keyMode: 5 | 7): string {
  return keyMode === 7 ? `${videoId}_7k` : videoId;
}

export function deleteChart(songId: string): void {
  remove(`chart_${songId}`);
}

/** 편집 진입 시의 '원본' 채보 JSON — '원본으로 초기화'와 덮어쓰기 방지에 쓴다 */
export function saveEditSource(songId: string, json: string): void {
  write(`editsrc_${songId}`, json);
}

export function loadEditSource(songId: string): string | null {
  return read<string>(`editsrc_${songId}`);
}

/** 이번 세션에서 '이전 편집본을 이어서 열었음' 표시 (안내 배너용) */
export function markEditResumed(songId: string): void {
  try {
    sessionStorage.setItem(key(`resumed_${songId}`), "1");
  } catch {}
}

export function isEditResumed(songId: string): boolean {
  try {
    return sessionStorage.getItem(key(`resumed_${songId}`)) === "1";
  } catch {
    return false;
  }
}

export function clearEditResumed(songId: string): void {
  try {
    sessionStorage.removeItem(key(`resumed_${songId}`));
  } catch {}
}

/**
 * 🚫 '이어서 편집' 안내 배너 **영구 닫기** (2026-11-08 종호님 제보:
 *   *"이거 뜨면 원본으로 돌아가기 있는데 지금 작업 유지 버튼 있어서 선택하면 경고창 없어지게 해,
 *     계속 떠있음"*) — 사용자가 '지금 작업 유지'를 고르면 **다시는 안 뜨게** localStorage 에 기억한다
 *   (탭을 새로 열거나 다음 날에도 유지). 편집본 자체는 그대로 보존된다.
 */
export function dismissEditResumed(songId: string): void {
  try {
    localStorage.setItem(key(`resumeDismissed_${songId}`), "1");
  } catch {}
}

export function isEditResumedDismissed(songId: string): boolean {
  try {
    return localStorage.getItem(key(`resumeDismissed_${songId}`)) === "1";
  } catch {
    return false;
  }
}

export function clearEditResumedDismissed(songId: string): void {
  try {
    localStorage.removeItem(key(`resumeDismissed_${songId}`));
  } catch {}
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
