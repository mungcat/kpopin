/**
 * 🎧 아티스트 전곡 재생 큐 (2026-10-24 사용자 요청)
 *
 * 플레이리스트에서 아티스트를 고르고 **전곡 재생**을 누르면 그 아티스트의 곡을
 * 순서대로 이어서 플레이한다(리절트의 자동 넘김/다음 곡 버튼이 큐를 우선 소비).
 *
 * · sessionStorage 라서 **탭을 닫으면 사라진다**(세션 한정 큐).
 * · 큐가 비면 리절트는 기존처럼 랜덤 추천으로 폴백한다.
 * · 리절트의 '🔀 다른 곡' 셔플을 누르면 큐를 비워 언제든 탈출할 수 있다.
 */

const KEY = "bmstube_play_queue";

export interface PlayQueueItem {
  /** 커뮤니티 채보 id */
  id: string;
  videoId: string;
  title: string;
  artist: string;
}

interface PlayQueueState {
  /** 화면에 보여줄 이름(예: 아티스트명) */
  label: string;
  items: PlayQueueItem[];
  /** 다음에 재생할 위치 */
  index: number;
}

function read(): PlayQueueState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlayQueueState;
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    const index = Number.isFinite(parsed.index) ? parsed.index : 0;
    return { label: parsed.label || "", items: parsed.items, index };
  } catch {
    return null;
  }
}

function write(state: PlayQueueState | null): void {
  try {
    if (!state) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* noop */
  }
}

/** 큐 시작 — startIndex 는 '이미 재생 중인 곡 다음' 위치 */
export function setPlayQueue(label: string, items: PlayQueueItem[], startIndex = 0): void {
  if (items.length === 0) return;
  write({ label, items, index: Math.max(0, Math.min(startIndex, items.length)) });
}

/** 소비하지 않고 다음 곡만 본다 (리절트가 UP NEXT 를 미리 준비할 때) */
export function peekPlayQueueItem(): PlayQueueItem | null {
  const s = read();
  if (!s) return null;
  return s.items[s.index] ?? null;
}

/** 다음 곡을 소비한다 (실제로 그 곡을 시작할 때 호출) */
export function advancePlayQueue(): PlayQueueItem | null {
  const s = read();
  if (!s) return null;
  const item = s.items[s.index] ?? null;
  if (!item) return null;
  write({ ...s, index: s.index + 1 });
  return item;
}

/** 화면 표시용 상태 (없으면 null) */
export function playQueueInfo(): { label: string; remaining: number; total: number } | null {
  const s = read();
  if (!s) return null;
  const remaining = Math.max(0, s.items.length - s.index);
  if (remaining <= 0) return null;
  return { label: s.label, remaining, total: s.items.length };
}

export function clearPlayQueue(): void {
  write(null);
}
