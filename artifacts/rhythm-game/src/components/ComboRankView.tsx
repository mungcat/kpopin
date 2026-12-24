import { useCallback, useEffect, useState } from "react";
import { Trophy, Loader2, Star, ChevronDown, ChevronUp, Play } from "lucide-react";
import { useT } from "../i18n";
import { fetchTop, type ScoreRow } from "../utils/scores";
import {
  clearFollow,
  followLabel,
  startFollowRun,
  type PlayRow,
} from "../utils/playLog";
import { MissionCorner } from "./MissionCorner";
import { Badge } from "./GradeBadge";
import { ytThumbUrl } from "../utils/thumbFit";

/**
 * 🏆 콤보 랭킹 탭 — 세션 최고 콤보(전곡 통합) 탑10 (2026-10-24 신설)
 *
 * 사용자 확정: 랭킹 기준은 **세션 최고 콤보 · 전곡 통합 하나의 랭킹**,
 * 컨텐츠 인기(주간 랭킹)와는 **별개**(홈의 주간 랭킹 섹션은 그대로 유지).
 */

const medalColor = (rank: number) =>
  rank === 1 ? "#FFD79A" : rank === 2 ? "#D8D8E0" : rank === 3 ? "#E0A96D" : "rgba(255,255,255,0.35)";

/* ------------------------------------------------------------------ */
/* ⏳ 초기화 카운트다운 (2026-12-09 종호님)                              */
/*   · 랭킹 주간 경계 = **KST 일요일 00:00** (서버 kstWeekStart 와 동일)  */
/*   · 표기: 24시간 이상 → `D-N` · 24시간 미만 → 시:분:초(초 단위로 돎)   */
/*           1시간 미만 → 분:초 · 1분 미만 → 초.밀리초 (매 프레임 갱신)   */
/* ------------------------------------------------------------------ */
const KST_MS = 9 * 60 * 60 * 1000;

/** 다음 초기화 시각까지 남은 ms (KST 기준 · 기기 시간대와 무관) */
export function msToNextReset(nowMs: number): number {
  const kst = new Date(nowMs + KST_MS); // KST 벽시계를 UTC 필드로 표현
  const dow = kst.getUTCDay(); // 0 = 일요일
  const daysUntil = (7 - dow) % 7;
  const boundary =
    Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + daysUntil) - KST_MS;
  return (boundary > nowMs ? boundary : boundary + 7 * 86_400_000) - nowMs;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** 남은 ms → 큰 글씨(본문) + 작은 단위 라벨 */
export function formatResetLeft(ms: number): { big: string; unit: string | null } {
  if (ms >= 86_400_000) return { big: `D-${Math.ceil(ms / 86_400_000)}`, unit: null };
  const totalSec = ms / 1000;
  if (ms >= 3_600_000) {
    const s = Math.floor(totalSec);
    return {
      big: `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`,
      unit: null,
    };
  }
  if (ms >= 60_000) {
    const s = Math.floor(totalSec);
    return { big: `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`, unit: null };
  }
  return { big: totalSec.toFixed(3), unit: "초" };
}

/**
 * 한 박스로 합친 상단 헤더 (2026-12-09 종호님)
 *  · 왼쪽 = 랭킹 기준 설명 + 초기화 시각 / 오른쪽 = **큰 카운트다운**
 *  · 새로고침은 페이지 헤더(이번 주 자리 옆)로 이동 → 여기선 안 그린다
 */
function RankHeader() {
  const t = useT();
  const [left, setLeft] = useState(() => msToNextReset(Date.now()));

  useEffect(() => {
    let stop = false;
    let raf = 0;
    let timer: number | undefined;
    const loop = () => {
      if (stop) return;
      const ms = msToNextReset(Date.now());
      setLeft(ms);
      // 1분 미만 = 밀리초 단위(프레임마다) · 그 외엔 초 단위로 충분
      if (ms < 60_000) raf = requestAnimationFrame(loop);
      else timer = window.setTimeout(loop, ms < 3_600_000 ? 250 : 1_000);
    };
    loop();
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
    };
  }, []);

  const { big, unit } = formatResetLeft(left);
  /** 급할수록 색이 뜨거워진다 (1분 미만 = 금색 · 1시간 미만 = 로즈) */
  const color = left < 60_000 ? "#FFD79A" : left < 3_600_000 ? "#ffb0c8" : "#ffd9ea";

  return (
    <div
      className="flex items-center gap-3 rounded-xl border px-3 py-2"
      style={{
        borderColor: "rgba(255,95,162,0.32)",
        background: "linear-gradient(90deg, rgba(255,95,162,0.13), rgba(168,85,247,0.09))",
      }}
      data-testid="rank-reset-banner"
    >
      {/* 왼쪽 = 설명 (왼쪽 정렬) */}
      <div className="min-w-0 flex-1">
        <p className="text-[10px] leading-snug text-white/55">
          {t("최종 점수 = 세션 최고 콤보 + 이번 주 미션 추가 점수예요")}
        </p>
        <p className="mt-0.5 text-[10px] font-bold leading-snug text-white/35">
          {t("매주 일요일 00:00 초기화")}
        </p>
      </div>
      {/* 오른쪽 = 카운트다운 (오른쪽 정렬 · 크게) */}
      <div className="shrink-0 text-right">
        <p className="text-[9px] font-bold leading-none text-white/45">{t("⏳ 초기화까지")}</p>
        <p
          className="mt-1 font-black tabular-nums leading-none"
          style={{ color, fontSize: unit ? 22 : 24 }}
          data-testid="rank-reset-countdown"
          data-mode={left >= 86_400_000 ? "day" : left < 60_000 ? "ms" : "clock"}
        >
          {big}
          {unit ? <span className="text-[11px] font-bold opacity-70">{t("초")}</span> : null}
        </p>
      </div>
    </div>
  );
}

/** 🎯 미션 추가 점수 안내 박스 (접기/펼치기) */
function MissionBonusGuide() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div
      className="rounded-xl border px-3 py-2"
      style={{ borderColor: "rgba(255,215,154,0.35)", background: "rgba(255,215,154,0.07)" }}
      data-testid="mission-bonus-guide"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 text-left"
        style={{ touchAction: "manipulation" }}
      >
        <span className="text-[11px] font-black text-amber-200">
          {t("🎯 주간 미션곡 3곡을 깨면 그레이드만큼 랭킹 점수가 올라요!")}
        </span>
        <ChevronDown
          className={`ml-auto w-3.5 h-3.5 shrink-0 text-white/45 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-1 text-[10px] leading-relaxed text-white/55">
          <p>{t("이번 주 미션곡을 완주하면 곡마다 그레이드에 따라 추가 점수가 붙어요. (D +10 · C +20 · B +40 · A +80 · S +150, 올콤보 +250, 퍼펙트 +400)")}</p>
          <p>{t("3곡 모두 A 이상이면 트리플A +150, 모두 S 이상이면 트리플S +400, 모두 올콤보면 +800이 더 붙어요.")}</p>
          <p>{t("곡마다 최고 그레이드 하나만 인정되고, 그 주 안에서는 더 좋은 기록으로 갱신할 수 있어요. 추가 점수는 매주 일요일 00:00에 랭킹과 함께 리셋돼요. 오토플레이 기록은 인정되지 않아요.")}</p>
        </div>
      )}
    </div>
  );
}

/**
 * 🎯 뱃지 옆 미션 추가 점수 칩 (2026-12-24 종호님: *"랭킹 페이지에 뱃지옆에 +000 점수해서
 * 이 점수가 미션에 귀속된다를 알리고"*) — 오른쪽 작은 분리 표기만으론 출처가 안 읽혀서,
 * 닉네임·뱃지 바로 옆에 "🎯 미션 +650"으로 붙인다. 최종 점수는 오른쪽 큰 숫자 그대로.
 */
function MissionBonusChip({ bonus }: { bonus?: number }) {
  const t = useT();
  if (!bonus || bonus <= 0) return null;
  return (
    <span
      className="ml-1.5 inline-flex items-center align-middle text-[9px] font-black leading-none px-1.5 py-[3px] rounded-full tabular-nums whitespace-nowrap"
      style={{
        background: "rgba(255,215,154,0.16)",
        color: "#FFD79A",
        border: "1px solid rgba(255,215,154,0.45)",
      }}
      data-testid="rank-mission-chip"
      title={t("미션 추가 점수")}
    >
      {t("🎯 미션 +{n}", { n: bonus.toLocaleString() })}
    </span>
  );
}

/** 📜 랭킹 목록 — '더보기' 한 번에 늘어나는 인원 · 최대 인원 (2026-12-09 종호님) */
export const RANK_STEP = 20;
export const RANK_LIST_MAX = 100;

export function ComboRankView() {
  const t = useT();
  const [rows, setRows] = useState<ScoreRow[]>([]);
  const [me, setMe] = useState<ScoreRow | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  /** 지금 몇 명까지 보고 있는가 (기본 10 → 더보기마다 +20 → 최대 100) */
  const [limit, setLimit] = useState(10);
  /** 🎧 펼치기(2026-11-28) — 열린 행의 playKey / 따라하기 상태 */
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** 📜 전곡 보기(2026-12-09 종호님) — '… 외 N곡'을 누르면 **런 전체 곡**을 편다 */
  const [allOpenKey, setAllOpenKey] = useState<string | null>(null);
  /** 💬 메시지 펼치기(2026-12-16 종호님) — 잘린 코멘트를 탭하면 전체가 보이고 다시 탭하면 접힌다 */
  const [openCommentKey, setOpenCommentKey] = useState<string | null>(null);
  const [meCommentOpen, setMeCommentOpen] = useState(false);
  const [following, setFollowing] = useState<string | null>(() => followLabel());

  const load = useCallback(async (n: number) => {
    setState("loading");
    try {
      const data = await fetchTop(n);
      setRows(data.rows ?? []);
      setMe(data.me ?? null);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  /** 행 펼치기 — 🏆 등록 곡 정보는 랭킹 응답에 이미 들어 있어 **추가 요청이 없다** */
  const toggle = useCallback(
    (key: string | null | undefined) => {
      if (!key) return;
      setOpenKey((prev) => (prev === key ? null : key));
    },
    [],
  );

  /** 🏁 따라하기 — 그 순서 그대로 재생 시작 (fromIndex = 그 곡부터) */
  const follow = useCallback(
    async (nickname: string, list: PlayRow[], fromIndex = 0) => {
      const sliced = list.slice(fromIndex);
      if (sliced.length === 0) return;
      const ok = await startFollowRun(nickname, sliced);
      setFollowing(ok ? nickname : null);
      if (!ok) clearFollow();
    },
    [],
  );

  useEffect(() => {
    void load(limit);
  }, [load, limit]);

  /**
   * 🔄 **새로고침 이벤트** (2026-12-09 종호님: 새로고침 버튼을 페이지 헤더 우측으로 옮김)
   *  · 버튼은 MenuPage 헤더('이번 주' 자리 옆)에 있고, 눌리면 이 이벤트로 여기서 다시 불러온다
   *    (뷰 상태를 위로 끌어올리지 않아도 되는 가장 가벼운 연결).
   */
  useEffect(() => {
    const onRefresh = () => void load(limit);
    window.addEventListener("kpopin:refresh-ranking", onRefresh);
    return () => window.removeEventListener("kpopin:refresh-ranking", onRefresh);
  }, [load, limit]);

  /**
   * 🎯 위클리 미션은 **랭킹 최하단**에 있어서 스크롤하지 않으면 존재를 모른다
   * (2026-11-09 종호님: *"랭크 밑에 있으니깐 잘 안 보여서 뭔지 모를 것 같아서"*).
   * 내 기록에 별이 없으면(= 미션 미완주) 도전하기 칩을 띄우고, 누르면 미션 블록까지 내려간다.
   */
  const scrollToMission = useCallback(() => {
    const el = document.querySelector('[data-testid="mission-corner"]');
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  if (state === "loading" && rows.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 text-white/30 text-xs py-12" data-testid="combo-rank-loading">
        <Loader2 className="w-4 h-4 animate-spin" />
        {t("불러오는 중...")}
      </div>
    );
  }

  if (state === "error" && rows.length === 0) {
    return (
      <div className="text-center py-12" data-testid="combo-rank-error">
        <p className="text-white/30 text-xs mb-3">{t("기록을 불러올 수 없어요")}</p>
        <button
          onClick={() => void load(limit)}
          className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white/70 text-[11px] font-bold"
          style={{ touchAction: "manipulation" }}
        >
          {t("다시 시도")}
        </button>
      </div>
    );
  }

  const meInList = me ? rows.some((r) => r.me) : false;
  /** 📜 더 볼 사람이 남았나 — 서버가 limit 만큼 꽉 채워 줬고 아직 상한 전이면 남은 게 있다고 본다 */
  const canMore = rows.length >= limit && limit < RANK_LIST_MAX;
  /** 🏅 개인 업적 = **최고 등급 뱃지 하나만** (별 대신 · 랭킹 공개, 2026-11-10 종호님) */
  const bestOf = (row: ScoreRow | null) => row?.best ?? null;

  return (
    <div className="flex flex-col gap-3" data-testid="combo-rank-view">
      {/* 🏆 기준 설명 + 초기화 카운트다운 + 새로고침 = **한 박스** (2026-12-09 종호님: 공간 절약) */}
      <RankHeader />
      <MissionBonusGuide />

      {me && (
        <div
          className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 border"
          style={{
            borderColor: "rgba(255,95,162,0.45)",
            background: "linear-gradient(90deg, rgba(255,95,162,0.16), rgba(168,85,247,0.12))",
          }}
          data-testid="combo-rank-me"
        >
          <Trophy className="w-4 h-4 text-pink-300 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-white text-xs font-black truncate">
              {t("내 기록")} · {me.rank}{t("위")}
            </p>
            {/* 💬 ID 옆에 코멘트(볼드 아님) + 🏅 미션 뱃지까지 **한 줄에** (2026-11-29 종호님) */}
            <div className="flex items-center gap-1.5 min-w-0">
              <p
                className={`text-white/45 text-[13px] font-normal min-w-0 ${
                  meCommentOpen ? "whitespace-normal break-words" : "truncate"
                }`}
              >
                {me.nickname}
                {me.comment ? (
                  <span
                    className="text-[11px] cursor-pointer"
                    data-testid="my-rank-comment"
                    data-open={meCommentOpen ? "1" : "0"}
                    onClick={() => setMeCommentOpen((v) => !v)}
                    style={{ touchAction: "manipulation" }}
                  >
                    {" "}
                    · {me.comment}
                    <span aria-hidden className="ml-0.5 text-white/30">
                      {meCommentOpen ? "▴" : "▾"}
                    </span>
                  </span>
                ) : null}
              </p>
              {/* 🏅 최고 등급 뱃지 **하나만** 공개 (2026-11-10 종호님) */}
              {bestOf(me) ? (
                <span
                  className="shrink-0 inline-flex items-center"
                  data-testid="my-mission-badge"
                >
                  <Badge value={bestOf(me)} size="xs" />
                </span>
              ) : null}
              {/* 🎯 뱃지 옆 미션 추가 점수 (2026-12-24) */}
              <span className="shrink-0">
                <MissionBonusChip bonus={me.missionBonus} />
              </span>
              {(me.missionBonus ?? 0) === 0 ? (
                <button
                  onClick={scrollToMission}
                  data-testid="mission-cta"
                  className="shrink-0 flex h-[13px] items-center gap-0.5 px-1.5 rounded-full text-white text-[9px] font-black whitespace-nowrap active:scale-[0.97] transition-transform"
                  style={{
                    background: "linear-gradient(90deg,#ff5fa2,#a855f7)",
                    touchAction: "manipulation",
                  }}
                >
                  <Star className="w-2 h-2" />
                  {t("위클리 미션 도전하기")}
                  <span aria-hidden className="opacity-75">↓</span>
                </button>
              ) : null}
            </div>
          </div>
          <div className="text-right shrink-0">
            {me.flagged ? (
              <p
                className="text-rose-300 font-black text-[11px] leading-tight whitespace-nowrap"
                data-testid="my-flagged"
              >
                🚫 {t("어뷰징 감지")}
              </p>
            ) : (
              <>
                <p className="text-pink-200 font-black text-sm tabular-nums" data-testid="my-final-score">
                  {(me.finalScore ?? me.combo).toLocaleString()}
                </p>
                {(me.missionBonus ?? 0) > 0 && (
                  <p className="text-white/40 text-[9px] tabular-nums" data-testid="my-score-breakdown">
                    {t("기본 {base} + 미션 {bonus}", {
                      base: me.combo.toLocaleString(),
                      bonus: (me.missionBonus ?? 0).toLocaleString(),
                    })}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 🚫 내 기록이 어뷰징으로 감지된 경우 — 블라인드 안내 (2026-12-08) */}
      {me?.flagged && (
        <p
          className="text-[11px] leading-relaxed text-rose-200/90 -mt-1"
          data-testid="my-flag-warning"
        >
          {t("🚫 어뷰징이 감지되었습니다 · 24시간 내 삭제될 예정입니다")}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="text-center text-white/25 text-xs py-10" data-testid="combo-rank-empty">
          {t("이번 주 기록이 아직 없어요")}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {rows.map((r, i) => {
            const open = !!r.playKey && openKey === r.playKey;
            /** 📜 전곡 보기 상태 — 이 행의 '… 외 N곡'을 눌렀는가 */
            const showAll = !!r.playKey && allOpenKey === r.playKey;
            const songs = r.songs ?? 0;
            /**
             * 🎧 표시 숫자 = **그 랭킹 등록에 쓰인 '이 순서'(런)의 곡 수** (2026-12-02 종호님:
             *   *"랭킹에 플레이한 곡수만 표현"*). 종전에는 **이번 주 전체 플레이 곡 수**(주간 누적)라
             *   등록 런과 무관한 큰 수(예: 싱싱이 33곡 ← 실제 런은 3곡)가 떠서 헷갈렸다.
             *   → 런 정보가 없을 때만 주간 수로 폴백한다.
             */
            const played = Math.max(r.runTotal ?? 0, (r.runRows ?? []).length) || songs;
            /** 🏁 그 등록이 나온 **런(한 세션의 연속 플레이) 곡 순서** — 펼치기의 본체 */
            const runRows: PlayRow[] = (r.runRows ?? []).map((x) => ({
              chartId: x.chartId,
              videoId: x.videoId,
              title: x.title,
              artist: x.artist,
              score: x.score,
              combo: x.combo,
              accuracy: x.accuracy,
              plays: x.plays,
              firstAt: 0,
              lastAt: 0,
            }));
            const runCount = Math.max(r.runTotal ?? 0, runRows.length);
            // 🚫 어뷰징(블라인드) 행은 펼치지 않는다 — 따라하기도 의미가 없다 (2026-12-08)
            const canOpen = !!r.playKey && runRows.length > 0 && !r.flagged;
            const commentKey = r.playKey ?? `${r.rank}-${r.nickname}-${i}`;
            const commentOpen = openCommentKey === commentKey;
            return (
              <div
                key={`${r.rank}-${r.nickname}-${i}`}
                data-testid="combo-rank-row"
                data-flagged={r.flagged ? "1" : "0"}
                className={`rounded-xl border ${
                  r.flagged
                    ? "border-rose-400/30 bg-rose-500/5"
                    : r.me
                      ? "kp-rank-row"
                      : "border-white/8 bg-white/4"
                }`}
              >
                {/* 헤더 = 클릭하면 펼컨다 (접힘: 몇 곡 플레이 + 🏆 등록 곡) */}
                <button
                  type="button"
                  onClick={() => {
                    if (open) {
                      setAllOpenKey(null); // 행을 접으면 전곡 보기도 함께 접는다
                      // 행을 접으면 메시지도 함께 접는다
                      setOpenCommentKey((cur) => (cur === commentKey ? null : cur));
                    } else {
                      // 💬 행을 펼치면 잘린 메시지도 전체가 보이게 함께 펼친다 (2026-12-16 종호님)
                      //   메시지 끝의 ▾는 긴 메시지에서 잘려 안 보이므로, 행 펼치기가 주 경로다.
                      setOpenCommentKey(commentKey);
                    }
                    toggle(r.playKey);
                  }}
                  data-testid="combo-rank-toggle"
                  aria-expanded={open}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-left ${canOpen ? "" : "cursor-default"}`}
                  style={{ touchAction: "manipulation" }}
                >
                  <span
                    className="w-6 shrink-0 text-center font-black text-xs tabular-nums"
                    style={{ color: medalColor(r.rank) }}
                  >
                    {r.rank}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-white text-[14px] font-bold flex items-center flex-wrap">
                      <span
                        className={`min-w-0 ${
                          commentOpen ? "whitespace-normal break-words" : "truncate"
                        }`}
                      >
                        {r.nickname}
                      </span>
                      {/* 💬 코멘트 = ID 옆 **같은 줄**, 볼드 아님 (2026-11-29 종호님).
                          행을 펼치면 전체가 보이고, 코멘트만 탭해도 펼침/접힘이 된다 (2026-12-16) */}
                      {r.comment && (
                        <span
                          className={`ml-1 text-white/45 text-[11px] font-normal cursor-pointer min-w-0 ${
                            commentOpen ? "whitespace-normal break-words" : "truncate"
                          }`}
                          data-testid="rank-comment"
                          data-open={commentOpen ? "1" : "0"}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenCommentKey(commentOpen ? null : commentKey);
                          }}
                          style={{ touchAction: "manipulation" }}
                        >
                          · {r.comment}
                          <span aria-hidden className="ml-0.5 text-white/30">
                            {commentOpen ? "▴" : "▾"}
                          </span>
                        </span>
                      )}
                      {/* 🏅 개인 업적 = 최고 등급 댓지 **하나만** 공개 (2026-11-10) */}
                      {bestOf(r) && (
                        <span
                          className="ml-1.5 inline-flex items-center align-middle"
                          data-testid="rank-badge"
                        >
                          <Badge value={bestOf(r)} size="xs" />
                        </span>
                      )}
                      {/* 🎯 뱃지 옆 미션 추가 점수 (2026-12-24) */}
                      <MissionBonusChip bonus={r.missionBonus} />
                    </p>
                    {/* 🏆 접힘 요약 — 곡 수 + **랭킹에 등록한 곡** (🚫 블라인드 행은 감춘다) */}
                    {!r.flagged && (r.regTitle || played > 0) ? (
                      <p
                        className="text-white/45 text-[10px] truncate"
                        data-testid="rank-play-summary"
                      >
                        {t("🎧 {n}곡 플레이", { n: played })}
                        {r.regTitle
                          ? ` · 🏆 ${r.regTitle}${
                              r.regScore
                                ? ` · ${t("{n}점", { n: r.regScore.toLocaleString() })}`
                                : ""
                            }`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-right shrink-0">
                    {r.flagged ? (
                      <p
                        className="text-rose-300 font-black text-[11px] leading-tight whitespace-nowrap"
                        data-testid="rank-flagged"
                      >
                        🚫 {t("어뷰징 감지")}
                      </p>
                    ) : (
                      <>
                        <p className="text-white font-black text-xs tabular-nums" data-testid="rank-final-score">
                          {(r.finalScore ?? r.combo).toLocaleString()}
                        </p>
                        {(r.missionBonus ?? 0) > 0 ? (
                          <p className="text-amber-200/70 text-[9px] tabular-nums" data-testid="rank-score-breakdown">
                            {t("기본 {base} + 미션 {bonus}", {
                              base: r.combo.toLocaleString(),
                              bonus: (r.missionBonus ?? 0).toLocaleString(),
                            })}
                          </p>
                        ) : (
                          <p className="text-white/25 text-[9px] tabular-nums">
                            {r.score.toLocaleString()} · {r.accuracy}%
                          </p>
                        )}
                      </>
                    )}
                  </div>
                  {canOpen && (
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 text-white/45 transition-transform ${
                        open ? "rotate-180" : ""
                      }`}
                    />
                  )}
                </button>

                {/* 🚫 어뷰징 감지 안내 — 블라인드 처리된 칸에만 뜬다 (2026-12-08 종호님) */}
                {r.flagged && (
                  <p
                    className="px-3 pb-2.5 text-[11px] leading-relaxed text-rose-200/90"
                    data-testid="rank-flag-warning"
                  >
                    {t("🚫 어뷰징이 감지되었습니다 · 24시간 내 삭제될 예정입니다")}
                  </p>
                )}

                {/*
                  🏁 펼치기 = **그 등록이 나온 런의 곡 순서**
                  (2026-11-28 종호님: *"4곡 플레이해서 랭킹 등록했으면 그 4곡을 리스트로 … 10곡이면 처음 4곡 보여주고 나머진 …"*)
                   · 표시는 **앞 4곡 + "… 외 N곡"**, 따라하기는 런 전체 순서대로.
                */}
                {open && canOpen && (
                  <div className="px-3 pb-3 pt-0.5" data-testid="rank-play-expanded">
                    <p
                      className="text-[10px] font-bold text-white/55 mb-1.5"
                      data-testid="rank-run-head"
                    >
                      {t("🏆 이 순서로 등록 · {n}곡", { n: runCount })}
                    </p>
                    <div
                      className="grid grid-cols-4 gap-x-2 gap-y-2.5"
                      data-testid="rank-play-strip"
                    >
                      {(showAll ? runRows : runRows.slice(0, 4)).map((p, idx) => {
                        const isReg =
                          (!!r.regVideoId && p.videoId === r.regVideoId) ||
                          (!r.regVideoId && !!r.regChartId && p.chartId === r.regChartId);
                        return (
                          <button
                            key={`${p.chartId}-${idx}`}
                            type="button"
                            onClick={() => void follow(r.nickname, runRows, idx)}
                            title={`${p.title}${p.artist ? ` — ${p.artist}` : ""} · ${p.score.toLocaleString()}점`}
                            data-testid="rank-play-song"
                            data-reg={isReg ? "1" : "0"}
                            className="group w-full min-w-0"
                            style={{ touchAction: "manipulation" }}
                          >
                            <span
                              className="relative block w-[60px] h-[60px] mx-auto rounded-lg overflow-hidden border bg-black/40"
                              style={{
                                borderColor: isReg
                                  ? "rgba(255,215,154,0.8)"
                                  : "rgba(255,255,255,0.12)",
                              }}
                            >
                              {p.videoId ? (
                                <img
                                  src={ytThumbUrl(p.videoId) ?? ""}
                                  alt={p.title}
                                  loading="lazy"
                                  className="absolute inset-0 w-full h-full object-cover"
                                />
                              ) : null}
                              <span
                                className="absolute top-0 left-0 text-[9px] font-black leading-none px-1 py-[2px] rounded-br"
                                style={{ background: "rgba(10,5,16,0.82)", color: "#FFD79A" }}
                              >
                                {idx + 1}
                              </span>
                              {isReg && (
                                <span
                                  className="absolute bottom-0 left-0 text-[9px] font-black leading-none px-1 py-[2px] rounded-tr"
                                  style={{ background: "rgba(255,215,154,0.92)", color: "#2a0b18" }}
                                  data-testid="rank-reg-mark"
                                >
                                  🏆
                                </span>
                              )}
                              {p.plays > 1 && (
                                <span
                                  className="absolute bottom-0 right-0 text-[9px] font-black leading-none px-1 py-[2px] rounded-tl"
                                  style={{ background: "rgba(255,95,162,0.9)", color: "#2a0b18" }}
                                >
                                  ×{p.plays}
                                </span>
                              )}
                            </span>
                            <span className="block mt-1 text-center text-[10px] leading-tight text-white/80 font-bold truncate group-hover:text-white">
                              {p.title || "—"}
                            </span>
                            <span className="block text-center text-[9px] leading-tight text-white/40 truncate">
                              {p.artist || ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {/* 📜 '… 외 N곡' → 누르면 **런 전체 곡**이 펼쳐진다 (2026-12-09 종호님) */}
                    {runCount > 4 && !showAll && (
                      <button
                        type="button"
                        onClick={() => setAllOpenKey(r.playKey ?? null)}
                        data-testid="rank-run-more"
                        className="w-full mt-2 py-3 rounded-2xl text-white text-[12px] font-black transition-transform active:scale-[0.99]"
                        style={{
                          touchAction: "manipulation",
                          background: "rgba(255,255,255,0.08)",
                          border: "1px solid rgba(255,255,255,0.14)",
                        }}
                      >
                        {t("… 외 {n}곡 펼치기", { n: Math.max(1, runCount - 4) })}
                      </button>
                    )}
                    {/* 접기 — 전곡을 편 상태에서 **하단**에 (2026-12-09 종호님) */}
                    {showAll && (
                      <button
                        type="button"
                        onClick={() => setAllOpenKey(null)}
                        data-testid="rank-run-collapse"
                        className="w-full mt-2 py-3 rounded-2xl text-white/80 text-[12px] font-black inline-flex items-center justify-center gap-1.5 transition-transform active:scale-[0.99]"
                        style={{
                          touchAction: "manipulation",
                          background: "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.12)",
                        }}
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        {t("접기")}
                      </button>
                    )}
                    {r.regTitle && (
                      <p
                        className="mt-2 text-[10px] text-white/45 leading-relaxed truncate"
                        data-testid="rank-reg-stats"
                      >
                        {`🏆 ${r.regTitle} · ${t("곡 콤보 {n}", { n: (r.regCombo ?? 0).toLocaleString() })} · ${t("정확도 {n}%", { n: r.regAccuracy ?? 0 })} · ${t("{n}점", { n: (r.regScore ?? 0).toLocaleString() })}`}
                      </p>
                    )}
                    {(r.missionBonus ?? 0) > 0 && (
                      <p
                        className="mt-2 text-[10px] text-amber-200/80 leading-relaxed"
                        data-testid="rank-mission-breakdown"
                      >
                        {t("🎯 미션 내역: 곡별 {songs} · 뱃지 +{badge} = +{total}점", {
                          songs: (r.perSongBonus ?? []).map((n) => `+${n}`).join(" / ") || "+0",
                          badge: (r.missionBadgeBonus ?? 0).toLocaleString(),
                          total: (r.missionBonus ?? 0).toLocaleString(),
                        })}
                        {(r.grades ?? []).some(Boolean)
                          ? ` (${(r.grades ?? []).map((g) => g ?? "—").join(" · ")})`
                          : ""}
                      </p>
                    )}
                    {/* 🏁 이 순서대로 따라하기 — 런 전체를 그대로 (역전하는 재미) */}
                    <button
                      type="button"
                      onClick={() => void follow(r.nickname, runRows, 0)}
                      data-testid="rank-follow"
                      className="w-full mt-2.5 flex items-center justify-center gap-2 py-3 rounded-2xl text-white text-[13px] font-black transition-transform active:scale-[0.99]"
                      style={{
                        touchAction: "manipulation",
                        background:
                          following === r.nickname
                            ? "linear-gradient(90deg,#22c55e,#16a34a)"
                            : "linear-gradient(90deg,#ff5fa2,#a855f7)",
                        boxShadow: "0 6px 18px rgba(255,95,162,0.25)",
                      }}
                    >
                      <Play className="w-4 h-4" />
                      {following === r.nickname
                        ? t("{name} 따라하는 중 — 1번부터 다시", { name: r.nickname })
                        : t("이 순서대로 따라하기 ({n}곡)", {
                            n: runCount,
                          })}
                    </button>
                    <p className="mt-1.5 text-white/25 text-[10px] leading-relaxed">
                      {t(
                        "같은 순서로 이어서 재생돼요 · 곡마다 상대 기록이 목표로 뜼고, 리절트에서 역전 여부를 보여줘요",
                      )}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 📜 더보기 / 접기 (2026-12-09 종호님) — 기본 10명 → 누를 때마다 +20명(최대 100) */}
      {rows.length > 0 && (canMore || limit > 10) && (
        <div className="flex flex-col gap-2">
          {canMore && (
            <button
              type="button"
              onClick={() => setLimit((v) => Math.min(RANK_LIST_MAX, v + RANK_STEP))}
              data-testid="rank-load-more"
              className="w-full py-3 rounded-2xl text-white text-[13px] font-black inline-flex items-center justify-center gap-1.5 transition-transform active:scale-[0.99]"
              style={{
                touchAction: "manipulation",
                background: "linear-gradient(90deg, rgba(255,95,162,0.22), rgba(168,85,247,0.18))",
                border: "1px solid rgba(255,95,162,0.35)",
              }}
            >
              <ChevronDown className="w-4 h-4" />
              {t("{n}명 더보기", { n: Math.min(RANK_STEP, RANK_LIST_MAX - limit) })}
              <span className="text-white/45 text-[11px]">
                {t("({n}위까지)", { n: Math.min(RANK_LIST_MAX, limit + RANK_STEP) })}
              </span>
            </button>
          )}
          {limit > 10 && (
            <button
              type="button"
              onClick={() => setLimit(10)}
              data-testid="rank-collapse-list"
              className="w-full py-2.5 rounded-2xl text-white/80 text-[12px] font-black inline-flex items-center justify-center gap-1.5 transition-transform active:scale-[0.99]"
              style={{
                touchAction: "manipulation",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <ChevronUp className="w-3.5 h-3.5" />
              {t("접기 (TOP 10만)")}
            </button>
          )}
        </div>
      )}

      {me && !meInList && (
        <p className="text-white/25 text-[10px] text-center">
          {t("내 기록은 위 카드에서 확인하세요")}
        </p>
      )}
      {/* 🗓️ 초기화 안내는 **상단 카운트다운 배너로 이동** (2026-12-09 종호님) — 하단엔 오토플레이 규칙만 */}
      <div className="pt-1 border-t border-white/6 mt-1">
        <p className="text-white/25 text-[10px] leading-relaxed">
          {t("오토플레이 기록은 랭킹에 올라가지 않아요")}
        </p>
      </div>

      {/* 🎯 위클리 미션 — 랭킹 페이지 **하단** (2026-11-09 종호님: "홈말고 랭킹 하단에")
          · 썸네일 3개 가로 배치 · 새로고침 버튼 없음(주간 랭킹과 같은 시각에 자동 초기화) */}
      <div className="pt-3 border-t border-white/6 mt-1">
        <MissionCorner />
      </div>
    </div>
  );
}
