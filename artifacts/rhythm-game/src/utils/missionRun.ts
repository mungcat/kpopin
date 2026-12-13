import type { MissionSong } from "./mission";

/**
 * 🎯 미션 런(run) 상태 — **3곡 연속 진행** 전용 (2026-11-09 종호님 확정)
 *
 * 왜 필요한가: 미션은 곡을 따로따로 하면 인정되지 않는다("따로따로는 못하고").
 *  · 랭킹의 미션 타일에서 **미션 시작**을 누르면 3곡이 **정해진 순서로 연속** 플레이된다
 *    (재생 큐 `utils/playQueue.ts` 를 그대로 써서 리절트의 '다음 곡'이 이어받는다).
 *  · 별은 **이 런 안에서 완주한 곡**에만 붙는다 → 서버 제출도 런이 활성일 때만 한다.
 *  · 3곡이 모두 기록되면 리절트 대신 **미션 전용 리절트**(components/MissionResult.tsx)가 뜬다.
 *
 * sessionStorage 라서 탭을 닫으면 사라진다(런 진행 상태는 세션 한정 — 서버에 저장된 별과는 별개).
 */

const KEY = "bmstube_mission_run";

export interface MissionRunSongResult {
  videoId: string;
  accuracy: number;
  rank: string;
  allCombo: boolean;
}

export interface MissionRunState {
  weekKey: string;
  /** 플레이 순서(미션 3곡, 쉬움 → 어려움 → 롱폼) */
  songs: MissionSong[];
  /** 다음에 플레이할 순서(0-based) */
  nextIndex: number;
  /** 이번 런에서 기록된 곡 결과 */
  results: MissionRunSongResult[];
  updatedAt: number;
}

export interface MissionRunSummary {
  weekKey: string;
  songs: MissionSong[];
  results: MissionRunSongResult[];
  stars: number;
  complete: boolean;
}

function read(): MissionRunState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MissionRunState;
    if (!parsed || !Array.isArray(parsed.songs) || parsed.songs.length === 0) return null;
    if (!Array.isArray(parsed.results)) parsed.results = [];
    if (!Number.isFinite(parsed.nextIndex)) parsed.nextIndex = 0;
    return parsed;
  } catch {
    return null;
  }
}

function write(state: MissionRunState | null): void {
  try {
    if (!state) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* noop */
  }
}

/** 런 시작 — `fromIndex` 는 시작할 순서(0-based) */
export function startMissionRun(
  weekKey: string,
  songs: MissionSong[],
  fromIndex = 0,
): void {
  if (songs.length === 0) return;
  const prev = read();
  const keepResults = prev && prev.weekKey === weekKey ? prev.results : [];
  write({
    weekKey,
    songs,
    nextIndex: Math.max(0, Math.min(fromIndex, songs.length - 1)),
    results: keepResults.filter((r) => songs.some((s) => s.videoId === r.videoId)),
    updatedAt: Date.now(),
  });
}

export function getMissionRun(): MissionRunState | null {
  return read();
}

/** 이번 런에서 이 곡이 아직 기록되지 않았나 (제출 자격 판정) */
export function isMissionRunSong(videoId: string): boolean {
  const s = read();
  if (!s) return false;
  return s.songs.some((x) => x.videoId === videoId);
}

/** 런에 포함된 곡 id 목록 */
export function missionRunVideoIds(): string[] {
  return read()?.songs.map((s) => s.videoId) ?? [];
}

/** 시작할 순서 = 아직 기록되지 않은 첫 곡 (이미 다 했으면 0 = 다시 도전) */
export function missionRunStartIndex(): number {
  const s = read();
  if (!s) return 0;
  const done = new Set(s.results.map((r) => r.videoId));
  const idx = s.songs.findIndex((x) => !done.has(x.videoId));
  return idx < 0 ? 0 : idx;
}

/** 곡 결과 기록 (리절트 화면에서 1회) — 같은 곡은 최고값만 남긴다 */
export function recordMissionRunResult(result: MissionRunSongResult): void {
  const s = read();
  if (!s) return;
  if (!s.songs.some((x) => x.videoId === result.videoId)) return; // 런 밖 곡은 무시
  const prev = s.results.find((r) => r.videoId === result.videoId);
  const merged: MissionRunSongResult = prev
    ? {
        videoId: result.videoId,
        accuracy: Math.max(prev.accuracy, result.accuracy),
        rank: result.accuracy >= prev.accuracy ? result.rank : prev.rank,
        allCombo: prev.allCombo || result.allCombo,
      }
    : result;
  const results = [...s.results.filter((r) => r.videoId !== result.videoId), merged];
  const done = new Set(results.map((r) => r.videoId));
  const nextIndex = s.songs.findIndex((x) => !done.has(x.videoId));
  write({
    ...s,
    results,
    nextIndex: nextIndex < 0 ? s.songs.length : nextIndex,
    updatedAt: Date.now(),
  });
}

/** 리절트 화면용 요약 (없으면 null) */
export function missionRunSummary(): MissionRunSummary | null {
  const s = read();
  if (!s) return null;
  const cleared = s.results.length;
  return {
    weekKey: s.weekKey,
    songs: s.songs,
    results: s.results,
    stars: Math.min(cleared, s.songs.length),
    complete: cleared >= s.songs.length,
  };
}

/** 방금 이 곡으로 3곡이 모두 채워졌나 (미션 리절트를 띄울 조건) */
export function missionRunJustCompleted(videoId: string): boolean {
  const s = read();
  if (!s) return false;
  if (!s.results.some((r) => r.videoId === videoId)) return false;
  return s.results.length >= s.songs.length;
}

export function clearMissionRun(): void {
  write(null);
}
