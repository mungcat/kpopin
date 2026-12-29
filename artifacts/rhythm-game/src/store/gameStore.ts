import { create } from "zustand";
import {
  generateDummyChart,
  snapNoteToGrid,
  PERFECT_WINDOW,
  GREAT_WINDOW,
  MISS_WINDOW,
} from "../utils/chart";
import { useConfigStore } from "./configStore";
import type { PlayOriginInfo } from "../utils/playOrigin";
import {
  feverLevelForCombo,
  feverComboMult,
  feverEventFor,
  type FeverEvent,
} from "../utils/fever";

export type GameMode = "menu" | "playing" | "editor" | "result";
export type JudgmentType = "perfect" | "great" | "miss";

export interface Note {
  id: string;
  time: number;
  key: number;
  duration?: number;
}

export interface ChartNote {
  time: number;
  key: number;
  duration?: number;
}

export interface JudgmentEvent {
  id: string;
  type: JudgmentType;
  lane: number;
  timestamp: number;
  /**
   * 단조 증가 순번 — VFX(HitVfxCanvas)가 "내가 마지막으로 처리한 판정 이후"를 정확히 알기 위한 값.
   * 같은 프레임에 두 손가락이 동시에 들어와도(트릴/8비트) 모든 판정에 이펙트가 나가야 한다.
   * (예전엔 배열의 마지막 이벤트만 처리해 한쪽 레인 이펙트가 통째로 사라졌다)
   */
  seq?: number;
}

export interface ActiveHoldData {
  noteId: string;
  endTime: number;
  lastTickTime: number;
}

export interface GameState {
  mode: GameMode;
  youtubeUrl: string;
  videoId: string | null;
  videoTitle: string | null;
  /**
   * 🏷️ **채보 파일에 정리돼 있는 곡명/아티스트** (2026-12-29 종호님 신고).
   * 자동채보 파일(pub/autochart)·발행전 목록에는 생성 시 정리한 표기가 들어 있는데,
   * 에디터가 유튜브 원제목을 다시 파싱해 곡명/아티스트를 채우는 바람에 캡션·뒤바뀜 표기로
   * 발행되는 사고가 반복됐다(LEMONADE·NEON 직캠). 채보를 불러올 때 파일 표기를 여기 실어
   * 에디터 자동 채움이 이걸 우선 쓰게 한다. 원제목 파싱은 파일 표기가 없을 때만 폴백.
   */
  chartMeta: { videoId: string | null; title: string; artist: string } | null;
  bpm: number;
  startOffset: number;
  keyMode: 5 | 7;
  chart: ChartNote[];
  activeNotes: Note[];
  recordedNotes: ChartNote[];
  /**
   * 🐢 **간주(브레이킹) 구간** `[[t0, t1], ...]` — 곡 중간에 무음/간주가 있어 노트가 없는 구간.
   *  (Phase 5, 2026-11-08 종호님: *"뮤비 중간이나 처음 끝에 뭐 이런거 저런거 들어간거는
   *   간주점프(스킵) 기능 적용 필요할듯"* · *"유아이 반투명 높아지고 스킵버튼 뜨는거"*)
   *  플레이 중 이 구간에 들어가면 **반투명 패널 + 스킵 버튼**이 뜬다(자동 스킵 아님).
   *  채보 JSON(`?json=` · `?chart=`)의 `breaks` 를 그대로 받는다.
   */
  breaks: [number, number][];
  /** 지금 간주 구간 안인가 — GameEngine 이 매 프레임 갱신 */
  inBreak: boolean;
  /** 현재 간주 구간의 끝 시각(초) — 스킵하면 여기로 점프한다 */
  breakEnd: number | null;
  score: number;
  combo: number;
  maxCombo: number;
  /**
   * 마지막으로 발생한 ⚡피버 승급 이벤트(이펙트용).
   * 피버 **단계**는 별도 상태로 두지 않는다 — `combo` 에서 파생한다(`feverLevelForCombo`).
   * 콤보가 0으로 끊기면 단계도 자동으로 0이 되므로 리셋 누락 위험이 없다.
   */
  feverEvent: FeverEvent | null;
  /**
   * 🔁 이어하기 — 직전 곡에서 이어받은 콤보.
   * 결과 화면의 '다음 곡'(자동 넘김 포함)으로 이어서 시작할 때 그 곡의 최종 콤보를 그대로
   * 물려받아 콤보가 끊기지 않고 이어진다(사용자 요청). 홈에서 새로 시작하면 0으로 리셋된다.
   */
  carryCombo: number;
  /**
   * 🤖 **이번 곡에서 오토플레이가 실제로 노트를 처리한 적이 있는가** (2026-12-23 종호님 신고).
   * 오토로 콤보를 쌓고 매뉴얼로 돌려 끝내면, 결과 화면의 '현재 오토 여부' 검사만으로는
   * 랭킹 등록·세션·이월 콤보에 오토 콤보가 그대로 새어 나갔다.
   * → 오토가 한 번이라도 노트를 처리하면 이 곡 전체를 오토 판으로 취급한다.
   * 새 곡/다시 하기에서만 초기화된다.
   */
  autoUsedThisRun: boolean;
  perfectCount: number;
  greatCount: number;
  missCount: number;
  judgmentEvents: JudgmentEvent[];
  laneActive: boolean[];
  holdingLanes: boolean[];
  /** 실제로 손가락/키가 눌려 있는 상태(홀드가 끝나도 유지) — 홀드 어시스트가 참조 */
  pressedLanes: boolean[];
  activeHolds: Record<number, ActiveHoldData>;
  isVideoReady: boolean;
  gameStarted: boolean;
  currentTime: number;
  selectedSongId: string | null;
  /** 🔵 캔버스에 강조 표시할 **마디 선택 구간** (2026-11-08 종호님: "선택 상태에서 복사/선택할수 있고") */
  selBars: { a: number; b: number } | null;
  /** 🎚 **격자 세그먼트** — 곡이 템포/위상을 바꾸는 지점(브레이크·인트로)마다 격자를 다시 앵커한다
   *  (2026-11-08 종호님: *"30초마다 bpm잡고 역산해서 해당 구간을 자동으로 찾아야겟지"*)
   *  `bar0` = 이 세그먼트 시작의 마디번호(0-based) → 마디 번호가 이어진다. */
  gridSegments: GridSegment[];
  /** ♻️ **이식 구간**[lo, hi] — 기존 발행 채보에서 복사해 온 범위 (2026-11-09 종호님).
   *  에디터 구간(🅰~🅱) 패널의 '🔁 이식' 버튼이 이 값을 그대로 선택한다. 플레이 판정엔 영향 없음. */
  transplantRange: [number, number] | null;
  communityChartId: string | null;
  communityShareUrl: string | null;
  /**
   * 결과 화면의 '다음 곡 자동 넘김'으로 진입했는지.
   * ⚠️ 예전엔 이 플래그로 TOUCH TO START를 건너뛰고 자동 재생을 시도했는데, 모바일 autoplay
   * 정책·버퍼링에 걸리면 영상이 멈춘 채 게임만 시작돼 아무것도 못 하는 상태가 됐다.
   * 지금은 시작을 건너뛰지 않고, 오버레이 문구만 "다음 곡 준비 완료"로 바꾸는 용도다.
   */
  autoNextPending: boolean;
  /**
   * 유튜브 영상이 재생되지 않아 게임이 멈춘 상태에서 "영상 없이 플레이"를 선택했는지.
   * true면 게임 시간을 영상 시각 대신 벽시계로 흘려보낸다(멜로디 없이 채보만 진행).
   */
  videoFallback: boolean;
  /**
   * 🎬 유튜브 **프리롤 광고가 재생 중**이라 게임 시계를 아직 열지 않은 상태(2026-10).
   * true면 노트를 스폰하지 않고 "광고 재생 중" 안내를 띄운다 → 광고가 끝나고 실제 곡이
   * 시작되면 자동으로 false 로 풀린다. (광고 시간을 게임 시각으로 오인해 초반 노트가
   * 미스되던 문제 방지)
   */
  adWaiting: boolean;

  /**
   * 🎬 **재생 전에 읽어 둔 실제 영상 길이(초)** — 프리롤 광고 오탐 방지용 (2026-10-24).
   *
   * 프리롤 광고는 **재생 시점**에 시작하므로 `onReady`(재생 전)에서 읽은 duration 이 곧 영상 길이다.
   * GameEngine 은 이 값과 재생 중 duration 을 비교해 광고를 판정한다(0 이면 미확인 → 옛 휴리스틱 폴백).
   * ⚠️ 예전 휴리스틱(`영상길이 < 마지막노트-8`)은 **차트가 영상보다 긴 짧은 곡**에서 오탐해,
   *    노래가 흐르는 동안 게임이 광고로 멈추는 버그가 있었다(사용자 신고).
   */
  videoDuration: number;

  editorMode: "record" | "edit";

  setYoutubeUrl: (url: string) => void;
  setVideoId: (id: string | null) => void;
  /**
   * 🚀 결과 화면에서 **다음 곡 영상을 미리 cue** 해두는 값 (2026-11-18).
   * 결과 화면 동안 (숨어 있는) 게임 화면의 유튜브 플레이어가 이 영상을 미리 버퍼링한다 →
   * '다음 곡'을 누르면 거의 즉시 재생된다(플레이어 재사용 + 사전 버퍼링).
   * ⚠️ 표시·기록에 쓰는 `videoId` 는 **건드리지 않는다**(결과 화면 로직·'다시 하기' 오동작 방지).
   */
  precueVideoId: string | null;
  setPrecueVideoId: (id: string | null) => void;
  setVideoTitle: (title: string | null) => void;
  setChartMeta: (meta: { videoId: string | null; title: string; artist: string } | null) => void;
  setBpm: (bpm: number) => void;
  setStartOffset: (offset: number) => void;
  setKeyMode: (mode: 5 | 7) => void;
  setMode: (mode: GameMode) => void;
  setEditorMode: (mode: "record" | "edit") => void;
  setChart: (chart: ChartNote[]) => void;
  setIsVideoReady: (ready: boolean) => void;
  setGameStarted: (started: boolean) => void;
  setCurrentTime: (time: number) => void;
  /** 이어하기: 다음 곡 시작 시 이어받을 콤보를 심는다(콤보/최고콤보도 함께 세팅) */
  setCarryCombo: (combo: number) => void;
  /** 오토플레이가 노트를 처리했음을 기록한다(이번 곡 랭킹·세션·이월 제외 표시) */
  markAutoUsed: () => void;
  setSelectedSongId: (id: string | null) => void;
  setCommunityChartId: (id: string | null) => void;
  setCommunityShareUrl: (url: string | null) => void;
  setAutoNextPending: (v: boolean) => void;
  setVideoFallback: (v: boolean) => void;
  setAdWaiting: (v: boolean) => void;
  setVideoDuration: (v: number) => void;
  addActiveNote: (note: Note) => void;
  hitNote: (noteId: string, judgment: JudgmentType, lane: number) => void;
  processPlayHit: (
    laneIndex: number,
    currentTime: number,
    opts?: { tolerateAdjacentLane?: boolean }
  ) => void;
  processHoldRelease: (laneIndex: number, currentTime: number) => void;
  startHold: (noteId: string, lane: number, endTime: number, pressTime: number, judgment: JudgmentType) => void;
  resolveHold: (judgment: JudgmentType, lane: number) => void;
  releaseHoldSilent: (lane: number) => void;
  addHoldTick: (lane: number, newLastTickTime: number) => void;
  addRecordedNote: (note: ChartNote) => void;
  updateRecordedNote: (index: number, note: ChartNote) => void;
  removeRecordedNote: (index: number) => void;
  /**
   * 타임라인 편집기 전용 — 노트 배열을 통째로 교체한다.
   * (선택 삭제·이동·붙여넣기·되돌리기를 한 번의 커밋으로 처리 → 저장/undo 타이밍이 꼬이지 않는다)
   */
  applyNotes: (notes: ChartNote[]) => void;
  /** ↩️ 노트 편집 히스토리 — **타임라인 편집 + 구간 복사/삭제/붙여넣기가 공유**한다
   *  (2026-11-08 종호님: *"붙여넣기에 언두 기능도 만들고"*) */
  histUndo: ChartNote[][];
  histRedo: ChartNote[][];
  pushHist: (before: ChartNote[]) => void;
  /** 되돌리기/재실행 — 실제로 바뀌었으면 true */
  undoNotes: () => boolean;
  redoNotes: () => boolean;
  clearRecordedNotes: () => void;
  setLaneActive: (lane: number, active: boolean) => void;
  setPressedLane: (lane: number, down: boolean) => void;
  removeJudgmentEvent: (id: string) => void;
  changeOffset: (amount: number) => void;
  /** 🐢 간주 구간 설정(채보 로드 시) */
  setBreaks: (breaks: [number, number][]) => void;
  /** ♻️ 이식 구간 설정(채보 로드 시) */
  setTransplantRange: (range: [number, number] | null) => void;
  /** 🐢 현재 간주 구간 여부/끝시각 갱신(엔진이 매 프레임) */
  setBreakState: (inBreak: boolean, breakEnd: number | null) => void;
  /** 🐢 스킵 요청 토큰 — 올라가면 GameEngine 이 시크+시계 재앵커를 수행한다(UI↔엔진 분리) */
  breakSkipToken: number;
  requestBreakSkip: () => void;
  resetGame: () => void;
  /**
   * 🔁 결과 화면 → '다음 곡' (2026-11-18 종호님 신고: *"다음곡 로딩할때 셔플하면 너무 오래걸린다"*)
   *
   * 초기화와 새 곡 지정을 **한 번의 set** 으로 처리한다. 예전엔 `resetGame(); setVideoId(x)` 로
   * 나눠 set 했는데, 그 사이 `videoId === null` 상태가 렌더되면 GamePage 의 `{videoId && <YouTube/>}` 가
   * **언마운트 → 유튜브 플레이어를 처음부터 다시 부팅**(1~3초)했다. 한 번에 바꾸면 iframe 이 살아남아
   * `cueVideoById` 로 곡만 갈아끼운다(훨씬 빠름).
   */
  startNextSong: (p: {
    videoId: string | null;
    videoTitle: string;
    bpm: number;
    startOffset?: number;
    chart: ChartNote[];
    keyMode?: 5 | 7;
    communityChartId?: string | null;
    communityShareUrl?: string | null;
  }) => void;
  retryFromResult: () => void;
  startTestPlay: () => void;
  /** 테스트 플레이가 에디터에서 시작됐는지(리절트에서 '편집으로' 복귀용) */
  editorTest: boolean;
  returnToEditor: () => void;
  /**
   * 🎛️ 메이킹 탭에서 들어온 플레이 표시 (2026-11-07 종호님 요청)
   *   값이 있으면 리절트가 **메이킹 전용 결과**(메이킹으로/편집하기/바로 발행/삭제)로 바뀐다.
   *   `resetGame()` 에서 지워지므로(새 플레이 세션은 항상 기본값) 홈·플레이리스트 플레이는 영향 없다.
   */
  playOrigin: PlayOriginInfo | null;
  setPlayOrigin: (o: PlayOriginInfo | null) => void;
}

let noteIdCounter = 0;

const BASE_SCORE: Record<JudgmentType, number> = {
  perfect: 300,
  great: 150,
  miss: 0,
};

const EMPTY_HOLDS: Record<number, ActiveHoldData> = {};

/**
 * 판정 이벤트는 VFX/JudgmentDisplay가 "가장 최근 것"만 쓰는데도 배열에 계속 쌓였다.
 * (JudgmentDisplay는 마지막 이벤트만 700ms 뒤에 지우는데, 그 사이 새 판정이 오면 타이머가
 *  취소돼 이전 이벤트가 영영 남는다 → 8비트/트릴처럼 판정이 촘촘한 곡에서 무한히 증가)
 * 그 결과 곡이 흐를수록 배열 복사·GC 부담이 커져 프레임이 밀렸다(사용자 신고).
 * → 최근 MAX_JUDGMENT_EVENTS개만 유지한다.
 */
const MAX_JUDGMENT_EVENTS = 24;
let judgmentSeq = 0;
function pushJudgment(events: JudgmentEvent[], ev: JudgmentEvent): JudgmentEvent[] {
  const withSeq: JudgmentEvent = { ...ev, seq: ++judgmentSeq };
  if (events.length >= MAX_JUDGMENT_EVENTS) {
    return [...events.slice(events.length - (MAX_JUDGMENT_EVENTS - 1)), withSeq];
  }
  return [...events, withSeq];
}

/**
 * ⚡ 피버를 반영한 콤보 전이(순수 계산부).
 *  - 적중 시 콤보 증가량 = 현재 단계의 `combo` 배수(2~6배) — 노트 하나가 여러 콤보를 준다.
 *  - 미스 시: 홀드 중이면(keepOnMiss) 콤보 유지, 아니면 0(= 피버 해제).
 *  - 콤보가 단계 임계치를 넘는 **순간에만** feverEvent 를 만든다(하락은 이벤트 아님).
 */
function comboAfterHit(
  state: GameState,
  judgment: JudgmentType,
  keepOnMiss: boolean
): { combo: number; event: FeverEvent | null } {
  const prev = state.combo;
  if (judgment === "miss") {
    const holding = Object.keys(state.activeHolds).length > 0;
    const combo = holding && keepOnMiss ? prev : 0;
    return { combo, event: feverEventFor(prev, combo, Date.now()) };
  }
  const combo = prev + feverComboMult(feverLevelForCombo(prev));
  return { combo, event: feverEventFor(prev, combo, Date.now()) };
}

/** ↩️ 히스토리 스택 상한 (타임라인 에디터와 동일) */
/** 🎚 격자 세그먼트 정의 */
export type GridSegment = { t: number; bpm: number; offset: number; bar0: number; cons?: number };

const HIST_MAX = 60;

/**
 * 새 플레이 세션의 기본 상태 — `resetGame()` 과 `startNextSong()` 이 **같은 기본값**에서 출발한다(단일 출처).
 * 매 호출마다 새 객체/배열을 만든다(엔진이 배열을 참조로 들고 있어도 서로 섞이지 않게).
 */
const resetState = () => ({
  activeNotes: [] as Note[],
  recordedNotes: [] as Note[],
  breaks: [] as [number, number][],
  transplantRange: null,
  inBreak: false,
  breakEnd: null as number | null,
  breakSkipToken: 0,
  score: 0,
  combo: 0,
  maxCombo: 0,
  feverEvent: null,
  carryCombo: 0,
  autoUsedThisRun: false,
  perfectCount: 0,
  greatCount: 0,
  missCount: 0,
  judgmentEvents: [],
  laneActive: Array(7).fill(false),
  holdingLanes: Array(7).fill(false),
  pressedLanes: Array(7).fill(false),
  activeHolds: {},
  isVideoReady: false,
  gameStarted: false,
  currentTime: 0,
  chart: generateDummyChart(120),
  videoId: null as string | null,
  precueVideoId: null as string | null,
  videoTitle: null as string | null,
  chartMeta: null as { videoId: string | null; title: string; artist: string } | null,
  selectedSongId: null as string | null,
  communityChartId: null as string | null,
  communityShareUrl: null as string | null,
  autoNextPending: false,
  videoFallback: false,
  adWaiting: false,
  /** 🎬 이전 곡의 길이가 남아 다음 곡을 '광고'로 오판하던 문제(2026-11-14 종호님 신고) → 세션 시작 시 반드시 0 */
  videoDuration: 0,
  startOffset: 0,
  bpm: 120,
  editorMode: "record" as const,
  editorTest: false,
  // 🎛️ 새 세션은 항상 '메이킹 출신 아님' — 홈/플레이리스트 플레이가 영향을 받지 않게 한다
  playOrigin: null,
});

export const useGameStore = create<GameState>((set, get) => ({
  mode: "menu",
  editorMode: "record",
  editorTest: false,
  playOrigin: null,
  youtubeUrl: "",
  videoId: null,
  precueVideoId: null,
  videoTitle: null,
  chartMeta: null,
  bpm: 120,
  startOffset: 0,
  keyMode: 5 as 5 | 7,
  chart: generateDummyChart(120),
  activeNotes: [],
  recordedNotes: [],
  breaks: [],
  inBreak: false,
  breakEnd: null,
  breakSkipToken: 0,
  score: 0,
  combo: 0,
  maxCombo: 0,
  feverEvent: null,
  carryCombo: 0,
  autoUsedThisRun: false,
  perfectCount: 0,
  greatCount: 0,
  missCount: 0,
  judgmentEvents: [],
  laneActive: Array(7).fill(false),
  holdingLanes: Array(7).fill(false),
  pressedLanes: Array(7).fill(false),
  activeHolds: EMPTY_HOLDS,
  isVideoReady: false,
  gameStarted: false,
  currentTime: 0,
  selectedSongId: null,
  selBars: null,
  histUndo: [],
  histRedo: [],
  gridSegments: [],
  transplantRange: null,
  communityChartId: null,
  communityShareUrl: null,
  autoNextPending: false,
  videoFallback: false,
  adWaiting: false,
  /** 🎬 재생 전에 읽어 둔 실제 영상 길이(초) — 프리롤 광고 오탐 방지. 0 = 미확인(옛 휴리스틱 폴백) */
  videoDuration: 0,

  setYoutubeUrl: (url) => set({ youtubeUrl: url }),
  setVideoDuration: (v) => set({ videoDuration: v }),
  setVideoId: (id) => set({ videoId: id }),
  setPrecueVideoId: (id) => set({ precueVideoId: id }),
  setVideoTitle: (title) => set({ videoTitle: title }),
  setChartMeta: (meta) => set({ chartMeta: meta }),
  setBpm: (bpm) => set({ bpm }),
  setStartOffset: (offset) => set({ startOffset: offset }),
  setKeyMode: (mode) =>
    set({
      keyMode: mode,
      laneActive: Array(mode).fill(false),
      pressedLanes: Array(mode).fill(false),
    }),
  setMode: (mode) => set({ mode }),
  setEditorMode: (editorMode) => set({ editorMode }),
  setChart: (chart) => set({ chart }),
  setIsVideoReady: (ready) => set({ isVideoReady: ready }),
  setGameStarted: (started) => set({ gameStarted: started }),
  setCurrentTime: (time) => set({ currentTime: time }),
  /**
   * 이어하기: 직전 곡의 최종 콤보를 그대로 물려받는다.
   * 콤보 표시와 점수 배율이 이어지고, MAX COMBO도 이어받은 값부터 시작한다
   * (결과 화면의 '이어하기 누적 콤보'가 곡을 넘어 누적되는 근거).
   */
  setCarryCombo: (combo) =>
    set({
      carryCombo: Math.max(0, Math.round(combo) || 0),
      combo: Math.max(0, Math.round(combo) || 0),
      maxCombo: Math.max(0, Math.round(combo) || 0),
      feverEvent: null,
    }),
  markAutoUsed: () => {
    if (!get().autoUsedThisRun) set({ autoUsedThisRun: true });
  },
  setSelectedSongId: (id) => set({ selectedSongId: id }),
  setCommunityChartId: (id) => set({ communityChartId: id }),
  setCommunityShareUrl: (url) => set({ communityShareUrl: url }),
  setAutoNextPending: (v) => set({ autoNextPending: v }),
  setVideoFallback: (v) => set({ videoFallback: v }),
  setAdWaiting: (v) => set({ adWaiting: v }),

  addActiveNote: (note) =>
    set((state) => ({ activeNotes: [...state.activeNotes, note] })),

  hitNote: (noteId, judgment, lane) =>
    set((state) => {
      // 같은 노트가 두 경로(직접 터치 + 홀드 어시스트)로 같은 프레임에 들어올 수 있다.
      // 이미 처리된 노트라면 점수/콤보를 다시 올리지 않는다(중복 집계 방지).
      if (!state.activeNotes.some((n) => n.id === noteId)) return {};
      const base = BASE_SCORE[judgment];
      const multiplier = judgment !== "miss"
        ? 1 + Math.min(state.combo, 100) * 0.02
        : 1;
      const gained = Math.round(base * multiplier);
      // 롱노트를 누르고 있는 동안에는 콤보가 끊기지 않는다(16분음표 틱으로 계속 이어짐).
      // 놓친 노트는 그대로 miss로 집계되지만 콤보는 유지된다.
      // ⚡ 피버: 콤보 증가량이 단계 배수(2~6배)로 커진다.
      const prog = comboAfterHit(state, judgment, true);
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      return {
        score: state.score + gained,
        combo: prog.combo,
        maxCombo: Math.max(state.maxCombo, prog.combo),
        feverEvent: prog.event ?? state.feverEvent,
        perfectCount:
          judgment === "perfect" ? state.perfectCount + 1 : state.perfectCount,
        greatCount:
          judgment === "great" ? state.greatCount + 1 : state.greatCount,
        missCount:
          judgment === "miss" ? state.missCount + 1 : state.missCount,
        activeNotes: state.activeNotes.filter((n) => n.id !== noteId),
        judgmentEvents: pushJudgment(state.judgmentEvents, {
          id: judgmentId,
          type: judgment,
          lane,
          timestamp: Date.now(),
        }),
      };
    }),

  processPlayHit: (laneIndex, currentTime, opts) => {
    const state = get();
    if (state.mode !== "playing") return;
    // ⚠️ 예전엔 `if (state.activeHolds[laneIndex]) return;`로 롱노트를 잡고 있는 동안
    // 같은 레인의 다음 노트를 아예 못 치게 막았다 → 그 노트는 미스로 처리돼
    // "눌러도 억울하게 틀리는" 원인이 됐다. 이제는 홀드 중에도 탭을 정상 판정한다.

    // ⚡ 같은 레인 후보는 **시각 순(이른 것 먼저)** 으로 정렬한다.
    //    예전엔 "가장 가까운 노트"를 골랐는데, 판정 창(MISS_WINDOW=160ms)이 서로 겹치는
    //    1/8 스트림(빠른 BPM에선 간격 150ms 안팎)에서는 **뒤 노트를 먼저 먹어버려**
    //    앞 노트가 미스로 남았다(2026-10 신고 "1/8 연타가 계속 미스"). 리듬게임 표준은
    //    스트림에서 가장 이른 노트부터 순서대로 소비하는 FIFO 다.
    const byLane = (lane: number) =>
      state.activeNotes
        .filter((n) => n.key - 1 === lane)
        .sort((a, b) => a.time - b.time);

    let candidates = byLane(laneIndex);
    // 드래그(터치) 입력 관용: 정확한 레인에 맞는 노트가 없어도 '박자만 맞으면' ±1 레인 노트를 인정한다.
    // 단, 롱노트는 레인 유지가 필요하므로 대상에서 제외하고, 관용 적중은 great까지만 준다.
    let tolerant = false;
    const exactDiff =
      candidates.length > 0
        ? Math.min(...candidates.map((n) => Math.abs(n.time - currentTime)))
        : Infinity;
    if (opts?.tolerateAdjacentLane && exactDiff > PERFECT_WINDOW) {
      const neighbors = [laneIndex - 1, laneIndex + 1].filter(
        (l) => l >= 0 && l < state.keyMode
      );
      const near = neighbors
        .flatMap((l) => byLane(l))
        .filter(
          (n) =>
            (n.duration ?? 0) <= 0 && Math.abs(n.time - currentTime) <= GREAT_WINDOW
        )
        .sort(
          (a, b) =>
            Math.abs(a.time - currentTime) - Math.abs(b.time - currentTime)
        );
      if (near.length > 0) {
        candidates = near;
        tolerant = true;
      }
    }

    if (candidates.length === 0) return;

    // 창(MISS_WINDOW) 안에 들어온 후보 중 **가장 이른 노트**를 소비한다(FIFO).
    //  - 창 안에 아무도 없으면 예전처럼 '가장 이른 후보'로 두고 아래에서 창 밖 판정으로 걸러진다.
    const inWindow = candidates.filter(
      (n) => Math.abs(n.time - currentTime) <= MISS_WINDOW
    );
    const pool = inWindow.length > 0 ? inWindow : candidates;

    const note = pool[0];
    const diff = Math.abs(note.time - currentTime);

    let judgment: JudgmentType;
    if (diff <= PERFECT_WINDOW) {
      judgment = "perfect";
    } else if (diff <= GREAT_WINDOW) {
      judgment = "great";
    } else if (diff <= MISS_WINDOW) {
      judgment = "great";
    } else {
      return;
    }
    if (tolerant && judgment === "perfect") judgment = "great";

    const hitLane = note.key - 1;
    if ((note.duration ?? 0) > 0) {
      get().startHold(note.id, hitLane, note.time + note.duration!, currentTime, judgment);
    } else {
      get().hitNote(note.id, judgment, hitLane);
    }
  },

  processHoldRelease: (laneIndex, currentTime) => {
    const state = get();
    const hold = state.activeHolds[laneIndex];
    if (!hold) return;

    if (currentTime < hold.endTime - MISS_WINDOW) {
      get().resolveHold("miss", laneIndex);
    } else {
      get().releaseHoldSilent(laneIndex);
    }
  },

  startHold: (noteId, lane, endTime, pressTime, judgment) =>
    set((state) => {
      // 중복 시작 방지(터치 판정 + 홀드 어시스트가 같은 노트를 동시에 잡는 경우)
      if (!state.activeNotes.some((n) => n.id === noteId)) return {};
      const base = BASE_SCORE[judgment];
      const multiplier = judgment !== "miss"
        ? 1 + Math.min(state.combo, 100) * 0.02
        : 1;
      const gained = Math.round(base * multiplier);
      const prog = comboAfterHit(state, judgment, false);   // ⚡ 피버 배수 반영
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      const newHoldingLanes = [...state.holdingLanes];
      newHoldingLanes[lane] = true;
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = true;
      return {
        score: state.score + gained,
        combo: prog.combo,
        maxCombo: Math.max(state.maxCombo, prog.combo),
        feverEvent: prog.event ?? state.feverEvent,
        perfectCount: judgment === "perfect" ? state.perfectCount + 1 : state.perfectCount,
        greatCount: judgment === "great" ? state.greatCount + 1 : state.greatCount,
        missCount: judgment === "miss" ? state.missCount + 1 : state.missCount,
        activeNotes: state.activeNotes.filter((n) => n.id !== noteId),
        holdingLanes: newHoldingLanes,
        laneActive: newLaneActive,
        activeHolds: {
          ...state.activeHolds,
          [lane]: { noteId, endTime, lastTickTime: pressTime },
        },
        judgmentEvents: pushJudgment(state.judgmentEvents, {
          id: judgmentId,
          type: judgment,
          lane,
          timestamp: Date.now(),
        }),
      };
    }),

  resolveHold: (judgment, lane) =>
    set((state) => {
      const base = BASE_SCORE[judgment];
      const multiplier = judgment !== "miss"
        ? 1 + Math.min(state.combo, 100) * 0.02
        : 1;
      const gained = Math.round(base * multiplier);
      const prog = comboAfterHit(state, judgment, false);   // ⚡ 피버 배수 반영
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      const newHoldingLanes = [...state.holdingLanes];
      newHoldingLanes[lane] = false;
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = false;

      const newActiveHolds = { ...state.activeHolds };
      delete newActiveHolds[lane];

      return {
        score: state.score + gained,
        combo: prog.combo,
        maxCombo: Math.max(state.maxCombo, prog.combo),
        feverEvent: prog.event ?? state.feverEvent,
        perfectCount: judgment === "perfect" ? state.perfectCount + 1 : state.perfectCount,
        greatCount: judgment === "great" ? state.greatCount + 1 : state.greatCount,
        missCount: judgment === "miss" ? state.missCount + 1 : state.missCount,
        activeHolds: newActiveHolds,
        holdingLanes: newHoldingLanes,
        laneActive: newLaneActive,
        judgmentEvents: pushJudgment(state.judgmentEvents, {
          id: judgmentId,
          type: judgment,
          lane,
          timestamp: Date.now(),
        }),
      };
    }),

  releaseHoldSilent: (lane) =>
    set((state) => {
      if (!state.activeHolds[lane]) return {};
      const newHoldingLanes = [...state.holdingLanes];
      newHoldingLanes[lane] = false;
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = false;
      const newActiveHolds = { ...state.activeHolds };
      delete newActiveHolds[lane];
      return {
        activeHolds: newActiveHolds,
        holdingLanes: newHoldingLanes,
        laneActive: newLaneActive,
      };
    }),

  addHoldTick: (lane, newLastTickTime) =>
    set((state) => {
      if (!state.activeHolds[lane]) return {};
      const prev = state.combo;
      const newCombo = prev + 1;
      const newActiveHolds = { ...state.activeHolds };
      if (newActiveHolds[lane]) {
        newActiveHolds[lane] = { ...newActiveHolds[lane], lastTickTime: newLastTickTime };
      }
      return {
        score: state.score + 50,
        combo: newCombo,
        maxCombo: Math.max(state.maxCombo, newCombo),
        // 틱은 노트가 아니므로 콤보 +1 고정이지만, 임계치를 넘으면 피버는 승급한다.
        feverEvent: feverEventFor(prev, newCombo, Date.now()) ?? state.feverEvent,
        activeHolds: newActiveHolds,
      };
    }),

  addRecordedNote: (note) =>
    set((state) => {
      // 정박 스냅이 켜져 있으면 녹음되는 순간 격자에 붙인다(가까운 쪽으로만, 엇박은 유지)
      const { snapEnabled, snapBeats, snapStrength } = useConfigStore.getState();
      // 이미 있는 노트와 '다른 레인 + 시간차 큼'이면 스냅을 취소해 트릴(ABAB)을 보존한다
      const taken = new Map(state.recordedNotes.map((n) => [n.time.toFixed(3), { key: n.key, time: n.time }]));
      const next =
        snapEnabled && state.bpm > 0
          ? snapNoteToGrid(note, state.bpm, state.startOffset, snapBeats, snapStrength, taken)
          : note;
      return {
        recordedNotes: [...state.recordedNotes, next].sort(
          (a, b) => a.time - b.time
        ),
      };
    }),

  updateRecordedNote: (index, note) =>
    set((state) => {
      const newNotes = [...state.recordedNotes];
      newNotes[index] = note;
      return {
        recordedNotes: newNotes.sort((a, b) => a.time - b.time)
      };
    }),

  removeRecordedNote: (index) =>
    set((state) => {
      const newNotes = [...state.recordedNotes];
      newNotes.splice(index, 1);
      return { recordedNotes: newNotes };
    }),

  /**
   * 타임라인 편집기 커밋 — 넘어온 배열을 그대로 채택한다(정렬만 보장).
   * 편집기는 스냅/중복 제거를 이미 끝낸 배열을 넘기므로 여기서 다시 스냅하지 않는다.
   */
  applyNotes: (notes) =>
    set({ recordedNotes: [...notes].sort((a, b) => a.time - b.time) }),

  // ↩️ 히스토리 — 타임라인/구간편집 공용 (스택 상한은 타임라인과 동일하게 60)
  pushHist: (before) =>
    set((s) => ({
      histUndo: [...s.histUndo.slice(-(HIST_MAX - 1)), before],
      histRedo: [],
    })),

  undoNotes: () => {
    const s = get();
    if (!s.histUndo.length) return false;
    const prev = s.histUndo[s.histUndo.length - 1];
    set({
      histUndo: s.histUndo.slice(0, -1),
      histRedo: [...s.histRedo, s.recordedNotes].slice(-HIST_MAX),
      recordedNotes: [...prev].sort((a, b) => a.time - b.time),
    });
    return true;
  },

  redoNotes: () => {
    const s = get();
    if (!s.histRedo.length) return false;
    const next = s.histRedo[s.histRedo.length - 1];
    set({
      histRedo: s.histRedo.slice(0, -1),
      histUndo: [...s.histUndo, s.recordedNotes].slice(-HIST_MAX),
      recordedNotes: [...next].sort((a, b) => a.time - b.time),
    });
    return true;
  },

  clearRecordedNotes: () => set({ recordedNotes: [] }),

  setPressedLane: (lane, down) =>
    set((state) => {
      const next = [...state.pressedLanes];
      next[lane] = down;
      return { pressedLanes: next };
    }),

  setLaneActive: (lane, active) =>
    set((state) => {
      if (state.holdingLanes[lane] && !active) return {};
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = active;
      return { laneActive: newLaneActive };
    }),

  removeJudgmentEvent: (id) =>
    set((state) => ({
      judgmentEvents: state.judgmentEvents.filter((e) => e.id !== id),
    })),

  changeOffset: (amount: number) =>
    set((state) => ({
      startOffset: state.startOffset + amount,
    })),

  // 🐢 Phase 5 — 간주(브레이킹) 구간: 채보 로드 시 1회 설정, 엔진이 매 프레임 현재 구간을 알려준다
  setBreaks: (breaks) => set({ breaks: breaks || [] }),
  setTransplantRange: (range) => set({ transplantRange: range ?? null }),
  setBreakState: (inBreak, breakEnd) =>
    set((state) =>
      // 같은 값이면 set 을 건너뛴다 — 매 프레임(60fps) set 하면 불필요한 리렌더가 난다
      state.inBreak === inBreak && state.breakEnd === breakEnd ? state : { inBreak, breakEnd }),
  requestBreakSkip: () => set((s) => ({ breakSkipToken: s.breakSkipToken + 1 })),

  resetGame: () => set(resetState()),

  /**
   * 🔁 결과 화면 → '다음 곡' — 초기화 + 새 곡 지정을 **한 번의 set** 으로 (2026-11-18).
   * `resetGame(); setVideoId(x)` 처럼 나눠 set 하면 `videoId === null` 상태가 렌더될 수 있고,
   * 그 순간 GamePage 의 `{videoId && <YouTube/>}` 가 언마운트돼 **플레이어를 처음부터 부팅**한다(곡 전환 1~3초).
   */
  startNextSong: (p) =>
    set({
      ...resetState(),
      autoNextPending: true,
      ...p,
      // 키모드가 바뀌면 레인 배열 길이도 함께 맞춘다(setKeyMode 와 같은 규칙)
      ...(p.keyMode
        ? { laneActive: Array(p.keyMode).fill(false), pressedLanes: Array(p.keyMode).fill(false) }
        : {}),
    }),

  retryFromResult: () =>
    set({
      activeNotes: [],
      score: 0,
      combo: 0,
      maxCombo: 0,
      carryCombo: 0,
      autoUsedThisRun: false,
      perfectCount: 0,
      greatCount: 0,
      missCount: 0,
      judgmentEvents: [],
      laneActive: Array(7).fill(false),
      holdingLanes: Array(7).fill(false),
      pressedLanes: Array(7).fill(false),
      activeHolds: {},
      isVideoReady: false,
      gameStarted: false,
      currentTime: 0,
      autoNextPending: false,
      videoFallback: false,
      adWaiting: false,
      mode: "playing",
    }),

  startTestPlay: () => {
    const { recordedNotes } = get();
    const testChart = [...recordedNotes].sort((a, b) => a.time - b.time);
    set({
      chart: testChart,
      activeNotes: [],
      score: 0,
      combo: 0,
      maxCombo: 0,
      carryCombo: 0,
      autoUsedThisRun: false,
      perfectCount: 0,
      greatCount: 0,
      missCount: 0,
      judgmentEvents: [],
      laneActive: Array(7).fill(false),
      holdingLanes: Array(7).fill(false),
      pressedLanes: Array(7).fill(false),
      activeHolds: {},
      isVideoReady: false,
      gameStarted: false,
      currentTime: 0,
      videoFallback: false,
      adWaiting: false,
      mode: "playing",
      editorTest: true,   // 에디터 '테스트' → 리절트에서 '편집으로' 복귀 가능
    });
  },

  returnToEditor: () =>
    set({
      activeNotes: [],
      score: 0,
      combo: 0,
      maxCombo: 0,
      feverEvent: null,
      carryCombo: 0,
      autoUsedThisRun: false,
      perfectCount: 0,
      greatCount: 0,
      missCount: 0,
      judgmentEvents: [],
      laneActive: Array(7).fill(false),
      holdingLanes: Array(7).fill(false),
      pressedLanes: Array(7).fill(false),
      activeHolds: {},
      gameStarted: false,
      currentTime: 0,
      isVideoReady: false,
      videoFallback: false,
      adWaiting: false,
      autoNextPending: false,
      editorMode: "edit",
      editorTest: false,
      mode: "editor",
    }),

  // 🎛️ 메이킹 출신 표시 — 리절트를 '메이킹 전용 결과'로 바꾼다 (2026-11-07)
  setPlayOrigin: (o) => set({ playOrigin: o }),
}));

export function spawnNote(chartNote: ChartNote): Note {
  return {
    id: `note-${noteIdCounter++}-${chartNote.time}-${chartNote.key}`,
    time: chartNote.time,
    key: chartNote.key,
    duration: chartNote.duration,
  };
}
