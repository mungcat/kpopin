import { useT } from "../i18n";
import type { MissionBadge, MissionGrade } from "../utils/mission";

/**
 * 🏅 개인 업적 뱃지 (2026-11-10 종호님)
 *
 * ① 별(★) 대신 **등급 뱃지**로 표시한다.
 * ② 한 사람에게는 **뱃지를 딱 하나만**(가장 높은 등급) 단다 — 주렁주렁 달지 않는다.
 *    *"뱃지는 하나만 있어야지 제일 높은 그레이드로"* → `badgeRank` 로 최고 하나를 고른다.
 * ③ 그 뱃지는 나만 보는 게 아니라 **랭킹(개인 업적)에도 공개**된다.
 *
 * 서열(높음→낮음): 3곡 합산 `올콤보` > `트리플S` > `트리플A` > 곡별 `프리플` > `올콤보` > `S` > `A` > `B` > `C` > `D`
 * (서버 `lib/db` 의 `MISSION_BEST_RANK` 와 반드시 같은 값으로 유지할 것)
 */
export type BadgeValue = MissionGrade | MissionBadge;

export const BADGE_RANK: Record<string, number> = {
  ALLCOMBO: 10,
  SSS: 9,
  AAA: 8,
  PERFECT: 7,
  S: 6,
  A: 5,
  B: 4,
  C: 3,
  D: 2,
};

export const BADGE_STYLE: Record<BadgeValue, { label: string; bg: string; color: string }> = {
  ALLCOMBO: { label: "올콤보", bg: "linear-gradient(135deg,#FFD79A,#FF5FA2)", color: "#2a0b18" },
  SSS: { label: "트리플S", bg: "linear-gradient(135deg,#B98CFF,#FF5FA2)", color: "#1c0a13" },
  AAA: { label: "트리플A", bg: "linear-gradient(135deg,#7cf7b0,#63e6ff)", color: "#06231a" },
  PERFECT: { label: "프리플", bg: "linear-gradient(135deg,#FFE9B0,#FF9CC8)", color: "#2a0b18" },
  S: { label: "S", bg: "linear-gradient(135deg,#FF9CC8,#FF5FA2)", color: "#2a0b18" },
  A: { label: "A", bg: "linear-gradient(135deg,#CFA8FF,#8B5CF6)", color: "#180a26" },
  B: { label: "B", bg: "linear-gradient(135deg,#9BD8FF,#3B82F6)", color: "#061a2b" },
  C: { label: "C", bg: "linear-gradient(135deg,#DCDCE4,#9CA3AF)", color: "#1a1a22" },
  D: { label: "D", bg: "linear-gradient(135deg,#93939E,#5B5B66)", color: "#0e0e14" },
};

/** 뱃지 그라데이션 대표색 — 뱃지 옆 +점수 텍스트를 같은 색으로 맞출 때 쓴다 */
export const BADGE_TEXT_COLOR: Record<BadgeValue, string> = {
  ALLCOMBO: "#FFD79A",
  SSS: "#B98CFF",
  AAA: "#7CF7B0",
  PERFECT: "#FFE9B0",
  S: "#FF9CC8",
  A: "#CFA8FF",
  B: "#9BD8FF",
  C: "#DCDCE4",
  D: "#A8A8B3",
};

/** 후보 중 **가장 높은 뱃지 하나**만 고른다 (없으면 null) */
export function bestBadge(...cands: (BadgeValue | null | undefined)[]): BadgeValue | null {
  let best: BadgeValue | null = null;
  for (const c of cands) {
    if (!c) continue;
    if (!best || (BADGE_RANK[c] ?? 0) > (BADGE_RANK[best] ?? 0)) best = c;
  }
  return best;
}

export const badgeRankOf = (v: BadgeValue | null | undefined) => (v ? (BADGE_RANK[v] ?? 0) : 0);

type Size = "xs" | "sm" | "md";

const SIZE: Record<Size, { fontSize: number; padding: string; borderRadius: number }> = {
  xs: { fontSize: 8, padding: "2px 4px", borderRadius: 4 },
  sm: { fontSize: 9, padding: "3px 6px", borderRadius: 5 },
  md: { fontSize: 11, padding: "4px 8px", borderRadius: 6 },
};

const base = "font-black leading-none whitespace-nowrap inline-flex items-center align-middle";

/** 뱃지 하나 — `value` 가 없으면(미완주) 점선 빈 뱃지 */
export function Badge({
  value,
  size = "sm",
  dim = false,
  suffix,
}: {
  value: BadgeValue | null;
  size?: Size;
  dim?: boolean;
  suffix?: string;
}) {
  const t = useT();
  const s = SIZE[size];
  if (!value) {
    return (
      <span
        className={base}
        data-testid="badge-none"
        style={{
          ...s,
          background: "rgba(255,255,255,0.05)",
          color: "rgba(255,255,255,0.30)",
          border: "1px dashed rgba(255,255,255,0.20)",
        }}
      >
        {t("미완주")}
      </span>
    );
  }
  const st = BADGE_STYLE[value];
  return (
    <span
      className={base}
      data-testid={`badge-${value}`}
      style={{
        ...s,
        background: st.bg,
        color: st.color,
        opacity: dim ? 0.55 : 1,
        boxShadow: "0 1px 5px rgba(0,0,0,0.35)",
      }}
    >
      {value.length > 1 ? t(st.label) : st.label}
      {suffix ? ` ${suffix}` : ""}
    </span>
  );
}
