/**
 * 🕒 게임 시계 — 영상 시각(유튜브 postMessage)과 벽시계를 섞어 **끊김 없이** 흘려보낸다.
 *
 * ## 왜 이렇게까지 하는가 (2026-09 ~ 2026-10 신고 누적)
 * - 2026-09: "곡이 흐를수록 특정 박자에서 밀렸다가 보간되는게 심해짐"
 *   → 매 프레임 `await player.getCurrentTime()` (postMessage 왕복) 이 프레임을 밀었다.
 * - 1차 수정(80ms 폴링 + 완전 단조 증가)은 **더 나빴다**: "박자에 맞춰 전체 틱이 걸리고
 *   스타카토로 밀리듯 움직임". 원인은 단조 증가 클램프 → 앞서가면 멈추고 따라잡으면 점프.
 * - 2차 수정(매 프레임 논블로킹 폴링 + 40ms 외삽): 나아졌지만 사용자 신고가 남았다 —
 *   "BPM이 빠르거나 피버가 터지거나 노트가 많으면 **계단처럼 박자에 맞춰 되는 문제**".
 *   원인: 폴링이 늦어지면(부하) 외삽 한도(40ms)에 걸려 시각이 **멈췄다 풀리고**,
 *   폴링이 오면 그 차이를 **즉시 반영**해 튀었다 → 주기적인 계단/점프.
 *
 * ## 지금 방식 — "오차를 즉시 반영하지 않고 천천히 흡수한다"
 * 1. 시각은 항상 **벽시계로 연속 전진**한다(프레임마다 dt × rate). 얼어붙는 구간이 없다.
 * 2. 영상 시각은 **정답이 아니라 참고**다. 폴링이 도착하면 그 차이를 `errSec` 로 기록만 하고
 *    속도(rate)를 ±5% 안에서 조절해 **0.6초에 걸쳐 흡수**한다 → 튐도, 계단도 없다.
 * 3. 큰 차이(되감기·새 곡·시크)만 즉시 재동기화한다.
 * 4. **일시정지·버퍼링 감지**: 폴링이 와도 영상 시각이 안 움직이면 시계를 얼린다
 *    (안 그러면 벽시계로 계속 흘러 노트가 혼자 내려간다).
 *
 * 계약: 모든 시각은 **초 단위**, 단조 증가에 가깝고(±보정), 프레임 간 변화량이 일정하다.
 */
export const POLL_INTERVAL_MS = 0;
/** 정지/부하 시 한 프레임에 전진시킬 수 있는 최대 시간(초) — 이 이상 비면 시계가 뒤처진다 */
export const MAX_EXTRAPOLATE_SEC = 0.04;
export const MAX_EXTRAPOLATE_LIMIT = 0.25;
/** 이 이상 차이 나면 되감기/새 곡으로 보고 즉시 재동기화(초) */
const RESYNC_JUMP_SEC = 0.3;
/** 오차를 흡수하는 시정수(초) — 작을수록 빨리 따라간다 */
const CORRECT_TAU_SEC = 0.6;
/** 속도 보정 상한(±5%) — 이보다 급하면 눈에 띄는 가속이 된다 */
const CORRECT_RATE_LIMIT = 0.05;
/** 입력 이벤트 판정용 과거 외삽 한도(초) — 이보다 오래된 이벤트는 '지금'으로 판정 */
const PAST_EXTRAPOLATE_SEC = 0.25;
const PAUSE_MOVE_RATIO = 0.4;
const PAUSE_MIN_WALL_SEC = 0.08;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

class GameClock {
  private hasAnchor = false;
  /** 부드럽게 흐르는 추정 시각(초) */
  private estTime = 0;
  /** estTime 을 마지막으로 전진시킨 performance.now() */
  private lastWall = 0;
  /** 흡수해야 할 남은 오차(초). 양수 = 추정이 영상보다 뒤처짐 */
  private errSec = 0;
  /** 마지막 폴링 시각 */
  private polledAt = -Infinity;
  /** 영상 없이 플레이(폴백)일 때의 벽시계 시작점 */
  private wallOrigin: number | null = null;
  /** 일시정지/버퍼링으로 시계를 얼리는 중인가 */
  private paused = false;
  /** 마지막으로 보고된 영상 시각/시점(정지 감지용) */
  private lastReported = 0;
  private lastReportedWall = 0;
  /** 폴링 왕복에 맞춘 dt 상한 */
  private maxStepSec = MAX_EXTRAPOLATE_SEC;

  /** 게임 시작/새 곡/재시작 시 호출 */
  reset(): void {
    this.hasAnchor = false;
    this.estTime = 0;
    this.lastWall = 0;
    this.errSec = 0;
    this.polledAt = -Infinity;
    this.wallOrigin = null;
    this.paused = false;
    this.lastReported = 0;
    this.lastReportedWall = 0;
    this.maxStepSec = MAX_EXTRAPOLATE_SEC;
  }

  /** 폴링 왕복 시간(ms) — 한 프레임에 전진할 수 있는 상한을 왕복에 맞춰 넉넉히 잡는다 */
  noteRoundTrip(ms: number): void {
    const sec = Number.isFinite(ms) ? ms / 1000 : 0;
    this.maxStepSec = Math.min(MAX_EXTRAPOLATE_LIMIT, Math.max(MAX_EXTRAPOLATE_SEC, sec * 1.2 + 0.05));
  }

  /** 영상 없이 플레이(폴백) 모드의 시작 시각 등록 — null이면 해제 */
  setWallOrigin(wall: number | null): void {
    this.wallOrigin = wall;
  }

  /** 폴링이 필요한가? (POLL_INTERVAL_MS=0 → 매 프레임 비동기 폴링) */
  needsPoll(wall: number = performance.now()): boolean {
    return wall - this.polledAt >= POLL_INTERVAL_MS;
  }

  /**
   * 영상 시각 폴링 결과 반영.
   * ⚠️ 여기서 시각을 **즉시 바꾸지 않는다** — 오차만 기록하고 속도로 흡수한다(계단/점프 방지).
   */
  anchor(videoTime: number, wall: number = performance.now()): void {
    if (!Number.isFinite(videoTime)) return;
    const wallDt = (wall - this.lastReportedWall) / 1000;
    const moved = videoTime - this.lastReported;
    // 정지 감지: 폴링이 왔는데 영상 시각이 **벽시계 경과 대비 거의 안 움직였으면** 일시정지/버퍼링.
    // (절대값(>10ms)으로 보면 폴링 간격이 짧을 때 못 잡아 시계가 계속 흘러 노트가 혼자 내려간다)
    if (this.hasAnchor && wallDt > PAUSE_MIN_WALL_SEC && moved < wallDt * PAUSE_MOVE_RATIO) {
      this.paused = true;
    } else if (moved > wallDt * PAUSE_MOVE_RATIO) {
      this.paused = false;
    }
    this.lastReported = videoTime;
    this.lastReportedWall = wall;
    this.polledAt = wall;

    if (!this.hasAnchor) {
      this.estTime = videoTime;
      this.lastWall = wall;
      this.errSec = 0;
      this.hasAnchor = true;
      return;
    }
    const est = this.estAt(wall);
    if (Math.abs(videoTime - est) > RESYNC_JUMP_SEC) {
      // 되감기 / 새 곡 / 큰 시크 → 즉시 재동기화(여기만 튄다)
      this.estTime = videoTime;
      this.lastWall = wall;
      this.errSec = 0;
      return;
    }
    // 정상: **오차만 기록**하고 시각/기준시각은 건드리지 않는다.
    // ⚠️⚠️ 예전에 여기서 `estTime = est; lastWall = wall` 로 커밋했더니, 폴링 앵커의 wall 은
    //   왕복 중간값(mid)이라 **직전 프레임의 lastWall 보다 과거**인 경우가 생겼다 →
    //   다음 프레임이 그 구간을 다시 전진시켜 시계가 폴링마다 30~60ms씩 앞서갔고,
    //   ~2초마다 누적 오차가 0.3초를 넘어 **하드 재동기화(뒤로 285ms 튐)** 가 걸렸다(실측).
    //   시각 전진은 now() 한 곳에서만 한다.
    this.errSec = videoTime - est;
  }

  /** 전진 없이 계산만 하는 추정치(anchor 내부용) */
  private estAt(wall: number): number {
    const dt = clamp((wall - this.lastWall) / 1000, 0, this.maxStepSec);
    return this.estTime + dt * this.rate();
  }

  /** 오차를 흡수하는 속도 배수(1 ± 5%) */
  private rate(): number {
    return 1 + clamp(this.errSec / CORRECT_TAU_SEC, -CORRECT_RATE_LIMIT, CORRECT_RATE_LIMIT);
  }

  /**
   * 특정 벽시계 시각(performance.now 기준)에 대응하는 게임 시각 — **입력 이벤트 판정 전용**.
   *
   * ⚠️ `now()` 를 그대로 쓰면 안 된다: `now()` 는 렌더 일관성을 위해 dt 를 **0 이상으로 클램프**
   *    (단조 증가)하므로 **과거 시각을 넘기면 "지금" 시각이 돌아온다** → 이벤트가 생성된 시각이
   *    무시되고 핸들러가 실행된 시각으로 판정됐다. 메인 스레드가 바쁠 때(노트가 빽빽할 때)
   *    실제 터치보다 20~50ms **늦게** 판정 = "눌러도 억울하게 틀린다"(2026-10 신고).
   *    특히 16분 따닥의 **두 번째 탭**은 첫 탭 처리로 핸들러가 늦게 돌아 이 편향을 그대로 맞는다.
   *    최대 250ms 과거까지 선형 외삽한다(시계 속도 1±5% → 이 구간 오차 1ms 미만).
   */
  at(wall: number): number | null {
    if (this.wallOrigin !== null) return Math.max(0, (wall - this.wallOrigin) / 1000);
    if (!this.hasAnchor) return null;
    const dt = clamp(
      (wall - this.lastWall) / 1000,
      -PAST_EXTRAPOLATE_SEC,
      this.maxStepSec
    );
    return this.estTime + dt * this.rate();
  }

  /** 지금 이 순간의 게임 시각(렌더 전용 · 단조 증가). 아직 기준이 없으면 null */
  now(wall: number = performance.now()): number | null {
    if (this.wallOrigin !== null) {
      return Math.max(0, (wall - this.wallOrigin) / 1000);
    }
    if (!this.hasAnchor) return null;
    if (this.paused) {
      // 일시정지/버퍼링 — 시계를 얼린다(벽시계로 흘러가면 노트가 혼자 내려간다)
      this.lastWall = wall;
      return this.estTime;
    }
    const dt = clamp((wall - this.lastWall) / 1000, 0, this.maxStepSec);
    const rate = this.rate();
    this.estTime += dt * rate;
    // 흡수한 만큼 오차를 줄인다(지수 감쇠)
    this.errSec -= dt * (rate - 1);
    this.lastWall = wall;
    return this.estTime;
  }
}

export const gameClock = new GameClock();

/**
 * 특정 시각(performance.now 기준)에 대응하는 게임 시각 — **입력 이벤트 전용**.
 *
 * 왜: 핸들러는 이벤트가 생성된 뒤 실행된다(메인 스레드가 바쁘면 10~50ms 늦게). 실행 시각으로
 * 판정하면 두 손가락이 실제로 동시에 닿아도 나중에 처리된 쪽이 늦게 판정된다 = "눌러도 억울하게 틀린다".
 * PointerEvent.timeStamp 는 **이벤트가 생성된 시각**이라 물리적 터치 순간에 가장 가깝다.
 */
export function livePlayTimeAt(wallMs: number, offsetMs = 0): number {
  const t = gameClock.at(wallMs);   // ⚠️ now() 가 아니라 at(): 과거 이벤트 시각을 정확히 환산
  const base = t === null ? gameClock.now() ?? 0 : t;
  return Math.max(0, base) + offsetMs / 1000;
}

/**
 * 이벤트의 timeStamp를 performance.now 기준(ms)으로 정규화한다.
 * - DOMHighResTimeStamp(성능 기준)면 그대로, epoch(ms)면 현재 시각과의 차이로 환산
 * - 250ms보다 오래된 값이거나 미래값이면 이벤트 지연이 비정상 → null(호출부가 현재 시각 사용)
 */
export function normalizeEventTimeStamp(timeStamp: number | undefined, now = performance.now()): number | null {
  if (typeof timeStamp !== "number" || !Number.isFinite(timeStamp)) return null;
  let wall = timeStamp;
  if (timeStamp > 1e12) wall = now - (Date.now() - timeStamp); // epoch → 성능 기준
  const delta = now - wall;
  if (delta < -2 || delta > 250) return null;
  return wall;
}

export function livePlayTime(fallback: number, offsetMs = 0): number {
  const t = gameClock.now();
  const base = t === null ? fallback : Math.max(t, fallback);
  return base + offsetMs / 1000;
}
