/**
 * 🏁 풀버전 표시 — **마지막 노트 끝 시각 ≥ 95초** = 풀버전(롱폼) 채보.
 * (서버 `durationSec` = 채보 길이, 영상 길이가 아니다. 클라·서버가 `FULL_CHART_SEC` 하나를 공유한다.)
 *
 * 2026-11-09 종호님 정정: 홈 카드에 그라디언트 뱃지를 붙이니 **"요란하다"** →
 *  목록은 플레이리스트 행과 같은 **반투명 칩(롱폼=보라 / 숏폼=핑크)** 을 쓴다(`VersionChip`).
 *  `FullBadge`(고대비 그라디언트)는 플레이 화면 시작 오버레이·PC 정보 바처럼 **한 곳에만 강조**할 때.
 */

import { useT } from "../i18n";

export const FULL_CHART_SEC = 95;

/** 목록 메타(서버 `/charts` 응답) 기준 판정 */
export function isFullChart(
  meta: { durationSec?: number | null } | null | undefined,
): boolean {
  return !!meta && meta.durationSec != null && meta.durationSec >= FULL_CHART_SEC;
}

/** 채보 본문(노트 배열) 기준 판정 — 플레이 화면처럼 메타가 없을 때 */
export function isFullChartByNotes(
  notes: { time?: number; duration?: number }[] | null | undefined,
): boolean {
  if (!notes || notes.length === 0) return false;
  let last = 0;
  for (const n of notes) {
    const end = (Number(n.time) || 0) + (Number(n.duration) || 0);
    if (end > last) last = end;
  }
  return last >= FULL_CHART_SEC;
}

/**
 * 목록용 버전 칩 — **롱폼(풀버전)일 때만** 표시한다.
 * 대부분의 채보가 숏폼이라 숏폼 칩은 전부 붙으면 소음이 된다(2026-11-09 종호님: "숏버전이 대부분이니 롱버전만").
 * 톤은 플레이리스트 행과 동일(반투명·저대비) — 눈에는 띄되 카드를 덮지 않게.
 * `showShort` 를 주면 숏폼도 표시(기본 false).
 */
export function VersionChip({
  durationSec,
  showShort = false,
  className = "",
}: {
  durationSec?: number | null;
  showShort?: boolean;
  className?: string;
}) {
  const t = useT();
  if (durationSec == null) return null;
  const long = durationSec >= FULL_CHART_SEC;
  if (!long && !showShort) return null;
  return (
    <span
      data-testid="version-chip"
      className={`shrink-0 whitespace-nowrap px-1 py-0.5 rounded-md font-black text-[9px] leading-none ${className}`}
      style={
        long
          ? { background: "rgba(168,85,247,0.22)", color: "#d8b4fe" }
          : { background: "rgba(255,95,162,0.20)", color: "#fda4d3" }
      }
    >
      {long ? t("롱폼") : t("숏폼")}
    </span>
  );
}

/** 고대비 그라디언트 뱃지 — 강조가 필요한 한 곳(시작 오버레이·PC 바)에서만 */
export function FullBadge({ className = "" }: { className?: string }) {
  const t = useT();
  return (
    <span
      data-testid="full-badge"
      title={t("풀버전 (롱폼) 채보")}
      className={`shrink-0 font-black rounded leading-none ${className}`}
      style={{
        fontSize: "9px",
        padding: "3px 4px",
        letterSpacing: "0.03em",
        // 골드 → 핑크 그라디언트(브랜드) + 어두운 글자 = 고대비(작은 회색 칩 금지 — 2026-11 UI 취향)
        background: "linear-gradient(135deg,#FFD79A,#FF5FA2)",
        color: "#2a0b18",
      }}
    >
      {t("풀버전")}
    </span>
  );
}
