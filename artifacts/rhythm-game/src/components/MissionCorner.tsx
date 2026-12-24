import { useCallback, useEffect, useState } from "react";
import { Loader2, Target, Play, RotateCcw } from "lucide-react";
import { useT } from "../i18n";
import { FullBadge } from "./FullBadge";
import { Badge, bestBadge } from "./GradeBadge";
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

/** 🎯 홈 배너 — 미션 버프 안내 + 내 현재 총 추가 점수 (누르면 랭킹 탭 미션 코너로) */
export function MissionBuffBanner({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const [bonus, setBonus] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetchMission()
      .then((d) => {
        if (alive) setBonus(d.me?.bonus ?? 0);
      })
      .catch(() => {
        if (alive) setBonus(null);
      });
    return () => {
      alive = false;
    };
  }, []);
  if (bonus === null) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="mission-buff-banner"
      className="w-full flex items-center gap-2 rounded-2xl border px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
      style={{
        touchAction: "manipulation",
        borderColor: "rgba(255,215,154,0.4)",
        background: "linear-gradient(90deg, rgba(255,95,162,0.16), rgba(255,215,154,0.12))",
      }}
    >
      <Target className="w-4 h-4 shrink-0 text-amber-200" />
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-black text-white truncate">
          {t("🎯 이번 주 미션곡을 깨면 랭킹 추가 점수!")}
        </span>
        <span className="block text-[10px] text-white/50 truncate">
          {bonus > 0
            ? t("내 미션 +{n}점 · 더 좋은 그레이드로 갱신할 수 있어요", { n: bonus.toLocaleString() })
            : t("미션곡을 깨면 추가 점수가 붙어요")}
        </span>
      </span>
      {bonus > 0 && (
        <span className="shrink-0 text-amber-200 text-[12px] font-black tabular-nums">
          +{bonus.toLocaleString()}
        </span>
      )}
    </button>
  );
}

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
          <span
            className="text-[9px] font-black px-1.5 py-0.5 rounded-full tabular-nums"
            style={{
              background: "rgba(255,215,154,0.15)",
              color: "#FFD79A",
              border: "1px solid rgba(255,215,154,0.35)",
            }}
            data-testid="mission-my-bonus"
          >
            {t("미션 +{n}점", { n: myBonus.toLocaleString() })}
          </span>
        </span>
      </div>

      {/*
        🎯 미션 베네핏 소개 (2026-12-24 종호님: *"스크롤 내리면 있는 미션에 해당
        배네핏을 글로 소개해야할듯"*) — 랭킹 행의 "🎯 미션 +650" 칩이 어디서 온
        점수인지, 여기서 글로 풀어준다. 점수는 서버 점수표(table) 그대로 쓴다.
      */}
      <div
        className="rounded-xl border px-3 py-2.5 mb-2.5"
        style={{ borderColor: "rgba(255,215,154,0.35)", background: "rgba(255,215,154,0.07)" }}
        data-testid="mission-benefit"
      >
        <p className="text-[12px] font-black text-amber-200">
          {t("🎯 미션곡을 깨면 랭킹 점수가 올라요")}
        </p>
        <div className="mt-1.5 flex flex-col gap-1 text-[11px] leading-relaxed text-white/60">
          <p>
            {t(
              "이번 주 미션곡 3곡을 완주하면 곡마다 그레이드만큼 추가 점수가 붙어요. D +{d} · C +{c} · B +{b} · A +{a} · S +{s}, 올콤보 +{ac}, 퍼펙트 +{pf}점이에요.",
              {
                d: table.grade.D,
                c: table.grade.C,
                b: table.grade.B,
                a: table.grade.A,
                s: table.grade.S,
                ac: table.grade.ALLCOMBO,
                pf: table.grade.PERFECT,
              },
            )}
          </p>
          <p>
            {t(
              "3곡 모두 A 이상이면 트리플A +{aaa}, 모두 S 이상이면 트리플S +{sss}, 모두 올콤보면 +{ac}점이 더 붙어요. 다 합치면 최대 +{max}점까지 받을 수 있어요.",
              {
                aaa: table.badge.AAA,
                sss: table.badge.SSS,
                ac: table.badge.ALLCOMBO,
                max: (table.grade.PERFECT * 3 + table.badge.ALLCOMBO).toLocaleString(),
              },
            )}
          </p>
          <p>
            {t(
              "추가 점수는 랭킹 최종 점수(기본 콤보 + 미션)에 합산되고, 랭킹 이름 옆 뱃지 옆에 🎯 미션 +점수로 표시돼요.",
            )}
          </p>
          <p>
            {t(
              "곡마다 최고 그레이드 하나만 인정돼요. 그 주 안에서는 다시 도전해 더 좋은 기록으로 갱신할 수 있고, 오른 만큼만 더 붙어요. 추가 점수는 그 주에만 해당해서 매주 일요일 00:00에 랭킹과 함께 리셋돼요.",
            )}
          </p>
        </div>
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
              <div className="relative w-full" style={{ aspectRatio: "16/9" }}>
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
                      "linear-gradient(180deg, rgba(10,5,16,0.55) 0%, rgba(10,5,16,0.05) 40%, rgba(10,5,16,0.85) 100%)",
                  }}
                />
                <div className="absolute top-1 left-1 right-1 flex items-center gap-1">
                  <span
                    className="text-[8px] font-black px-1 py-0.5 rounded leading-none shrink-0"
                    style={{ background: "rgba(255,95,162,0.85)", color: "#2a0b18" }}
                  >
                    {song.order} {t(DIFF_LABEL[song.difficulty])}
                  </span>
                  <span className="flex-1" />
                  {song.full && <FullBadge />}
                </div>
                <span className="absolute top-5 right-1 flex">
                  <Badge value={per?.grade ?? null} size="xs" dim={!cleared} />
                </span>
                <div className="absolute bottom-0 left-0 right-0 p-1.5">
                  <p className="text-white text-[10px] font-bold leading-tight truncate">
                    {song.title}
                  </p>
                  <p className="text-white/55 text-[9px] truncate leading-tight">{song.artist}</p>
                  <div className="flex items-center gap-1 mt-0.5">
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
                    if (!hint) return null;
                    return (
                      <p
                        className="text-white/45 text-[8px] leading-tight truncate mt-0.5"
                        data-testid="mission-next-grade"
                      >
                        {per?.cleared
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
          ? t("3곡 모두 완주 — 뱃지 획득! 추가 점수는 랭킹 최종 점수에 합산돼요")
          : t("3곡을 순서대로 연속 플레이해야 뱃지를 받아요 · 따로 하면 인정되지 않아요")}
      </p>
      <p className="text-white/25 text-[10px] leading-relaxed">
        {t("추가 점수는 그 주에만 해당해요 · 매주 일요일 00:00에 랭킹과 함께 리셋돼요")}
      </p>
    </section>
  );
}
