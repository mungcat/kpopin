import { useEffect, useRef, useCallback } from "react";
import { useGameStore, spawnNote } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import {
  getLaneKeyCodes,
  BASE_NOTE_FALL_TIME,
  MISS_WINDOW,
} from "../utils/chart";
import type { YouTubePlayer } from "youtube-player/dist/types";

interface GameEngineProps {
  playerRef: React.MutableRefObject<YouTubePlayer | null>;
}

interface EditorPress {
  wallStart: number;
  videoTime: number;
}

export default function GameEngine({ playerRef }: GameEngineProps) {
  const {
    mode,
    chart,
    isVideoReady,
    gameStarted,
    setCurrentTime,
    addActiveNote,
    hitNote,
    setLaneActive,
    addRecordedNote,
    processPlayHit,
    processHoldRelease,
    startHold,
    resolveHold,
    releaseHoldSilent,
    addHoldTick,
    setMode,
    videoId,
    keyMode,
  } = useGameStore();

  const { scrollSpeed, globalOffset, autoPlay } = useConfigStore();

  const effectiveNoteFallTime = BASE_NOTE_FALL_TIME / scrollSpeed;

  const spawnedNoteIds = useRef<Set<string>>(new Set());
  const animFrameRef = useRef<number>(0);
  const lastMissCheckRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const startTimeRef = useRef<number | null>(null);
  const editorPressRef = useRef<Map<number, EditorPress>>(new Map());
  const autoHoldEndRef = useRef<Map<string, { lane: number; endTime: number }>>(new Map());
  const gameEndScheduledRef = useRef<boolean>(false);

  const getCurrentTime = useCallback(async (): Promise<number> => {
    if (playerRef.current) {
      try {
        const t = await playerRef.current.getCurrentTime();
        lastTimeRef.current = t;
        return t;
      } catch {
        return lastTimeRef.current;
      }
    }
    if (startTimeRef.current === null) return 0;
    return (performance.now() - startTimeRef.current) / 1000;
  }, [playerRef]);

  const spawnNotes = useCallback(
    (currentTime: number) => {
      for (const chartNote of chart) {
        const noteKey = `${chartNote.time}-${chartNote.key}`;
        if (spawnedNoteIds.current.has(noteKey)) continue;
        const spawnTime = chartNote.time - effectiveNoteFallTime;
        if (currentTime >= spawnTime && currentTime < chartNote.time + MISS_WINDOW) {
          spawnedNoteIds.current.add(noteKey);
          addActiveNote(spawnNote(chartNote));
        }
      }
    },
    [chart, addActiveNote, effectiveNoteFallTime]
  );

  const autoPlayHitRef = useRef<Set<string>>(new Set());

  const autoPlayHit = useCallback(
    (currentTime: number) => {
      if (!autoPlay) return;
      const snapshot = useGameStore.getState().activeNotes;
      for (const note of snapshot) {
        if (autoPlayHitRef.current.has(note.id)) continue;
        if (currentTime >= note.time) {
          autoPlayHitRef.current.add(note.id);
          if ((note.duration ?? 0) > 0) {
            const endTime = note.time + note.duration!;
            startHold(note.id, note.key - 1, endTime, currentTime, "perfect");
            autoHoldEndRef.current.set(note.id, { lane: note.key - 1, endTime });
          } else {
            hitNote(note.id, "perfect", note.key - 1);
            setLaneActive(note.key - 1, true);
            setTimeout(() => setLaneActive(note.key - 1, false), 80);
          }
        }
      }
    },
    [autoPlay, hitNote, startHold, setLaneActive]
  );

  const autoPlayResolveHolds = useCallback(
    (currentTime: number) => {
      if (!autoPlay) return;
      for (const [noteId, { lane, endTime }] of autoHoldEndRef.current.entries()) {
        const state = useGameStore.getState();
        if (!state.activeHolds[lane]) {
          autoHoldEndRef.current.delete(noteId);
          continue;
        }
        if (currentTime >= endTime) {
          releaseHoldSilent(lane);
          autoHoldEndRef.current.delete(noteId);
        }
      }
    },
    [autoPlay, releaseHoldSilent]
  );

  const processActiveHolds = useCallback(
    (currentTime: number) => {
      if (autoPlay) return;
      const state = useGameStore.getState();
      const bpm = state.bpm;
      const beatInterval = 60 / Math.max(1, bpm);
      const tickInterval = beatInterval / 8;
      const holdsSnapshot = { ...state.activeHolds };

      for (const laneStr of Object.keys(holdsSnapshot)) {
        const lane = parseInt(laneStr);
        const hold = holdsSnapshot[lane];
        if (!hold) continue;

        if (currentTime > hold.endTime + MISS_WINDOW) {
          releaseHoldSilent(lane);
          continue;
        }

        if (currentTime - hold.lastTickTime >= tickInterval) {
          const newTickTime = hold.lastTickTime + tickInterval;
          addHoldTick(lane, newTickTime);
        }
      }
    },
    [autoPlay, releaseHoldSilent, addHoldTick]
  );

  const checkMissedNotes = useCallback(
    (currentTime: number) => {
      if (autoPlay) return;
      if (currentTime - lastMissCheckRef.current < 0.05) return;
      lastMissCheckRef.current = currentTime;
      const snapshot = useGameStore.getState().activeNotes;
      for (const note of snapshot) {
        if (currentTime > note.time + MISS_WINDOW) {
          hitNote(note.id, "miss", note.key - 1);
        }
      }
    },
    [autoPlay, hitNote]
  );

  const checkGameEnd = useCallback(() => {
    const state = useGameStore.getState();
    if (state.mode !== "playing") return;
    const total = state.chart.length;
    const processed = state.perfectCount + state.greatCount + state.missCount;
    const holdsPending = Object.keys(state.activeHolds).length > 0;
    if (total > 0 && processed >= total && !holdsPending) {
      if (!gameEndScheduledRef.current) {
        gameEndScheduledRef.current = true;
        setTimeout(() => {
          if (useGameStore.getState().mode === "playing") setMode("result");
        }, 1000);
      }
    }
  }, [setMode]);

  const gameLoop = useCallback(async () => {
    if (useGameStore.getState().mode !== "playing") return;
    const currentTime = await getCurrentTime();
    setCurrentTime(currentTime);
    spawnNotes(currentTime);
    autoPlayHit(currentTime);
    autoPlayResolveHolds(currentTime);
    processActiveHolds(currentTime);
    checkMissedNotes(currentTime);
    checkGameEnd();
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [
    getCurrentTime,
    setCurrentTime,
    spawnNotes,
    autoPlayHit,
    autoPlayResolveHolds,
    processActiveHolds,
    checkMissedNotes,
    checkGameEnd,
  ]);

  const editorLoop = useCallback(async () => {
    if (useGameStore.getState().mode !== "editor") return;
    const currentTime = await getCurrentTime();
    setCurrentTime(currentTime);
    animFrameRef.current = requestAnimationFrame(editorLoop);
  }, [getCurrentTime, setCurrentTime]);

  useEffect(() => {
    cancelAnimationFrame(animFrameRef.current);
    spawnedNoteIds.current.clear();
    autoPlayHitRef.current.clear();
    autoHoldEndRef.current.clear();
    editorPressRef.current.clear();
    lastMissCheckRef.current = 0;
    lastTimeRef.current = 0;
    gameEndScheduledRef.current = false;

    if (mode === "playing" && isVideoReady && gameStarted) {
      if (!videoId) {
        startTimeRef.current = performance.now();
      } else {
        startTimeRef.current = null;
      }
      animFrameRef.current = requestAnimationFrame(gameLoop);
    } else if (mode === "editor") {
      animFrameRef.current = requestAnimationFrame(editorLoop);
    }
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [mode, isVideoReady, gameStarted, videoId, gameLoop, editorLoop]);

  useEffect(() => {
    const laneKeyCodes = getLaneKeyCodes(useGameStore.getState().keyMode);
    const handleKeyDown = (e: KeyboardEvent) => {
      const laneIndex = laneKeyCodes.indexOf(e.code);
      if (laneIndex === -1) return;
      e.preventDefault();

      if (mode === "editor") {
        if (editorPressRef.current.has(laneIndex)) return;
        const wallStart = performance.now();
        setLaneActive(laneIndex, true);
        const rawTime = lastTimeRef.current;
        editorPressRef.current.set(laneIndex, {
          wallStart,
          videoTime: parseFloat(rawTime.toFixed(3)),
        });
        return;
      }

      if (mode !== "playing") return;
      if (!useGameStore.getState().gameStarted) return;

      setLaneActive(laneIndex, true);
      const rawTime = lastTimeRef.current;
      const adjustedTime = rawTime + globalOffset / 1000;
      processPlayHit(laneIndex, adjustedTime);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const laneIndex = laneKeyCodes.indexOf(e.code);
      if (laneIndex === -1) return;

      if (mode === "editor") {
        const press = editorPressRef.current.get(laneIndex);
        editorPressRef.current.delete(laneIndex);
        setLaneActive(laneIndex, false);
        if (press) {
          const holdDuration = Math.max(0, (performance.now() - press.wallStart) / 1000 - 0.02);
          const minHoldDuration = 30 / useGameStore.getState().bpm;
          if (holdDuration >= minHoldDuration) {
            addRecordedNote({
              time: press.videoTime,
              key: laneIndex + 1,
              duration: parseFloat(holdDuration.toFixed(3)),
            });
          } else {
            addRecordedNote({ time: press.videoTime, key: laneIndex + 1 });
          }
        }
        return;
      }

      if (mode !== "playing") return;

      const state = useGameStore.getState();
      if (state.activeHolds[laneIndex]) {
        const rawTime = lastTimeRef.current;
        const adjustedTime = rawTime + globalOffset / 1000;
        processHoldRelease(laneIndex, adjustedTime);
      } else {
        setLaneActive(laneIndex, false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [
    mode,
    keyMode,
    processPlayHit,
    processHoldRelease,
    setLaneActive,
    addRecordedNote,
    globalOffset,
  ]);

  return null;
}
