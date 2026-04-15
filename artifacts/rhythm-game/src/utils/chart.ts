import type { ChartNote } from "../store/gameStore";

export interface ChartData {
  version: 2;
  startOffset: number;
  bpm: number;
  notes: ChartNote[];
}

export function chartToJson(notes: ChartNote[], startOffset = 0, bpm = 120): string {
  const data: ChartData = { version: 2, startOffset, bpm, notes };
  return JSON.stringify(data, null, 2);
}

export function parseChartData(json: string): { notes: ChartNote[]; startOffset: number; bpm: number } {
  try {
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed)) {
      return {
        notes: parsed.filter(isValidNote),
        startOffset: 0,
        bpm: 120,
      };
    }
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.notes)) {
      return {
        notes: parsed.notes.filter(isValidNote),
        startOffset: typeof parsed.startOffset === "number" ? parsed.startOffset : 0,
        bpm: typeof parsed.bpm === "number" ? parsed.bpm : 120,
      };
    }
    return { notes: [], startOffset: 0, bpm: 120 };
  } catch {
    return { notes: [], startOffset: 0, bpm: 120 };
  }
}

export function parseChart(json: string): ChartNote[] {
  return parseChartData(json).notes;
}

function isValidNote(n: unknown): n is ChartNote {
  return (
    n !== null &&
    typeof n === "object" &&
    typeof (n as ChartNote).time === "number" &&
    typeof (n as ChartNote).key === "number" &&
    (n as ChartNote).key >= 1 &&
    (n as ChartNote).key <= 7
  );
}

export function generateDummyChart(durationSeconds: number = 120): ChartNote[] {
  const notes: ChartNote[] = [];
  const BPM = 128;
  const beatInterval = 60 / BPM;

  const patterns = [
    [1, 2, 3, 4, 5, 6, 7],
    [1, 3, 5, 7, 2, 4, 6],
    [4, 3, 2, 1, 5, 6, 7],
    [1, 4, 7, 4, 1, 4, 7],
    [2, 4, 6, 4, 2, 4, 6],
    [1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2],
    [3, 3, 5, 5, 7, 7, 4, 4],
    [1, 5, 2, 6, 3, 7, 4],
  ];

  let time = 2.0;
  let patternIdx = 0;
  let noteInPattern = 0;

  while (time < durationSeconds - 2) {
    const pattern = patterns[patternIdx % patterns.length];
    const key = pattern[noteInPattern % pattern.length];

    notes.push({ time: parseFloat(time.toFixed(3)), key });

    const addDouble = Math.random() < 0.12;
    if (addDouble) {
      let doubleKey = ((key + 3) % 7) + 1;
      if (doubleKey === key) doubleKey = ((key + 2) % 7) + 1;
      notes.push({ time: parseFloat(time.toFixed(3)), key: doubleKey });
    }

    const density = time < 30 ? 1 : time < 60 ? 0.85 : time < 90 ? 0.7 : 0.6;
    const interval = beatInterval * (Math.random() < density ? 0.5 : 1.0);
    time += interval * (0.9 + Math.random() * 0.2);

    noteInPattern++;
    if (noteInPattern % pattern.length === 0) {
      patternIdx++;
      noteInPattern = 0;
    }
  }

  return notes.sort((a, b) => a.time - b.time);
}

export const LANE_KEYS = ["S", "D", "F", "SP", "J", "K", "L"];
export const LANE_KEY_CODES = [
  "KeyS",
  "KeyD",
  "KeyF",
  "Space",
  "KeyJ",
  "KeyK",
  "KeyL",
];

export const LANE_COLORS = [
  "#00f5ff",
  "#a855f7",
  "#00f5ff",
  "#ffffff",
  "#00f5ff",
  "#a855f7",
  "#00f5ff",
];

export const LANE_COLORS_DIM = [
  "#00f5ff44",
  "#a855f744",
  "#00f5ff44",
  "#ffffff44",
  "#00f5ff44",
  "#a855f744",
  "#00f5ff44",
];

export const BASE_NOTE_FALL_TIME = 1.8;
export const NOTE_FALL_TIME = 1.8;
export const PERFECT_WINDOW = 0.08;
export const GREAT_WINDOW = 0.15;
export const MISS_WINDOW = 0.25;
