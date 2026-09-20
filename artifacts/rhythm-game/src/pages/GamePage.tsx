import { useRef, useState, useCallback, useEffect } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import NoteCanvas from "../components/NoteCanvas";
import JudgmentDisplay from "../components/JudgmentDisplay";
import GameEngine from "../components/GameEngine";
import HitVfxCanvas from "../components/HitVfxCanvas";
import SettingsModal from "../components/SettingsModal";
import { ArrowLeft, Settings } from "lucide-react";
import { getLaneKeys, getLaneColors } from "../utils/chart";

export default function GamePage() {
  const {
    videoId,
    videoTitle,
    youtubeUrl,
    score,
    combo,
    perfectCount,
    greatCount,
    missCount,
    setIsVideoReady,
    isVideoReady,
    gameStarted,
    setGameStarted,
    setMode,
    resetGame,
    processPlayHit,
    processHoldRelease,
    setLaneActive,
    bpm,
    keyMode,
  } = useGameStore();

  const laneKeys = getLaneKeys(keyMode);
  const laneColors = getLaneColors(keyMode);

  const { dimmer, globalOffset, autoPlay, setAutoPlay } = useConfigStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
    }
  }, [videoId, setIsVideoReady]);

  const handleGameStart = useCallback(() => {
    if (gameStarted || !isVideoReady) return;
    setGameStarted(true);
    if (playerRef.current) {
      playerRef.current.playVideo();
    }
  }, [gameStarted, isVideoReady, setGameStarted]);

  useEffect(() => {
    if (gameStarted || !isVideoReady || showSettings) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      handleGameStart();
    };
    window.addEventListener("keydown", onKey, { once: true });
    return () => window.removeEventListener("keydown", onKey);
  }, [gameStarted, isVideoReady, showSettings, handleGameStart]);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const onError = useCallback(() => {
    setVideoError(true);
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  const handleLaneTouchStart = useCallback((laneIndex: number) => {
    if (!gameStarted) {
      handleGameStart();
      return;
    }
    setLaneActive(laneIndex, true);
    const rawTime = useGameStore.getState().currentTime;
    const adjustedTime = rawTime + globalOffset / 1000;
    processPlayHit(laneIndex, adjustedTime);
  }, [gameStarted, handleGameStart, processPlayHit, setLaneActive, globalOffset]);

  const handleLaneTouchEnd = useCallback((laneIndex: number) => {
    const state = useGameStore.getState();
    if (state.activeHolds[laneIndex]) {
      const rawTime = state.currentTime;
      const adjustedTime = rawTime + globalOffset / 1000;
      processHoldRelease(laneIndex, adjustedTime);
    } else {
      setLaneActive(laneIndex, false);
    }
  }, [processHoldRelease, setLaneActive, globalOffset]);

  const comboColor = combo >= 100
    ? "#ff00ff"
    : combo >= 50
    ? "#ff69b4"
    : combo >= 25
    ? "#a855f7"
    : combo >= 10
    ? "#00f5ff"
    : "white";

  const videoOpacity = dimmer / 100 * 0.3;

  return (
    <div
      className="bg-[#050510] flex flex-col lg:flex-row overflow-hidden relative"
      style={{ height: "100dvh", touchAction: "none" }}
      onTouchMove={(e) => { if (e.touches.length > 1) e.preventDefault(); }}
    >
      <GameEngine playerRef={playerRef} />

      {videoId && (
        <div className="absolute inset-0 pointer-events-none z-0 lg:static lg:flex-1 lg:flex lg:flex-col lg:items-center lg:justify-center lg:bg-black/40 lg:border-r lg:border-white/5 lg:p-4">
          <div className="w-full h-full lg:w-full lg:h-auto lg:aspect-video lg:rounded-2xl lg:overflow-hidden lg:shadow-2xl lg:shadow-cyan-500/10 lg:max-w-4xl" style={{ opacity: videoOpacity }}>
            <YouTube
              videoId={videoId}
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
              className="w-full h-full lg:aspect-video"
              style={{ width: "100%", height: "100%" }}
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-[#050510]/60 via-transparent to-[#050510]/75 lg:hidden" />
          
          {/* Desktop Left Panel Info */}
          <div className="hidden lg:flex flex-col items-center mt-8 pointer-events-auto w-full max-w-4xl px-4">
            <h1 className="text-2xl font-black text-white/90 text-center mb-2">{videoTitle || "Unknown Track"}</h1>
            <div className="flex items-center gap-4 text-white/50 text-sm font-medium">
              <span>BPM {bpm}</span>
              <span>{keyMode}K MODE</span>
              {autoPlay && <span className="text-violet-400">AUTO PLAY ON</span>}
            </div>
            
            <div className="mt-12 text-center text-white/30 text-xs tracking-widest leading-relaxed">
              <p className="mb-2">KEYBOARD CONTROLS</p>
              <div className="flex gap-2 justify-center mb-1">
                {getLaneKeys(keyMode).map(k => (
                  <kbd key={k} className="px-2 py-1 bg-white/5 rounded border border-white/10 uppercase">{k}</kbd>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="relative z-10 flex flex-col lg:w-[480px] xl:w-[540px] shrink-0 lg:bg-[#050510]" style={{ height: "100dvh" }}>
        <div className="flex items-center justify-between px-3 py-2 bg-black/50 backdrop-blur-sm border-b border-white/5 shrink-0">
          <button
            onClick={handleBack}
            className="flex items-center gap-1 text-white/40 active:text-white/80 text-sm transition-colors min-w-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 sm:gap-5">
            <div className="text-center">
              <div className="text-[9px] text-white/35 tracking-widest">SCORE</div>
              <div className="text-sm sm:text-lg font-black text-cyan-300 tabular-nums leading-tight">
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
          </div>

          <div className="flex items-center gap-2">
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
              <span className="text-cyan-400">{perfectCount}P</span>
              <span className="text-violet-400">{greatCount}G</span>
              <span className="text-red-400">{missCount}M</span>
            </div>
            <button
              onClick={() => setShowSettings(true)}
              className="text-white/35 hover:text-white active:text-cyan-300 transition-colors ml-1"
              style={{ touchAction: "manipulation" }}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 relative min-h-0">
          <JudgmentDisplay />
          <NoteCanvas
            onLaneTouchStart={handleLaneTouchStart}
            onLaneTouchEnd={handleLaneTouchEnd}
          />
          <HitVfxCanvas />

          {isVideoReady && !gameStarted && (
            <div
              className="absolute inset-0 z-20 flex flex-col items-center justify-center select-none"
              style={{ background: "rgba(5,5,16,0.82)", backdropFilter: "blur(6px)", touchAction: "manipulation" }}
              onPointerDown={(e) => {
                if (!showSettings) handleGameStart();
              }}
            >
              {videoTitle && (
                <p className="text-white/50 text-xs sm:text-sm font-medium tracking-wider mb-5 px-6 text-center max-w-xs truncate">
                  ♪ {videoTitle}
                </p>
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
                      : "linear-gradient(90deg, #00f5ff, #a855f7)",
                    animation: "pulse-text 1.6s ease-in-out infinite",
                  }}
                >
                  {autoPlay ? "AUTO PLAY" : "TOUCH TO START"}
                </div>
              </div>
              <p className="text-white/25 text-xs tracking-widest mb-6 pointer-events-none">
                {autoPlay ? "노트가 자동으로 입력됩니다" : "or press any key"}
              </p>

              <button
                onPointerDown={(e) => { e.stopPropagation(); setAutoPlay(!autoPlay); }}
                className={`flex items-center gap-2 px-5 py-3 rounded-full border text-xs font-bold tracking-widest transition-all mb-6 ${
                  autoPlay
                    ? "bg-violet-500/25 border-violet-400/60 text-violet-300"
                    : "bg-white/5 border-white/15 text-white/30 hover:border-white/30 hover:text-white/60"
                }`}
                style={{ touchAction: "manipulation" }}
              >
                <span
                  className={`w-2 h-2 rounded-full transition-colors ${autoPlay ? "bg-violet-400" : "bg-white/20"}`}
                />
                AUTO PLAY {autoPlay ? "ON" : "OFF"}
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

        {videoError && (
          <div className="absolute bottom-16 left-1/2 -translate-x-1/2 bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-xs px-3 py-2 rounded-lg whitespace-nowrap z-30">
            영상 로드 불가 — 터치/키보드로 플레이
          </div>
        )}
      </div>

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentUrl={youtubeUrl || (videoId ? `https://youtu.be/${videoId}` : undefined)}
        />
      )}
    </div>
  );
}
