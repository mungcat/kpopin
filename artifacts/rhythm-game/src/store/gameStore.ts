import { create } from "zustand";
import {
  generateDummyChart,
  PERFECT_WINDOW,
  GREAT_WINDOW,
  MISS_WINDOW,
} from "../utils/chart";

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
  bpm: number;
  startOffset: number;
  keyMode: 5 | 7;
  chart: ChartNote[];
  activeNotes: Note[];
  recordedNotes: ChartNote[];
  score: number;
  combo: number;
  maxCombo: number;
  perfectCount: number;
  greatCount: number;
  missCount: number;
  judgmentEvents: JudgmentEvent[];
  laneActive: boolean[];
  holdingLanes: boolean[];
  activeHolds: Record<number, ActiveHoldData>;
  isVideoReady: boolean;
  gameStarted: boolean;
  currentTime: number;
  selectedSongId: string | null;
  communityChartId: string | null;
  communityShareUrl: string | null;

  editorMode: "record" | "edit";

  setYoutubeUrl: (url: string) => void;
  setVideoId: (id: string | null) => void;
  setVideoTitle: (title: string | null) => void;
  setBpm: (bpm: number) => void;
  setStartOffset: (offset: number) => void;
  setKeyMode: (mode: 5 | 7) => void;
  setMode: (mode: GameMode) => void;
  setEditorMode: (mode: "record" | "edit") => void;
  setChart: (chart: ChartNote[]) => void;
  setIsVideoReady: (ready: boolean) => void;
  setGameStarted: (started: boolean) => void;
  setCurrentTime: (time: number) => void;
  setSelectedSongId: (id: string | null) => void;
  setCommunityChartId: (id: string | null) => void;
  setCommunityShareUrl: (url: string | null) => void;
  addActiveNote: (note: Note) => void;
  hitNote: (noteId: string, judgment: JudgmentType, lane: number) => void;
  processPlayHit: (laneIndex: number, currentTime: number) => void;
  processHoldRelease: (laneIndex: number, currentTime: number) => void;
  startHold: (noteId: string, lane: number, endTime: number, pressTime: number, judgment: JudgmentType) => void;
  resolveHold: (judgment: JudgmentType, lane: number) => void;
  releaseHoldSilent: (lane: number) => void;
  addHoldTick: (lane: number, newLastTickTime: number) => void;
  addRecordedNote: (note: ChartNote) => void;
  updateRecordedNote: (index: number, note: ChartNote) => void;
  removeRecordedNote: (index: number) => void;
  clearRecordedNotes: () => void;
  setLaneActive: (lane: number, active: boolean) => void;
  removeJudgmentEvent: (id: string) => void;
  changeOffset: (amount: number) => void;
  resetGame: () => void;
  retryFromResult: () => void;
  startTestPlay: () => void;
}

let noteIdCounter = 0;

const BASE_SCORE: Record<JudgmentType, number> = {
  perfect: 300,
  great: 150,
  miss: 0,
};

const EMPTY_HOLDS: Record<number, ActiveHoldData> = {};

export const useGameStore = create<GameState>((set, get) => ({
  mode: "menu",
  editorMode: "record",
  youtubeUrl: "",
  videoId: null,
  videoTitle: null,
  bpm: 120,
  startOffset: 0,
  keyMode: 5 as 5 | 7,
  chart: generateDummyChart(120),
  activeNotes: [],
  recordedNotes: [],
  score: 0,
  combo: 0,
  maxCombo: 0,
  perfectCount: 0,
  greatCount: 0,
  missCount: 0,
  judgmentEvents: [],
  laneActive: Array(7).fill(false),
  holdingLanes: Array(7).fill(false),
  activeHolds: EMPTY_HOLDS,
  isVideoReady: false,
  gameStarted: false,
  currentTime: 0,
  selectedSongId: null,
  communityChartId: null,
  communityShareUrl: null,

  setYoutubeUrl: (url) => set({ youtubeUrl: url }),
  setVideoId: (id) => set({ videoId: id }),
  setVideoTitle: (title) => set({ videoTitle: title }),
  setBpm: (bpm) => set({ bpm }),
  setStartOffset: (offset) => set({ startOffset: offset }),
  setKeyMode: (mode) => set({ keyMode: mode, laneActive: Array(mode).fill(false) }),
  setMode: (mode) => set({ mode }),
  setEditorMode: (editorMode) => set({ editorMode }),
  setChart: (chart) => set({ chart }),
  setIsVideoReady: (ready) => set({ isVideoReady: ready }),
  setGameStarted: (started) => set({ gameStarted: started }),
  setCurrentTime: (time) => set({ currentTime: time }),
  setSelectedSongId: (id) => set({ selectedSongId: id }),
  setCommunityChartId: (id) => set({ communityChartId: id }),
  setCommunityShareUrl: (url) => set({ communityShareUrl: url }),

  addActiveNote: (note) =>
    set((state) => ({ activeNotes: [...state.activeNotes, note] })),

  hitNote: (noteId, judgment, lane) =>
    set((state) => {
      const base = BASE_SCORE[judgment];
      const multiplier = judgment !== "miss"
        ? 1 + Math.min(state.combo, 100) * 0.02
        : 1;
      const gained = Math.round(base * multiplier);
      const newCombo = judgment === "miss" ? 0 : state.combo + 1;
      const newMaxCombo = Math.max(state.maxCombo, newCombo);
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      return {
        score: state.score + gained,
        combo: newCombo,
        maxCombo: newMaxCombo,
        perfectCount:
          judgment === "perfect" ? state.perfectCount + 1 : state.perfectCount,
        greatCount:
          judgment === "great" ? state.greatCount + 1 : state.greatCount,
        missCount:
          judgment === "miss" ? state.missCount + 1 : state.missCount,
        activeNotes: state.activeNotes.filter((n) => n.id !== noteId),
        judgmentEvents: [
          ...state.judgmentEvents,
          { id: judgmentId, type: judgment, lane, timestamp: Date.now() },
        ],
      };
    }),

  processPlayHit: (laneIndex, currentTime) => {
    const state = get();
    if (state.mode !== "playing") return;
    if (state.activeHolds[laneIndex]) return;

    const candidates = state.activeNotes
      .filter((n) => n.key - 1 === laneIndex)
      .sort(
        (a, b) =>
          Math.abs(a.time - currentTime) - Math.abs(b.time - currentTime)
      );

    if (candidates.length === 0) return;

    const note = candidates[0];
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

    if ((note.duration ?? 0) > 0) {
      get().startHold(note.id, laneIndex, note.time + note.duration!, currentTime, judgment);
    } else {
      get().hitNote(note.id, judgment, laneIndex);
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
      const base = BASE_SCORE[judgment];
      const multiplier = judgment !== "miss"
        ? 1 + Math.min(state.combo, 100) * 0.02
        : 1;
      const gained = Math.round(base * multiplier);
      const newCombo = judgment === "miss" ? 0 : state.combo + 1;
      const newMaxCombo = Math.max(state.maxCombo, newCombo);
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      const newHoldingLanes = [...state.holdingLanes];
      newHoldingLanes[lane] = true;
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = true;
      return {
        score: state.score + gained,
        combo: newCombo,
        maxCombo: newMaxCombo,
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
        judgmentEvents: [
          ...state.judgmentEvents,
          { id: judgmentId, type: judgment, lane, timestamp: Date.now() },
        ],
      };
    }),

  resolveHold: (judgment, lane) =>
    set((state) => {
      const base = BASE_SCORE[judgment];
      const multiplier = judgment !== "miss"
        ? 1 + Math.min(state.combo, 100) * 0.02
        : 1;
      const gained = Math.round(base * multiplier);
      const newCombo = judgment === "miss" ? 0 : state.combo + 1;
      const newMaxCombo = Math.max(state.maxCombo, newCombo);
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      const newHoldingLanes = [...state.holdingLanes];
      newHoldingLanes[lane] = false;
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = false;

      const newActiveHolds = { ...state.activeHolds };
      delete newActiveHolds[lane];

      return {
        score: state.score + gained,
        combo: newCombo,
        maxCombo: newMaxCombo,
        perfectCount: judgment === "perfect" ? state.perfectCount + 1 : state.perfectCount,
        greatCount: judgment === "great" ? state.greatCount + 1 : state.greatCount,
        missCount: judgment === "miss" ? state.missCount + 1 : state.missCount,
        activeHolds: newActiveHolds,
        holdingLanes: newHoldingLanes,
        laneActive: newLaneActive,
        judgmentEvents: [
          ...state.judgmentEvents,
          { id: judgmentId, type: judgment, lane, timestamp: Date.now() },
        ],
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
      const newCombo = state.combo + 1;
      const newMaxCombo = Math.max(state.maxCombo, newCombo);
      const newActiveHolds = { ...state.activeHolds };
      if (newActiveHolds[lane]) {
        newActiveHolds[lane] = { ...newActiveHolds[lane], lastTickTime: newLastTickTime };
      }
      return {
        score: state.score + 50,
        combo: newCombo,
        maxCombo: newMaxCombo,
        activeHolds: newActiveHolds,
      };
    }),

  addRecordedNote: (note) =>
    set((state) => ({
      recordedNotes: [...state.recordedNotes, note].sort(
        (a, b) => a.time - b.time
      ),
    })),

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

  clearRecordedNotes: () => set({ recordedNotes: [] }),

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

  changeOffset: (amount) =>
    set((state) => ({
      startOffset: state.startOffset + amount,
    })),

  resetGame: () =>
    set({
      activeNotes: [],
      recordedNotes: [],
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfectCount: 0,
      greatCount: 0,
      missCount: 0,
      judgmentEvents: [],
      laneActive: Array(7).fill(false),
      holdingLanes: Array(7).fill(false),
      activeHolds: {},
      isVideoReady: false,
      gameStarted: false,
      currentTime: 0,
      chart: generateDummyChart(120),
      videoId: null,
      videoTitle: null,
      selectedSongId: null,
      communityChartId: null,
      communityShareUrl: null,
      startOffset: 0,
      bpm: 120,
      editorMode: "record",
    }),

  retryFromResult: () =>
    set({
      activeNotes: [],
      score: 0,
      combo: 0,
      maxCombo: 0,
      perfectCount: 0,
      greatCount: 0,
      missCount: 0,
      judgmentEvents: [],
      laneActive: Array(7).fill(false),
      holdingLanes: Array(7).fill(false),
      activeHolds: {},
      isVideoReady: false,
      gameStarted: false,
      currentTime: 0,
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
      perfectCount: 0,
      greatCount: 0,
      missCount: 0,
      judgmentEvents: [],
      laneActive: Array(7).fill(false),
      holdingLanes: Array(7).fill(false),
      activeHolds: {},
      isVideoReady: false,
      gameStarted: false,
      currentTime: 0,
      mode: "playing",
    });
  },
}));

export function spawnNote(chartNote: ChartNote): Note {
  return {
    id: `note-${noteIdCounter++}-${chartNote.time}-${chartNote.key}`,
    time: chartNote.time,
    key: chartNote.key,
    duration: chartNote.duration,
  };
}
