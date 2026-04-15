import { useRef, useState, useCallback } from "react";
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
  } = useGameStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const [videoError, setVideoError] = useState(false);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    event.target.playVideo();
    setTimeout(() => {
      setIsVideoReady(true);
    }, 500);
  }, [setIsVideoReady]);

  const onError = useCallback(() => {
    setVideoError(true);
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  return (
    <div className="min-h-screen bg-[#050510] flex flex-col overflow-hidden relative">
      <GameEngine playerRef={playerRef} />

      <div className="absolute inset-0 pointer-events-none z-0">
        {videoId && (
          <div className="w-full h-full opacity-30">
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
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#050510]/60 via-transparent to-[#050510]/80" />
      </div>

      <div className="relative z-10 flex flex-col h-screen">
        <div className="flex items-center justify-between px-4 py-2 bg-black/40 backdrop-blur-sm border-b border-white/5">
          <button
            onClick={handleBack}
            className="flex items-center gap-1 text-white/40 hover:text-white/80 text-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            메뉴
          </button>

          <div className="flex items-center gap-6">
            <div className="text-center">
              <div className="text-xs text-white/40 tracking-widest">SCORE</div>
              <div className="text-xl font-black text-cyan-300 tabular-nums">
                {score.toLocaleString()}
              </div>
            </div>
            <div className="text-center">
              <div className="text-xs text-white/40 tracking-widest">COMBO</div>
              <div
                className="text-xl font-black tabular-nums"
                style={{
                  color: combo > 10 ? "#a855f7" : combo > 5 ? "#00f5ff" : "white",
                  textShadow: combo > 10 ? "0 0 10px #a855f7" : "none",
                }}
              >
                {combo}x
              </div>
            </div>
          </div>

          <div className="flex gap-3 text-xs text-right">
            <span className="text-cyan-400">{perfectCount}P</span>
            <span className="text-violet-400">{greatCount}G</span>
            <span className="text-red-400">{missCount}M</span>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center relative">
          <JudgmentDisplay />
          <div className="relative" style={{ touchAction: "none" }}>
            <NoteCanvas />
          </div>
        </div>

        {videoError && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-sm px-4 py-2 rounded-lg">
            영상 로드 불가 — 채보는 계속 실행됩니다 (S D F Space J K L 키로 플레이)
          </div>
        )}
      </div>
    </div>
  );
}
