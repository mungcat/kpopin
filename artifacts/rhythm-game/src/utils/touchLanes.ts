/**
 * 🎹 7키 플레이 전용 터치 경계 입력 (2026-12-28 종호님)
 *
 * 7키는 PC 하드 유저용이지만, 폰에서는 레인 버튼이 작다. 그래서 **플레이 중 터치**로
 * 버튼과 버튼 사이를 누르면 인접한 두 레인이 동시에 눌린다. 5키·에디터·마우스에는
 * 적용하지 않으며, 터치로 동시에 눌리는 레인은 최대 4개까지만 허용한다.
 */
export const SEVEN_KEY_TOUCH_MAX_LANES = 4;
/** 경계에서 레인 폭의 이 비율 이내면 두 레인 동시 입력으로 본다. (2026-12-28 실플레이 피드백으로 0.18의 약 1.5배) */
export const SEVEN_KEY_BOUNDARY_ENTER_RATIO = 0.27;
/** 드래그 중에는 조금 더 벗어나야 동시 입력을 풀어 경계에서 깜빡이지 않게 한다. (0.26의 약 1.5배) */
export const SEVEN_KEY_BOUNDARY_EXIT_RATIO = 0.39;

export function isSevenKeyBoundaryTouch(opts: {
  keyMode: number;
  mode: string;
  pointerType: string;
}): boolean {
  return opts.keyMode === 7 && opts.mode === "playing" && opts.pointerType === "touch";
}

/**
 * x 좌표가 누르는 레인 목록. 실제 닿은 쪽(primary)을 먼저 둬서 동시입력 상한에
 * 걸릴 때도 손가락이 닿은 레인이 우선 살아남게 한다.
 */
export function lanesAtTouchX(opts: {
  relX: number;
  width: number;
  laneCount: number;
  boundary: boolean;
  currentLanes?: Iterable<number>;
}): number[] {
  const { relX, width, laneCount, boundary } = opts;
  if (width <= 0 || laneCount <= 0) return [];
  const pos = Math.max(0, Math.min(laneCount - 1e-9, (relX / width) * laneCount));
  const primary = Math.max(0, Math.min(laneCount - 1, Math.floor(pos)));
  if (!boundary) return [primary];

  const nearestBoundary = Math.max(1, Math.min(laneCount - 1, Math.round(pos)));
  const distance = Math.abs(pos - nearestBoundary);
  const pair = [nearestBoundary - 1, nearestBoundary];
  const current = new Set(opts.currentLanes ?? []);
  const alreadyPair = current.size === 2 && pair.every((lane) => current.has(lane));
  const threshold = alreadyPair
    ? SEVEN_KEY_BOUNDARY_EXIT_RATIO
    : SEVEN_KEY_BOUNDARY_ENTER_RATIO;
  if (distance > threshold) return [primary];

  const adjacent = primary === pair[0] ? pair[1] : pair[0];
  return [primary, adjacent];
}

/**
 * 다른 손가락이 이미 누르고 있는 레인과 합쳐 최대 4개까지만 허용한다.
 * 이미 눌린 레인을 또 누르는 중복 터치는 새 레인을 늘리지 않으므로 허용한다.
 */
export function capTouchLanes(
  desired: number[],
  otherActiveLanes: Iterable<number>,
  maxLanes = SEVEN_KEY_TOUCH_MAX_LANES,
): number[] {
  const active = new Set(otherActiveLanes);
  const allowed: number[] = [];
  for (const lane of desired) {
    if (allowed.includes(lane)) continue;
    if (!active.has(lane) && active.size >= maxLanes) continue;
    allowed.push(lane);
    active.add(lane);
  }
  return allowed;
}
