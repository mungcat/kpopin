import { useEffect, useRef, useCallback } from "react";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { getLaneColors, BASE_NOTE_FALL_TIME } from "../utils/chart";
const NOTE_HEIGHT = 20;
const KEY_ZONE_HEIGHT = 120;

interface NoteCanvasProps {
  onLaneTouchStart?: (laneIndex: number) => void;
  onLaneTouchEnd?: (laneIndex: number) => void;
}

export default function NoteCanvas({ onLaneTouchStart, onLaneTouchEnd }: NoteCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeTouches = useRef<Map<number, number>>(new Map());
  const {
    activeNotes,
    activeHolds,
    currentTime,
    laneActive,
    bpm,
    gameStarted,
    startOffset,
    keyMode,
  } = useGameStore();

  const LANE_COUNT = keyMode;
  const LANE_COLORS = getLaneColors(keyMode);
  const { scrollSpeed } = useConfigStore();

  const effectiveNoteFallTime = BASE_NOTE_FALL_TIME / scrollSpeed;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const laneW = W / LANE_COUNT;
    const playH = H - KEY_ZONE_HEIGHT;

    ctx.clearRect(0, 0, W, H);

    for (let i = 0; i < LANE_COUNT; i++) {
      const x = i * laneW;
      const color = LANE_COLORS[i];
      const isActive = laneActive[i];
      const isHolding = !!activeHolds[i];

      ctx.fillStyle = "rgba(8, 8, 24, 0.45)";
      ctx.fillRect(x, 0, laneW - 1, playH);

      if (i > 0) {
        ctx.strokeStyle = "rgba(80, 80, 160, 0.25)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }

      const keyY = playH + 4;
      const keyH = KEY_ZONE_HEIGHT - 8;
      const keyX = x + 3;
      const keyW = laneW - 6;

      if (isActive || isHolding) {
        ctx.shadowColor = color;
        ctx.shadowBlur = isHolding ? 32 : 24;
        const g = ctx.createLinearGradient(keyX, keyY, keyX, keyY + keyH);
        g.addColorStop(0, color + "ee");
        g.addColorStop(1, color + (isHolding ? "88" : "55"));
        ctx.fillStyle = g;
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(20, 20, 50, 0.75)";
      }
      ctx.beginPath();
      ctx.roundRect(keyX, keyY, keyW, keyH, 6);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = (isActive || isHolding) ? color : "rgba(80, 80, 180, 0.45)";
      ctx.lineWidth = (isActive || isHolding) ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(keyX, keyY, keyW, keyH, 6);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(0, 245, 255, 0.4)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, playH);
    ctx.lineTo(W, playH);
    ctx.stroke();
    ctx.setLineDash([]);

    if (gameStarted && bpm > 0) {
      const beatInterval = 60 / bpm; // 1/4 박자 간격 (4분음표)
      const halfBeatInterval = beatInterval / 2; // 1/8 박자 간격 (8분음표)
      const origin = startOffset;

      // 1/4 박자 라인 그리기
      const beatsBeforeOrigin = Math.floor((currentTime - origin) / beatInterval);
      const firstBeat = origin + beatsBeforeOrigin * beatInterval;

      for (
        let beatTime = firstBeat;
        beatTime <= currentTime + effectiveNoteFallTime + beatInterval;
        beatTime += beatInterval
      ) {
        const timeDiff = beatTime - currentTime;
        if (timeDiff < 0 || timeDiff > effectiveNoteFallTime) continue;
        const lineY = (1 - timeDiff / effectiveNoteFallTime) * playH;

        const beatIndex = Math.round((beatTime - origin) / beatInterval);
        const isMeasure = beatIndex % 4 === 0;

        if (isMeasure) {
          // 마디 라인 (1마디 = 4박자)
          ctx.strokeStyle = "rgba(100, 200, 255, 0.35)";
          ctx.lineWidth = 2;
          ctx.setLineDash([]);
          ctx.fillStyle = "rgba(100, 200, 255, 0.25)";
          ctx.font = "bold 9px monospace";
          ctx.textAlign = "right";
          const measureNum = Math.floor(beatIndex / 4) + 1;
          ctx.fillText(`M${measureNum}`, W - 4, lineY - 3);
        } else {
          // 1/4 박자 라인 (4분음표)
          ctx.strokeStyle = "rgba(100, 200, 255, 0.20)";
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
        }

        ctx.beginPath();
        ctx.moveTo(0, lineY);
        ctx.lineTo(W, lineY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 1/8 박자 라인 그리기 (8분음표)
      const halfBeatsBeforeOrigin = Math.floor((currentTime - origin) / halfBeatInterval);
      const firstHalfBeat = origin + halfBeatsBeforeOrigin * halfBeatInterval;

      for (
        let halfBeatTime = firstHalfBeat;
        halfBeatTime <= currentTime + effectiveNoteFallTime + halfBeatInterval;
        halfBeatTime += halfBeatInterval
      ) {
        const timeDiff = halfBeatTime - currentTime;
        if (timeDiff < 0 || timeDiff > effectiveNoteFallTime) continue;

        // 1/4 박자 라인과 겹치지 않도록 필터링
        const distToBeat = Math.abs((halfBeatTime - origin) % beatInterval - beatInterval / 2);
        if (distToBeat < 0.001) continue; // 1/4 박자 라인과 겹치는 경우 스킵

        const lineY = (1 - timeDiff / effectiveNoteFallTime) * playH;

        // 1/8 박자 라인 (8분음표) - 더 어두운 색상
        ctx.strokeStyle = "rgba(200, 100, 255, 0.15)";
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 4]);

        ctx.beginPath();
        ctx.moveTo(0, lineY);
        ctx.lineTo(W, lineY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // --- Hold note bodies (not yet being held) ---
    for (const note of activeNotes) {
      if ((note.duration ?? 0) <= 0) continue;
      const laneIndex = note.key - 1;
      const x = laneIndex * laneW;
      const color = LANE_COLORS[laneIndex] || "#ffffff";

      const timeDiff = note.time - currentTime;
      const progress = 1 - timeDiff / effectiveNoteFallTime;
      const headY = progress * playH;

      const tailTimeDiff = (note.time + note.duration!) - currentTime;
      const tailProgress = 1 - tailTimeDiff / effectiveNoteFallTime;
      const tailY = tailProgress * playH;

      if (headY < 0 || tailY > playH + NOTE_HEIGHT) continue;

      const bodyTop = Math.max(0, tailY);
      const bodyBottom = Math.min(playH, headY);
      if (bodyBottom <= bodyTop) continue;

      const bodyG = ctx.createLinearGradient(x, bodyTop, x, bodyBottom);
      bodyG.addColorStop(0, color + "38");
      bodyG.addColorStop(1, color + "b0");
      ctx.fillStyle = bodyG;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.fillRect(x + 7, bodyTop, laneW - 14, bodyBottom - bodyTop);

      if (tailY >= 0 && tailY < playH) {
        ctx.fillStyle = color + "70";
        ctx.beginPath();
        ctx.roundRect(x + 7, tailY, laneW - 14, 5, [3, 3, 0, 0]);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    }

    // --- Active hold remnants (being held) ---
    for (const laneStr of Object.keys(activeHolds)) {
      const lane = parseInt(laneStr);
      const hold = activeHolds[lane];
      if (!hold) continue;
      const x = lane * laneW;
      const color = LANE_COLORS[lane];

      const tailTimeDiff = hold.endTime - currentTime;
      const tailProgress = 1 - tailTimeDiff / effectiveNoteFallTime;
      const tailY = tailProgress * playH;

      const bodyTop = Math.max(0, tailY);

      if (bodyTop < playH) {
        const holdG = ctx.createLinearGradient(x, bodyTop, x, playH);
        holdG.addColorStop(0, color + "28");
        holdG.addColorStop(1, color + "99");
        ctx.fillStyle = holdG;
        ctx.shadowColor = color;
        ctx.shadowBlur = 20;
        ctx.fillRect(x + 7, bodyTop, laneW - 14, playH - bodyTop);

        if (tailY >= 0 && tailY < playH) {
          ctx.shadowBlur = 28;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(x + 7, tailY, laneW - 14, 8, [4, 4, 0, 0]);
          ctx.fill();
        }
        ctx.shadowBlur = 0;
      }
    }

    // --- Note heads (tap + hold head) ---
    for (const note of activeNotes) {
      const laneIndex = note.key - 1;
      const x = laneIndex * laneW;
      const timeDiff = note.time - currentTime;
      const progress = 1 - timeDiff / effectiveNoteFallTime;
      const noteY = progress * playH - NOTE_HEIGHT / 2;

      if (noteY < -NOTE_HEIGHT || noteY > H) continue;

      const color = LANE_COLORS[laneIndex] || "#ffffff";
      const isHold = (note.duration ?? 0) > 0;

      ctx.shadowColor = color;
      ctx.shadowBlur = isHold ? 28 : 18;

      const g = ctx.createLinearGradient(x + 4, noteY, x + 4, noteY + NOTE_HEIGHT);
      g.addColorStop(0, color + "ff");
      g.addColorStop(1, color + "88");
      ctx.fillStyle = g;
      ctx.beginPath();
      if (isHold) {
        ctx.roundRect(x + 4, noteY, laneW - 8, NOTE_HEIGHT, [4, 4, 0, 0]);
      } else {
        ctx.roundRect(x + 4, noteY, laneW - 8, NOTE_HEIGHT, 4);
      }
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = isHold ? color : "rgba(255,255,255,0.35)";
      ctx.lineWidth = isHold ? 2 : 1;
      ctx.beginPath();
      if (isHold) {
        ctx.roundRect(x + 4, noteY, laneW - 8, NOTE_HEIGHT, [4, 4, 0, 0]);
      } else {
        ctx.roundRect(x + 4, noteY, laneW - 8, NOTE_HEIGHT, 4);
      }
      ctx.stroke();

      if (isHold) {
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        const midY = noteY + NOTE_HEIGHT / 2 - 1.5;
        ctx.fillRect(x + 8, midY, laneW - 16, 3);
      }
    }
  }, [
    activeNotes,
    activeHolds,
    currentTime,
    laneActive,
    bpm,
    gameStarted,
    startOffset,
    effectiveNoteFallTime,
    keyMode,
  ]);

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
    [LANE_COUNT]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const lane = getLaneFromX(e.clientX);
      if (lane < 0) return;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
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
