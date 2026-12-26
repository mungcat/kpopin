import { RotateCcw, Check, Target } from "lucide-react";
import { useT } from "../i18n";
import { FullBadge } from "./FullBadge";
import { Badge, bestBadge } from "./GradeBadge";
import {
  badgeBonus,
  gradeBonus,
  gradeOf,
  type MissionBadge,
  type MissionDifficulty,
  type MissionSubmitResult,
} from "../utils/mission";
import type { MissionRunSummary } from "../utils/missionRun";

/**
 * 🎯 미션 전용 리절트 (2026-11-09 종호님: "세 곡 끝나면 결과나오고 … 리절트를 따로 만들던지")
 *
 * 3곡 연속 진행이 끝나면(3/3 기록) 일반 리절트 **대신** 이 화면이 뜬다.
 * 곡별 결과 + 최종 뱃지 + 다시 도전을 보여줘서 "3곡 완주"를 유도한다.
 * 별/뱃지 판정은 서버가 이미 저장했고, 여기선 이번 런의 결과만 표시한다.
 */

const DIFF_LABEL: Record<MissionDifficulty, string> = {
  easy: "쉬움",
  hard: "어려움",
  longform: "롱폼",
};

/** 런 결과 → 뱃지 (서버 규칙과 동일: 3곡 완주 + 3곡 모두 올콤보 > min≥95 > min≥85) */
export function missionBadgeOf(summary: MissionRunSummary): MissionBadge | null {
  const cleared = summary.results.length;
  if (cleared < summary.songs.length) return null;
  if (summary.results.every((r) => r.allCombo)) return "ALLCOMBO";
  const min = Math.min(...summary.results.map((r) => r.accuracy));
  if (min >= 95) return "SSS";
  if (min >= 85) return "AAA";
  return null;
}

export function MissionResult({
  summary,
  serverBonus,
  onRetry,
  onClose,
}: {
  summary: MissionRunSummary;
  /** 🎯 서버가 계산한 이번 주 총 버프·차액 (도착 전에는 이번 런 기준 표시) */
  serverBonus?: MissionSubmitResult | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const badge = missionBadgeOf(summary);
  const stars = summary.stars;
  const resultOf = (videoId: string) => summary.results.find((r) => r.videoId === videoId);
  /** 🏅 곡별 등급 → **최고 등급 뱃지 하나** (뱃지는 하나만 — 2026-11-10 종호님) */
  const perGrades = summary.songs.map((s) => {
    const r = resultOf(s.videoId);
    return r ? gradeOf(r.accuracy, r.allCombo) : null;
  });
  const best = bestBadge(badge, ...perGrades);
  const localSongBonus = perGrades.reduce((sum, g) => sum + gradeBonus(g), 0);
  const localBadgeBonus = badgeBonus(badge);
  const totalBonus = serverBonus?.bonus ?? Math.min(2000, localSongBonus + localBadgeBonus);
  const shownBadgeBonus = serverBonus?.badgeBonus ?? localBadgeBonus;
  const bonusDelta = serverBonus?.bonusDelta ?? null;

  return (
    <div
      className="kp-glitter fixed inset-0 z-50 bg-[#150a1e] flex flex-col items-center justify-start overflow-y-auto px-5 py-8"
      data-testid="mission-result"
    >
      <div className="w-full max-w-md flex flex-col items-center">
        <div className="flex items-center gap-2 mb-1">
          <Target className="w-5 h-5 text-pink-300" />
          <h1 className="text-white font-black text-lg tracking-tight">{t("위클리 미션")}</h1>
        </div>
        <p className="text-white/45 text-xs mb-5">
          {summary.complete
            ? t("3곡 모두 완주했어요!")
            : t("{n}곡 완주 — 아직 남았어요", { n: stars })}
        </p>

        {/* 🏅 뱃지는 **하나만** — 가장 높은 등급 (별 대신, 2026-11-10 종호님) */}
        <div className="mb-6 h-9 flex items-center justify-center" data-testid="mission-result-badge">
          {best ? (
            <Badge value={best} size="md" suffix={t("달성!")} />
          ) : (
            <span className="text-white/40 text-[11px] font-bold">
              {summary.complete
                ? t("3곡 모두 완주 — 뱃지는 3곡 평균 등급으로 결정돼요")
                : t("3곡을 모두 완주하면 뱃지를 받아요")}
            </span>
          )}
        </div>

        {/* 🎯 미션 추가 점수 — 최종 랭킹 점수에 합산 (그 주에만 해당) */}
        <div
          className="w-full rounded-xl border px-3 py-2.5 mb-4 text-center"
          style={{ borderColor: "rgba(255,215,154,0.45)", background: "rgba(255,215,154,0.08)" }}
          data-testid="mission-result-bonus"
        >
          <p className="text-amber-200 font-black text-sm tabular-nums">
            {bonusDelta !== null && bonusDelta > 0
              ? t("그레이드 상승! +{delta}점 더 받았어요 · 미션 추가 점수 +{total}점", {
                  delta: bonusDelta.toLocaleString(),
                  total: totalBonus.toLocaleString(),
                })
              : t("미션 추가 점수 +{total}점! 랭킹에 반영됐어요 🎉", {
                  total: totalBonus.toLocaleString(),
                })}
          </p>
          {shownBadgeBonus > 0 && (
            <p className="text-white/45 text-[10px] mt-1 tabular-nums">
              {t("뱃지 보너스 +{n}점 포함", { n: shownBadgeBonus.toLocaleString() })}
            </p>
          )}
        </div>

        {/* 곡별 결과 */}
        <div className="w-full flex flex-col gap-2 mb-6">
          {summary.songs.map((song, i) => {
            const r = resultOf(song.videoId);
            return (
              <div
                key={song.videoId}
                data-testid="mission-result-song"
                className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 border"
                style={{
                  borderColor: r ? "rgba(255,215,154,0.45)" : "rgba(255,255,255,0.10)",
                  background: r ? "rgba(255,215,154,0.08)" : "rgba(255,255,255,0.04)",
                }}
              >
                <span
                  className="w-5 h-5 shrink-0 rounded-md text-[10px] font-black flex items-center justify-center"
                  style={{ background: "rgba(255,255,255,0.10)", color: "rgba(255,255,255,0.7)" }}
                >
                  {i + 1}
                </span>
                <span className="text-white/80 text-[11px] font-bold shrink-0">
                  {t(DIFF_LABEL[song.difficulty])}
                </span>
                {song.full && <FullBadge />}
                <div className="min-w-0 flex-1">
                  <p className="text-white text-[12px] font-bold truncate">{song.title}</p>
                  <p className="text-white/40 text-[10px] truncate">{song.artist}</p>
                </div>
                <div className="text-right shrink-0">
                  {r ? (
                    <div className="flex flex-col items-end gap-1">
                      <Badge value={gradeOf(r.accuracy, r.allCombo)} size="sm" />
                      <p className="text-white/35 text-[9px] tabular-nums">
                        {r.accuracy.toFixed(1)}%
                      </p>
                      <p
                        className="text-amber-200 text-[10px] font-black tabular-nums"
                        data-testid="mission-result-song-bonus"
                      >
                        +{(serverBonus?.perSongBonus?.[i] ?? gradeBonus(gradeOf(r.accuracy, r.allCombo))).toLocaleString()}
                      </p>
                    </div>
                  ) : (
                    <p className="text-white/30 text-[10px] font-bold">{t("미완주")}</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* 액션 */}
        <button
          onClick={onRetry}
          data-testid="mission-retry"
          className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white text-[14px] font-black transition-transform active:scale-[0.99] shadow-lg mb-2.5"
          style={{
            touchAction: "manipulation",
            background: "linear-gradient(90deg, #ff5fa2, #a855f7)",
            boxShadow: "0 6px 20px rgba(255,95,162,0.28)",
          }}
        >
          <RotateCcw className="w-4 h-4" />
          {t("미션 다시 도전 (1곡부터)")}
        </button>
        <button
          onClick={onClose}
          data-testid="mission-close"
          className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl text-white/75 text-[13px] font-bold border"
          style={{
            touchAction: "manipulation",
            background: "rgba(255,255,255,0.06)",
            borderColor: "rgba(255,255,255,0.14)",
          }}
        >
          <Check className="w-4 h-4" />
          {t("확인")}
        </button>

        <p className="text-white/25 text-[10px] text-center leading-relaxed mt-4">
          {t("추가 점수는 그 주에만 해당해요 · 매주 일요일 00:00에 랭킹과 함께 리셋돼요")}
        </p>
      </div>
    </div>
  );
}
