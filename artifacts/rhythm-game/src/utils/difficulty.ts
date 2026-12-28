/**
 * 🎚️ 난이도 — A안 "피크 블렌드" (2026-12-29 종호님 선택)
 *
 * 점수 = 0.45×활성밀도 + 0.55×지속피크(5초 롤링 밀도 상위 10%) + 롱노트 점유부담.
 * 노트 배열이 필요해 서버(api-server lib/difficulty.ts)가 계산해
 * `/api/charts` 의 `difficultyScore`·`difficultyTier` 로 내려준다. 여기는 표시·정렬만 한다.
 * 등급: 쉬움 <3.15 · 보통 <4.25 · 어려움 <5.15 · 아주어려움 ≥5.15
 * (기존 초당 노트 밀도 기준 2.2/4/5 는 폐기 — 롱폼이 전부 보통으로 나오는 문제)
 */
export type DifficultyTier = "쉬움" | "보통" | "어려움" | "아주어려움";

export interface DifficultyFields {
  difficultyScore?: number | null;
  difficultyTier?: DifficultyTier | null;
}

/** 정렬용 난이도 점수 — 서버 값이 없으면 null(어느 방향이든 뒤로) */
export const difficultyScore = (c: DifficultyFields): number | null =>
  c.difficultyScore != null && Number.isFinite(c.difficultyScore)
    ? c.difficultyScore
    : null;

/** 카드에 보여줄 난이도 등급 라벨 키 (i18n 키 그대로) — 점수 없으면 null */
export const difficultyLabel = (c: DifficultyFields): DifficultyTier | null => {
  if (c.difficultyTier) return c.difficultyTier;
  const s = difficultyScore(c);
  if (s == null) return null;
  if (s < 3.15) return "쉬움";
  if (s < 4.25) return "보통";
  if (s < 5.15) return "어려움";
  return "아주어려움";
};
