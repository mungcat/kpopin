import { useRef, useState, useCallback, useEffect, useMemo } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import GameEngine from "../components/GameEngine";
import NoteCanvas from "../components/NoteCanvas";
import TimelineEditor from "../components/TimelineEditor";
import { useIsMobile } from "../hooks/use-mobile";
import SettingsModal from "../components/SettingsModal";
import ChartLibraryModal from "../components/ChartLibraryModal";
import {
  ArrowLeft,
  Play,
  Square,
  Trash2,
  Download,
  Upload,
  Settings,
  Crosshair,
  ChevronRight,
  Copy,
  FileJson,
  X,
  Save,
  FolderOpen,
  Check,
  User,
  Link,
  KeyRound,
  Pause,
} from "lucide-react";
import {
  chartToJson,
  parseChartData,
  resolveLaneKeys,
  getLaneColors,
  computeTapTempo,
  snapNotesToGrid,
  scaleTempo,
  tempoStageTarget,
  TEMPO_STAGE_MAX_SEC,
  SNAP_UNITS,
  type TapRecord,
} from "../utils/chart";
import { segBarTime, segBarIndexAt } from "../utils/noteEdit";
import { saveChartJson, loadChartJson, loadEditSource, isEditResumed, clearEditResumed, dismissEditResumed, isEditResumedDismissed, clearEditResumedDismissed, editDraftKey, editStateId } from "../utils/storage";
import { resetSessionStats } from "../utils/autoNext";
// 🎵 마디 구간 복사/대체 (2026-11-08 종호님: "마디 복사/선택")
import { barIndexAt, barTime, extractRange, replaceRange } from "../utils/noteEdit";
import type { ChartNote } from "../store/gameStore";
import {
  saveToLibrary,
  generateShareUrl,
  type LibraryEntry,
} from "../utils/chartLibrary";
import {
  apiFetch,
  describePublishError,
  getBetaCode,
  setBetaCode,
  normalizeBetaCode,
  isLocalOrigin,
  sanitizePublishTitle,
  useCanEdit,
  checkBetaCode,
  loadCanEdit,
} from "../utils/api";
import { extractVideoId } from "../utils/youtube";
import { getNickname } from "../utils/scores";
import { useT } from "../i18n";

/**
 * 🎯 **30초 싱크 보정 노드** → 시각 t 의 이동량(ms).
 *   서버(`/api/manage/syncfix`)가 계산한 창별 오프셋을 **같은 식(선형 보간)** 으로 로컬 적용한다.
 *   (2026-11-08 종호님: *"롱폼은 30초 단위로 싱크 보정"*)
 */
function syncShiftAt(nodes: [number, number][], t: number): number {
  if (!nodes.length) return 0;
  if (t <= nodes[0][0]) return nodes[0][1];
  const last = nodes[nodes.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < nodes.length - 1; i++) {
    const [ta, ma] = nodes[i];
    const [tb, mb] = nodes[i + 1];
    if (t >= ta && t <= tb) return ma + (mb - ma) * ((t - ta) / Math.max(1e-6, tb - ta));
  }
  return 0;
}

/** 노트 배열에 노드 보정을 적용(1ms 미만은 그대로 둔다) */
function applySyncNodes(notes: ChartNote[], nodes: [number, number][]): ChartNote[] {
  return notes
    .map((n) => {
      const s = syncShiftAt(nodes, n.time);
      return Math.abs(s) < 1 ? n : { ...n, time: Math.max(0, parseFloat((n.time - s / 1000).toFixed(4))) };
    })
    .sort((a, b) => a.time - b.time);
}

/**
 * 🔢 **마디 번호 직접 입력** (2026-11-08 종호님: *"33마디에 정확하게 리얼타임을 포커싱하기 힘들다"*)
 *    — 재생 위치로 맞추는 대신 숫자를 타이핑해서 정확히 지정한다. (빈 값 타이핑 중에도 안 튐)
 */
function BarNumInput({
  value,
  onCommit,
  testId,
  className,
}: {
  value: number;
  onCommit: (barIdx: number) => void;
  testId?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(String(value + 1));
  useEffect(() => {
    setDraft(String(value + 1));
  }, [value]);
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft}
      onChange={(e) => {
        const rawv = e.target.value.replace(/[^0-9]/g, "");
        setDraft(rawv);
        const v = parseInt(rawv, 10);
        if (Number.isFinite(v) && v >= 1) onCommit(v - 1);
      }}
      onBlur={() => setDraft(String(value + 1))}
      data-testid={testId}
      className={className}
    />
  );
}

export default function EditorPage() {
  const t = useT();
  const {
    videoId,
    youtubeUrl,
    setYoutubeUrl,
    recordedNotes,
    setMode,
    resetGame,
    setIsVideoReady,
    isVideoReady,
    setGameStarted,
    gameStarted,
    startTestPlay,
    setSelectedSongId,
    setBpm,
    setChart,
    setStartOffset,
    setVideoId,
    setVideoTitle,
    bpm,
    startOffset,
    laneActive,
    addRecordedNote,
    setLaneActive,
    keyMode,
    setKeyMode,
    editorMode,
    setEditorMode,
    changeOffset,
  } = useGameStore();

  const { scrollSpeed, snapEnabled, snapBeats, snapStrength, setSnapEnabled, setSnapBeats, setSnapStrength, laneKeyMap } = useConfigStore();
  /** 🎹 설정에서 바꾼 레인 키(에디터 레인 버튼·단축키 안내에 그대로 반영) */
  const laneKeys = resolveLaneKeys(keyMode, laneKeyMap);

  const playerRef = useRef<YouTubePlayer | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ↩︎ 이전 편집본을 이어서 열었는지 (링크 재진입 시 편집 내용 보존 안내 배너)
  const [resumedDraft, setResumedDraft] = useState(false);
  // 🚫 뒤로가기 차단 안내 토스트
  const [leaveBlocked, setLeaveBlocked] = useState(false);

  useEffect(() => {
    if (!videoId || editorMode !== "edit") {
      setResumedDraft(false);
      return;
    }
    // 🚫 '지금 작업 유지'로 닫은 곡은 배너를 다시 띄우지 않는다 (2026-11-08 종호님 제보)
    const stateId = editStateId(videoId, keyMode);
    setResumedDraft(isEditResumed(stateId) && !isEditResumedDismissed(stateId));
  }, [videoId, editorMode, keyMode]);

  /** '원본으로 초기화' — 링크로 받은 원본 채보로 되돌린다(편집본 버리고) */
  const resetToSource = useCallback(() => {
    if (!videoId) return;
    const stateId = editStateId(videoId, keyMode);
    const src = loadEditSource(stateId);
    if (!src) {
      setResumedDraft(false);
      return;
    }
    const parsed = parseChartData(src);
    if (parsed.notes.length > 0) {
      useGameStore.setState({ recordedNotes: parsed.notes });
      if (parsed.bpm > 0) setBpm(parsed.bpm);
      setStartOffset(parsed.startOffset);
      setKeyMode(parsed.keyMode);
      saveChartJson(editDraftKey(videoId, parsed.keyMode), src);
    }
    clearEditResumed(stateId);
    clearEditResumedDismissed(stateId);   // 원본으로 되돌렸으니 안내가 다시 뜰 여지를 남긴다
    setResumedDraft(false);
  }, [videoId, keyMode, setBpm, setStartOffset, setKeyMode]);

  /**
   * 🚫 편집 중 뒤로가기 차단 (2026-10-25 사용자 요청:
   *    "링크로 편집할 땐 뒤로가기 없애줘 — 뒤로 가면 편집한 게 날아간다")
   * 뒤로가기가 감지되면 SPA 안에 그대로 머물게(상태 보존) 하고 안내만 띄운다.
   * 새로고침·탭 닫기는 beforeunload 로 한 번 더 확인. 나가려면 상단 ← 버튼.
   */
  useEffect(() => {
    if (!videoId || editorMode !== "edit") return;
    const GUARD = "__kpopinEditorGuard";
    window.history.pushState({ [GUARD]: true }, "");
    const onPop = () => {
      window.history.pushState({ [GUARD]: true }, "");   // 편집 화면 유지
      setLeaveBlocked(true);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [videoId, editorMode]);

  useEffect(() => {
    if (!leaveBlocked) return;
    const id = setTimeout(() => setLeaveBlocked(false), 2800);
    return () => clearTimeout(id);
  }, [leaveBlocked]);
  const lastTimeRef = useRef(0);
  const touchPressRef = useRef<Map<number, { wallStart: number; videoTime: number }>>(new Map());
  const lastMetronomeTimeRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showChangeVideo, setShowChangeVideo] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [syncFlash, setSyncFlash] = useState(false);
  const [publishFlash, setPublishFlash] = useState(false);
  const [showTopMenu, setShowTopMenu] = useState(false);  // ⋯ 잘 안 쓰는 메뉴(2026-11-08)
  const [savedToLib, setSavedToLib] = useState(false);
  const [communityStatus, setCommunityStatus] = useState<"idle" | "ok" | "pending" | "fail">("idle");
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [videoTitle, setLocalVideoTitle] = useState("");
  const [songTitleInput, setSongTitleInput] = useState("");
  const [artistInput, setArtistInput] = useState("");
  const [changeVideoInput, setChangeVideoInput] = useState("");
  const [showInfoEdit, setShowInfoEdit] = useState(false);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  // --- 초대코드(외부 접속 발행용) ---
  // ?code= 없이 외부(터널)로 처음 접속하면 코드 입력칸을 미리 열어준다
  const [showCodeInput, setShowCodeInput] = useState(
    () => !isLocalOrigin() && !getBetaCode(),
  );
  const [codeInput, setCodeInput] = useState<string>(() => getBetaCode() ?? "");
  const [needCode, setNeedCode] = useState(false);
  const [codeSavedFlash, setCodeSavedFlash] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [titleTruncated, setTitleTruncated] = useState(false);
  // 🔐 편집 권한 (2026-12-11 종호님: "비권한자가 채보 못 건들게 해줘") — 정식 코드 없으면 보기 전용
  const readOnly = useCanEdit() === false;
  // 🔐 저장·발행은 권한 필요 — 편집/플레이는 자유, 저장 누르면 안내 (2026-12-12)
  const [permMsg, setPermMsg] = useState<string | null>(null);
  const requirePermission = useCallback(() => {
    setPermMsg(t("저장·발행은 초대코드 권한이 필요해요. 인스타그램 · 유튜브 댓글로 요청해주세요."));
    setTimeout(() => setPermMsg(null), 5000);
  }, [t]);
  const lastPublishEntryRef = useRef<LibraryEntry | null>(null);
  // 🖱 **중복 저장/발행 방지** (2026-11-12 실사고 — 종호님: "에디터 저장아이콘에 한번누르면 두번 누르는거 방지로직")
  //    '저장 & 공개' 아이콘이 두 번 눌려 **같은 채보가 DB 에 2행** 들어갔다
  //    (실측: Bananas `rLe0PZ5ZH8E` 가 2초 간격 `1794455108593-bqtkt` · `1794455110722-ybyoj` 로 중복 발행).
  //    · publishInFlightRef = `POST /charts` 가 진행 중이면 **재진입 차단**(응답/예외 후 해제)
  //    · lastSaveClickRef   = 같은 버튼 클릭이 1.5초 안에 또 오면 **무시**(더블탭·연타)
  const publishInFlightRef = useRef(false);
  const lastSaveClickRef = useRef(0);
  const [publishing, setPublishing] = useState(false);

  // --- 🎯 박자 잡기 마법사: 탭 → BPM·그리드 오프셋 자동 + 기존 노트 그리드 스냅 ---
  const [showTempoWizard, setShowTempoWizard] = useState(false);
  const [tempoTaps, setTempoTaps] = useState<TapRecord[]>([]);
  /** 🔻 역산 앵커 — 그리드 '1박' 기준으로 삼을 탭(원본 인덱스). null = 첫 탭(기본) */
  const [tapAnchor, setTapAnchor] = useState<number | null>(null);
  const [tempoFlash, setTempoFlash] = useState(false);
  const [snapUndoAvailable, setSnapUndoAvailable] = useState(false);
  const [tempoNote, setTempoNote] = useState<string | null>(null);
  const [playerPlaying, setPlayerPlaying] = useState(false);
  // ⭐ v2 IA (2026-11-08 종호님: *"작업 영역이 너무 좁아지는 느낌·나머지 기능은 추가기능 해서 펼쳐서"*)
  //    핵심 바(재생 ±1초 · 그리드 4/8/16박)만 항상 노출하고, 기존 툴바 Row A~C(박자·레코드·에딧)는
  //    '추가기능' 접이식으로 감싼다. 기본 = **접힘**(자동채보 중심으로 바뀌어 상시 노출 가치가 낮아짐).
  const [extrasOpen, setExtrasOpen] = useState(false);
  // 🗂 **페이즈별 펼침** (2026-11-08 종호님: *"bpm 싱크 레코드 에딧도 지금 자동채보로 많이 안 쓰게
  //    되었으니 페이즈 별로 나누고 페이즈 펼침"*) — 기본은 전부 접힘, 필요한 페이즈만 펼친다.
  const [phaseOpen, setPhaseOpen] = useState<{ p1: boolean; p2: boolean; p3: boolean }>({
    p1: false,
    p2: false,
    p3: false,
  });
  // 🅰🅱 마디 구간 (2026-11-08 종호님: *"마디 복사/선택"*) — 모바일에서 마퀴 대신 **마디 번호 스테퍼**로 지정
  const [barA, setBarA] = useState(0);
  const [barB, setBarB] = useState(1);
  /** 📥 **붙여넣을 마디** — 재생 위치로 맞추기 힘들다는 지적(2026-11-08 종호님:
   *   *"33마디에 정확하게 리얼타임을 포커싱하기 힘들다"*)에 따라 **숫자로 직접 지정**한다. */
  const [pasteBar, setPasteBar] = useState(2);
  /** 📐 복사한 구간의 길이(초) — 현시점 붙여넣기에서 덮어쓸 범위를 알기 위해 */
  const clipSpanRef = useRef(0);
  const histUndoLen = useGameStore((s) => s.histUndo.length);
  /** 🎚 격자 세그먼트(있으면 마디 계산이 구간별 BPM·앵커를 따른다) */
  const gridSegments = useGameStore((s) => s.gridSegments);
  /** ♻️ 이식 구간 [lo,hi] — 채보 JSON 의 transplant.region_dst 에서 온 값 (없으면 null → 버튼 숨김) */
  const transplantRange = useGameStore((s) => s.transplantRange);
  const setGridSegments = useCallback(
    (segs: { t: number; bpm: number; offset: number; bar0: number; cons?: number }[]) =>
      useGameStore.setState({ gridSegments: segs }),
    [],
  );
  /** 마디번호 → 시각 / 시각 → 마디번호 (세그먼트 반영) */
  const barTimeX = useCallback(
    (n: number) => segBarTime(gridSegments, n, bpm, startOffset),
    [gridSegments, bpm, startOffset],
  );
  const barIndexAtX = useCallback(
    (tt: number) => segBarIndexAt(gridSegments, tt, bpm, startOffset),
    [gridSegments, bpm, startOffset],
  );
  /** 복사한 구간(상대시각 0 기준) — 화면 전환에도 유지 */
  const sectionClipRef = useRef<ChartNote[]>([]);
  // 🔻 구간(마디 복사) 패널 — 가끔 쓰므로 접어둔다 (2026-11-08 종호님: "작업영역 70% 목표")
  const [sectionOpen, setSectionOpen] = useState(false);
  /** 🪞 좌우 대칭 붙여넣기 (2026-11-08 종호님) */
  const [mirrorPaste, setMirrorPaste] = useState(false);
  /** 🚦 목적지에 노트가 있을 때 뜨는 '지우고 덮을까요?' 확인 */
  const [pasteConfirm, setPasteConfirm] = useState<{
    count: number;
    dst: number;
    nbars: number;
    mode?: "paste" | "delete" | "pasteAt";
    /** 현시점(시간) 붙여넣기일 때의 시작 시각(초) */
    t0?: number;
  } | null>(null);

  /**
   * 🎯 구간 패널을 열면 **지금 보고 있는(재생) 마디**를 시작으로, +1 마디를 끝으로 기본 선택한다.
   * (2026-11-08 종호님: *"현재 보고있는 마디 기준으로 시작하고 +1 종료 디폴트로 선택 먼저 만들고
   *   복사하면 붙여넣을 마디를 또 이동해서 보고 현재부터 붙여넣으면 …"*)
   */
  useEffect(() => {
    if (!sectionOpen || bpm <= 0) return;
    const cur = Math.max(0, barIndexAtX(playerTime));
    setBarA(cur);
    setBarB(cur + 1);
    setPasteBar(cur + 2);
    setPasteConfirm(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionOpen]);

  /** 🎵 구간 붙여넣기 실행(대체) — 좌우 대칭 옵션 지원 */
  const doPasteSection = useCallback(
    (dst: number, nbars: number, clip: ChartNote[]) => {
      const t0 = segBarTime(useGameStore.getState().gridSegments, dst, bpm, startOffset);
      const t1 = segBarTime(useGameStore.getState().gridSegments, dst + nbars, bpm, startOffset);
      const before = recordedNotes.length;
      const next = replaceRange(recordedNotes, t0, t1, clip, { mirror: mirrorPaste, lanes: keyMode });
      // ↩️ 되돌리기용 스냅샷 (2026-11-08 종호님: "붙여넣기에 언두 기능도 만들고")
      const st = useGameStore.getState();
      st.pushHist(recordedNotes);
      st.applyNotes(next);
      setPasteConfirm(null);
      setTempoNote(
        t("마디 {a}~{b} 를 구간으로 대체 · {p} → {n}개", { a: dst + 1, b: dst + nbars, p: before, n: next.length }) +
          (mirrorPaste ? t(" · 좌우 대칭") : ""),
      );
    },
    [bpm, startOffset, recordedNotes, mirrorPaste, keyMode, t],
  );

  /** 🗑 선택 구간(🅰~🅱) 노트 삭제 (2026-11-08 종호님: *"선택하고 지우기 … 여러가지 활동"*) */
  const doDeleteSection = useCallback(
    (a: number, nbars: number) => {
      const t0 = segBarTime(useGameStore.getState().gridSegments, a, bpm, startOffset);
      const t1 = segBarTime(useGameStore.getState().gridSegments, a + nbars, bpm, startOffset);
      const before = recordedNotes.length;
      const next = recordedNotes.filter((n) => !(n.time >= t0 - 1e-6 && n.time < t1 - 1e-6));
      const st = useGameStore.getState();
      st.pushHist(recordedNotes);
      st.applyNotes(next);
      setPasteConfirm(null);
      setTempoNote(
        t("마디 {a}~{b} 노트 {d}개 삭제 · {p} → {n}개", {
          a: a + 1,
          b: a + nbars,
          d: before - next.length,
          p: before,
          n: next.length,
        }),
      );
    },
    [bpm, startOffset, recordedNotes, t],
  );

  /**
   * 📍 **현시점(시간)에 붙여넣기** — 마디 격자가 안 맞는 구간 대비 (2026-11-08 종호님:
   *   *"구간 붙여넣기할때 마디간 안 맞을 경우 대비해서 현시점에 붙여넣기도 있으면 좋을듯"*)
   *   마디 스냅 없이 **지금 재생 시각**을 시작점으로 쓴다.
   */
  const doPasteAtTime = useCallback(
    (t0: number) => {
      const clip = sectionClipRef.current;
      if (!clip.length) {
        setTempoNote(t("먼저 구간을 복사하세요"));
        return;
      }
      const span = Math.max(0.25, clipSpanRef.current);
      const before = recordedNotes.length;
      const next = replaceRange(recordedNotes, t0, t0 + span, clip, {
        mirror: mirrorPaste,
        lanes: keyMode,
      });
      const st = useGameStore.getState();
      st.pushHist(recordedNotes);
      st.applyNotes(next);
      setPasteConfirm(null);
      setTempoNote(
        t("{t}초 지점에 구간 붙임 · {p} → {n}개", {
          t: t0.toFixed(2),
          p: before,
          n: next.length,
        }) + (mirrorPaste ? t(" · 좌우 대칭") : ""),
      );
    },
    [recordedNotes, mirrorPaste, keyMode, t],
  );

  // 🔵 캔버스에 **선택 구간**을 강조 표시 (패널이 열려 있을 때만)
  useEffect(() => {
    const a = Math.min(barA, barB);
    const b = Math.max(barA, barB);
    useGameStore.setState({ selBars: sectionOpen ? { a, b } : null });
    return () => {
      useGameStore.setState({ selBars: null });
    };
  }, [sectionOpen, barA, barB]);
  const [playerState, setPlayerState] = useState(-1);
  const [playerTime, setPlayerTime] = useState(0);
  /**
   * 📱 모바일 편집모드 레이아웃 (2026-10 사용자 신고: "편집모드에서 편집창이 너무 적음")
   *
   * 원인: 폰(100dvh=844px)에서 세로로 쌓이는데 위쪽 고정 영역이 너무 두껍다
   *  · 유튜브 플레이어 maxHeight 30dvh (≈253px) + 컨트롤 5줄 + 레인 패드 → 타임라인에 ~140px 만 남았다.
   * 해결: 편집모드에서는 플레이어를 **접을 수 있게** 하고(기본 접힘 → 타임라인이 약 2.7배 커짐),
   *      펼쳤을 때도 18dvh 로 줄인다. 녹음 모드에서는 항상 펼침(연주를 보며 녹음해야 하므로).
   */
  const isMobile = useIsMobile();
  const [videoOpen, setVideoOpen] = useState(false);
  const fmtClock = (s: number) =>
    `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  // --- 2단계 녹음: 1단계 박자 듣기(탭) → 2단계 노트 입력 ---
  const [recStage, setRecStage] = useState<"idle" | "tempo" | "notes">("idle");
  /** 박자(BPM+시작점)가 이미 정해졌는지 — REC를 누르면 태핑을 건너뛰고 '노트만' 새로 녹음한다 */
  const [tempoReady, setTempoReady] = useState(false);
  const [stageRemain, setStageRemain] = useState(TEMPO_STAGE_MAX_SEC);
  const [stageTarget, setStageTarget] = useState(TEMPO_STAGE_MAX_SEC);
  const [stageBanner, setStageBanner] = useState<string | null>(null);
  const stageAccumRef = useRef(0);
  const stageLastTickRef = useRef<number | null>(null);
  const stageStartVideoRef = useRef<number>(0);
  const tempoTapsRef = useRef<TapRecord[]>([]);
  const snapUndoRef = useRef<ChartNote[] | null>(null);

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
      return;
    }
    fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
      .then((r) => r.json())
      .then((d) => {
        const t = d.title || "";
        setLocalVideoTitle(t);
        setVideoTitle(t);
        if (!songTitleInput) {
          // 🎵 유튜브 제목 → 곡명/아티스트 자동 채움.
          // ⚠️ 2026-11-09 사고(종호님 제보): 예전엔 `-` 로 **무조건** split 해서 하이픈이 든 아티스트가 깨졌다
          //    — `aespa 에스파 'WDA (Whole Different Animal) (Feat. G-DRAGON)' MV` →
          //      곡명 "...(Feat. G" / 아티스트 "DRAGON)' MV" 로 발행됨.
          //    이제 ① `아티스트 '곡명'` 따옴표 패턴 우선(닫는 따옴표 뒤가 공백/끝일 때만 — `o'clock` 같은 아포스트로피 보호)
          //    ② `아티스트 - 곡명` 은 앞토막이 짧을 때만 뒤집어 해석 ③ 그 외엔 제목 통째로 곡명(하이픈은 절대 안 쪼갠다).
          const quoted =
            t.match(/^(.+?)\s*["“”]\s*(.+?)\s*["“”]/) ||
            t.match(/^(.+?)\s*['‘’]\s*(.+?)\s*['‘’](?=\s|$)/);
          if (quoted) {
            setSongTitleInput((quoted[2] || t).trim());
            setArtistInput((quoted[1] || "").trim());
          } else {
            const parts = t.split(/\s+[|·–—]\s+|\s+-\s+/);
            const head = (parts[0] || t).trim();
            const tail = (parts[1] || "").trim();
            // `IU - 이 별로부터` 처럼 앞토막이 짧으면 `아티스트 - 곡명` 으로 보고 뒤집는다
            const headIsArtist = !!tail && head.length <= 20 && head.split(/\s+/).length <= 2;
            setSongTitleInput((headIsArtist ? tail : head) || t);
            setArtistInput(headIsArtist ? head : tail);
          }
        }
      })
      .catch(() => {});
  }, [videoId]);

  useEffect(() => {
    if (!videoId) return;
    const draft = loadChartJson(editDraftKey(videoId, keyMode));
    if (draft) {
      const parsed = parseChartData(draft);
      if (parsed.notes.length > 0 && parsed.keyMode === keyMode) {
        useGameStore.setState({ recordedNotes: parsed.notes });
        if (parsed.bpm && parsed.bpm !== 120) setBpm(parsed.bpm);
        if (parsed.startOffset) setStartOffset(parsed.startOffset);
        setTempoReady(parsed.bpm > 0);
      }
    }
  }, [videoId]);

  useEffect(() => {
    if (recordedNotes.length > 0 && videoId) {
      saveChartJson(editDraftKey(videoId, keyMode), chartToJson(recordedNotes, startOffset, bpm, keyMode, gridSegments, useGameStore.getState().breaks, useGameStore.getState().transplantRange));
    }
  }, [recordedNotes, videoId, startOffset, bpm, keyMode, gridSegments]);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const getCurrentTime = useCallback(async () => {
    if (!playerRef.current) return lastTimeRef.current;
    try {
      const t = await playerRef.current.getCurrentTime();
      lastTimeRef.current = t;
      return t;
    } catch {
      return lastTimeRef.current;
    }
  }, []);

  /** 녹음 종료(2단계·1단계 공통) */
  const handleStopRecording = useCallback(() => {
    setGameStarted(false);
    setRecStage("idle");
    setStageBanner(null);
    playerRef.current?.pauseVideo();
  }, [setGameStarted]);

  const playMetronomeTick = useCallback(() => {
    if (!audioContextRef.current) {
      try {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      } catch {
        return;
      }
    }

    const ctx = audioContextRef.current;
    if (ctx.state === "suspended") {
      ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.frequency.value = 800; // 800Hz 톤
    osc.type = "sine";

    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);

    osc.start(now);
    osc.stop(now + 0.1);
  }, []);

  const tempoResult = useMemo(
    // 앵커(기본 = 첫 탭)를 정확히 격자선에 놓고 0초 방향으로 역산한다 → 영상 0초를 신뢰하지 않는다
    () => computeTapTempo(tempoTaps, tapAnchor === null ? undefined : { anchorIndex: tapAnchor }),
    [tempoTaps, tapAnchor],
  );
  /** 탭하는 동안 영상이 실제로 재생되고 있었는지 (멈춰 있으면 오프셋은 의미 없음) */
  const tempoVideoMoved = useMemo(
    () =>
      tempoTaps.length > 1 &&
      Math.max(...tempoTaps.map((t) => t.video)) - Math.min(...tempoTaps.map((t) => t.video)) > 0.05,
    [tempoTaps],
  );

  /** 마법사 열기 — 스냅 되돌리기용으로 현재 노트를 백업 */
  const openTempoWizard = useCallback(() => {
    tempoTapsRef.current = [];
    setTempoTaps([]);
    setTempoNote(null);
    setTapAnchor(null);
    snapUndoRef.current = recordedNotes.length > 0 ? recordedNotes : null;
    setSnapUndoAvailable(snapUndoRef.current !== null);
    setShowTempoWizard(true);
    // 🎧 열자마자 노래를 틀어준다 (사용자 클릭 제스처 안이라 대부분 그대로 재생됨)
    lastMetronomeTimeRef.current = 0;
    try {
      playerRef.current?.playVideo();
    } catch {
      /* noop */
    }
  }, [recordedNotes]);

  /** 마법사 안 재생/정지 — 영상 컨트롤을 찾아 헤매지 않아도 되게 */
  const toggleTempoPlayback = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (playerPlaying) await p.pauseVideo();
      else {
        lastMetronomeTimeRef.current = 0;
        await p.playVideo();
      }
    } catch {
      /* noop */
    }
  }, [playerPlaying]);

  // 마법사가 열려 있는 동안 재생 상태/현재 시각을 폴링해서 보여준다
  useEffect(() => {
    if (!showTempoWizard) return;
    let alive = true;
    const tick = async () => {
      const p = playerRef.current;
      if (!p || !alive) return;
      try {
        const st = await p.getPlayerState();
        const t = await p.getCurrentTime();
        if (!alive) return;
        setPlayerPlaying(st === 1);
        setPlayerState(typeof st === "number" ? st : -1);
        setPlayerTime(t);
        lastTimeRef.current = t;
      } catch {
        /* noop */
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 400);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [showTempoWizard]);

  /**
   * 📱 접힌 미리보기 바(편집모드) — 영상이 접혀 있어도 재생 시각을 살짝 폴링해서 보여준다.
   * ±1초 이동 버튼의 값 피드백 + 접힌 채로도 현재 위치 파악.
   */
  const collapsedBar = isMobile && editorMode === "edit" && !!videoId;
  useEffect(() => {
    if (!collapsedBar || showTempoWizard) return;
    let alive = true;
    const tick = async () => {
      const p = playerRef.current;
      if (!p || !alive) return;
      try {
        const t = await p.getCurrentTime();
        if (alive) setPlayerTime(t);
      } catch {
        /* noop */
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [collapsedBar, showTempoWizard]);

  /**
   * 접힌 미리보기 바에서 ±초 단위로 재생 위치 이동.
   * 플레이어는 접혀 있어도 DOM 에 살아 있으므로(높이 0) seek 이 그대로 먹는다.
   */
  const seekBy = useCallback(async (delta: number) => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const cur = await p.getCurrentTime();
      const dur = await p.getDuration();
      const max = dur > 0 ? Math.max(0, dur - 0.05) : Number.MAX_SAFE_INTEGER;
      const target = Math.min(Math.max(0, cur + delta), max);
      await p.seekTo(target, true);
      setPlayerTime(target);
      lastTimeRef.current = target;
    } catch {
      /* noop */
    }
  }, []);

  /** 탭 1회 — 리듬 간격은 월클록, 그리드 오프셋은 영상 시각으로 */
  const registerTap = useCallback(async () => {
    const p = playerRef.current;
    // 영상이 멈춰 있으면 첫 탭은 "재생 시작"으로만 쓴다 (멈춘 시각으로 오프셋이 잡히는 것 방지)
    if (p) {
      try {
        const st = await p.getPlayerState();
        if (st !== 1) {
          lastMetronomeTimeRef.current = 0;
          await p.playVideo();
          setTempoNote(t("노래를 재생했어요 — 비트에 맞춰 다시 두드려주세요"));
          return;
        }
      } catch {
        /* noop */
      }
    }
    const wall = performance.now() / 1000;
    const video = await getCurrentTime();
    const next = [...tempoTapsRef.current, { wall, video: parseFloat(video.toFixed(3)) }];
    tempoTapsRef.current = next;
    setTempoTaps(next);
    setTempoNote(null);
    setTempoFlash(true);
    setTimeout(() => setTempoFlash(false), 120);
  }, [getCurrentTime]);

  const resetTempoTaps = useCallback(() => {
    tempoTapsRef.current = [];
    setTempoTaps([]);
    setTempoNote(null);
    setTapAnchor(null);
  }, []);

  /** BPM/오프셋/스냅을 실제로 반영 (마법사·2단계 녹음 공용). 적용된 BPM 반환 */
  const applyDetectedTempo = useCallback((): { bpm: number; videoWasPlaying: boolean; snappedCount: number } | null => {
    const r = tempoResult;
    if (!r) return null;
    const videoWasPlaying = tempoVideoMoved;

    setBpm(r.bpm);
    if (videoWasPlaying) setStartOffset(r.offset);
    setMetronomeEnabled(true);
    // 박자가 정해졌으니 다음 REC는 '노트만' 재녹음이 된다(태핑은 🎯 버튼으로)
    setTempoReady(true);

    let snappedCount = 0;
    if (snapEnabled && recordedNotes.length > 0) {
      const snapped = snapNotesToGrid(recordedNotes, r.bpm, videoWasPlaying ? r.offset : startOffset, snapBeats, snapStrength);
      snappedCount = recordedNotes.length - snapped.length;
      useGameStore.setState({ recordedNotes: snapped });
    }
    return { bpm: r.bpm, videoWasPlaying, snappedCount };
  }, [tempoResult, tempoVideoMoved, snapEnabled, snapBeats, snapStrength, recordedNotes, startOffset, setBpm, setStartOffset]);

  /** 마법사에서 '박자 적용' — 패널은 열어둔 채 BPM/오프셋만 반영 */
  const applyTempo = useCallback(() => {
    const applied = applyDetectedTempo();
    if (!applied) return;
    setTempoNote(
      t("BPM {bpm}{start} 적용", {
        bpm: applied.bpm,
        start: applied.videoWasPlaying && tempoResult ? ` · Start ${tempoResult.offset.toFixed(3)}s` : "",
      }) +
        (applied.snappedCount > 0 ? t(" · 겹친 노트 {n}개 정리", { n: applied.snappedCount }) : "") +
        (applied.videoWasPlaying ? "" : t(" (영상이 멈춰 있어 오프셋은 유지)")),
    );
  }, [applyDetectedTempo, tempoResult]);

  /** 1단계 시작 — REC 한 번으로 노래 재생 + 박자 듣기(탭) 모드 */
  const startTwoStageRecord = useCallback(async () => {
    if (!isVideoReady) return;
    setEditorMode("record");
    tempoTapsRef.current = [];
    setTempoTaps([]);
    setTempoNote(null);
    setTapAnchor(null);
    snapUndoRef.current = recordedNotes.length > 0 ? recordedNotes : null;
    setSnapUndoAvailable(snapUndoRef.current !== null);
    setShowTempoWizard(true);
    setRecStage("tempo");
    // 1단계 시작 위치를 기억 → 2단계에서 '그 지점부터' 다시 틀어준다
    try {
      stageStartVideoRef.current = (await playerRef.current?.getCurrentTime()) ?? 0;
    } catch {
      stageStartVideoRef.current = 0;
    }
    // 1단계 길이 = min(30초, 영상 길이) — 30초 이하 곡은 곡 전체를 듣는다
    let duration = 0;
    try {
      duration = (await playerRef.current?.getDuration()) ?? 0;
    } catch {
      duration = 0;
    }
    const target = tempoStageTarget(duration);
    setStageTarget(target);
    setStageRemain(target);
    setStageBanner(null);
    stageAccumRef.current = 0;
    stageLastTickRef.current = null;
    lastMetronomeTimeRef.current = 0;
    // REC = 언제나 새로 시작 (기존 노트는 덮어쓴다). 기존 채보 수정은 '편집' 모드에서.
    const existingCount = recordedNotes.length;
    if (existingCount > 0) {
      useGameStore.getState().clearRecordedNotes();
      setStageBanner(t("기존 노트 {n}개를 지우고 새로 녹음합니다", { n: existingCount }));
    }
    try {
      playerRef.current?.playVideo();
    } catch {
      /* noop */
    }
  }, [isVideoReady, recordedNotes, setEditorMode]);

  /** 2단계 진입 — 감지된 박자를 반영하고, 노래를 처음(1단계 시작 지점)부터 다시 틀고 노트 입력 시작 */
  const enterNoteStage = useCallback((opts?: { restarted?: boolean }) => {
    const applied = applyDetectedTempo();

    // 박자를 맞추던 위치에서 이어지면 노트 제작이 불편하다 → 1단계 시작 지점으로 되감아 재생
    const startAt = Math.max(0, stageStartVideoRef.current || 0);
    lastMetronomeTimeRef.current = 0;
    try {
      playerRef.current?.seekTo(startAt, true);
      playerRef.current?.playVideo();
    } catch {
      /* noop */
    }

    setShowTempoWizard(false);
    setRecStage("notes");
    setGameStarted(true);
    setTempoNote(null);
    const base = applied
      ? t("박자 적용: BPM {bpm}", { bpm: applied.bpm })
      : t("박자를 못 잡았어요 — 현재 BPM으로 진행(♪ 메트로놈으로 확인)");
    const where = startAt > 0.3 ? t("{s}s부터", { s: startAt.toFixed(2) }) : t("처음부터");
    setStageBanner(
      t("{prefix}노래를 {where} 다시 틀었어요 · {base} — 이제 레인을 눌러 노트를 찍으세요", {
        prefix: opts?.restarted ? t("곡이 끝나서 ") : "",
        where,
        base,
      }),
    );
    setTimeout(() => setStageBanner(null), 8000);
  }, [applyDetectedTempo, setGameStarted]);

  /**
   * 🔴 REC(노트만) — 박자는 그대로 두고 노트만 처음(0초)부터 새로 녹음한다.
   * 왜: 박자는 맞는데 노트가 맘에 안 들어 다시 찍을 때마다 태핑(1단계)부터 하면 너무 번거롭다.
   *     여기서는 '중간부터 이어서' 하지 않고 기존 노트를 지우고 영상 처음부터 다시 시작한다.
   * (태핑부터 다시 하려면 옆의 🎯 태핑부터 버튼 = startTwoStageRecord)
   */
  const startNotesOnlyRecord = useCallback(async () => {
    if (!isVideoReady) return;
    setEditorMode("record");
    setRecStage("notes");
    setStageBanner(null);
    setShowTempoWizard(false);
    setTempoNote(null);
    const existing = useGameStore.getState().recordedNotes.length;
    if (existing > 0) useGameStore.getState().clearRecordedNotes();
    // 박자 격자는 유지 — 메트로놈을 켜서 녹음하며 박자를 확인할 수 있게 한다
    setMetronomeEnabled(true);
    lastMetronomeTimeRef.current = 0;
    try {
      playerRef.current?.seekTo(0, true);
      playerRef.current?.playVideo();
    } catch {
      /* noop */
    }
    setGameStarted(true);
    setStageBanner(
      (existing > 0
        ? t("노트 {n}개를 지우고 처음부터 다시 녹음합니다", { n: existing })
        : t("처음부터 노트 녹음을 시작합니다")) + t(" · 박자는 그대로 (BPM {bpm})", { bpm }),
    );
    setTimeout(() => setStageBanner(null), 8000);
  }, [isVideoReady, bpm, setEditorMode, setGameStarted]);

  // 1단계 카운트다운 — '재생 중일 때만' 흐르고, 일시정지하면 멈춘다.
  // 영상이 끝나면(쇼츠처럼 짧은 곡) 남은 시간을 기다리지 않고 바로 2단계로 넘어가며, 처음부터 다시 튼다.
  useEffect(() => {
    if (recStage !== "tempo") return;
    const id = setInterval(() => {
      const now = performance.now();
      // 0=ended, 1=playing, 2=paused, 3=buffering, 5=cued
      const ended = playerState === 0;
      const active = playerState === 1 || playerState === 3;

      if (ended) {
        stageLastTickRef.current = null;
        enterNoteStage({ restarted: true });
        return;
      }

      if (!active) {
        // 일시정지/대기 → 카운트 정지 (버퍼링(3)은 재생으로 취급)
        stageLastTickRef.current = null;
        return;
      }

      if (stageLastTickRef.current !== null) {
        stageAccumRef.current += (now - stageLastTickRef.current) / 1000;
      }
      stageLastTickRef.current = now;
      const remain = Math.max(0, stageTarget - stageAccumRef.current);
      setStageRemain(Math.ceil(remain));
      if (remain <= 0) enterNoteStage();
    }, 250);
    return () => clearInterval(id);
  }, [recStage, playerState, stageTarget, enterNoteStage]);

  /** 1/2 · ×2 — 그리드 배율만 바꾸고 기존 노트를 새 그리드로 다시 스냅 */
  const applyTempoScale = useCallback((factor: 0.5 | 2) => {
    const nextBpm = scaleTempo(bpm, factor);
    setBpm(nextBpm);
    if (recordedNotes.length > 0) {
      useGameStore.setState({ recordedNotes: snapNotesToGrid(recordedNotes, nextBpm, startOffset, 4) });
    }
    setTempoNote(t("BPM {bpm} ({factor}) 적용", { bpm: nextBpm, factor: factor === 0.5 ? "1/2" : "×2" }));
  }, [bpm, startOffset, recordedNotes, setBpm]);

  const undoSnap = useCallback(() => {
    if (!snapUndoRef.current) return;
    useGameStore.setState({ recordedNotes: snapUndoRef.current });
    snapUndoRef.current = null;
    setSnapUndoAvailable(false);
    setTempoNote(t("스냅 전 상태로 되돌렸어요"));
  }, []);

  // 마법사가 열려 있으면 T 키·**SPACE** 로도 탭 가능 (PC 편의, 2026-09 SPACE 추가)
  // ⚠️ 캡처 단계 + stopPropagation: 그냥 bubble 로 두면 GameEngine(에디터에서 키 = 노트 배치)이
  //    같은 키를 함께 받아 **엉뚱한 노트가 찍힌다**. 설정 모달의 키 바인딩과 같은 방식.
  // ⚠️ 녹음(2단계, gameStarted) 중에는 SPACE 가 레인 키(5K 가운데)라서 노트 입력을 뺏으면 안 된다 → T만.
  useEffect(() => {
    if (!showTempoWizard) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.repeat) return;
      const isTapKey = e.code === "KeyT" || (e.code === "Space" && !gameStarted);
      if (!isTapKey) return;
      e.preventDefault();
      e.stopPropagation();
      void registerTap();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showTempoWizard, registerTap, gameStarted]);

  const handleSyncStart = useCallback(async () => {
    const t = await getCurrentTime();
    setStartOffset(parseFloat(t.toFixed(3)));
    setSyncFlash(true);
    setTimeout(() => setSyncFlash(false), 1000);
  }, [getCurrentTime, setStartOffset]);

  const handleLanePress = useCallback(async (laneIndex: number) => {
    if (!gameStarted) return;
    if (touchPressRef.current.has(laneIndex)) return;
    const wallStart = performance.now();
    setLaneActive(laneIndex, true);
    const t = await getCurrentTime();
    touchPressRef.current.set(laneIndex, {
      wallStart,
      videoTime: parseFloat(t.toFixed(3)),
    });
  }, [gameStarted, setLaneActive, getCurrentTime]);

  const handleLaneRelease = useCallback((laneIndex: number) => {
    const press = touchPressRef.current.get(laneIndex);
    touchPressRef.current.delete(laneIndex);
    setLaneActive(laneIndex, false);
    if (!press || !gameStarted) return;
    const holdDuration = Math.max(0, (performance.now() - press.wallStart) / 1000 - 0.02);
    const minHoldDuration = 30 / bpm;
    if (holdDuration >= minHoldDuration) {
      addRecordedNote({
        time: press.videoTime,
        key: laneIndex + 1,
        duration: parseFloat(holdDuration.toFixed(3)),
      });
    } else {
      addRecordedNote({ time: press.videoTime, key: laneIndex + 1 });
    }
  }, [gameStarted, setLaneActive, addRecordedNote, bpm]);

  // 메트로놈 Tick 재생 useEffect
  useEffect(() => {
    if (!metronomeEnabled || (!gameStarted && !showTempoWizard) || bpm <= 0) return;

    const beatInterval = (60 / bpm) * 1000; // ms 단위
    const checkInterval = 50; // 50ms마다 체크

    const interval = setInterval(async () => {
      const currentTime = await getCurrentTime();
      const timeSinceOffset = (currentTime - startOffset) * 1000; // ms 단위

      // 현재 시간이 offset 이후인지 확인
      if (timeSinceOffset < 0) return;

      // 마지막 Tick 이후 경과 시간
      const timeSinceLastTick = timeSinceOffset - lastMetronomeTimeRef.current;

      // beatInterval에 가까워지면 Tick 재생
      if (timeSinceLastTick >= beatInterval - checkInterval) {
        playMetronomeTick();
        lastMetronomeTimeRef.current = timeSinceOffset;
      }
    }, checkInterval);

    return () => clearInterval(interval);
  }, [metronomeEnabled, gameStarted, showTempoWizard, bpm, startOffset, getCurrentTime, playMetronomeTick]);

  const handleClear = useCallback(() => {
    if (confirm(t("모든 노트를 삭제할까요?"))) {
      useGameStore.setState({ recordedNotes: [] });
    }
  }, []);

  const handleExport = useCallback(() => {
    const json = chartToJson(recordedNotes, startOffset, bpm, keyMode, gridSegments, useGameStore.getState().breaks, useGameStore.getState().transplantRange);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kpopin_${videoId || "chart"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }, [recordedNotes, videoId, startOffset, bpm, keyMode, gridSegments]);

  const handleCopy = useCallback(async () => {
    const json = chartToJson(recordedNotes, startOffset, bpm, keyMode, gridSegments, useGameStore.getState().breaks, useGameStore.getState().transplantRange);
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = json;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [recordedNotes, startOffset, bpm, keyMode, gridSegments]);

  const handleImport = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const parsed = parseChartData(text);
      if (parsed.notes.length > 0) {
        useGameStore.setState({ recordedNotes: parsed.notes });
        setKeyMode(parsed.keyMode);
        if (parsed.bpm !== 120) setBpm(parsed.bpm);
        if (parsed.startOffset !== 0) setStartOffset(parsed.startOffset);
        setTempoReady(parsed.bpm > 0);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }, [setBpm, setStartOffset, setKeyMode]);

  /** 커뮤니티 공개(POST /charts) — 실패 이유를 담고, 403이면 초대코드 입력 UI를 열어 바로 재시도 가능하게 */
  const publishToCommunity = useCallback(async (entry: LibraryEntry): Promise<boolean> => {
    // 🖱 중복 발행 차단 — 연타·더블탭으로 같은 채보가 두 번 올라가는 것을 막는다(2026-11-12 실사고)
    if (publishInFlightRef.current) return false;
    publishInFlightRef.current = true;
    setPublishing(true);
    try {
      const shareUrl = generateShareUrl(entry);
      // 유튜브 제목은 80자를 넘기기 쉬움 → 서버 400 방지용으로 잘라서 전송
      const publishTitle = sanitizePublishTitle(entry.title);
      const res = await apiFetch("/charts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: publishTitle,
          artist: entry.artist,
          bpm: entry.bpm,
          videoId: entry.videoId,
          noteCount: entry.noteCount,
          keyMode: entry.keyMode,
          // 채보 본문/오프셋을 직접 전송 → shareUrl(URL) 디코드 의존 제거 (긴 채보에서 잘릴 위험 없음)
          notes: entry.notes,
          startOffset: entry.startOffset,
          // 🔓 제출 코드로 발행하면 관리목록에 "누가 제출했는지" 남긴다(선택 — 닉네임 없으면 생략)
          submitter: (() => {
            try {
              return getNickname() || "";
            } catch {
              return "";
            }
          })(),
          shareUrl,
        }),
      });
      if (res.ok) {
        // 🔓 제출 전용 코드 = 라이브 공개가 아니라 '검수 대기'로 접수된다(pending: true)
        let pending = false;
        try {
          const body = await res.json();
          pending = !!body?.pending;
        } catch {
          /* 본문 없음 = 예전과 동일하게 라이브 공개 */
        }
        setCommunityStatus(pending ? "pending" : "ok");
        setCommunityError(null);
        setNeedCode(false);
        setTitleTruncated(publishTitle !== entry.title.trim());
        lastPublishEntryRef.current = null;
        return true;
      }
      setCommunityStatus("fail");
      setTitleTruncated(false);
      setCommunityError(await describePublishError(res));
      if (res.status === 403) {
        setNeedCode(true);
        setShowCodeInput(true);
        lastPublishEntryRef.current = entry; // 코드 입력 후 그대로 재시도
      }
      return false;
    } catch {
      setCommunityStatus("fail");
      setCommunityError(t("네트워크 오류로 공개에 실패했어요 — 잠시 후 다시 시도해주세요."));
      return false;
    } finally {
      // 🖱 성공/실패/예외 **모두** 여기서 해제한다 — 안 풀면 이후 발행이 영구히 막힌다.
      publishInFlightRef.current = false;
      setPublishing(false);
    }
  }, []);

  /** 초대코드 저장 → (실패했던 채보가 있으면) 즉시 재공개 시도 */
  const handleApplyCode = useCallback(async () => {
    const code = normalizeBetaCode(codeInput);
    if (!code) return;
    // 🔎 저장 전 서버 검증 — 틀린 코드를 조용히 저장해 '보기 전용'에 갇히던 문제 (2026-12-12)
    const ok = await checkBetaCode(code);
    if (!ok) {
      setCodeError(t("초대코드가 올바르지 않아요 — 다시 확인해주세요."));
      setShowCodeInput(true);
      return;
    }
    setCodeError(null);
    setBetaCode(code);
    setCodeInput(code);
    setShowCodeInput(false);
    setCodeSavedFlash(true);
    setTimeout(() => setCodeSavedFlash(false), 2000);
    void loadCanEdit(); // 편집 권한 즉시 갱신(보기 전용 해제)
    const retry = lastPublishEntryRef.current;
    if (retry) {
      setCommunityStatus("idle");
      setCommunityError(null);
      await publishToCommunity(retry);
    } else {
      setCommunityStatus("idle");
      setCommunityError(null);
      setNeedCode(false);
    }
  }, [codeInput, publishToCommunity]);

  const handleSaveToLibrary = useCallback(() => {
    if (recordedNotes.length === 0) return;
    // 🖱 1.5초 내 재클릭(더블탭·연타)은 **무시** — 라이브러리 중복 저장 + 중복 발행 둘 다 막는다(2026-11-12)
    const _now = Date.now();
    if (_now - lastSaveClickRef.current < 1500) return;
    lastSaveClickRef.current = _now;
    if (publishInFlightRef.current) return; // 이미 발행 요청이 날아가 있으면 무시
    const entry = saveToLibrary({
      videoId: videoId ?? null,
      title: songTitleInput || videoTitle || videoId || "Untitled",
      artist: artistInput || "Unknown",
      bpm,
      startOffset,
      keyMode,
      notes: recordedNotes,
    });
    setSavedToLib(true);
    setTimeout(() => setSavedToLib(false), 2500);
    setCommunityStatus("idle");
    void publishToCommunity(entry);
  }, [recordedNotes, videoId, songTitleInput, artistInput, videoTitle, bpm, startOffset, keyMode, publishToCommunity]);

  const handlePublish = useCallback(() => {
    if (recordedNotes.length === 0) return;
    const entry: LibraryEntry = {
      id: "preview",
      videoId: videoId ?? null,
      title: songTitleInput || videoTitle || "Untitled",
      artist: artistInput || "Unknown",
      bpm,
      startOffset,
      keyMode,
      notes: recordedNotes,
      noteCount: recordedNotes.length,
      savedAt: Date.now(),
    };
    const url = generateShareUrl(entry);
    navigator.clipboard.writeText(url).catch(() => {
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    });
    setPublishFlash(true);
    setTimeout(() => setPublishFlash(false), 3000);
  }, [recordedNotes, videoId, songTitleInput, artistInput, videoTitle, bpm, startOffset]);

  const handleLoadFromLibrary = useCallback((entry: LibraryEntry) => {
    useGameStore.setState({ recordedNotes: entry.notes });
    setKeyMode(entry.keyMode);
    setBpm(entry.bpm);
    setStartOffset(entry.startOffset);
    setSongTitleInput(entry.title);
    setArtistInput(entry.artist);
    setTempoReady(entry.bpm > 0);
    if (entry.videoId && entry.videoId !== videoId) {
      setVideoId(entry.videoId);
      setYoutubeUrl(`https://youtu.be/${entry.videoId}`);
      setIsVideoReady(false);
    }
    setShowLibrary(false);
  }, [videoId, setBpm, setStartOffset, setVideoId, setYoutubeUrl, setIsVideoReady, setKeyMode]);

  useEffect(() => {
    if (!showChangeVideo) return;
    navigator.clipboard.readText().then((text) => {
      const vid = extractVideoId(text.trim());
      if (vid) setChangeVideoInput(text.trim());
    }).catch(() => {});
  }, [showChangeVideo]);

  const handleChangeVideo = useCallback(() => {
    const vid = extractVideoId(changeVideoInput.trim());
    if (!vid) return;
    setVideoId(vid);
    setYoutubeUrl(`https://youtu.be/${vid}`);
    setIsVideoReady(false);
    setLocalVideoTitle("");
    setSongTitleInput("");
    setArtistInput("");
    setChangeVideoInput("");
    setShowChangeVideo(false);
    setTempoReady(false); // 새 영상 = 박자 새로 잡아야 함(REC가 다시 1단계부터)
  }, [changeVideoInput, setVideoId, setYoutubeUrl, setIsVideoReady]);

  const handleTestPlay = useCallback(() => {
    if (recordedNotes.length === 0) return;
    // 테스트 플레이는 세션 KPI(연속 곡/이어하기 콤보)를 오염시키지 않도록 초기화한다.
    resetSessionStats();
    setSelectedSongId(videoId);
    setChart([...recordedNotes].sort((a, b) => a.time - b.time));
    startTestPlay();
  }, [recordedNotes, setChart, setSelectedSongId, startTestPlay, videoId]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  const displayTitle = songTitleInput || videoTitle || videoId || "DEMO MODE";

  return (
    <div
      className="bg-[#150a1e] flex flex-col overflow-hidden relative"
      style={{ height: "100dvh" }}
    >
      <GameEngine playerRef={playerRef} />

      {/* 🚫 뒤로가기 차단 안내 */}
      {leaveBlocked && (
        <div
          className="fixed left-0 right-0 mx-auto w-fit bottom-6 z-[70] px-4 py-2.5 rounded-2xl text-[12px] font-extrabold text-white shadow-2xl"
          style={{ background: "linear-gradient(135deg,#ff5fa2,#a855f7)" }}
          data-testid="editor-back-blocked"
        >
          🚫 {t("편집 중엔 뒤로가기로 못 나가요 — 나가려면 상단 ← 버튼")}
        </div>
      )}

      <div className="relative z-10 flex flex-col lg:flex-row w-full" style={{ height: "100dvh" }}>
        {/* Left Panel */}
        <div className="flex flex-col w-full lg:w-[400px] xl:w-[480px] min-h-0 min-w-0 shrink lg:shrink-0 lg:border-r lg:border-white/5 bg-[#0a0a15] z-20 overflow-y-auto overflow-x-hidden">
          {/* ↩︎ 이어서 편집 안내 — 링크를 다시 열어도 편집본이 살아있다는 걸 알려준다 */}
          {resumedDraft && (
            <div
              className="shrink-0 flex items-center gap-2 px-3 py-2"
              style={{
                background: "linear-gradient(90deg, rgba(168,85,247,0.30), rgba(255,95,162,0.30))",
                borderBottom: "1px solid rgba(255,95,162,0.40)",
              }}
            >
              <span className="flex-1 text-[11px] font-bold text-white leading-tight">
                ↩︎ {t("이전에 편집하던 내용을 이어서 열었어요")}
              </span>
              <button
                data-testid="editor-reset-source"
                onClick={resetToSource}
                className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold text-white"
                style={{ background: "linear-gradient(135deg,#ff5fa2,#a855f7)", touchAction: "manipulation" }}
              >
                {t("원본으로 초기화")}
              </button>
              <button
                data-testid="editor-keep-current"
                onClick={() => {
                  if (!videoId) return;
                  dismissEditResumed(editStateId(videoId, keyMode));   // 다시는 이 배너가 안 뜨게(localStorage 기억)
                  setResumedDraft(false);
                }}
                className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold text-white bg-white/12 border border-white/22 active:bg-white/25"
                style={{ touchAction: "manipulation" }}
                title={t("이어서 편집 — 안내 닫기")}
              >
                {t("지금 작업 유지")}
              </button>
            </div>
          )}
          <div className="px-3 py-2 bg-black/60 backdrop-blur-sm border-b border-white/8 shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              {showChangeVideo ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={changeVideoInput}
                    onChange={(e) => setChangeVideoInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleChangeVideo()}
                    placeholder={t("YouTube URL 붙여넣기...")}
                    autoFocus
                    className="flex-1 bg-black/50 border border-pink-500/40 rounded-lg px-2.5 py-1 text-white text-xs focus:outline-none"
                  />
                  <button
                    onClick={handleChangeVideo}
                    className="px-2 py-1 bg-pink-500/20 border border-pink-500/40 rounded-lg text-pink-300 text-xs hover:bg-pink-500/30 transition-colors"
                  >
                    {t("변경")}
                  </button>
                  <button onClick={() => setShowChangeVideo(false)} className="text-white/30">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                /* 제목 + 기본정보를 **아이콘 높이 한 줄**로 압축 (2026-11-08 종호님:
                    *"그 아이콘 높이만큼만 왼쪽 타이틀하고 채보 기본정보 표기하면 좋을듯"*) */
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <p className="text-white/85 text-[11px] font-bold truncate">{displayTitle}</p>
                  <span className="text-white/35 text-[9px] font-semibold truncate shrink-0">
                    {recordedNotes.length}n · {bpm}BPM
                    {snapEnabled ? ` · 1/${Math.round(1 / snapBeats)}` : ""}
                    {startOffset > 0 ? ` · ${startOffset.toFixed(2)}s` : ""}
                  </span>
                  <button
                    onClick={() => setShowChangeVideo(true)}
                    className="text-white/25 hover:text-white/60 shrink-0"
                    title={t("영상 변경")}
                  >
                    <Link className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* 🔑 초대코드 — 보기 전용일 때 크게 노출 (2026-12-12 종호님: "어디서 넣는지 모르겠다") */}
              <button
                onClick={() => setShowCodeInput(true)}
                data-testid="btn-invite-code"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-black transition-colors ${
                  readOnly || !getBetaCode()
                    ? "bg-amber-500/25 border-amber-400/50 text-amber-200 active:bg-amber-500/40"
                    : "bg-white/5 border-white/10 text-white/55 active:bg-white/20"
                }`}
                title={t("초대코드")}
              >
                <KeyRound className="w-4 h-4" /> {(readOnly || !getBetaCode()) ? t("초대코드") : null}
              </button>
              {/* 🔒 편집 권한 없음 표시 (2026-12-11) */}
              {readOnly && (
                <span
                  data-testid="editor-readonly-chip"
                  className="px-2 py-1 rounded-lg bg-white/8 border border-white/15 text-white/70 text-[10.5px] font-bold whitespace-nowrap"
                  title={t("편집·플레이는 자유, 저장·발행은 초대코드 필요")}
                >
                  🔒 {t("저장은 코드 필요")}
                </span>
              )}
              {/* 🚀 **저장·발행을 상단으로** (2026-11-08 종호님:
                  *"저장 및 발행이 추가기능에 들어가야 있어 불편하니 우측 상단에 잘 안쓰는 것들을 리무브하면 좋을듯"*) */}
              <button
                onClick={() => (readOnly ? requirePermission() : handleSaveToLibrary())}
                data-testid="btn-save-publish"
                disabled={publishing}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-pink-500/25 border border-pink-400/50 text-white text-[11px] font-black active:bg-pink-500/45 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title={
                  readOnly
                    ? t("정식 초대코드가 필요합니다 (보기 전용)")
                    : publishing
                      ? t("저장 중…")
                      : t("내 채보에 저장 + 커뮤니티 공개")
                }
              >
                <Save className={`w-4 h-4 ${publishing ? "animate-pulse" : ""}`} />
              </button>

              {/* ⋯ 잘 안 쓰는 것들(곡 정보·JSON·설정·초대코드·공유링크) — 여기 접어둔다 */}
              <div className="relative shrink-0">
                <button
                  onClick={() => setShowTopMenu((v) => !v)}
                  data-testid="btn-more"
                  className={`px-2 py-1.5 rounded-lg border text-[12px] font-black transition-colors ${
                    showTopMenu ? "bg-white/20 border-white/30 text-white" : "bg-white/5 border-white/10 text-white/45"
                  }`}
                  title={t("더보기")}
                >
                  ⋯
                </button>
                {showTopMenu && (
                  <div className="absolute right-0 top-9 z-50 w-44 rounded-xl border border-white/15 bg-black/95 backdrop-blur p-1.5 flex flex-col gap-1 shadow-2xl">
                    <button
                      onClick={() => { setShowInfoEdit(!showInfoEdit); setShowTopMenu(false); }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white/5 text-white/80 text-[11px] font-bold active:bg-white/20"
                    >
                      <User className="w-3.5 h-3.5" /> {t("곡 정보")}
                    </button>
                    <button
                      onClick={() => { setShowJson(true); setShowTopMenu(false); }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white/5 text-white/80 text-[11px] font-bold active:bg-white/20"
                    >
                      <FileJson className="w-3.5 h-3.5" /> {t("채보 JSON")}
                    </button>
                    <button
                      onClick={() => { handlePublish(); setShowTopMenu(false); }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white/5 text-white/80 text-[11px] font-bold active:bg-white/20"
                    >
                      <Copy className="w-3.5 h-3.5" /> {publishFlash ? t("복사됨 ✓") : t("공유 링크 복사")}
                    </button>
                    <button
                      onClick={() => { setShowSettings(true); setShowTopMenu(false); }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white/5 text-white/80 text-[11px] font-bold active:bg-white/20"
                    >
                      <Settings className="w-3.5 h-3.5" /> {t("설정")}
                    </button>
                    <button
                      onClick={() => { setShowCodeInput((v) => !v); setShowTopMenu(false); }}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-[11px] font-bold ${
                        needCode || !getBetaCode() ? "bg-amber-500/25 text-amber-200" : "bg-white/5 text-white/80"
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" /> {t("초대코드")}
                    </button>
                  </div>
                )}
              </div>

              {/* ← **나가기** — 좌상단이 '1초 뒤로'(핵심 바)와 겹쳐 오클릭이 잦아 우측 끝으로 이동
                  (2026-11-08 종호님: *"뒤로가기 버튼이 1초전하고 중복 클릭되서 매우 불편하니 우측 상단으로"*) */}
              <button
                onClick={handleBack}
                data-testid="btn-back"
                className="flex items-center px-2.5 py-1.5 rounded-lg bg-white/8 border border-white/15 text-white/70 active:bg-white/25 transition-colors"
                title={t("편집 나가기")}
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>

          {(showCodeInput || codeSavedFlash) && (
            <div className="flex flex-wrap gap-2 mt-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => { setCodeInput(e.target.value); if (codeError) setCodeError(null); }}
                onKeyDown={(e) => e.key === "Enter" && handleApplyCode()}
                placeholder={t("초대코드 입력 (초대 링크 전체 붙여넣기도 OK)")}
                autoComplete="off"
                className={`flex-1 min-w-[160px] bg-black/40 border rounded-lg px-2.5 py-1.5 text-white text-xs placeholder-white/25 focus:outline-none ${
                  codeSavedFlash
                    ? "border-green-400/60 text-green-200"
                    : "border-amber-500/40 focus:border-amber-400/70"
                }`}
              />
              <button
                onClick={handleApplyCode}
                disabled={!codeInput.trim()}
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold hover:bg-amber-500/30 disabled:opacity-40 transition-colors"
              >
                {codeSavedFlash ? t("저장됨 ✓") : t("코드 저장")}
              </button>
            </div>
          )}
          {codeError && showCodeInput && (
            <p className="text-red-400 text-[11px] mt-1.5 font-bold" data-testid="code-error">⚠️ {codeError}</p>
          )}
          {permMsg && (
            <div
              className="fixed left-1/2 top-3 z-[100] -translate-x-1/2 max-w-[92vw] rounded-xl border border-amber-400/50 bg-black/92 px-4 py-2.5 text-[12px] font-bold text-amber-100 shadow-2xl"
              data-testid="perm-toast"
            >
              🔒 {permMsg}
            </div>
          )}

          {showInfoEdit && (
            <div className="flex gap-2 mt-2">
              <input
                type="text"
                value={songTitleInput}
                onChange={(e) => setSongTitleInput(e.target.value)}
                placeholder={t("곡 제목")}
                className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 text-white text-xs placeholder-white/20 focus:outline-none focus:border-violet-400/50"
              />
              <input
                type="text"
                value={artistInput}
                onChange={(e) => setArtistInput(e.target.value)}
                placeholder={t("아티스트")}
                className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 text-white text-xs placeholder-white/20 focus:outline-none focus:border-violet-400/50"
              />
              <button
                onClick={() => setShowInfoEdit(false)}
                className="text-white/30 hover:text-white/70 transition-colors"
              >
                <Check className="w-4 h-4 text-green-400" />
              </button>
            </div>
          )}
        </div>

        {/* ⭐ 핵심 바 (v2 IA · 2026-11-08) — 매일 쓰는 것만 항상 노출: 재생/정지 · ±1초 · 그리드 4·8·16박
            종호님: *"버튼들이 너무 큼. 기존 크기 정도로 하고 두줄내 배치"* → zoom 0.82 로 기존 툴바 크기에 맞춤 */}
        <div
          data-testid="core-bar"
          className="flex flex-wrap items-center gap-0.5 px-1.5 py-1 bg-black/55 border-b border-white/10 shrink-0"
          style={{ zoom: 0.82 }}
        >
          {/* ⛔ 상단 재생 버튼 삭제 — 2026-11-08 종호님: *"제일 왼쪽 상단 재생버튼은 손이 잘 안 가서 빼도 될거같고
              원래 있던 재생/일시정지 버튼(오른쪽)이 잘 쓰이는데 너무 작음"* → 재생은 타임라인 툴바의
              `▶︎/❚❚` 하나로 일원화하고 **그 버튼을 크게** 키웠다( TimelineEditor ). */}
          <div className="flex rounded-lg overflow-hidden border border-white/15">
            <button
              onClick={() => void seekBy(-1)}
              data-testid="core-seek-back"
              className="px-2.5 py-2 text-xs font-bold text-white/80 active:bg-white/20 transition-colors"
              title={t("1초 뒤로")}
            >
              ⟲ 1s
            </button>
            <button
              onClick={() => void seekBy(1)}
              data-testid="core-seek-fwd"
              className="px-2.5 py-2 text-xs font-bold text-white/80 border-l border-white/15 active:bg-white/20 transition-colors"
              title={t("1초 앞으로")}
            >
              1s ⟳
            </button>
          </div>
          <div className="flex items-center gap-1 ml-1">
            {/* 🖥️ '그리드' 라벨은 좁은 화면에서 **숨긴다** — 한 줄 유지가 우선(2026-11-10 종호님:
                *"모어가 한칸 내려온게 별로네"*). 칩(Free·1/4·1/8·1/16)만 봐도 의미가 통한다. */}
            <span className="hidden sm:inline text-white/35 text-[10px] shrink-0">{t("그리드")}</span>
            {/* 🔀 스냅과 통합 — Free(스냅 없음)부터 한 줄로 (2026-11-08 종호님) */}
            <button
              onClick={() => setSnapEnabled(false)}
              data-testid="core-grid-free"
              className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                !snapEnabled
                  ? "bg-pink-500/30 border-pink-400/60 text-pink-100"
                  : "bg-white/5 border-white/12 text-white/60"
              }`}
              title={t("스냅 없음(자유)")}
            >
              Free
            </button>
            {SNAP_UNITS.filter((u) => ["1/4", "1/8", "1/16"].includes(u.label)).map((u) => (
              <button
                key={u.label}
                onClick={() => {
                  setSnapEnabled(true);
                  setSnapBeats(u.beats);
                }}
                data-testid={`core-grid-${u.label.replace("/", "")}`}
                className={`px-2 py-2 rounded-lg text-xs font-bold border transition-colors ${
                  snapEnabled && snapBeats === u.beats
                    ? "bg-violet-500/30 border-violet-400/60 text-violet-100"
                    : "bg-white/5 border-white/12 text-white/60"
                }`}
                title={t("그리드 {lab}", { lab: u.label })}
              >
                {u.label}
              </button>
            ))}
          </div>
          {/* 🔻 구간(마디 복사) — 가끔 쓰므로 **접어둔다** (2026-11-08 종호님: 작업영역 70% 목표) */}
          <button
            onClick={() => setSectionOpen((v) => !v)}
            data-testid="section-toggle"
            className="px-2 py-2 rounded-lg text-xs font-bold bg-white/10 border border-white/15 text-white/75 active:bg-white/20 transition-colors"
            title={t("마디 구간 복사 → 붙여넣기")}
          >
            {t("구간")} {sectionOpen ? "▾" : "▸"}
          </button>
          {sectionOpen && (
          <div className="flex flex-wrap items-center gap-1 basis-full order-last">
            <span className="text-white/35 text-[10px] shrink-0">{t("마디")}</span>
            <div className="flex items-center rounded-lg overflow-hidden border border-white/15">
              <span className="px-1.5 py-1 text-[11px] font-bold text-white/55 bg-white/5 leading-none">🅰</span>
              <button
                onClick={() => setBarA((v) => Math.max(0, v - 1))}
                className="px-2 py-1 text-[11px] font-bold text-white/75 active:bg-white/20 transition-colors leading-none"
              >
                ◀
              </button>
              <BarNumInput
                value={barA}
                onCommit={setBarA}
                testId="bar-a-input"
                className="w-12 px-1 py-1 text-center text-sm font-extrabold text-white bg-black/45 tabular-nums outline-none focus:bg-sky-500/25 leading-none"
              />
              <button
                onClick={() => setBarA((v) => v + 1)}
                className="px-2 py-1 text-[11px] font-bold text-white/75 active:bg-white/20 transition-colors leading-none"
              >
                ▶
              </button>
              <button
                onClick={() => setBarA(Math.max(0, barIndexAtX(playerTime)))}
                data-testid="bar-a"
                title={t("현재 재생 위치의 마디로")}
                className="px-1.5 py-1 text-[12px] text-sky-200 active:bg-white/20 transition-colors leading-none"
              >
                📍
              </button>
            </div>
            <div className="flex items-center rounded-lg overflow-hidden border border-white/15">
              <span className="px-1.5 py-1 text-[11px] font-bold text-white/55 bg-white/5 leading-none">🅱</span>
              <button
                onClick={() => setBarB((v) => Math.max(0, v - 1))}
                className="px-2 py-1 text-[11px] font-bold text-white/75 active:bg-white/20 transition-colors leading-none"
              >
                ◀
              </button>
              <BarNumInput
                value={barB}
                onCommit={setBarB}
                testId="bar-b-input"
                className="w-12 px-1 py-1 text-center text-sm font-extrabold text-white bg-black/45 tabular-nums outline-none focus:bg-fuchsia-500/25 leading-none"
              />
              <button
                onClick={() => setBarB((v) => v + 1)}
                className="px-2 py-1 text-[11px] font-bold text-white/75 active:bg-white/20 transition-colors leading-none"
              >
                ▶
              </button>
              <button
                onClick={() => setBarB(Math.max(0, barIndexAtX(playerTime)))}
                data-testid="bar-b"
                title={t("현재 재생 위치의 마디로")}
                className="px-1.5 py-1 text-[12px] text-fuchsia-200 active:bg-white/20 transition-colors leading-none"
              >
                📍
              </button>
            </div>
            {/* ♻️ **이식 구간 자동 선택** (2026-11-09 종호님: *"구간 편집기능에 이식 구간 자동 선택하는 기능만"*)
                — 기존 발행 채보에서 복사해 온 시간범위를 🅰~🅱 로 한 번에 잡아준다(칸 안 늘게 작은 칩). */}
            {transplantRange && (
              <button
                onClick={() => {
                  const i = Math.max(0, barIndexAtX(transplantRange[0]));
                  const j = Math.max(i, barIndexAtX(transplantRange[1]));
                  setBarA(i);
                  setBarB(j);
                  setTempoNote(
                    t("♻️ 이식 구간 선택 · 마디 {a}~{b} (기존 채보 재사용 범위)", { a: i + 1, b: j + 1 }),
                  );
                }}
                data-testid="section-transplant"
                title={t("기존 채보에서 이식(재사용)해 온 구간을 자동으로 선택")}
                className="px-1.5 py-1 rounded-md text-[10px] font-bold leading-none bg-teal-500/20 border border-teal-400/45 text-teal-100 active:bg-teal-500/40 transition-colors"
              >
                {t("♻️ 이식")}
              </button>
            )}
            <button
              onClick={() => {
                if (bpm <= 0) {
                  setTempoNote(t("먼저 BPM을 잡아주세요"));
                  return;
                }
                const i = Math.min(barA, barB);
                const j = Math.max(barA, barB);
                const d0 = barTimeX(i);
                const d1 = barTimeX(j + 1);
                const cnt = recordedNotes.filter((n) => n.time >= d0 - 1e-6 && n.time < d1 - 1e-6).length;
                if (!cnt) {
                  setTempoNote(t("마디 {a}~{b} 에는 노트가 없어요", { a: i + 1, b: j + 1 }));
                  return;
                }
                window.dispatchEvent(new CustomEvent("beat:selBars", { detail: { a: i, b: j } }));
                setTempoNote(
                  t("마디 {a}~{b} 노트 {n}개 선택 — 툴바 ▲▼ 로 1격자 이동", { a: i + 1, b: j + 1, n: cnt }),
                );
              }}
              data-testid="section-select-notes"
              className="px-2 py-1 rounded-md text-[11px] font-bold bg-amber-500/25 border border-amber-400/50 text-amber-100 active:bg-amber-500/40 transition-colors leading-none"
            >
              {t("🎯 노트 일괄 선택")}
            </button>
            <button
              onClick={() => {
                if (bpm <= 0) {
                  setTempoNote(t("먼저 BPM을 잡아주세요"));
                  return;
                }
                const i = Math.min(barA, barB);
                const j = Math.max(barA, barB);
                const d0 = barTimeX(i);
                const d1 = barTimeX(j + 1);
                const cnt = recordedNotes.filter((n) => n.time >= d0 - 1e-6 && n.time < d1 - 1e-6).length;
                if (!cnt) {
                  setTempoNote(t("마디 {a}~{b} 에는 노트가 없어요", { a: i + 1, b: j + 1 }));
                  return;
                }
                setPasteConfirm({ count: cnt, dst: i, nbars: j - i + 1, mode: "delete" });
                setTempoNote(t("마디 {a}~{b} 노트 {n}개 — 지울까요?", { a: i + 1, b: j + 1, n: cnt }));
              }}
              data-testid="section-delete"
              className="px-2 py-1 rounded-md text-[11px] font-bold bg-rose-500/20 border border-rose-400/45 text-rose-100 active:bg-rose-500/35 transition-colors leading-none"
            >
              {t("🗑 선택 삭제")}
            </button>
            <button
              onClick={() => {
                if (bpm <= 0) {
                  setTempoNote(t("먼저 BPM을 잡아주세요"));
                  return;
                }
                const i = Math.min(barA, barB);
                const j = Math.max(barA, barB);
                const t0 = barTimeX(i);
                const t1 = barTimeX(j + 1);
                sectionClipRef.current = extractRange(recordedNotes, t0, t1);
                clipSpanRef.current = Math.max(0, t1 - t0);
                setPasteConfirm(null);
                setTempoNote(
                  t("마디 {a}~{b} 구간 복사 · {n}개 노트", { a: i + 1, b: j + 1, n: sectionClipRef.current.length }),
                );
              }}
              data-testid="section-copy"
              className="px-2 py-1 rounded-md text-[11px] font-bold bg-sky-500/20 border border-sky-400/40 text-sky-100 active:bg-sky-500/35 transition-colors leading-none"
            >
              {t("구간 복사")}
            </button>
            <div className="flex items-center rounded-lg overflow-hidden border border-emerald-400/40 bg-black/35">
              <span className="px-1.5 py-1 text-[10px] font-bold text-emerald-100/85 bg-emerald-500/20 shrink-0 leading-none">
                {t("붙일 마디")}
              </span>
              <BarNumInput
                value={pasteBar}
                onCommit={setPasteBar}
                testId="paste-bar-input"
                className="w-12 px-1 py-1 text-center text-sm font-extrabold text-white bg-black/45 tabular-nums outline-none focus:bg-emerald-500/25 leading-none"
              />
              <button
                onClick={() => setPasteBar(Math.max(0, barIndexAtX(playerTime)))}
                title={t("현재 재생 위치의 마디로")}
                className="px-1.5 py-1 text-[12px] text-emerald-200 active:bg-white/20 transition-colors leading-none"
              >
                📍
              </button>
            </div>
            <button
              onClick={() => {
                const clip = sectionClipRef.current;
                if (!clip.length) {
                  setTempoNote(t("먼저 구간을 복사하세요"));
                  return;
                }
                if (bpm <= 0) {
                  setTempoNote(t("먼저 BPM을 잡아주세요"));
                  return;
                }
                const nbars = Math.max(1, Math.abs(barB - barA) + 1);
                // 📥 재생 위치가 아니라 **입력한 마디(pasteBar)** 로 붙인다
                const dst = Math.max(0, pasteBar);
                const d0 = barTimeX(dst);
                const d1 = barTimeX(dst + nbars);
                // 🚦 목적지에 노트가 있으면 **지우고 덮을지 먼저 묻는다**
                //    (2026-11-08 종호님: *"그 구간에 노트가 있다면 노트가 몇개 있습니다 지우고 덮겟습니까?
                //      예 아니오 하고"*)
                const occupied = recordedNotes.filter(
                  (n) => n.time >= d0 - 1e-6 && n.time < d1 - 1e-6,
                ).length;
                if (occupied > 0) {
                  setPasteConfirm({ count: occupied, dst, nbars });
                  setTempoNote(
                    t("마디 {a}~{b} 에 노트 {n}개 — 지우고 덮을까요?", {
                      a: dst + 1,
                      b: dst + nbars,
                      n: occupied,
                    }),
                  );
                  return;
                }
                doPasteSection(dst, nbars, clip);
              }}
              data-testid="section-paste"
              className="px-2 py-1 rounded-md text-[11px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 active:bg-emerald-500/35 transition-colors leading-none"
            >
              {t("붙여넣기(대체)")}
            </button>

            {/* 📍 **현시점(시간) 붙여넣기** — 마디 격자가 안 맞는 구간용 (2026-11-08 종호님:
                *"구간 붙여넣기할때 마디간 안 맞을 경우 대비해서 현시점에 붙여넣기도 있으면 좋을듯"*) */}
            <button
              onClick={() => {
                const clip = sectionClipRef.current;
                if (!clip.length) {
                  setTempoNote(t("먼저 구간을 복사하세요"));
                  return;
                }
                const span = Math.max(0.25, clipSpanRef.current);
                const at = Math.max(0, parseFloat(playerTime.toFixed(3)));
                const occupied = recordedNotes.filter(
                  (n) => n.time >= at - 1e-6 && n.time < at + span - 1e-6,
                ).length;
                if (occupied > 0) {
                  setPasteConfirm({ count: occupied, dst: 0, nbars: 0, mode: "pasteAt", t0: at });
                  setTempoNote(
                    t("{t}초 지점에 노트 {n}개 — 지우고 덮을까요?", {
                      t: at.toFixed(2),
                      n: occupied,
                    }),
                  );
                  return;
                }
                doPasteAtTime(at);
              }}
              data-testid="section-paste-at"
              className="px-2 py-1 rounded-md text-[11px] font-bold bg-teal-500/20 border border-teal-400/45 text-teal-100 active:bg-teal-500/35 transition-colors leading-none"
            >
              {t("📍 현시점에 붙여넣기")}
            </button>

            {/* ↩️ 되돌리기 — 구간 편집과 타임라인 편집이 **같은 스택**을 쓴다 */}
            <button
              onClick={() => {
                setPasteConfirm(null);
                if (useGameStore.getState().undoNotes()) setTempoNote(t("되돌렸어요"));
                else setTempoNote(t("되돌릴 게 없어요"));
              }}
              disabled={histUndoLen === 0}
              data-testid="section-undo"
              className="px-2 py-1 rounded-md text-[11px] font-bold bg-white/10 border border-white/20 text-white/85 disabled:opacity-40 active:bg-white/20 transition-colors leading-none"
            >
              {`↩️ ${t("되돌리기")}${histUndoLen ? ` ${histUndoLen}` : ""}`}
            </button>

            {/* 🪞 좌우 대칭 붙여넣기 (2026-11-08 종호님: "좌우 대칭 모드 이렇게 만들면 좋을듯") */}
            <label
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/5 border border-white/12 text-[11px] text-white/70 shrink-0 leading-none"
              title={t("복사한 구간을 좌우 반전해서 붙여넣기")}
            >
              <input
                type="checkbox"
                checked={mirrorPaste}
                onChange={(e) => setMirrorPaste(e.target.checked)}
                data-testid="section-mirror"
                className="accent-fuchsia-400 w-3.5 h-3.5"
              />
              {t("🪞 좌우 대칭")}
            </label>

            {/* 🚦 덮어쓰기 확인 — 예/아니오 */}
            {pasteConfirm && (
              <div
                data-testid="section-confirm"
                className="flex flex-wrap items-center gap-1.5 w-full px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/45 leading-none"
              >
                <span className="flex-1 min-w-[140px] text-[11px] font-bold text-amber-100">
                  {pasteConfirm.mode === "delete"
                    ? t("마디 {a}~{b} 노트 {n}개를 지울까요?", {
                        a: pasteConfirm.dst + 1,
                        b: pasteConfirm.dst + pasteConfirm.nbars,
                        n: pasteConfirm.count,
                      })
                    : pasteConfirm.mode === "pasteAt"
                      ? t("{t}초 지점 노트 {n}개 — 지우고 덮을까요?", {
                          t: (pasteConfirm.t0 ?? 0).toFixed(2),
                          n: pasteConfirm.count,
                        })
                      : t("노트 {n}개 있습니다 — 지우고 덮을까요?", { n: pasteConfirm.count })}
                </span>
                <button
                  onClick={() =>
                    pasteConfirm.mode === "delete"
                      ? doDeleteSection(pasteConfirm.dst, pasteConfirm.nbars)
                      : pasteConfirm.mode === "pasteAt"
                        ? doPasteAtTime(pasteConfirm.t0 ?? 0)
                        : doPasteSection(pasteConfirm.dst, pasteConfirm.nbars, sectionClipRef.current)
                  }
                  data-testid="section-confirm-yes"
                  className="px-3.5 py-1 rounded-lg text-[11px] font-extrabold bg-amber-400 text-black active:opacity-80 transition-opacity leading-none"
                >
                  {t("예")}
                </button>
                <button
                  onClick={() => {
                    setPasteConfirm(null);
                    setTempoNote(t("붙여넣기를 취소했어요"));
                  }}
                  data-testid="section-confirm-no"
                  className="px-3.5 py-1 rounded-lg text-[11px] font-extrabold bg-white/12 border border-white/22 text-white active:bg-white/25 transition-colors leading-none"
                >
                  {t("아니오")}
                </button>
              </div>
            )}
          </div>
          )}

          <button
            onClick={() => setExtrasOpen((v) => !v)}
            data-testid="extras-toggle"
            className="ml-auto px-2.5 py-2 rounded-lg text-xs font-bold bg-white/10 border border-white/15 text-white/75 active:bg-white/20 transition-colors"
            title={t("박자·레코드·에딧 도구 펼치기/접기")}
          >
            {extrasOpen ? t("추가기능 ▾") : t("추가기능 ▸")}
          </button>
        </div>

        <div
          className="flex flex-col gap-1 px-2 py-1 bg-black/35 border-b border-white/5 shrink-0 leading-none"
          style={{
            maxHeight: extrasOpen ? undefined : 0,
            overflow: extrasOpen ? undefined : "hidden",
            paddingTop: extrasOpen ? undefined : 0,
            paddingBottom: extrasOpen ? undefined : 0,
          }}
        >
          {/* ① 박자·싱크 (페이즈 접힘 · 2026-11-08 종호님: "페이즈 별로 나누고 페이즈 펼침") */}
          <button
            onClick={() => setPhaseOpen((s) => ({ ...s, p1: !s.p1 }))}
            data-testid="phase-1-toggle"
            className="self-start px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white/8 border border-white/12 text-white/70 active:bg-white/15 transition-colors leading-none"
          >
            {phaseOpen.p1 ? "▾" : "▸"} {t("① 박자·싱크")}
          </button>
          {/* Row A — BPM/싱크 도구 (넘치면 자동 줄바꿈 → 가로 스크롤 없음) */}
          <div
            className="flex flex-wrap gap-2 items-center min-w-0"
            style={{ display: phaseOpen.p1 ? undefined : "none" }}
          >
            {/* 🎯 롱폼 30초 단위 싱크 자동보정 — MV 인트로/브레이크 뒤에 생기는 '2절 밀림' 을 창별로 다시 맞춘다
                (2026-11-08 종호님: *"롱폼은 30초 단위로 싱크 보정하고 브레이크 구간 bpm 변경 같은거 좀 만들어야할듯"*) */}
            <button
              onClick={async () => {
                if (!videoId) {
                  setTempoNote(t("영상이 없어요"));
                  return;
                }
                setTempoNote(t("🎯 30초 단위 싱크 보정 중… (곡 길이에 따라 1~3분)"));
                try {
                  const r = await fetch("/api/manage/syncfix", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ vid: videoId, window: 30, maxShiftMs: 150, apply: true }),
                  });
                  const j = await r.json();
                  if (!j?.job) throw new Error(String(j?.error || "job_failed"));
                  let res: any = null;
                  for (let i = 0; i < 160; i++) {
                    await new Promise((s) => setTimeout(s, 1500));
                    const p: any = await (await fetch(`/api/manage/job?id=${j.job}`)).json();
                    if (p?.status === "done" || p?.status === "error") {
                      res = p;
                      break;
                    }
                  }
                  const nodes = res?.result?.nodes as [number, number][] | undefined;
                  if (!nodes || !nodes.length) {
                    setTempoNote(
                      t("보정 실패 — {m}", { m: String(res?.output ?? t("응답 없음")).slice(-90) }),
                    );
                    return;
                  }
                  const next = applySyncNodes(recordedNotes, nodes);
                  const st = useGameStore.getState();
                  st.pushHist(recordedNotes);
                  st.applyNotes(next);
                  const b = res?.result?.before ?? [];
                  const a = res?.result?.after ?? [];
                  setTempoNote(
                    t("🎯 싱크 보정 완료 · {b0}ms/{b1}% → {a0}ms/{a1}% · {n}노트 이동", {
                      b0: b[0] ?? "-",
                      b1: b[1] ?? "-",
                      a0: a[0] ?? "-",
                      a1: a[1] ?? "-",
                      n: res?.result?.moved ?? 0,
                    }),
                  );
                } catch (e) {
                  setTempoNote(t("보정 실패: {e}", { e: String(e).slice(0, 70) }));
                }
              }}
              data-testid="syncfix"
              className="w-full px-3 py-1.5 rounded-lg text-[12px] font-extrabold text-white bg-gradient-to-r from-sky-500/85 to-fuchsia-500/85 active:opacity-80 transition-opacity"
              title={t("30초 창마다 노트를 오디오에 다시 맞춥니다 · 되돌리기 가능")}
            >
              {t("🎯 30초 단위 싱크 자동보정 (롱폼)")}
            </button>

            {/* 🎚 **격자 세그먼트 자동 추정** — 30초마다 BPM·박 위상을 역산해 구간을 자동 분할
                (2026-11-08 종호님: *"1번으로 하되 30초마다 bpm잡고 역산해서 해당 구간을 자동으로 찾아야겟지??"*) */}
            <button
              onClick={async () => {
                if (!videoId) {
                  setTempoNote(t("영상이 없어요"));
                  return;
                }
                setTempoNote(t("🎚 격자 자동 추정 중… (30초 창별 BPM·위상 역산)"));
                try {
                  const r = await fetch("/api/manage/gridfit", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ vid: videoId, window: 30 }),
                  });
                  const j = await r.json();
                  if (!j?.job) throw new Error(String(j?.error || "job_failed"));
                  let res: any = null;
                  for (let i = 0; i < 160; i++) {
                    await new Promise((s) => setTimeout(s, 1500));
                    const p: any = await (await fetch(`/api/manage/job?id=${j.job}`)).json();
                    if (p?.status === "done" || p?.status === "error") {
                      res = p;
                      break;
                    }
                  }
                  const segs = res?.result?.segments as
                    | { t: number; bpm: number; offset: number; bar0: number; cons?: number }[]
                    | undefined;
                  if (!segs || !segs.length) {
                    setTempoNote(t("추정 실패 — {m}", { m: String(res?.output ?? t("응답 없음")).slice(-90) }));
                    return;
                  }
                  setGridSegments(segs);
                  setBpm(Math.round(segs[0].bpm * 100) / 100);
                  setStartOffset(segs[0].offset);
                  setTempoNote(
                    t("🎚 격자 {n}구간 · {b}BPM · 앵커 {o}초", {
                      n: segs.length,
                      b: segs[0].bpm,
                      o: segs[0].offset.toFixed(3),
                    }),
                  );
                } catch (e) {
                  setTempoNote(t("추정 실패: {e}", { e: String(e).slice(0, 70) }));
                }
              }}
              data-testid="gridfit"
              className="w-full px-3 py-1.5 rounded-lg text-[12px] font-extrabold text-white bg-gradient-to-r from-fuchsia-500/85 to-amber-500/85 active:opacity-80 transition-opacity"
              title={t("30초 창마다 BPM·박 위상을 다시 잡아 격자 구간을 자동 분할")}
            >
              {t("🎚 격자 자동 추정 (30초 · BPM/위상 역산)")}
            </button>

            {gridSegments.length > 0 && (
              <div
                data-testid="grid-segs"
                className="w-full flex flex-col gap-1.5 px-2 py-1 rounded-lg bg-white/5 border border-white/12 leading-none"
              >
                <div className="flex items-center gap-1.5">
                  <span className="flex-1 text-[11px] font-bold text-white/75">
                    {t("격자 세그먼트 {n}개 (구간별 BPM)", { n: gridSegments.length })}
                  </span>
                  <button
                    onClick={() => {
                      const cur = barIndexAtX(playerTime);
                      const off = barTimeX(cur + 1);
                      const near = [...gridSegments].sort((a, b) => Math.abs(a.t - playerTime) - Math.abs(b.t - playerTime))[0];
                      const seg = { t: off, bpm: near?.bpm ?? bpm, offset: off, bar0: cur + 1 };
                      setGridSegments([...gridSegments.filter((s) => s.bar0 !== seg.bar0), seg].sort((a, b) => a.t - b.t));
                      setTempoNote(t("세그먼트 추가 · 마디 {n} 부터 {b}BPM", { n: cur + 2, b: seg.bpm }));
                    }}
                    data-testid="grid-seg-add"
                    className="px-2 py-1 rounded-lg text-[11px] font-bold bg-white/12 border border-white/20 text-white/85 active:bg-white/25 transition-colors leading-none"
                  >
                    {t("➕ 현재 마디")}
                  </button>
                  <button
                    onClick={() => {
                      setGridSegments([]);
                      setTempoNote(t("격자 세그먼트 초기화 — 단일 BPM 격자로 돌아갑니다"));
                    }}
                    data-testid="grid-seg-clear"
                    className="px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-500/15 border border-rose-400/40 text-rose-100 active:bg-rose-500/30 transition-colors leading-none"
                  >
                    {t("초기화")}
                  </button>
                </div>
                {gridSegments.map((sg, i) => (
                  <div key={`${i}-${sg.bar0}`} className="flex items-center gap-1.5">
                    <span className="w-12 text-[10px] text-white/45 tabular-nums">{sg.t.toFixed(1)}s</span>
                    <span className="w-12 text-[10px] text-white/45 tabular-nums">{t("마디")}{sg.bar0}</span>
                    <input
                      type="number"
                      value={sg.bpm}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setGridSegments(gridSegments.map((x, j) => (j === i ? { ...x, bpm: Number.isFinite(v) ? v : x.bpm } : x)));
                      }}
                      step="0.1"
                      className="w-16 px-1 py-1 text-center text-[11px] font-bold text-white bg-black/45 rounded tabular-nums outline-none focus:bg-fuchsia-500/25 leading-none"
                    />
                    <span className="text-[10px] text-white/40">BPM</span>
                    <button
                      onClick={() => {
                        const cur = barIndexAtX(playerTime);
                        const off = barTimeX(cur + 1);
                        setGridSegments(
                          gridSegments
                            .map((x, j) => (j === i ? { ...x, t: off, offset: off, bar0: cur + 1 } : x))
                            .sort((a, b) => a.t - b.t),
                        );
                        setTempoNote(t("마디 {n} 부터 재앵커", { n: cur + 2 }));
                      }}
                      className="px-2 py-1 rounded text-[10px] font-bold bg-sky-500/20 border border-sky-400/40 text-sky-100 active:bg-sky-500/35 transition-colors leading-none"
                      title={t("이 구간을 현재 재생 마디부터 다시 앵커")}
                    >
                      {t("📍앵커")}
                    </button>
                    <button
                      onClick={() => {
                        setGridSegments(gridSegments.filter((_, j) => j !== i));
                        setTempoNote(t("세그먼트 삭제"));
                      }}
                      className="px-2 py-1 rounded text-[10px] font-bold bg-rose-500/15 border border-rose-400/40 text-rose-100 active:bg-rose-500/30 transition-colors leading-none"
                    >
                      🗑
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1 shrink-0 leading-none">
              <span className="text-white/30 text-[10px]">BPM</span>
              <input
                type="number"
                value={bpm}
                onChange={(e) => setBpm(Math.max(40, Math.min(300, parseInt(e.target.value) || 120)))}
                className="w-10 bg-transparent text-white font-bold text-sm text-right focus:outline-none"
              />
              <button
                onClick={openTempoWizard}
                className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors border ${
                  showTempoWizard
                    ? "bg-amber-500/30 text-amber-200 border-amber-400/50"
                    : "bg-white/10 hover:bg-white/20 text-white/70 border-white/20"
                }`}
                title={t("🎯 탭으로 BPM과 박자 시작점을 한 번에 잡기")}
              >
                {t("🎯 박자")}
              </button>
              <button
                onClick={() => setMetronomeEnabled(!metronomeEnabled)}
                className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                  metronomeEnabled
                    ? "bg-green-500/30 text-green-300 border border-green-500/50"
                    : "bg-white/10 hover:bg-white/20 text-white/70 border border-white/20"
                }`}
                title={t("메트로놈 Tick 소리 켜기/끄기")}
              >
                {metronomeEnabled ? "♪" : "♪"}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleSyncStart}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition-all ${
                  syncFlash
                    ? "bg-green-500/25 border-green-400 text-green-300"
                    : "bg-white/5 border-white/10 text-white/45 hover:text-white hover:border-white/20"
                }`}
              >
                <Crosshair className="w-3 h-3" />
                {syncFlash ? `${startOffset.toFixed(3)}s ✓` : "Sync"}
              </button>
              <div className="flex flex-col gap-0.5">
                <button
                  onClick={() => changeOffset(0.01)}
                  className="px-1.5 py-0 rounded bg-white/5 hover:bg-white/15 text-white/50 text-[8px] leading-tight"
                  title={t("오프셋 +10ms")}
                >
                  +10ms
                </button>
                <button
                  onClick={() => changeOffset(-0.01)}
                  className="px-1.5 py-0 rounded bg-white/5 hover:bg-white/15 text-white/50 text-[8px] leading-tight"
                  title={t("오프셋 -10ms")}
                >
                  -10ms
                </button>
              </div>
            </div>

          </div>

          {/* ② 레코드 (페이즈 접힘 · 2026-11-08) */}
          <button
            onClick={() => setPhaseOpen((s) => ({ ...s, p2: !s.p2 }))}
            data-testid="phase-2-toggle"
            className="self-start px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white/8 border border-white/12 text-white/70 active:bg-white/15 transition-colors leading-none"
          >
            {phaseOpen.p2 ? "▾" : "▸"} {t("② 레코드")}
          </button>
          {/* Row B — 키모드/편집모드 + 녹음(REC/STOP) 트랜스포트 */}
          <div
            className="flex flex-wrap gap-2 items-center min-w-0"
            style={{ display: phaseOpen.p2 ? undefined : "none" }}
          >
            {/* 🚫 5K/7K 토긴 제거 (2026-12-11 종호님) — *"7키버튼이 아무한테나 오픈되있어서
                쓰레기 7키채보생성만 생성되고 7키버튼 일단 없애고"* → 5키 고정, 표시만 남긴다. */}
            <div className="flex rounded-lg overflow-hidden border border-white/10 shrink-0">
              <span
                data-testid="keymode-5k"
                className="px-2.5 py-1 text-[11px] font-bold bg-pink-500/25 text-pink-300"
                title={t("5키 고정")}
              >
                {keyMode}K
              </span>
            </div>

            <div className="flex rounded-lg overflow-hidden border border-white/10 shrink-0 ml-1">
              <button
                onClick={() => setEditorMode("record")}
                className={`px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  editorMode === "record"
                    ? "bg-red-500/25 text-red-300"
                    : "bg-transparent text-white/35 hover:text-white/70"
                }`}
                title={t("레인을 눌러 노트를 녹음하는 모드")}
              >
                {t("녹음")}
              </button>
              <button
                onClick={() => {
                  setEditorMode("edit");
                  setGameStarted(false);
                  setRecStage("idle");
                  setStageBanner(null);
                  playerRef.current?.pauseVideo();
                }}
                className={`px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  editorMode === "edit"
                    ? "bg-violet-500/25 text-violet-300"
                    : "bg-transparent text-white/35 hover:text-white/70"
                }`}
                title={t("타임라인에서 노트를 편집하는 모드")}
              >
                {t("편집")}
              </button>
            </div>

            <div className="hidden lg:block flex-1" />

            {editorMode === "record" && (
              recStage === "idle" ? (
                <>
                  <button
                    onClick={tempoReady ? startNotesOnlyRecord : startTwoStageRecord}
                    disabled={!isVideoReady}
                    data-testid="rec-button"
                    className="order-last w-full justify-center lg:order-none lg:w-auto flex items-center gap-2 bg-red-600/30 border-2 border-red-500/50 text-red-200 hover:bg-red-600/50 hover:text-white hover:border-red-400 px-5 h-12 lg:h-11 rounded-xl text-sm lg:text-base font-extrabold tracking-wide disabled:opacity-40 transition-colors leading-none"
                    title={
                      tempoReady
                        ? t("REC(노트만): 박자(BPM {bpm})는 그대로 두고 노트만 처음(0초)부터 새로 녹음해요 — 태핑부터 다시 하려면 옆의 🎯 버튼", { bpm })
                        : t("REC: 1단계에서 박자를 잡고(30초) → 2단계에서 노트를 찍어요")
                    }
                  >
                    <Play className="w-5 h-5" />
                    {tempoReady ? t("REC · 노트만") : "REC"}
                  </button>
                  {tempoReady && (
                    <button
                      onClick={startTwoStageRecord}
                      disabled={!isVideoReady}
                      data-testid="rec-retap"
                      className="order-last w-full lg:order-none lg:w-auto justify-center flex items-center gap-1 bg-white/5 border border-amber-400/30 text-amber-200/80 hover:text-amber-100 hover:bg-amber-500/15 px-3 h-12 lg:h-11 rounded-xl text-[11px] font-bold transition-colors disabled:opacity-40 leading-none"
                      title={t("🎯 태핑부터 다시 — 1단계 박자 듣기로 시작")}
                    >
                      {t("🎯 태핑부터")}
                    </button>
                  )}
                </>
              ) : recStage === "tempo" ? (
                <>
                  <button
                    onClick={() => enterNoteStage()}
                    className="order-last lg:order-none w-full lg:w-auto flex-1 lg:flex-none justify-center flex items-center gap-2 bg-amber-500/30 border-2 border-amber-400/60 text-amber-100 hover:bg-amber-500/45 px-5 h-12 lg:h-11 rounded-xl text-sm lg:text-base font-extrabold animate-pulse transition-colors leading-none"
                    title={t("1단계를 건너뛰고 바로 노트 입력으로")}
                  >
                    <Square className="w-4 h-4" />
                    {t("1단계 {s}s · 노트 입력 시작 →", { s: stageRemain })}
                  </button>
                  <button
                    onClick={handleStopRecording}
                    className="order-last lg:order-none w-full lg:w-auto justify-center flex items-center gap-1 bg-white/5 border border-white/20 text-white/55 hover:text-white hover:bg-white/10 px-3 h-12 lg:h-11 rounded-xl text-[11px] font-bold transition-colors leading-none"
                    title={t("1단계 취소 (처음부터)")}
                  >
                    <X className="w-4 h-4" />
                    {t("취소")}
                  </button>
                </>
              ) : (
                <button
                  onClick={handleStopRecording}
                  className="order-last w-full justify-center lg:order-none lg:w-auto flex items-center gap-2 bg-red-600/60 border-2 border-red-400 text-white hover:bg-red-600/80 px-5 h-12 lg:h-11 rounded-xl text-sm lg:text-base font-extrabold animate-pulse transition-colors leading-none"
                  title={t("녹음 종료")}
                >
                  <Square className="w-5 h-5" />
                  {t("STOP · 녹음 중")}
                </button>
              )
            )}
          </div>

          {/* 🎯 박자 잡기 마법사 */}
          {showTempoWizard && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 flex flex-col gap-2 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-amber-200 text-[11px] font-bold">
                    {recStage === "tempo" ? t("1단계 · 박자 듣기 ({s}s)", { s: stageRemain }) : t("🎯 박자 잡기")}
                  </p>
                  <p className="text-white/50 text-[10px] leading-snug mt-0.5">
                    {recStage === "tempo" ? (
                      <>
                        {t("비트에 맞춰 TAP을 두드리세요 · 시간이 끝나면")}{" "}
                        <span className="text-white/80 font-semibold">{t("자동으로 2단계(노트 입력)")}</span>{t("으로 넘어가요")}
                      </>
                    ) : (
                      <>
                        <span className="text-white/80 font-semibold">{t("① 노래 재생")}</span> →{" "}
                        <span className="text-white/80 font-semibold">{t("② 비트에 맞춰 TAP")}</span>{t("(PC는 T 또는 SPACE)을 8번 정도 · 열면 자동 재생돼요")}
                        <br />
                        {t("첫 탭이 곧 그리드의 ")}
                        <span className="text-white/80 font-semibold">{t("1박")}</span>
                        {t("이 돼요(영상 0초는 안 믿어요) — 첫 탭이 잘못됐으면 아래 탭 목록에서 다른 탭을 눌러 지정하세요")}
                      </>
                    )}
                  </p>
                </div>
                <button
                  onClick={recStage === "tempo" ? handleStopRecording : () => setShowTempoWizard(false)}
                  className="text-white/30 hover:text-white/80 shrink-0"
                  title={recStage === "tempo" ? t("1단계 취소") : t("닫기")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {videoId ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={toggleTempoPlayback}
                    disabled={!isVideoReady}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border text-[11px] font-bold transition-colors disabled:opacity-40 ${
                      playerPlaying
                        ? "bg-pink-500/20 border-pink-400/45 text-pink-200"
                        : "bg-white/8 border-white/15 text-white/75 hover:bg-white/15"
                    }`}
                  >
                    {playerPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {playerPlaying ? t("노래 정지") : t("노래 재생")}
                  </button>
                  <span className={`text-[11px] font-mono ${playerPlaying ? "text-pink-300/80" : "text-white/35"}`}>
                    {playerTime.toFixed(2)}s {playerPlaying ? t("▶ 재생 중") : t("⏸ 멈춤")}
                  </span>
                </div>
              ) : (
                <p className="text-amber-300/70 text-[10px]">
                  {t("영상이 없어 타임스탬프만 기록돼요 — 곡을 넣으려면 상단 🔗 영상 추가")}
                </p>
              )}

              <button
                onClick={registerTap}
                className={`w-full h-14 rounded-xl border text-sm font-bold transition-all select-none ${
                  tempoFlash
                    ? "bg-amber-400/45 border-amber-300 text-white scale-[0.98]"
                    : "bg-white/5 border-white/15 text-white/75 active:bg-white/15"
                }`}
              >
                TAP{tempoTaps.length > 0 && t(" · {n}회", { n: tempoTaps.length })}
              </button>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                {tempoResult ? (
                  <>
                    <span className="text-white font-bold">BPM {tempoResult.bpm}</span>
                    {tempoVideoMoved ? (
                      <span className="text-white/45">Start {tempoResult.offset.toFixed(3)}s</span>
                    ) : (
                      <span className="text-amber-300/80">{t("영상 재생 중에 두드리면 시작점도 자동")}</span>
                    )}
                    <span className={tempoResult.confidence === "ok" ? "text-green-300/80" : "text-amber-300/80"}>
                      {tempoResult.confidence === "ok"
                        ? t("안정적 (±{ms}ms)", { ms: tempoResult.spreadMs })
                        : t("흔들림 ±{ms}ms — 몇 번 더 두드려보세요", { ms: tempoResult.spreadMs })}
                    </span>
                  </>
                ) : (
                  <span className="text-white/35">
                    {t("4번 이상 두드리면 계산돼요 ({n}/4)", { n: Math.min(tempoTaps.length, 4) })}
                  </span>
                )}
              </div>

              {tempoNote && <p className="text-green-300/80 text-[10px] font-semibold">✓ {tempoNote}</p>}

              {/* 🔻 역산 앵커 — 첫 탭이 잘못됐으면 여기서 다른 탭을 '1박'으로 지정해 재역산 */}
              {tempoTaps.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 max-h-16 overflow-y-auto">
                  <span className="text-[10px] text-white/35">{t("1박 기준")}</span>
                  {tempoTaps.map((tp, i) => {
                    const isAnchor = (tapAnchor ?? tempoResult?.anchorIndex ?? -1) === i;
                    return (
                      <button
                        key={i}
                        onClick={() => setTapAnchor(i)}
                        data-testid={`tap-chip-${i}`}
                        title={t("탭 #{i} · {time}s — 이 탭을 1박으로 역산", { i: i + 1, time: tp.video.toFixed(3) })}
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border transition-colors ${
                          isAnchor
                            ? "bg-amber-400/35 border-amber-300/70 text-white font-bold"
                            : "bg-white/5 border-white/12 text-white/45 hover:text-white/80"
                        }`}
                      >
                        {isAnchor ? "▼ " : ""}
                        {tp.video.toFixed(2)}
                      </button>
                    );
                  })}
                  {tapAnchor !== null && (
                    <button
                      onClick={() => setTapAnchor(null)}
                      className="px-1.5 py-0.5 rounded-md text-[10px] font-bold border border-white/12 text-white/45 hover:text-white leading-none"
                    >
                      {t("첫 탭으로")}
                    </button>
                  )}
                </div>
              )}

              {tempoResult && (
                <p className="text-[10px] leading-snug text-amber-200/70" data-testid="anchor-info">
                  {t("역산 기준 ")}<span className="font-bold text-white/85">{t("탭 #{n}", { n: tempoResult.anchorIndex + 1 })}</span>
                  {" "}{t("({video}s → 보정 {beat}s) · 격자 시작", { video: tempoResult.anchorVideo.toFixed(3), beat: tempoResult.anchorBeat.toFixed(3) })}{" "}
                  <span className="font-mono text-white/85">{tempoResult.offset.toFixed(3)}s</span>
                  {" — "}{t("영상 0초 대신 ")}<span className="text-white/85">{t("이 지점을 1박")}</span>{t("으로 되짚어 역산해요")}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {recStage === "tempo" && (
                  <button
                    onClick={() => enterNoteStage()}
                    className="px-3 py-1 rounded-lg bg-amber-400/35 border border-amber-300/70 text-white text-[11px] font-extrabold hover:bg-amber-400/50 transition-colors leading-none"
                  >
                    {t("노트 입력 시작 →")}
                  </button>
                )}
                <button
                  onClick={applyTempo}
                  disabled={!tempoResult}
                  className="px-3 py-1 rounded-lg bg-amber-500/25 border border-amber-400/50 text-amber-100 text-[11px] font-bold hover:bg-amber-500/35 disabled:opacity-35 transition-colors leading-none"
                >
                  {t("박자 적용")}
                </button>
                <button
                  onClick={() => applyTempoScale(0.5)}
                  title={t("BPM을 절반으로 (그리드 2배)")}
                  className="px-2 py-1 rounded-lg bg-white/5 border border-white/12 text-white/60 hover:text-white text-[11px] font-bold transition-colors leading-none"
                >
                  1/2
                </button>
                <button
                  onClick={() => applyTempoScale(2)}
                  title={t("BPM을 두 배로 (그리드 1/2)")}
                  className="px-2 py-1 rounded-lg bg-white/5 border border-white/12 text-white/60 hover:text-white text-[11px] font-bold transition-colors leading-none"
                >
                  ×2
                </button>
                <button
                  onClick={resetTempoTaps}
                  className="px-2 py-1 rounded-lg bg-white/5 border border-white/12 text-white/45 hover:text-white text-[11px] font-bold transition-colors leading-none"
                >
                  {t("다시")}
                </button>
                <label className="flex items-center gap-1 text-[10px] text-white/55 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={snapEnabled}
                    onChange={(e) => setSnapEnabled(e.target.checked)}
                    className="accent-amber-400 w-3 h-3"
                  />
                  {t("정박 스냅")}
                </label>
                {snapEnabled && (
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-white/35">{t("격자")}</span>
                    {SNAP_UNITS.map((u) => (
                      <button
                        key={u.label}
                        onClick={() => setSnapBeats(u.beats)}
                        className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                          snapBeats === u.beats
                            ? "bg-amber-400/30 border-amber-300/60 text-amber-100"
                            : "bg-white/5 border-white/12 text-white/40 hover:text-white/70"
                        }`}
                      >
                        {u.label}
                      </button>
                    ))}
                    <span className="text-[10px] text-white/35 ml-1">{t("강도")}</span>
                    {[{ label: t("가까운 것만"), value: 0.45 }, { label: t("전부"), value: 1 }].map((s) => (
                      <button
                        key={s.label}
                        onClick={() => setSnapStrength(s.value)}
                        title={s.value === 1 ? t("모든 노트를 가장 가까운 격자선으로") : t("격자선에서 45% 이내인 노트만 붙임(엇박 보존)")}
                        className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                          Math.abs(snapStrength - s.value) < 0.01
                            ? "bg-amber-400/30 border-amber-300/60 text-amber-100"
                            : "bg-white/5 border-white/12 text-white/40 hover:text-white/70"
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
                {snapUndoAvailable && (
                  <button
                    onClick={undoSnap}
                    className="px-2 py-1 rounded-lg bg-white/5 border border-white/12 text-white/45 hover:text-amber-200 text-[11px] font-bold transition-colors leading-none"
                  >
                    {t("↺ 되돌리기")}
                  </button>
                )}
              </div>

              <p className="text-white/30 text-[10px] leading-snug">
                {t("적용하면 ♪ 메트로놈이 켜져 ")}<span className="text-white/50">{t("이 화면에서 바로")}</span>{t(" 박자를 확인할 수 있어요(REC 안 켜도 들려요). 노트는 녹음되는 순간 ")}<span className="text-white/50">{t("정박 격자")}</span>{t("에 붙고, 격자선에서 45% 넘게 벗어난 노트는 그대로 둬요(엇박 보존). 살짝 어긋나면 ±10ms · Sync로 미세조정.")}
              </p>
            </div>
          )}

          {stageBanner && (
            <p className="text-green-300/85 text-[10px] font-semibold leading-snug">✓ {stageBanner}</p>
          )}

          <div className="flex flex-col gap-1">
            <div className="flex gap-1.5 flex-wrap min-w-0">
            <button
              onClick={() => (readOnly ? requirePermission() : handleSaveToLibrary())}
              disabled={recordedNotes.length === 0 || publishing}
              title={readOnly ? t("저장·발행은 초대코드 권한이 필요합니다") : t("내 채보에 저장하면서 커뮤니티에도 바로 공개합니다")}
              className={`w-full justify-center lg:w-auto flex items-center gap-1 px-2.5 py-1 lg:py-1 rounded-lg border text-[11px] font-bold transition-all disabled:opacity-35 ${
                savedToLib
                  ? "bg-green-500/20 border-green-400 text-green-300"
                  : "bg-white/5 border-white/10 text-white/50 hover:text-green-300 hover:border-green-500/30"
              }`}
            >
              {savedToLib ? <Check className="w-3 h-3" /> : <Save className={`w-3 h-3 ${publishing ? "animate-pulse" : ""}`} />}
              {publishing ? t("저장 중…") : savedToLib ? t("저장됨") : t("저장 & 공개")}
            </button>

            <button
              onClick={() => setShowLibrary(true)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border bg-white/5 border-white/10 text-white/50 hover:text-pink-300 hover:border-pink-500/30 text-[11px] font-bold transition-colors leading-none"
            >
              <FolderOpen className="w-3 h-3" />
              {t("불러오기")}
            </button>

            <button
              onClick={handlePublish}
              disabled={recordedNotes.length === 0}
              title={t("채보 데이터가 담긴 공유 링크를 클립보드에 복사합니다 (커뮤니티 공개는 '저장 & 공개' 버튼)")}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all disabled:opacity-35 ${
                publishFlash
                  ? "bg-violet-500/30 border-violet-400 text-violet-200"
                  : "bg-violet-500/15 border-violet-500/30 text-violet-300 hover:text-violet-100 hover:border-violet-400/50"
              }`}
            >
              {publishFlash ? <Check className="w-3 h-3" /> : <Link className="w-3 h-3" />}
              {publishFlash ? t("링크 복사됨!") : t("링크 복사")}
            </button>

            <div className="hidden lg:block flex-1" />

            <button
              onClick={handleClear}
              className="flex items-center gap-1 bg-white/4 border border-white/8 text-white/35 hover:text-red-300 hover:border-red-500/25 px-2 py-1 rounded-lg text-[11px] font-bold transition-colors leading-none"
            >
              <Trash2 className="w-3 h-3" />
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 bg-white/4 border border-white/8 text-white/35 hover:text-white px-2 py-1 rounded-lg text-[11px] font-bold transition-colors leading-none"
            >
              <Upload className="w-3 h-3" />
            </button>

            <button
              onClick={handleExport}
              className={`flex items-center gap-1 border px-2 py-1 rounded-lg text-[11px] font-bold transition-all ${
                saved
                  ? "bg-green-500/20 border-green-500/40 text-green-300"
                  : "bg-white/4 border-white/8 text-white/35 hover:text-pink-300"
              }`}
            >
              <Download className="w-3 h-3" />
            </button>

            <button
              onClick={handleTestPlay}
              disabled={recordedNotes.length === 0}
              className="ml-1 flex items-center gap-1 bg-violet-600/25 border border-violet-500/40 text-violet-300 hover:text-violet-100 px-2.5 py-1 rounded-lg text-[11px] font-bold disabled:opacity-30 transition-colors leading-none"
            >
              {t("테스트")}
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          {communityStatus !== "idle" && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className={`text-[10px] font-semibold ${
                  communityStatus === "ok"
                    ? "text-pink-400/70"
                    : communityStatus === "pending"
                      ? "text-amber-300"
                      : "text-red-400/70"
                }`}>
                {communityStatus === "ok"
                  ? t("✓ 커뮤니티에 공개됨{truncated} — 다른 기기의 커뮤니티 탭에서 확인하세요", {
                      truncated: titleTruncated ? t(" (제목은 80자로 줄여 등록)") : "",
                    })
                  : communityStatus === "pending"
                    ? t("✓ 검수 대기로 제출됐어요 — 확인 후 공개됩니다")
                    : `✗ ${communityError ?? t("커뮤니티 공개 실패")}`}
              </p>
              {communityStatus === "fail" && needCode && (
                <button
                  onClick={() => setShowCodeInput(true)}
                  className="text-[10px] font-bold text-amber-300 underline decoration-dotted hover:text-amber-200"
                >
                  {t("🔑 초대코드 입력하고 바로 재공개")}
                </button>
              )}
            </div>
          )}
          </div>
        </div>

        {videoId ? (
          <>
            {/* 📱 모바일 편집모드 — 플레이어 접기/펼치기 (타임라인에 세로 공간 양보) */}
            {/* 📱 미리보기 ±1s/Expand 바 — 핵심 바에 ±1s 가 이미 있어서 **부가기능을 펼칠 때만** 보인다
                (2026-11-08 종호님: "익스펜드는 일초앞뒤하다가 잘 누르니깐 부가기능으로 넣어두고") */}
            {isMobile && editorMode === "edit" && extrasOpen && (
              <div
                className="shrink-0 w-full flex items-center gap-1.5 px-2 py-1 bg-white/3 border-b border-white/5 leading-none"
                style={{ touchAction: "manipulation" }}
              >
                <button
                  onClick={() => setVideoOpen((v) => !v)}
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                  title={videoOpen ? t("미리보기 접기") : t("미리보기 펼치기")}
                >
                  <span className="text-[11px] font-bold text-white/60 shrink-0">🎬 {t("미리보기")}</span>
                  <span className="text-pink-300/90 font-mono text-[11px] shrink-0" data-testid="collapsed-time">
                    {fmtClock(playerTime)}
                  </span>
                  <span className="text-white/25 font-medium truncate hidden sm:inline">
                    {t("플레이어 없이 편집하려면 접어두세요")}
                  </span>
                </button>
                <div className="flex rounded-lg overflow-hidden border border-white/12 shrink-0">
                  <button
                    onClick={() => void seekBy(-1)}
                    data-testid="seek-back-1s"
                    className="px-2.5 py-1 text-[11px] font-bold text-white/70 hover:text-white hover:bg-white/10 active:bg-white/20 transition-colors leading-none"
                    title={t("1초 뒤로 (◀)")}
                  >
                    ⟲ 1s
                  </button>
                  <button
                    onClick={() => void seekBy(1)}
                    data-testid="seek-fwd-1s"
                    className="px-2.5 py-1 text-[11px] font-bold text-white/70 hover:text-white hover:bg-white/10 active:bg-white/20 border-l border-white/12 transition-colors leading-none"
                    title={t("1초 앞으로 (▶)")}
                  >
                    1s ⟳
                  </button>
                </div>
                <button
                  onClick={() => setVideoOpen((v) => !v)}
                  className="text-[10px] font-bold text-violet-300 shrink-0 pl-0.5"
                >
                  {videoOpen ? t("접기 ▾") : t("펼치기 ▸")}
                </button>
              </div>
            )}
            <div
              className="shrink-0 border-b border-white/5 overflow-hidden"
              style={{
                maxHeight:
                  isMobile && editorMode === "edit" ? (videoOpen ? "18dvh" : "0px") : "30dvh",
                transition: "max-height 180ms ease",
              }}
            >
              <YouTube
                key={videoId}
                videoId={videoId}
                opts={{
                  width: "100%",
                  height: "100%",
                  playerVars: {
                    autoplay: 0,
                    controls: 1,
                    modestbranding: 1,
                    rel: 0,
                    iv_load_policy: 3,
                  },
                }}
                onReady={onReady}
                onError={() => setIsVideoReady(true)}
                className="w-full"
                style={{
                  width: "100%",
                  display: "block",
                  maxHeight: isMobile && editorMode === "edit" ? "18dvh" : "30dvh",
                  aspectRatio: "16/9",
                }}
              />
            </div>
          </>
        ) : (
          <div className="shrink-0 flex items-center justify-center gap-2 px-4 py-2 bg-white/3 border-b border-white/5">
            <p className="text-white/25 text-xs">{t("URL 없이 편집 중 — 타임스탬프만 기록됩니다")}</p>
            <button
              onClick={() => setShowChangeVideo(true)}
              className="text-pink-400 text-xs font-bold flex items-center gap-1 hover:text-pink-300"
            >
              <Link className="w-3 h-3" />
              {t("영상 추가")}
            </button>
          </div>
        )}

        <div className="hidden lg:flex flex-col items-center mt-auto mb-10 px-6 opacity-30 pointer-events-none">
          <div className="text-center text-xs tracking-widest leading-relaxed">
            <p className="mb-2 font-bold">KEYBOARD SHORTCUTS</p>
            <p>{laneKeys.join(" · ")}{t(" : Note placement (녹음 모드)")}</p>
            <p className="mt-1">{t("T · SPACE : 박자 탭 (박자 마법사가 열려 있을 때)")}</p>
            <p className="mt-2">{t("편집: 좌클릭 선택 · 빈칸 드래그 멀티선택 · 노트 드래그 이동 · 우클릭 메뉴 · 더블클릭 추가")}</p>
            <p>{t("SPACE 재생/정지 · ←/→ 1격자 · Shift+←/→ 1박 · ↑/↓ 레인 · Del 삭제 · Ctrl+C/X/V · Ctrl+Z 되돌리기")}</p>
          </div>
        </div>

        </div> {/* End Left Panel */}

        {/* Right Panel */}
        <div className="flex-1 flex flex-col relative min-w-0 bg-black/40 h-full">

        {/* 🎹 레인 패드 — 녹음(record) 모드 전용.
            편집 모드에서 handleLanePress 는 `if (!gameStarted) return` 로 **아무 동작도 하지 않는다**
            → 폰에서는 56px 를 낭비하므로 편집모드에서 숨긴다(타임라인에 양보, 2026-10). */}
        <div className={`shrink-0 px-3 pt-2 pb-1 ${isMobile && editorMode === "edit" ? "hidden" : ""}`}>
          <div className="flex gap-1">
            {laneKeys.map((key, i) => {
              const color = getLaneColors(keyMode)[i];
              const active = laneActive[i];
              return (
                <button
                  key={i}
                  className="flex-1 h-14 lg:h-12 rounded-xl border flex items-center justify-center text-xs font-bold transition-all duration-75"
                  style={{
                    borderColor: active ? color : "rgba(255,255,255,0.08)",
                    background: active ? color + "20" : "rgba(0,0,0,0.30)",
                    color: active ? color : "rgba(255,255,255,0.4)",
                    boxShadow: active ? `0 0 16px ${color}44` : "none",
                    touchAction: "manipulation",
                  }}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    // 손가락이 버튼 밖으로 밀려도 pointerup을 받아야 롱노트가 기록된다
                    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
                    handleLanePress(i);
                  }}
                  onPointerUp={(e) => { e.preventDefault(); handleLaneRelease(i); }}
                  onPointerCancel={(e) => { e.preventDefault(); handleLaneRelease(i); }}
                  onLostPointerCapture={() => handleLaneRelease(i)}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 relative min-h-0">
          {editorMode === "edit" ? (
            <TimelineEditor playerRef={playerRef} />
          ) : (
            <NoteCanvas
              onLaneTouchStart={(lane) => handleLanePress(lane)}
              onLaneTouchEnd={(lane) => handleLaneRelease(lane)}
            />
          )}
        </div>

        {recStage === "tempo" && (
          <div className="absolute top-24 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1 bg-amber-500/25 border border-amber-400/50 text-amber-100 px-4 py-2 rounded-2xl text-xs font-bold pointer-events-none text-center">
            <span className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
              {t("1단계 · 박자 듣기 — 비트에 맞춰 TAP ({s}s)", { s: stageRemain })}
            </span>
              <span className="text-[10px] font-medium text-amber-200/80">
                {t("노트는 아직 안 찍혀요 · 끝나면 자동으로 2단계{n}", {
                  n: stageTarget < TEMPO_STAGE_MAX_SEC ? t(" · {s}초 곡이라 전체 재생", { s: stageTarget }) : "",
                })}
              </span>
          </div>
        )}

        {recStage === "notes" && gameStarted && (
          <div className="absolute top-24 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 bg-red-600/20 border border-red-500/35 text-red-300 px-4 py-1.5 rounded-full text-xs font-bold pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
            {t("2단계 · 녹음 중 — 짧게 탭 = 일반 노트 · 길게 누르기 = 롱노트")}
          </div>
        )}
        </div> {/* End Right Panel */}
      </div>

      {showJson && (
        <div className="absolute inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
            <span className="text-pink-300 font-bold text-sm">{t("채보 JSON (v2)")}</span>
            <div className="flex items-center gap-3">
              <button
                onClick={handleCopy}
                className="flex items-center gap-1.5 bg-pink-500/20 border border-pink-500/30 text-pink-300 text-xs font-semibold px-3 py-1.5 rounded-lg"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? t("복사됨!") : t("복사")}
              </button>
              <button
                onClick={handleExport}
                className="flex items-center gap-1.5 bg-violet-500/20 border border-violet-500/30 text-violet-300 text-xs font-semibold px-3 py-1.5 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                {t("저장")}
              </button>
              <button onClick={() => setShowJson(false)} className="text-white/40 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <div className={`grid gap-2 mb-4 text-center`} style={{ gridTemplateColumns: `repeat(${keyMode}, minmax(0, 1fr))` }}>
              {laneKeys.map((k, i) => (
                <div key={i}>
                  <div className="text-white/30 text-xs">{k}</div>
                  <div className="font-bold text-sm" style={{ color: getLaneColors(keyMode)[i] }}>
                    {recordedNotes.filter((n) => n.key === i + 1).length}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-white/40 text-xs mb-3 text-center">
              {t("총 {n}노트 · BPM {bpm} · Start {s}s", { n: recordedNotes.length, bpm, s: startOffset.toFixed(3) })}
            </div>
            <pre className="text-xs text-green-400 font-mono leading-relaxed whitespace-pre-wrap break-all bg-black/40 rounded-xl p-3">
              {chartToJson(recordedNotes, startOffset, bpm, keyMode, gridSegments, useGameStore.getState().breaks, useGameStore.getState().transplantRange)}
            </pre>
          </div>
        </div>
      )}

      <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />

      {showLibrary && (
        <ChartLibraryModal
          onClose={() => setShowLibrary(false)}
          onLoad={handleLoadFromLibrary}
        />
      )}

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          keyMode={keyMode}
          currentUrl={youtubeUrl || (videoId ? `https://youtu.be/${videoId}` : undefined)}
        />
      )}
    </div>
  );
}
