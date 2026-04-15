import { useRef, useState, useCallback, useEffect } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import NoteCanvas from "../components/NoteCanvas";
import JudgmentDisplay from "../components/JudgmentDisplay";
import GameEngine from "../components/GameEngine";
import { ArrowLeft } from "lucide-react";

export default function GamePage() {
  const {
    videoId,
    score,
    combo,
    perfectCount,
    greatCount,
    missCount,
    setIsVideoReady,
    setMode,
    resetGame,
    processPlayHit,
    setLaneActive,
  } = useGameStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const [videoError, setVideoError] = useState(false);
  const lastTimeRef = useRef(0);

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
    }
  }, [videoId, setIsVideoReady]);

  const getCurrentTimeSync = useCallback(async () => {
    if (!playerRef.current) return lastTimeRef.current;
    try {
      const t = await playerRef.current.getCurrentTime();
      lastTimeRef.current = t;
      return t;
    } catch {
      return lastTimeRef.current;
    }
  }, []);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    event.target.playVideo();
    setTimeout(() => setIsVideoReady(true), 500);
  }, [setIsVideoReady]);

  const onError = useCallback(() => {
    setVideoError(true);
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  const handleLaneTouchStart = useCallback(async (laneIndex: number) => {
    setLaneActive(laneIndex, true);
    const t = await getCurrentTimeSync();
    processPlayHit(laneIndex, t);
  }, [processPlayHit, setLaneActive, getCurrentTimeSync]);

  const handleLaneTouchEnd = useCallback((laneIndex: number) => {
    setLaneActive(laneIndex, false);
  }, [setLaneActive]);

  return (
    <div
      className="bg-[#050510] flex flex-col overflow-hidden relative"
      style={{ height: "100dvh" }}
    >
      <GameEngine playerRef={playerRef} />

      {videoId && (
        <div className="absolute inset-0 pointer-events-none z-0">
          <div className="w-full h-full opacity-25">
            <YouTube
              videoId={videoId}
              opts={{
                width: "100%",
                height: "100%",
                playerVars: {
                  autoplay: 1,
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
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-[#050510]/70 via-transparent to-[#050510]/80" />
        </div>
      )}


      <div className="relative z-10 flex flex-col" style={{ height: "100dvh" }}>
        <div className="flex items-center justify-between px-3 py-2 bg-black/50 backdrop-blur-sm border-b border-white/5 shrink-0">
          <button
            onClick={handleBack}
            className="flex items-center gap-1 text-white/40 active:text-white/80 text-sm transition-colors min-w-[48px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">메뉴</span>
          </button>

          <div className="flex items-center gap-4 sm:gap-6">
            <div className="text-center">
              <div className="text-[10px] text-white/40 tracking-widest">SCORE</div>
              <div className="text-base sm:text-xl font-black text-cyan-300 tabular-nums leading-tight">
                {score.toLocaleString()}
              </div>
            </div>
            <div className="text-center">
              <div className="text-[10px] text-white/40 tracking-widest">COMBO</div>
              <div
                className="text-base sm:text-xl font-black tabular-nums leading-tight transition-colors"
                style={{
                  color: combo >= 50 ? "#ff00ff" : combo >= 20 ? "#a855f7" : combo >= 10 ? "#00f5ff" : "white",
                }}
              >
                {combo}x
              </div>
            </div>
          </div>

          <div className="flex gap-2 text-xs font-semibold">
            <span className="text-cyan-400">{perfectCount}P</span>
            <span className="text-violet-400">{greatCount}G</span>
            <span className="text-red-400">{missCount}M</span>
          </div>
        </div>

        <div className="flex-1 relative min-h-0">
          <JudgmentDisplay />
          <NoteCanvas
            onLaneTouchStart={handleLaneTouchStart}
            onLaneTouchEnd={handleLaneTouchEnd}
          />
        </div>

        {videoError && (
          <div className="absolute bottom-16 left-1/2 -translate-x-1/2 bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-xs px-3 py-2 rounded-lg whitespace-nowrap z-30">
            영상 로드 불가 — 터치/키보드로 플레이
          </div>
        )}
      </div>
    </div>
  );
}
