import { useEffect, useRef, useCallback } from "react";
import { useGameStore } from "../store/gameStore";
import {
  LANE_KEY_CODES,
  NOTE_FALL_TIME,
  PERFECT_WINDOW,
  GREAT_WINDOW,
  MISS_WINDOW,
} from "../utils/chart";
import type { Note, JudgmentType } from "../store/gameStore";
import type { YouTubePlayer } from "youtube-player/dist/types";

let noteIdCounter = 0;

interface GameEngineProps {
  playerRef: React.MutableRefObject<YouTubePlayer | null>;
}

export default function GameEngine({ playerRef }: GameEngineProps) {
  const {
    mode,
    chart,
    activeNotes,
    isVideoReady,
    setCurrentTime,
    addActiveNote,
    removeActiveNote,
    hitNote,
    setLaneActive,
    addRecordedNote,
    setMode,
  } = useGameStore();

  const spawnedNoteIds = useRef<Set<string>>(new Set());
  const animFrameRef = useRef<number>(0);
  const lastMissCheckRef = useRef<number>(0);

  const getCurrentTime = useCallback(async (): Promise<number> => {
    if (!playerRef.current) return 0;
    try {
      return await playerRef.current.getCurrentTime();
    } catch {
      return 0;
    }
  }, [playerRef]);

  const spawnNotes = useCallback(
    (currentTime: number) => {
      chart.forEach((chartNote) => {
        const noteKey = `${chartNote.time}-${chartNote.key}`;
        if (spawnedNoteIds.current.has(noteKey)) return;

        const spawnTime = chartNote.time - NOTE_FALL_TIME;
        if (currentTime >= spawnTime && currentTime < chartNote.time + MISS_WINDOW) {
          spawnedNoteIds.current.add(noteKey);
          const note: Note = {
            id: `note-${noteIdCounter++}-${noteKey}`,
            time: chartNote.time,
            key: chartNote.key,
          };
          addActiveNote(note);
        }
      });
    },
    [chart, addActiveNote]
  );

  const checkMissedNotes = useCallback(
    (currentTime: number) => {
      if (currentTime - lastMissCheckRef.current < 0.05) return;
      lastMissCheckRef.current = currentTime;

      const snapshot = useGameStore.getState().activeNotes;
      snapshot.forEach((note) => {
        if (currentTime > note.time + MISS_WINDOW) {
          hitNote(note.id, "miss", note.key - 1);
        }
      });
    },
    [hitNote]
  );

  const gameLoop = useCallback(async () => {
    if (!playerRef.current || mode !== "playing") return;

    const currentTime = await getCurrentTime();
    setCurrentTime(currentTime);
    spawnNotes(currentTime);
    checkMissedNotes(currentTime);

    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [mode, playerRef, getCurrentTime, setCurrentTime, spawnNotes, checkMissedNotes]);

  const editorLoop = useCallback(async () => {
    if (!playerRef.current || mode !== "editor") return;

    const currentTime = await getCurrentTime();
    setCurrentTime(currentTime);

    animFrameRef.current = requestAnimationFrame(editorLoop);
  }, [mode, playerRef, getCurrentTime, setCurrentTime]);

  useEffect(() => {
    spawnedNoteIds.current.clear();
    lastMissCheckRef.current = 0;

    if (mode === "playing" && isVideoReady) {
      animFrameRef.current = requestAnimationFrame(gameLoop);
    } else if (mode === "editor") {
      animFrameRef.current = requestAnimationFrame(editorLoop);
    }
    return () => {
      cancelAnimationFrame(animFrameRef.current);
    };
  }, [mode, isVideoReady, gameLoop, editorLoop]);

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      const laneIndex = LANE_KEY_CODES.indexOf(e.code);
      if (laneIndex === -1) return;
      e.preventDefault();

      if (mode === "editor") {
        const currentTime = await getCurrentTime();
        addRecordedNote({ time: parseFloat(currentTime.toFixed(3)), key: laneIndex + 1 });
        setLaneActive(laneIndex, true);
        setTimeout(() => setLaneActive(laneIndex, false), 100);
        return;
      }

      if (mode !== "playing") return;
      setLaneActive(laneIndex, true);

      const currentTime = await getCurrentTime();
      const snapshot = useGameStore.getState().activeNotes;
      const candidates = snapshot
        .filter((n) => n.key - 1 === laneIndex)
        .sort((a, b) => Math.abs(a.time - currentTime) - Math.abs(b.time - currentTime));

      if (candidates.length === 0) return;

      const note = candidates[0];
      const diff = Math.abs(note.time - currentTime);

      let judgment: JudgmentType;
      if (diff <= PERFECT_WINDOW) {
        judgment = "perfect";
      } else if (diff <= GREAT_WINDOW) {
        judgment = "great";
      } else if (diff <= MISS_WINDOW) {
        judgment = "great";
      } else {
        return;
      }

      hitNote(note.id, judgment, laneIndex);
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
  }, [mode, playerRef, hitNote, setLaneActive, addRecordedNote, getCurrentTime]);

  useEffect(() => {
    if (mode !== "playing") return;

    const totalNotes = chart.length;
    const state = useGameStore.getState();
    const processedNotes = state.perfectCount + state.greatCount + state.missCount;

    if (totalNotes > 0 && processedNotes >= totalNotes) {
      const timer = setTimeout(() => {
        setMode("result");
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [mode, chart]);

  return null;
}
