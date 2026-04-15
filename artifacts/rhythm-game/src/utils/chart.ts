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

export const LANE_KEYS = ["S", "D", "F", "Space", "J", "K", "L"];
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
  "#7b2fff",
  "#00f5ff",
  "#ffffff",
  "#00f5ff",
  "#7b2fff",
  "#00f5ff",
];

export const NOTE_FALL_TIME = 2.0;
export const PERFECT_WINDOW = 0.08;
export const GREAT_WINDOW = 0.15;
export const MISS_WINDOW = 0.25;
