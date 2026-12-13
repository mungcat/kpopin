/**
 * captureNowMs — **캡처 스텝 모드에선 게임 시계**, 일반 플레이에선 실시간(ms).
 *
 * 왜: 스텝 캡처(`capture=2`)는 프레임 1장에 ~90ms 가 걸려 벽시계가 게임 시계보다 5배 빠르다.
 *   실시간(`performance.now()`)에 기대는 시각 연출(이펙트 감쇠·속도 램프·글로우 펄스)은
 *   그대로 두면 **영상에서만** 다르게 보인다(2026-11-13 종호님 지적: 게임 UI 이질감·잔상·타격 이펙트).
 *   → GameEngine 이 스텝 모드에서 `window.__bmsVfxNow`(가상 시각 ms)를 노출하고, 여기서 그걸 우선 쓴다.
 */
export function captureNowMs(): number {
  if (typeof window !== "undefined") {
    const f = (window as unknown as { __bmsVfxNow?: () => number }).__bmsVfxNow;
    if (typeof f === "function") return f();
  }
  return performance.now();
}
