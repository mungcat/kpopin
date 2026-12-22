import { useEffect, useRef, useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore, spawnNote } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import {
  resolveLaneKeyCodes,
  BASE_NOTE_FALL_TIME,
  MISS_WINDOW,
  PERFECT_WINDOW,
  GREAT_WINDOW,
  holdTickInterval,
} from "../utils/chart";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { gameClock, livePlayTime, livePlayTimeAt, normalizeEventTimeStamp } from "../utils/gameClock";
import { captureMode } from "../utils/captureParams";
import { feverLevelForCombo, feverSpeedMult } from "../utils/fever";
import { rampedSpeedMult, resetSpeedRamp } from "../utils/speedRamp";

interface GameEngineProps {
  playerRef: React.MutableRefObject<YouTubePlayer | null>;
}

interface EditorPress {
  wallStart: number;
  videoTime: number;
}

/**
 * 🏁 영상 종료 후 리절트까지의 최소 대기(초) — "영상재생 후 1초 대기하고 리절트" (2026-10 사용자 요청).
 * 영상이 멈춘 시점부터 이 시간이 지나면 결과 화면으로 넘어간다.
 */
const RESULT_DELAY_AFTER_VIDEO_SEC = 1.0;
/**
 * 🎵 영상 종료 후 **롱노트 완주**를 기다려 주는 최대 시간(초).
 * 곡이 끝나도 롱노트를 잡고 있으면 그 롱노트가 끝나는 시각까지 게임을 유지한다.
 * ⚠️ 2026-10 재수정: 예전엔 4초 상한이라 **영상보다 4초 넘게 긴 롱노트는 잘렸다**(사용자 재신고
 *    "롱노트 종료가 짤리는 곡이 몇 개 있다"). 이제 **진행 중인 홀드의 실제 endTime** 기준으로 재고,
 *    상한을 15초로 넉넉히 둔다(홀드가 살아 있다 = 노트가 이미 나왔다 → 기다려도 방치가 아니다).
 *    기다리지 않는 경우는 **잡고 있는 롱노트가 없을 때**뿐이다(영상이 노트 나오기 전에 끝난 구간).
 */
const MAX_HOLD_TAIL_SEC = 15.0;

/**
 * 🐢 스킵(구간 뛰어넘기) 파라미터 — **한 곳에서만 정의**한다.
 *
 * `SKIP_LEAD_SEC` 는 두 곳에서 같이 쓴다:
 *  ① 도착점 = 구간 끝 − 2초 (노트가 내려오기 전에 여유)
 *  ② **버튼 표시 조건** = 남은 시간 > 2초
 *  → 둘이 다르면 "누르면 오히려 시간이 늘어나는" 구간이 생긴다.
 *     남은 시간이 2초 이하면 도착점이 현재 위치보다 **뒤**라서 스킵이 손해다
 *     (2026-11-09 종호님: *"스킵버튼은 2초이내로 남았으면 사라지게해 오히려 그때누르면 시간이 늘어나자나"*).
 */
const SKIP_LEAD_SEC = 2.0;

export default function GameEngine({ playerRef }: GameEngineProps) {
  // 필요한 값만 구독한다(useShallow) — 스토어는 currentTime을 60fps로 갱신하므로
  // 전체 구독이면 매 프레임 모든 컴포넌트가 리렌더된다.
  const {
    mode,
    chart,
    isVideoReady,
    gameStarted,
    setCurrentTime,
    addActiveNote,
    hitNote,
    setLaneActive,
    setPressedLane,
    addRecordedNote,
    processPlayHit,
    processHoldRelease,
    startHold,
    resolveHold,
    releaseHoldSilent,
    addHoldTick,
    setMode,
    videoId,
    keyMode,
    breakSkipToken,     // 🐢 Phase 5 — 간주 스킵 요청 토큰(올라가면 시크 실행)
  } = useGameStore(
    useShallow((s) => ({
      mode: s.mode,
      chart: s.chart,
      isVideoReady: s.isVideoReady,
      gameStarted: s.gameStarted,
      breakSkipToken: s.breakSkipToken,
      setCurrentTime: s.setCurrentTime,
      addActiveNote: s.addActiveNote,
      hitNote: s.hitNote,
      setLaneActive: s.setLaneActive,
      setPressedLane: s.setPressedLane,
      addRecordedNote: s.addRecordedNote,
      processPlayHit: s.processPlayHit,
      processHoldRelease: s.processHoldRelease,
      startHold: s.startHold,
      resolveHold: s.resolveHold,
      releaseHoldSilent: s.releaseHoldSilent,
      addHoldTick: s.addHoldTick,
      setMode: s.setMode,
      videoId: s.videoId,
      keyMode: s.keyMode,
    })),
  );

  const { scrollSpeed, globalOffset, autoPlay, laneKeyMap } = useConfigStore();

  // ⚡ 피버 단계는 콤보에서 파생한다(별도 상태 없음) → 콤보가 임계치를 넘으면
  //    이 값이 바뀌고, 아래 낙하 시간이 줄어 노트가 그만큼 빨리 내려온다.
  const feverLevel = useGameStore((s) => feverLevelForCombo(s.combo));

  // 피버 단계만큼 낙하 시간을 나눈다(단계당 속도 +0.5배 = 낙하 시간 1/1.5 …).
  const effectiveNoteFallTime = BASE_NOTE_FALL_TIME / (scrollSpeed * feverSpeedMult(feverLevel));

  /**
   * ⚠️⚠️ 낙하 시간은 **ref 로 전달**하고 useCallback 의존성에 넣지 않는다.
   *
   * 피버 승급(콤보 100/300/500/1000/2000) 때마다 `feverLevel` 이 바뀌는데, 이걸
   * `spawnNotes` 의 deps 에 넣으면 → `gameLoop` 재생성 → 아래 시작 effect 의 deps(`gameLoop`)가
   * 바뀌어 **게임 루프가 통째로 리셋**된다. 그 리셋은 `spawnedNoteIds.clear()`(노트 재스폰),
   * `gameClock.reset()`(시각 0 되감기), 실제 영상이면 `primeAndSync()` 재실행(=2.2초 캘리브레이션
   * 게이트 재진입, 노트 숨김·시계 정지)까지 한다
   * → "피버 이펙트가 뜰 때 화면이 멈추고 싱크가 밀린다"(2026-10 사용자 신고 · 실측 확정 치명 버그).
   * ref 로만 읽으면 게임 루프 정체성이 유지되어 승급 순간에도 스폰만 조용히 빨라진다.
   */
  const fallTimeRef = useRef(effectiveNoteFallTime);
  // ⚠️ 렌더 시점에 대입하지 않는다 — 승급 리렌더가 램프값을 **점프값으로 덮어써** 버린다.
  //    실제 갱신은 gameLoop 안에서 매 프레임 rampedSpeedMult 로 한다(아래).

  const spawnedNoteIds = useRef<Set<string>>(new Set());
  const animFrameRef = useRef<number>(0);
  const lastMissCheckRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const startTimeRef = useRef<number | null>(null);
  const editorPressRef = useRef<Map<number, EditorPress>>(new Map());
  const autoHoldEndRef = useRef<Map<string, { lane: number; endTime: number }>>(new Map());
  /**
   * 홀드로 시작한 누름이 아직 살아 있는 레인.
   * 홀드 어시스트(같은 레인의 다음 노트 자동 이어받기)를 **롱노트를 누른 손가락**에만 적용하기 위한 것.
   * (예전엔 "누르고 있으면 무조건"이라 일반 탭 뒤 손가락이 잠깐 남아 있어도 다음 노트를 흡수했다
   *  → 트릴/8비트에서 한쪽 터치가 씹히고 판정이 엉뚱한 레인에서 터지는 원인)
   */
  const holdEngagedRef = useRef<Set<number>>(new Set());
  /** 채보의 마지막 노트 종료 시각 — 매 프레임 reduce하지 않도록 캐시(차트가 바뀔 때만 계산) */
  const lastNoteEndRef = useRef(0);
  /** 영상 시각 비동기 폴링이 진행 중인지(중복 요청 방지) */
  const pollInFlightRef = useRef(false);
  /** 영상 종료 상태 확인 스로틀 */
  const lastStateCheckRef = useRef(0);
  /**
   * 곡 시작 직후의 '정확도 우선(await)' 구간 시작 시각.
   * 이 구간(0.9초)은 기다려서 시각을 즉시 붙이고, 이후는 논블로킹 폴링으로 프레임을 지킨다.
   */
  const warmStartRef = useRef(0);
  /**
   * 시작 전 캘리브레이션(SYNC) 게이트.
   * done=false 인 동안 gameLoop는 **노트 스폰·판정·미스 판정을 전부 건너뛴다** →
   * "시각을 맞추는 중인데 노트가 이미 떨어져 있는" 상태가 아예 만들어지지 않는다.
   */
  const syncRef = useRef<{ done: boolean; t: number }>({ done: true, t: 0 });
  const gameEndScheduledRef = useRef<boolean>(false);
  /** 영상이 끝난 시각(performance.now()) — 곡이 끝나면 게임도 끝낸다 */
  const videoEndedAtRef = useRef<number | null>(null);

  /**
   * 🎬 **스텝 캡처 모드** (Phase 2, 2026-11-13) — `?capture=2`
   *
   * 왜: 기존 캡처는 **실시간**이라 ① 영상 버퍼링/루프로 시계가 멈추고(스톨) ② screencast 프레임이
   *   흘러(프레임 딸림) ③ 오디오 동기를 사후 추정(slope/adelay)해야 한다.
   *   → 이 모드에서는 **시각을 하네스가 정한다**(`window.__bmsCapture.setTime(t)`): 프레임 i 의 시각은
   *     정확히 `i / fps` 이고, 하네스가 프레임을 하나씩 **완성시켜** 캡처한다 → 드랍 0 · 동기 오차 0.
   * ⚠️ `capture=2` 가 없으면 `captureStep=false` → 기존 경로 **100% 동일**(일반 플레이·capture=1 포함).
   */
  const captureStep = useMemo(() => captureMode() === "2", []);
  /** 스텝 캡처에서 하네스가 넣어주는 가상 시각(초). null 이면 기존(실시간) 경로 */
  const captureTimeRef = useRef<number | null>(null);
  /** 하네스용 API 노출 — setTime / 현재 시각 / 게임 상태 */
  useEffect(() => {
    if (!captureStep) return;
    syncRef.current = { done: true, t: 0 };   // 캘리브레이션 게이트 우회(시각은 하네스가 정한다)
    captureTimeRef.current = 0;
    (window as unknown as Record<string, unknown>).__bmsCapture = {
      mode: "step",
      /**
       * 시각 주입 + **이펙트 1스텝 전진**.
       * 🎬 이펙트(HitVfxCanvas)는 원래 rAF 프레임마다 파티클을 감쇠시키는데, 스텝 캡처의 rAF 는
       *   프레임 캡처 비용 때문에 ~11fps 로 느려 게임시간보다 5배 빨리 사라진다(롱노트 타격 이펙트 어색).
       *   → 하네스가 시각을 넣을 때마다 정확히 1스텝(1/60s) 전진시켜 **실제 플레이와 같은 이펙트 진행**을 만든다.
       */
      setTime: (t: number) => {
        captureTimeRef.current = Number(t) || 0;
        try { (window as unknown as Record<string, () => void>).__bmsVfxStep?.(); } catch { /* noop */ }
      },
      getTime: () => captureTimeRef.current,
      gameMode: () => useGameStore.getState().mode,
      done: false,   // 하네스가 '결과 화면 도달'을 감지하면 true 로 바꾼다
    };
    /** 🎬 이펙트 시계를 게임 시계로 통일 + 스텝 구동 표식 */
    (window as unknown as Record<string, unknown>).__bmsVfxNow = () => (captureTimeRef.current ?? 0) * 1000;
    (window as unknown as Record<string, unknown>).__bmsVfxStepMode = true;
    return () => {
      const w = window as unknown as Record<string, unknown>;
      w.__bmsCapture = null; w.__bmsVfxNow = undefined; w.__bmsVfxStepMode = false;
      captureTimeRef.current = null;
    };
  }, [captureStep]);

  const getCurrentTime = useCallback(async (): Promise<number> => {
    // 🎬 스텝 캡처 — 시각은 하네스가 정한다(영상 재생·실시간과 무관)
    if (captureTimeRef.current !== null) {
      lastTimeRef.current = captureTimeRef.current;
      return captureTimeRef.current;
    }
    const st = useGameStore.getState();
    // 편집기는 정확도가 우선(노트 시각을 그대로 기록) → 예전처럼 매 프레임 직접 읽는다.
    if (st.mode === "editor") {
      if (playerRef.current) {
        try {
          const t = await playerRef.current.getCurrentTime();
          lastTimeRef.current = t;
          gameClock.anchor(t);
          return t;
        } catch {
          return lastTimeRef.current;
        }
      }
      if (startTimeRef.current === null) return 0;
      return (performance.now() - startTimeRef.current) / 1000;
    }
    // 영상이 아예 재생되지 않아 "영상 없이 플레이"를 고른 경우(또는 영상 자체가 없는 채보):
    // 영상 시각 대신 벽시계로 진행한다.
    // (이게 없으면 player 시간이 0에서 멈춰 노트가 하나도 나오지 않는다)
    if (st.videoFallback || !playerRef.current) {
      gameClock.setWallOrigin(startTimeRef.current);
      if (startTimeRef.current === null) return 0;
      return (performance.now() - startTimeRef.current) / 1000;
    }
    // 곡 시작(또는 재시작) 직후 0.9초는 **기다려서** 정확한 시각에 즉시 붙는다.
    // 논블로킹만 쓰면 첫 앵커가 도착할 때까지 시각이 0에 머물러 "초반에 엄청 밀리는" 현상이 생긴다(사용자 신고).
    // → 예전 코드의 '초반 빠른 정렬' 장점 + 새 코드의 '후반 안정' 장점을 조합.
    if (warmStartRef.current === 0) warmStartRef.current = performance.now();
    if (performance.now() - warmStartRef.current < 900) {
      const sentAt = performance.now();
      try {
        const t = await playerRef.current.getCurrentTime();
        const mid = (sentAt + performance.now()) / 2;
        lastTimeRef.current = t;
        gameClock.anchor(t, mid);
        return t;
      } catch {
        return lastTimeRef.current;
      }
    }

    // 이후: 매 프레임 **비동기(논블로킹) 폴링** + 벽시계 보간(프레임을 기다리게 하지 않는다).
    // ⚠️ 앵커 시각은 **요청을 보낸 시점과 응답 시점의 중간**으로 잡는다 — 응답 시각으로 잡으면
    //    왕복시간(수~수십 ms)만큼 시각이 계속 뒤처져 곡 전체가 "밀린 느낌"이 된다.
    if (gameClock.needsPoll() && !pollInFlightRef.current) {
      pollInFlightRef.current = true;
      const sentAt = performance.now();
      Promise.resolve(playerRef.current.getCurrentTime())
        .then((t) => {
          const arrivedAt = performance.now();
          const prevV = lastTimeRef.current;
          /**
           * 🎬 **영상 끝 = 유튜브가 시각을 `0` 으로 되돌린다** (2026-11-17 실측 · 종호님 *"끝처리만 잘해봐"*)
           *
           * 실측 재현(Stray Kids '락(LALALALA)' `8wFD2R-0lhs` · 채보 `lastNoteEnd=34.82s` / 소스 영상 ~34.8s):
           *   `t=34.87` 에 **80P·0G·0M**(전 노트 판정 완료) → 다음 폴링에서 영상 실시각이 `35.13 → 0` 으로 점프
           *   → 시계가 0.16 으로 재동기화 → 스톨 감시가 `영상이 멈췄어요` 오버레이를 띄우고 **70초간 t=0.175 에 얼어붙음**.
           *
           * 왜 치명적인가: 종료 규칙이 `마지막 노트 + 1초`(채보 시각 기준)인데 시각이 0 으로 돌아가면
           *   `sinceLastNote` 가 **음수**가 되어 영원히 성립하지 않는다 → `atResult=false` → 녹화 폐기.
           *   (= "임베드가 루프돼서 안 된다"로 보고되던 증상의 실제 기전. 곡이 다시 재생되는 게 아니라
           *     **유튜브가 '끝' 대신 0을 보고하고 영상이 멈춘 것**이다.)
           *
           * → 되감기(새 곡)가 아니라 **영상 종료**로 처리한다: 위 ENDED 감지와 같은 상태(`videoEndedAt`)를
           *   세우고, 시계를 **직전 시각에서 벽시계로 이어서** 흘려보낸다. 노트는 이미 다 판정됐으므로
           *   1초 뒤 정상적으로 결과 화면으로 넘어간다(녹화도 그대로 짧게 끝난다).
           * ⚠️ 3초 이상 재생된 뒤 · 0 근처로 크게 되돌아간 경우만. 시작 직후의 정상적인 0 값이나
           *    `다시하기`/새 곡(`gameClock.reset()` → `lastTimeRef=0`)은 건드리지 않는다.
           */
          if (videoEndedAtRef.current === null && prevV > 3 && t + 0.3 < prevV && t < 1.5) {
            const knownDur = useGameStore.getState().videoDuration || 0;
            const nearVideoEnd = knownDur > 0 && prevV >= knownDur - 2.5;
            const notesAllDone = prevV >= lastNoteEndRef.current - 1.5;
            if (nearVideoEnd || notesAllDone) {
              videoEndedAtRef.current = arrivedAt;
              // 시계를 직전 시각(prevV)에서 벽시계로 이어 흘려보낸다 — 0 으로 되감지 않는다.
              gameClock.setWallOrigin(arrivedAt - prevV * 1000);
              return;
            }
          }
          // 왕복 시간을 시계에 알려 외삽 한도를 맞춘다(계단 방지 — gameClock.noteRoundTrip 주석 참고)
          gameClock.noteRoundTrip(arrivedAt - sentAt);
          const mid = (sentAt + arrivedAt) / 2;
          lastTimeRef.current = t;
          gameClock.anchor(t, mid);
        })
        .catch(() => {
          /* 폴링 실패 → 직전 보간값 유지 */
        })
        .finally(() => {
          pollInFlightRef.current = false;
        });
    }
    const t = gameClock.now();
    return t !== null ? t : lastTimeRef.current;
  }, [playerRef]);

  /**
   * 🎯 곡 시작 전 캘리브레이션(SYNC) — **노트가 나오기 전에 시각을 먼저 고정한다.**
   *
   * 사용자 신고: "처음 시작에 프레임 조정 구간에 노트가 이미 나와서 플레이에 혼선을 준다.
   * 미리 조정을 끝내거나 노트 나오기 전에 조정 끝낼 방법 없나?"
   * → 예전 구조는 시작 직후 0.9초 워밍(await) 구간에도 노트가 떨어지고 있었다.
   *   그 구간의 시각은 아직 흔들리는 중이라 노트가 튀고, 판정도 불공평했다.
   *
   * 새 구조:
   *   1) 영상 시각을 연속으로 읽어 시계를 **먼저** 고정한다(왕복 지연은 중간값으로 보정).
   *   2) 영상이 실제로 흐르기 시작했는지(2회 연속 진행) 확인한다 → 버퍼링 중엔 노트가 안 나온다.
   *   3) 그 뒤에 게이트를 연다 → 노트는 **이미 고정된 시계** 위에서 처음부터 정상 속도로 떨어진다.
   *   4) 프라임에 성공하면 시작 직후의 await 워밍 구간은 건너뛴다(이미 정확히 붙어 있으므로)
   *      → 초반부터 논블로킹 폴링 = 프레임도 안 밀린다.
   */
  const primeAndSync = useCallback(async () => {
    const player = playerRef.current;
    const st0 = useGameStore.getState();
    const finish = () => {
      syncRef.current.done = true;
    };
    if (!player || st0.videoFallback) {
      warmStartRef.current = 0;
      finish();
      return;
    }

    // 1) 시각 프라임 — 영상 시각을 연속으로 읽어 앵커를 촘촘히 박는다.
    let pos = 0;
    let ok = false;
    for (let i = 0; i < 5; i++) {
      if (useGameStore.getState().mode !== "playing") return;
      const sentAt = performance.now();
      try {
        const t = await player.getCurrentTime();
        pos = t;
        lastTimeRef.current = t;
        gameClock.anchor(t, (sentAt + performance.now()) / 2);
        ok = true;
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, 12));
    }
    syncRef.current.t = pos;
    if (ok) {
      // 프라임 성공 → 시작 직후 await 워밍 구간을 건너뛴다(초반부터 논블로킹 = 프레임 보존)
      warmStartRef.current = performance.now() - 1e9;
    } else {
      // 프라임 실패 → 예전 워밍 로직으로 폴백(안전망)
      warmStartRef.current = 0;
    }

    // 2) 영상이 실제로 '진행'하기 시작할 때까지 게이트 유지(이 동안 노트는 나오지 않는다)
    //    ⚠️ 일반 시작 판정 창은 2.2초 — GamePage의 "영상 멈춤" 워치독(2.5초)보다 먼저 끝나야
    //       정상 시작을 멈춤으로 오인하지 않는다.
    //    🎬 프리롤 광고 대응(2026-10): 광고가 재생 중이면 currentTime/getDuration 이 **광고의 값**이 된다.
    //       → 영상 길이(duration)가 곡 길이(마지막 노트 시각)보다 훨씬 짧으면 '광고'로 보고,
    //         게이트를 닫은 채(adWaiting=true) 광고가 끝날 때까지 기다린다(하드 상한 3분).
    //         광고 시간을 게임 시각으로 오인해 초반 노트가 우수수 미스되던 문제를 막는다.
    const lastNoteTime = useGameStore
      .getState()
      .chart.reduce((m, n) => Math.max(m, n.time + (n.duration ?? 0)), 0);
    /**
     * 🎬 광고 판정의 **1순위 근거** = 재생 전에 읽어 둔 실제 영상 길이(`videoDuration`, GamePage.onReady).
     *  프리롤 광고가 재생 중이면 duration 이 광고 길이로 바뀌므로 `|dur - knownDur| > 1.5` 면 광고다.
     *  ⚠️ 예전 휴리스틱(차트 길이 비교)은 **차트가 영상보다 8초 이상 긴 짧은 곡**에서 오탐해
     *     노래가 흐르는 동안 게임이 광고 대기로 멈췄다(2026-10-24 사용자 신고) → 미확인일 때만 폴백.
     */
    const knownDur = useGameStore.getState().videoDuration;
    /**
     * 🎬 광고 판정 — **양수 길이를 실제로 읽었을 때만** 인정한다 (2026-11-14 종호님 신고 수정).
     *  PC(데스크톱) 브라우저에서는 재생 초반/버퍼링 중 `getDuration()` 이 **0** 을 돌려주는 일이 흔하다.
     *  예전 조건 `|dur - knownDur| > 1.5` 는 `dur=0` 을 그대로 '광고'로 오판 →
     *  **정상 영상인데도 "광고 재생 중이에요" 가 뜬 채 게임이 끝내 시작되지 않았다**(=신고 증상).
     *  → 길이 미상(0/NaN)은 절대 광고로 단정하지 않고 정상 시작 경로로 보낸다.
     */
    const isAdNow = (dur: number) => {
      if (!(dur > 0)) return false;
      if (knownDur > 1) return Math.abs(dur - knownDur) > 1.5;
      return dur <= 90 && lastNoteTime > 10 && dur < lastNoteTime - 8;
    };
    /** 오탐이 게임을 인질로 잡지 않게 하드 상한을 짧게(60s → 20s) — 넘으면 그냥 시작한다. */
    const HARD_END = performance.now() + 20000;
    let deadline = performance.now() + 2200; // 일반 시작 판정 창
    let prev = pos;
    let advanced = 0;
    while (performance.now() < deadline && performance.now() < HARD_END) {
      if (useGameStore.getState().mode !== "playing") return;
      await new Promise((r) => setTimeout(r, 40));
      const sentAt = performance.now();
      let t: number | null = null;
      let dur = 0;
      try {
        t = await player.getCurrentTime();
        // getDuration 은 버전에 따라 number 또는 Promise 를 준다 → 둘 다 처리
        const dRaw = (player as { getDuration?: () => unknown }).getDuration?.() as unknown;
        dur = Number(dRaw instanceof Promise ? await dRaw : dRaw) || 0;
      } catch {
        t = null;
      }
      if (t === null) continue;
      // 🎬 광고 판정(휴리스틱, `isAdNow`) — 자세한 규칙/오탐 방지는 위 정의부 주석 참조.
      //    요약: dur 미상(0)은 절대 광고 아님 · knownDur 있으면 길이차 1.5s 초과 · 없으면 짧은 영상 폴백.
      //    차트가 영상보다 길게 만든 예외 차트는 최대 20초까지만 보류하고 그냥 시작한다.
      const isAd = isAdNow(dur);
      if (isAd) {
        const st = useGameStore.getState();
        if (!st.adWaiting) st.setAdWaiting(true);
        syncRef.current.t = 0; // 게임 시계는 0 에 고정(노트 스폰 없음)
        advanced = 0;
        prev = t;
        deadline = performance.now() + 2200; // 광고 동안 일반 창을 계속 리셋
        continue;
      }
      const st2 = useGameStore.getState();
      if (st2.adWaiting) st2.setAdWaiting(false);
      lastTimeRef.current = t;
      gameClock.anchor(t, (sentAt + performance.now()) / 2);
      syncRef.current.t = t;
      advanced = t - prev > 0.015 ? advanced + 1 : 0;
      prev = t;
      if (advanced >= 2) break;
    }
    // 게이트를 여는 순간 광고 대기 플래그는 반드시 해제(안전)
    if (useGameStore.getState().adWaiting) useGameStore.getState().setAdWaiting(false);
    finish();
  }, [playerRef]);

  const spawnNotes = useCallback(
    (currentTime: number) => {
      for (const chartNote of chart) {
        const noteKey = `${chartNote.time}-${chartNote.key}`;
        if (spawnedNoteIds.current.has(noteKey)) continue;
        // 낙하 시간은 ref 에서 읽는다(승급 때마다 루프가 재생성되지 않도록 — 위 주석 참고)
        const spawnTime = chartNote.time - fallTimeRef.current;
        if (currentTime >= spawnTime && currentTime < chartNote.time + MISS_WINDOW) {
          spawnedNoteIds.current.add(noteKey);
          addActiveNote(spawnNote(chartNote));
        }
      }
    },
    [chart, addActiveNote]
  );

  const autoPlayHitRef = useRef<Set<string>>(new Set());
  /** 🎬 레인 플래시 해제 시각(게임 시계) — 실시간 setTimeout 은 스텝 캡처에서 프레임마다 켜졌다 꺼진다 */
  const laneFlashRef = useRef<Map<number, number>>(new Map());

  const autoPlayHit = useCallback(
    (currentTime: number) => {
      if (!autoPlay) return;
      const snapshot = useGameStore.getState().activeNotes;
      for (const note of snapshot) {
        if (autoPlayHitRef.current.has(note.id)) continue;
        if (currentTime >= note.time) {
          autoPlayHitRef.current.add(note.id);
          // 🤖 오토가 실제로 노트를 처리한 순간부터 이 곡은 오토 판이다.
          //    중간에 매뉴얼로 돌려도 랭킹·세션·이월 콤보에 오토 콤보가 새지 않게 표시한다.
          useGameStore.getState().markAutoUsed();
          if ((note.duration ?? 0) > 0) {
            const endTime = note.time + note.duration!;
            startHold(note.id, note.key - 1, endTime, currentTime, "perfect");
            autoHoldEndRef.current.set(note.id, { lane: note.key - 1, endTime });
          } else {
            hitNote(note.id, "perfect", note.key - 1);
            setLaneActive(note.key - 1, true);
            // 🎬 해제는 **게임 시계** 기준 — 실시간 setTimeout 은 스텝 캡처에서 프레임 위상이 어긋나 깜빡인다
            laneFlashRef.current.set(note.key - 1, currentTime + 0.08);
          }
        }
      }
    },
    [autoPlay, hitNote, startHold, setLaneActive]
  );

  const autoPlayResolveHolds = useCallback(
    (currentTime: number) => {
      if (!autoPlay) return;
      for (const [noteId, { lane, endTime }] of autoHoldEndRef.current.entries()) {
        const state = useGameStore.getState();
        if (!state.activeHolds[lane]) {
          autoHoldEndRef.current.delete(noteId);
          continue;
        }
        if (currentTime >= endTime) {
          releaseHoldSilent(lane);
          autoHoldEndRef.current.delete(noteId);
        }
      }
    },
    [autoPlay, releaseHoldSilent]
  );

  const processActiveHolds = useCallback(
    (currentTime: number) => {
      const state = useGameStore.getState();
      const bpm = state.bpm;
      // 롱노트 틱 = 16분음표 간격. 누르고 있는 동안 이 틱이 콤보를 이어준다(떼면 끊김).
      const tickInterval = holdTickInterval(bpm);
      const holdsSnapshot = { ...state.activeHolds };
      // 🤖 매뉴얼로 시작한 롱노트라도 오토가 켜진 동안 틱·미스 억제 혜택을 받으면 오토 판으로 표시
      if (autoPlay && Object.keys(holdsSnapshot).length > 0) {
        useGameStore.getState().markAutoUsed();
      }

      for (const laneStr of Object.keys(holdsSnapshot)) {
        const lane = parseInt(laneStr);
        const hold = holdsSnapshot[lane];
        if (!hold) continue;

        if (currentTime > hold.endTime + MISS_WINDOW) {
          releaseHoldSilent(lane);
          continue;
        }

        if (currentTime - hold.lastTickTime >= tickInterval) {
          const newTickTime = hold.lastTickTime + tickInterval;
          addHoldTick(lane, newTickTime);
        }
      }

      // 🎵 홀드 어시스트: **롱노트를 누르고 있는 손가락**이 그대로 유지되면 같은 레인에 날아오는
      // 다음 노트를 자동으로 이어받는다(롱노트 → 다음 노트로 손가락을 떼지 않고 넘어갈 때 필수).
      //
      // ⚠️ 예전에는 "누르고 있는 레인이면 무조건"이었다 → 일반 탭 직후 손가락이 100ms쯤 남아 있는
      //    동안 다음 노트를 자동으로 흡수해버려, 트릴/8비트에서 (a) 한쪽 터치가 씹힌 것처럼 느껴지고
      //    (b) 판정 이펙트가 내가 누른 레인이 아니라 다른 레인에서 터지는 것처럼 보였다(사용자 신고).
      //    이제는 **이번 누름이 홀드에서 시작된 레인**에만 적용한다(holdEngagedRef).
      // 🎵 홀드 어시스트는 오토플레이에서는 불필요(자동 입력이 알아서 처리).
      // ⚠️ 틱(위 루프)은 **오토플레이에서도** 돌려야 한다 — 예전엔 함수 맨 앞에서 early return해서
      //    AUTO PLAY로 롱노트를 틀면 16분음표 콤보가 전혀 오르지 않았고, 사용자가
      //    "롱노트 콤보가 제거됐다"고 신고했다.
      if (autoPlay) return;
      if (!useConfigStore.getState().holdAssist) return;
      const pressed = useGameStore.getState().pressedLanes;
      const engaged = holdEngagedRef.current;
      for (let lane = 0; lane < pressed.length; lane++) {
        if (!pressed[lane]) {
          engaged.delete(lane); // 손가락을 떼면 '홀드 누름' 자격도 사라진다
          continue;
        }
        const st = useGameStore.getState();
        if (st.mode !== "playing") continue;
        if (st.holdingLanes[lane]) engaged.add(lane); // 이 누름은 롱노트에서 시작됐다
        if (!engaged.has(lane)) continue; // 단순 탭의 잔여 누름 → 자동 흡수 금지

        const candidates = st.activeNotes.filter((n) => n.key - 1 === lane);
        if (candidates.length === 0) continue;
        const next = candidates.sort(
          (a, b) => Math.abs(a.time - currentTime) - Math.abs(b.time - currentTime)
        )[0];
        const diff = Math.abs(next.time - currentTime);
        if (diff > GREAT_WINDOW) continue; // 박자와 무관한 노트는 잡지 않는다
        const judgment = diff <= PERFECT_WINDOW ? "perfect" : "great";
        if ((next.duration ?? 0) > 0) {
          st.startHold(next.id, lane, next.time + next.duration!, currentTime, judgment);
        } else {
          st.hitNote(next.id, judgment, lane);
        }
      }
    },
    [autoPlay, releaseHoldSilent, addHoldTick]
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

  useEffect(() => {
    // 차트가 바뀔 때만 마지막 노트 종료 시각을 계산해 둔다(매 프레임 reduce 방지)
    lastNoteEndRef.current = chart.reduce(
      (m, n) => Math.max(m, n.time + (n.duration ?? 0)),
      0
    );
  }, [chart]);

  const checkGameEnd = useCallback(() => {
    const state = useGameStore.getState();
    if (state.mode !== "playing") return;
    const total = state.chart.length;
    const processed = state.perfectCount + state.greatCount + state.missCount;
    const holdsPending = Object.keys(state.activeHolds).length > 0;
    const lastNoteEnd = lastNoteEndRef.current;

    // ─── 🆕 2026-11-15 종호님 신고로 규칙 통일 ──────────────────────────────
    //   신고: *"롱노트나 마지막 채보 끝나고 +1초 후 종료룰이 가끔 제대로 안됨"*
    //   원인 2개:
    //    ① 롱노트 대기에 **15초 상한**이 남아 있었다(`holdTail <= MAX_HOLD_TAIL_SEC`) →
    //       영상이 롱노트보다 먼저 끝나는 곡에서 15초 넘게 남은 홀드는 **잘렸다**
    //       (바로 위 주석은 "잡고 있는 한 끝까지 기다린다"였는데 코드가 반대였다).
    //    ② 종료 조건이 경로마다 달랐다 — 정상 종료는 +1초, 영상 종료 경로는 추가 0초,
    //       강제종료(overran, +2.5초 뒤)는 총 +3.5초.
    //   → ③ 규칙을 **한 곳**으로 모은다: **홀드가 살아 있으면 무조건 그 끝까지 대기**,
    //      종료는 "마지막 노트(롱노트=끝 시각) + 1초" 또는 "영상 종료 + 1초" 중 **먼저 온 쪽**.
    //      (지연은 아래 조건들이 이미 벌어놓았으므로 setTimeout 은 0초)
    const sinceLastNote = state.currentTime - lastNoteEnd;      // 채보 시각 기준
    /**
     * 🎯 **종료 규칙 = 한 곳으로 통일** (2026-11-15)
     *   "마지막 노트(롱노트는 끝 시각) + 1초 후 종료" — 예전엔 경로마다 0초/1초/3.5초로 달랐다.
     *   · 롱노트를 잡고 있으면(`holdsPending`) **절대 종료하지 않는다** → 그 홀드가 끝나는 시각까지 진행.
     *   · 판정을 다 끝냈든 일부 놓쳤든 **같은 기준(마지막 노트 끝 +1초)** 을 쓴다.
     *     (남아 있는 미판정 노트는 그 시점엔 이미 놓친 것 — 판정 창은 노트 시각에 닫힌다)
     *   · 안전망 `overran` 은 시각이 이상하게 계속 흘러도 화면이 멈추지 않게 하는 최후 수단.
     */
    const notesSettled = !holdsPending && sinceLastNote >= RESULT_DELAY_AFTER_VIDEO_SEC;
    const overran = !holdsPending && state.currentTime > lastNoteEnd + 2.5;

    // 🎬 영상 종료(곡 끝) 처리
    //   ① 곡이 끝나도 **롱노트가 아직 살아 있으면 그 롱노트가 끝나는 시각까지** 게임을 유지한다(상한 없음).
    //   ② 영상이 끝난 뒤(롱노트가 없거나 이미 끝났으면) **1초 대기 후** 결과 화면으로 넘어간다.
    //   ③ 가끔 채보가 영상보다 길어 **영상이 노트 나오기 전에 끝나는** 구간이 있다 → 남은 꼬리가
    //      MAX_HOLD_TAIL_SEC 보다 길고 홀드도 없으면 기다리지 않는다(게임이 멈춘 채 방치 방지).
    let videoDone = false;
    if (videoEndedAtRef.current !== null) {
      const sinceEnd = (performance.now() - videoEndedAtRef.current) / 1000;
      // 🎵 **잡고 있는 롱노트** 중 가장 늦게 끝나는 시각 기준으로 꼬리를 잰다.
      //    (채보 전체의 마지막 노트 기준이 아니라 "지금 손가락이 붙어 있는 홀드" 기준 —
      //     그래야 노트가 아직 안 나온 공백 구간에서 헛되이 기다리지 않는다)
      let holdEnd = 0;
      for (const laneKey of Object.keys(state.activeHolds)) {
        const h = state.activeHolds[Number(laneKey)];
        if (h && h.endTime > holdEnd) holdEnd = h.endTime;
      }
      const holdTail = Math.max(0, holdEnd - state.currentTime);
      // 🆕 상한 없음 — "잡고 있는 한 그 홀드가 끝나는 시각까지" (2026-11-15 수정, 예전 상한 15초)
      const waitingForLongNote = holdTail > 0;
      // 🛡 **노트가 끝나기 전에 게임이 끝나는 것 방지** (2026-11-08 복원 — 종호님:
      //    *"브레이크 구간·스킵기능 만들면서 … 노트가 끝나기 전에 게임 끝나는거 방지하는 로직이 날아갔고"*)
      //    영상이 먼저 끝나거나 **스킵으로 건너뛰어** 남은 노트가 있으면, 그 노트(+여유)까지는
      //    결과 화면으로 넘어가지 않는다(꼬리가 MAX_HOLD_TAIL_SEC 보다 길면 방치 방지를 위해 포기).
      const notesLeft = lastNoteEnd - state.currentTime;
      const waitingForNotes = notesLeft > 0.05 && notesLeft <= MAX_HOLD_TAIL_SEC;
      // 롱노트 완주/남은 노트를 기다리는 동안에는 종료하지 않는다.
      videoDone = !waitingForLongNote && !waitingForNotes && sinceEnd >= RESULT_DELAY_AFTER_VIDEO_SEC;
    }

    if (notesSettled || overran || videoDone) {
      if (!gameEndScheduledRef.current) {
        gameEndScheduledRef.current = true;
        // 남아 있는 롱노트를 조용히 정리해 결과 화면이 깔끔하게 뜨도록
        const st = useGameStore.getState();
        for (const laneStr of Object.keys(st.activeHolds)) {
          st.releaseHoldSilent(parseInt(laneStr));
        }
        // 위 조건들이 이미 "마지막 노트 +1초 / 영상 종료 +1초"를 보장한다 → 즉시 전환
        setTimeout(() => {
          if (useGameStore.getState().mode === "playing") setMode("result");
        }, 0);
      }
    }
  }, [setMode]);

  const gameLoop = useCallback(async () => {
    if (useGameStore.getState().mode !== "playing") return;
    // 🎯 시작 전 캘리브레이션 게이트: 시각이 고정되기 전에는 **노트를 내보내지 않는다.**
    // (예전엔 워밍 구간에 노트가 이미 떨어져 있어 조정 중인 노트를 치게 됐다 → 사용자 신고)
    if (!syncRef.current.done) {
      setCurrentTime(syncRef.current.t);
      animFrameRef.current = requestAnimationFrame(gameLoop);
      return;
    }
    const currentTime = await getCurrentTime();
    setCurrentTime(currentTime);
    // 검증용 시계 로깅(테스트에서 window.__bmsClockOn = true로 켤 때만, 프레임 비용 없음)
    if ((window as unknown as { __bmsClockOn?: boolean }).__bmsClockOn) {
      const w = window as unknown as { __bmsClock?: { t: number; wall: number; v?: number }[] };
      if (!w.__bmsClock) w.__bmsClock = [];
      // v = 마지막으로 폴링한 **영상 실시각**(raw). t = 게임 시계. 둘이 벌어지면 시크/앵커 버그다.
      w.__bmsClock.push({ t: currentTime, wall: performance.now(), v: lastTimeRef.current });
      if (w.__bmsClock.length > 4000) w.__bmsClock.splice(0, 2000);
    }
    // 영상 종료 감지도 0.5초에 한 번만(매 프레임 postMessage 왕복은 프레임을 밀어낸다)
    // 🎬 스텝 캡처는 **가상 시각을 벽시계로 쓴다** — 피버 램프·홀드 틱 같은 시간 기반 계산을
    //    실시간에서 떼어내야 같은 프레임이 항상 같은 그림이 된다(재현성).
    const wallNow = captureTimeRef.current !== null ? captureTimeRef.current * 1000 : performance.now();
    /**
     * 🎬 **스텝 캡처: 실시간 연출을 게임 시계로 묶는다** (2026-11-13 종호님 *"콤보까지 덜덜 떨린다"*).
     *   CSS 애니메이션(판정 팝·피버 버스트)은 벽시계로 돌아서, 프레임을 뜰 때마다 위상이 달라
     *   영상에서 콤보 위 판정 텍스트가 깜빡이며 떨린다.
     *   → 원샷 팝은 **보이는 구간(20%)에 고정**, 무한(펄스)은 게임 시계 위상으로 돌린다.
     */
    if (captureTimeRef.current !== null) {
      try {
        for (const a of document.getAnimations()) {
          const timing = (a.effect as KeyframeEffect | null)?.getTiming();
          const dur = typeof timing?.duration === "number" ? timing.duration : 0;
          if (!dur) continue;
          a.currentTime = timing?.iterations === Infinity ? wallNow : dur * 0.2;
          a.pause();
        }
      } catch { /* noop */ }
    }
    // 🎬 레인 플래시 해제 — 실시간 타이머 대신 **게임 시계** 기준(스텝 캡처에서 프레임마다 깜빡이던 원인)
    if (laneFlashRef.current.size) {
      for (const [lane, until] of Array.from(laneFlashRef.current.entries())) {
        if (currentTime >= until) {
          setLaneActive(lane, false);
          laneFlashRef.current.delete(lane);
        }
      }
    }
    // ⚡ 낙하 시간 갱신 — 피버 속도 변화는 **램프**를 거쳐 0.35초에 걸쳐 부드럽게 바뀐다.
    //    (순간적으로 바꾸면 떠 있는 노트가 한 프레임에 전부 점프 → "속도가 바뀔 때 끊긴다")
    {
      const st0 = useGameStore.getState();
      const mult = rampedSpeedMult(feverSpeedMult(feverLevelForCombo(st0.combo)), wallNow);
      fallTimeRef.current =
        BASE_NOTE_FALL_TIME / (useConfigStore.getState().scrollSpeed * mult);
    }
    if (
      videoEndedAtRef.current === null &&
      currentTime > 1.5 &&
      wallNow - lastStateCheckRef.current > 500
    ) {
      lastStateCheckRef.current = wallNow;
      try {
        const ps = await playerRef.current?.getPlayerState?.();
        if (ps === 0) {
          // PLAYER_STATE_ENDED
          videoEndedAtRef.current = performance.now();
          // ⚠️ 영상이 끝나면 유튜브 시각이 얼어붙어(폴링해도 같은 값) 롱노트가 영영 끝나지 않는다.
          //    → 이 시점부터 **벽시계로 이어서 흘려보낸다**(영상 마지막 시각 + 경과 시간).
          //    그래야 영상보다 긴 롱노트가 "끝나는 시각"까지 자연스럽게 진행/해소된다.
          //    (남은 꼬리는 checkGameEnd가 MAX_TAIL_WAIT_SEC로 상한을 둔다)
          gameClock.setWallOrigin(videoEndedAtRef.current - currentTime * 1000);
        }
      } catch {
        /* noop */
      }
    }
    // 🎬 영상이 이미 끝났으면 새 노트를 띄우거나 미스로 집계하지 않는다.
    //    (시계를 벽시계로 이어 흘려보내므로, 그대로 두면 영상 종료 후 구간의 노트가 허무하게
    //     스폰→미스로 쌓여 결과 점수/정확도가 왜곡된다 = "영상이 노트 나오기 전에 끝나는" 경우)
    if (videoEndedAtRef.current === null) {
      spawnNotes(currentTime);
      autoPlayHit(currentTime);
      checkMissedNotes(currentTime);
    }
    autoPlayResolveHolds(currentTime);
    processActiveHolds(currentTime);
    // 🐢 Phase 5 — **간주(브레이킹) 구간 감지** (2026-11-08 종호님: *"간주점프(스킵) 기능 적용 필요할듯"*)
    //    이 구간에 들어가면 `inBreak=true` → 반투명 패널 + 스킵 버튼이 뜬다(**자동 스킵 아님**).
    //    ⚠️ 구간 끝 0.15초 전에 닫는다 — 버튼이 깜빡이며 자연 재개와 겹치는 것을 막는다.
    {
      const st = useGameStore.getState();
      // ⚠️ 게임이 실제로 시작되기 전엔 감지하지 않는다 — 시작 게이트("TOUCH TO START") 위에
      //    패널이 뜨면 버튼이 탭을 가로채 시작이 안 되는 사고가 난다(Phase 5 안전장치).
      // 🎬 **숏폼은 스킵(구간 뛰어넘기) 해제 — 롱폼만 적용** (2026-11-08 종호님:
      //    *"숏폼은 일단 스킵기능 적용 해제 (롱폼만 해당)"*) — 95초 이상이 롱폼(프로젝트 기준).
      // ⚠️ 롱폼 판정을 ref 하나에만 맡기지 않는다 — ref 가 늦게 잡히면 스킵이 아예 안 뜬다(2026-11-09 실사고).
      //    채보 노트의 **마지막 시각**으로도 판정한다(둘 중 큰 값 ≥ 95초).
      // ⚠️ 스토어에서 `chart` 는 **노트 배열 자체**다(`chart: ChartNote[]`) — `chart.notes` 가 아니다.
      //    (2026-11-09 실사고: `st.chart?.notes` 로 읽어 항상 빈 배열 → 스킵이 전혀 안 뜸)
      const notesArr = Array.isArray(st.chart) ? st.chart : [];
      const tsSorted: number[] = notesArr
        .map((n) => (n && typeof n.time === "number" ? n.time : -1))
        .filter((t) => t >= 0)
        .sort((a, b) => a - b);
      const maxNoteT = tsSorted.length ? tsSorted[tsSorted.length - 1] : 0;
      const isLongform = Math.max(lastNoteEndRef.current || 0, maxNoteT) >= 95;
      const baseBreaks: [number, number][] = Array.isArray(st.breaks) ? st.breaks : [];
      // 🐢 스킵 구간 = 채보 breaks ∪ **'노트 없는 구간(≥2초)' 통짜 자동 검출** (2026-11-09 종호님:
      //    *"스킵조건은 2초 이상구간 · 스킵 시작점은 노트 -1초"*)
      //    ⚠️ 채보 데이터는 건드리지 않는다 — 엔진이 노트 간격에서 직접 만든다.
      let bs: [number, number][] = st.gameStarted && isLongform ? [...baseBreaks] : [];
      if (st.gameStarted && isLongform) {
        const gaps: [number, number][] = [];
        let prev = 0;
        for (const t of tsSorted) {
          if (t - prev >= 4.0) gaps.push([prev > 0 ? prev + 0.5 : 0, t]);
          prev = t;
        }
        bs = [...bs, ...gaps].sort((a, b) => a[0] - b[0]);
      }
      let hit: [number, number] | null = null;
      for (const iv of bs) {
        // ⏭ 남은 시간이 SKIP_LEAD_SEC 이하면 도착점이 현재보다 뒤 → 스킵이 손해라 **버튼(패널)을 닫는다**
        if (currentTime >= iv[0] && currentTime < iv[1] - SKIP_LEAD_SEC) {
          hit = iv;
          break;
        }
      }
      st.setBreakState(!!hit, hit ? hit[1] : null);
    }
    checkGameEnd();
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [
    getCurrentTime,
    setCurrentTime,
    spawnNotes,
    autoPlayHit,
    autoPlayResolveHolds,
    processActiveHolds,
    checkMissedNotes,
    checkGameEnd,
  ]);

  /**
   * 🐢 Phase 5 — 간주 스킵 실행 (BreakOverlay 의 버튼 → `requestBreakSkip()` 이 토큰을 올린다).
   *
   * 왜 여기(엔진)서 하나: 시크 후 **시계를 즉시 재앵커**해야 한다. gameClock 은 폴링 사이를
   * 벽시계로 보간하므로, 시크만 하고 두면 다음 폴링까지 최대 한 주기만큼 뒤처진 시각으로
   * 노트가 판정된다(스킵 직후 노트가 줄줄이 미스 나는 원인).
   */
  useEffect(() => {
    if (!breakSkipToken) return;
    const st0 = useGameStore.getState();
    const end = st0.breakEnd;
    if (end == null) return;
    // 🛡️ 이중 가드 — 남은 시간이 SKIP_LEAD_SEC 이하면 도착점이 현재 위치보다 뒤라서 스킵이 오히려 손해다.
    //    (패널은 이미 숨겨지지만, 숨겨지는 순간의 연타·지연 탭까지 막는다 — 2026-11-09 종호님)
    if (end - (st0.currentTime ?? 0) <= SKIP_LEAD_SEC) return;
    const player = playerRef.current;
    // 🐢 도착점 = **다음 노트 2초 전**을 격자(16분칸)에 스냅 (2026-11-09 종호님:
    //    *"1초앞은 너무 빡세다 2초앞으로"* → `end - 2.0`).
    // ⚠️ 스토어에서 bpm/offset 은 **별도 필드**(`st.bpm` · `st.startOffset`)다 — `chart.bpm` 아님(2026-11-09 실사고)
    const offT = (st0.startOffset as number) ?? 0;
    const bpmNow = (st0.bpm as number) > 0 ? (st0.bpm as number) : 120;
    const c16 = 60 / bpmNow / 4;               // 16분칸 = 1/4박
    const want = Math.max(0, end - SKIP_LEAD_SEC);
    const target = c16 > 0 ? offT + Math.floor((want - offT) / c16) * c16 : want;
    st0.setBreakState(false, null);
    // 영상이 없는 폴백(영상 없이 플레이)은 시크할 대상이 없다 → **벽시계 기준점만** 옮겨 채보를 점프시킨다.
    if (!player || st0.videoFallback) {
      lastTimeRef.current = target;
      gameClock.setWallOrigin(performance.now() - target * 1000);
      return;
    }
    // ⚠️⚠️ 시계를 **미리 점프시키지 않는다** (2026-11-09 실측 재현).
    //   유튜브 `seekTo` 는 즉시 반영되지 않는다(버퍼링 대기 — 실측 1.2초, 폰에서는 더 길다).
    //   예전 코드는 여기서 `anchor(target)` + `setWallOrigin()` 로 채보를 먼저 점프시켰는데,
    //   setWallOrigin 은 시계를 **스톱워치 모드**로 바꿔 이후의 폴링 보정을 전부 무시하게 만든다
    //   → ① 시크가 반영되기 전까지 채보가 **스킵한 만큼 앞서가고** ② 영상이 도착한 뒤에도
    //   그 차이(=시크 지연)가 **곡 끝까지 영구 오프셋**으로 남았다(실측 clock−video = +1.198s 고정).
    //   시크만 걸고 시계는 영상 시각을 계속 추적시킨다 — 폴링이 큰 점프를 감지해(>0.3s)
    //   **영상이 실제로 이동한 순간** 즉시 재동기화하고, 그 전에는 영상과 함께 멈춰 있는다.
    try {
      player.seekTo(target, true);
    } catch {
      /* noop */
    }
  }, [breakSkipToken, playerRef]);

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
    autoHoldEndRef.current.clear();
    editorPressRef.current.clear();
    holdEngagedRef.current.clear();
    pollInFlightRef.current = false;
    lastStateCheckRef.current = 0;
    warmStartRef.current = 0;
    gameClock.reset();
    // ⚡ 피버 속도 램프도 초기화 — 새 곡이 이전 곡의 배수에서 서서히 올라오지 않게
    resetSpeedRamp();
    lastMissCheckRef.current = 0;
    lastTimeRef.current = 0;
    gameEndScheduledRef.current = false;
    videoEndedAtRef.current = null;

    if (mode === "playing" && isVideoReady && gameStarted) {
      // 영상 폴백(영상 없이 플레이)일 때도 벽시계 기준으로 시작 시각을 잡아준다
      if (!videoId || useGameStore.getState().videoFallback || captureStep) {
        startTimeRef.current = performance.now();
        syncRef.current = { done: true, t: 0 };
      } else {
        startTimeRef.current = null;
        // 🎯 노트가 나오기 전에 시각을 먼저 고정한다(캘리브레이션 게이트)
        syncRef.current = { done: false, t: 0 };
        void primeAndSync();
      }
      animFrameRef.current = requestAnimationFrame(gameLoop);
    } else if (mode === "editor") {
      animFrameRef.current = requestAnimationFrame(editorLoop);
    }
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [mode, isVideoReady, gameStarted, videoId, gameLoop, editorLoop, primeAndSync, captureStep]);

  useEffect(() => {
    const laneKeyCodes = resolveLaneKeyCodes(keyMode, laneKeyMap);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return; // 키 자동 반복으로 같은 레인이 연타 판정되는 것 방지
      // ⌨️ 입력창(닉네임·랭킹 ID·제목·초대코드 등)에서는 게임 키를 가로채지 않는다.
      //    실측(2026-12-13): preventDefault 때문에 a/s/d/j/k/l 이 입력되지 않았다.
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const laneIndex = laneKeyCodes.indexOf(e.code);
      if (laneIndex === -1) return;

      // 🎛 편집 모드에서는 기본적으로 키보드 노트 찍기를 끈다(2026-09).
      //    이유: SPACE가 5K/7K 가운데 레인 키라서, 그대로 두면 편집기 단축키(SPACE=재생/정지,
      //    Del/Ctrl+C/화살표)와 정면 충돌한다. 켜고 싶으면 편집기 툴바의 '⌨ 키로 찍기' 토글.
      //    ⚠️ 이때도 SPACE는 레인 입력으로 쓰지 않는다(편집 모드 SPACE = 재생/정지 고정).
      if (mode === "editor" && useGameStore.getState().editorMode === "edit") {
        if (!useConfigStore.getState().editKeyInput) return;
        if (e.code === "Space") return;
      }
      e.preventDefault();

      if (mode === "editor") {
        if (editorPressRef.current.has(laneIndex)) return;
        const wallStart = performance.now();
        setLaneActive(laneIndex, true);
        setPressedLane(laneIndex, true);
        const rawTime = lastTimeRef.current;
        editorPressRef.current.set(laneIndex, {
          wallStart,
          videoTime: parseFloat(rawTime.toFixed(3)),
        });
        return;
      }

      if (mode !== "playing") return;
      if (!useGameStore.getState().gameStarted) return;

      setLaneActive(laneIndex, true);
      setPressedLane(laneIndex, true);
      // 입력 시각은 이벤트 생성 시각(e.timeStamp) 기준 — 핸들러 실행 지연의 영향을 받지 않는다.
      const wall = normalizeEventTimeStamp(e.timeStamp);
      const t = wall !== null
        ? livePlayTimeAt(wall, globalOffset)
        : livePlayTime(lastTimeRef.current, globalOffset);
      processPlayHit(laneIndex, t);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const elU = e.target as HTMLElement | null;
      if (elU && (elU.tagName === "INPUT" || elU.tagName === "TEXTAREA" || elU.tagName === "SELECT" || elU.isContentEditable)) return;
      const laneIndex = laneKeyCodes.indexOf(e.code);
      if (laneIndex === -1) return;

      if (mode === "editor") {
        const press = editorPressRef.current.get(laneIndex);
        editorPressRef.current.delete(laneIndex);
        setLaneActive(laneIndex, false);
        setPressedLane(laneIndex, false);
        if (press) {
          const holdDuration = Math.max(0, (performance.now() - press.wallStart) / 1000 - 0.02);
          const minHoldDuration = 30 / useGameStore.getState().bpm;
          if (holdDuration >= minHoldDuration) {
            addRecordedNote({
              time: press.videoTime,
              key: laneIndex + 1,
              duration: parseFloat(holdDuration.toFixed(3)),
            });
          } else {
            addRecordedNote({ time: press.videoTime, key: laneIndex + 1 });
          }
        }
        return;
      }

      if (mode !== "playing") return;

      setPressedLane(laneIndex, false);
      const state = useGameStore.getState();
      if (state.activeHolds[laneIndex]) {
        const wall = normalizeEventTimeStamp(e.timeStamp);
        processHoldRelease(
          laneIndex,
          wall !== null
            ? livePlayTimeAt(wall, globalOffset)
            : livePlayTime(lastTimeRef.current, globalOffset),
        );
      } else {
        setLaneActive(laneIndex, false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [
    mode,
    keyMode,
    laneKeyMap,
    processPlayHit,
    processHoldRelease,
    setLaneActive,
    addRecordedNote,
    globalOffset,
  ]);

  return null;
}
