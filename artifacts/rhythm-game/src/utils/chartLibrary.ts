import type { ChartNote } from "../store/gameStore";
import { sanitizeBreaks, sanitizeTransplantRange } from "./chart";   // 🐢 Phase 5 — 간주 구간 검증 · ♻️ 이식 구간

export interface LibraryEntry {
  id: string;
  videoId: string | null;
  title: string;
  artist: string;
  bpm: number;
  startOffset: number;
  keyMode: 5 | 7;
  notes: ChartNote[];
  noteCount: number;
  savedAt: number;
}

const LIBRARY_PREFIX = "keybeat_lib_";
const INDEX_KEY = "keybeat_lib_index";

function genId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getIndex(): string[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

function setIndex(ids: string[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(ids));
  } catch {}
}

export function saveToLibrary(entry: Omit<LibraryEntry, "id" | "savedAt" | "noteCount">): LibraryEntry {
  const id = genId();
  const full: LibraryEntry = {
    ...entry,
    id,
    savedAt: Date.now(),
    noteCount: entry.notes.length,
  };
  try {
    localStorage.setItem(LIBRARY_PREFIX + id, JSON.stringify(full));
    const idx = getIndex();
    setIndex([id, ...idx.filter((x) => x !== id)]);
  } catch {}
  return full;
}

export function loadAllFromLibrary(): LibraryEntry[] {
  const idx = getIndex();
  const entries: LibraryEntry[] = [];
  for (const id of idx) {
    try {
      const raw = localStorage.getItem(LIBRARY_PREFIX + id);
      if (!raw) continue;
      const entry = JSON.parse(raw) as LibraryEntry;
      entries.push(entry);
    } catch {}
  }
  return entries.sort((a, b) => b.savedAt - a.savedAt);
}

export function loadFromLibrary(id: string): LibraryEntry | null {
  try {
    const raw = localStorage.getItem(LIBRARY_PREFIX + id);
    if (!raw) return null;
    return JSON.parse(raw) as LibraryEntry;
  } catch {
    return null;
  }
}

export function deleteFromLibrary(id: string): void {
  try {
    localStorage.removeItem(LIBRARY_PREFIX + id);
    const idx = getIndex();
    setIndex(idx.filter((x) => x !== id));
  } catch {}
}

export function updateLibraryEntry(id: string, partial: Partial<Omit<LibraryEntry, "id">>): void {
  const entry = loadFromLibrary(id);
  if (!entry) return;
  const updated = { ...entry, ...partial, id };
  try {
    localStorage.setItem(LIBRARY_PREFIX + id, JSON.stringify(updated));
  } catch {}
}

export interface ParsedShareChart {
  videoId: string | null;
  title: string;
  artist: string;
  bpm: number;
  startOffset: number;
  keyMode: 5 | 7;
  notes: ChartNote[];
  /** 🐢 간주(브레이킹) 구간 `[[t0,t1],...]` — Phase 5 (없으면 빈 배열) */
  breaks: [number, number][];
  /** ♻️ 이식 구간 `[lo,hi]` — 기존 발행 채보에서 복사해 온 범위 (없으면 null) */
  transplantRange: [number, number] | null;
}

export function generateShareParam(entry: LibraryEntry): string {
  const payload = {
    v: 2,
    vid: entry.videoId,
    title: entry.title,
    artist: entry.artist,
    bpm: entry.bpm,
    offset: entry.startOffset,
    km: entry.keyMode ?? 7,
    notes: entry.notes,
  };
  const json = JSON.stringify(payload);
  return btoa(unescape(encodeURIComponent(json)));
}

export function generateShareUrl(entry: LibraryEntry): string {
  const param = generateShareParam(entry);
  const base = window.location.origin + window.location.pathname;
  if (entry.videoId) {
    return `${base}?v=${entry.videoId}&chart=${param}`;
  }
  return `${base}?chart=${param}`;
}

export function parseShareParam(param: string): ParsedShareChart | null {
  try {
    // URL searchParams.get() decodes '+' as space — restore for base64
    const cleaned = param.replace(/ /g, "+");
    const json = decodeURIComponent(escape(atob(cleaned)));
    const payload = JSON.parse(json);
    if (!Array.isArray(payload.notes)) return null;
    return {
      videoId: payload.vid ?? null,
      title: payload.title ?? "Shared Chart",
      artist: payload.artist ?? "Unknown",
      bpm: typeof payload.bpm === "number" ? payload.bpm : 120,
      startOffset: typeof payload.offset === "number" ? payload.offset : 0,
      keyMode: payload.km === 5 ? 5 : 7,
      notes: payload.notes.filter(
        (n: unknown): n is ChartNote =>
          n !== null &&
          typeof n === "object" &&
          typeof (n as ChartNote).time === "number" &&
          typeof (n as ChartNote).key === "number"
      ),
      breaks: sanitizeBreaks(payload.breaks),   // 🐢 Phase 5
      transplantRange:
        sanitizeTransplantRange(payload.transplantRange) ??
        sanitizeTransplantRange(payload.transplant?.region_dst),   // ♻️ 이식 구간
    };
  } catch {
    return null;
  }
}

export async function fetchChartFromUrl(url: string): Promise<ParsedShareChart | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const payload = await res.json();
    if (!Array.isArray(payload.notes)) return null;
    const notes = (payload.notes as unknown[]).filter(
      (n): n is ChartNote =>
        n !== null &&
        typeof n === "object" &&
        typeof (n as ChartNote).time === "number" &&
        typeof (n as ChartNote).key === "number"
    );
    return {
      videoId: payload.videoId ?? payload.vid ?? null,
      title: payload.title ?? "External Chart",
      artist: payload.artist ?? "Unknown",
      bpm: typeof payload.bpm === "number" ? payload.bpm : 120,
      startOffset:
        typeof payload.startOffset === "number"
          ? payload.startOffset
          : typeof payload.offset === "number"
          ? payload.offset
          : 0,
      keyMode: payload.keyMode === 5 || payload.km === 5 ? 5 : 7,
      notes,
      breaks: sanitizeBreaks(payload.breaks),   // 🐢 Phase 5 — 서버 채보(/pub/autochart/*.json)의 간주 구간
      // ♻️ 이식 구간 — 서버 JSON 은 `transplant.region_dst`, 편집본은 `transplantRange`
      transplantRange:
        sanitizeTransplantRange(payload.transplantRange) ??
        sanitizeTransplantRange(payload.transplant?.region_dst),
    };
  } catch {
    return null;
  }
}
