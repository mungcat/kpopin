import { useRef, useCallback, useState, useEffect } from "react";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { getLaneColors } from "../utils/chart";
import type { YouTubePlayer } from "youtube-player/dist/types";

interface TimelineEditorProps {
  playerRef: React.MutableRefObject<YouTubePlayer | null>;
}

export default function TimelineEditor({ playerRef }: TimelineEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    recordedNotes,
    currentTime,
    bpm,
    startOffset,
    keyMode,
    addRecordedNote,
    removeRecordedNote,
  } = useGameStore();
  const { scrollSpeed } = useConfigStore();

  const [snapDivisor, setSnapDivisor] = useState<number>(4);

  const LANE_COUNT = keyMode;
  const LANE_COLORS = getLaneColors(keyMode);
  
  // To make editing easier, the editor shows a static window around currentTime.
  // We'll map time to pixels:
  // Let's say 1 second = 200px * scrollSpeed
  const pxPerSecond = 200 * scrollSpeed;

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      if (!playerRef.current) return;
      // Scroll to seek
      const delta = e.deltaY > 0 ? 0.05 : -0.05;
      const newTime = Math.max(0, currentTime + delta);
      playerRef.current.seekTo(newTime, true);
    },
    [currentTime, playerRef]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      const laneW = rect.width / LANE_COUNT;
      const lane = Math.floor(clickX / laneW);
      if (lane < 0 || lane >= LANE_COUNT) return;

      // playH is the 'current time' line (bottom 20%)
      const playH = rect.height * 0.8;
      
      // y = playH - (noteTime - currentTime) * pxPerSecond
      // noteTime = currentTime - (y - playH) / pxPerSecond
      const targetTime = currentTime - (clickY - playH) / pxPerSecond;

      // Snap to grid
      let finalTime = targetTime;
      if (bpm > 0) {
        const beatInterval = 60 / bpm;
        const snapInterval = beatInterval / (snapDivisor / 4);
        const origin = startOffset;
        
        // Find nearest snapped time
        const offsetTime = targetTime - origin;
        const snappedOffset = Math.round(offsetTime / snapInterval) * snapInterval;
        finalTime = origin + snappedOffset;
      }

      if (finalTime < 0) finalTime = 0;

      // Check if we clicked an existing note
      const timeThreshold = 0.05; // 50ms threshold
      const existingIdx = recordedNotes.findIndex(
        (n) => n.key === lane + 1 && Math.abs(n.time - finalTime) < timeThreshold
      );

      if (e.button === 2) {
        // Right click: remove
        if (existingIdx !== -1) {
          removeRecordedNote(existingIdx);
        }
      } else if (e.button === 0) {
        // Left click: add
        if (existingIdx === -1) {
          addRecordedNote({
            time: parseFloat(finalTime.toFixed(3)),
            key: lane + 1,
          });
        }
      }
    },
    [LANE_COUNT, bpm, currentTime, pxPerSecond, recordedNotes, snapDivisor, startOffset, addRecordedNote, removeRecordedNote]
  );

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex bg-black/50 border-b border-white/10 p-2 gap-2 text-xs text-white shrink-0">
        <span className="opacity-50">Snap:</span>
        {[4, 8, 16].map((div) => (
          <button
            key={div}
            onClick={() => setSnapDivisor(div)}
            className={`px-2 py-0.5 rounded ${snapDivisor === div ? "bg-violet-500/50" : "bg-white/10 hover:bg-white/20"}`}
          >
            1/{div}
          </button>
        ))}
        <span className="opacity-50 ml-2">마우스 휠: 타임라인 이동 · 좌클릭: 추가 · 우클릭: 삭제</span>
      </div>

      <div
        ref={containerRef}
        className="flex-1 relative overflow-hidden"
        style={{ touchAction: "none" }}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Draw Lanes */}
        {Array.from({ length: LANE_COUNT }).map((_, i) => (
          <div
            key={`lane-${i}`}
            className="absolute top-0 bottom-0 border-r border-white/10"
            style={{
              left: `${(i / LANE_COUNT) * 100}%`,
              width: `${100 / LANE_COUNT}%`,
              backgroundColor: "rgba(8, 8, 24, 0.45)",
            }}
          />
        ))}

        {/* Draw Current Time Line */}
        <div className="absolute left-0 right-0 border-t border-cyan-400/50 shadow-[0_0_8px_rgba(0,255,255,0.5)] z-10" style={{ top: "80%" }} />

        {/* Grid Lines */}
        {(() => {
          if (bpm <= 0 || !containerRef.current) return null;
          const rect = containerRef.current.getBoundingClientRect();
          const playH = rect.height * 0.8;
          const beatInterval = 60 / bpm;
          const snapInterval = beatInterval / (snapDivisor / 4);
          
          const maxTimeVisible = currentTime + playH / pxPerSecond;
          const minTimeVisible = currentTime - (rect.height - playH) / pxPerSecond;

          const startBeatIdx = Math.floor((minTimeVisible - startOffset) / snapInterval);
          const endBeatIdx = Math.ceil((maxTimeVisible - startOffset) / snapInterval);

          const lines = [];
          for (let i = startBeatIdx; i <= endBeatIdx; i++) {
            const t = startOffset + i * snapInterval;
            if (t < 0) continue;
            const y = playH - (t - currentTime) * pxPerSecond;
            
            const isMeasure = (i * (4 / snapDivisor)) % 4 === 0;
            const isBeat = (i * (4 / snapDivisor)) % 1 === 0;
            
            lines.push(
              <div
                key={`grid-${i}`}
                className="absolute left-0 right-0 border-t"
                style={{
                  top: `${y}px`,
                  borderColor: isMeasure ? "rgba(255,255,255,0.3)" : isBeat ? "rgba(255,255,255,0.15)" : "rgba(255,255,255,0.05)",
                  borderWidth: isMeasure ? "2px" : "1px",
                }}
              >
                {isMeasure && <span className="absolute right-1 -top-4 text-[9px] text-white/40">M{Math.floor(i * (4/snapDivisor) / 4) + 1}</span>}
              </div>
            );
          }
          return lines;
        })()}

        {/* Notes */}
        {(() => {
          if (!containerRef.current) return null;
          const rect = containerRef.current.getBoundingClientRect();
          const playH = rect.height * 0.8;
          const laneW = 100 / LANE_COUNT;

          return recordedNotes.map((note, idx) => {
            const y = playH - (note.time - currentTime) * pxPerSecond;
            // Only render visible notes roughly
            if (y < -100 || y > rect.height + 100) return null;

            const color = LANE_COLORS[note.key - 1];

            return (
              <div
                key={`rec-${idx}`}
                className="absolute rounded shadow-lg"
                style={{
                  left: `${(note.key - 1) * laneW}%`,
                  width: `${laneW}%`,
                  top: `${y - 10}px`, // center note at time
                  height: "20px",
                  backgroundColor: color,
                  boxShadow: `0 0 10px ${color}80`,
                  border: "1px solid white"
                }}
              />
            );
          });
        })()}
      </div>
    </div>
  );
}
