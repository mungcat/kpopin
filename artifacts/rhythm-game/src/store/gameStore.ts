import { create } from "zustand";

export type GameMode = "menu" | "playing" | "editor" | "result";

export type JudgmentType = "perfect" | "great" | "miss";

export interface Note {
  id: string;
  time: number;
  key: number;
  hit?: JudgmentType;
}

export interface ChartNote {
  time: number;
  key: number;
}

export interface JudgmentEvent {
  id: string;
  type: JudgmentType;
  lane: number;
  timestamp: number;
}

export interface GameState {
  mode: GameMode;
  youtubeUrl: string;
  videoId: string | null;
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
  isVideoReady: boolean;
  currentTime: number;

  setYoutubeUrl: (url: string) => void;
  setVideoId: (id: string | null) => void;
  setMode: (mode: GameMode) => void;
  setChart: (chart: ChartNote[]) => void;
  setIsVideoReady: (ready: boolean) => void;
  setCurrentTime: (time: number) => void;
  addActiveNote: (note: Note) => void;
  hitNote: (noteId: string, judgment: JudgmentType, lane: number) => void;
  addRecordedNote: (note: ChartNote) => void;
  clearRecordedNotes: () => void;
  setLaneActive: (lane: number, active: boolean) => void;
  removeJudgmentEvent: (id: string) => void;
  resetGame: () => void;
}

const SAMPLE_CHART: ChartNote[] = [
  { time: 2.0, key: 1 },
  { time: 2.5, key: 3 },
  { time: 3.0, key: 5 },
  { time: 3.5, key: 7 },
  { time: 4.0, key: 2 },
  { time: 4.5, key: 4 },
  { time: 5.0, key: 6 },
  { time: 5.5, key: 1 },
  { time: 6.0, key: 4 },
  { time: 6.5, key: 7 },
  { time: 7.0, key: 2 },
  { time: 7.5, key: 5 },
  { time: 8.0, key: 3 },
  { time: 8.3, key: 6 },
  { time: 8.6, key: 1 },
  { time: 9.0, key: 4 },
  { time: 9.5, key: 2 },
  { time: 10.0, key: 7 },
];

export const useGameStore = create<GameState>((set) => ({
  mode: "menu",
  youtubeUrl: "",
  videoId: null,
  chart: SAMPLE_CHART,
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
  isVideoReady: false,
  currentTime: 0,

  setYoutubeUrl: (url) => set({ youtubeUrl: url }),
  setVideoId: (id) => set({ videoId: id }),
  setMode: (mode) => set({ mode }),
  setChart: (chart) => set({ chart }),
  setIsVideoReady: (ready) => set({ isVideoReady: ready }),
  setCurrentTime: (time) => set({ currentTime: time }),

  addActiveNote: (note) =>
    set((state) => ({ activeNotes: [...state.activeNotes, note] })),

  hitNote: (noteId, judgment, lane) =>
    set((state) => {
      const scoreMap: Record<JudgmentType, number> = {
        perfect: 300,
        great: 150,
        miss: 0,
      };
      const newScore = state.score + scoreMap[judgment];
      const newCombo = judgment === "miss" ? 0 : state.combo + 1;
      const newMaxCombo = Math.max(state.maxCombo, newCombo);
      const judgmentId = `j-${Date.now()}-${Math.random()}`;

      return {
        score: newScore,
        combo: newCombo,
        maxCombo: newMaxCombo,
        perfectCount:
          judgment === "perfect"
            ? state.perfectCount + 1
            : state.perfectCount,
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

  addRecordedNote: (note) =>
    set((state) => ({
      recordedNotes: [...state.recordedNotes, note].sort(
        (a, b) => a.time - b.time
      ),
    })),

  clearRecordedNotes: () => set({ recordedNotes: [] }),

  setLaneActive: (lane, active) =>
    set((state) => {
      const newLaneActive = [...state.laneActive];
      newLaneActive[lane] = active;
      return { laneActive: newLaneActive };
    }),

  removeJudgmentEvent: (id) =>
    set((state) => ({
      judgmentEvents: state.judgmentEvents.filter((e) => e.id !== id),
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
      isVideoReady: false,
      currentTime: 0,
    }),
}));
