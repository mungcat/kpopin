import { useEffect, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore } from "../store/gameStore";
import { getLaneColors, KEY_ZONE_HEIGHT } from "../utils/chart";

/**
 * 히트 이펙트 — 판정선에서 터지는 버스트 + 롱노트를 누르는 동안 레인 전체가 보글보글 끓는 방울.
 *
 * 2026-09 사용자 피드백 반영:
 * ① "터치한 타이밍에 라인에서 터지는게 아니라 랜덤으로 터지는 듯"
 *    - KEY_ZONE_HEIGHT를 80으로 따로 써서(레인은 120) 이펙트가 판정선보다 40px 위에서 터졌다.
 *    - 배열의 **마지막 판정 하나**에만 이펙트를 냈다 → 트릴/8비트에서 한쪽 이펙트가 사라졌다.
 *      이제는 `seq` 기준으로 마지막 처리 이후의 **모든** 판정에 각각 이펙트를 낸다.
 *    - 레인 수를 7로 고정해 5K에서 어긋났다 → `keyMode`를 따른다.
 * ② "롱노트는 누르는 동안 이펙트가 없어서 아쉽다" → 방울이 레인 전체에서 계속 올라온다.
 * ③ "쿨밤(버스트)이 더 화려하고 커졌으면" → 링 + 큰 방울 + **회전하는 스파크**로 강화.
 * ④ 성능: 캔버스 `shadowBlur`는 모바일에서 매우 비싸다 → **색상별 글로우 스프라이트를 1회 만들어
 *    `drawImage`로 찍는다**(가장 싸면서 크고 화려하게 그릴 수 있다). 파티클 수는 상한을 둔다.
 */

const MAX_PARTICLES = 340;
/** 롱노트 방울 배출 간격 */
const HOLD_EMIT_INTERVAL_MS = 60;
/** 판정선 링 지속 시간 */
const RING_LIFE_MS = 340;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  decay: number;
  size: number;
  color: string;
  kind: "dot" | "spark";
  rot: number;
  spin: number;
  sway: number;
}

interface Ring {
  lane: number;
  bornAt: number;
  color: string;
  strength: number;
}

// ── 스프라이트 캐시(1회 생성) ─────────────────────────────────
const glowCache = new Map<string, HTMLCanvasElement>();
const sparkCache = new Map<string, HTMLCanvasElement>();

/** 부드러운 원형 글로우(가운데가 흰색으로 밝다) */
function glowSprite(color: string): HTMLCanvasElement | null {
  const hit = glowCache.get(color);
  if (hit) return hit;
  if (typeof document === "undefined") return null;
  const size = 64;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, "rgba(255,255,255,0.98)");
  grad.addColorStop(0.22, hexToRgba(color, 0.92));
  grad.addColorStop(0.55, hexToRgba(color, 0.42));
  grad.addColorStop(1, hexToRgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  glowCache.set(color, c);
  return c;
}

/** 회전하는 스파크(4갈래 빛줄기) — 가로로 긴 스프라이트를 돌려서 쓴다 */
function sparkSprite(color: string): HTMLCanvasElement | null {
  const hit = sparkCache.get(color);
  if (hit) return hit;
  if (typeof document === "undefined") return null;
  const w = 96;
  const h = 24;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, hexToRgba(color, 0));
  grad.addColorStop(0.5, hexToRgba(color, 0.95));
  grad.addColorStop(1, hexToRgba(color, 0));
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0, h / 2);
  g.lineTo(w / 2, h / 2 - 7);
  g.lineTo(w, h / 2);
  g.lineTo(w / 2, h / 2 + 7);
  g.closePath();
  g.fill();
  // 가운데 흰 코어
  const core = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, 9);
  core.addColorStop(0, "rgba(255,255,255,0.95)");
  core.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = core;
  g.fillRect(w / 2 - 9, h / 2 - 9, 18, 18);
  sparkCache.set(color, c);
  return c;
}

/**
 * 🎬 **이펙트 시계** — 스텝 캡처(`capture=2`)에선 게임 시계를 쓴다.
 *
 * 왜: 이 캔버스는 파티클을 **rAF 한 프레임마다** 감쇠시키는데(`p.life -= p.decay`), 스텝 캡처는
 *   프레임 한 장을 뜨는 데 ~90ms 가 걸려 rAF 가 ~11fps 로 돌아간다 → 같은 게임 1프레임(16.7ms) 사이에
 *   파티클이 5스텝씩 늙어 **게임시간보다 5배 빨리 사라진다**(종호님 2026-11-13: "롱노트 타격 이펙트가 어색하다").
 *   → 스텝 모드에선 하네스가 프레임마다 `__bmsVfxStep()` 을 호출해 **정확히 1스텝** 전진시키고,
 *     시각도 `__bmsVfxNow()`(가상 ms) 로 통일한다. (일반 플레이는 종전과 100% 동일)
 */
const vfxNow = (): number => {
  const f = (window as unknown as { __bmsVfxNow?: () => number }).__bmsVfxNow;
  return typeof f === "function" ? f() : performance.now();
};
const vfxStepMode = (): boolean => !!(window as unknown as { __bmsVfxStepMode?: boolean }).__bmsVfxStepMode;

/**
 * 🚨 **2026-11-13 종호님 결정 — 스텝 전용 시각 핵 폐기: `1`(자연 감쇠).**
 *   *"쿨밤도 어색하고 … 이 방식에 문제가 많다"* → 프레임 수 보정으로 수명을 줄이던 핵(=2)을 제거한다.
 *   이제 파티클은 **게임 시간 1:1** 로 늙는다 = 실시간 플레이와 같은 렌더 ✓
 *   (60fps 영상 = 60스텝/초 · 게임 시간 기준이므로 실시간과 동일한 수명).
 *   ⚠️ 이동도 수명도 건드리지 않는다 — 실시간과 100% 같은 계산이 정답.
 */
const STEP_DECAY_SCALE = 1;

export default function HitVfxCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const ringsRef = useRef<Ring[]>([]);
  const animRef = useRef<number>(0);
  const lastSeqRef = useRef<number>(0);
  const holdEmitRef = useRef<Map<number, number>>(new Map());
  /** 롱노트 16분음표 틱을 눈에 보이게: 직전 프레임의 콤보 값 */
  const prevComboRef = useRef(0);
  const sizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });

  const { judgmentEvents, keyMode } = useGameStore(
    useShallow((s) => ({ judgmentEvents: s.judgmentEvents, keyMode: s.keyMode })),
  );

  /** E2E 검증용 계측(터진 레인/종류). 렌더에는 영향 없음. */
  const stat = useCallback((lane: number, kind: string) => {
    try {
      const w = window as unknown as {
        __bmsVfx?: { bursts: { lane: number; kind: string; t: number }[]; frames: number };
      };
      if (!w.__bmsVfx) w.__bmsVfx = { bursts: [], frames: 0 };
      w.__bmsVfx.bursts.push({ lane, kind, t: performance.now() });
      if (w.__bmsVfx.bursts.length > 400) w.__bmsVfx.bursts.splice(0, 200);
    } catch {
      /* noop */
    }
  }, []);

  const laneCenter = useCallback(
    (lane: number) => {
      const { w, h } = sizeRef.current;
      const laneW = w / Math.max(1, keyMode);
      return { cx: (lane + 0.5) * laneW, cy: h - KEY_ZONE_HEIGHT, laneW };
    },
    [keyMode],
  );

  const room = () => Math.max(0, MAX_PARTICLES - particlesRef.current.length);

  /** 방울 하나 추가(롱노트 지속 이펙트/버스트 공용) */
  const addBubble = useCallback(
    (x: number, y: number, color: string, size: number, up: number, sway = 1) => {
      particlesRef.current.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 0.6,
        vy: -up * (0.7 + Math.random() * 0.9),
        life: 1,
        decay: 0.02 + Math.random() * 0.02,
        size,
        color,
        kind: "dot",
        rot: 0,
        spin: 0,
        sway: sway * (0.2 + Math.random() * 0.4),
      });
    },
    [],
  );

  /** 판정선 버스트 — 링 + 큰 방울 + 회전 스파크 */
  const spawnBurst = useCallback(
    (lane: number, type: "perfect" | "great" | "release") => {
      if (sizeRef.current.w <= 0) return;
      const { cx, cy, laneW } = laneCenter(lane);
      const colors = getLaneColors(keyMode);
      const color = colors[lane] ?? "#ffffff";

      const bubbleCount = type === "perfect" ? 20 : type === "great" ? 14 : 12;
      const sparkCount = type === "perfect" ? 8 : type === "great" ? 5 : 4;
      const speedMult = type === "perfect" ? 1.5 : 1.0;
      const r = Math.max(0, Math.min(bubbleCount, room()));

      for (let i = 0; i < r; i++) {
        const angle = (Math.PI * 2 * i) / Math.max(1, bubbleCount) + (Math.random() - 0.5) * 0.6;
        const speed = (2.0 + Math.random() * 4.5) * speedMult;
        particlesRef.current.push({
          x: cx + (Math.random() - 0.5) * laneW * 0.7,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.8,
          life: 1,
          decay: 0.024 + Math.random() * 0.02,
          size: (type === "perfect" ? 7 : 5) + Math.random() * 9,
          color,
          kind: "dot",
          rot: 0,
          spin: 0,
          sway: 0,
        });
      }
      // 회전하며 흩어지는 스파크(화려함 담당)
      for (let i = 0; i < Math.min(sparkCount, room()); i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
        const speed = (4 + Math.random() * 6) * speedMult;
        particlesRef.current.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          decay: 0.016 + Math.random() * 0.016,
          size: 26 + Math.random() * 34,
          color: Math.random() < 0.5 ? "#ffffff" : color,
          kind: "spark",
          rot: Math.random() * Math.PI,
          spin: (Math.random() < 0.5 ? -1 : 1) * (0.06 + Math.random() * 0.05),
          sway: 0,
        });
      }
      ringsRef.current.push({
        lane,
        bornAt: vfxNow(),
        color,
        strength: type === "perfect" ? 1 : 0.75,
      });
      stat(lane, type);
    },
    [laneCenter, keyMode, stat],
  );

  /** 롱노트를 누르는 동안: 레인 전체에서 방울이 올라온다(보글보글) */
  const spawnHoldBubbles = useCallback(
    (lane: number) => {
      if (sizeRef.current.w <= 0) return;
      const { cy, laneW } = laneCenter(lane);
      const colors = getLaneColors(keyMode);
      const color = colors[lane] ?? "#ffffff";
      const count = Math.min(4, room());
      for (let i = 0; i < count; i++) {
        const x = (lane + 0.1 + Math.random() * 0.8) * laneW;
        addBubble(x, cy - Math.random() * 24, color, 5 + Math.random() * 16, 1.1);
      }
      stat(lane, "hold");
    },
    [laneCenter, keyMode, addBubble, stat],
  );

  /** 16분음표 틱 — 콤보가 오르는 순간 작은 방울이 터진다(콤보 상승이 눈에 보이게) */
  const spawnTickPop = useCallback(
    (lane: number) => {
      if (sizeRef.current.w <= 0) return;
      const { cx, cy, laneW } = laneCenter(lane);
      const colors = getLaneColors(keyMode);
      const color = colors[lane] ?? "#ffffff";
      addBubble(cx, cy, color, 8 + Math.random() * 6, 1.6, 0.6);
      addBubble(cx + (Math.random() - 0.5) * laneW * 0.4, cy - 6, "#ffffff", 5, 1.9, 0.4);
      stat(lane, "tick");
    },
    [laneCenter, keyMode, addBubble, stat],
  );

  // 새 판정(내가 처리한 seq 이후)마다 이펙트 — 동시에 두 손가락이 들어와도 각각 터진다
  useEffect(() => {
    const fresh = judgmentEvents.filter((e) => (e.seq ?? 0) > lastSeqRef.current);
    for (const ev of fresh) {
      lastSeqRef.current = Math.max(lastSeqRef.current, ev.seq ?? 0);
      if (ev.type === "miss") continue;
      spawnBurst(ev.lane, ev.type);
    }
  }, [judgmentEvents, spawnBurst]);

  /** 🎬 스텝 캡처: rAF 는 **그리기만**, 전진은 하네스가 프레임마다 1스텝(아래 `__bmsVfxStep`) */
  const advanceRef = useRef(true);

  const render = useCallback((advance: boolean) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }

    const now = vfxNow();
    const { w: W, h: H, dpr } = sizeRef.current;
    const state = useGameStore.getState();
    const colors = getLaneColors(state.keyMode);
    const laneCount = Math.max(1, state.keyMode);
    const laneW = W / laneCount;
    const judgeY = H - KEY_ZONE_HEIGHT;

    // 롱노트 지속 이펙트 — 홀드 중인 레인 전체가 보글보글, 떼면 마무리 버스트
    const holds = state.activeHolds;
    const heldLanes = new Set<number>();
    for (const laneStr of Object.keys(holds)) {
      const lane = parseInt(laneStr);
      heldLanes.add(lane);
      const last = holdEmitRef.current.get(lane) ?? 0;
      if (now - last >= HOLD_EMIT_INTERVAL_MS) {
        holdEmitRef.current.set(lane, now);
        spawnHoldBubbles(lane);
      }
    }
    for (const lane of Array.from(holdEmitRef.current.keys())) {
      if (!heldLanes.has(lane)) {
        holdEmitRef.current.delete(lane);
        spawnBurst(lane, "release");
      }
    }
    // 16분음표 틱(콤보 상승) → 눈에 보이는 방울
    if (state.combo !== prevComboRef.current) {
      if (state.combo > prevComboRef.current && heldLanes.size > 0) {
        for (const lane of heldLanes) spawnTickPop(lane);
      }
      prevComboRef.current = state.combo;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 홀드 중인 레인의 판정선 글로우 바
    for (const lane of heldLanes) {
      const color = colors[lane] ?? "#ffffff";
      const pulse = 0.35 + 0.25 * Math.sin(now / 90);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createLinearGradient(0, judgeY - 30, 0, judgeY + 12);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, hexToRgba(color, pulse));
      ctx.fillStyle = g;
      ctx.fillRect(lane * laneW + 4, judgeY - 30, laneW - 8, 42);
      ctx.restore();
    }

    // 판정선 링 — "터치한 그 레인, 그 타이밍"에 터졌다는 표시
    const rings = ringsRef.current.filter((r) => now - r.bornAt < RING_LIFE_MS);
    ringsRef.current = rings;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const r of rings) {
      const p = (now - r.bornAt) / RING_LIFE_MS;
      const cx = (r.lane + 0.5) * laneW;
      ctx.globalAlpha = (1 - p) * r.strength;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 5 * (1 - p) + 0.8;
      ctx.beginPath();
      ctx.ellipse(cx, judgeY, laneW * (0.4 + p * 1.15), 18 + p * 46, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (p < 0.4) {
        ctx.globalAlpha = (1 - p / 0.4) * r.strength;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.ellipse(cx, judgeY, laneW * 0.5 * (1 - p), 12 * (1 - p), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 파티클(스프라이트 drawImage — shadowBlur 없음)
    const alive: Particle[] = [];
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    /**
     * 🎬 스텝 캡처 잔상 보정 (2026-11-13 종호님: *"실제 플레이에 비해 잔상이 오래 남고"*)
     *   파티클 **수명**이 프레임 수 기반이라, 120Hz 실플레이는 1초에 120스텝 늙는데 60fps 녹화본은 60스텝만
     *   늙는다 → 영상 잔상이 실플레이보다 2배 길게 남는다.
     *   ⚠️ 이동(위치 적분)까지 2배로 돌리면 궤적이 툭툭 끊겨 오히려 어색해진다(2026-11-13 종호님 재지적)
     *   → **이동은 1스텝(60fps 그대로)**, 수명만 `STEP_DECAY_SCALE` 배로 줄인다.
     */
    const inStep = !advanceRef.current;
    const subSteps = advance ? 1 : 0;
    const lifeScale = advance && inStep ? STEP_DECAY_SCALE : 1;
    for (const p of particlesRef.current) {
      for (let s = 0; s < subSteps; s++) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.kind === "spark" ? 0.22 : 0.045;
        p.vx *= p.kind === "spark" ? 0.955 : 0.985;
        if (p.sway) p.x += Math.sin((p.y + p.sway * 100) / 26) * p.sway;
        if (p.spin) p.rot += p.spin;
        p.life -= p.decay * lifeScale;
      }
      if (p.life <= 0) continue;

      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.kind === "spark") {
        const sprite = sparkSprite(p.color);
        if (sprite) {
          const len = p.size * (0.6 + p.life * 0.7);
          const th = Math.max(3, p.size * 0.22);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.drawImage(sprite, -len / 2, -th / 2, len, th);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      } else {
        const sprite = glowSprite(p.color);
        if (sprite) {
          const r = Math.max(1, p.size * (0.45 + p.life * 0.75));
          ctx.drawImage(sprite, p.x - r, p.y - r, r * 2, r * 2);
        }
      }
      alive.push(p);
    }
    ctx.restore();
    particlesRef.current = alive;

    try {
      const w = window as unknown as { __bmsVfx?: { frames: number } };
      if (w.__bmsVfx) w.__bmsVfx.frames++;
    } catch {
      /* noop */
    }
  }, [spawnBurst, spawnHoldBubbles, spawnTickPop, keyMode]);

  /** rAF 루프(일반 플레이) — 스텝 캡처에선 **아무것도 안 한다**(전진·그리기 모두 하네스가 호출) */
  const animate = useCallback(() => {
    if (advanceRef.current) render(true);
    animRef.current = requestAnimationFrame(animate);
  }, [render]);

  useEffect(() => {
    if (vfxStepMode()) advanceRef.current = false;      // 🎬 스텝 캡처: rAF 는 그리기만
    animRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animRef.current);
  }, [animate]);

  /** 🎬 하네스가 프레임을 하나 완성할 때마다 **정확히 1스텝** 전진(실시간 아님) */
  useEffect(() => {
    if (!vfxStepMode()) return;
    const w = window as unknown as Record<string, unknown>;
    w.__bmsVfxStep = () => render(true);
    return () => { delete w.__bmsVfxStep; };
  }, [render]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        sizeRef.current = { w: width, h: height, dpr };
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="absolute inset-0 pointer-events-none z-10">
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%" }}
      />
    </div>
  );
}

/** "#rrggbb" → rgba(...) */
function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}
