/**
 * 🎚️ 난이도 = 플레이 시간 대비 노트수 (초당 노트 밀도) — 2026-12-29 종호님 지시
 * "플레이 시간대비 노트수로 쉬움 어려움을 판단해서 … 쉬운순 어려운순 … 노트수는 빼던가"
 *
 * 구간 기준은 실제 발행 401곡 밀도 분포의 사분위(2026-12-29 실측):
 *   하위 25% ≈ 2.13/초, 중앙값 2.60/초, 상위 25% ≈ 3.10/초, 범위 0.62~4.64/초
 * → 2.1 미만 쉬움 / 3.1 초과 어려움 / 그 사이 보통.
 */
export const noteDensity = (c: {
  noteCount?: number | null;
  durationSec?: number | null;
}): number | null =>
  c.noteCount != null && c.durationSec != null && c.durationSec > 0
    ? c.noteCount / c.durationSec
    : null;

/** 카드에 보여줄 난이도 라벨 키 (i18n 키 그대로) — 밀도 없으면 null */
export const difficultyLabel = (c: {
  noteCount?: number | null;
  durationSec?: number | null;
}): "쉬움" | "보통" | "어려움" | null => {
  const d = noteDensity(c);
  if (d == null) return null;
  if (d < 2.1) return "쉬움";
  if (d > 3.1) return "어려움";
  return "보통";
};
