/**
 * 🎬 캡처(녹화) 모드 파라미터 — **모듈 로드 최초 시점에 스냅샷**을 떠서 보존한다.
 *
 * 왜 필요한가: 앱은 채보를 읽은 뒤 `App.tsx` 에서 `history.replaceState` 로 **주소를 비운다**.
 *   그래서 GamePage/GameEngine 이 마운트될 때는 `location.search` 가 이미 빈 문자열이다
 *   (2026-11-13 실측: 하네스가 `&capture=2&mv=...` 를 붙여도 `new URLSearchParams(location.search)` 가 null).
 * → 이 모듈(번들 로드 시 1회 실행)에서 스냅샷을 떠 두면 컴포넌트가 언제 마운트되든 읽을 수 있다.
 *   ⚠️ 캡처 전용 파라미터만 다룬다 — 일반 플레이 동작에는 영향이 없다.
 */
const KEY = "keybeat_urlsnap";

try {
  if (typeof window !== "undefined" && !sessionStorage.getItem(KEY)) {
    sessionStorage.setItem(KEY, window.location.search || "");
  }
} catch {
  /* ignore */
}

export function captureParams(): URLSearchParams {
  try {
    const s =
      sessionStorage.getItem(KEY) ||
      (typeof window !== "undefined" ? window.location.search : "") ||
      "";
    return new URLSearchParams(s);
  } catch {
    return new URLSearchParams("");
  }
}

/** `""`(일반) · `"1"`(로컬 MV 실시간 캡처) · `"2"`(결정적 스텝 캡처) */
export function captureMode(): string {
  return captureParams().get("capture") || "";
}

/** 캡처용 MV url — `?mv=` 가 있으면 그걸, 없으면 표준 경로(`/pub/mv/<videoId>.mp4`) */
export function captureMvUrl(videoId?: string | null): string {
  if (!captureMode()) return "";
  return captureParams().get("mv") || (videoId ? `/pub/mv/${videoId}.mp4` : "");
}
