import { apiFetch } from "./api";
import { getOrCreateVid } from "./visit";
import { getRunId } from "./autoNext";
import type { MissionBadge, MissionGrade } from "./mission";

/**
 * 🏆 콤보 랭킹 클라이언트 (2026-10-24 신설)
 *
 * 사용자 확정 사양
 *  · 기준 = **세션 최고 콤보 · 전곡 통합 탑10**
 *  · 등록화면은 **곡이 끝나 리절트로 넘어가기 직전**, 등록 자격 = 세션 최고 콤보가 현재 10위 기록 초과
 *    (탑10이 10개 미만이면 무조건 자격)
 *  · 닉네임/코멘트는 로컬 저장(다음부터 자동 채움) · 기기당 1행·최고 콤보만 갱신
 */

export interface ScoreRow {
  rank: number;
  nickname: string;
  comment: string;
  /** 기본 콤보 (미션 버프 제외) */
  combo: number;
  baseCombo?: number;
  /** 🎯 이번 주 미션 추가 점수와 최종 랭킹 점수(정렬 기준 = 기본 + 미션) */
  missionBonus?: number;
  missionSongBonus?: number;
  missionBadgeBonus?: number;
  perSongBonus?: number[];
  finalScore?: number;
  score: number;
  accuracy: number;
  videoId: string | null;
  updatedAt: number;
  me: boolean;
  /** 🎯 이번 주 미션 진행 — 랭킹에 **공개되는 개인 업적** (2026-11-10)
   *  · `grades` = 곡별 등급 뱃지(프리플/올콤보/S~D · 미완주 null) · `badge` = 3곡 합산 뱃지
   *  · `stars` 는 구 표시(★) 호환용 */
  /** 🏅 화면에 표시하는 **최고 등급 뱃지 하나** (합산 > 곡별, 2026-11-10) */
  best?: MissionGrade | MissionBadge | null;
  stars: number;
  grades?: (MissionGrade | null)[];
  badge?: MissionBadge | null;
  badgeRank?: number;
  /** 🎧 펼치기(2026-11-28) — `songs` = 이번 주 끝낸 곡 수,
   *  `reg*` = **랭킹에 등록된 곡**(이 랭킹의 점수·정확도가 나온 그 곡)의 기록 */
  playKey?: string | null;
  songs?: number;
  /** 🏆 등록 곡 (콤보는 그 곡 자체 콤보, 행의 콤보는 세션 누적 최고) */
  regChartId?: string | null;
  regVideoId?: string | null;
  regTitle?: string;
  regArtist?: string;
  regScore?: number;
  regCombo?: number;
  regAccuracy?: number;
  regPlays?: number;
  /** 🏁 그 등록이 나온 **런의 곡 순서** (펼치기 목록 · 따라하기 대상) — 화면은 앞 4곡 + "…" */
  runRows?: Array<{
    chartId: string;
    videoId: string | null;
    title: string;
    artist: string;
    score: number;
    combo: number;
    accuracy: number;
    plays: number;
  }>;
  runTotal?: number;
  /** 🚫 어뷰징 감지(2026-12-08) — true 면 화면은 기록 대신 경고를 띄운다(블라인드).
   *  24시간이 지나면 서버가 조회 시점에 이 행을 삭제한다. */
  flagged?: boolean;
  flagReason?: string | null;
  flaggedAt?: number | null;
}

export interface TopResponse {
  rows: ScoreRow[];
  me: ScoreRow | null;
}

const NICK_KEY = "kpopin_rank_nickname";

/** 랭킹 등록 닉네임(로컬) — 없으면 빈 문자열 */
export function getNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setNickname(name: string): void {
  try {
    localStorage.setItem(NICK_KEY, name.slice(0, 12));
  } catch {
    /* noop */
  }
}

/** 익명 기기ID (DAU 집계와 같은 값 재사용 — 원본은 서버에서 해시돼 저장된다) */
export function getMyVid(): string {
  return getOrCreateVid();
}

export async function fetchTop(limit = 10): Promise<TopResponse> {
  const vid = encodeURIComponent(getMyVid());
  const res = await apiFetch(`/scores/top?limit=${limit}&vid=${vid}`);
  if (!res.ok) throw new Error(`scores/top ${res.status}`);
  return (await res.json()) as TopResponse;
}

export interface SubmitInput {
  nickname: string;
  comment: string;
  combo: number;
  score: number;
  accuracy: number;
  chartId?: string | null;
  videoId?: string | null;
  /** 🤖 오토플레이 여부 — true면 서버가 랭킹 등록을 거부한다(어뷰징 방지) */
  autoPlay?: boolean;
}

export interface SubmitResult {
  ok: boolean;
  /** 429(오늘 이미 등록)면 false */
  updated?: boolean;
  rank?: number | null;
  row?: ScoreRow | null;
  error?: string;
}

export async function submitScore(input: SubmitInput): Promise<SubmitResult> {
  try {
    const res = await apiFetch(`/scores`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // 🏁 등록 시점의 런을 함께 보낸다 → 펼치기가 "그 런의 곡 순서"를 보여준다
      body: JSON.stringify({ vid: getMyVid(), runId: getRunId(), ...input }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) {
      setNickname(input.nickname);
      return {
        ok: true,
        updated: !!data?.updated,
        rank: data?.rank ?? null,
        row: data?.row ?? null,
        // 갱신되지 않은 경우(이미 더 높은 기록 보유) 서버가 안내문구를 함께 준다
        error: typeof data?.error === "string" ? data.error : undefined,
      };
    }
    return {
      ok: false,
      rank: data?.rank ?? null,
      row: data?.row ?? null,
      error: typeof data?.error === "string" ? data.error : `HTTP ${res.status}`,
    };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

/**
 * 등록 자격 판정 — 규칙은 **순수 모듈 `utils/rankRule.ts`** 에 있다(단위검증용).
 *  · ① 내 기존 기록보다 높아야(갱신될 때만 의미가 있다, 2026-10-24)
 *  · ② 랭킹이 **컷오프(30위)** 보다 짧으면 자격, 아니면 **30위 기록을 초과**해야 (동률 미자격)
 *  · ⚠️ 자격 판정에 쓰는 목록은 **RANK_CUTOFF 만큼** 받아야 한다(10개만 받으면 규칙이 어긋난다).
 */
export { RANK_CUTOFF, qualifiesForRanking } from "./rankRule";
