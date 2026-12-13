/**
 * ⚡ 피버 모드 (Fever Mode) — 누적 콤보가 임계치를 넘을 때마다
 *    ① 노트 낙하 속도가 오르고 (아래 속도 곡선 참고)
 *    ② 노트 1개당 콤보 증가량이 n배로 커진다.
 *
 * 승급하는 순간 "쿨밤" 버스트 + `FEVER x{n}` 이펙트가 터진다(FeverOverlay).
 *
 * 설계 확정(2026-10 사용자):
 *  - 단계 기준 = **현재 콤보**(미스로 콤보가 끊기면 피버도 해제된다).
 *  - 노트당 콤보 배수 = 단계별 2 → 3 → 4 → 5 → 6배.
 *  - 속도 = **짝수 단계에서만 +0.5배 → 1.0 → 1.5 → 1.5 → 2.0 → 2.0**.
 *    사용자(2026-10): "피버 x2일 때는 속도 유지, x3일 때 +0.5, x4 유지, x5 증가 —
 *    이렇게 짝수 단계에서만 속도 증가하라고" (×N 은 배지의 콤보 배수 = 단계 1~5).
 *    ⚠️ 그래서 **첫 피버(×2)는 속도 변화가 없다**(= 승급 순간 속도 점프로 끊기던 지점이기도 하다).
 *
 * 이 파일은 순수 함수만 둔다(단위 테스트 대상 · 스토어/React 의존 없음).
 */

export interface FeverTier {
  /** 이 단계로 승급하는 콤보 임계치 */
  at: number;
  /** 노트 낙하 속도 배수 (1 = 기본) */
  speed: number;
  /** 노트 1개당 콤보 증가 배수 */
  combo: number;
  /** HUD/이펙트 색상 */
  color: string;
  /** 이펙트 문구(영문 — 한/영 공통 표기) */
  label: string;
}

/** 임계치는 반드시 오름차순. 인덱스+1 = 피버 단계(1~5). */
export const FEVER_TIERS: readonly FeverTier[] = [
  { at: 100, speed: 1.0, combo: 2, color: "#63e6ff", label: "FEVER" },
  { at: 300, speed: 1.5, combo: 3, color: "#7cf7b0", label: "FEVER" },
  { at: 500, speed: 1.5, combo: 4, color: "#ffd166", label: "SUPER FEVER" },
  { at: 1000, speed: 2.0, combo: 5, color: "#ff8ad1", label: "SUPER FEVER" },
  { at: 2000, speed: 2.0, combo: 6, color: "#ff4d6d", label: "ULTRA FEVER" },
] as const;

export const MAX_FEVER_LEVEL = FEVER_TIERS.length;

/** 콤보 → 피버 단계(0 = 피버 아님) */
export function feverLevelForCombo(combo: number): number {
  let lvl = 0;
  for (const t of FEVER_TIERS) {
    if (combo >= t.at) lvl++;
    else break;
  }
  return lvl;
}

/** 단계 → 그 단계의 정의(0이면 null) */
export function feverTier(level: number): FeverTier | null {
  return level <= 0 ? null : FEVER_TIERS[Math.min(level, MAX_FEVER_LEVEL) - 1];
}

/** 단계 → 노트 낙하 속도 배수(0단계 = 1) */
export function feverSpeedMult(level: number): number {
  return feverTier(level)?.speed ?? 1;
}

/** 단계 → 노트 1개당 콤보 증가 배수(0단계 = 1) */
export function feverComboMult(level: number): number {
  return feverTier(level)?.combo ?? 1;
}

/** 다음 단계 임계치(최고 단계면 null) — HUD 진행바용 */
export function nextFeverAt(level: number): number | null {
  return level < MAX_FEVER_LEVEL ? FEVER_TIERS[level].at : null;
}

export interface FeverEvent {
  id: string;
  /** 승급한 단계(1~5) */
  level: number;
  /** 승급 시점의 콤보 */
  combo: number;
  speed: number;
  comboMult: number;
  label: string;
  color: string;
  timestamp: number;
}

/**
 * 콤보 변화 → 승급 이벤트(승급이 없으면 null). 순수 함수.
 * 피버 이벤트는 "단계가 올라간 순간"에만 발생한다(하락은 이벤트 아님).
 */
export function feverEventFor(prevCombo: number, newCombo: number, now: number): FeverEvent | null {
  const prevLvl = feverLevelForCombo(prevCombo);
  const newLvl = feverLevelForCombo(newCombo);
  if (newLvl <= prevLvl) return null;
  const t = FEVER_TIERS[newLvl - 1];
  return {
    id: `f-${now}-${newLvl}-${Math.random().toString(36).slice(2, 7)}`,
    level: newLvl,
    combo: newCombo,
    speed: t.speed,
    comboMult: t.combo,
    label: t.label,
    color: t.color,
    timestamp: now,
  };
}
