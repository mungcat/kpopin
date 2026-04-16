import { useEffect, useRef, useCallback } from "react";
import { useGameStore, spawnNote } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import {
  LANE_KEY_CODES,
  BASE_NOTE_FALL_TIME,
  MISS_WINDOW,
} from "../utils/chart";
import type { YouTubePlayer } from "youtube-player/dist/types";

interface GameEngineProps {
  playerRef: React.MutableRefObject<YouTubePlayer | null>;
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
    setMode,
    videoId,
  } = useGameStore();

  const { scrollSpeed, globalOffset, autoPlay } = useConfigStore();

  const effectiveNoteFallTime = BASE_NOTE_FALL_TIME / scrollSpeed;

  const spawnedNoteIds = useRef<Set<string>>(new Set());
  const animFrameRef = useRef<number>(0);
  const lastMissCheckRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const startTimeRef = useRef<number | null>(null);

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
          hitNote(note.id, "perfect", note.key - 1);
          setLaneActive(note.key - 1, true);
          setTimeout(() => setLaneActive(note.key - 1, false), 80);
        }
      }
    },
    [autoPlay, hitNote, setLaneActive]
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
    if (total > 0 && processed >= total) {
      setTimeout(() => {
        if (useGameStore.getState().mode === "playing") setMode("result");
      }, 2500);
    }
  }, [setMode]);

  const gameLoop = useCallback(async () => {
    if (useGameStore.getState().mode !== "playing") return;
    const currentTime = await getCurrentTime();
    setCurrentTime(currentTime);
    spawnNotes(currentTime);
    autoPlayHit(currentTime);
    checkMissedNotes(currentTime);
    checkGameEnd();
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [getCurrentTime, setCurrentTime, spawnNotes, autoPlayHit, checkMissedNotes, checkGameEnd]);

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
    lastMissCheckRef.current = 0;
    lastTimeRef.current = 0;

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
    const handleKeyDown = async (e: KeyboardEvent) => {
      const laneIndex = LANE_KEY_CODES.indexOf(e.code);
      if (laneIndex === -1) return;
      e.preventDefault();

      setLaneActive(laneIndex, true);

      if (mode === "editor") {
        const currentTime = await getCurrentTime();
        addRecordedNote({ time: parseFloat(currentTime.toFixed(3)), key: laneIndex + 1 });
        setTimeout(() => setLaneActive(laneIndex, false), 120);
        return;
      }

      if (mode !== "playing") return;
      if (!useGameStore.getState().gameStarted) return;

      const rawTime = await getCurrentTime();
      const adjustedTime = rawTime + globalOffset / 1000;
      processPlayHit(laneIndex, adjustedTime);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const laneIndex = LANE_KEY_CODES.indexOf(e.code);
      if (laneIndex === -1) return;
      setLaneActive(laneIndex, false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [mode, processPlayHit, setLaneActive, addRecordedNote, getCurrentTime, globalOffset]);

  return null;
}
