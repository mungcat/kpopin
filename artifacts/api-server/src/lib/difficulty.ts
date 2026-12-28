/**
 * 🎚️ 난이도 점수 — A안 "피크 블렌드" (2026-12-29 종호님 선택)
 *
 * 왜 바꿨나: 기존 초당 노트 밀도(노트수/전체 시간)는 롱폼의 인트로·브레이크 공백에
 * 희석돼 롱폼이 전부 '보통' 이하로 나왔고, 어려움은 전부 쇼츠였다. 실제로 치는 구간은
 * 롱폼이 더 빡빡하다(발행 401곡 전수: 5초 피크 밀도 중앙값 쇼츠 3.8 vs 롱폼 5.6).
 *
 *   점수 = 0.45×활성밀도 + 0.55×지속피크 + 점유부담
 *   - 활성밀도: 첫 노트~마지막 노트 끝 구간에서 2초 넘는 공백의 초과분만 제외한 밀도
 *   - 지속피크: 각 노트 시작 기준 5초 롤링 밀도의 상위 10% 지점(90퍼센타일)
 *   - 점유부담 = 0.8×평균 점유 손가락(최대 1)×min(활성밀도/3, 1)
 *              + 0.5×(롱노트 점유 중에 시작하는 노트 비율)
 *   등급: 쉬움 <3.15 · 보통 <4.25 · 어려움 <5.15 · 아주어려움 ≥5.15
 *         (401곡 분포 기준 쉬움 134 · 보통 162 · 어려움 88 · 아주어려움 17)
 *
 * 노트 배열이 필요해 클라이언트가 아니라 서버가 계산해 `/api/charts` 로 내려준다.
 * 매 요청 401곡을 다시 계산하지 않도록 id+updatedAt+noteCount+본문 길이로 캐시한다
 * (채보 본문이 바뀌면 updateChartData 가 updated_at 을 갱신하므로 자동 무효화).
 */

export type DifficultyTier = "쉬움" | "보통" | "어려움" | "아주어려움";

export interface Difficulty {
  score: number;
  tier: DifficultyTier;
}

interface NoteLike {
  time?: number;
  duration?: number;
}

const TIER_BOUNDS: Array<[number, DifficultyTier]> = [
  [3.15, "쉬움"],
  [4.25, "보통"],
  [5.15, "어려움"],
];

export function difficultyTier(score: number): DifficultyTier {
  for (const [bound, tier] of TIER_BOUNDS) {
    if (score < bound) return tier;
  }
  return "아주어려움";
}

/** 노트 배열 → 난이도 점수. 노트가 2개 미만이거나 길이가 0이면 null */
export function computeDifficulty(notes: NoteLike[]): Difficulty | null {
  const sorted = notes
    .map((n) => ({
      time: Number(n.time) || 0,
      duration: Math.max(0, Number(n.duration) || 0),
    }))
    .sort((a, b) => a.time - b.time);
  const count = sorted.length;
  if (count < 2) return null;

  const times = sorted.map((n) => n.time);
  const first = times[0];
  const lastEnd = Math.max(...sorted.map((n) => n.time + n.duration));
  const span = lastEnd - first;
  if (span <= 0) return null;

  // 활성밀도 — 2초 넘는 공백은 초과분만 활성 구간에서 뺀다
  let activeSec = span;
  for (let i = 1; i < count; i++) {
    const gap = times[i] - times[i - 1];
    if (gap > 2) activeSec -= gap - 2;
  }
  if (activeSec <= 0) return null;
  const activeDensity = count / activeSec;

  // 지속피크 — 노트 시작 기준 5초 롤링 밀도의 90퍼센타일(선형 보간)
  const rolling: number[] = new Array(count);
  let right = 0;
  for (let i = 0; i < count; i++) {
    if (right < i) right = i;
    while (right < count && times[right] < times[i] + 5) right++;
    rolling[i] = (right - i) / 5;
  }
  rolling.sort((a, b) => a - b);
  const rank = (count - 1) * 0.9;
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const sustainedPeak =
    lo === hi ? rolling[lo] : rolling[lo] * (hi - rank) + rolling[hi] * (rank - lo);

  // 롱노트 점유 부담
  const longs = sorted.filter((n) => n.duration > 0);
  const totalLongSec = longs.reduce((s, n) => s + n.duration, 0);
  const avgOccupiedFingers = totalLongSec / span;
  // 점유 중에 시작하는 노트 비율 — 시작/종료 시각 정렬 후 투포인터로 활성 롱노트 수 계산
  const longStarts = longs.map((n) => n.time).sort((a, b) => a - b);
  const longEnds = longs.map((n) => n.time + n.duration).sort((a, b) => a - b);
  let started = 0;
  let ended = 0;
  let duringCount = 0;
  for (const t of times) {
    while (started < longStarts.length && longStarts[started] < t) started++;
    while (ended < longEnds.length && longEnds[ended] <= t) ended++;
    if (started - ended > 0) duringCount++;
  }
  const occupancyBurden =
    0.8 * Math.min(avgOccupiedFingers, 1) * Math.min(activeDensity / 3, 1) +
    0.5 * (duringCount / count);

  const score = 0.45 * activeDensity + 0.55 * sustainedPeak + occupancyBurden;
  return {
    score: Math.round(score * 1000) / 1000,
    tier: difficultyTier(score),
  };
}

const difficultyCache = new Map<string, { key: string; value: Difficulty | null }>();

/**
 * 차트 행 → 난이도 (캐시). 본문이 없거나 깨졌으면 null.
 * 캐시 키에 updatedAt·noteCount·본문 길이를 넣어 채보 수정 시 자동 무효화한다.
 */
export function chartDifficulty(c: {
  id: string;
  updatedAt?: number | null;
  noteCount?: number | null;
  chartData?: string | null;
}): Difficulty | null {
  if (!c.chartData) return null;
  const key = `${c.updatedAt ?? 0}:${c.noteCount ?? 0}:${c.chartData.length}`;
  const cached = difficultyCache.get(c.id);
  if (cached && cached.key === key) return cached.value;
  let value: Difficulty | null = null;
  try {
    const parsed = JSON.parse(c.chartData) as { notes?: NoteLike[] };
    if (Array.isArray(parsed.notes)) value = computeDifficulty(parsed.notes);
  } catch {
    value = null;
  }
  difficultyCache.set(c.id, { key, value });
  return value;
}
