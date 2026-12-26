/**
 * 🏆 **랭킹 등록 자격 규칙** (2026-12-09 종호님)
 *
 * 질문: *"지금 알고리즘이 랭킹 10위 안에만 들어야 등록 가능하게 뜨나? 랭킹이 없으면 그냥 지금처럼 등록하게 하고,
 *        랭킹이 30위권까지 있으면 30위권 안이면 등록하게 하면 좋을 것 같은데"*
 *   → **컷오프 = 30위**. 목록이 30명보다 짧으면(=아직 자리가 남으면) 누구나 등록,
 *     30명 이상이면 **30위 기록을 넘어야** 등록 화면이 뜬다.
 *
 * 🎯 2026-12-27 미션 버프부터 정렬 기준은 **최종 점수(기본 콤보 + 이번 주 미션 추가 점수)** 다.
 *    자격 판정도 최종 점수로 한다 — 내 후보 최종 점수 = 세션 최고 콤보 + 내 현재 미션 버프.
 *    단 기본 콤보 자체가 내 기존 기록보다 높아야 등록 화면이 뜬다(버프만 오른 경우는
 *    이미 등록된 행의 순위가 조회 시점에 자동으로 오르므로 재등록이 필요 없다).
 *
 * ⚠️ `utils/scores.ts` 안에 두면 `api.ts` 의 `import.meta.env` 때문에 Node/tsx 로 단위검증을 못 한다
 *    → 순수 모듈로 분리(단위검증 + 배선 확인용). `scores.ts` 가 그대로 re-export 한다.
 */
export const RANK_CUTOFF = 30;

/** 등록 자격 판정 — ① 세션 최고 콤보가 0보다 크고 ② 내 기존 기본 기록보다 높고 ③ 최종 점수가 컷오프 안에 들 때 */
export function qualifiesForRanking(
  sessionBest: number,
  rows: Array<{ combo: number; finalScore?: number }>,
  ownCombo = 0,
  missionBonus = 0,
): boolean {
  if (sessionBest <= 0) return false;
  if (sessionBest <= ownCombo) return false; // 내 기본 기록보다 낮으면 등록화면을 띄우지 않는다
  if (rows.length < RANK_CUTOFF) return true; // 랭킹이 컷오프보다 짧으면 무조건 자격
  const cutoff = rows[RANK_CUTOFF - 1];
  const cutoffFinal = cutoff.finalScore ?? cutoff.combo;
  return sessionBest + Math.max(0, missionBonus) > cutoffFinal; // 컷오프 최종 점수를 **초과**해야 (동률 미자격)
}
