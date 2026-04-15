import type { ChartNote } from "../store/gameStore";

export function chartToJson(notes: ChartNote[]): string {
  return JSON.stringify(notes, null, 2);
}

export function parseChart(json: string): ChartNote[] {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n) =>
        typeof n.time === "number" &&
        typeof n.key === "number" &&
        n.key >= 1 &&
        n.key <= 7
    );
  } catch {
    return [];
  }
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

export const NOTE_FALL_TIME = 1.8;
export const PERFECT_WINDOW = 0.08;
export const GREAT_WINDOW = 0.15;
export const MISS_WINDOW = 0.25;

const LS_EDITOR_KEY = "keybeat_editor_notes";

export function saveChartToStorage(notes: ChartNote[]): void {
  try {
    localStorage.setItem(LS_EDITOR_KEY, JSON.stringify(notes));
  } catch {}
}

export function loadChartFromStorage(): ChartNote[] | null {
  try {
    const raw = localStorage.getItem(LS_EDITOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearChartStorage(): void {
  try {
    localStorage.removeItem(LS_EDITOR_KEY);
  } catch {}
}
