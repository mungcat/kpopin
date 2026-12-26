import { apiFetch } from "./api";
import { t } from "../i18n";
import { getMyVid } from "./scores";
import { useGameStore } from "../store/gameStore";
import {
  fetchCommunityCharts,
  loadCommunityChartBody,
  resetSessionStats,
  type CommunityChartMeta,
} from "./autoNext";
import { setPlayQueue } from "./playQueue";
import { getMissionRun, missionRunStartIndex, startMissionRun } from "./missionRun";

/**
 * 🎯 주간 미션 클라이언트 (2026-11-09 신설)
 *
 * 규칙(서버 SSOT — 여기선 표시만):
 *  · 미션 3곡 = 쉬움(쇼츠) → 어려움(쇼츠) → 롱폼(FULL), 매주 랜덤 · 콤보 랭킹과 같은 경계(일요일 00:00 KST)에서 초기화
 *  · 별 = 곡별 **완주** ★1 · 뱃지 = 3곡 합산 (ALLCOMBO > SSS > AAA, 상위 하나만)
 */

export type MissionDifficulty = "easy" | "hard" | "longform";
export type MissionBadge = "ALLCOMBO" | "SSS" | "AAA";
/** 🏅 곡별 등급 뱃지 — 별(★) 대신 (2026-11-10) · 프리플(정확도 100) > 올콤보(노미스) > S > A > B > C > D */
export type MissionGrade = "PERFECT" | "ALLCOMBO" | "S" | "A" | "B" | "C" | "D";

export interface MissionSong {
  videoId: string;
  chartId: string;
  order: number;
  difficulty: MissionDifficulty;
  title: string;
  artist: string;
  noteCount: number;
  keyMode: number;
  durationSec: number | null;
  full: boolean;
}

export interface MissionPerSong {
  videoId: string;
  order: number;
  cleared: boolean;
  star: 0 | 1;
  accuracy: number;
  rank: string | null;
  allCombo: boolean;
  /** 곡별 등급 뱃지 (미완주 = null) */
  grade?: MissionGrade | null;
  /** 🎯 이 곡 최고 그레이드의 추가 점수 (미완주 0) */
  bonus?: number;
}

export interface MissionMe {
  perSong: MissionPerSong[];
  stars: number;
  badge: MissionBadge | null;
  badgeRank: number;
  /** 🎯 미션 버프 내역 — 최종 랭킹 점수 = 기본 콤보 + bonus (그 주에만 해당) */
  bonus?: number;
  songBonus?: number;
  badgeBonus?: number;
  perSongBonus?: number[];
}

export interface MissionBonusTable {
  grade: Record<MissionGrade, number>;
  badge: Record<MissionBadge, number>;
}

/** 서버 점수표 폴백 (서버 응답 bonusTable 이 SSOT, 구서버 응답 대비) */
export const MISSION_BONUS_TABLE: MissionBonusTable = {
  grade: { D: 10, C: 20, B: 40, A: 80, S: 150, ALLCOMBO: 250, PERFECT: 400 },
  badge: { AAA: 150, SSS: 400, ALLCOMBO: 800 },
};

export interface MissionResponse {
  week: { key: string; songs: MissionSong[] };
  me: MissionMe | null;
  bonusTable?: MissionBonusTable;
}

export interface MissionSubmitResult {
  counted: boolean;
  stars?: number;
  badge?: MissionBadge | null;
  perSong?: MissionPerSong[];
  bonus?: number;
  songBonus?: number;
  badgeBonus?: number;
  perSongBonus?: number[];
  /** 🎯 이번 제출로 오른 차액 (최고 기록 갱신분만) */
  bonusDelta?: number;
}

/** 이번 주 미션 3곡 + 내 진행 */
export async function fetchMission(): Promise<MissionResponse> {
  const vid = encodeURIComponent(getMyVid());
  const res = await apiFetch(`/mission?vid=${vid}`);
  if (!res.ok) throw new Error(`mission ${res.status}`);
  return (await res.json()) as MissionResponse;
}

/**
 * 곡 결과 제출 — 미션곡이 아니면 서버가 조용히 `counted:false` 로 무시한다.
 * ⚠️ 실패해도 사용자 흐름을 막지 않는다(null 반환) — 미션은 부가 기능이다.
 */
export async function submitMissionResult(input: {
  videoId: string;
  accuracy: number;
  allCombo: boolean;
  autoPlay?: boolean;
}): Promise<MissionSubmitResult | null> {
  try {
    const res = await apiFetch("/mission/result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vid: getMyVid(), ...input }),
    });
    if (!res.ok) return null;
    return (await res.json()) as MissionSubmitResult;
  } catch {
    return null;
  }
}

/** 뱃지 표시 문자열(올콤보는 강조) — 표시 전용 */
export function badgeLabel(badge: MissionBadge | null): string {
  if (badge === "ALLCOMBO") return t("올콤보");
  if (badge === "SSS") return t("트리플S");
  if (badge === "AAA") return t("트리플A");
  return "";
}

/**
 * 🏅 정확도/올콤보 → 곡별 등급 (서버 `perSongGrade` 와 **같은 규칙** · 리절트 표시용, 2026-11-10)
 * 프리플(100) > 올콤보(노미스) > S(95) > A(85) > B(70) > C(55) > D
 */
export function gradeOf(accuracy: number, allCombo: boolean): MissionGrade {
  if (accuracy >= 100) return "PERFECT";
  if (allCombo) return "ALLCOMBO";
  if (accuracy >= 95) return "S";
  if (accuracy >= 85) return "A";
  if (accuracy >= 70) return "B";
  if (accuracy >= 55) return "C";
  return "D";
}

/** 🎯 그레이드 → 추가 점수 (표시용 — 실제 합산은 서버가 한다) */
export function gradeBonus(
  grade: MissionGrade | null | undefined,
  table: MissionBonusTable = MISSION_BONUS_TABLE,
): number {
  return grade ? (table.grade[grade] ?? 0) : 0;
}

export function badgeBonus(
  badge: MissionBadge | null | undefined,
  table: MissionBonusTable = MISSION_BONUS_TABLE,
): number {
  return badge ? (table.badge[badge] ?? 0) : 0;
}

/**
 * 🎯 다음 그레이드 안내 — 미션 타일용.
 * 정확도 구간으로 오를 수 있는 다음 등급만 알려준다(올콤보/퍼펙트는 노미스 조건이라 문구로).
 */
export function nextGradeHint(
  per: MissionPerSong | undefined,
  table: MissionBonusTable = MISSION_BONUS_TABLE,
): { grade: MissionGrade; bonus: number; needAccuracy: number | null } | null {
  if (!per?.cleared || !per.grade) {
    return { grade: "D", bonus: table.grade.D, needAccuracy: null };
  }
  const steps: Array<{ grade: MissionGrade; need: number }> = [
    { grade: "C", need: 55 },
    { grade: "B", need: 70 },
    { grade: "A", need: 85 },
    { grade: "S", need: 95 },
  ];
  for (const s of steps) {
    if (per.accuracy < s.need && gradeBonus(per.grade, table) < table.grade[s.grade]) {
      return { grade: s.grade, bonus: table.grade[s.grade], needAccuracy: s.need };
    }
  }
  if (per.grade === "S") {
    return { grade: "ALLCOMBO", bonus: table.grade.ALLCOMBO, needAccuracy: null };
  }
  if (per.grade === "ALLCOMBO") {
    return { grade: "PERFECT", bonus: table.grade.PERFECT, needAccuracy: 100 };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* ▶ 미션 런 — 3곡 연속 진행 (2026-11-09)                             */
/* ------------------------------------------------------------------ */

/**
 * 미션 곡 하나를 **지금 시작**하고, 남은 미션곡을 순서대로 재생 큐에 넣는다.
 * → 리절트의 '다음 곡'(자동 넘김/버튼/SPACE)이 큐를 소비해 **3곡이 연속으로 이어진다**.
 * ⚠️ 큐는 셔플하지 않는다(미션은 순서가 정해져 있다).
 */
export async function playMissionSong(
  weekKey: string,
  songs: MissionSong[],
  index: number,
): Promise<boolean> {
  const song = songs[index];
  if (!song) return false;
  const list = await fetchCommunityCharts().catch(() => [] as CommunityChartMeta[]);
  const meta =
    list.find((c) => c.id === song.chartId) ?? list.find((c) => c.videoId === song.videoId);
  if (!meta) return false;
  const loaded = await loadCommunityChartBody(meta);
  if (!loaded) return false;
  // 🎧 남은 미션곡을 **순서 그대로** 큐에 (첫 곡은 지금 재생 → 큐는 다음 곡부터)
  setPlayQueue(
    "주간 미션",
    songs.slice(index).map((s) => ({
      id: s.chartId,
      videoId: s.videoId,
      title: s.title,
      artist: s.artist,
    })),
    1,
  );
  startMissionRun(weekKey, songs, index);
  const store = useGameStore.getState();
  store.resetGame();
  resetSessionStats();
  store.setVideoId(loaded.videoId ?? null);
  store.setVideoTitle(loaded.title || meta.title);
  store.setBpm(loaded.bpm || meta.bpm);
  store.setStartOffset(loaded.startOffset || 0);
  store.setKeyMode(meta.keyMode === 5 ? 5 : 7);
  store.setChart(loaded.notes);
  store.setSelectedSongId(null);
  store.setCommunityChartId(meta.id);
  store.setCommunityShareUrl(meta.shareUrl);
  store.setMode("playing");
  apiFetch(`/charts/${meta.id}/play`, { method: "POST" }).catch(() => {});
  return true;
}

/**
 * 미션 시작/이어서 — 아직 기록되지 않은 **첫 곡**부터 순서대로 시작한다.
 * (런 진행 중이면 그 지점부터 이어서 = "세 곡 연속" 흐름 유지)
 */
export async function startMissionRunFlow(
  weekKey: string,
  songs: MissionSong[],
): Promise<boolean> {
  if (songs.length === 0) return false;
  const run = getMissionRun();
  const index = run && run.weekKey === weekKey ? missionRunStartIndex() : 0;
  return playMissionSong(weekKey, songs, Math.min(index, songs.length - 1));
}
