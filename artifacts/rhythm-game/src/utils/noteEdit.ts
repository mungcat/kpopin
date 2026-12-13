import type { ChartNote } from "../store/gameStore";

/**
 * 🎛 매뉴얼 편집(타임라인 에디터)의 순수 로직 모음.
 *
 * 노트에는 id가 없으므로(포맷을 건드리지 않기 위해) **선택 식별자는 `${key}:${time}`**을 쓴다.
 * 시간은 항상 소수 3자리로 반올림해 저장하므로 키가 흔들리지 않는다.
 * (id 필드를 넣으면 chartToJson·공유URL·DB chart_data 로 새어 나가므로 일부러 쓰지 않는다)
 */

export const NOTE_EPS = 0.0005;

export function roundTime(t: number): number {
  return parseFloat(Math.max(0, t).toFixed(3));
}

export function noteKey(n: Pick<ChartNote, "key" | "time">): string {
  return `${n.key}:${n.time.toFixed(3)}`;
}

export function sortNotes(notes: ChartNote[]): ChartNote[] {
  return [...notes].sort((a, b) => a.time - b.time || a.key - b.key);
}

/** 같은 (시각, 레인) 중복 노트를 제거한다 — 플레이에서 중복 판정을 막기 위한 불변식 */
export function dedupeNotes(notes: ChartNote[]): ChartNote[] {
  const seen = new Set<string>();
  const out: ChartNote[] = [];
  for (const n of sortNotes(notes)) {
    const k = noteKey(n);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(n);
  }
  return out;
}

/** 편집 격자 한 칸의 시간(초). 스냅이 꺼져 있으면(Free) 10ms 미세 스텝 */
export function gridStep(bpm: number, snapBeats: number, snapEnabled: boolean): number {
  if (!snapEnabled || bpm <= 0) return 0.01;
  return (60 / bpm) * snapBeats;
}

/** 편집 클릭/이동용 스냅 — 편집은 의도적 입력이므로 "가장 가까운 격자선"에 무조건 붙인다(허용비 100%) */
export function snapEditTime(
  time: number,
  bpm: number,
  offset: number,
  snapBeats: number,
  snapEnabled: boolean,
): number {
  if (!snapEnabled || bpm <= 0) return roundTime(time);
  const step = (60 / bpm) * snapBeats;
  const idx = Math.round((time - offset) / step);
  return roundTime(offset + idx * step);
}

export interface MarqueeRect {
  t0: number;
  t1: number;
  lane0: number;
  lane1: number;
}

/** 사각(마퀴) 선택 — 시각 범위 + 레인 범위(1-based key)에 걸린 노트 키를 반환 */
export function notesInRect(notes: ChartNote[], rect: MarqueeRect): Set<string> {
  const tMin = Math.min(rect.t0, rect.t1);
  const tMax = Math.max(rect.t0, rect.t1);
  const lMin = Math.min(rect.lane0, rect.lane1);
  const lMax = Math.max(rect.lane0, rect.lane1);
  const out = new Set<string>();
  for (const n of notes) {
    if (n.time >= tMin - NOTE_EPS && n.time <= tMax + NOTE_EPS && n.key >= lMin && n.key <= lMax) {
      out.add(noteKey(n));
    }
  }
  return out;
}

/**
 * 선택 노트를 시간·레인 방향으로 이동한다(드래그/화살표 공용).
 * 결과는 정렬 + 중복 제거된 새 배열. 이동한 노트의 **새 키 집합**을 함께 돌려준다.
 */
export function moveNotes(
  notes: ChartNote[],
  selected: Set<string>,
  deltaTime: number,
  deltaLane: number,
  keyMode: 5 | 7,
): { notes: ChartNote[]; selected: Set<string> } {
  if (selected.size === 0) return { notes, selected };
  const moved: ChartNote[] = [];
  const rest: ChartNote[] = [];
  for (const n of notes) {
    if (!selected.has(noteKey(n))) {
      rest.push(n);
      continue;
    }
    const next: ChartNote = {
      ...n,
      time: roundTime(Math.max(0, n.time + deltaTime)),
      key: Math.max(1, Math.min(keyMode, n.key + deltaLane)),
    };
    moved.push(next);
  }
  const out = dedupeNotes([...rest, ...moved]);
  return { notes: out, selected: new Set(moved.map(noteKey)) };
}

/**
 * 복사한 노트를 붙여넣는다.
 * - 가장 이른 노트가 `atTime`에 오도록 통째로 평행이동(상대 리듬 보존)
 * - 레인은 클립보드 모양 그대로(범위를 넘으면 안쪽으로 밀어 넣음)
 * - 기존 노트와 (시각,레인)이 겹치면 붙여넣은 쪽을 버린다
 */
export function pasteNotes(
  notes: ChartNote[],
  clipboard: ChartNote[],
  atTime: number,
  keyMode: 5 | 7,
): { notes: ChartNote[]; selected: Set<string> } {
  if (clipboard.length === 0) return { notes, selected: new Set() };
  const base = Math.min(...clipboard.map((n) => n.time));
  const minKey = Math.min(...clipboard.map((n) => n.key));
  const maxKey = Math.max(...clipboard.map((n) => n.key));
  let keyShift = 0;
  if (maxKey > keyMode) keyShift = keyMode - maxKey;
  if (minKey + keyShift < 1) keyShift = 1 - minKey;

  const existing = new Set(notes.map(noteKey));
  const pasted: ChartNote[] = [];
  for (const n of clipboard) {
    const next: ChartNote = {
      ...n,
      time: roundTime(Math.max(0, atTime + (n.time - base))),
      key: Math.max(1, Math.min(keyMode, n.key + keyShift)),
    };
    if (existing.has(noteKey(next))) continue;
    existing.add(noteKey(next));
    pasted.push(next);
  }
  return { notes: dedupeNotes([...notes, ...pasted]), selected: new Set(pasted.map(noteKey)) };
}

/** 노트 시각을 격자/미세 스텝만큼 민다(←/→ 키). 격자 스텝이면 재스냅해 누적 오차를 없앤다 */
// ─────────────────────────────────────────────────────────────
// 🎵 마디(bar) 유틸 + 구간 복사/대체  (2026-11-08 종호님: "그리드하고 마디 번호 표기해서 마디째로
//    복사하고 삭제하고 이런게 모바일에서 좀 편했으면 좋겠네" · "마디 복사/선택")
//    4/4 고정 (3/4·6/8 곡이 들어오면 그때 박자표 선택 추가)
// ─────────────────────────────────────────────────────────────
export const BEATS_PER_BAR = 4;
/** 마디 길이(초) */
export const barSec = (bpm: number) => (60 / Math.max(1, bpm)) * BEATS_PER_BAR;
/** 마디 i 의 시작 시각(초) — i 는 0부터 */
export const barTime = (i: number, bpm: number, offset: number) => offset + i * barSec(bpm);
/** 시각 t 가 몇 번째 마디인지 (0부터) */
export const barIndexAt = (t: number, bpm: number, offset: number) =>
  Math.floor((t - offset) / barSec(bpm));

/** [t0,t1) 구간의 노트를 **상대시각(0 기준)** 으로 추출한다 (구간 복사용). */
/** 🎚 세그먼트 격자에서 시각 t 의 **마디 번호**(0-based) — 세그먼트 없으면 기존 단일 BPM 계산 */
export function segBarIndexAt(
  segs: { t: number; bpm: number; offset: number; bar0: number }[],
  t: number,
  fallbackBpm: number,
  fallbackOffset: number,
): number {
  if (!segs.length) return barIndexAt(t, fallbackBpm, fallbackOffset);
  const sorted = [...segs].sort((a, b) => a.t - b.t);
  let cur = sorted[0];
  for (const s of sorted) if (s.t <= t + 1e-9) cur = s;
  const barSec = (60 / Math.max(30, cur.bpm)) * 4;
  // ⚠️ 부동소수점: 경계(정확히 마디 시작)에서 floor 가 1 낮게 나온다(15→14 실측)
  return Math.round(cur.bar0 + Math.floor((t - cur.offset) / barSec + 1e-6));
}

/** 🎚 세그먼트 격자에서 마디 번호 n 의 **시작 시각** */
export function segBarTime(
  segs: { t: number; bpm: number; offset: number; bar0: number }[],
  n: number,
  fallbackBpm: number,
  fallbackOffset: number,
): number {
  if (!segs.length) return barTime(n, fallbackBpm, fallbackOffset);
  const sorted = [...segs].sort((a, b) => a.bar0 - b.bar0);
  let cur = sorted[0];
  for (const s of sorted) if (s.bar0 <= n) cur = s;
  const barSec = (60 / Math.max(30, cur.bpm)) * 4;
  return cur.offset + (n - cur.bar0) * barSec;
}

export function extractRange(notes: ChartNote[], t0: number, t1: number): ChartNote[] {
  return notes
    .filter((n) => n.time >= t0 - NOTE_EPS && n.time < t1 - NOTE_EPS)
    .map((n) => ({ ...n, time: roundTime(n.time - t0) }))
    .sort((a, b) => a.time - b.time);
}

/**
 * 🪞 좌우 대칭(미러) — 레인을 좌우 반전한다.
 *
 * ⚠️ **키는 1-based**(`1..L`)다 — `lane = key - 1` (GameEngine 이 `note.key - 1` 로 레인을 잡는다).
 *    DB 실측(2026-11-15 · 196곡 전부): `key_mode=5`, note.key ∈ **1..5**.
 *    → 미러는 **`L + 1 - key`** 여야 한다. (5키 1↔5·2↔4 / 7키 1↔7·2↔6·3↔5)
 *
 * 🚨 **2026-11-15 종호님 신고 버그 — "좌우반전 미러해서 붙여넣기 안됨"**
 *    예전 식은 **0-based 가정**인 `L - 1 - key` 였다 →
 *      · key=1 → 3 (한 칸 왼쪽으로 밀리고)
 *      · key=5 → **-1** (존재하지 않는 레인 → 노트가 사라지거나 침묵 불가)
 *    즉 미러가 "안 되는" 게 아니라 **레인이 한 칸씩 어긋나고 한 줄이 파괴**됐다.
 *    ⚠️ 예전에 이 함수로 붙여넣기한 구간이 남아 있으면 그 노트들은 어긋나 있으니 되돌리기(undo) 후 다시 붙여넣어라.
 */
export function mirrorNotes(notes: ChartNote[], lanes: number): ChartNote[] {
  const L = Math.max(1, lanes);
  return notes.map((n) => {
    const k = L + 1 - n.key;
    // 범위 밖(구버전·손상 데이터)은 레인 안으로 접어 넣어 노트를 잃지 않는다.
    return { ...n, key: Math.min(L, Math.max(1, k)) };
  });
}

/**
 * [t0,t1) 구간을 incoming(상대시각) 으로 **대체**한다 — 기존 노트 삭제 후 삽입.
 * ⚠️ 롱노트가 구간 밖으로 넘치면 구간 끝에서 **클립**한다(잘린 채로 남기지 않는다).
 */
export function replaceRange(
  notes: ChartNote[],
  t0: number,
  t1: number,
  incoming: ChartNote[],
  opts?: { mirror?: boolean; lanes?: number },
): ChartNote[] {
  const src = opts?.mirror ? mirrorNotes(incoming, opts.lanes ?? 5) : incoming;
  const kept = notes.filter((n) => !(n.time >= t0 - NOTE_EPS && n.time < t1 - NOTE_EPS));
  const span = Math.max(0, t1 - t0);
  const added: ChartNote[] = [];
  for (const n of src) {
    const t = roundTime(t0 + n.time);
    if (t < t0 - NOTE_EPS || t >= t1 - NOTE_EPS) continue;
    const o: ChartNote = { ...n, time: t };
    if (n.duration) {
      const d = Math.min(n.duration, span - (t - t0) - (t - t0 === 0 ? 0 : 0));
      if (d > 0.02) o.duration = roundTime(Math.min(d, span - (t - t0)));
      else delete o.duration;
    }
    added.push(o);
  }
  return sortNotes(dedupeNotes([...kept, ...added]));
}

export function nudgeTime(
  time: number,
  steps: number,
  bpm: number,
  offset: number,
  snapBeats: number,
  snapEnabled: boolean,
): number {
  const step = gridStep(bpm, snapBeats, snapEnabled);
  if (snapEnabled && bpm > 0) {
    const unit = (60 / bpm) * snapBeats;
    const idx = Math.round((time - offset) / unit) + steps;
    return roundTime(Math.max(0, offset + idx * unit));
  }
  return roundTime(Math.max(0, time + steps * step));
}