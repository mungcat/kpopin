import { useEffect, useRef, useCallback } from "react";
import { useGameStore } from "../store/gameStore";
import { LANE_COLORS } from "../utils/chart";

const LANE_COUNT = 7;
const KEY_ZONE_HEIGHT = 80;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  decay: number;
  size: number;
  color: string;
}

export default function HitVfxCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const animRef = useRef<number>(0);
  const lastJudgmentIdRef = useRef<string | null>(null);

  const { judgmentEvents } = useGameStore();
  const latestJudgment = judgmentEvents[judgmentEvents.length - 1];

  const spawnParticles = useCallback(
    (laneIndex: number, type: "perfect" | "great") => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const W = canvas.width;
      const H = canvas.height;
      const laneW = W / LANE_COUNT;
      const cx = (laneIndex + 0.5) * laneW;
      const cy = H - KEY_ZONE_HEIGHT;

      const color = LANE_COLORS[laneIndex];
      const count = type === "perfect" ? 22 : 14;
      const speedMult = type === "perfect" ? 1.4 : 1.0;

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
        const speed = (1.5 + Math.random() * 3.5) * speedMult;
        particlesRef.current.push({
          x: cx + (Math.random() - 0.5) * laneW * 0.5,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.5,
          life: 1.0,
          decay: 0.028 + Math.random() * 0.022,
          size: type === "perfect"
            ? 3 + Math.random() * 5
            : 2 + Math.random() * 3.5,
          color,
        });
      }

      if (type === "perfect") {
        for (let i = 0; i < 8; i++) {
          const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI;
          const speed = 4 + Math.random() * 5;
          particlesRef.current.push({
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1.0,
            decay: 0.018 + Math.random() * 0.015,
            size: 5 + Math.random() * 7,
            color: "#ffffff",
          });
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!latestJudgment) return;
    if (latestJudgment.id === lastJudgmentIdRef.current) return;
    lastJudgmentIdRef.current = latestJudgment.id;
    if (latestJudgment.type === "miss") return;
    spawnParticles(latestJudgment.lane, latestJudgment.type);
  }, [latestJudgment, spawnParticles]);

  const animate = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      animRef.current = requestAnimationFrame(animate);
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const alive: Particle[] = [];
    for (const p of particlesRef.current) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.vx *= 0.96;
      p.life -= p.decay;
      if (p.life <= 0) continue;

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.shadowColor = p.color;
      ctx.shadowBlur = p.size * 3;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      alive.push(p);
    }
    particlesRef.current = alive;

    animRef.current = requestAnimationFrame(animate);
  }, []);

  useEffect(() => {
    animRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animRef.current);
  }, [animate]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        canvas.width = Math.floor(width);
        canvas.height = Math.floor(height);
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 pointer-events-none z-10"
    >
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%" }}
      />
    </div>
  );
}
