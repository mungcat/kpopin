/**
 * ⚡ 피버 속도 램프 — 승급 순간의 **속도 점프로 노트가 튀는 것**을 막는다.
 *
 * 왜: NoteCanvas 는 노트 위치를 `progress = 1 - (note.time - currentTime) / noteFallTime` 로 계산한다.
 *     피버 승급으로 `noteFallTime` 이 순간적으로 짧아지면(1.8 → 1.2초) **화면에 떠 있는 모든 노트가
 *     한 프레임 만에 위로 점프**한다 → "속도가 바뀔 때 화면이 끊긴다"로 체감된다
 *     (2026-10 사용자 신고: "피버 1단계에서 2배 될 때 속도가 끊키는 것도 있는 듯").
 *   → 배수를 지수적으로 목표값에 접근시켜 **0.35초에 걸쳐** 부드럽게 바꾼다.
 *     (스폰 판정과 렌더가 같은 값을 써야 하므로 모듈 스코프에 둔다)
 *
 * 게임 일시정지·곡 시작처럼 프레임이 400ms 이상 비면 램프 없이 목표값으로 **스냅**한다
 * (곡이 시작될 때 이전 곡의 배수에서 서서히 올라오는 어색함 방지).
 */
const TAU_SEC = 0.35;
const GAP_MS = 400;
/** 같은 프레임 안의 중복 호출(스폰+렌더)은 값을 재사용한다 */
const SAME_FRAME_MS = 4;

const ramp = { mult: 1, lastWall: 0 };

/** 목표 배수로 부드럽게 이동한 **현재 배수**를 돌려준다. 프레임마다 호출할 것. */
export function rampedSpeedMult(target: number, wallNow: number = performance.now()): number {
  if (ramp.lastWall === 0 || wallNow - ramp.lastWall > GAP_MS) {
    ramp.mult = target;
    ramp.lastWall = wallNow;
    return ramp.mult;
  }
  const dtMs = wallNow - ramp.lastWall;
  if (dtMs < SAME_FRAME_MS) return ramp.mult;
  ramp.lastWall = wallNow;
  const k = 1 - Math.exp(-dtMs / 1000 / TAU_SEC);
  ramp.mult += (target - ramp.mult) * k;
  if (Math.abs(target - ramp.mult) < 0.002) ramp.mult = target;
  return ramp.mult;
}

/** 새 곡/재시작 시 램프를 초기화한다(다음 호출이 목표값으로 스냅). */
export function resetSpeedRamp(): void {
  ramp.mult = 1;
  ramp.lastWall = 0;
}
