import { useEffect, useRef, useCallback } from "react";
import { useGameStore } from "../store/gameStore";
import { LANE_COLORS, NOTE_FALL_TIME } from "../utils/chart";

const LANE_COUNT = 7;
const NOTE_HEIGHT = 20;
const KEY_ZONE_HEIGHT = 80;

interface NoteCanvasProps {
  onLaneTouchStart?: (laneIndex: number) => void;
  onLaneTouchEnd?: (laneIndex: number) => void;
}

export default function NoteCanvas({ onLaneTouchStart, onLaneTouchEnd }: NoteCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeTouches = useRef<Map<number, number>>(new Map());
  const { activeNotes, currentTime, laneActive } = useGameStore();

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const laneW = W / LANE_COUNT;

    ctx.clearRect(0, 0, W, H);

    for (let i = 0; i < LANE_COUNT; i++) {
      const x = i * laneW;
      const color = LANE_COLORS[i];
      const isActive = laneActive[i];

      ctx.fillStyle = "rgba(8, 8, 24, 0.45)";
      ctx.fillRect(x, 0, laneW - 1, H - KEY_ZONE_HEIGHT);

      if (i > 0) {
        ctx.strokeStyle = "rgba(80, 80, 160, 0.25)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }

      const keyY = H - KEY_ZONE_HEIGHT + 4;
      const keyH = KEY_ZONE_HEIGHT - 8;
      const keyX = x + 3;
      const keyW = laneW - 6;

      if (isActive) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 24;
        const g = ctx.createLinearGradient(keyX, keyY, keyX, keyY + keyH);
        g.addColorStop(0, color + "ee");
        g.addColorStop(1, color + "55");
        ctx.fillStyle = g;
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(20, 20, 50, 0.75)";
      }
      ctx.beginPath();
      ctx.roundRect(keyX, keyY, keyW, keyH, 6);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = isActive ? color : "rgba(80, 80, 180, 0.45)";
      ctx.lineWidth = isActive ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(keyX, keyY, keyW, keyH, 6);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(0, 245, 255, 0.35)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, H - KEY_ZONE_HEIGHT);
    ctx.lineTo(W, H - KEY_ZONE_HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const note of activeNotes) {
      const laneIndex = note.key - 1;
      const x = laneIndex * laneW;
      const timeDiff = note.time - currentTime;
      const progress = 1 - timeDiff / NOTE_FALL_TIME;
      const noteY = progress * (H - KEY_ZONE_HEIGHT) - NOTE_HEIGHT / 2;

      if (noteY < -NOTE_HEIGHT || noteY > H) continue;

      const color = LANE_COLORS[laneIndex];
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;

      const g = ctx.createLinearGradient(x + 4, noteY, x + 4, noteY + NOTE_HEIGHT);
      g.addColorStop(0, color + "ff");
      g.addColorStop(1, color + "88");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x + 4, noteY, laneW - 8, NOTE_HEIGHT, 4);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x + 4, noteY, laneW - 8, NOTE_HEIGHT, 4);
      ctx.stroke();
    }
  }, [activeNotes, currentTime, laneActive]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        canvas.width = Math.floor(width);
        canvas.height = Math.floor(height);
        draw();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [draw]);

  const getLaneFromX = useCallback(
    (clientX: number): number => {
      const canvas = canvasRef.current;
      if (!canvas) return -1;
      const rect = canvas.getBoundingClientRect();
      const relX = clientX - rect.left;
      const laneW = rect.width / LANE_COUNT;
      const lane = Math.floor(relX / laneW);
      return Math.max(0, Math.min(LANE_COUNT - 1, lane));
    },
    []
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const lane = getLaneFromX(e.clientX);
      if (lane < 0) return;
      activeTouches.current.set(e.pointerId, lane);
      onLaneTouchStart?.(lane);
    },
    [getLaneFromX, onLaneTouchStart]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const lane = activeTouches.current.get(e.pointerId);
      activeTouches.current.delete(e.pointerId);
      if (lane !== undefined) onLaneTouchEnd?.(lane);
    },
    [onLaneTouchEnd]
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const lane = activeTouches.current.get(e.pointerId);
      activeTouches.current.delete(e.pointerId);
      if (lane !== undefined) onLaneTouchEnd?.(lane);
    },
    [onLaneTouchEnd]
  );

  return (
    <div
      ref={containerRef}
      className="absolute inset-0"
      style={{ touchAction: "none", userSelect: "none" }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <canvas
        ref={canvasRef}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          background: "transparent",
        }}
      />
    </div>
  );
}
