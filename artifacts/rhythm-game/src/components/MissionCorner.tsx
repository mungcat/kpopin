import { useCallback, useEffect, useState } from "react";
import { Loader2, Target, Play, RotateCcw } from "lucide-react";
import { useT } from "../i18n";
import { FullBadge } from "./FullBadge";
import { Badge, bestBadge, BADGE_TEXT_COLOR } from "./GradeBadge";
import {
  fetchMission,
  nextGradeHint,
  startMissionRunFlow,
  MISSION_BONUS_TABLE,
  type MissionDifficulty,
  type MissionResponse,
} from "../utils/mission";
import { getMissionRun, missionRunSummary } from "../utils/missionRun";
import { ytThumbUrl } from "../utils/thumbFit";

/**
 * 🎯 위클리 미션 — **랭킹 페이지 하단**에 썸네일 3개 가로 배치 (2026-11-09 종호님 확정)
 *
 * · 위치: 랭킹 탭 최하단(콤보 랭킹 목록·규칙 안내 아래). 홈에는 두지 않는다.
 * · 미션 3곡 = 쉬움(쇼츠) → 어려움(쇼츠) → 롱폼(FULL), 왼쪽부터 고정 순서
 * · 🔴 **3곡을 연속으로 플레이해야 별을 얻는다** — 타일은 상태 표시용이고, 시작은 아래 버튼 하나로만
 *   (재생 큐를 순서대로 채워 리절트의 '다음 곡'이 3곡을 이어받는다 → `utils/missionRun.ts`)
 * · 3곡이 모두 기록되면 일반 리절트 대신 **미션 전용 리절트**(components/MissionResult.tsx)가 뜬다.
 * · **주간 랭킹과 같은 경계(일요일 00:00 KST)에서 자동 초기화** — 유저가 새로고침하는 화면이 아니다.
 *   (곡 선정은 현재 랜덤. 운영 지정으로 바꾸려면 `mission_weeks.songs` JSON 을 교체하면 된다 —
 *    서버 `ensureMissionWeek` 는 **이미 있는 주차 행을 덮어쓰지 않는다**.)
 * · 별(★) = 곡별 **완주** 1개 · 뱃지 = 3곡 합산(올콤보 > 트리플S > 트리플A)
 */

const DIFF_LABEL: Record<MissionDifficulty, string> = {
  easy: "쉬움",
  hard: "어려움",
  longform: "롱폼",
};

export function MissionCorner() {
  const t = useT();
  const [data, setData] = useState<MissionResponse | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await fetchMission());
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 로딩 중엔 자리만 차지하지 않도록 조용히 숨긴다(랭킹 흐름을 깨지 않는다).
  if (state !== "ready" || !data || (data.week.songs?.length ?? 0) === 0) {
    if (state === "loading") {
      return (
        <div className="h-6 flex items-center" data-testid="mission-loading">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-white/25" />
        </div>
      );
    }
    return null;
  }

  const songs = data.week.songs ?? [];
  const me = data.me;
  const badge = me?.badge ?? null;
  const stars = me?.stars ?? 0;
  const total = songs.length;
  /** 🏅 곡 순서대로의 등급 뱃지 — 예전 ★ 자리(헤더)를 그대로 쓴다 (2026-11-10) */
  const grades = songs.map(
    (s) => me?.perSong.find((p) => p.videoId === s.videoId)?.grade ?? null,
  );
  /** 🏅 이번 주 내 **최고 등급 뱃지 하나** (뱃지는 하나만 — 2026-11-10 종호님) */
  const myBest = bestBadge(badge, ...grades);
  const table = data.bonusTable ?? MISSION_BONUS_TABLE;
  const myBonus = me?.bonus ?? 0;

  // 이번 세션의 런 진행(연속 플레이 중 어디까지 했나) — 버튼 라벨에 쓴다
  const run = getMissionRun();
  const runSummary = run && run.weekKey === data.week.key ? missionRunSummary() : null;
  const runStars = runSummary?.stars ?? 0;
  const resuming = runStars > 0 && runStars < total;
  const allCleared = stars >= total;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    await startMissionRunFlow(data.week.key, songs);
    setBusy(false);
  };

  return (
    <section data-testid="mission-corner">
      <div className="flex items-center gap-2 mb-2.5">
        <Target className="w-3.5 h-3.5 text-pink-400" />
        <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">
          {t("위클리 미션")}
        </h2>
        <span
          className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
          style={{
            background: "rgba(255,215,154,0.15)",
            color: "#FFD79A",
            border: "1px solid rgba(255,215,154,0.35)",
          }}
        >
          WEEKLY
        </span>
        <span className="ml-auto flex items-center gap-1">
          {/* 🏅 별(★) 대신 **최고 등급 뱃지 하나만** (2026-11-10 종호님) */}
          <span className="flex items-center gap-1" data-testid="mission-best">
            <Badge value={myBest} size="xs" />
          </span>
          {myBonus > 0 && (
            <span
              className="text-[10px] font-black tabular-nums"
              style={{ color: myBest ? BADGE_TEXT_COLOR[myBest] : "#FFD79A" }}
              data-testid="mission-my-bonus"
            >
              +{myBonus.toLocaleString()}
            </span>
          )}
        </span>
      </div>

      {/* 미션 베네핏 — 짧게 두 줄만 (2026-12-24 종호님: 장황하게 티내지 말고 은근하게) */}
      <div className="mb-2.5 text-[11px] leading-relaxed text-white/45" data-testid="mission-benefit">
        <p className="[word-break:keep-all]">
          {t("미션곡 그레이드만큼 랭킹 추가 점수 (최대 +{max}) · 그 주에만 해당, 일요일 00:00 리셋", {
            max: (table.grade.PERFECT * 3 + table.badge.ALLCOMBO).toLocaleString(),
          })}
        </p>
        <p className="text-white/35 text-[10px] tabular-nums flex flex-wrap gap-x-1.5">
          {[
            `D +${table.grade.D}`,
            `C +${table.grade.C}`,
            `B +${table.grade.B}`,
            `A +${table.grade.A}`,
            `S +${table.grade.S}`,
            `${t("올콤보")} +${table.grade.ALLCOMBO}`,
            `${t("퍼펙트")} +${table.grade.PERFECT}`,
            `${t("뱃지 최대")} +${table.badge.ALLCOMBO}`,
          ].map((item, i) => (
            <span key={item} className="whitespace-nowrap">
              {item}
              {i < 7 ? <span className="text-white/20 ml-1.5">·</span> : null}
            </span>
          ))}
        </p>
      </div>

      {/* 3곡 가로 배치 — 상태 표시용 타일(탭 대상 아님: 따로따로 인정되지 않는다) */}
      <div className="grid grid-cols-3 gap-2">
        {songs.map((song) => {
          const per = me?.perSong.find((p) => p.videoId === song.videoId);
          const cleared = !!per?.cleared;
          const inRun = !!runSummary?.results.some((r) => r.videoId === song.videoId);
          return (
            <div
              key={song.videoId}
              data-testid="mission-song"
              data-cleared={cleared || inRun ? "1" : "0"}
              className="relative rounded-xl overflow-hidden border"
              style={{
                borderColor:
                  cleared || inRun ? "rgba(255,215,154,0.55)" : "rgba(255,255,255,0.10)",
              }}
            >
              <div className="relative w-full" style={{ aspectRatio: "16/10" }}>
                <img
                  src={ytThumbUrl(song.videoId) ?? ""}
                  alt={song.title}
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(180deg, rgba(10,5,16,0.45) 0%, rgba(10,5,16,0) 45%)",
                  }}
                />
                <div className="absolute top-1 left-1 right-1 flex items-start gap-1">
                  <span
                    className="text-[8px] font-black px-1 py-0.5 rounded leading-none shrink-0 whitespace-nowrap"
                    style={{ background: "rgba(255,95,162,0.85)", color: "#2a0b18" }}
                  >
                    {song.order} {t(DIFF_LABEL[song.difficulty])}
                  </span>
                  <span className="flex-1" />
                  {song.full && <FullBadge />}
                </div>
                <span className="absolute bottom-1 right-1 flex">
                  <Badge value={per?.grade ?? null} size="xs" dim={!cleared} />
                </span>
              </div>
              {/* 제목·아티스트·힌트는 이미지 아래 고정 높이 블록 — 뱃지와 겹치지 않는다 (2026-12-27) */}
              <div className="p-1.5" style={{ background: "rgba(10,5,16,0.55)" }}>
                <p className="text-white text-[10px] font-bold leading-tight truncate">
                  {song.title}
                </p>
                <p className="text-white/55 text-[9px] truncate leading-tight">{song.artist}</p>
                <div className="flex items-center gap-1 mt-0.5 h-3">
                  {per?.cleared && (
                    <span
                      className="text-[9px] font-black leading-none tabular-nums"
                      style={{ color: "#FFD79A" }}
                    >
                      {per.accuracy.toFixed(1)}%
                    </span>
                  )}
                  {(per?.bonus ?? 0) > 0 && (
                    <span
                      className="text-[9px] font-black leading-none tabular-nums text-amber-200"
                      data-testid="mission-song-bonus"
                    >
                      +{(per?.bonus ?? 0).toLocaleString()}
                    </span>
                  )}
                </div>
                {(() => {
                  const hint = nextGradeHint(per, table);
                  return (
                    <p
                      className="text-white/45 text-[8px] leading-tight truncate mt-0.5 h-2.5"
                      data-testid="mission-next-grade"
                    >
                      {!hint
                        ? "\u00a0"
                        : per?.cleared
                          ? hint.needAccuracy !== null
                            ? t("다음 {grade} +{bonus} · 정확도 {acc}%↑", {
                                grade: hint.grade,
                                bonus: hint.bonus,
                                acc: hint.needAccuracy,
                              })
                            : t("다음 {grade} +{bonus} · 노미스", {
                                grade: hint.grade,
                                bonus: hint.bonus,
                              })
                          : t("완주하면 +{n}점부터", { n: hint.bonus })}
                    </p>
                  );
                })()}
              </div>
            </div>
          );
        })}
      </div>

      {/* ▶ 시작 버튼 — 풀폭 고대비(작은 회색 칩 금지: 2026-11 UI 취향) */}
      <button
        onClick={() => void start()}
        disabled={busy}
        data-testid="mission-start"
        className="w-full mt-2.5 flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white text-[14px] font-black transition-transform active:scale-[0.99] shadow-lg"
        style={{
          touchAction: "manipulation",
          background: "linear-gradient(90deg, #ff5fa2, #a855f7)",
          boxShadow: "0 6px 20px rgba(255,95,162,0.28)",
          opacity: busy ? 0.7 : 1,
        }}
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : allCleared ? (
          <RotateCcw className="w-4 h-4" />
        ) : (
          <Play className="w-4 h-4" />
        )}
        {allCleared
          ? t("미션 다시 도전 (1곡부터)")
          : resuming
            ? t("이어서 하기 ({n}/3곡부터)", { n: runStars + 1 })
            : t("미션 시작 (3곡 연속)")}
      </button>

      <p className="text-white/25 text-[10px] leading-relaxed mt-1.5">
        {badge
          ? t("3곡 모두 완주 — 뱃지 획득!")
          : t("3곡을 순서대로 연속 플레이해야 뱃지를 받아요 · 따로 하면 인정되지 않아요")}
      </p>
    </section>
  );
}
