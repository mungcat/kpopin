import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore } from "../store/gameStore";
import { feverLevelForCombo, feverTier, type FeverEvent } from "../utils/fever";

/** 버스트 연출 길이(ms) — index.css 의 kp-fever-* 키프레임과 맞춘다. */
const BURST_MS = 900;
/** 이 시간보다 오래된 이벤트는 재생하지 않는다(화면 재진입 시 옛 버스트 재생 방지) */
const FRESH_MS = 1500;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  } catch {
    return false;
  }
}

/**
 * ⚡ 피버 **버스트**(승급 연출) — 노트 레인 **뒤**에 깔린다(GamePage 에서 NoteCanvas 앞에 마운트).
 *
 * ⚠️ 설계 원칙(2026-10 사용자 피드백으로 전면 슬림화):
 *  1. **노트를 절대 가리지 않는다** — 중앙(레인/판정선)은 완전히 투명, 연출은 화면 **가장자리 비네트**와
 *     얇은 링, 그리고 **상단 영역**의 텍스트뿐. (예전 버전은 화면 전체 플래시 + 170vmax 회전 광선 +
 *     파티클 20개라 노트가 안 보이고 프레임까지 밀렸다)
 *  2. **합성 비용 최소** — 큰 그라디언트의 transform 애니메이션/box-shadow 글로우/다수 파티클을 전부 제거.
 *     남긴 것은 (a) 정적 그라디언트 1장의 opacity (b) 얇은 테두리 링 2개 (c) 작은 텍스트의 scale —
 *     모두 합성기(compositor)가 처리하는 opacity/transform 만 쓴다.
 *  3. `prefers-reduced-motion` 이면 연출을 통째로 생략한다(배지만 유지).
 *  ⚠️ 게임 시각/프레임을 건드리지 않는다(순수 DOM 오버레이).
 */
export function FeverBurst() {
  const feverEvent = useGameStore((s) => s.feverEvent);
  const [burst, setBurst] = useState<FeverEvent | null>(null);
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!feverEvent || feverEvent.id === lastIdRef.current) return;
    lastIdRef.current = feverEvent.id;
    // 화면을 다시 열었을 때 지난 버스트가 되살아나지 않게 최신 이벤트만 재생한다.
    if (Date.now() - feverEvent.timestamp > FRESH_MS) return;
    if (prefersReducedMotion()) return;
    setBurst(feverEvent);
    const t = window.setTimeout(() => setBurst(null), BURST_MS);
    return () => window.clearTimeout(t);
  }, [feverEvent]);

  if (!burst) return null;

  // ⚠️ 루트 요소의 `key` 를 이벤트 id 로 바꿔야 React 가 요소를 다시 만들어 CSS 애니메이션이 재생된다.
  //    (key 가 없으면 두 번째 승급부터 애니메이션이 `forwards` 로 끝난 상태 그대로라 아무것도 안 보인다)
  return (
    <div
      key={burst.id}
      className="absolute inset-0 z-0 pointer-events-none overflow-hidden"
      style={{ contain: "paint" }}
      data-testid="fever-burst"
      data-level={burst.level}
    >
      {/* 가장자리 비네트 — 중앙 45%는 완전 투명이라 레인/노트를 가리지 않는다 */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse at 50% 50%, transparent 45%, ${burst.color}88 100%)`,
          animation: `kp-fever-vignette ${BURST_MS}ms ease-out forwards`,
        }}
      />
      {/* 얇은 링 2개 — 글로우(box-shadow) 없이 테두리만. 노트보다 뒤에 깔린다 */}
      {[0, 200].map((delay, i) => (
        <div
          key={i}
          className="absolute left-1/2 top-1/2 rounded-full"
          style={{
            width: "44vmin",
            height: "44vmin",
            border: `4px solid ${burst.color}`,
            animation: `kp-fever-ring ${BURST_MS}ms ease-out ${delay}ms forwards`,
          }}
        />
      ))}
      {/* 텍스트는 상단 영역(노트가 막 나오는 곳)에만 — 중앙 레인은 비워 둔다 */}
      <div className="absolute left-0 right-0 top-[13%] flex justify-center">
        <div className="text-center whitespace-nowrap" style={{ animation: `kp-fever-text ${BURST_MS}ms ease-out forwards` }}>
          <div
            className="font-black tracking-[0.14em]"
            style={{
              fontSize: "clamp(18px, 6.5vmin, 40px)",
              color: "#fff",
              textShadow: `0 0 12px ${burst.color}cc`,
            }}
          >
            {burst.label}
          </div>
          <div
            className="font-black leading-none"
            style={{
              fontSize: "clamp(22px, 8vmin, 52px)",
              color: burst.color,
              textShadow: `0 0 14px ${burst.color}aa`,
            }}
          >
            x{burst.comboMult}
          </div>
          <div
            className="font-bold tracking-[0.3em] text-white/70 mt-0.5"
            style={{ fontSize: "clamp(8px, 2vmin, 11px)" }}
          >
            SPEED ×{burst.speed.toFixed(1)}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * ⚡ 피버 **배지** — 상단 구석의 상시 HUD(현재 단계·콤보 배수·속도). 노트를 가리지 않는다.
 * z-10 으로 올려 노트 위에 뜨되, z-20 인 시작/정지 오버레이 아래에 오게 한다.
 */
export function FeverBadge() {
  const { combo, gameStarted } = useGameStore(useShallow((s) => ({ combo: s.combo, gameStarted: s.gameStarted })));
  const tier = feverTier(feverLevelForCombo(combo));
  if (!gameStarted || !tier) return null;

  return (
    <div className="absolute top-2 left-0 right-0 z-10 flex justify-center pointer-events-none" data-testid="fever-badge">
      <div
        className="flex items-center gap-2 px-3 py-1 rounded-full"
        style={{
          background: "rgba(10,6,20,0.72)",
          border: `1px solid ${tier.color}`,
          animation: "kp-fever-badge 1.1s ease-in-out infinite",
        }}
      >
        <span className="text-[11px] sm:text-xs font-black tracking-widest" style={{ color: tier.color }}>
          ⚡ {tier.label}
        </span>
        <span className="text-[11px] sm:text-xs font-black tabular-nums text-white">x{tier.combo}</span>
        <span className="text-[9px] sm:text-[10px] font-bold tracking-wider text-white/55 tabular-nums">
          SPEED ×{tier.speed.toFixed(1)}
        </span>
      </div>
    </div>
  );
}
