import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import {
  Trophy,
  RotateCcw,
  Home,
  ThumbsUp,
  Share2,
  Check,
  Play,
  Music,
  Zap,
  Shuffle,
  Pencil,
  ArrowLeft,
  Rocket,
  Trash2,
  Wrench,
  Flame,
} from "lucide-react";
import {
  saveHighScore,
  loadHighScore,
  getSongId,
  loadChart,
} from "../utils/storage";
import { apiFetch, describePublishError, sanitizePublishTitle } from "../utils/api";
import { generateShareUrl, type LibraryEntry } from "../utils/chartLibrary";
import { setReturnTab } from "../utils/returnTab";
import { getPlayOrigin, clearPlayOrigin } from "../utils/playOrigin";
import { generateDummyChart } from "../utils/chart";
import { PRESET_SONGS, type PresetSong } from "../data/presetSongs";
import { useT } from "../i18n";
import {
  addSessionPlay,
  fetchCommunityCharts,
  getSessionStats,
  loadCommunityChartBody,
  markBadChart,
  pickNextCommunityChart,
  pushPlayedChart,
  type CommunityChartMeta,
  type NextPick,
  type SessionStats,
} from "../utils/autoNext";
// ⭐ 추천(인기차트 등록) ↔ 즐겨찾기 분리 — 2026-11-21 리뉴얼
import {
  getLikedCharts,
  isFavorite,
  isLikedToday,
  likeChart,
  makeFavorite,
  markRecTipSeen,
  sawRecTipToday,
  toggleFavorite,
} from "../utils/favorites";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { RankingRegister } from "../components/RankingRegister";
import { fetchTop, qualifiesForRanking, RANK_CUTOFF, type ScoreRow } from "../utils/scores";
import {
  fetchMission,
  playMissionSong,
  submitMissionResult,
  type MissionSubmitResult,
} from "../utils/mission";
import {
  clearMissionRun,
  isMissionRunSong,
  missionRunJustCompleted,
  missionRunSummary,
  recordMissionRunResult,
  type MissionRunSummary,
} from "../utils/missionRun";
import { MissionResult } from "../components/MissionResult";
// 🚫 세션 집계 규칙 — 오토·에디터/메이킹 테스트는 세션(최고 콤보·이월)에 안 쌓는다 (2026-12-09)
import { countsTowardSession } from "../utils/sessionRule";
// 🛟 쉐어 콤보 보전 (2026-10-24)
import {
  canOfferRestore,
  consumeRestore,
  grantRestore,
  wasGrantedThisSession,
} from "../utils/restore";
// 🎧 아티스트 전곡 재생 큐 (2026-10-24 사용자 요청)
import {
  advancePlayQueue,
  clearPlayQueue,
  peekPlayQueueItem,
  playQueueInfo,
} from "../utils/playQueue";
import { Star, Target } from "lucide-react";
import { ytThumbUrl } from "../utils/thumbFit";
// 🎧 플레이 로그 + 따라하기 목표 (2026-11-28 종호님: 랭킹 펼치기·따라하기)
import { followTargetFor, logPlay, type FollowTarget } from "../utils/playLog";


/** 프리셋 곡 중 방금 한 곡을 뺀 하나 (커뮤니티 채보가 없을 때 폴백) */
function pickPresetNext(currentVideoId: string | null): PresetSong {
  const pool = PRESET_SONGS.filter((s) => s.videoId !== currentVideoId);
  const list = pool.length > 0 ? pool : PRESET_SONGS;
  return list[Math.floor(Math.random() * list.length)];
}

export default function ResultPage() {
  const t = useT();
  const {
    score,
    maxCombo,
    combo,
    carryCombo,
    perfectCount,
    greatCount,
    missCount,
    chart,
    retryFromResult,
    videoId,
    videoTitle,
    setMode,
    resetGame,
    startNextSong,
    setPrecueVideoId,
    setVideoId,
    setVideoTitle,
    setBpm,
    setStartOffset,
    setKeyMode,
    setChart,
    setSelectedSongId,
    setCommunityChartId,
    communityShareUrl,
    setCommunityShareUrl,
    setAutoNextPending,
    setCarryCombo,
    communityChartId,
    editorTest,
    returnToEditor,
    playOrigin,
    setPlayOrigin,
    bpm: sessionBpm,
    keyMode: sessionKeyMode,
    startOffset: sessionStartOffset,
  } = useGameStore(
    useShallow((s) => ({
      score: s.score,
      maxCombo: s.maxCombo,
      combo: s.combo,
      carryCombo: s.carryCombo,
      perfectCount: s.perfectCount,
      greatCount: s.greatCount,
      missCount: s.missCount,
      chart: s.chart,
      retryFromResult: s.retryFromResult,
      videoId: s.videoId,
      videoTitle: s.videoTitle,
      setMode: s.setMode,
      resetGame: s.resetGame,
      startNextSong: s.startNextSong,
      setPrecueVideoId: s.setPrecueVideoId,
      setVideoId: s.setVideoId,
      setVideoTitle: s.setVideoTitle,
      setBpm: s.setBpm,
      setStartOffset: s.setStartOffset,
      setKeyMode: s.setKeyMode,
      setChart: s.setChart,
      setSelectedSongId: s.setSelectedSongId,
      setCommunityChartId: s.setCommunityChartId,
      communityShareUrl: s.communityShareUrl,
      setCommunityShareUrl: s.setCommunityShareUrl,
      setAutoNextPending: s.setAutoNextPending,
      setCarryCombo: s.setCarryCombo,
      communityChartId: s.communityChartId,
      editorTest: s.editorTest,
      returnToEditor: s.returnToEditor,
      playOrigin: s.playOrigin,
      setPlayOrigin: s.setPlayOrigin,
      bpm: s.bpm,
      keyMode: s.keyMode,
      startOffset: s.startOffset,
    })),
  );

  const { autoNextOn, autoNextDelay, setAutoNextOn } = useConfigStore();

  const [prevHighScore, setPrevHighScore] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [liked, setLiked] = useState(false);
  /** ⭐ 내 플레이리스트에 담겼는지 (추천 버튼의 채워진 상태) */
  const [fav, setFav] = useState(false);
  const [liking, setLiking] = useState(false);
  const [likeCount, setLikeCount] = useState<number | null>(null);
  /** 🔥 오늘 이미 추천한 곡인가 — 추천 버튼 잠금(곡마다 하루 1회) */
  const [likedToday, setLikedToday] = useState(false);
  /** 🗨️ 즐겨찾기 해제 확인 팝업 */
  const [unfavConfirmOpen, setUnfavConfirmOpen] = useState(false);
  /** 🗨️ '추천은 하루 한 번만 가능합니다' 안내 팝업 */
  const [likeBlockedOpen, setLikeBlockedOpen] = useState(false);
  /** 💬 '이 버튼을 누르면 인기곡으로 등록됩니다' 말풍선 표시 */
  const [recTip, setRecTip] = useState(false);
  const [copied, setCopied] = useState(false);
  const [session, setSession] = useState<SessionStats>(() => getSessionStats());

  // ══ 🎛️ 메이킹 출신 플레이 (2026-11-07 종호님 요청) ══════════════════════════
  //  메이킹 탭에서 플레이로 들어온 경우, 리절트를 **메이킹 전용 결과**로 바꾼다.
  //    · 스토어 값이 우선, 없으면 sessionStorage 폴백(새로고침·재마운트 대비)
  //    · 메이킹 모드에서는 자동 넘김·랭킹 등록·추천/공유를 모두 끈다(내 채보 테스트 흐름이라 무의미·방해)
  const sessionOrigin = useMemo(() => getPlayOrigin(), []);
  // ⚠️ sessionStorage 값은 **30분 살아남는다** — 그래서 이 플레이가 정말 '그 메이킹 곡'일 때만 신뢰한다.
  //    (2026-11-08 종호님 제보: *"플레이리스트에서 곡을 정해서 들어가니 메이킹에서 했을때 리절트가
  //     나오네? 메이킹 이외의 구간에서 실행한 인게임은 전부 홈하고 동일하기 나와야지?"*)
  //    → 메이킹 테스트 후 30분 안에 **다른 곡**을 틀면 옛 sessionStorage 값이 그대로 쓰여
  //      메이킹 밖 인게임에도 메이킹 전용 리절트가 떴다.
  //    **규칙: 메이킹 탭에서 들어온 플레이가 아니면 무조건 홈과 같은 리절트.**
  const sessionMaking =
    sessionOrigin && videoId && sessionOrigin.vid.replace(/__7k$/i, "") === videoId
      ? sessionOrigin
      : null;
  const making = playOrigin ?? sessionMaking;
  const makingMode = !!making;
  const [makingMsg, setMakingMsg] = useState("");
  const [makingBusy, setMakingBusy] = useState(false);

  // 다음 곡 자동 시작
  const [nextPick, setNextPick] = useState<NextPick | null>(null);
  const [presetNext, setPresetNext] = useState<PresetSong | null>(null);
  const [ready, setReady] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(autoNextDelay);
  const [shuffling, setShuffling] = useState(false);
  /** 🏆 랭킹 등록 단계 — 'register' 면 리절트 대신 등록화면을 먼저 보여준다 (2026-10-24) */
  const [rankPhase, setRankPhase] = useState<"result" | "register">("result");
  const [rankRows, setRankRows] = useState<ScoreRow[]>([]);
  /** 🛟 쉐어 보전: 이번 세션에서 지급됨(말풍선 숨김) · 지급 완료 토스트 */
  const [restoreGranted, setRestoreGranted] = useState(() => wasGrantedThisSession());
  const [restoreToast, setRestoreToast] = useState("");
  /** 🎧 전곡 재생 큐 표시(아티스트명·남은 곡) — 큐가 없으면 null */
  const [queueInfo, setQueueInfo] = useState(() => playQueueInfo());
  /** 지금 준비된 다음 곡이 큐에서 온 것인지 — 넘길 때 큐를 소비한다 */
  const queueNextRef = useRef(false);

  const startedAtRef = useRef(0);
  const firedRef = useRef(false);
  /** 🔀 셔플: 이 결과 화면에서 이미 추천해 보여준 후보(같은 곡이 연속으로 뜨지 않게) */
  const shownNextIdsRef = useRef<Set<string>>(new Set());

  const songId = getSongId(videoId);
  const totalNotes = chart.length;
  const accuracy =
    totalNotes > 0
      ? ((perfectCount * 100 + greatCount * 70) / (totalNotes * 100)) * 100
      : 0;

  const getRank = (acc: number) => {
    if (acc >= 95) return { label: "S", color: "#ff5fa2" };
    if (acc >= 85) return { label: "A", color: "#a855f7" };
    if (acc >= 70) return { label: "B", color: "#22d3ee" };
    if (acc >= 55) return { label: "C", color: "#84cc16" };
    return { label: "D", color: "#ef4444" };
  };

  const rank = getRank(accuracy);
  /**
   * 🛟 쉐어 콤보 보전 — 이번 곡에 **이월해 들어온 콤보**가 복원 지점이다(사용자 확정 "900부터").
   *  제안 자격: 이번 곡에서 콤보가 끊긴 판(미스 1회 이상) + 이번 세션에 아직 지급/사용 전.
   */
  const carryIn = Math.max(0, Math.round(carryCombo || 0));
  /**
   * 🤖 **오토 판 판정** — 지금 오토가 켜져 있는지가 아니라, 이번 곡에서 오토가
   * 노트를 처리한 적이 있는지를 본다(2026-12-23 종호님 신고).
   * 오토로 콤보를 쌓고 매뉴얼로 돌려 끝내도 랭킹·세션·미션·플레이 로그·이월 콤보에서 제외된다.
   */
  const autoTainted = () =>
    useGameStore.getState().autoUsedThisRun || useConfigStore.getState().autoPlay;
  const canOfferShareRestore = canOfferRestore(missCount, carryIn);

  // ── 세션 KPI ──────────────────────────────────────────────
  // session.scores의 마지막 값이 '이번 곡'이다 → 향상도는 그 이전 곡들의 평균과 비교한다.
  const prevScores = session.scores.slice(0, -1);
  const prevAvg =
    prevScores.length > 0 ? prevScores.reduce((a, b) => a + b, 0) / prevScores.length : 0;
  const improvePct = prevAvg > 0 ? ((score - prevAvg) / prevAvg) * 100 : null;
  const judgedTotal = perfectCount + greatCount + missCount;

  useEffect(() => {
    const prev = loadHighScore(songId);
    setPrevHighScore(prev);
    if (score > prev) {
      setIsNewRecord(true);
      saveHighScore(songId, score);
    }
  }, [songId, score]);

  useEffect(() => {
    if (communityChartId) {
      setLiked(getLikedCharts().has(communityChartId));
      setFav(isFavorite(communityChartId, videoId));
      setLikedToday(isLikedToday(communityChartId));
    }
  }, [communityChartId]);

  /**
   * 💬 인기차트 등록 안내 말풍선 (2026-11-21 종호님)
   *  · "사람들이 추천을 누르면 인기차트에 오른다는 걸 모른다" → 리절트에서 **하루 1회**,
   *    🔥추천 버튼 위에 말풍선이 **3초 떴다 사라진다**.
   *  · 메이킹 테스트 플레이에선 띄우지 않는다(추천 버튼 자체가 숨겨짐).
   */
  useEffect(() => {
    if (!ready || makingMode || !communityChartId || sawRecTipToday()) return;
    markRecTipSeen();
    setRecTip(true);
    const timer = window.setTimeout(() => setRecTip(false), 3000);
    return () => window.clearTimeout(timer);
  }, [ready, makingMode, communityChartId]);

  // 결과 화면이 뜰 때 = 1곡 완료. 이력을 남기고 세션 카운터를 올린다.
  // 최종 콤보는 '다음 곡 이어하기'로 넘어가고, 세션 누적 콤보/최고 콤보 KPI에 쓰인다.
  useEffect(() => {
    pushPlayedChart(communityChartId);
    /**
     * 🚫 **오토플레이·에디터/메이킹 테스트 판은 세션 집계에서 제외** (2026-12-09 종호님)
     *
     * 왜: 세션의 `bestCombo` 는 그대로 **랭킹 등록 값**이 되고(`RankingRegister combo={max(session.bestCombo, maxCombo, combo)}`),
     *   `carryCombo` 는 **다음 곡 이월 콤보**가 된다 → 테스트/오토로 부풀린 콤보가 실제 기록·이월로 새어 나갔다.
     *   (실측 신고: `이준서` 1,841 — 같은 기기 정상 플레이 콤보는 5~142뿐)
     *   기록(`logPlay`)·미션·랭킹 자격은 이미 같은 규칙으로 제외하고 있었는데 **세션 집계만 빠져 있었다**.
     */
    const isTestPlay = !countsTowardSession({
      editorTest,
      makingMode,
      autoPlay: autoTainted(),
    });
    if (!isTestPlay) setSession(addSessionPlay(score, combo, maxCombo));
    if (rank.label === "D") markBadChart(communityChartId);
    // 최초 1회만 집계 (score/rank 변경에 반응하면 곡 수가 부풀어 오른다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 🎯 미션 런 진행 기록 (2026-11-09 · 3곡 연속 전용)
   *
   * 미션은 **연속 3곡**으로만 인정된다("따로따로는 못하고") → 런에 포함된 곡일 때만 기록·제출한다.
   *  · 오토플레이 · 메이킹 테스트 · 에디터 테스트 제외(랭킹과 같은 규칙).
   *  · 이 화면이 떴다 = 끝까지 플레이했다 → 완주(★)로 기록.
   *  · 3곡이 모두 채워지면 **미션 전용 리절트**를 띄운다(일반 리절트보다 우선).
   */
  const [missionSummary, setMissionSummary] = useState<MissionRunSummary | null>(null);
  /** 🎯 서버 계산 버프(총합·차액) — 미션 리절트 표시 + 랭킹 자격 판정이 같은 제출을 기다린다 */
  const [missionBonusInfo, setMissionBonusInfo] = useState<MissionSubmitResult | null>(null);
  const missionSubmitRef = useRef<Promise<MissionSubmitResult | null> | null>(null);

  useEffect(() => {
    if (!videoId || editorTest || makingMode) return;
    if (autoTainted()) return;
    if (!isMissionRunSong(videoId)) return; // 미션 런 밖(따로 플레이)은 기록하지 않는다
    const allCombo = totalNotes > 0 && missCount === 0;
    recordMissionRunResult({ videoId, accuracy, rank: rank.label, allCombo });
    missionSubmitRef.current = submitMissionResult({ videoId, accuracy, allCombo }).then(
      (info) => {
        if (info) setMissionBonusInfo(info);
        return info;
      },
    );
    if (missionRunJustCompleted(videoId)) setMissionSummary(missionRunSummary());
    // 최초 1회만 (결과 화면당 1회)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 🔁 미션 다시 도전 — 1곡부터 순서대로 다시 시작 */
  const retryMission = () => {
    const s = missionSummary;
    if (!s) return;
    setMissionSummary(null);
    clearMissionRun();
    void playMissionSong(s.weekKey, s.songs, 0);
  };

  /**
   * 🎧 플레이 로그 + 따라하기 목표 (2026-11-28 종호님)
   *  · 곡을 끝낼 때마다 **조용히** 1회 기록 → 랭킹 행을 펼치면 곡 순서·점수가 나온다(닉네임 등록과 무관).
   *  · 따라하기 중이면 이 곡의 **상대 기록**을 목표로 띄운다 → "역전하는 재미".
   *  · 오토플레이·메이킹/에디터 테스트는 랭킹과 같은 규칙으로 제외한다.
   */
  const [followTarget, setFollowTarget] = useState<FollowTarget | null>(null);
  useEffect(() => {
    if (!videoId || editorTest || makingMode) return;
    if (autoTainted()) return;
    void logPlay({
      chartId: communityChartId,
      videoId,
      title: videoTitle,
      score,
      // 🏆 곡별 기록 콤보 = **그 곡에서 세운 최대 콤보**(maxCombo). 종료 시점의 이어지는 콤보(combo)를
      //   쓰면 콤보가 끊긴 판에서 랭킹에 기록된 최고 콤보와 어긋난다 (2026-11-30 종호님 지적).
      combo: maxCombo,
      accuracy,
    });
    setFollowTarget(followTargetFor(communityChartId, videoId));
    // 최초 1회만 (결과 화면당 1회 · 곡 수/점수가 부풀지 않게)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 🏆 랭킹 등록 자격 판정 — **세션 최고 콤보**가 탑10의 10위 기록을 넘으면 리절트 **전에** 등록화면.
   *  · 탑10이 10개 미만이면 무조건 자격 · 동률은 자격 없음(사용자 확정: "10위 미만이면 이전과 동일")
   *  · 조회 실패(오프라인 등)면 등록화면 없이 기존 리절트로 조용히 진행한다.
   */
  useEffect(() => {
    // ⚠️ 2026-10-25 3차 수정(사용자 신고: "이번 주 첫 플레이인데도 등록화면이 안 뜬다"):
    //    여기에 `if (!communityChartId) return;` 가 있어서 **커뮤니티 채보에서 시작한 곡만** 자격을 검사했다.
    //    홈의 유튜브 링크·자동채보(?json=)·내 플레이리스트 재생은 communityChartId 가 없어
    //    **검사 자체를 건너뛰어** 등록화면이 영영 뜨지 않았다(첫 주 첫 판에서 바로 드러남).
    //    → 랭킹은 **전곡 통합 세션 최고 콤보** 기준이므로 곡 진입 경로와 무관하게 항상 검사한다.
    let alive = true;
    (async () => {
      try {
        // 🤖 **오토플레이 기록은 랭킹 대상이 아니다** (2026-10-24 사용자 지적 → 어뷰징 방지)
        //  → 등록화면 자체를 띄우지 않는다(서버도 autoPlay 플래그를 거부한다).
        if (autoTainted()) return;
        // 🎯 방금 끝낸 미션곡 버프가 먼저 반영돼야 최종 점수 자격 판정이 맞는다
        const submitted = missionSubmitRef.current
          ? await missionSubmitRef.current.catch(() => null)
          : null;
        const { rows, me: mine } = await fetchTop(RANK_CUTOFF);
        if (!alive) return;
        const sessionBest = Math.max(getSessionStats().bestCombo || 0, maxCombo, combo);
        // 🏆 사용자 확정(2026-10-24): **매 곡마다 묻지 않는다.**
        //  "세션 최고 콤보를 달성했다가 그게 끊겼을 때"만 리절트 전에 띄운다 →
        //   ① 이번 곡이 **세션 신기록**을 세웠고 ② 그 콤보가 **끊긴 판**(미스 ≥1)
        //  를 함께 만족할 때만(연속 플레이 중에는 거의 뜨지 않는다 — 사용자 지적 반영).
        //  + 내 기존 기록보다 높을 때만(갱신되지 않으면 등록화면이 무의미 — 2026-10-24 사용자 신고).
        // 🏆 2026-10-25 2차 수정 — 사용자 신고: "방금 첫 시도에도 랭킹화면이 안 떴다".
        //   원인: `songBest > prevSessionBest`(세션 신기록) 요건이 **주간 초기화와 어긋났다** —
        //   지난 주 세션 최고(예: 4566)가 sessionStorage 에 남아 이 조건이 영영 거짓이 됐다.
        //   → 요건을 **제거**하고 자격을 함수 하나로 일원화한다:
        //     **탑10 10위 초과(또는 10개 미만) + 내 기기 기록보다 높음** (사용자 확정 규칙).
        //   세션 통계도 주가 바뀌면 자동 리셋된다(utils/autoNext.ts 의 currentWeekKey).
        // 🎛️ 메이킹 출신 플레이(내 채보 테스트)는 랭킹 등록 대상이 아니다 — 화면을 띄우지 않는다 (2026-11-07)
        // 내 현재 버프: 방금 제출 결과 → 내 랭킹 행 → 미션 조회 순으로 확정한다
        let myBonus = submitted?.bonus ?? mine?.missionBonus ?? null;
        if (myBonus === null) {
          myBonus = await fetchMission()
            .then((d) => d.me?.bonus ?? 0)
            .catch(() => 0);
        }
        if (!alive) return;
        if (
          !makingMode &&
          qualifiesForRanking(sessionBest, rows, mine?.combo ?? 0, myBonus)
        ) {
          setRankRows(rows);
          setRankPhase("register");
        }
      } catch {
        /* noop — 실패해도 게임 흐름은 그대로 */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 다음 곡 미리 고르기 — 최근 재생·D랭크 곡 제외, 실패하면 프리셋으로 폴백
  // (2026-09: autoNextOn 이 꺼져 있어도 **항상 준비**한다. 그래야 결과 화면에서 SPACE/버튼으로
  //  바로 다음 곡을 시작할 수 있다 — 예전엔 자동 넘김이 꺼져 있으면 다음 곡 후보가 아예 없었다)
  useEffect(() => {
    let alive = true;
    (async () => {
      const charts: CommunityChartMeta[] = await fetchCommunityCharts();
      // 🎧 아티스트 전곡 재생 큐가 있으면 그 곡을 최우선으로 준비(2026-10-24)
      const qItem = peekPlayQueueItem();
      if (qItem) {
        // id 로 먼저, 없으면 videoId 로 매칭 — 내 플레이리스트에서 담은 곡은 chartId 가 없을 수 있다
        const meta =
          charts.find((c) => c.id === qItem.id) ??
          charts.find((c) => !!qItem.videoId && c.videoId === qItem.videoId);
        const qBody = meta ? await loadCommunityChartBody(meta) : null;
        if (!alive) return;
        if (meta && qBody) {
          queueNextRef.current = true;
          setNextPick({ chart: meta, body: qBody });
          setPresetNext(null);
          setReady(true);
          return;
        }
      }
      queueNextRef.current = false;
      const pick = await pickNextCommunityChart(charts, communityChartId, {
        exclude: shownNextIdsRef.current,
      });
      if (!alive) return;
      if (pick) setNextPick(pick);
      else setPresetNext(pickPresetNext(videoId));
      setReady(true);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 🔀 추천곡 셔플 (2026-10 사용자 요청)
   * 결과 화면의 'UP NEXT' 후보를 다른 곡으로 바꾼다. 이미 보여준 후보는 제외하므로
   * 누를 때마다 **반드시 다른 곡**이 나온다(후보가 하나뿐이면 그 곡으로 폴백).
   * 카운트다운은 처음부터 다시 센다 — 방금 고른 곡을 놓치지 않게.
   */
  const handleShuffleNext = async () => {
    if (shuffling) return;
    // 🎧 전곡 재생 중이면 셔플로 큐를 비운다(랜덤 추천으로 복귀 = 탈출구)
    clearPlayQueue();
    queueNextRef.current = false;
    setQueueInfo(null);
    // 지금 떠 있는 후보는 다시 뽑지 않는다
    if (nextPick) shownNextIdsRef.current.add(nextPick.chart.id);
    else if (presetNext) shownNextIdsRef.current.add(`preset:${presetNext.videoId}`);

    setShuffling(true);
    try {
      const charts: CommunityChartMeta[] = await fetchCommunityCharts();
      const pick = await pickNextCommunityChart(charts, communityChartId, {
        exclude: shownNextIdsRef.current,
      });
      if (pick) {
        setNextPick(pick);
        setPresetNext(null);
      } else {
        const p = pickPresetNext(videoId);
        shownNextIdsRef.current.add(`preset:${p.videoId}`);
        setPresetNext(p);
        setNextPick(null);
      }
      setReady(true);
      // 새 곡이 준비됐으니 카운트다운 초기화 (터치로 취소된 상태였다면 다시 시작)
      startedAtRef.current = performance.now();
      setSecondsLeft(autoNextDelay);
      setCancelled(false);
    } finally {
      setShuffling(false);
    }
  };

  const nextTitle = nextPick?.chart.title ?? presetNext?.title ?? "";
  const nextVideoId = nextPick?.chart.videoId ?? presetNext?.videoId ?? null;
  const nextArtist = nextPick?.chart.artist ?? presetNext?.artist ?? "";
  const nextBpm = nextPick?.chart.bpm ?? presetNext?.bpm ?? 120;

  /**
   * 🚀 다음 곡 영상을 **미리 cue** (2026-11-18 종호님 신고: *"다음곡 로딩할때 셔플하면 너무 오래걸린다"*)
   *   결과 화면 동안 게임 화면(과 유튜브 플레이어)이 계속 살아 있으므로, 그 플레이어에 **다음 곡**을 미리
   *   cue 해 두면 결과 화면을 보는 동안 영상이 미리 버퍼링된다 → '다음 곡'을 누르면 거의 즉시 시작.
   *   ⚠️ 표시·기록에 쓰는 `videoId` 는 건드리지 않는다(결과 화면 로직·'다시 하기' 오동작 방지).
   */
  useEffect(() => {
    if (!ready) return;
    setPrecueVideoId(nextVideoId ?? null);
  }, [ready, nextVideoId, setPrecueVideoId]);

  /** 결과 화면 어디든 손대면 카운트다운을 멈춘다 (강제 자동재생 방지) */
  const cancelCountdown = () => {
    if (!cancelled) setCancelled(true);
  };

  const goNext = () => {
    if (firedRef.current) return;
    firedRef.current = true;

    // 🔁 이어하기: 이번 곡의 최종 콤보를 다음 곡으로 물려준다(콤보가 끊기지 않고 이어짐).
    // resetGame()이 콤보/이어하기를 0으로 만들기 때문에 그 뒤에 세팅해야 한다.
    // 🛟 쉐어 보전: 지급된 복원권이 있으면 '끊긴 콤보의 시작값'으로 되돌린다(1회 한정 · 사용 후 소비)
    // 🤖 오토 판의 콤보는 다음 곡으로 이월하지 않는다(복원권도 소비하지 않음)
    const credit = autoTainted() ? null : consumeRestore();
    const nextCarry = autoTainted() ? 0 : credit ? credit.from : Math.max(0, combo);
    // 🎧 큐에서 온 다음 곡이면 큐를 한 칸 진행한다(남은 곡 표시 갱신)
    if (queueNextRef.current) {
      advancePlayQueue();
      queueNextRef.current = false;
      setQueueInfo(playQueueInfo());
    }

    if (nextPick) {
      const { chart: meta, body } = nextPick;
      /**
       * 🚀 2026-11-18: `resetGame()` + 개별 setter 로 나눠 쓰면 `videoId === null` 인 렌더가 끼어들어
       *    GamePage 의 `{videoId && <YouTube/>}` 가 언마운트 → 유튜브 플레이어가 처음부터 다시 부팅된다.
       *    한 번의 set 으로 바꿔 iframe 을 살려두면 `cueVideoById` 로 곡만 갈아끼워 훨씬 빠르다.
       */
      startNextSong({
        videoId: body.videoId ?? null,
        videoTitle: body.title || meta.title,
        bpm: body.bpm || meta.bpm,
        startOffset: body.startOffset || 0,
        keyMode: meta.keyMode === 5 ? 5 : 7,
        chart: body.notes,
        communityChartId: meta.id,
        communityShareUrl: meta.shareUrl,
      });
      setCarryCombo(nextCarry);
      setMode("playing");
      apiFetch(`/charts/${meta.id}/play`, { method: "POST" }).catch(() => {});
      return;
    }

    const preset = presetNext ?? pickPresetNext(videoId);
    const saved = loadChart(getSongId(preset.videoId));
    // 위와 같은 이유로 초기화+새 곡 지정을 한 번에 (프리셋 폴백 경로)
    startNextSong({
      videoId: preset.videoId,
      videoTitle: preset.title,
      bpm: preset.bpm,
      chart: saved && saved.length > 0 ? saved : generateDummyChart(180),
    });
    setSelectedSongId(preset.videoId);
    setCarryCombo(nextCarry);
    setMode("playing");
  };

  // 카운트다운: 화면을 만지지 않았을 때만 흐른다 (에디터 테스트 플레이에선 자동 넘김 금지)
  useEffect(() => {
    // ⚠️ 랭킹 등록 화면이 떠 있는 동안에는 카운트다운을 **멈춘다** — 안 멈추면 등록 중에 자동 넘김이
    //    발동해 입력하던 화면이 사라지고 게임으로 끌려간다(2026-10-24 실측으로 발견).
    // 🎛️ 메이킹 출신 플레이면 자동 넘김을 끈다 (내 채보 테스트 흐름을 방해하지 않게 — 2026-11-07)
    if (!autoNextOn || !ready || cancelled || editorTest || makingMode || rankPhase === "register") return;
    startedAtRef.current = performance.now();
    const totalMs = autoNextDelay * 1000;
    setSecondsLeft(autoNextDelay);
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startedAtRef.current;
      const remain = Math.max(0, totalMs - elapsed);
      setSecondsLeft(Math.ceil(remain / 1000));
      if (remain <= 0) {
        window.clearInterval(timer);
        goNext();
      }
    }, 100);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoNextOn, ready, cancelled, autoNextDelay, rankPhase]);

  /**
   * ⌨️ SPACE = 다음 곡 바로 시작 (PC UX, 2026-09 사용자 요청).
   * 자동 넘김이 꺼져 있어도 동작한다(위에서 다음 곡을 항상 준비해 둔다). 결과 화면 어디서든.
   * ⚠️ goNext 는 렌더마다 새로 만들어지므로 ref 로 최신 함수를 잡아 리스너 재등록을 피한다.
   */
  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;
  /** 랭킹 등록 화면 여부 — 클로저에서 최신 값을 읽기 위해 ref 로도 유지 */
  const rankPhaseRef = useRef(rankPhase);
  rankPhaseRef.current = rankPhase;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.code !== "Space") return;
      e.preventDefault(); // 스페이스 스크롤 방지
      if (!ready || editorTest || makingMode || rankPhaseRef.current === "register") return; // 등록화면·준비 전·메이킹 모드 무시
      goNextRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready]);

  const countdownRatio = useMemo(() => {
    if (!ready) return 0;
    return Math.max(0, Math.min(1, secondsLeft / Math.max(1, autoNextDelay)));
  }, [ready, secondsLeft, autoNextDelay]);

  /**
   * 🔥 추천 = 서버 좋아요(주간 인기차트 점수)만. 즐겨찾기와 **완전 분리** (2026-11-21 종호님)
   *  · 곡마다 하루 1회 · 되돌리기 없음 → 이미 오늘 누른 곡은 팝업만 띄운다.
   *  · 플레이 기록이 없으면 서버가 `play_required` 로 거부 → 그 사유를 토스트로 알린다.
   */
  const handleLike = async () => {
    if (!communityChartId || liking) return;

    // 이미 오늘 추천한 곡 → 서버 호출 없이 안내 팝업
    if (likedToday) {
      setLikeBlockedOpen(true);
      return;
    }

    setLiking(true);
    const { counted, reason, weeklyLikes } = await likeChart(communityChartId);
    if (weeklyLikes !== null) setLikeCount(weeklyLikes);

    if (counted) {
      setLiked(true);
      setLikedToday(true);
      setRestoreToast(t("추천 완료! 인기차트에 올랐어요"));
      window.setTimeout(() => setRestoreToast(""), 2600);
    } else if (reason === "already_today") {
      setLikedToday(true);
      setLikeBlockedOpen(true);
    } else if (reason === "play_required") {
      setRestoreToast(t("플레이한 뒤에 추천이 반영돼요"));
      window.setTimeout(() => setRestoreToast(""), 2600);
    } else if (reason === "no_chart") {
      setRestoreToast(t("이 곡은 서버 추천 집계 대상이 아니에요"));
      window.setTimeout(() => setRestoreToast(""), 2600);
    }
    setLiking(false);
  };

  /** ⭐ 즐겨찾기 담기 — 담을 땐 즉시, **해제할 땐 확인 팝업** (2026-11-21) */
  const handleFavorite = () => {
    if (!communityChartId || liking) return;
    if (fav) {
      setUnfavConfirmOpen(true);
      return;
    }
    const item = makeFavorite({
      url: communityShareUrl,
      chartId: communityChartId,
      videoId,
      title: videoTitle,
    });
    setFav(toggleFavorite(item));
  };

  /** 즐겨찾기 해제 확정 */
  const confirmUnfav = () => {
    if (communityChartId) {
      const item = makeFavorite({
        url: communityShareUrl,
        chartId: communityChartId,
        videoId,
        title: videoTitle,
      });
      toggleFavorite(item); // 이미 담겨 있으니 해제된다
    }
    setFav(false);
    setUnfavConfirmOpen(false);
  };

  const handleShare = async () => {
    /**
     * 🔗 공유 (2026-11-10 종호님)
     *  · 링크는 **그 곡 플레이로 바로** 이어진다 — `/api/share?c=<채보id>` → `/?json=/api/charts/<id>/chart`
     *    (예전엔 홈(`/`)으로 보내서 곡을 다시 찾아야 했다)
     *  · 썸네일·제목은 **그 곡** — 서버가 채보에서 아티스트·곡명을 읽어 OG 태그를 만든다
     *  · 문구는 **영어 고정**(해외 팬 타깃) — "누구의 무슨곡, 너도 플레이 해봐!"
     */
    let artist = "";
    let song = videoTitle || "K-pop'in";
    try {
      if (communityChartId || videoId) {
        const list = await fetchCommunityCharts();
        const meta =
          list.find((c) => c.id === communityChartId) ??
          (videoId ? list.find((c) => c.videoId === videoId) : undefined);
        if (meta) {
          artist = (meta.artist || "").trim();
          song = (meta.title || song).trim();
        }
      }
    } catch {
      /* 곡 정보를 못 읽으면 제목만으로 공유한다 */
    }
    const human = artist ? `${artist} '${song}'` : song;
    const shareTitle = `Play ${human} — your turn!`;
    const text = `I just played ${human} on K-pop'in — ${accuracy.toFixed(1)}% · ${rank.label} rank 🎮\nTap the rhythm on your phone — free, no install.\nWhere K-pop is Poppin' 🎶`;
    // 🛣 유입경로(2026-12-05) — 내가 공유한 링크로 들어온 사람을 세려고 `?ref=share` 를 붙인다.
    const sharePageUrl = communityChartId
      ? `${window.location.origin}/s/${encodeURIComponent(communityChartId)}?ref=share`
      : videoId
        ? `${window.location.origin}/api/share?v=${encodeURIComponent(videoId)}&t=${encodeURIComponent(song)}&ref=share`
        : `${window.location.origin}/?ref=share`;

    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, text, url: sharePageUrl });
        // 🛟 쉐어 보전 — 실제로 공유했을 때만 복원권 지급(세션당 1회)
        if (canOfferShareRestore && grantRestore(carryIn)) {
          setRestoreGranted(true);
          setRestoreToast(t("복원권 받았어요 · 다음 곡은 {n}부터!", { n: carryIn.toLocaleString() }));
        }
        return;
      } catch {}
    }

    try {
      // 복사할 때도 멘트를 함께 넣는다(붙여넣기만 하면 영문 소개가 따라간다)
      await navigator.clipboard.writeText(`${text}\n${sharePageUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      // 클립보드 폴백도 '쉐어'로 인정한다(브라우저별 navigator.share 동작 차이 대응)
      if (canOfferShareRestore && grantRestore(carryIn)) {
        setRestoreGranted(true);
        setRestoreToast(t("복원권 받았어요 · 다음 곡은 {n}부터!", { n: carryIn.toLocaleString() }));
      }
    } catch {}
  };

  const handleRetry = () => {
    retryFromResult();
  };

  // ══ 🎛️ 메이킹 전용 동작 4종 (2026-11-07 종호님 요청) ═══════════════════════

  /** ⬅ 메이킹으로 — 뒤로가기와 **같은 목적지**(메이킹 탭). 스토어/세션 표시도 정리한다. */
  const backToMaking = () => {
    clearPlayOrigin();
    setPlayOrigin(null);
    resetGame();
    setReturnTab("making");
    setMode("menu");
  };

  /** ✏️ 편집하기 — 서버가 실어준 편집 URL(medit) 우선, 없으면 `?json=` 경로로 조립 */
  const goEditChart = () => {
    const url =
      making?.edit ||
      (making?.vid ? `?json=/pub/autochart/${encodeURIComponent(making.vid)}.json&edit=1` : "");
    if (!url) return;
    clearPlayOrigin();
    window.location.assign(url);
  };

  /**
   * 🚀 바로 발행 — 에디터의 '저장 & 공개'(POST /charts)와 **완전히 같은 경로**.
   *   ⚠️ 제목·아티스트·BPM·키모드는 플레이 세션 값이 아니라 **서버 파일(SSOT)** 에서 읽는다
   *      (세션엔 유튜브 제목만 있고 아티스트가 없다).
   */
  const publishNow = async () => {
    if (!making?.vid || makingBusy) return;
    if (!confirm(t("이 채보를 커뮤니티에 발행할까요? 발행하면 모두가 플레이할 수 있어요."))) return;
    setMakingBusy(true);
    setMakingMsg(t("발행 중…"));
    try {
      let body: any = null;
      try {
        const r = await fetch(`/pub/autochart/${encodeURIComponent(making.vid)}.json`);
        if (r.ok) body = await r.json();
      } catch {
        /* 파일이 없으면 세션 값으로 폴백 */
      }
      const notes = Array.isArray(body?.notes) ? body.notes : chart;
      const entry: LibraryEntry = {
        id: making.vid,
        videoId: (body?.vid ?? videoId ?? null) as string | null,
        title: sanitizePublishTitle(String(body?.title ?? videoTitle ?? making.vid)),
        artist: String(body?.artist ?? "Unknown"),
        bpm: Number(body?.bpm ?? sessionBpm) || 120,
        startOffset: Number(body?.offset ?? sessionStartOffset) || 0,
        keyMode: Number(body?.km ?? sessionKeyMode) === 7 ? 7 : 5,
        notes,
        noteCount: notes.length,
        savedAt: Date.now(),
      };
      const res = await apiFetch("/charts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: entry.title,
          artist: entry.artist,
          bpm: entry.bpm,
          videoId: entry.videoId,
          noteCount: entry.noteCount,
          keyMode: entry.keyMode,
          notes: entry.notes,
          startOffset: entry.startOffset,
          shareUrl: generateShareUrl(entry),
        }),
      });
      setMakingMsg(
        res.ok
          ? t("발행 완료! 이제 모두가 플레이할 수 있어요 ✅")
          : `${t("발행 실패")}: ${await describePublishError(res)}`,
      );
    } catch {
      setMakingMsg(t("네트워크 오류로 발행에 실패했어요 — 잠시 후 다시 시도해주세요."));
    } finally {
      setMakingBusy(false);
    }
  };

  /** 🗑 삭제 — 메이킹 목록에서 제거(파일은 _trash 로 이동). 성공하면 바로 메이킹으로 복귀 */
  const removeChart = async () => {
    if (!making?.vid || makingBusy) return;
    if (!confirm(t("이 채보를 메이킹 목록에서 삭제할까요?"))) return;
    setMakingBusy(true);
    setMakingMsg(t("삭제 중…"));
    try {
      const r = await fetch("/api/manage/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vid: making.vid, reason: "deleted" }),
      });
      const d = await r.json();
      if (d?.ok) backToMaking();
      else setMakingMsg(`${t("삭제 실패")}: ${d?.error ?? r.status}`);
    } catch {
      setMakingMsg(t("삭제 실패"));
    } finally {
      setMakingBusy(false);
    }
  };

  const handleMenu = () => {
    resetGame();
    setVideoId(null);
    setMode("menu");
  };

  // ══ 🎛️ 메이킹 전용 리절트 (2026-11-07) — 여기서 끝난다(아래 일반 리절트는 렌더하지 않는다) ══
  if (makingMode) {
    const btnBase =
      "w-full flex items-center justify-center gap-2 rounded-2xl font-black active:scale-[0.99] transition-transform";
    return (
      <div
        className="kp-glitter bg-[#150a1e] flex flex-col items-center relative overflow-y-auto overflow-x-hidden px-4 pt-4"
        style={{ minHeight: "100dvh", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 18px)" }}
        data-testid="making-result"
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(124,140,255,0.10)_0%,transparent_60%)] pointer-events-none" />
        <div className="relative z-10 w-full max-w-xs flex flex-col items-center gap-2.5 pt-3 pb-2">
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-indigo-300" />
            <h1 className="text-lg font-black tracking-widest text-white">{t("메이킹 결과")}</h1>
          </div>
          <p className="text-[10px] text-white/40" data-testid="making-vid">
            {making?.vid}
          </p>

          <div
            className="w-full rounded-2xl px-4 py-3"
            style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.10)" }}
          >
            <div className="flex items-end justify-center gap-1.5">
              <span className="text-3xl font-black text-white tabular-nums" data-testid="making-score">
                {score.toLocaleString()}
              </span>
              <span className="text-sm font-black mb-0.5" style={{ color: rank.color }}>
                {rank.label}
              </span>
            </div>
            <div className="flex items-center justify-center gap-3 mt-1.5 text-[11px] font-bold text-white/70">
              <span>
                {t("정확도")} {accuracy.toFixed(1)}%
              </span>
              <span className="text-white/20">·</span>
              <span>
                {t("콤보")} {maxCombo.toLocaleString()}x
              </span>
            </div>
            <div className="flex items-center justify-center gap-2.5 mt-1.5 text-[10px] font-bold">
              <span className="text-emerald-300">PERFECT {perfectCount}</span>
              <span className="text-sky-300">GREAT {greatCount}</span>
              <span className="text-rose-300">MISS {missCount}</span>
            </div>
          </div>

          {makingMsg && (
            <p
              className="text-[11px] font-bold text-center leading-snug"
              style={{ color: "#d8b4fe" }}
              data-testid="making-msg"
            >
              {makingMsg}
            </p>
          )}

          {/* ⬅ 메이킹으로 — 가장 크게 (사용자 취향: 크고 눈에 띄게) */}
          <button
            onClick={backToMaking}
            data-testid="making-back"
            className={`${btnBase} py-3.5 text-white text-sm`}
            style={{
              touchAction: "manipulation",
              background: "linear-gradient(90deg,#7c8cff,#22d3ee)",
              boxShadow: "0 6px 20px rgba(124,140,255,0.30)",
            }}
          >
            <ArrowLeft className="w-4 h-4" />
            {t("메이킹으로 돌아가기")}
          </button>

          <div className="grid grid-cols-3 gap-2 w-full">
            <button
              onClick={goEditChart}
              data-testid="making-edit"
              className="flex flex-col items-center justify-center gap-1 py-3 rounded-2xl text-white/90 text-[11px] font-black active:scale-[0.98] transition-transform"
              style={{
                touchAction: "manipulation",
                background: "rgba(168,85,247,0.20)",
                border: "1px solid rgba(168,85,247,0.45)",
              }}
            >
              <Pencil className="w-4 h-4 text-violet-100" />
              {t("편집하기")}
            </button>
            <button
              onClick={publishNow}
              disabled={makingBusy}
              data-testid="making-publish"
              className="flex flex-col items-center justify-center gap-1 py-3 rounded-2xl text-white/90 text-[11px] font-black active:scale-[0.98] transition-transform disabled:opacity-50"
              style={{
                touchAction: "manipulation",
                background: "rgba(61,220,151,0.18)",
                border: "1px solid rgba(61,220,151,0.45)",
              }}
            >
              <Rocket className="w-4 h-4 text-emerald-100" />
              {t("바로 발행")}
            </button>
            <button
              onClick={removeChart}
              disabled={makingBusy}
              data-testid="making-delete"
              className="flex flex-col items-center justify-center gap-1 py-3 rounded-2xl text-white/90 text-[11px] font-black active:scale-[0.98] transition-transform disabled:opacity-50"
              style={{
                touchAction: "manipulation",
                background: "rgba(255,107,107,0.16)",
                border: "1px solid rgba(255,107,107,0.45)",
              }}
            >
              <Trash2 className="w-4 h-4 text-rose-200" />
              {t("삭제")}
            </button>
          </div>

          <button
            onClick={handleRetry}
            data-testid="making-retry"
            className={`${btnBase} py-3 text-white/80 text-[12px]`}
            style={{
              touchAction: "manipulation",
              background: "rgba(255,255,255,0.07)",
              border: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <RotateCcw className="w-4 h-4" />
            {t("다시하기")}
          </button>
        </div>
      </div>
    );
  }

  // 🎯 미션 3곡 완주 → **미션 전용 리절트** (일반 리절트·랭킹 등록보다 먼저)
  if (missionSummary) {
    return (
      <MissionResult
        summary={missionSummary}
        serverBonus={missionBonusInfo}
        onRetry={retryMission}
        onClose={() => setMissionSummary(null)}
      />
    );
  }

  // 🏆 자격을 통과했으면 **리절트 직전에** 등록화면을 먼저 (건너뛰기 버튼은 화면 안에서 항상 노출)
  if (rankPhase === "register") {
    return (
      <RankingRegister
        combo={Math.max(session.bestCombo || 0, maxCombo, combo)}
        score={score}
        accuracy={accuracy}
        chartId={communityChartId}
        videoId={videoId}
        rows={rankRows}
        onDone={() => setRankPhase("result")}
      />
    );
  }

  return (
    <div
      className="kp-glitter bg-[#150a1e] flex flex-col items-center relative overflow-y-auto overflow-x-hidden px-4 pt-4"
      style={{
        minHeight: "100dvh",
        // 아이폰 홈바/브라우저 하단 UI에 '공유' 버튼이 가려지는 문제 방지
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)",
      }}
      onPointerDown={cancelCountdown}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(255,95,162,0.08)_0%,transparent_60%)] pointer-events-none" />

      {restoreToast && (
        <div
          className="fixed left-1/2 bottom-24 z-50 px-3.5 py-2 rounded-2xl text-[11px] font-bold"
          style={{
            transform: "translateX(-50%)",
            background: "rgba(21,10,30,0.96)",
            border: "1px solid rgba(255,215,154,0.5)",
            color: "#FFD79A",
          }}
          data-testid="restore-toast"
        >
          {restoreToast}
        </div>
      )}

      {/* 🗨️ 즐겨찾기 해제 확인 팝업 (2026-11-21) */}
      <ConfirmDialog
        open={unfavConfirmOpen}
        testId="unfav-confirm"
        message={t("즐겨찾기를 해제할까요?")}
        confirmLabel={t("해제")}
        cancelLabel={t("취소")}
        onConfirm={confirmUnfav}
        onCancel={() => setUnfavConfirmOpen(false)}
      />

      {/* 🗨️ 추천 하루 1회 안내 팝업 */}
      <ConfirmDialog
        open={likeBlockedOpen}
        testId="like-blocked"
        message={t("추천은 하루 한 번만 가능합니다")}
        confirmLabel={t("확인")}
        onConfirm={() => setLikeBlockedOpen(false)}
        onCancel={() => setLikeBlockedOpen(false)}
      />

      {/* 종료(홈) — 연속 플레이를 유도하기 위해 작게, 모서리로 밀어둔다 */}
      <button
        onClick={handleMenu}
        aria-label={t("종료하고 홈으로")}
        title={t("종료 (홈으로)")}
        className="absolute top-3 right-3 z-20 w-8 h-8 flex items-center justify-center rounded-xl bg-white/5 border border-white/10 text-white/35 hover:text-white hover:bg-white/10 active:bg-white/15 transition-all"
        style={{ touchAction: "manipulation" }}
      >
        <Home className="w-3.5 h-3.5" />
      </button>

      {/* ✏️ 편집으로 — 에디터에서 '테스트'로 들어온 경우, 채보를 그대로 두고 편집 화면으로 복귀 */}
      {editorTest && (
        <button
          onClick={returnToEditor}
          aria-label={t("편집으로 돌아가기")}
          title={t("편집으로 돌아가기")}
          data-testid="back-to-editor"
          className="absolute top-3 left-3 z-20 h-8 px-3 flex items-center gap-1.5 rounded-xl bg-pink-500/20 border border-pink-400/40 text-pink-100 text-xs font-bold hover:bg-pink-500/30 active:bg-pink-500/40 transition-all"
          style={{ touchAction: "manipulation" }}
        >
          <Pencil className="w-3.5 h-3.5" />
          {t("편집으로")}
        </button>
      )}

      <div className="relative z-10 w-full max-w-xs flex flex-col items-center gap-2.5 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-yellow-400" />
          <h1 className="text-xl font-black tracking-widest text-white">RESULT</h1>
        </div>

        {/* 연속 플레이 KPI — 이 곡 MAX COMBO / 세션 최고 콤보 / 세션 최고점
            (2026-10: 사용자 지시로 '이어하기 누적 콤보'(사실상 이 곡 maxCombo)를 MAX COMBO 로 바로잡고,
             '몇 곡 연속'은 바로 아래 점수 카드에 크게 표시한다) */}
        {session.plays >= 2 && (
          <div
            className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[10px] font-bold tracking-wide text-white/45"
            data-testid="session-line"
          >
            <span className="text-violet-300/90" data-testid="session-max-combo">
              {t("MAX COMBO {n}x", { n: maxCombo.toLocaleString() })}
            </span>
            <span className="text-white/15">·</span>
            <span>{t("세션 최고 콤보 {n}", { n: session.bestCombo.toLocaleString() })}</span>
            <span className="text-white/15">·</span>
            <span>{t("세션 최고점 {n}", { n: session.bestScore.toLocaleString() })}</span>
          </div>
        )}

        {videoTitle && (
          <p className="text-white/40 text-[11px] tracking-wide text-center truncate max-w-full">
            ♪ {videoTitle}
          </p>
        )}

        {/* 🏁 따라하기 목표 (2026-11-28) — 상대가 이 곡을 끝낸 기록과 비교해서 역전 여부를 바로 보여준다 */}
        {followTarget &&
          (() => {
            const diff = combo - followTarget.combo;
            const beating = diff >= 0;
            const accent = beating ? "#86efac" : "#FFD79A";
            return (
              <div
                className="w-full rounded-xl px-3 py-2 border"
                data-testid="follow-chip"
                style={{
                  borderColor: beating ? "rgba(34,197,94,0.5)" : "rgba(255,255,255,0.12)",
                  background: beating
                    ? "linear-gradient(90deg, rgba(34,197,94,0.18), rgba(16,185,129,0.10))"
                    : "rgba(255,255,255,0.04)",
                }}
              >
                <div className="flex items-center gap-2">
                  <Target className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                  <p className="min-w-0 flex-1 text-[10px] font-bold truncate text-white/75">
                    {t("따라하기 · {name}", { name: followTarget.nickname })}
                    {followTarget.title ? (
                      <span className="font-normal text-white/35"> · {followTarget.title}</span>
                    ) : null}
                  </p>
                  <p
                    className="shrink-0 text-[11px] font-black tabular-nums"
                    style={{ color: accent }}
                  >
                    {beating
                      ? diff === 0
                        ? t("동률")
                        : t("역전! +{n}", { n: diff.toLocaleString() })
                      : t("{n} 부족", { n: Math.abs(diff).toLocaleString() })}
                  </p>
                </div>
                <p className="mt-0.5 text-[9px] tabular-nums text-white/40">
                  {t("콤보 목표 {a} · 나 {b}", {
                    a: followTarget.combo.toLocaleString(),
                    b: combo.toLocaleString(),
                  })}
                  {" · "}
                  {t("점수 목표 {a} · 나 {b}", {
                    a: followTarget.score.toLocaleString(),
                    b: score.toLocaleString(),
                  })}
                </p>
              </div>
            );
          })()}

        {/* 상단 성과 — 랭크+점수를 한 줄로 합쳐 세로 길이를 줄인다(모바일 하단 공유 버튼이 잘리지 않게) */}
        <div className="w-full kp-photocard rounded-2xl px-3 py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <div
                className="text-5xl font-black leading-none"
                style={{
                  color: rank.color,
                  textShadow: `0 0 30px ${rank.color}, 0 0 60px ${rank.color}44`,
                }}
              >
                {rank.label}
              </div>
              <div className="min-w-0">
                <div className="text-white/40 text-[10px] tracking-widest">SCORE</div>
                <div className="text-2xl font-black text-pink-300 tabular-nums leading-tight">
                  {score.toLocaleString()}
                </div>
              </div>
            </div>
            {isNewRecord && (
              <div
                className="shrink-0 text-[10px] font-black tracking-widest px-2 py-1 rounded-lg border"
                style={{
                  color: "#fbbf24",
                  borderColor: "#fbbf2455",
                  background: "#fbbf2411",
                  animation: "pulse-text 1s ease-in-out infinite",
                }}
              >
                NEW RECORD!
              </div>
            )}
          </div>

          {/* 개인 최고 / 평균 대비 향상 / 이어받은 콤보 */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-white/35">
            {prevHighScore > 0 && (
              <span>
                {isNewRecord ? t("이전 기록") : t("최고 기록")} {prevHighScore.toLocaleString()}
              </span>
            )}
            {improvePct !== null && (
              <>
                <span className="text-white/15">·</span>
                <span
                  className={improvePct >= 0 ? "text-emerald-300/80" : "text-rose-300/70"}
                  data-testid="improve-pct"
                >
                  {t("평균 대비")} {improvePct >= 0 ? "+" : ""}
                  {improvePct.toFixed(0)}%
                </span>
              </>
            )}
            {/* 이어하기 콤보 대신 '몇 곡 연속으로 하고 있는지'를 보여준다 (2026-10 사용자 지시) */}
            {session.plays >= 2 && (
              <>
                <span className="text-white/15">·</span>
                <span
                  className="flex items-center gap-1 text-amber-300/90 font-bold"
                  data-testid="streak"
                >
                  <Zap className="w-3 h-3 text-yellow-400" />
                  {t("연속 {n}곡", { n: session.plays })}
                </span>
              </>
            )}
          </div>

          <div className="mt-2 grid grid-cols-4 gap-1.5 text-center">
            <div className="bg-white/5 rounded-lg py-1">
              <div className="text-white/35 text-[9px]">ACCURACY</div>
              <div className="text-sm font-bold text-white tabular-nums">{accuracy.toFixed(1)}%</div>
            </div>
            <div className="bg-white/5 rounded-lg py-1">
              <div className="text-white/35 text-[9px]">MAX COMBO</div>
              <div className="text-sm font-bold text-violet-300 tabular-nums">{maxCombo}x</div>
            </div>
            <div className="bg-pink-500/10 rounded-lg py-1">
              <div className="text-pink-400/80 text-[9px] font-semibold">PERFECT</div>
              <div className="text-sm font-black text-pink-300 tabular-nums">{perfectCount}</div>
            </div>
            <div className="bg-violet-500/10 rounded-lg py-1">
              <div className="text-violet-400/80 text-[9px] font-semibold">GREAT</div>
              <div className="text-sm font-black text-violet-300 tabular-nums">{greatCount}</div>
            </div>
          </div>

          <div className="mt-1.5 flex items-center justify-center gap-2.5 text-[10px] font-bold">
            <span className="text-red-400/80">MISS {missCount}</span>
            <span className="text-white/20">·</span>
            <span className="text-white/40">{t("판정 {n}건", { n: judgedTotal })}</span>
            {missCount > 0 && judgedTotal > 0 && (
              <>
                <span className="text-white/20">·</span>
                <span className="text-white/40">
                  {t("정확 판정 {n}%", { n: Math.round(((perfectCount + greatCount) / judgedTotal) * 100) })}
                </span>
              </>
            )}
          </div>
        </div>

        {/* 다음 곡 자동 시작 (유튜브 오토플레이식 연속 플레이) */}
        {autoNextOn && (
          <div
            className="w-full rounded-2xl border border-white/10 overflow-hidden"
            style={{ background: "rgba(10,10,30,0.85)" }}
            data-testid="autonext-panel"
          >
            <div className="px-3 pt-2.5 pb-2">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-white/40 text-[10px] font-bold tracking-widest">
                  UP NEXT
                </span>
                {queueInfo && (
                  <span
                    className="text-[10px] font-bold text-pink-200/90 truncate max-w-[42%]"
                    data-testid="queue-badge"
                    title={`${queueInfo.label} ${t("전곡 재생")}`}
                  >
                    🎧 {queueInfo.label} · {t("남은 {n}곡", { n: queueInfo.remaining })}
                  </span>
                )}
                {ready && !cancelled ? (
                  <span className="text-pink-300 text-[10px] font-bold">
                    {t("{n}초 뒤 다음 곡", { n: secondsLeft })}
                  </span>
                ) : cancelled ? (
                  <span className="text-white/30 text-[10px]">{t("자동 넘김 취소됨")}</span>
                ) : (
                  <span className="text-white/25 text-[10px]">{t("다음 곡 고르는 중...")}</span>
                )}
                {/* 🔀 추천곡 셔플 — 누를 때마다 다른 곡으로 바뀐다 (2026-10) */}
                <button
                  onClick={handleShuffleNext}
                  disabled={shuffling}
                  title={t("다른 곡 추천")}
                  data-testid="shuffle-next"
                  className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded-lg border border-white/10 bg-white/5 text-white/45 hover:text-pink-300 hover:border-pink-400/40 disabled:opacity-40 text-[10px] font-bold transition-all"
                  style={{ touchAction: "manipulation" }}
                >
                  <Shuffle className={`w-3 h-3 ${shuffling ? "animate-spin" : ""}`} />
                  {shuffling ? t("고르는 중...") : t("다른 곡")}
                </button>
                <button
                  onClick={() => setAutoNextOn(false)}
                  className="text-white/25 hover:text-white/60 text-[10px] transition-colors"
                  style={{ touchAction: "manipulation" }}
                >
                  {t("자동 넘김 끄기")}
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="shrink-0 w-14 rounded-lg overflow-hidden bg-black/40" style={{ aspectRatio: "16/9" }}>
                  {nextVideoId ? (
                    <img
                      src={ytThumbUrl(nextVideoId) ?? ""}
                      alt={nextTitle}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Music className="w-4 h-4 text-white/20" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="text-white text-xs font-bold truncate leading-tight"
                    data-testid="next-title"
                  >
                    {nextTitle || t("준비 중...")}
                  </p>
                  <p className="text-white/35 text-[10px] truncate mt-0.5">
                    {nextArtist}
                    {nextTitle ? ` · BPM ${nextBpm}` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-[10px] font-black text-white/30 tabular-nums">
                  {nextPick ? `${nextPick.chart.keyMode}K` : "PRESET"}
                </div>
              </div>

              <div className="mt-2.5 h-1 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-100 ease-linear"
                  style={{
                    width: `${countdownRatio * 100}%`,
                    background: cancelled
                      ? "rgba(255,255,255,0.15)"
                      : "linear-gradient(90deg, #ff5fa2, #a855f7)",
                  }}
                />
              </div>
            </div>

            <button
              onClick={goNext}
              disabled={!ready}
              className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-pink-500 to-violet-600 text-white font-bold py-3 transition-all disabled:opacity-40"
              style={{ touchAction: "manipulation" }}
              data-testid="autonext-button"
            >
              <Play className="w-4 h-4" fill="white" />
              {t("다음 곡 바로 시작")}
              <kbd className="hidden lg:inline-block px-1.5 py-0.5 rounded border border-white/30 text-[10px] font-bold tracking-widest">
                SPACE
              </kbd>
            </button>
          </div>
        )}

        <div className="flex flex-col gap-2 w-full">
          {communityChartId && (
            <div className="relative w-full">
              {/* 💬 인기차트 등록 안내 말풍선 — 🔥추천 버튼 위에 뜨고 3초 뒤 사라진다 (하루 1회) */}
              {recTip && (
                <div
                  className="absolute left-0 bottom-full mb-2 w-1/2 flex justify-center pointer-events-none z-30"
                  data-testid="rec-tip"
                >
                  <div
                    className="relative px-3 py-2 rounded-xl text-[11px] font-bold leading-tight text-center"
                    style={{
                      background: "rgba(21,10,30,0.97)",
                      border: "1px solid rgba(255,95,162,0.55)",
                      color: "#FFD79A",
                      animation: "kpTipIn 0.25s ease-out",
                      boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
                    }}
                  >
                    {t("이 버튼을 누르면 인기곡으로 등록됩니다")}
                    {/* 말풍선 꼬리 */}
                    <span
                      className="absolute left-1/2 -bottom-1 w-2 h-2 rotate-45"
                      style={{
                        transform: "translateX(-50%) rotate(45deg)",
                        background: "rgba(21,10,30,0.97)",
                        borderRight: "1px solid rgba(255,95,162,0.55)",
                        borderBottom: "1px solid rgba(255,95,162,0.55)",
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex gap-2 w-full">
                {/* 🔥 추천 = 인기차트 등록 (곡마다 하루 1회 · 되돌리기 없음) */}
                <button
                  onClick={handleLike}
                  disabled={liking}
                  className="flex-1 flex items-center justify-center gap-2 font-bold py-2.5 rounded-2xl transition-all text-sm"
                  style={{
                    touchAction: "manipulation",
                    background: likedToday
                      ? "rgba(255,95,162,0.20)"
                      : liking
                      ? "rgba(255,95,162,0.12)"
                      : "linear-gradient(90deg, rgba(255,95,162,0.40), rgba(255,138,76,0.32))",
                    border: likedToday
                      ? "1px solid rgba(255,95,162,0.6)"
                      : "1px solid rgba(255,95,162,0.35)",
                    color: likedToday ? "#FF9CC4" : liking ? "#f0a9c6" : "#FFE3EE",
                  }}
                  data-testid="like-button"
                >
                  <Flame className="w-4 h-4" fill={likedToday ? "currentColor" : "none"} />
                  <span className="flex flex-col items-center leading-tight">
                    <span>{likedToday ? t("추천함") : t("추천")}</span>
                    {likeCount !== null && (
                      <span className="text-[10px] font-bold opacity-70">
                        {t("이번 주 {n}명", { n: likeCount })}
                      </span>
                    )}
                  </span>
                </button>

                {/* ⭐ 즐겨찾기 — 내 플레이리스트(담기/해제) */}
                <button
                  onClick={handleFavorite}
                  className="flex-1 flex items-center justify-center gap-2 font-bold py-2.5 rounded-2xl transition-all text-sm"
                  style={{
                    touchAction: "manipulation",
                    background: fav ? "rgba(250,188,36,0.16)" : "rgba(255,255,255,0.06)",
                    border: fav ? "1px solid rgba(250,188,36,0.45)" : "1px solid rgba(255,255,255,0.12)",
                    color: fav ? "#fbbf24" : "rgba(255,255,255,0.72)",
                  }}
                  data-testid="favorite-button"
                >
                  <Star className="w-4 h-4" fill={fav ? "currentColor" : "none"} />
                  {fav ? t("즐겨찾기됨") : t("즐겨찾기")}
                </button>
              </div>
            </div>
          )}


          {/* 🛟 쉐어 보전 말풍선 — ⚠️ 버튼 행(flex) **안에** 넣으면 버튼이 찌그러진다(실측) → 별도 블록으로 둔다 */}
          {canOfferShareRestore && !restoreGranted && (
            <div
              role="status"
              data-testid="share-restore-tip"
              className="w-full text-center px-3 py-2 rounded-xl text-[10px] font-bold leading-tight"
              style={{
                background: "rgba(255,215,154,0.12)",
                border: "1px solid rgba(255,215,154,0.45)",
                color: "#FFD79A",
              }}
            >
              {t("쉐어하면 '{n}'부터 다시 시작할 수 있어요 (1회 한정)", { n: carryIn.toLocaleString() })}
            </div>
          )}

          <div className="flex gap-2 w-full">
            <button
              onClick={handleRetry}
              className="flex-1 flex items-center justify-center gap-2 bg-white/8 border border-white/12 text-white/80 font-bold py-2.5 rounded-2xl text-sm"
              style={{ touchAction: "manipulation" }}
            >
              <RotateCcw className="w-4 h-4" />
              {t("다시하기")}
            </button>
            <button
              onClick={handleShare}
              data-testid="share-button"
              className="flex-1 flex items-center justify-center gap-2 font-bold py-2.5 rounded-2xl transition-all text-sm"
              style={{
                touchAction: "manipulation",
                background: copied ? "rgba(34,197,94,0.15)" : "rgba(255,95,162,0.08)",
                border: copied ? "1px solid rgba(34,197,94,0.4)" : "1px solid rgba(255,95,162,0.2)",
                color: copied ? "#4ade80" : "rgba(255,95,162,0.8)",
              }}
            >
              {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
              {copied ? t("복사됨!") : t("공유")}
            </button>
            {!autoNextOn && (
              <button
                onClick={() => setAutoNextOn(true)}
                className="flex-1 flex items-center justify-center gap-2 bg-white/5 border border-white/10 text-white/60 font-bold py-2.5 rounded-2xl text-sm"
                style={{ touchAction: "manipulation" }}
              >
                <Play className="w-3.5 h-3.5" fill="currentColor" />
                {t("연속 플레이")}
              </button>
            )}
          </div>

          {/* 자동 넘김 OFF 여도 SPACE/버튼으로 다음 곡을 시작할 수 있다 (2026-09)
              + 추천곡 셔플 버튼도 함께 노출한다(UP NEXT 패널이 없으므로) */}
          {!autoNextOn && (
            <button
              onClick={handleShuffleNext}
              disabled={shuffling}
              title={t("다른 곡 추천")}
              data-testid="shuffle-next"
              className="w-full flex items-center justify-center gap-2 bg-white/5 border border-white/10 text-white/55 font-bold py-2.5 rounded-2xl text-sm disabled:opacity-40"
              style={{ touchAction: "manipulation" }}
            >
              <Shuffle className={`w-4 h-4 ${shuffling ? "animate-spin" : ""}`} />
              {shuffling ? t("고르는 중...") : `${t("다른 곡")} · ${nextTitle || t("준비 중...")}`}
            </button>
          )}

          {!autoNextOn && (
            <button
              onClick={goNext}
              disabled={!ready}
              data-testid="next-song-button"
              className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-pink-500/80 to-violet-600/80 border border-white/10 text-white font-bold py-2.5 rounded-2xl text-sm disabled:opacity-40"
              style={{ touchAction: "manipulation" }}
            >
              <Play className="w-4 h-4" fill="white" />
              {t("다음 곡 바로 시작")}
              <kbd className="hidden lg:inline-block px-1.5 py-0.5 rounded border border-white/30 text-[10px] font-bold tracking-widest">
                SPACE
              </kbd>
            </button>
          )}

          {!autoNextOn && (
            <button
              onClick={handleMenu}
              className="w-full flex items-center justify-center gap-2 bg-white/5 border border-white/10 text-white/50 font-bold py-2.5 rounded-2xl text-sm"
              style={{ touchAction: "manipulation" }}
            >
              <Home className="w-4 h-4" />
              {t("종료")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
