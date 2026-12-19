import { useRef, useState, useCallback, useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { livePlayTime, livePlayTimeAt, normalizeEventTimeStamp } from "../utils/gameClock";
import NoteCanvas from "../components/NoteCanvas";
import JudgmentDisplay from "../components/JudgmentDisplay";
import GameEngine from "../components/GameEngine";
import { captureMode, captureMvUrl } from "../utils/captureParams";
import HitVfxCanvas from "../components/HitVfxCanvas";
import BreakOverlay from "../components/BreakOverlay";
import { FullBadge, isFullChartByNotes } from "../components/FullBadge";
import { FeverBurst, FeverBadge } from "../components/FeverOverlay";
import SettingsModal from "../components/SettingsModal";
import { ArrowLeft, Settings, Pencil } from "lucide-react";
import { resolveLaneKeys, getLaneColors } from "../utils/chart";
import { useT } from "../i18n";

/**
 * 🔊 오디오 잠금 해제용 **거의 무음** 톤(60ms, 진폭 3/32767).
 *
 * 왜 필요한가(2026-11-07 실측): 안드로이드 크롬은 **사용자 제스처로 시작된 실제 미디어 재생**이
 * 그 오리진에 대해 한 번 있어야 유튜브 iframe 의 '소리 있는 재생'을 허용한다. 그 전까지는
 * 플레이어가 `muted=false / volume=100` 이라고 보고하면서도 실제로는 **무음**이 된다.
 * (신고자 실측: 진단 페이지에서 톤을 한 번 재생한 뒤 게임 소리가 살아났다 → 원인이 '오리진 오디오 잠금'임이 확정)
 */
const UNLOCK_TONE_URI =
  "data:audio/wav;base64,UklGRuQDAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YcADAAAAAAEAAQACAAIAAgACAAEAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//f/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQABAAIAAgACAAIAAQABAAAA//////7//v/+//7//////wAAAAABAAIAAgACAAIAAgABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgACAAIAAgABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgADAAIAAgABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgACAAIAAgABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgACAAIAAgABAAAAAAD//////v/+//7//v//////AAABAAEAAgACAAIAAgABAAEAAAAAAP///v/+//7//v/+////AAAAAAEAAgACAAIAAgACAAEAAAAAAP///v/+//7//v/+////AAAAAAEAAgACAAIAAgACAAEAAAAAAP///v/+//3//v/+////AAAAAAEAAgACAAIAAgACAAEAAAAAAP///v/+//7//v/+////AAAAAAEAAgACAAIAAgACAAEAAAAAAP///v/+//7//v/+////AAAAAAEAAQACAAIAAgACAAEAAQAAAP/////+//7//v/+//////8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAwACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA///+//7//v/+//7///8AAAAAAQACAAIAAgACAAIAAQAAAAAA//////7//v/+//7//////wAAAQABAAIAAgACAAIAAQABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgACAAIAAgABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgACAAIAAgABAAAAAAD///7//v/9//7//v///wAAAAABAAIAAgACAAIAAgABAAAAAAD///7//v/+//7//v///wAAAAABAAIAAgACAAIAAgA=";

export default function GamePage() {
  const t = useT();
  // 스토어 전체 구독(useShallow) — currentTime은 60fps로 갱신되지만 여기서는 쓰지 않으므로
  // 이 화면은 프레임마다 리렌더되지 않는다(예전엔 매 프레임 전체 리렌더로 프레임이 밀렸다).
  const {
    videoId,
    precueVideoId,
    videoTitle,
    youtubeUrl,
    score,
    combo,
    carryCombo,
    perfectCount,
    greatCount,
    missCount,
    setIsVideoReady,
    setVideoDuration,
    isVideoReady,
    gameStarted,
    setGameStarted,
    setMode,
    resetGame,
    processPlayHit,
    processHoldRelease,
    setLaneActive,
    setPressedLane,
    bpm,
    keyMode,
    autoNextPending,
    setAutoNextPending,
    videoFallback,
    setVideoFallback,
    adWaiting,
    mode,
    editorTest,
    returnToEditor,
    chartNotes,
  } = useGameStore(
    useShallow((s) => ({
      videoId: s.videoId,
      precueVideoId: s.precueVideoId,
      videoTitle: s.videoTitle,
      youtubeUrl: s.youtubeUrl,
      score: s.score,
      combo: s.combo,
      carryCombo: s.carryCombo,
      perfectCount: s.perfectCount,
      greatCount: s.greatCount,
      missCount: s.missCount,
      setIsVideoReady: s.setIsVideoReady,
      setVideoDuration: s.setVideoDuration,
      isVideoReady: s.isVideoReady,
      gameStarted: s.gameStarted,
      setGameStarted: s.setGameStarted,
      setMode: s.setMode,
      resetGame: s.resetGame,
      processPlayHit: s.processPlayHit,
      processHoldRelease: s.processHoldRelease,
      setLaneActive: s.setLaneActive,
      setPressedLane: s.setPressedLane,
      bpm: s.bpm,
      keyMode: s.keyMode,
      autoNextPending: s.autoNextPending,
      setAutoNextPending: s.setAutoNextPending,
      videoFallback: s.videoFallback,
      setVideoFallback: s.setVideoFallback,
      adWaiting: s.adWaiting,
      mode: s.mode,
      editorTest: s.editorTest,
      returnToEditor: s.returnToEditor,
      /** 🏁 FULL 뱃지 판정용 — 채보 노트(마지막 노트 ≥95초면 풀버전) */
      chartNotes: s.chart,
    })),
  );

  const laneColors = getLaneColors(keyMode);
  /** 🏁 이 채보가 풀버전(롱폼)인가 — 플레이 화면 FULL 뱃지 */
  const fullChart = isFullChartByNotes(chartNotes);

  const { dimmer, globalOffset, autoPlay, setAutoPlay, laneKeyMap } = useConfigStore();
  /** 🎹 설정에서 바꾼 키 매핑을 그대로 표시(기본값이면 기본 키) */
  const laneKeys = resolveLaneKeys(keyMode, laneKeyMap);

  const playerRef = useRef<YouTubePlayer | null>(null);
  /**
   * 🎬 **캡처(녹화) 전용 로컬 MV** — Phase 1 (2026-11-13)
   *
   * 왜: 녹화 하네스는 게임 시계를 **유튜브 iframe 재생 위치**로 잡는다. 영상이 버퍼링/루프하면
   *   시계가 멈춰 녹화에 굳은 구간이 남고(스톨 실패), 프레임도 흘린다.
   *   → `?capture=1&mv=<url>` 이면 **로컬 mp4**(`/pub/mv/<videoId>.mp4`)로 재생한다.
   *     · 로컬 파일이라 버퍼링이 없다 → 스톨의 주 원인이 사라진다
   *     · 페이지가 픽셀을 읽을 수 있다(교차출처 iframe은 못 읽음) → Phase 2 결정적 렌더의 토대
   * ⚠️ **캡처 전용**이다 — `capture=1` 이 없으면 예전과 100% 동일하게 유튜브 iframe 을 쓴다(제품 동작 불변).
   */
  const captureMv = useMemo(() => captureMvUrl(videoId), [videoId]);
  /** 🎬 스텝 캡처(Phase 2) — MV 는 재생하지 않고 **프레임마다 시크**한다(하네스가 조종) */
  const captureStep = useMemo(() => captureMode() === "2", []);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  /** 영상이 재생되지 않아 시작을 되돌린 상태 (탭 복구 안내) */
  const [stalled, setStalled] = useState(false);
  /** 🔇 유튜브 iframe 이 **음소거 상태로 재생**되면 곡 소리가 아예 안 난다(2026-11-07 사용자 신고) */
  const [audioMuted, setAudioMuted] = useState(false);
  /** 음소거가 자동 복구로 안 풀리고 오래 남아 있는 상태 — 그때만 안내+리포트 버튼 노출 */
  const [mutedStuck, setMutedStuck] = useState(false);
  /** 🐞 버그 리포트 전송 상태 (동의 후에만 전송, 자동 전송 없음) */
  const [reportState, setReportState] = useState<"idle" | "consent" | "sending" | "sent" | "error">("idle");
  const [reportConsent, setReportConsent] = useState(false);
  const [reportSymptom, setReportSymptom] = useState<string>("no-sound");
  /**
   * 인앱 브라우저(인스타/페북 등) 여부 — **사전 경고에는 쓰지 않는다.**
   * 인앱에서도 잘 되는 경우가 많으므로, 실제로 재생/소리 실패가 감지된
   * 오버레이 안에서만 "크롬/사파리로 열기" 안내와 함께 쓴다 (2026-12-19 사용자 지시).
   */
  const inAppName = useMemo(() => {
    const ua = navigator.userAgent;
    const m =
      /Instagram/i.test(ua) ? "instagram"
      : /FBAN|FBAV|FB_IAB/i.test(ua) ? "facebook"
      : /GSA\//i.test(ua) ? "google-app"
      : /KAKAOTALK/i.test(ua) ? "kakaotalk"
      : /Line\//i.test(ua) ? "line"
      : /NAVER/i.test(ua) ? "naver"
      : /Twitter/i.test(ua) ? "twitter"
      : /Snapchat/i.test(ua) ? "snapchat"
      : /musical_ly|ByteLocale|TikTok/i.test(ua) ? "tiktok"
      : /MicroMessenger/i.test(ua) ? "wechat"
      : /WhatsApp/i.test(ua) ? "whatsapp"
      : /Telegram/i.test(ua) ? "telegram"
      : /; wv\)/i.test(ua) ? "android-webview"
      // iOS 인앱 WKWebView는 대개 Safari/ 토큰이 없다 (실제 사파리·크롬 iOS는 있음)
      : /iPhone|iPad|iPod/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) ? "ios-webview"
      : "";
    return m;
  }, []);
  const inAppBrowser = inAppName !== "";

  /**
   * 🔇 소리 강제 복구 — 앱은 지금까지 플레이어의 mute 상태를 **전혀 관리하지 않았다**.
   *   그래서 브라우저 autoplay 정책이나 프리롤 광고 뒤 상태 때문에 iframe 이 muted 로 시작하면
   *   아무 안내 없이 **무음으로 그대로 진행**됐다(사용자 신고: "두 번째 플레이에 소리가 없다").
   *   → setVolume(100) + unMute 를 적용하고, 계속 muted 면 false 를 돌려 UI 가 알리게 한다.
   *   반환값 true = 소리 정상(또는 판정 불가) / false = muted 가 남아 있음.
   */
  const forceSound = useCallback(() => {
    const p = playerRef.current as
      | (YouTubePlayer & { getInternalPlayer?: () => YouTubePlayer | null })
      | null;
    if (!p) return true; // 아직 준비 전 — 판정 보류(오탐 경고 방지)
    try {
      const inner = (p.getInternalPlayer?.() as YouTubePlayer | null) ?? p;
      inner.setVolume?.(100);
      if (inner.isMuted?.()) inner.unMute?.();
      const vol = (inner as { getVolume?: () => number }).getVolume?.();
      return !inner.isMuted?.() && vol !== 0;
    } catch {
      return true; // 예외 = 판정 불가 → 경고를 띄우지 않는다
    }
  }, []);

  /** 🔊 오리진 오디오 잠금 해제용 컨텍스트(세션 내 재사용) */
  const audioCtxRef = useRef<AudioContext | null>(null);

  /**
   * 🔊 **오리진 오디오 잠금 해제** — 반드시 사용자 제스처(탭) 핸들러 **안에서** 호출한다.
   *   (a) AudioContext.resume() (b) 짧은 거의-무음 톤의 **실제 재생**을 한 번 해 두면,
   *   이후 유튜브 iframe 이 '소리 있는 재생'을 허용받는다.
   *   안 하면 플레이어가 `muted=false` 라고 보고하면서도 실제로는 소리가 나지 않는다(2026-11-07 실측 —
   *   신고자가 진단 페이지에서 톤을 재생한 뒤 게임 소리가 살아났다).
   */
  const unlockAudio = useCallback(() => {
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        const ac = audioCtxRef.current ?? (audioCtxRef.current = new AC());
        if (ac.state === "suspended") void ac.resume();
      }
    } catch {
      /* noop */
    }
    try {
      const a = new Audio(UNLOCK_TONE_URI);
      a.volume = 1;
      // 검증/원격진단용 훅 — 실제로 재생됐는지(잠금 해제 성공)를 밖에서 확인할 수 있게 남긴다
      a.addEventListener("playing", () => {
        try {
          (window as unknown as Record<string, unknown>).__kpAudioUnlocked = {
            ctx: audioCtxRef.current?.state ?? null,
            at: Date.now(),
          };
        } catch {
          /* noop */
        }
      });
      void a.play().catch(() => {
        /* 자동재생 차단 — 무해 */
      });
    } catch {
      /* noop */
    }
  }, []);

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
    }
  }, [videoId, setIsVideoReady]);

  /**
   * 🚀 곡 전환 시 준비 판정 — **영상이 실제로 로드될 때까지 기다린다** (2026-11-22 롤백).
   *
   * 배경: 결과 화면에서도 이 화면을 **언마운트하지 않으므로**(유튜브 iframe 재사용 = 빠른 곡 전환)
   * 플레이어의 `onReady` 는 **다시 오지 않는다** → 그 자리를 채우려고 2026-11-18엔
   * "플레이어 객체가 있으면 준비완료"로 즉시 표시했다. 그런데 그건 **영상이 아직 로딩·버퍼링 중이어도**
   * 'TOUCH TO START' 를 띄운다는 뜻이고, 무거운 영상(3분급 롱폼)에서 재생이 붙기 전에 시작될 수 있다
   * (종호님 신고). → 이제 **새 영상의 길이가 실제로 읽힐 때까지** 기다린다(onReady 와 같은 기준).
   *   · `getVideoData().video_id` 로 **내가 요청한 영상인지** 확인한다 — 플레이어를 재사용하므로
   *     이전 곡의 길이가 남아 있어도 즉시 '준비됨'으로 오판하지 않는다.
   *   · 끝내 못 읽으면(플레이어 미지원·오류) 8초 상한 뒤 열어준다 — 기존 '영상이 멈췄어요' 안전장치가 뒤를 받친다.
   */
  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    let tries = 0;
    const check = () => {
      if (cancelled) return;
      const p = playerRef.current as {
        getVideoData?: () => { video_id?: string } | undefined;
        getDuration?: () => unknown;
      } | null;
      const canIdentify = typeof p?.getVideoData === "function";
      let loadedId: string | undefined;
      let dur = 0;
      try {
        loadedId = p?.getVideoData?.()?.video_id;
        const raw = p?.getDuration?.();
        dur = typeof raw === "number" ? raw : 0;
      } catch {
        /* noop */
      }
      // 내가 요청한 영상이 실제로 로드됐고 길이(메타데이터)까지 읽힌 시점 = 진짜 준비됨
      const sameVideo = canIdentify ? loadedId === videoId : true;
      if (sameVideo && dur > 0) {
        setIsVideoReady(true);
        return;
      }
      if (++tries >= 40) {
        setIsVideoReady(true); // 40 × 200ms = 8초 상한(플레이어가 응답하지 않는 예외 상황)
        return;
      }
      window.setTimeout(check, 200);
    };
    check();
    return () => {
      cancelled = true;
    };
  }, [videoId, setIsVideoReady]);

  /**
   * 결과 화면으로 넘어가면 **영상은 멈춘다** — 예전엔 게임 화면이 언마운트되며 iframe 이 사라져
   * 자동으로 멈췄지만, 이제는 살려두므로 직접 멈춰야 한다(안 멈추면 결과 화면에서 곡 꼬리가 계속 들린다).
   */
  useEffect(() => {
    if (mode === "playing") return;
    try {
      (playerRef.current as { pauseVideo?: () => void } | null)?.pauseVideo?.();
    } catch {
      /* noop */
    }
  }, [mode]);

  const handleGameStart = useCallback((restartFromBeginning = false) => {
    if (gameStarted || !isVideoReady) return;
    setStalled(false);
    setAutoNextPending(false);
    setGameStarted(true);
    const player = playerRef.current;
    unlockAudio(); // 🔊 제스처 안에서 오리진 오디오 잠금 해제(유튜브 iframe 소리 허용에 필요)
    if (player) {
      // 🎬 **재생 직전**(프리롤 광고가 시작되기 전)에 실제 영상 길이를 읽어 둔다 — 광고 오탐 방지용.
      //  ⚠️ onReady 시점엔 영상 메타데이터가 아직 없어 0 이 나오는 경우가 있다(2026-10-24 실측) → 여기서 다시 읽는다.
      try {
        const raw = (player as { getDuration?: () => unknown }).getDuration?.() as unknown;
        if (raw instanceof Promise) {
          void raw.then((v) => {
            const d = Number(v) || 0;
            if (d > 0) setVideoDuration(d);
          });
        } else {
          const d = Number(raw) || 0;
          if (d > 0) setVideoDuration(d);
        }
      } catch {
        /* noop — 읽기 실패 시 GameEngine 이 옛 휴리스틱으로 폴백 */
      }
      // ⏮️ '영상이 멈췄어요' 오버레이에서 탭 재시작할 때만 처음(0초)으로 되감는다
      //    ('처음부터 다시 시작합니다' 문구와 동작 일치). 일반 시작은 건드리지 않는다.
      if (restartFromBeginning) {
        try {
          (player as { seekTo?: (sec: number, allowSeekAhead?: boolean) => void }).seekTo?.(0, true);
        } catch {
          /* noop — seek 실패해도 재생 시도는 계속 */
        }
      }
      player.playVideo();
      forceSound(); // 🔇 시작과 동시에 소리 상태 보정 — muted 로 시작하면 무음 재생이 된다
    }
  }, [gameStarted, isVideoReady, setGameStarted, setAutoNextPending, setVideoDuration, forceSound, unlockAudio]);

  useEffect(() => {
    if (gameStarted || !isVideoReady || showSettings) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      e.preventDefault();
      handleGameStart();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gameStarted, isVideoReady, showSettings, handleGameStart]);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    setIsVideoReady(true);
    // ✅ 영상이 (재시도 끝에) 정상 준비되면 '재생 불가' 안내를 지운다 — 안 지우면 아래 토스트가
    //    건반(레인) 위에 계속 남아 터치를 가로챈다 (2026-11-30 종호님 신고).
    setVideoError(false);
    forceSound(); // 🔇 준비 시점에도 볼륨/음소거를 정상화해 둔다
    // 🎬 프리롤 광고 오탐 방지 — **재생 전**에 실제 영상 길이를 읽어 스토어에 남긴다(2026-10-24 사용자 신고 대응).
    //  프리롤 광고는 '재생' 시점에 시작하므로 이 시점의 duration 이 곧 영상 길이다.
    //  (예전엔 '차트가 영상보다 길다'는 이유로 광고로 오판해, 노래가 흐르는 동안 게임이 멈췄다)
    void (async () => {
      const p = event.target as { getDuration?: () => unknown };
      for (let i = 0; i < 6; i++) {
        try {
          const raw = p.getDuration?.() as unknown;
          const d = Number(raw instanceof Promise ? await raw : raw) || 0;
          if (d > 0) {
            setVideoDuration(d);
            return;
          }
        } catch {
          /* noop */
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    })();
  }, [setIsVideoReady, setVideoDuration, forceSound]);

  const onError = useCallback(() => {
    setVideoError(true);
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  /**
   * 🎬 로컬 MV 어댑터 — 유튜브 플레이어와 **같은 인터페이스**(getCurrentTime/getPlayerState/…)를
   *   `<video>` 로 흉내낸다. GameEngine·start·forceSound 는 이 인터페이스만 쓰므로 수정이 없다.
   *   PLAYER_STATE: 0=ENDED(영상 끝 감지) / 1=playing / 2=paused
   */
  useEffect(() => {
    if (!captureMv) return;
    const v = localVideoRef.current;
    if (!v) return;
    const adapter = {
      getCurrentTime: () => v.currentTime,
      getDuration: () => (Number.isFinite(v.duration) ? v.duration : 0),
      getPlayerState: () => (v.ended ? 0 : v.paused ? 2 : 1),
      // 🎬 스텝 캡처(capture=2)에선 MV 를 **재생하지 않는다** — 하네스가 프레임마다 시크한다
      playVideo: () => { if (captureStep) return; void v.play().catch(() => { /* 헤드리스 자동재생 플래그 필요 */ }); },
      pauseVideo: () => v.pause(),
      seekTo: (sec: number) => { try { v.currentTime = sec; } catch { /* noop */ } },
      setVolume: (n: number) => { v.volume = Math.max(0, Math.min(1, n / 100)); v.muted = false; },
      mute: () => { v.muted = true; },
      unMute: () => { v.muted = false; },
      isMuted: () => v.muted,
      getInternalPlayer: () => null,
      /** 캡처 모드 표식 — 하네스/디버그용 */
      __localMv: captureMv,
    };
    playerRef.current = adapter as unknown as YouTubePlayer;
    (window as unknown as Record<string, unknown>).__bmsLocalMv = captureMv;
    /** 🎬 하네스가 MV 프레임을 맞출 수 있게 video 요소를 노출(스텝 캡처) */
    (window as unknown as Record<string, unknown>).__bmsMvEl = v;
    setIsVideoReady(true);
    setVideoDuration(Number.isFinite(v.duration) ? v.duration : 0);
    if (!captureStep) void v.play().catch(() => { /* noop */ });
    return () => {
      playerRef.current = null;
      (window as unknown as Record<string, unknown>).__bmsLocalMv = null;
      (window as unknown as Record<string, unknown>).__bmsMvEl = null;
    };
  }, [captureMv, captureStep, setIsVideoReady, setVideoDuration]);

  /**
   * 유튜브 iframe이 아예 준비되지 않는 경우(삭제/비공개 영상, 임베드 차단 등) 워치독.
   * 이때는 onReady/onError가 둘 다 안 오는 경우가 있어 오버레이조차 뜨지 않고
   * "빈 레인 화면에서 아무것도 못 하는" 상태가 된다 → 복구 오버레이를 강제로 띄운다.
   */
  useEffect(() => {
    if (isVideoReady || !videoId) return;
    const timer = window.setTimeout(() => {
      setVideoError(true);
      setIsVideoReady(true);
      setStalled(true);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [isVideoReady, videoId, setIsVideoReady]);

  /**
   * 결과 화면에서 '다음 곡'으로 자동 진입했을 때도 **시작은 항상 탭(또는 키)**으로 한다.
   *
   * 예전엔 이 플래그로 TOUCH TO START를 건너뛰고 400ms probe 후 자동 재생을 시도했는데,
   * 모바일 autoplay 정책·버퍼링에 걸리면 "영상은 멈춘 채 게임만 시작"되어 아무것도 못 하는
   * 상태가 됐다(사용자 신고). 지금은 건너뛰지 않고 문구만 바꾼다.
   */
  useEffect(() => {
    if (!autoNextPending) return;
    setStalled(false);
  }, [autoNextPending]);

  /**
   * 🔇 재생 중 음소거 감시 (2026-11-07 사용자 신고 대응).
   *   autoplay 정책·프리롤 광고·재시작 직후에 iframe 플레이어가 muted 로 남으면 곡 소리가 안 난다.
   *   → 재생 시작 후 8초 동안 1초 간격으로 확인하며 복구를 시도하고, 끝까지 muted 면 HUD 에
   *     '소리 켜기' 버튼을 노출한다(광고가 끝나면 adWaiting 변화로 감시가 다시 돈다).
   */
  useEffect(() => {
    if (!gameStarted || videoFallback || mode !== "playing") {
      setAudioMuted(false);
      setMutedStuck(false);
      return;
    }
    // ⚠️ unMute 직후 바로 확인하면 'false' 로 보이는 경우가 있다(브라우저가 잠시 뒤 다시 mute).
    //    → 2틱 연속 정상일 때만 '복구됨'으로 본다. 감시는 20초까지(광고 뒤 mute 잔존 대비).
    let tries = 0;
    let okStreak = 0;
    // ⚠️ 예전엔 20초에서 감시를 끊었다 — 광고 뒤/중간에 다시 muted 가 되면
    //    '소리 켜기' 버튼조차 안 떠서 무음으로 끝까지 가는 신고가 있었다(2026-12-19).
    //    → 곡이 도는 동안 계속 감시한다(1초 간격, 비용 무시 가능).
    const timer = window.setInterval(() => {
      tries += 1;
      const ok = forceSound();
      okStreak = ok ? okStreak + 1 : 0;
      setAudioMuted(!ok || okStreak < 2);
      // 6초 넘게 자동 복구가 안 되면 '막힌 상태'로 보고 안내+리포트 버튼을 띄운다
      setMutedStuck(!ok && tries >= 6);
      if (ok && okStreak >= 2) setMutedStuck(false);
    }, 1000);
    if (!forceSound()) setAudioMuted(true);
    return () => window.clearInterval(timer);
  }, [gameStarted, videoFallback, mode, forceSound, adWaiting]);

  /**
   * 영상이 재생되지 않아 게임이 멈추는 상태 감지/복구.
   * 게임 시간은 유튜브 재생 시각을 그대로 쓰기 때문에, 재생이 시작되지 않으면 currentTime이
   * 0에서 멈춘다 → 노트가 하나도 나오지 않고 화면만 멈춰 보인다.
   * 시작 후 일정 시간 동안 진행이 없으면 시작을 되돌리고 '영상이 멈췄어요' 오버레이로 복구한다.
   * 대기 시간(2026-12-18 Android 신고 대응 — 느린 기기/인앱 브라우저 버퍼링 오탐):
   *   · 버퍼링 중(YouTube 상태 3)이면 최대 10초까지 기다린다 — 로딩 중인 정상 상태다.
   *   · 그 외 상태는 5초(기존 2.5초에서 연장).
   *   · 기다리는 동안 1초 간격으로 playVideo()+forceSound() 를 자동 재시도해,
   *     버퍼링이 끝나면 사용자 탭 없이 소리와 함께 시작되게 한다.
   */
  useEffect(() => {
    // 🎬 스텝 캡처(Phase 2)에서는 이 감시를 **끈다** — 시각을 하네스가 조종하므로 '재생이 멈춘' 개념이 없다.
    //    (켜 두면 캡처 프레임에 '영상이 멈췄어요' 오버레이가 찍혀 영상이 오염된다 — 2026-11-13 실측)
    if (!gameStarted || !videoId || mode !== "playing" || captureStep) return;
    const startedAt = performance.now();
    let adGraceUntil = 0;
    let lastRetryAt = 0;
    const timer = window.setInterval(() => {
      const st = useGameStore.getState();
      if (st.mode !== "playing" || !st.gameStarted || st.videoFallback) {
        window.clearInterval(timer);
        return;
      }
      // 🎬 프리롤 광고 중에는 이 감시를 유예한다 — 광고는 '정상 재생'이지 멈춤이 아니다.
      //    (게임 엔진이 adWaiting=true 로 두는 동안 currentTime 이 광고 시각이라 0 에 머물 수 있다)
      if (st.adWaiting) {
        adGraceUntil = performance.now();
        return;
      }
      const now = performance.now();
      const since = now - Math.max(startedAt, adGraceUntil);
      if (st.currentTime >= 0.2) return; // 재생이 붙었다 — 감시 종료는 effect 정리/다음 틱 조건에 맡긴다
      // 🔁 자동 재시도 — 버퍼링/음소거로 멈춰 있어도 1초 간격으로 재생+소리를 다시 건다.
      if (now - lastRetryAt >= 1000) {
        lastRetryAt = now;
        try {
          playerRef.current?.playVideo();
        } catch {
          /* noop */
        }
        forceSound();
      }
      // 버퍼링(상태 3)은 로딩 중인 정상 상태라 더 오래 기다린다.
      let playerState: number | undefined;
      try {
        playerState = (
          playerRef.current as { getPlayerState?: () => number } | null
        )?.getPlayerState?.();
      } catch {
        /* noop — 상태 판정 불가 시 기본 대기 */
      }
      const stallLimitMs = playerState === 3 ? 10000 : 5000;
      if (since > stallLimitMs) {
        window.clearInterval(timer);
        setGameStarted(false);
        setStalled(true);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [gameStarted, videoId, mode, setGameStarted, captureStep, forceSound]);

  /**
   * 🐞 버그 리포트 전송 — **사용자 탭 + 동의 체크 후에만** 보낸다(자동 전송 금지).
   * 수집 항목은 진단 최소치만: 기기/브라우저, 인앱 여부, 곡, 증상, 플레이어 상태.
   * 이름·이메일·IP는 보내지도 저장하지도 않는다(서버도 화이트리스트로 거른다).
   */
  const sendBugReport = useCallback(async () => {
    if (!reportConsent || reportState === "sending" || reportState === "sent") return;
    setReportState("sending");
    let playerState: number | null = null;
    let muted: boolean | null = null;
    let volume: number | null = null;
    try {
      const p = playerRef.current as unknown as {
        getPlayerState?: () => number;
        isMuted?: () => boolean;
        getVolume?: () => number;
        getInternalPlayer?: () => { getPlayerState?: () => number; isMuted?: () => boolean; getVolume?: () => number } | null;
      } | null;
      const inner = p?.getInternalPlayer?.() ?? p;
      playerState = inner?.getPlayerState?.() ?? null;
      muted = inner?.isMuted?.() ?? null;
      volume = inner?.getVolume?.() ?? null;
    } catch {
      /* 판정 불가 — null 로 보낸다 */
    }
    try {
      const r = await fetch("/api/bug-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consent: true,
          source: "game",
          symptom: reportSymptom,
          videoId: videoId ?? "",
          title: videoTitle ?? "",
          userAgent: navigator.userAgent,
          platform: navigator.platform ?? "",
          inAppBrowser,
          inAppName,
          audioCtxState: audioCtxRef.current?.state ?? "",
          audioSampleRate: audioCtxRef.current?.sampleRate ?? null,
          connection: (navigator as { connection?: { effectiveType?: string } }).connection?.effectiveType ?? "",
          screen: `${screen.width}x${screen.height}`,
          language: navigator.language ?? "",
          touch: "ontouchstart" in window,
          online: navigator.onLine,
          playerState,
          errorCode: null,
          currentTime: useGameStore.getState().currentTime ?? null,
          muted,
          volume,
          note: "",
        }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setReportState("sent");
    } catch {
      setReportState("error");
    }
  }, [reportConsent, reportState, videoId, videoTitle, inAppBrowser, inAppName, reportSymptom]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  /**
   * 입력 시각 계산: **이벤트가 생성된 시각**(e.timeStamp)을 우선 사용한다.
   * 핸들러는 이벤트 생성 후 10~50ms 늦게 실행될 수 있어(특히 곡이 빽빽할 때),
   * 실행 시각으로 판정하면 두 손가락이 동시에 닿아도 나중에 처리된 쪽이 늦게 판정된다
   * = "눌러도 억울하게 틀리는" 불공평(사용자 신고).
   */
  const judgeTimeOf = useCallback((eventWallMs?: number): number => {
    const wall = normalizeEventTimeStamp(eventWallMs);
    if (wall !== null) return livePlayTimeAt(wall, globalOffset);
    return livePlayTime(useGameStore.getState().currentTime, globalOffset);
  }, [globalOffset]);

  const handleLaneTouchStart = useCallback((laneIndex: number, isDrag = false, eventWallMs?: number) => {
    if (!gameStarted) {
      handleGameStart();
      return;
    }
    setLaneActive(laneIndex, true);
    setPressedLane(laneIndex, true);
    const adjustedTime = judgeTimeOf(eventWallMs);
    // 드래그로 들어온 입력은 '박자만 맞으면' ±1 레인까지 관용 판정 (오투잼 모바일 방식)
    processPlayHit(
      laneIndex,
      adjustedTime,
      isDrag ? { tolerateAdjacentLane: true } : undefined
    );
  }, [gameStarted, handleGameStart, judgeTimeOf, processPlayHit, setLaneActive, setPressedLane]);

  const handleLaneTouchEnd = useCallback((laneIndex: number, eventWallMs?: number) => {
    const state = useGameStore.getState();
    if (state.activeHolds[laneIndex]) {
      processHoldRelease(laneIndex, judgeTimeOf(eventWallMs));
    } else {
      setLaneActive(laneIndex, false);
    }
    setPressedLane(laneIndex, false);
  }, [judgeTimeOf, processHoldRelease, setLaneActive, setPressedLane]);

  const comboColor = combo >= 100
    ? "#ff00ff"
    : combo >= 50
    ? "#ff69b4"
    : combo >= 25
    ? "#a855f7"
    : combo >= 10
    ? "#ff5fa2"
    : "white";

  // 배경 영상 밝기 — 예전엔 dimmer 100%에서도 투명도 30%가 한계라 영상이 거의 안 보였다.
  // 이제 0%=완전히 가림, 100%=거의 그대로(90%)로 매핑하고 기본값도 올렸다.
  const videoOpacity = dimmer <= 0 ? 0 : 0.15 + (dimmer / 100) * 0.75;

  /**
   * 🚀 플레이어에 넘길 영상 (2026-11-18)
   *   결과 화면에서는 게임 화면을 언마운트하지 않아 플레이어가 살아 있다 → 그동안 `precueVideoId`(다음 곡)를
   *   미리 cue 해 두면 '다음 곡'을 누를 때 거의 즉시 재생된다(사전 버퍼링). 일반 플레이 중엔 항상 현재 곡.
   */
  const playerVideoId = mode === "result" ? precueVideoId ?? videoId : videoId;

  /**
   * 🐞 실패가 실제로 감지된 오버레이 안에서만 보여주는 안내+리포트 UI.
   * 인앱 브라우저라는 이유만으로 사전 경고를 띄우지 않는다(인앱에서도 잘 되는 경우 많음).
   */
  const renderBugReport = (symptom: "no-sound" | "video-stopped") => (
    <div
      className="mt-4 px-5 max-w-xs text-center"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {inAppBrowser && (
        <div className="mb-3">
          <p className="text-white/60 text-[11px] leading-relaxed mb-2">
            {inAppName === "google-app"
              ? t("구글 앱 안 브라우저에서는 게임 소리가 막히는 경우가 많아요. 크롬으로 kpopin.fly.dev 를 직접 열어보세요.")
              : inAppName === "instagram"
                ? t("인스타그램 안 브라우저에서는 게임 소리가 막히는 경우가 많아요. 크롬이나 사파리로 kpopin.fly.dev 를 직접 열어보세요.")
                : inAppName === "kakaotalk"
                  ? t("카카오톡 안 브라우저에서는 게임 소리가 막히는 경우가 많아요. 크롬이나 사파리로 kpopin.fly.dev 를 직접 열어보세요.")
                  : inAppName === "naver"
                    ? t("네이버 앱 안 브라우저에서는 게임 소리가 막히는 경우가 많아요. 크롬이나 사파리로 kpopin.fly.dev 를 직접 열어보세요.")
                    : t("앱 안 브라우저에서 영상 소리가 막히는 경우가 있어요. 크롬이나 사파리로 kpopin.fly.dev 를 직접 열어보세요.")}
          </p>
          <button
            onClick={() => {
              void navigator.clipboard?.writeText("https://kpopin.fly.dev/").catch(() => {});
            }}
            className="px-4 py-2 rounded-full border border-white/15 bg-white/5 text-white/70 text-[11px] font-bold tracking-widest"
            style={{ touchAction: "manipulation" }}
            data-testid="copy-game-link"
          >
            {t("📋 게임 링크 복사")}
          </button>
        </div>
      )}
      {reportState === "sent" ? (
        <p className="text-emerald-300 text-xs font-bold" data-testid="bug-report-sent">
          {t("✅ 리포트를 보냈어요. 감사합니다!")}
        </p>
      ) : reportState === "consent" || reportState === "sending" || reportState === "error" ? (
        <div className="text-left">
          <p className="text-white/50 text-[11px] leading-relaxed mb-2">
            {t("기기/브라우저 정보와 재생 상태만 보냅니다. 이름·이메일·IP는 저장하지 않아요.")}
          </p>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {([
              ["no-sound", "소리만 없음"],
              ["no-video", "영상만 없음"],
              ["both", "둘 다 없음"],
              ["stalled", "멈춤"],
              ["other", "기타"],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                onClick={() => setReportSymptom(v)}
                className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border ${
                  reportSymptom === v
                    ? "bg-pink-500/80 text-white border-pink-400"
                    : "bg-white/5 text-white/60 border-white/15"
                }`}
                style={{ touchAction: "manipulation" }}
              >
                {t(label)}
              </button>
            ))}
          </div>
          <label className="flex items-start gap-2 text-white/70 text-xs mb-3 cursor-pointer">
            <input
              type="checkbox"
              checked={reportConsent}
              onChange={(e) => setReportConsent(e.target.checked)}
              className="mt-0.5 w-4 h-4"
              data-testid="bug-report-consent"
            />
            <span>{t("위 진단 정보 전송에 동의합니다")}</span>
          </label>
          <button
            disabled={!reportConsent || reportState === "sending"}
            onClick={() => void sendBugReport()}
            className="w-full px-5 py-2.5 rounded-full bg-pink-500/80 text-white text-xs font-bold tracking-widest disabled:opacity-40"
            style={{ touchAction: "manipulation" }}
            data-testid="bug-report-send"
          >
            {reportState === "sending" ? t("보내는 중…") : t("🐞 버그 리포트 보내기")}
          </button>
          {reportState === "error" && (
            <p className="text-red-300 text-[11px] mt-2 text-center">
              {t("전송에 실패했어요. 다시 눌러주세요.")}
            </p>
          )}
        </div>
      ) : (
        <button
          onClick={() => {
            setReportSymptom(symptom);
            setReportState("consent");
          }}
          className="px-4 py-2 rounded-full border border-white/15 bg-white/5 text-white/50 text-[11px] font-bold tracking-widest"
          style={{ touchAction: "manipulation" }}
          data-testid="bug-report-open"
        >
          {t("🐞 안 되면 버그 리포트 보내기")}
        </button>
      )}
    </div>
  );

  return (
    <div
      className="bg-[#150a1e] flex justify-center overflow-hidden relative"
      style={{ height: "100dvh", touchAction: "none" }}
      onTouchMove={(e) => { if (e.touches.length > 1) e.preventDefault(); }}
    >
      <GameEngine playerRef={playerRef} />

      {/* 🎬 배경 영상 — 이제 **PC·모바일 모두 같은 구조**다(게임 화면 뒤에 겹쳐서 가운데 정렬).
          예전 PC는 화면을 좌우 2단으로 쪼개 영상(왼쪽)·게임(오른쪽)이 따로 떨어져 있었다 → 2026-09 변경 */}
      {playerVideoId && (
        <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden" data-testid="video-layer">
          <div className="w-full h-full" style={{ opacity: videoOpacity }}>
            {captureMv ? (
              /* 🎬 캡처 전용 로컬 MV — 버퍼링 없음(스톨 제거), 픽셀 접근 가능(Phase 2 토대) */
              <video
                ref={localVideoRef}
                src={captureMv}
                playsInline
                preload="auto"
                muted
                className="w-full h-full object-cover"
                data-testid="local-mv"
              />
            ) : (
              <YouTube
                videoId={playerVideoId}
                opts={{
                  width: "100%",
                  height: "100%",
                  playerVars: {
                    autoplay: 0,
                    controls: 0,
                    modestbranding: 1,
                    rel: 0,
                    iv_load_policy: 3,
                    disablekb: 1,
                  },
                }}
                onReady={onReady}
                onError={onError}
                className="w-full h-full"
                style={{ width: "100%", height: "100%" }}
              />
            )}
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-[#150a1e]/45 via-transparent to-[#150a1e]/65" />
        </div>
      )}

      {/* 🕹️ 게임(플레이) 화면 — 모바일은 전체 폭, PC는 **가운데 정렬된 한 줄기**로 오버랩.
          레인 폭 상한(lg 560 / xl 640)을 둬서 넓은 모니터에서 노트가 과하게 커지지 않게 한다. */}
      <div
        className="relative z-10 flex flex-col w-full h-full lg:max-w-[560px] xl:max-w-[640px] lg:bg-gradient-to-r lg:from-transparent lg:via-[#150a1e]/55 lg:to-transparent"
        style={{ height: "100dvh" }}
        data-testid="play-column"
      >
        <div className="flex items-center justify-between px-3 py-2 bg-black/50 backdrop-blur-sm border-b border-white/5 shrink-0">
          <button
            onClick={handleBack}
            className="flex items-center gap-1 text-white/40 active:text-white/80 text-sm transition-colors min-w-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {/* ✏️ 편집으로 — 에디터 '테스트'(편집 링크) 플레이 중에만 노출. 곡 중간에도 바로 터치업 복귀 */}
          {editorTest && (
            <button
              onClick={returnToEditor}
              aria-label={t("편집으로 돌아가기")}
              title={t("편집으로 돌아가기")}
              data-testid="back-to-editor"
              className="flex items-center gap-1 h-7 px-2 rounded-lg bg-pink-500/20 border border-pink-400/40 text-pink-100 text-[11px] font-bold active:bg-pink-500/40 transition-all shrink-0"
              style={{ touchAction: "manipulation" }}
            >
              <Pencil className="w-3.5 h-3.5" />
              {t("편집으로")}
            </button>
          )}

          <div className="flex items-center gap-3 sm:gap-5">
            <div className="text-center">
              <div className="text-[9px] text-white/35 tracking-widest">SCORE</div>
              <div className="text-sm sm:text-lg font-black text-pink-300 tabular-nums leading-tight">
                {score.toLocaleString()}
              </div>
            </div>
            <div className="text-center">
              <div className="text-[9px] text-white/35 tracking-widest">COMBO</div>
              <div className="text-sm sm:text-lg font-black tabular-nums leading-tight" style={{ color: comboColor }}>
                {combo}x
              </div>
            </div>
            {bpm > 0 && (
              <div className="text-center hidden sm:block">
                <div className="text-[9px] text-white/25 tracking-widest">BPM</div>
                <div className="text-sm font-bold text-white/40 tabular-nums leading-tight">{bpm}</div>
              </div>
            )}
            {/* 🏁 플레이 중 FULL 표시는 **시작 화면 제목 옆**과 **PC 정보 바(5K MODE 옆)** 에만 둔다.
                예전엔 여기 HUD 에 'CHART + FULL' 칩을 넣었는데 SCORE/COMBO/BPM 과 섞여 통계처럼 보여서 제거
                (2026-11-09 종호님: "char항목에 풀아이콘 만드는건 뭐야? 무슨 의도지?") */}
            {carryCombo > 0 && (
              <div className="text-center" data-testid="carry-combo">
                <div className="text-[9px] text-amber-200/60 tracking-widest">{t("이어하기")}</div>
                <div className="text-sm sm:text-lg font-black text-amber-300 tabular-nums leading-tight">
                  +{carryCombo}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* 🔇 소리 켜기 — 플레이어가 muted 로 남아 곡 소리가 안 날 때만 노출(자동 복구 실패 시) */}
            {audioMuted && (
              <button
                onClick={() => {
                  unlockAudio(); // 🔊 제스처 = 오리진 오디오 잠금 해제 기회
                  setAudioMuted(!forceSound());
                }}
                title={t("소리 켜기")}
                data-testid="sound-on-btn"
                className="text-[9px] font-black tracking-widest px-2 py-0.5 rounded-full animate-pulse min-h-[22px]"
                style={{
                  background: "rgba(255,95,162,0.22)",
                  color: "#fda4d3",
                  border: "1px solid rgba(255,95,162,0.5)",
                  touchAction: "manipulation",
                }}
              >
                🔇 {t("소리 켜기")}
              </button>
            )}
            {videoFallback && (
              <span
                className="text-[9px] font-black tracking-widest px-1.5 py-0.5 rounded-full"
                style={{
                  background: "rgba(250,204,21,0.18)",
                  color: "#fde047",
                  border: "1px solid rgba(250,204,21,0.4)",
                }}
              >
                {t("영상 없이")}
              </span>
            )}
            {autoPlay && (
              <span
                className="text-[9px] font-black tracking-widest px-1.5 py-0.5 rounded-full animate-pulse"
                style={{
                  background: "rgba(168,85,247,0.25)",
                  color: "#c084fc",
                  border: "1px solid rgba(168,85,247,0.5)",
                  animationDuration: "2s",
                }}
              >
                AUTO
              </span>
            )}
            <div className="flex gap-1.5 text-[11px] font-semibold">
              <span className="text-pink-400">{perfectCount}P</span>
              <span className="text-violet-400">{greatCount}G</span>
              <span className="text-red-400">{missCount}M</span>
            </div>
            <button
              onClick={() => setShowSettings(true)}
              className="text-white/35 hover:text-white active:text-pink-300 transition-colors ml-1"
              style={{ touchAction: "manipulation" }}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 relative min-h-0">
          {/* ⚡ 피버 버스트는 **노트 뒤**에 깔린다(노트를 가리지 않도록) */}
          <FeverBurst />
          <JudgmentDisplay />
          <NoteCanvas
            onLaneTouchStart={handleLaneTouchStart}
            onLaneTouchEnd={handleLaneTouchEnd}
          />
          <HitVfxCanvas />
          {/* 🐢 Phase 5 — 간주(브레이킹) 구간: 반투명 패널 + 스킵 버튼 (자동 스킵 아님) */}
          <BreakOverlay />
          {/* ⚡ 피버 배지(상시 HUD) — 노트 위, 오버레이(z-20) 아래 */}
          <FeverBadge />

          {isVideoReady && !gameStarted && stalled && (
            <div
              className="absolute inset-0 z-20 flex flex-col items-center justify-center select-none"
              style={{ background: "rgba(5,5,16,0.88)", backdropFilter: "blur(6px)", touchAction: "manipulation" }}
              onPointerDown={() => handleGameStart(true)}
              data-testid="stall-overlay"
            >
              <div className="text-lg sm:text-xl font-black tracking-widest text-yellow-300 mb-2 animate-pulse">
                {t("영상이 멈췄어요")}
              </div>
              <p className="text-white/45 text-xs tracking-wide mb-6 text-center px-6">
                {t("화면을 누르면 처음부터 다시 시작합니다")}
              </p>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setStalled(false);
                  setVideoFallback(true);
                  setGameStarted(true);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="px-5 py-3 rounded-full border border-white/15 bg-white/5 text-white/60 text-xs font-bold tracking-widest"
                style={{ touchAction: "manipulation" }}
                data-testid="play-without-video"
              >
                {t("영상 없이 플레이")}
              </button>
              <p className="text-white/20 text-[10px] mt-2">{t("멜로디 없이 채보만 진행됩니다")}</p>
              {renderBugReport("video-stopped")}
            </div>
          )}

          {/* 🔇 소리가 자동 복구로 안 풀릴 때만 — 안내+리포트 (사전 경고 아님) */}
          {gameStarted && mutedStuck && (
            <div
              className="absolute left-1/2 -translate-x-1/2 bottom-24 z-20 flex flex-col items-center select-none rounded-2xl border border-white/15 bg-[#150a1e]/90 backdrop-blur-md px-4 py-3 shadow-[0_0_30px_rgba(0,0,0,0.5)]"
              data-testid="muted-stuck-banner"
            >
              <p className="text-white/80 text-xs font-bold">{t("🔇 소리가 안 나오고 있어요")}</p>
              {renderBugReport("no-sound")}
            </div>
          )}

          {/* 🎬 프리롤 광고 대기 안내 — 광고 시간을 게임 시각으로 오인하지 않도록 시작을 잠시 보류한다 */}
          {gameStarted && adWaiting && (
            <div
              className="absolute inset-0 z-20 flex items-center justify-center select-none pointer-events-none"
              data-testid="ad-waiting"
            >
              <div className="px-5 py-3 rounded-2xl border border-white/15 bg-[#150a1e]/85 backdrop-blur-md text-center shadow-[0_0_30px_rgba(0,0,0,0.5)]">
                <div className="text-sm sm:text-base font-black tracking-widest text-white/90 mb-1 animate-pulse">
                  {t("광고 재생 중이에요")}
                </div>
                <p className="text-white/45 text-[11px] tracking-wide">{t("광고가 끝나면 바로 시작합니다")}</p>
              </div>
            </div>
          )}

          {isVideoReady && !gameStarted && !stalled && (
            <div
              className="absolute inset-0 z-20 flex flex-col items-center justify-center select-none"
              style={{ background: "rgba(5,5,16,0.82)", backdropFilter: "blur(6px)", touchAction: "manipulation" }}
              onPointerDown={(e) => {
                if (!showSettings) handleGameStart();
              }}
            >
              {videoTitle && (
                <div className="flex items-center justify-center gap-2 mb-5 px-6 max-w-xs">
                  {/* 제목이 잘려도 FULL 뱃지는 안 잘리게 분리(제목만 truncate) */}
                  <p className="text-white/50 text-xs sm:text-sm font-medium tracking-wider truncate">
                    ♪ {videoTitle}
                  </p>
                  {fullChart && <FullBadge />}
                </div>
              )}
              {!videoTitle && !videoId && (
                <p className="text-white/30 text-xs tracking-widest mb-5">AUTO-GENERATED CHART</p>
              )}

              <div className="mb-3 pointer-events-none">
                <div
                  className="text-2xl sm:text-3xl font-black tracking-widest text-transparent bg-clip-text"
                  style={{
                    backgroundImage: autoPlay
                      ? "linear-gradient(90deg, #a855f7, #c084fc)"
                      : "linear-gradient(90deg, #ff5fa2, #a855f7)",
                    animation: "pulse-text 1.6s ease-in-out infinite",
                  }}
                >
                  {/* 🎛️ 2026-10-25 사용자 지적: 오토플레이 UI 가 메인에서 너무 컸다 → 시작 프롬프트는
                      항상 "시작" 문구로 통일하고, 오토 상태는 우측 상단 **작은 칩**으로만 표시한다. */}
                  {autoNextPending
                    ? t("다음 곡 준비 완료")
                    : "TOUCH TO START"}
                </div>
              </div>
              <p className="text-white/25 text-xs tracking-widest mb-6 pointer-events-none">
                {autoPlay
                  ? t("노트가 자동으로 입력됩니다")
                  : autoNextPending
                  ? t("탭하면 바로 시작합니다")
                  : "or press any key"}
              </p>
              {carryCombo > 0 && !autoPlay && (
                <p
                  className="text-amber-300/80 text-[11px] font-bold tracking-wide mb-4 pointer-events-none"
                  data-testid="carry-notice"
                >
                  {t("🔁 이어하기 +{n} 콤보로 시작", { n: carryCombo })}
                </p>
              )}

              {/* 🎛️ 오토플레이 토글 — 예전엔 화면 가운데 **큰 알약 버튼**(px-5 py-3 + 문구)이라 메인을 크게
                  차지했다(2026-10-25 사용자: "너무 크다, 플레이 전 우측 상단에 조그맣게").
                  → 시작 전에만 보이는 **우측 상단 소형 칩**으로 이동. 플레이가 시작되면 사라지고 HUD 배지만 남는다. */}
              <button
                onPointerDown={(e) => { e.stopPropagation(); setAutoPlay(!autoPlay); }}
                aria-label={t("오토플레이")}
                title={t("오토플레이 — 노트 자동 입력")}
                data-testid="autoplay-toggle"
                className={`fixed top-3 right-3 z-40 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[10px] font-bold tracking-widest transition-all active:scale-95 ${
                  autoPlay
                    ? "bg-violet-500/30 border-violet-400/60 text-violet-200"
                    : "bg-black/45 border-white/15 text-white/45 hover:text-white/70"
                }`}
                style={{ touchAction: "manipulation" }}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${autoPlay ? "bg-violet-300" : "bg-white/25"}`} />
                AUTO {autoPlay ? "ON" : "OFF"}
              </button>

              {!autoPlay && (
                <div className="flex gap-1.5 items-center pointer-events-none">
                  {laneKeys.map((k, i) => (
                    <div
                      key={i}
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center text-[11px] sm:text-xs font-bold"
                      style={{
                        borderColor: laneColors[i] + "55",
                        color: laneColors[i],
                        background: laneColors[i] + "11",
                      }}
                    >
                      {k}
                    </div>
                  ))}
                </div>
              )}
              {!autoPlay && (
                <p className="text-white/15 text-[10px] mt-2 tracking-widest pointer-events-none">
                  {laneKeys.join(" · ")}
                </p>
              )}
            </div>
          )}
        </div>

        {/* 🖥️ PC 전용 정보 바 — 예전엔 왼쪽 패널이었는데 이제 영상 위에 겹치므로 아래쪽에 컴팩트하게.
            설정에서 바꾼 키(laneKeyMap)가 여기에 그대로 반영된다. */}
        <div
          className="hidden lg:flex flex-col items-center gap-1.5 px-4 py-3 border-t border-white/5 bg-black/35 backdrop-blur-sm shrink-0 pointer-events-none"
          data-testid="pc-info-bar"
        >
          <h1 className="text-lg font-black text-white/90 text-center truncate max-w-full">
            {videoTitle || "Unknown Track"}
          </h1>
          <div className="flex items-center gap-4 text-white/45 text-xs font-semibold">
            <span>BPM {bpm}</span>
            <span>{keyMode}K MODE</span>
            {fullChart && <FullBadge />}
            {autoPlay && <span className="text-violet-400">AUTO PLAY ON</span>}
          </div>
          <div className="flex gap-1.5 items-center">
            <span className="text-white/25 text-[10px] tracking-widest mr-1">KEYS</span>
            {laneKeys.map((k, i) => (
              <kbd
                key={i}
                className="px-2 py-0.5 bg-white/5 rounded border border-white/10 text-[11px] font-bold min-w-[26px] text-center"
                style={{ color: laneColors[i] }}
              >
                {k}
              </kbd>
            ))}
          </div>
        </div>

        {/* ⚠️ 안내 토스트는 **터치를 절대 가로채지 않는다**(pointer-events-none) + 게임이 시작되면 사라진다.
            예전엔 건반(레인) 위에 계속 떠 있어서 터치가 막혀 "플레이가 안 되는" 상태가 됐다 (2026-11-30 종호님 신고). */}
        {videoError && !gameStarted && (
          <div className="absolute bottom-16 left-1/2 -translate-x-1/2 bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-xs px-3 py-2 rounded-lg whitespace-nowrap z-30 pointer-events-none">
            {t("영상 재생 불가 — '영상 없이 플레이'를 눌러주세요")}
          </div>
        )}
      </div>

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          keyMode={keyMode}
          currentUrl={youtubeUrl || (videoId ? `https://youtu.be/${videoId}` : undefined)}
        />
      )}
    </div>
  );
}
