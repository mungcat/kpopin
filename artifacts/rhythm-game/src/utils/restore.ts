/**
 * 🛟 쉐어 콤보 보전 (2026-10-24 사용자 확정 사양)
 *
 * - **제안 조건**: 이번 곡에서 **미스로 콤보가 끊긴 판**(미스 1회 이상)이고,
 *   이번 세션에서 아직 지급/사용하지 않았을 때. (미스 횟수는 무관 — 1회든 여러 번이든)
 * - **효과**: 리절트의 쉐어 버튼에 말풍선 "쉐어하면 '{900}부터 다시 시작할 수 있어요 (1회 한정)'" →
 *   실제로 쉐어하면 **끊긴 콤보의 시작값(=이번 곡에 이월해 들어온 콤보)** 으로 되돌리는 '복원권' 1회 지급.
 * - **세션당 1회**: `sessionStorage` 라서 **F5 새로고침으로는 재지급되지 않고**(sessionStorage 유지),
 *   탭을 닫고 새로 열면 새 세션 = 그날에도 다시 1회 가능(사용자 확정으로 허용).
 * - 다음 곡에서는 쉐어 버튼은 그대로 있지만 **보전 제안은 뜨지 않는다**(이미 세션에서 1회 사용).
 */

const CREDIT_KEY = "bmstube_restore_credit";
const GRANTED_KEY = "bmstube_restore_granted";
/** 게임 화면 안내문구 분기용 — 다음 곡이 '쉐어 보전'으로 시작했음을 표시 */
export const RESTORE_ACTIVE_KEY = "bmstube_restore_active";

export interface RestoreCredit {
  /** 복원 지점(콤보) — 끊긴 직전 콤보의 시작값 */
  from: number;
  grantedAt: number;
}

function safeGet(key: string, storage: Storage): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** 이번 세션에서 이미 지급(또는 사용)했는지 */
export function wasGrantedThisSession(): boolean {
  return safeGet(GRANTED_KEY, sessionStorage) === "1";
}

/** 아직 쓰지 않은 복원권 */
export function peekRestore(): RestoreCredit | null {
  try {
    const raw = sessionStorage.getItem(CREDIT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RestoreCredit;
    return typeof parsed?.from === "number" && parsed.from > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 복원권 지급 — 세션당 1회.
 * @returns 지급됐으면 true (이미 지급됐거나 from 이 0 이하면 false)
 */
export function grantRestore(from: number): boolean {
  if (!Number.isFinite(from) || from <= 0) return false;
  try {
    if (wasGrantedThisSession()) return false;
    sessionStorage.setItem(
      CREDIT_KEY,
      JSON.stringify({ from: Math.round(from), grantedAt: Date.now() } satisfies RestoreCredit),
    );
    sessionStorage.setItem(GRANTED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** 복원권 사용 — 다음 곡 시작 콤보로 적용하고 소비한다(없으면 null) */
export function consumeRestore(): RestoreCredit | null {
  const credit = peekRestore();
  if (!credit) return null;
  try {
    sessionStorage.removeItem(CREDIT_KEY);
    sessionStorage.setItem(RESTORE_ACTIVE_KEY, String(credit.from));
  } catch {
    /* noop */
  }
  return credit;
}

/**
 * 보전 제안 자격 — 리절트 화면에서 말풍선을 띄울지.
 *  · 미스 1회 이상(콤보가 끊긴 판) · 이월 콤보가 있어 복원할 값이 존재 · 이번 세션에 아직 지급/사용 전
 */
export function canOfferRestore(missCount: number, carryIn: number): boolean {
  return missCount > 0 && carryIn > 0 && !wasGrantedThisSession() && !peekRestore();
}

/** 게임 화면이 읽고 지우는 '쉐어 보전으로 시작' 표시 */
export function readAndClearRestoreActive(): number | null {
  try {
    const raw = sessionStorage.getItem(RESTORE_ACTIVE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(RESTORE_ACTIVE_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}
