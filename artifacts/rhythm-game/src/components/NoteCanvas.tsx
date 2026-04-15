import { useEffect, useRef } from "react";
import { useGameStore } from "../store/gameStore";
import { LANE_COLORS, NOTE_FALL_TIME } from "../utils/chart";

const LANE_COUNT = 7;
const NOTE_HEIGHT = 18;
const LANE_WIDTH = 60;
const CANVAS_PADDING = 4;

export default function NoteCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { activeNotes, currentTime, laneActive, mode } = useGameStore();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    for (let i = 0; i < LANE_COUNT; i++) {
      const x = CANVAS_PADDING + i * LANE_WIDTH;

      ctx.fillStyle = "rgba(10, 10, 30, 0.3)";
      ctx.fillRect(x, 0, LANE_WIDTH - 2, H - 80);

      if (i > 0) {
        ctx.strokeStyle = "rgba(100, 100, 180, 0.2)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }

      const color = LANE_COLORS[i];
      const isActive = laneActive[i];
      const keyY = H - 75;
      const keyH = 60;

      if (isActive) {
        const gradient = ctx.createLinearGradient(x, keyY, x, keyY + keyH);
        gradient.addColorStop(0, color + "cc");
        gradient.addColorStop(1, color + "44");
        ctx.fillStyle = gradient;
        ctx.shadowColor = color;
        ctx.shadowBlur = 20;
      } else {
        ctx.fillStyle = "rgba(30, 30, 60, 0.7)";
        ctx.shadowBlur = 0;
      }

      ctx.beginPath();
      ctx.roundRect(x + 2, keyY + 2, LANE_WIDTH - 6, keyH - 4, 4);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = isActive ? color : "rgba(100,100,180,0.5)";
      ctx.lineWidth = isActive ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(x + 2, keyY + 2, LANE_WIDTH - 6, keyH - 4, 4);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(0, 245, 255, 0.3)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(0, H - 80);
    ctx.lineTo(W, H - 80);
    ctx.stroke();
    ctx.setLineDash([]);

    activeNotes.forEach((note) => {
      const laneIndex = note.key - 1;
      const x = CANVAS_PADDING + laneIndex * LANE_WIDTH;
      const timeDiff = note.time - currentTime;
      const progress = 1 - timeDiff / NOTE_FALL_TIME;
      const noteY = progress * (H - 80) - NOTE_HEIGHT / 2;

      if (noteY < -NOTE_HEIGHT || noteY > H) return;

      const color = LANE_COLORS[laneIndex];

      ctx.shadowColor = color;
      ctx.shadowBlur = 15;

      const gradient = ctx.createLinearGradient(x + 2, noteY, x + 2, noteY + NOTE_HEIGHT);
      gradient.addColorStop(0, color + "ff");
      gradient.addColorStop(1, color + "99");
      ctx.fillStyle = gradient;

      ctx.beginPath();
      ctx.roundRect(x + 4, noteY, LANE_WIDTH - 8, NOTE_HEIGHT, 3);
      ctx.fill();

      ctx.strokeStyle = "#ffffff44";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x + 4, noteY, LANE_WIDTH - 8, NOTE_HEIGHT, 3);
      ctx.stroke();

      ctx.shadowBlur = 0;
    });
  }, [activeNotes, currentTime, laneActive, mode]);

  const totalWidth = LANE_COUNT * LANE_WIDTH + CANVAS_PADDING * 2;

  return (
    <canvas
      ref={canvasRef}
      width={totalWidth}
      height={600}
      style={{
        display: "block",
        background: "transparent",
      }}
    />
  );
}
