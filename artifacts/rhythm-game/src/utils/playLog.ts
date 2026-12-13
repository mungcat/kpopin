import { apiFetch } from "./api";
import { getMyVid } from "./scores";
import { useGameStore } from "../store/gameStore";
import {
  fetchCommunityCharts,
  getRunId,
  loadCommunityChartBody,
  resetSessionStats,
  type CommunityChartMeta,
} from "./autoNext";
import { setPlayQueue } from "./playQueue";

/**
 * 🎧 랭킹 '펼치기' + '따라하기' 클라이언트 (2026-11-28 신설 · 종호님)
 *
 * · 곡을 끝낼 때마다 **조용히** 플레이 로그를 남긴다(`POST /plays`) — 랭킹 등록(닉네임 입력)과 무관.
 * · 랭킹 행을 펼치면 그 사람의 **곡 순서·점수**가 나오고(서버 `GET /plays?key=`),
 *   '따라하기'를 누르면 **같은 순서로** 곡이 이어서 재생된다(재생 큐 재사용).
 *   → 각 곡마다 그 사람의 점수가 **목표**로 뜨고, 리절트에서 내 기록과 비교(역전 여부)된다.
 * · 오토플레이는 랭킹과 같은 규칙으로 기록하지 않는다.
 */

export interface PlayRow {
  chartId: string;
  videoId: string | null;
  title: string;
  artist: string;
  score: number;
  combo: number;
  accuracy: number;
  /** 이번 주에 이 곡을 끝낸 횟수 */
  plays: number;
  firstAt: number;
  lastAt: number;
}

export interface PlaysResponse {
  nickname: string;
  weekStart: string;
  /** 내려준 목록의 상한(=서버 `PLAY_LIST_MAX`) */
  max?: number;
  /** 이번 주에 기록된 총 곡 수(잘렸는지 판정용) */
  total?: number;
  rows: PlayRow[];
}

/** 곡 1회 기록 — 실패해도 조용히 무시한다(부가 기능이라 흐름을 막지 않는다) */
export async function logPlay(input: {
  chartId?: string | null;
  videoId?: string | null;
  title?: string | null;
  artist?: string | null;
  score: number;
  combo: number;
  accuracy: number;
  autoPlay?: boolean;
}): Promise<void> {
  try {
    if (!input.chartId && !input.videoId) return;
    await apiFetch(`/plays`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vid: getMyVid(), runId: getRunId(), ...input }),
    });
  } catch {
    /* 부가 기능 — 무시 */
  }
}

/** 랭킹 행 펼치기 — 그 사람의 이번 주 플레이 목록 */
export async function fetchPlays(key: string): Promise<PlaysResponse> {
  const res = await apiFetch(`/plays?key=${encodeURIComponent(key)}`);
  if (!res.ok) throw new Error(`plays ${res.status}`);
  return (await res.json()) as PlaysResponse;
}

/* ------------------------------------------------------------------ */
/* 🏁 따라하기(follow run) — 그 사람의 순서를 그대로 재생              */
/* ------------------------------------------------------------------ */

export interface FollowTarget {
  chartId: string;
  videoId: string | null;
  /** 목표 콤보(그 사람 기록) */
  combo: number;
  score: number;
  accuracy: number;
  title: string;
  artist: string;
  nickname: string;
}

const TARGETS_KEY = "bmstube_follow_targets";

function readTargets(): FollowTarget[] {
  try {
    const raw = sessionStorage.getItem(TARGETS_KEY);
    const parsed = raw ? (JSON.parse(raw) as FollowTarget[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeTargets(list: FollowTarget[]): void {
  try {
    if (list.length === 0) sessionStorage.removeItem(TARGETS_KEY);
    else sessionStorage.setItem(TARGETS_KEY, JSON.stringify(list));
  } catch {
    /* noop */
  }
}

/** 이번 세션의 따라하기 목표(없으면 null) */
export function followTargets(): FollowTarget[] {
  return readTargets();
}

/** 따라하기 중인 상대(닉네임) — 없으면 null */
export function followLabel(): string | null {
  const t = readTargets();
  return t.length > 0 ? t[0].nickname : null;
}

/** 이 곡의 목표 기록(따라하기 중이 아니면 null) */
export function followTargetFor(
  chartId?: string | null,
  videoId?: string | null,
): FollowTarget | null {
  const list = readTargets();
  if (list.length === 0) return null;
  return (
    list.find((t) => chartId && t.chartId === chartId) ??
    list.find((t) => videoId && t.videoId === videoId) ??
    null
  );
}

/** 따라하기 종료(목표 비움) */
export function clearFollow(): void {
  writeTargets([]);
}

/**
 * 🏁 따라하기 시작 — 그 사람의 곡을 **같은 순서로** 재생한다.
 *  · 지금 첫 곡을 시작하고, 남은 곡은 재생 큐에 넣어 리절트의 '다음 곡'이 이어받는다(미션 런과 같은 방식).
 *  · 커뮤니티 채보를 못 불러온 곡은 건너뛴다(그 사람 기록과 순서는 유지).
 */
export async function startFollowRun(
  nickname: string,
  rows: PlayRow[],
): Promise<boolean> {
  const playable = rows.filter((r) => !!r.videoId);
  if (playable.length === 0) return false;

  const list = await fetchCommunityCharts().catch(() => [] as CommunityChartMeta[]);
  const resolved: { row: PlayRow; meta: CommunityChartMeta }[] = [];
  for (const r of playable) {
    const meta =
      list.find((c) => c.id === r.chartId) ?? list.find((c) => c.videoId === r.videoId);
    if (meta) resolved.push({ row: r, meta });
  }
  if (resolved.length === 0) return false;

  const targets: FollowTarget[] = resolved.map(({ row, meta }) => ({
    chartId: meta.id,
    videoId: meta.videoId ?? row.videoId,
    combo: row.combo,
    score: row.score,
    accuracy: row.accuracy,
    title: meta.title || row.title,
    artist: meta.artist || row.artist,
    nickname,
  }));
  writeTargets(targets);

  const first = resolved[0];
  const loaded = await loadCommunityChartBody(first.meta);
  if (!loaded) {
    clearFollow();
    return false;
  }
  // 남은 곡을 **순서 그대로** 큐에 (첫 곡은 지금 재생 → 큐는 다음 곡부터)
  setPlayQueue(
    `따라하기 · ${nickname}`,
    resolved.map(({ meta }) => ({
      id: meta.id,
      videoId: meta.videoId ?? "",
      title: meta.title,
      artist: meta.artist,
    })),
    1,
  );
  const store = useGameStore.getState();
  store.resetGame();
  resetSessionStats();
  store.setVideoId(loaded.videoId ?? null);
  store.setVideoTitle(loaded.title || first.meta.title);
  store.setBpm(loaded.bpm || first.meta.bpm);
  store.setStartOffset(loaded.startOffset || 0);
  store.setKeyMode(first.meta.keyMode === 5 ? 5 : 7);
  store.setChart(loaded.notes);
  store.setSelectedSongId(null);
  store.setCommunityChartId(first.meta.id);
  store.setCommunityShareUrl(first.meta.shareUrl);
  store.setMode("playing");
  apiFetch(`/charts/${first.meta.id}/play`, { method: "POST" }).catch(() => {});
  return true;
}
