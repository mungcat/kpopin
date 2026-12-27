import { useEffect, useRef, useCallback } from "react";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { getLaneColors, BASE_NOTE_FALL_TIME, KEY_ZONE_HEIGHT } from "../utils/chart";
import { feverLevelForCombo, feverSpeedMult } from "../utils/fever";
import { rampedSpeedMult } from "../utils/speedRamp";
import { capTouchLanes, isSevenKeyBoundaryTouch, lanesAtTouchX } from "../utils/touchLanes";
/**
 * 노트 높이 — **레인 폭에 비례**해야 한다(고정 px 금지).
 * ⚠️ 고정 20px 이던 시절: 폰(폭 390 → 레인 78px)에서는 20px 이 딱 맞았지만,
 *    녹화용 넓은 뷰포트(폭 720 → 레인 144px)에서는 노트가 6:1 로 **납작**해져
 *    "녹화 영상이 실제 모바일 플레이보다 못생기고 노트가 가늘다"는 신고로 이어졌다(2026-10).
 *    레인 폭의 0.26배(78 * 0.26 ≈ 20px)로 두면 **어느 화면 폭에서도 모바일과 같은 모양**이 된다.
 */
const NOTE_HEIGHT_RATIO = 0.26;
const NOTE_HEIGHT_MIN = 14;
const NOTE_HEIGHT_MAX = 44;
const noteHeightFor = (laneW: number): number =>
  Math.max(NOTE_HEIGHT_MIN, Math.min(NOTE_HEIGHT_MAX, laneW * NOTE_HEIGHT_RATIO));

interface NoteCanvasProps {
  /** isDrag=true면 손가락을 떼지 않고 레인을 지나가며 들어온 입력(오투잼 모바일 방식) */
  onLaneTouchStart?: (laneIndex: number, isDrag?: boolean, eventWallMs?: number) => void;
  onLaneTouchEnd?: (laneIndex: number, eventWallMs?: number) => void;
}

/**
 * 노트 레인 렌더러.
 *
 * ⚠️ 성능: 예전에는 스토어를 컴포넌트로 구독해 `currentTime`이 갱신될 때마다(60fps) React가
 * 리렌더되고 그 안에서 캔버스를 다시 그렸다. 게임이 흐를수록 판정 이벤트/파티클이 쌓이면
 * 리렌더 비용이 커져 노트가 박자마다 밀리는 현상이 심해졌다(사용자 신고).
 * 이제는 **컴포넌트는 스토어를 구독하지 않고**, 자체 rAF 루프에서 스토어 스냅샷을 읽어
 * 캔버스만 다시 그린다 → 프레임 경로에 React 렌더가 없다.
 */
export default function NoteCanvas({ onLaneTouchStart, onLaneTouchEnd }: NoteCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // pointerId → 그 손가락이 누르고 있는 레인들. 7키 플레이 터치는 경계에서 2레인이 될 수 있다.
  const activeTouches = useRef<Map<number, { lanes: Set<number>; boundary: boolean }>>(new Map());

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 매 프레임 최신 상태를 직접 읽는다(구독 X)
    const {
      activeNotes,
      activeHolds,
      currentTime,
      laneActive,
      bpm,
      gameStarted,
      startOffset,
      keyMode,
    } = useGameStore.getState();
    const { scrollSpeed } = useConfigStore.getState();
    // ⚡ 피버 단계(콤보에서 파생)만큼 노트가 빨리 내려온다.
    const feverLevel = feverLevelForCombo(useGameStore.getState().combo);

    const LANE_COUNT = keyMode;
    const LANE_COLORS = getLaneColors(keyMode);
    // ⚡ 피버 배수는 **램프**를 거쳐 적용한다 — 승급 순간에 낙하 시간이 순간적으로 바뀌면
    //    떠 있는 노트가 한 프레임에 점프해 "속도가 끊긴다"(speedRamp.ts 주석 참고).
    // ⚠️ 속도 램프는 **벽시계(performance.now) 고정** — 가상 시계(스텝 캡처)를 섞으면 램프 상태가
    //    실시간으로 초기화된 값과 어긋나 k = 1 - exp(-dt/TAU) 가 -Infinity/NaN 이 된다(2026-11-13 실측).
    const speedMult = rampedSpeedMult(feverSpeedMult(feverLevel), performance.now());
    const effectiveNoteFallTime = BASE_NOTE_FALL_TIME / (scrollSpeed * speedMult);

    const W = canvas.width;
    const H = canvas.height;
    const laneW = W / LANE_COUNT;
    const noteH = noteHeightFor(laneW); // 레인 폭 비례 노트 높이(고정 px 금지)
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

      // ⚠️ 캔버스 shadowBlur/그라디언트는 모바일 GPU에서 매우 비싸다(화면에 보이는 노트 수에 따라
      //    프레임이 출렁여 "간헐적 프레임드랍"으로 체감된다, 사용자 신고).
      //    대신 단색 + 가산 합성(lighter) 겹치기로 같은 느낌을 훨씬 싸게 낸다.
      ctx.fillStyle = (isActive || isHolding)
        ? color + (isHolding ? "cc" : "88")
        : "rgba(20, 20, 50, 0.75)";
      ctx.beginPath();
      ctx.roundRect(keyX, keyY, keyW, keyH, 6);
      ctx.fill();

      if (isActive || isHolding) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = color + (isHolding ? "55" : "33");
        ctx.beginPath();
        ctx.roundRect(keyX - 2, keyY - 2, keyW + 4, keyH + 4, 8);
        ctx.fill();
        ctx.restore();
      }

      ctx.strokeStyle = (isActive || isHolding) ? color : "rgba(80, 80, 180, 0.45)";
      ctx.lineWidth = (isActive || isHolding) ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(keyX, keyY, keyW, keyH, 6);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(255, 95, 162, 0.4)";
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

      if (headY < 0 || tailY > playH + noteH) continue;

      const bodyTop = Math.max(0, tailY);
      const bodyBottom = Math.min(playH, headY);
      if (bodyBottom <= bodyTop) continue;

      // 그라디언트/그림자 대신 2겹 사각형(실루엣 + 밝은 코어) — 훨씬 싸고 거의 같아 보인다
      ctx.fillStyle = color + "30";
      ctx.fillRect(x + 5, bodyTop, laneW - 10, bodyBottom - bodyTop);
      ctx.fillStyle = color + "a8";
      ctx.fillRect(x + 10, bodyTop, laneW - 20, bodyBottom - bodyTop);

      if (tailY >= 0 && tailY < playH) {
        ctx.fillStyle = color + "70";
        ctx.beginPath();
        ctx.roundRect(x + 7, tailY, laneW - 14, 5, [3, 3, 0, 0]);
        ctx.fill();
      }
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
        ctx.fillStyle = color + "22";
        ctx.fillRect(x + 5, bodyTop, laneW - 10, playH - bodyTop);
        ctx.fillStyle = color + "8a";
        ctx.fillRect(x + 9, bodyTop, laneW - 18, playH - bodyTop);

        if (tailY >= 0 && tailY < playH) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.fillStyle = color + "dd";
          ctx.beginPath();
          ctx.roundRect(x + 7, tailY, laneW - 14, 8, [4, 4, 0, 0]);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // --- Note heads (tap + hold head) ---
    for (const note of activeNotes) {
      const laneIndex = note.key - 1;
      const x = laneIndex * laneW;
      const timeDiff = note.time - currentTime;
      const progress = 1 - timeDiff / effectiveNoteFallTime;
      const noteY = progress * playH - noteH / 2;

      if (noteY < -noteH || noteY > H) continue;

      const color = LANE_COLORS[laneIndex] || "#ffffff";
      const isHold = (note.duration ?? 0) > 0;

      // 노트 헤드: 단색 + 가산 글로우(그림자 없음)
      {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = color + (isHold ? "44" : "2e");
        ctx.beginPath();
        ctx.roundRect(x + 1, noteY - noteH * 0.15, laneW - 2, noteH * 1.3, 6);
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = isHold ? color : color + "e0";
      ctx.beginPath();
      if (isHold) {
        ctx.roundRect(x + 4, noteY, laneW - 8, noteH, [4, 4, 0, 0]);
      } else {
        ctx.roundRect(x + 4, noteY, laneW - 8, noteH, 4);
      }
      ctx.fill();

      // 상단 하이라이트(그라디언트 대체)
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(x + 6, noteY + noteH * 0.1, laneW - 12, Math.max(3, noteH * 0.2));

      ctx.strokeStyle = isHold ? color : "rgba(255,255,255,0.35)";
      ctx.lineWidth = isHold ? 2 : 1;
      ctx.beginPath();
      if (isHold) {
        ctx.roundRect(x + 4, noteY, laneW - 8, noteH, [4, 4, 0, 0]);
      } else {
        ctx.roundRect(x + 4, noteY, laneW - 8, noteH, 4);
      }
      ctx.stroke();

      if (isHold) {
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        const midY = noteY + noteH / 2 - 1.5;
        ctx.fillRect(x + 8, midY, laneW - 16, 3);
      }
    }
  }, []);

  // 자체 rAF 루프 — React 리렌더 없이 캔버스만 갱신
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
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

  /**
   * 드래그 판정 여유: 새 레인 **중심에서 레인 폭의 이 비율 이내**로 들어와야 드래그로 인정한다.
   * (0.3 → 경계를 20% 이상 넘어가야 함) 값이 작을수록 드래그가 둔해지고,
   * 크면 손가락 미세 흔들림에도 옆 레인 노트를 먹어버린다.
   */
  const DRAG_DEAD_ZONE = 0.3;

  const otherActiveLanes = useCallback((pointerId: number): Set<number> => {
    const lanes = new Set<number>();
    for (const [id, touch] of activeTouches.current) {
      if (id === pointerId) continue;
      for (const lane of touch.lanes) lanes.add(lane);
    }
    return lanes;
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const state = useGameStore.getState();
      const rect = canvas.getBoundingClientRect();
      // 🎹 7키 플레이 터치만 버튼 사이 경계에서 인접 2레인을 동시에 누른다.
      //    5키·에디터 녹음·PC 마우스는 기존처럼 1레인이다.
      const boundary = isSevenKeyBoundaryTouch({
        keyMode: state.keyMode,
        mode: state.mode,
        pointerType: e.pointerType,
      });
      const desired = lanesAtTouchX({
        relX: e.clientX - rect.left,
        width: rect.width,
        laneCount: state.keyMode,
        boundary,
      });
      const lanes = boundary
        ? capTouchLanes(desired, otherActiveLanes(e.pointerId))
        : desired;
      // ⚠️ 터치에는 setPointerCapture를 쓰지 않는다: iOS/안드로이드에서 이미 다른 손가락이
      //    캡처된 상태에서 새 손가락을 캡처하면 이벤트가 엇갈려 **한쪽 터치가 씹히는** 문제가 있다.
      //    (레인 컨테이너가 화면 전체를 덮고 있어 캡처 없이도 좌표를 정확히 얻는다)
      if (e.pointerType !== "touch") {
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      }
      activeTouches.current.set(e.pointerId, { lanes: new Set(lanes), boundary });
      for (const lane of lanes) onLaneTouchStart?.(lane, false, e.timeStamp);
    },
    [onLaneTouchStart, otherActiveLanes]
  );

  const endPointer = useCallback(
    (pointerId: number, eventWallMs?: number) => {
      const touch = activeTouches.current.get(pointerId);
      if (!touch) return;
      activeTouches.current.delete(pointerId);
      const stillHeld = otherActiveLanes(pointerId);
      for (const lane of touch.lanes) {
        // 7키 경계 터치에서는 같은 레인을 다른 손가락도 누르고 있으면 마지막 손가락이
        // 뗄 때만 놓는다(롱노트 홀드가 중간에 끊기지 않게). 그 외 입력은 기존 동작 유지.
        if (touch.boundary && stillHeld.has(lane)) continue;
        onLaneTouchEnd?.(lane, eventWallMs);
      }
    },
    [onLaneTouchEnd, otherActiveLanes]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => endPointer(e.pointerId, e.timeStamp),
    [endPointer]
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => endPointer(e.pointerId, e.timeStamp),
    [endPointer]
  );

  /**
   * 안전망: 캡처를 쓰지 않으므로 컨테이너 밖에서 손가락을 떼면 pointerup을 못 받을 수 있다.
   * window에서 pointerup/pointercancel을 받아 눌린 레인이 남지 않게 정리한다(홀드가 안 풀리는 사고 방지).
   */
  useEffect(() => {
    const onUp = (e: PointerEvent) => endPointer(e.pointerId, e.timeStamp);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [endPointer]);

  // 드래그 입력 (오투잼 모바일 방식): 손가락을 떼지 않고 레인 사이를 지나가면
  // 지나간 레인의 노트를 그 시점 기준으로 판정한다 — 타이밍만 맞으면 인정.
  // 단, 롱노트를 누르고 있는 중이면 손가락이 살짝 밀려도 홀드를 놓지 않는다(놓으면 미스로 끊김).
  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const touch = activeTouches.current.get(e.pointerId);
      if (!touch) return; // 눌려 있는 손가락만 추적
      const canvas = canvasRef.current;
      if (!canvas) return;
      // 🎵 홀드 보호: 롱노트를 **누르고 있는 동안**에는 손가락이 살짝 밀려도 홀드를 놓지 않는다.
      //    (놓으면 롱노트가 미스로 끊긴다)
      // ⚠️⚠️ 단, **이미 끝난(endTime 을 지난) 홀드는 막지 않는다.**
      //    종전엔 "activeHolds 에 있으면 무조건" 이어서, 롱노트가 끝난 뒤 손가락을 떼지 않고
      //    옆 레인으로 미끄러지면 홀드는 endTime+MISS_WINDOW(230ms)까지 살아 있으므로
      //    레인 변경이 통째로 무시됐다 → 그 노트는 아무 판정 없이 미스로 남았다
      //    (2026-10 신고: "롱노트 끝나고 다음 노트 미끄러져 치기가 미스가 잘 난다").
      //    끝난 홀드는 그냥 지나가게 허용하고, onLaneTouchEnd 가 조용히 정리(releaseHoldSilent)한다.
      const holdState = useGameStore.getState();
      const holding = [...touch.lanes].some((lane) => {
        const activeHold = holdState.activeHolds[lane];
        return !!activeHold && holdState.currentTime < activeHold.endTime;
      });
      if (holding) return;

      const laneCount = holdState.keyMode;
      const rect = canvas.getBoundingClientRect();
      const desired = lanesAtTouchX({
        relX: e.clientX - rect.left,
        width: rect.width,
        laneCount,
        boundary: touch.boundary,
        currentLanes: touch.lanes,
      });
      const nextLanes = touch.boundary
        ? capTouchLanes(desired, otherActiveLanes(e.pointerId))
        : desired;
      const next = new Set(nextLanes);
      const same = next.size === touch.lanes.size && [...next].every((lane) => touch.lanes.has(lane));
      if (same) return;

      if (!touch.boundary) {
        // 기존 1레인 드래그의 미세 흔들림 방지 규칙은 그대로 둔다.
        const lane = nextLanes[0];
        if (lane === undefined) return;
        const laneW = rect.width / laneCount;
        const centerDist = Math.abs(e.clientX - (rect.left + (lane + 0.5) * laneW));
        if (centerDist > laneW * DRAG_DEAD_ZONE) return;
      }

      const removed = [...touch.lanes].filter((lane) => !next.has(lane));
      const added = nextLanes.filter((lane) => !touch.lanes.has(lane));
      activeTouches.current.set(e.pointerId, { lanes: next, boundary: touch.boundary });
      const stillHeld = otherActiveLanes(e.pointerId);
      for (const lane of removed) {
        if (touch.boundary && stillHeld.has(lane)) continue;
        onLaneTouchEnd?.(lane, e.timeStamp);
      }
      for (const lane of added) onLaneTouchStart?.(lane, true, e.timeStamp);
    },
    [onLaneTouchStart, onLaneTouchEnd, otherActiveLanes]
  );

  return (
    <div
      ref={containerRef}
      className="absolute inset-0"
      style={{ touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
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
