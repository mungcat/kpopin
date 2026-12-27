import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore, type ChartNote } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { getLaneColors, SNAP_UNITS } from "../utils/chart";
import { useT } from "../i18n";
import {
  segBarTime,
  noteKey,
  dedupeNotes,
  gridStep,
  snapEditTime,
  notesInRect,
  moveNotes,
  pasteNotes,
  nudgeTime,
  roundTime,
} from "../utils/noteEdit";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { resetSessionStats } from "../utils/autoNext";

interface TimelineEditorProps {
  playerRef: React.MutableRefObject<YouTubePlayer | null>;
}

/** 노트 블럭 높이(px) · 클릭 판정 여유(px) */
const NOTE_H = 14;
const HIT_PAD = 6;
/** 재생선이 놓이는 세로 위치 비율 (아래 20%는 '미래' 여백) */
const PLAY_RATIO = 0.8;
const ZOOM_MIN = 40;
const ZOOM_MAX = 3000;
const HISTORY_MAX = 60;
/** 드래그로 인정하는 최소 이동 거리(px) */
const DRAG_SLOP = 3;

/**
 * 복사/잘라내기 버퍼 — 컴포넌트가 언마운트(편집↔녹음 모드 전환)돼도 유지한다.
 */
let EDIT_CLIPBOARD: ChartNote[] = [];

type MenuKind = "note" | "canvas";

interface MenuState {
  kind: MenuKind;
  /** 컨테이너 기준 좌표 */
  x: number;
  y: number;
  /** 캔버스 메뉴: 클릭한 시각(초)과 레인(1-based) */
  time: number;
  lane: number;
}

interface DragState {
  kind: "marquee" | "move" | "tap";
  pointerId: number;
  pointerType: string;
  startClientX: number;
  startClientY: number;
  /** pointerdown 시점의 시각(초) · 레인(1-based) */
  startT: number;
  startLane: number;
  /** 이동 기준 스냅샷과 선택(드래그 중에는 스토어를 건드리지 않는다) */
  basis: ChartNote[];
  selStart: Set<string>;
  started: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * 🎛 매뉴얼 편집 타임라인 (PC 우선 전면 개편, 2026-09)
 *
 * 기존(좌클릭=추가·우클릭=삭제·휠=±0.05초 이동)을 전면 교체했다.
 * - 좌클릭 = **선택**, 빈칸 드래그 = **멀티 선택(마퀴)**, 노트 드래그 = 시간·레인 이동
 * - 빈칸/노트 **우클릭 = 컨텍스트 메뉴**, 빈칸 **더블클릭 = 노트 추가**
 * - 단축키: SPACE 재생/정지 · Del 삭제 · Ctrl+C/X/V · Ctrl+Z/Shift+Z · ←/→ 1격자 · Shift+←/→ 1박 · ↑/↓ 레인 · Esc 해제
 * - 휠 = 격자 한 칸씩 이동(Shift=10ms 미세) · **Ctrl+휠 = 확대/축소**
 * - 스냅 = Free | 1/4 | 1/8 | 1/16 (설정 스토어와 **같은 값 공유** — 녹음 스냅과 어긋나지 않는다)
 *
 * ⚠️ 성능: 스토어를 구독하면 currentTime 60fps 갱신마다 React가 리렌더된다(NoteCanvas와 같은 함정).
 *    그래서 그리기(격자·노트·마퀴·재생선)는 **자체 rAF 루프 + canvas**, 스토어는 `getState()`로만 읽는다.
 *    React 상태는 툴바/컨텍스트 메뉴/선택 개수 같은 저빈도 값만 담당한다.
 */
export default function TimelineEditor({ playerRef }: TimelineEditorProps) {
  const t = useT();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const zoomRef = useRef(200);

  const { bpm, startOffset, keyMode, editorMode, mode } = useGameStore(
    useShallow((s) => ({
      bpm: s.bpm,
      startOffset: s.startOffset,
      keyMode: s.keyMode,
      editorMode: s.editorMode,
      mode: s.mode,
    })),
  );
  const { snapEnabled, snapBeats, scrollSpeed, editKeyInput, setSnapEnabled, setSnapBeats, setEditKeyInput } =
    useConfigStore(
      useShallow((s) => ({
        snapEnabled: s.snapEnabled,
        snapBeats: s.snapBeats,
        scrollSpeed: s.scrollSpeed,
        editKeyInput: s.editKeyInput,
        setSnapEnabled: s.setSnapEnabled,
        setSnapBeats: s.setSnapBeats,
        setEditKeyInput: s.setEditKeyInput,
      })),
    );

  const [zoom, setZoom] = useState(() => 200 * scrollSpeed);
  const [selCount, setSelCount] = useState(0);
  // ↩️ 되돌리기 스택은 **store 로 승격**(2026-11-08) — 에디터의 구간 복사/삭제/붙여넣기와
  //    타임라인 편집(마퀴 이동·삭제 등)이 **같은 스택**을 공유한다.
  const histUndoLen = useGameStore((s) => s.histUndo.length);
  const histRedoLen = useGameStore((s) => s.histRedo.length);
  const hist = { undo: histUndoLen, redo: histRedoLen };
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const selRef = useRef<Set<string>>(new Set());

  const previewRef = useRef<ChartNote[] | null>(null);
  const pendingSelRef = useRef<Set<string> | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const marqueeRef = useRef<{ t0: number; lane0: number; t1: number; lane1: number } | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  // 콜백 안에서 최신값을 쓰기 위한 미러(스토어 구독과 별개로 stale closure 방지)
  const bpmRef = useRef(bpm);
  const offsetRef = useRef(startOffset);
  const keyModeRef = useRef(keyMode);
  bpmRef.current = bpm;
  offsetRef.current = startOffset;
  keyModeRef.current = keyMode;
  zoomRef.current = zoom;

  const toast = useCallback((msg: string) => {
    setFlash(msg);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlash(null), 2200);
  }, []);

  // ── 좌표 변환 ────────────────────────────────────────────────
  const geom = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const playH = rect.height * PLAY_RATIO;
    const pps = zoomRef.current;
    const ct = useGameStore.getState().currentTime;
    return {
      rect,
      W: rect.width,
      H: rect.height,
      playH,
      laneW: rect.width / keyModeRef.current,
      yOf: (t: number) => playH - (t - ct) * pps,
      tOf: (y: number) => ct - (y - playH) / pps,
    };
  }, []);

  const snapT = useCallback((t: number) => {
    const cf = useConfigStore.getState();
    return snapEditTime(t, bpmRef.current, offsetRef.current, cf.snapBeats, cf.snapEnabled);
  }, []);

  const gridStepNow = useCallback(() => {
    const cf = useConfigStore.getState();
    return gridStep(bpmRef.current, cf.snapBeats, cf.snapEnabled);
  }, []);

  // ── 선택 ────────────────────────────────────────────────────
  const setSelection = useCallback((s: Set<string>) => {
    selRef.current = s;
    setSelCount(s.size);
  }, []);

  const selectedNotes = useCallback(() => {
    const sel = selRef.current;
    return useGameStore.getState().recordedNotes.filter((n) => sel.has(noteKey(n)));
  }, []);

  /// 🎯 **마디 구간 노트 일괄 선택** (2026-11-08 종호님: *"마디 선택한다고해도 노트선택하는
  /// 기능이 없으니 … 마디내에 있는 노트 일괄 선택하는 기능을 만들어주던지"*)
  /// 구간(🅰~🅱) 패널의 버튼이 `beat:selBars` 창 이벤트를 쏘면 그 안의 노트를 전부 잡아준다.
  /// → 이후 툴바의 ▲▼(1격자 시프트)·삭제·복사가 그대로 먹는다.
  useEffect(() => {
    const onPick = (e: Event) => {
      const det = (e as CustomEvent).detail as { a: number; b: number } | undefined;
      const g = useGameStore.getState();
      const bars = det ?? g.selBars;
      if (!bars) return;
      const i = Math.min(bars.a, bars.b);
      const j = Math.max(bars.a, bars.b);
      const segs = g.gridSegments ?? [];
      const t0 = segBarTime(segs, i, g.bpm, g.startOffset);
      const t1 = segBarTime(segs, j + 1, g.bpm, g.startOffset);
      const inRange = g.recordedNotes.filter((n) => n.time >= t0 - 1e-6 && n.time < t1 - 1e-6);
      setSelection(new Set(inRange.map((n) => noteKey(n))));
    };
    window.addEventListener("beat:selBars", onPick as EventListener);
    return () => window.removeEventListener("beat:selBars", onPick as EventListener);
  }, [setSelection]);

  // ── 히스토리(되돌리기) ──────────────────────────────────────
  const commit = useCallback((next: ChartNote[], opts?: { before?: ChartNote[]; label?: string }) => {
    const before = opts?.before ?? useGameStore.getState().recordedNotes;
    const st = useGameStore.getState();
    st.pushHist(before);
    st.applyNotes(dedupeNotes(next));
    if (opts?.label) toast(opts.label);
  }, [toast]);

  const undo = useCallback(() => {
    if (!useGameStore.getState().undoNotes()) return;
    setSelection(new Set());
    toast(t("되돌렸어요"));
  }, [setSelection, toast]);

  const redo = useCallback(() => {
    if (!useGameStore.getState().redoNotes()) return;
    setSelection(new Set());
    toast(t("재실행했어요"));
  }, [setSelection, toast]);

  // ── 편집 동작 ───────────────────────────────────────────────
  const addNoteAt = useCallback(
    (lane1: number, time: number) => {
      const notes = useGameStore.getState().recordedNotes;
      const snapped = snapT(time);
      const next: ChartNote = { time: snapped, key: clamp(lane1, 1, keyModeRef.current) };
      if (notes.some((n) => noteKey(n) === noteKey(next))) {
        toast(t("이미 그 자리에 노트가 있어요"));
        return;
      }
      commit([...notes, next], { label: t("노트 추가 · {s}s", { s: snapped.toFixed(3) }) });
      setSelection(new Set([noteKey(next)]));
    },
    [commit, setSelection, snapT, toast],
  );

  const deleteSelection = useCallback(() => {
    const notes = useGameStore.getState().recordedNotes;
    const sel = selRef.current;
    if (sel.size === 0) return;
    const next = notes.filter((n) => !sel.has(noteKey(n)));
    commit(next, { label: t("노트 {n}개 삭제", { n: sel.size }) });
    setSelection(new Set());
  }, [commit, setSelection]);

  const copySelection = useCallback(
    (cut = false) => {
      const picked = selectedNotes();
      if (picked.length === 0) return;
      EDIT_CLIPBOARD = picked.map((n) => ({ ...n }));
      if (cut) deleteSelection();
      else toast(t("노트 {n}개 복사", { n: picked.length }));
    },
    [deleteSelection, selectedNotes, toast],
  );

  const pasteAtPlayhead = useCallback(() => {
    if (EDIT_CLIPBOARD.length === 0) {
      toast(t("복사한 노트가 없어요 (Ctrl+C)"));
      return;
    }
    const g = useGameStore.getState();
    const at = snapT(g.currentTime);
    const res = pasteNotes(g.recordedNotes, EDIT_CLIPBOARD, at, keyModeRef.current);
    if (res.selected.size === 0) {
      toast(t("붙여넣을 자리가 비어있지 않아요"));
      return;
    }
    commit(res.notes, { label: t("노트 {n}개 붙여넣기", { n: res.selected.size }) });
    setSelection(res.selected);
  }, [commit, setSelection, snapT, toast]);

  const selectAll = useCallback(() => {
    setSelection(new Set(useGameStore.getState().recordedNotes.map(noteKey)));
  }, [setSelection]);

  /** 선택 노트를 격자 단위로 이동 (timeSteps: 격자 칸 수, lanes: 레인 이동)
   *  🎵 마디 구간(🅰~🅱)만 골라져 있으면 **그 구간 노트 전체**를 대상으로 삼는다
   *  (2026-11-08 종호님: *"구간 시프트인데 … 선택한 객체 컨트롤하는 패널에 이 기능이 생겨서 안되고"*) */
  const nudgeSelection = useCallback(
    (timeSteps: number, lanes: number) => {
      const g = useGameStore.getState();
      const cf = useConfigStore.getState();
      let sel = selRef.current;
      if (sel.size === 0 && g.selBars) {
        const i = Math.min(g.selBars.a, g.selBars.b);
        const j = Math.max(g.selBars.a, g.selBars.b);
        const t0 = segBarTime(g.gridSegments ?? [], i, g.bpm, g.startOffset);
        const t1 = segBarTime(g.gridSegments ?? [], j + 1, g.bpm, g.startOffset);
        const inRange = g.recordedNotes.filter((n) => n.time >= t0 - 1e-6 && n.time < t1 - 1e-6);
        if (inRange.length) sel = new Set(inRange.map((n) => noteKey(n)));
      }
      if (sel.size === 0) return;
      const picked = g.recordedNotes.filter((n) => sel.has(noteKey(n)));
      if (picked.length === 0) return;
      let dTime = 0;
      if (timeSteps !== 0) {
        const ref = picked.reduce((a, b) => (a.time <= b.time ? a : b));
        dTime =
          nudgeTime(ref.time, timeSteps, g.bpm, g.startOffset, cf.snapBeats, cf.snapEnabled) - ref.time;
      }
      const before = g.recordedNotes;
      const res = moveNotes(before, sel, dTime, lanes, g.keyMode);
      commit(res.notes, { before });
      setSelection(res.selected);
    },
    [commit, selectedNotes, setSelection],
  );

  /** 선택 노트의 롱노트 길이 조절 */
  const adjustDuration = useCallback(
    (delta: number | "clear") => {
      const g = useGameStore.getState();
      const sel = selRef.current;
      if (sel.size === 0) return;
      const step = gridStepNow();
      const before = g.recordedNotes;
      const next = before.map((n) => {
        if (!sel.has(noteKey(n))) return n;
        if (delta === "clear") return { ...n, duration: undefined };
        const cur = n.duration ?? 0;
        return { ...n, duration: roundTime(Math.max(step, cur + delta)) };
      });
      commit(next, { before, label: delta === "clear" ? t("일반 노트로") : t("길이 조절") });
    },
    [commit, gridStepNow],
  );

  // ── 재생/정지 · 이동 ────────────────────────────────────────
  const seekTo = useCallback((t: number) => {
    const v = Math.max(0, roundTime(t));
    useGameStore.getState().setCurrentTime(v);
    try {
      playerRef.current?.seekTo(v, true);
    } catch {
      /* noop */
    }
  }, [playerRef]);

  const togglePlay = useCallback(async () => {
    const p = playerRef.current;
    if (!p) return;
    try {
      const s = await p.getPlayerState();
      if (s === 1) await p.pauseVideo();
      else await p.playVideo();
    } catch {
      /* noop */
    }
  }, [playerRef]);

  /* 🎚 우측 세로 시간 스크럽바 (2026-11-08 종호님: *"오른쪽에 새로로 스크롤바 만들어서 시간 이동을
     편하게 하면 어떨까? 위아래 슬라이더가 셀렉트 드래그랑 충돌 안 나게 영역으로 구분하던"*)
     - 곡 전체(위=0:00, 아래=끝)를 세로로 매핑 → 드래그로 크게 이동, 미세 조정은 핵심 바 ±1초
     - 전용 영역(폭 36px) + touch-action:none + 포인터 캡처 + stopPropagation → 노트 편집과 물리적으로 분리 */
  const scrubHandleRef = useRef<HTMLDivElement>(null);
  const scrubDragRef = useRef(false);

  /** 곡 끝 시각(마지막 노트 + 여유 2초, 최소 30초) */
  const scrubEnd = useCallback(() => {
    let end = 0;
    for (const n of useGameStore.getState().recordedNotes) {
      end = Math.max(end, n.time + (n.duration ?? 0));
    }
    return Math.max(end + 2, 30);
  }, []);

  /** 스트립의 클릭/드래그 지점 → 시각 */
  /** 🎚 드래그 중엔 **화면(스토어)만** 갱신하고, 손을 뗄 때 플레이어 seek 1회 → 끈적임 제거
      (2026-11-08 종호님: *"슬라이드는 좀 끈키는거같고 스케일 바뀌어도 동작은 하는듯"*) */
  const scrubLastRef = useRef(0);
  const seekFromScrub = useCallback(
    (clientY: number, el: HTMLElement, commit: boolean) => {
      const r = el.getBoundingClientRect();
      if (r.height <= 0) return;
      // ⬆️ 캔버스는 시간이 **아래→위**로 흐른다 → 스크럽바도 같은 방향으로 맞춘다
      //    (2026-11-08 종호님: *"위아래가 반대여, 밑에서부터 위로 진행하는데 스크롤은 위부터인듯"*)
      const ratio = 1 - Math.max(0, Math.min(1, (clientY - r.top) / r.height));
      const v = Math.max(0, roundTime(ratio * scrubEnd()));
      scrubLastRef.current = v;
      if (commit) seekTo(v);
      else useGameStore.getState().setCurrentTime(v);   // 미리보기 — 플레이어는 건드리지 않음
    },
    [seekTo, scrubEnd],
  );

  const onScrubDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      scrubDragRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      seekFromScrub(e.clientY, e.currentTarget, false);
    },
    [seekFromScrub],
  );
  const onScrubMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!scrubDragRef.current) return;
      e.stopPropagation();
      seekFromScrub(e.clientY, e.currentTarget, false);
    },
    [seekFromScrub],
  );
  const onScrubUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (scrubDragRef.current) seekFromScrub(e.clientY, e.currentTarget, true);   // 확정 seek
      scrubDragRef.current = false;
      e.stopPropagation();
    },
    [seekFromScrub],
  );

  // ── 그리기(rAF + canvas) ────────────────────────────────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const g = useGameStore.getState();
    const cf = useConfigStore.getState();
    const notes = previewRef.current ?? g.recordedNotes;
    const LANES = g.keyMode;
    const colors = getLaneColors(LANES);
    const W = canvas.width;
    const H = canvas.height;
    const laneW = W / LANES;
    const playH = H * PLAY_RATIO;
    const pps = zoomRef.current;
    const yOf = (t: number) => playH - (t - g.currentTime) * pps;
    const tOf = (y: number) => g.currentTime - (y - playH) / pps;

    // 🎚 스크럽바 핸들 위치 갱신 — 곡 전체 대비 현재 위치(%)를 DOM 직접 (리렌더 0)
    if (scrubHandleRef.current) {
      let _mx = 0;
      for (const _n of notes) _mx = Math.max(_mx, _n.time + (_n.duration ?? 0));
      const _end = Math.max(_mx + 2, 30);
      const _pct = (1 - Math.max(0, Math.min(1, g.currentTime / _end))) * 100;
      scrubHandleRef.current.style.top = `${_pct}%`;   // 시작=아래, 끝=위 (캔버스와 동일)
    }

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(6, 6, 18, 0.72)";
    ctx.fillRect(0, 0, W, H);

    // 레인
    for (let i = 0; i < LANES; i++) {
      const x = i * laneW;
      ctx.fillStyle = i % 2 === 0 ? "rgba(12, 12, 32, 0.55)" : "rgba(18, 18, 44, 0.55)";
      ctx.fillRect(x, 0, laneW - 1, H);
      if (i > 0) {
        ctx.strokeStyle = "rgba(120, 110, 190, 0.18)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
    }

    // 격자 — 🎯 마디선·마디번호는 **스냅이 꺼져(Free) 있어도 항상** 표시한다.
    //    2026-11-08 종호님 재지적: *"그리드 여전히 안보이는게"* → 옅은 선만으로는 안 보였으므로
    //    ① **마디 얼룩(zebra)** ② 굵고 밝은 마디선 ③ 밝은 마디번호 로 확실히 보이게 강화.
    // 🎚 **격자 세그먼트**(2026-11-08 종호님: *"30초마다 bpm잡고 역산해서 해당 구간을 자동으로 찾아야겟지"*)
    //    — 곡이 템포/위상을 바꾸는 지점부터는 그 구간의 BPM·앵커로 격자를 **다시 그린다**.
    //    (세그먼트가 없으면 아래 기존 단일-BPM 격자가 그대로 동작한다)
    const _segs = g.gridSegments;
    if (g.bpm > 0 && _segs && _segs.length) {
      const gridBeatsCfg = cf.snapEnabled && cf.snapBeats > 0 ? cf.snapBeats : 1;
      const tTop = tOf(0);
      const tBottom = tOf(H);
      let prevPlanEnd = Math.min(tTop, tBottom);
      for (let _si = 0; _si < _segs.length; _si++) {
        const pl = _segs[_si];
        const plEnd = _si + 1 < _segs.length ? _segs[_si + 1].t : 1e9;
        const beatSec = 60 / Math.max(30, pl.bpm);
        const barSec = beatSec * 4;
        const step = beatSec * gridBeatsCfg;
        const viewLo = Math.min(tTop, tBottom);
        const viewHi = Math.max(tTop, tBottom);
        const lo = Math.max(pl.t, viewLo);
        const hi = Math.min(plEnd, viewHi);
        if (hi <= lo) continue;
        // ① 마디 얼룩 — 세그먼트마다 마디번호(bar0) 기준으로 교차
        const bLo = Math.floor((lo - pl.offset) / barSec);
        const bHi = Math.ceil((hi - pl.offset) / barSec);
        const yLo = yOf(hi);
        const yHi = yOf(lo);
        for (let b = bLo; b <= bHi; b++) {
          const bt0 = pl.offset + b * barSec;
          if (bt0 + barSec <= lo || bt0 >= hi) continue;
          if ((b + (pl.bar0 ?? 0)) % 2 !== 0) continue;
          const yA = yOf(bt0);
          const yB = yOf(bt0 + barSec);
          const ya = Math.max(Math.min(yA, yB), yLo);
          const yb = Math.min(Math.max(yA, yB), yHi);
          if (yb > ya) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
            ctx.fillRect(0, ya, W, yb - ya);
          }
        }
        // ② 격자선 + 마디번호(전역 번호 이어짐)
        const iLo = Math.floor((lo - pl.offset) / step);
        const iHi = Math.ceil((hi - pl.offset) / step);
        for (let i = iLo; i <= iHi; i++) {
          const tt = pl.offset + i * step;
          if (tt < 0 || tt < lo || tt > hi) continue;
          const y = yOf(tt);
          const beats = i * gridBeatsCfg;
          const barIdx = Math.floor(beats / 4) + (pl.bar0 ?? 0);
          const isBar4 = Math.abs(barIdx % 4) === 0;
          const isMeasure = Math.abs(beats % 4) < 1e-6;
          const isBeat = Math.abs(beats % 1) < 1e-6;
          ctx.strokeStyle = isBar4
            ? "rgba(255, 225, 255, 0.75)"
            : isMeasure
              ? "rgba(255, 255, 255, 0.55)"
              : isBeat
                ? "rgba(255, 255, 255, 0.22)"
                : "rgba(255, 255, 255, 0.09)";
          ctx.lineWidth = isBar4 ? 2.6 : isMeasure ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
          ctx.stroke();
          if (isMeasure) {
            ctx.fillStyle = isBar4 ? "rgba(255, 235, 255, 0.95)" : "rgba(255, 255, 255, 0.62)";
            ctx.font = isBar4 ? "bold 12px monospace" : "11px monospace";
            ctx.fillText(`M${barIdx + 1}`, 4, y - 3);
          }
        }
        prevPlanEnd = plEnd;
      }
    }

    if (g.bpm > 0 && !(_segs && _segs.length)) {
      const beatSec = 60 / g.bpm;
      const barSec = beatSec * 4;
      const gridBeats = cf.snapEnabled && cf.snapBeats > 0 ? cf.snapBeats : 1;
      const step = beatSec * gridBeats;
      const tTop = tOf(0);
      const tBottom = tOf(H);
      // ⚠️⚠️ **좌표 주의** — 이 캔버스는 시간이 **위→아래로 감소**한다(tOf(0) > tOf(H)).
      //   그래서 인덱스 범위도 뒤집혀 나오는데, 예전 코드는 `for (i = iFrom; i <= iTo; i++)` 라
      //   **루프가 한 번도 실행되지 않아 격자가 아예 안 그려졌다**(종호님: "그리드가 안 보인다"의 진짜 원인).
      //   → 항상 min/max 로 정렬해 그린다.
      const bFrom = Math.floor((tTop - g.startOffset) / barSec);
      const bTo = Math.ceil((tBottom - g.startOffset) / barSec);
      const bLo = Math.min(bFrom, bTo);
      const bHi = Math.max(bFrom, bTo);
      // ① 마디 얼룩(zebra) — 한 마디 걸러 옅게 칠해 마디 경계를 눈으로 확인
      for (let b = bLo; b <= bHi; b++) {
        if (b % 2 !== 0) continue;
        const yA = yOf(g.startOffset + b * barSec);
        const yB = yOf(g.startOffset + (b + 1) * barSec);
        ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
        ctx.fillRect(0, Math.min(yA, yB), W, Math.abs(yB - yA));
      }
      // 🔵 **마디 선택 구간 강조** — 구간(🅰~🅱)을 캔버스에서 눈으로 확인 (2026-11-08 종호님:
      //    *"선택 상태에서 복사/선택할수 있고"*) — zebra 위에 옅게 덮고 테두리를 그린다.
      const _sb = g.selBars;
      if (_sb) {
        const _yA = yOf(g.startOffset + Math.min(_sb.a, _sb.b) * barSec);
        const _yB = yOf(g.startOffset + (Math.max(_sb.a, _sb.b) + 1) * barSec);
        const _yT = Math.min(_yA, _yB);
        const _yB2 = Math.max(_yA, _yB);
        ctx.fillStyle = "rgba(56, 189, 248, 0.17)";
        ctx.fillRect(0, _yT, W, _yB2 - _yT);
        ctx.strokeStyle = "rgba(125, 211, 252, 0.9)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, _yT + 1, W - 2, Math.max(1, _yB2 - _yT - 2));
      }
      // ② 격자선 + 마디 번호
      const iFrom = Math.floor((tTop - g.startOffset) / step);
      const iTo = Math.ceil((tBottom - g.startOffset) / step);
      const iLo = Math.min(iFrom, iTo);
      const iHi = Math.max(iFrom, iTo);
      for (let i = iLo; i <= iHi; i++) {
        const t = g.startOffset + i * step;
        if (t < 0) continue;
        const y = yOf(t);
        const beats = i * gridBeats;
        const isBar4 = Math.abs(beats % 16) < 1e-6;      // 4마디마다 강조
        const isMeasure = Math.abs(beats % 4) < 1e-6;    // 마디 첫 박
        const isBeat = Math.abs(beats % 1) < 1e-6;
        ctx.strokeStyle = isBar4
          ? "rgba(255, 225, 255, 0.75)"
          : isMeasure
            ? "rgba(255, 255, 255, 0.55)"
            : isBeat
              ? "rgba(255, 255, 255, 0.22)"
              : "rgba(255, 255, 255, 0.09)";
        ctx.lineWidth = isBar4 ? 2.6 : isMeasure ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
        if (isMeasure) {
          ctx.fillStyle = isBar4 ? "rgba(255, 235, 255, 0.95)" : "rgba(255, 255, 255, 0.62)";
          ctx.font = isBar4 ? "bold 12px monospace" : "11px monospace";
          ctx.fillText(`M${Math.round(beats / 4) + 1}`, 4, y - 3);
        }
      }
    }

    // 노트 (선택 강조 + 롱노트 길이 바)
    const sel = selRef.current;
    for (const n of notes) {
      const y = yOf(n.time);
      const x = (n.key - 1) * laneW;
      const color = colors[n.key - 1] ?? "#ffffff";
      const isSel = sel.has(noteKey(n));
      if (n.duration && n.duration > 0) {
        const yEnd = yOf(n.time + n.duration);
        if (yEnd < H + 80 && y > -80) {
          ctx.fillStyle = color + "55";
          ctx.fillRect(x + laneW * 0.22, yEnd, laneW * 0.56, Math.max(2, y - yEnd));
        }
      }
      if (y < -NOTE_H || y > H + NOTE_H) continue;
      ctx.fillStyle = isSel ? "#ffffff" : color;
      ctx.beginPath();
      ctx.roundRect(x + 2, y - NOTE_H / 2, laneW - 4, NOTE_H, 4);
      ctx.fill();
      if (isSel) {
        ctx.strokeStyle = "#ff5fa2";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x + 1, y - NOTE_H / 2 - 1, laneW - 2, NOTE_H + 2, 5);
        ctx.stroke();
      }
    }

    // 마퀴 선택 사각형
    const m = marqueeRef.current;
    if (m) {
      const yTop = yOf(Math.max(m.t0, m.t1));
      const yBot = yOf(Math.min(m.t0, m.t1));
      const lMin = Math.min(m.lane0, m.lane1) - 1;
      const lMax = Math.max(m.lane0, m.lane1);
      const x0 = lMin * laneW;
      const w = (lMax - lMin) * laneW;
      ctx.fillStyle = "rgba(255, 95, 162, 0.13)";
      ctx.fillRect(x0, yTop, w, yBot - yTop);
      ctx.strokeStyle = "rgba(255, 95, 162, 0.65)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, yTop, w, yBot - yTop);
    }

    // 재생선 — 🎚 **우측 세로 스크럽바(36px) 앞에서 끊는다** (2026-11-08 종호님:
    //    *"맨오른쪽 라인이 스크롤바하고 중복되는것도 좀 불편함"* → 재생선이 스크럽바 밑으로
    //    들어가 스크럽 손잡이와 겹쳐 보였다)
    const SCRUB_W = 40;   // 스크럽바 36px + 여백
    ctx.strokeStyle = "rgba(255, 95, 162, 0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, playH);
    ctx.lineTo(Math.max(0, W - SCRUB_W), playH);
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
    ctx.font = "11px monospace";
    ctx.fillText(`${g.currentTime.toFixed(3)}s`, 6, playH - 5);

    // 상태 요약
    ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
    ctx.font = "10px monospace";
    const snapLabel = cf.snapEnabled ? `1/${Math.round(1 / cf.snapBeats)}` : "Free";
    ctx.fillText(`${g.bpm} BPM · ${snapLabel} · ${t("{n}노트", { n: notes.length })}`, W - 208, H - 8);

    rafRef.current = requestAnimationFrame(draw);
  }, [t]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = wrapRef.current;
    if (!canvas || !container) return;
    const resize = () => {
      canvas.width = Math.max(1, Math.floor(container.clientWidth));
      canvas.height = Math.max(1, Math.floor(container.clientHeight));
      draw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    rafRef.current = requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, [draw]);

  // ── 마우스 휠: 격자 이동 / Shift 미세 / Ctrl 확대 ────────────
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const next = clamp(zoomRef.current * Math.exp(-e.deltaY * 0.0015), ZOOM_MIN, ZOOM_MAX);
        zoomRef.current = next;
        setZoom(next);
        return;
      }
      const notches = e.deltaY / 100;
      const fine = e.shiftKey ? 0.01 : gridStepNow();
      seekTo(useGameStore.getState().currentTime + notches * fine);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [gridStepNow, seekTo]);

  // ── 단축키 ──────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useGameStore.getState();
      if (s.mode !== "editor" || s.editorMode !== "edit") return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;
      // 1박 = 몇 격자?
      const stepsPerBeat = Math.max(1, Math.round(1 / (useConfigStore.getState().snapBeats || 0.5)));

      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };

      if (e.code === "Space") {
        stop();
        void togglePlay();
        return;
      }
      if (e.code === "Enter" || e.code === "KeyP") {
        stop();
        void togglePlay();
        return;
      }
      if (e.code === "Escape") {
        stop();
        setMenu(null);
        setSelection(new Set());
        return;
      }
      if (e.code === "Delete" || e.code === "Backspace") {
        stop();
        deleteSelection();
        return;
      }
      if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
        stop();
        const dir = e.code === "ArrowRight" ? 1 : -1;
        nudgeSelection(dir * (shift ? stepsPerBeat : 1), 0);
        return;
      }
      if (e.code === "ArrowUp" || e.code === "ArrowDown") {
        stop();
        nudgeSelection(0, e.code === "ArrowUp" ? 1 : -1);
        return;
      }
      if (!mod) return;
      if (e.code === "KeyC") {
        stop();
        copySelection(false);
      } else if (e.code === "KeyX") {
        stop();
        copySelection(true);
      } else if (e.code === "KeyV") {
        stop();
        pasteAtPlayhead();
      } else if (e.code === "KeyA") {
        stop();
        selectAll();
      } else if (e.code === "KeyZ") {
        stop();
        if (shift) redo();
        else undo();
      } else if (e.code === "KeyY") {
        stop();
        redo();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    copySelection,
    deleteSelection,
    nudgeSelection,
    pasteAtPlayhead,
    redo,
    selectAll,
    setSelection,
    togglePlay,
    undo,
  ]);

  // ── 히트 테스트 ─────────────────────────────────────────────
  const hitTest = useCallback((
    notes: ChartNote[],
    laneW: number,
    yOf: (t: number) => number,
    x: number,
    y: number,
  ): ChartNote | null => {
    const laneIdx = Math.floor(x / laneW);
    let best: ChartNote | null = null;
    let bestDist = Infinity;
    for (const n of notes) {
      if (n.key - 1 !== laneIdx) continue;
      const yTop = yOf(n.time);
      const yBot = n.duration && n.duration > 0 ? yOf(n.time + n.duration) : yTop;
      const dist = y < yTop ? yTop - y : y > yBot ? y - yBot : 0;
      if (dist <= NOTE_H / 2 + HIT_PAD && dist < bestDist) {
        best = n;
        bestDist = dist;
      }
    }
    return best;
  }, []);

  // ── 포인터 인터랙션 ─────────────────────────────────────────
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button === 1) return; // 휠클릭은 무시
      setMenu(null);
      const g = geom();
      if (!g) return;
      const x = e.clientX - g.rect.left;
      const y = e.clientY - g.rect.top;
      const lane = clamp(Math.floor(x / g.laneW) + 1, 1, keyModeRef.current);
      const t = g.tOf(y);
      const notes = useGameStore.getState().recordedNotes;

      if (e.button === 2) {
        // 우클릭 — 빈칸이면 캔버스 메뉴, 노트면 노트 메뉴(선택도 같이 맞춰준다)
        e.preventDefault();
        const hit = hitTest(notes, g.laneW, g.yOf, x, y);
        if (hit) {
          const k = noteKey(hit);
          if (!selRef.current.has(k)) setSelection(new Set([k]));
          setMenu({
            kind: "note",
            x: clamp(e.clientX - g.rect.left, 4, Math.max(4, g.W - 210)),
            y: clamp(e.clientY - g.rect.top, 4, Math.max(4, g.H - 260)),
            time: hit.time,
            lane: hit.key,
          });
        } else {
          setMenu({
            kind: "canvas",
            x: clamp(e.clientX - g.rect.left, 4, Math.max(4, g.W - 210)),
            y: clamp(e.clientY - g.rect.top, 4, Math.max(4, g.H - 260)),
            time: snapT(t),
            lane,
          });
        }
        return;
      }

      const hit = hitTest(notes, g.laneW, g.yOf, x, y);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      const base: DragState = {
        kind: hit ? "move" : e.pointerType === "touch" ? "tap" : "marquee",
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startT: t,
        startLane: lane,
        basis: notes,
        selStart: new Set(selRef.current),
        started: false,
      };

      if (hit) {
        const k = noteKey(hit);
        if (additive) {
          const next = new Set(selRef.current);
          if (next.has(k)) next.delete(k);
          else next.add(k);
          setSelection(next);
          base.selStart = new Set(next);
        } else if (!selRef.current.has(k)) {
          const next = new Set([k]);
          setSelection(next);
          base.selStart = new Set(next);
        }
      } else if (!additive) {
        setSelection(new Set());
        base.selStart = new Set();
      }

      marqueeRef.current = null;
      dragRef.current = base;
      if (e.pointerType !== "touch") {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
      }
    },
    [geom, hitTest, setSelection, snapT],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const g = geom();
      if (!g) return;
      const moved =
        Math.abs(e.clientX - drag.startClientX) > DRAG_SLOP ||
        Math.abs(e.clientY - drag.startClientY) > DRAG_SLOP;
      if (!moved && !drag.started) return;
      drag.started = true;

      const x = e.clientX - g.rect.left;
      const y = e.clientY - g.rect.top;

      // 빈칸 드래그 → 마퀴 멀티 선택 (터치 tap은 드래그로 커지면 마퀴로 승격)
      if (drag.kind === "marquee" || drag.kind === "tap") {
        drag.kind = "marquee";
        const tNow = g.tOf(y);
        const laneNow = clamp(Math.floor(x / g.laneW) + 1, 1, keyModeRef.current);
        const rect = { t0: drag.startT, lane0: drag.startLane, t1: tNow, lane1: laneNow };
        marqueeRef.current = rect;
        const inside = notesInRect(drag.basis, rect);
        setSelection(
          e.shiftKey || e.ctrlKey || e.metaKey
            ? new Set([...drag.selStart, ...inside])
            : inside,
        );
        return;
      }

      if (drag.kind === "move") {
        const tNow = snapT(g.tOf(y));
        const laneNow = clamp(Math.floor(x / g.laneW) + 1, 1, keyModeRef.current);
        const dTime = tNow - snapT(drag.startT);
        const dLane = laneNow - drag.startLane;
        const res = moveNotes(drag.basis, drag.selStart, dTime, dLane, keyModeRef.current);
        previewRef.current = res.notes;
        pendingSelRef.current = res.selected;
      }
    },
    [geom, setSelection, snapT],
  );

  const endDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragRef.current = null;
      marqueeRef.current = null;

      if (drag.kind === "move") {
        const preview = previewRef.current;
        previewRef.current = null;
        const pending = pendingSelRef.current;
        pendingSelRef.current = null;
        if (!cancelled && preview) {
          const changed =
            preview.length !== drag.basis.length ||
            preview.some((n, i) => !drag.basis[i] || noteKey(n) !== noteKey(drag.basis[i]));
          if (changed) {
            commit(preview, { before: drag.basis, label: t("노트 이동") });
            if (pending) setSelection(pending);
          }
        }
        return;
      }

      if (drag.kind === "tap" && !drag.started && !cancelled) {
        // 터치: 빈칸을 그냥 톡 누르면 노트 추가(기존 모바일 동작 유지)
        addNoteAt(drag.startLane, drag.startT);
        return;
      }
      if (drag.kind === "marquee" && !drag.started && !cancelled && drag.pointerType === "touch") {
        addNoteAt(drag.startLane, drag.startT);
      }
    },
    [addNoteAt, commit, setSelection],
  );

  // 빈칸 더블클릭 = 노트 추가 (PC 기본 추가 제스처)
  const onDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const g = geom();
      if (!g) return;
      const x = e.clientX - g.rect.left;
      const y = e.clientY - g.rect.top;
      const notes = useGameStore.getState().recordedNotes;
      if (hitTest(notes, g.laneW, g.yOf, x, y)) return; // 노트 위 더블클릭은 무시
      addNoteAt(clamp(Math.floor(x / g.laneW) + 1, 1, keyModeRef.current), g.tOf(y));
    },
    [addNoteAt, geom, hitTest],
  );

  // ── 툴바 파생값 ─────────────────────────────────────────────
  const snapLabel = !snapEnabled ? "Free" : (SNAP_UNITS.find((u) => u.beats === snapBeats)?.label ?? "1/8");
  const sortedNotes = useGameStore((s) => s.recordedNotes);
  const sheetTotal = sortedNotes.length;
  const menuItems = useMemo(() => {
    if (!menu) return [];
    if (menu.kind === "note") {
      return [
        { label: t("삭제"), hint: "Del", run: deleteSelection },
        { label: t("복사"), hint: "Ctrl+C", run: () => copySelection(false) },
        { label: t("잘라내기"), hint: "Ctrl+X", run: () => copySelection(true) },
        { label: t("롱노트 길이 +1격자"), hint: "", run: () => adjustDuration(gridStepNow()) },
        { label: t("롱노트 길이 −1격자"), hint: "", run: () => adjustDuration(-gridStepNow()) },
        { label: t("일반 노트로(길이 0)"), hint: "", run: () => adjustDuration("clear") },
        {
          label: t("같은 레인 전체 선택"),
          hint: "",
          run: () => setSelection(new Set(sortedNotes.filter((n) => n.key === menu.lane).map(noteKey))),
        },
        { label: t("선택 해제"), hint: "Esc", run: () => setSelection(new Set()) },
      ];
    }
    return [
      { label: t("여기에 노트 추가"), hint: t("더블클릭"), run: () => addNoteAt(menu.lane, menu.time) },
      { label: t("붙여넣기(현재 재생 위치)"), hint: "Ctrl+V", run: pasteAtPlayhead },
      { label: t("전체 선택"), hint: "Ctrl+A", run: selectAll },
      { label: t("선택 해제"), hint: "Esc", run: () => setSelection(new Set()) },
      { label: t("— 스냅 —"), hint: "", run: () => {} },
      { label: t("{check}Free (스냅 없음)", { check: snapLabel === "Free" ? "✓ " : "" }), hint: "", run: () => setSnapEnabled(false) },
      ...SNAP_UNITS.map((u) => ({
        label: t("{check}{unit} 격자", { check: snapLabel === u.label ? "✓ " : "", unit: u.label }),
        hint: "",
        run: () => {
          setSnapEnabled(true);
          setSnapBeats(u.beats);
        },
      })),
      { label: t("재생 / 정지"), hint: "SPACE", run: () => void togglePlay() },
    ];
  }, [
    addNoteAt,
    adjustDuration,
    copySelection,
    deleteSelection,
    gridStepNow,
    menu,
    pasteAtPlayhead,
    selectAll,
    setSelection,
    setSnapBeats,
    setSnapEnabled,
    snapLabel,
    sortedNotes,
    t,
    togglePlay,
  ]);

  return (
    <div className="absolute inset-0 flex flex-col" ref={wrapRef}>
      {/* 툴바 */}
      <div className="flex flex-wrap items-center gap-2 bg-black/55 border-b border-white/10 px-2 py-1.5 text-[11px] text-white shrink-0">
        {/* 🔀 **스냅 = 그리드와 같은 의미 → 핵심 바(Free 1/4 1/8 1/16)로 통합**했다.
            (2026-11-08 종호님: *"스냅하고 그리드는 똑같은 의미인거같은데 프리를 만들어서 합쳐
             하나로, 유아이에 두개 표시할 필요가 있나"*) 아래 칩 그룹은 숨김 — 기능은 핵심 바에서 그대로. */}
        <div className="hidden">
          <button
            onClick={() => setSnapEnabled(false)}
            data-testid="snap-free"
            className={`px-2 py-0.5 font-bold transition-colors ${
              !snapEnabled ? "bg-pink-500/30 text-pink-100" : "text-white/45 hover:text-white/80"
            }`}
          >
            Free
          </button>
          {SNAP_UNITS.map((u) => (
            <button
              key={u.label}
              onClick={() => {
                setSnapEnabled(true);
                setSnapBeats(u.beats);
              }}
              data-testid={`snap-${u.label.replace("/", "-")}`}
              className={`px-2 py-0.5 font-bold transition-colors ${
                snapEnabled && snapBeats === u.beats
                  ? "bg-pink-500/30 text-pink-100"
                  : "text-white/45 hover:text-white/80"
              }`}
            >
              {u.label}
            </button>
          ))}
        </div>

        <div className="w-px h-4 bg-white/10" />
        <span className="text-white/40">{t("선택")}</span>
        <span data-testid="sel-count" className="font-bold text-pink-200">{selCount}</span>

        <button
          onClick={deleteSelection}
          disabled={selCount === 0}
          data-testid="btn-del"
          className="px-1.5 py-0.5 rounded border border-white/12 text-white/60 hover:text-red-300 disabled:opacity-30"
          title={t("선택 삭제 (Del)")}
        >
          {t("삭제")}
        </button>
        <button
          onClick={() => copySelection(false)}
          disabled={selCount === 0}
          className="px-1.5 py-0.5 rounded border border-white/12 text-white/60 hover:text-white disabled:opacity-30"
          title={t("선택 복사 (Ctrl+C)")}
        >
          {t("복사")}
        </button>
        <button
          onClick={pasteAtPlayhead}
          data-testid="btn-paste"
          className="px-1.5 py-0.5 rounded border border-white/12 text-white/60 hover:text-white"
          title={t("현재 재생 위치에 붙여넣기 (Ctrl+V)")}
        >
          {t("붙여넣기")}
        </button>

        {/* 🔀 **선택 구간 격자 시프트** (2026-11-08 종호님: *"선택된 마디에서 위아래 설정된
            그리드 8박이나 16박으로 전체 선택된 객체 시프트 시키는거 있으면 좋을듯"*)
            → 지금 그리드(1/4·1/8·1/16) **한 칸**만큼 선택된 노트 전체를 앞/뒤로 민다.
            (↑/↓ 레인 이동과 같은 함수 `nudgeSelection` — 시간축만 움직인다) */}
        <button
          onClick={() => nudgeSelection(1, 0)}
          disabled={selCount === 0 && !useGameStore.getState().selBars}
          data-testid="btn-shift-next"
          className="px-2.5 py-1 rounded border border-pink-400/35 bg-pink-500/12 text-pink-100 font-bold disabled:opacity-30 active:bg-pink-500/30"
          title={t("선택 구간을 1격자 늦게 (화면 위)")}
        >
          ▲
        </button>
        <button
          onClick={() => nudgeSelection(-1, 0)}
          disabled={selCount === 0 && !useGameStore.getState().selBars}
          data-testid="btn-shift-prev"
          className="px-2.5 py-1 rounded border border-pink-400/35 bg-pink-500/12 text-pink-100 font-bold disabled:opacity-30 active:bg-pink-500/30"
          title={t("선택 구간을 1격자 일찍 (화면 아래)")}
        >
          ▼
        </button>
        {/* 🎹 양옆 화살표 = 선택 노트 레인 이동 (2026-12-28, 5K/7K 공통) */}
        <button
          onClick={() => nudgeSelection(0, -1)}
          disabled={selCount === 0 && !useGameStore.getState().selBars}
          data-testid="btn-lane-left"
          className="px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/12 text-cyan-100 font-bold disabled:opacity-30 active:bg-cyan-500/30"
          title={t("선택 노트를 왼쪽 레인으로")}
          aria-label={t("선택 노트를 왼쪽 레인으로")}
        >
          ◀
        </button>
        <button
          onClick={() => nudgeSelection(0, 1)}
          disabled={selCount === 0 && !useGameStore.getState().selBars}
          data-testid="btn-lane-right"
          className="px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/12 text-cyan-100 font-bold disabled:opacity-30 active:bg-cyan-500/30"
          title={t("선택 노트를 오른쪽 레인으로")}
          aria-label={t("선택 노트를 오른쪽 레인으로")}
        >
          ▶
        </button>

        {/* 🎹 선택 상태에서 롱노트 길이 증감 (모바일에선 우클릭 메뉴가 없어 툴바로 노출) */}
        <div className="flex rounded-md overflow-hidden border border-white/12">
          <button
            onClick={() => adjustDuration(-gridStepNow())}
            disabled={selCount === 0}
            data-testid="btn-dur-minus"
            className="px-1.5 py-0.5 text-white/60 hover:text-pink-200 disabled:opacity-30"
            title={t("선택한 롱노트 길이 −1격자")}
          >
            {t("롱노트 −")}
          </button>
          <button
            onClick={() => adjustDuration(gridStepNow())}
            disabled={selCount === 0}
            data-testid="btn-dur-plus"
            className="px-1.5 py-0.5 text-white/60 hover:text-pink-200 disabled:opacity-30 border-l border-white/12"
            title={t("선택한 롱노트 길이 +1격자")}
          >
            {t("롱노트 ＋")}
          </button>
          <button
            onClick={() => adjustDuration("clear")}
            disabled={selCount === 0}
            data-testid="btn-dur-clear"
            className="px-1.5 py-0.5 text-white/45 hover:text-white disabled:opacity-30 border-l border-white/12"
            title={t("선택한 롱노트를 일반 노트로(길이 0)")}
          >
            {t("일반")}
          </button>
        </div>

        <button
          onClick={undo}
          disabled={hist.undo === 0}
          data-testid="btn-undo"
          className="px-1.5 py-0.5 rounded border border-white/12 text-white/60 hover:text-amber-200 disabled:opacity-30"
          title={t("되돌리기 (Ctrl+Z)")}
        >
          {t("↶ 되돌리기")}
        </button>
        <button
          onClick={redo}
          disabled={hist.redo === 0}
          className="px-1.5 py-0.5 rounded border border-white/12 text-white/60 hover:text-amber-200 disabled:opacity-30"
          title={t("재실행 (Ctrl+Shift+Z)")}
        >
          ↷
        </button>

        <label
          className="hidden lg:flex items-center gap-1 text-[10px] text-white/50 cursor-pointer select-none"
          title={t("레인 키(A S D · L ; ')로 현재 재생 위치에 노트 찍기 — SPACE는 재생/정지로 고정")}
        >
          <input
            type="checkbox"
            checked={editKeyInput}
            onChange={(e) => setEditKeyInput(e.target.checked)}
            data-testid="toggle-keyinput"
            className="accent-pink-400 w-3 h-3"
          />
          {t("⌨ 키로 찍기")}
        </label>

        <div className="hidden lg:block flex-1" />

        <div className="flex items-center gap-1">
          <button
            onClick={() => setZoom((z) => clamp(z * 0.8, ZOOM_MIN, ZOOM_MAX))}
            className="px-1.5 py-0.5 rounded border border-white/12 text-white/55 hover:text-white"
            title={t("축소 (Ctrl+휠)")}
          >
            −
          </button>
          <span className="text-white/35 font-mono text-[10px] w-12 text-center" data-testid="zoom-label">
            {Math.round(zoom)}px/s
          </span>
          <button
            onClick={() => setZoom((z) => clamp(z * 1.25, ZOOM_MIN, ZOOM_MAX))}
            className="px-1.5 py-0.5 rounded border border-white/12 text-white/55 hover:text-white"
            title={t("확대 (Ctrl+휠)")}
          >
            ＋
          </button>
          <button
            onClick={() => setZoom(clamp(200 * scrollSpeed, ZOOM_MIN, ZOOM_MAX))}
            className="px-1.5 py-0.5 rounded border border-white/12 text-white/55 hover:text-white"
            title={t("기본 배율")}
          >
            1:1
          </button>
        </div>

        {/* ▶︎/❚❚ 재생 — **툴바 맨 오른쪽**으로 이동 (2026-11-08 종호님:
            *"크기는 좋은데 위치가 우측으로 옮기라고, 지금 우측이 아닌"*) ml-auto 로 우측 끝 고정 */}
        {/* ▶︎ **테스트 플레이** — 편집 중인 채보를 **게임으로 바로 플레이** (2026-11-08 종호님:
            *"내가 테스트 버튼 추가해달라고한건 테스트 플레이 넘어가는거 말하는 거였음"*)
            왼쪽에 두고 라벨을 크게 — 에디터에서 바로 판정/감각을 확인한다. */}
        <button
          onClick={() => {
            const st = useGameStore.getState();
            if (!st.recordedNotes.length) {
              toast(t("노트 없음"));
              return;
            }
            resetSessionStats();
            st.setSelectedSongId(st.videoId);
            st.setChart([...st.recordedNotes].sort((a, b) => a.time - b.time));
            st.startTestPlay();
          }}
          data-testid="btn-test-play"
          className="shrink-0 mr-1 px-2.5 py-1.5 rounded-md border border-emerald-400/60 bg-emerald-500/25 text-emerald-100 text-[11px] font-bold leading-none active:bg-emerald-500/45 transition-colors"
          title={t("지금 편집 중인 채보로 게임 플레이(판정 확인)")}
        >
          test
        </button>

        <button
          onClick={() => void togglePlay()}
          data-testid="btn-play"
          className="shrink-0 px-3.5 py-1.5 rounded-lg border border-pink-400/40 bg-pink-500/25 text-white font-bold text-[15px] leading-none active:bg-pink-500/45 hover:border-pink-300/60 transition-colors"
          title={t("재생 / 정지 (SPACE)")}
        >
          ▶︎/❚❚
        </button>

        <span className="hidden xl:inline text-white/30">
          {t("좌클릭 선택 · 빈칸 드래그 멀티선택 · 노트 드래그 이동 · 우클릭 메뉴 · 더블클릭 추가 · Ctrl+휠 확대")}
        </span>
      </div>

      {/* 캔버스 + 오버레이 */}
      <div
        className="flex-1 relative min-h-0"
        style={{ touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, false)}
        onPointerCancel={(e) => endDrag(e, true)}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          data-testid="timeline-canvas"
          style={{ display: "block", width: "100%", height: "100%", background: "transparent" }}
        />

        {sheetTotal === 0 && (
          <p className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-white/25 text-xs pointer-events-none">
            {t("빈칸을 ")}<span className="text-white/50 font-bold">{t("더블클릭")}</span>{t("하면 노트가 추가돼요 · 우클릭은 세부 메뉴")}
          </p>
        )}

        {flash && (
          <div
            data-testid="timeline-flash"
            className="absolute left-1/2 top-3 -translate-x-1/2 bg-black/80 border border-pink-400/40 text-pink-100 text-[11px] font-semibold px-3 py-1 rounded-full pointer-events-none"
          >
            {flash}
          </div>
        )}

        {menu && (
          <div
            data-testid="timeline-menu"
            className="absolute z-40 w-[200px] max-h-[70%] overflow-y-auto bg-[#140a20]/97 border border-white/15 rounded-xl shadow-2xl p-1"
            style={{ left: menu.x, top: menu.y }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <p className="px-2 py-1 text-[9px] font-bold text-white/30 tracking-widest">
              {menu.kind === "note" ? "NOTE" : "TIMELINE"}
            </p>
            {menuItems.map((item, i) =>
              item.label.startsWith("—") ? (
                <p key={i} className="px-2 pt-2 pb-0.5 text-[9px] text-white/25">
                  {item.label.replace(/—/g, "").trim()}
                </p>
              ) : (
                <button
                  key={i}
                  onClick={() => {
                    setMenu(null);
                    item.run();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-[11px] font-semibold text-white/75 hover:bg-pink-500/25 hover:text-white transition-colors"
                >
                  <span>{item.label}</span>
                  {item.hint && <span className="text-white/30 font-mono text-[9px]">{item.hint}</span>}
                </button>
              ),
            )}
          </div>
        )}

        {/* 🎚 우측 세로 시간 스크럽바 — 위=처음, 아래=끝. 전용 영역이라 노트 선택/드래그와 안 겹친다 */}
        <div
          data-testid="timeline-scrubber"
          className="absolute right-0 top-0 bottom-0 w-[36px] z-30 flex items-center justify-center bg-gradient-to-l from-black/50 to-transparent"
          style={{ touchAction: "none", cursor: "ns-resize" }}
          onPointerDown={onScrubDown}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubUp}
          onPointerCancel={onScrubUp}
          onContextMenu={(e) => e.preventDefault()}
          title={t("드래그해서 시간 이동")}
        >
          <div className="relative w-[7px] h-[94%] rounded-full bg-white/12 border border-white/18">
            <div
              ref={scrubHandleRef}
              data-testid="timeline-scrubber-handle"
              className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-[22px] h-[13px] rounded-full bg-pink-400 border border-white/70 shadow-lg pointer-events-none"
              style={{ top: "100%" }}   /* 시작(0:00) = 맨 아래 — 첫 그리기 전 깜빡임 방지 */
            />
          </div>
        </div>
      </div>
    </div>
  );
}