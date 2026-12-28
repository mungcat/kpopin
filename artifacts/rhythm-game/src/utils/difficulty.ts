/**
 * 🎚️ 난이도 = 플레이 시간 대비 노트수 (초당 노트 밀도) — 2026-12-29 종호님 지시
 * 등급 경계는 발행 401곡 밀도 분포(최소 0.62 · 중앙값 2.6 · 최대 4.64) 기준:
 *   쉬움 < 2.2/초 (113곡) · 어려움 2.2~3.2/초 (203곡) · 아주어려움 ≥ 3.2/초 (85곡)
 */
export const noteDensity = (c: {
  noteCount?: number | null;
  durationSec?: number | null;
}): number | null =>
  c.noteCount != null && c.durationSec != null && c.durationSec > 0
    ? c.noteCount / c.durationSec
    : null;

/** 카드에 보여줄 난이도 등급 라벨 키 (i18n 키 그대로) — 밀도 없으면 null */
export const difficultyLabel = (c: {
  noteCount?: number | null;
  durationSec?: number | null;
}): "쉬움" | "어려움" | "아주어려움" | null => {
  const d = noteDensity(c);
  if (d == null) return null;
  if (d < 2.2) return "쉬움";
  if (d < 3.2) return "어려움";
  return "아주어려움";
};
