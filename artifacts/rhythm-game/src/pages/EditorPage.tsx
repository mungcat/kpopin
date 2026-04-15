import { useRef, useState, useCallback } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import GameEngine from "../components/GameEngine";
import { ArrowLeft, Copy, Trash2, Download } from "lucide-react";
import { chartToJson, LANE_KEYS } from "../utils/chart";

export default function EditorPage() {
  const {
    videoId,
    recordedNotes,
    clearRecordedNotes,
    laneActive,
    setMode,
    resetGame,
    setIsVideoReady,
  } = useGameStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const [copied, setCopied] = useState(false);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  const handleCopy = async () => {
    const json = chartToJson(recordedNotes);
    await navigator.clipboard.writeText(json);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const json = chartToJson(recordedNotes);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chart-${videoId}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#050510] flex overflow-hidden">
      <GameEngine playerRef={playerRef} />

      <div className="flex-1 flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 bg-black/60 backdrop-blur-sm border-b border-violet-500/20">
          <button
            onClick={handleBack}
            className="flex items-center gap-1 text-white/40 hover:text-white/80 text-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            메뉴
          </button>
          <div className="text-violet-300 text-sm font-bold tracking-widest">
            채보 에디터 — 키를 눌러 기록
          </div>
          <div className="text-white/40 text-xs">
            {recordedNotes.length} notes
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1 p-4">
            {videoId && (
              <div className="w-full aspect-video max-h-72 rounded-xl overflow-hidden border border-violet-500/20 mb-4">
                <YouTube
                  videoId={videoId}
                  opts={{
                    width: "100%",
                    height: "100%",
                    playerVars: {
                      autoplay: 0,
                      controls: 1,
                      modestbranding: 1,
                    },
                  }}
                  onReady={onReady}
                  className="w-full h-full"
                  style={{ width: "100%", height: "100%" }}
                />
              </div>
            )}

            <div className="flex gap-2 mb-4">
              {LANE_KEYS.map((key, i) => (
                <div
                  key={i}
                  className="flex-1 h-16 rounded-lg border flex items-center justify-center text-sm font-bold transition-all duration-75"
                  style={{
                    borderColor: laneActive[i]
                      ? i === 3 ? "white" : i % 2 === 0 ? "#00f5ff" : "#7b2fff"
                      : "rgba(255,255,255,0.1)",
                    background: laneActive[i]
                      ? i === 3 ? "rgba(255,255,255,0.2)" : i % 2 === 0 ? "rgba(0,245,255,0.2)" : "rgba(123,47,255,0.2)"
                      : "rgba(0,0,0,0.3)",
                    color: i === 3 ? "white" : i % 2 === 0 ? "#00f5ff" : "#a855f7",
                    boxShadow: laneActive[i]
                      ? `0 0 15px ${i === 3 ? "rgba(255,255,255,0.3)" : i % 2 === 0 ? "rgba(0,245,255,0.3)" : "rgba(123,47,255,0.3)"}`
                      : "none",
                  }}
                >
                  {key === "Space" ? "SP" : key}
                </div>
              ))}
            </div>

            <p className="text-white/30 text-xs text-center">
              영상 재생 중 키를 누르면 해당 시간에 노트가 기록됩니다
            </p>
          </div>

          <div className="w-72 border-l border-white/5 flex flex-col bg-black/40">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/5">
              <span className="text-white/60 text-xs font-semibold tracking-widest uppercase">
                기록된 채보 JSON
              </span>
              <div className="flex gap-2">
                <button
                  onClick={handleCopy}
                  className="text-white/40 hover:text-cyan-300 transition-colors"
                  title="복사"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <button
                  onClick={handleDownload}
                  className="text-white/40 hover:text-violet-300 transition-colors"
                  title="다운로드"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  onClick={clearRecordedNotes}
                  className="text-white/40 hover:text-red-400 transition-colors"
                  title="초기화"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {copied && (
              <div className="mx-4 mt-2 bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs px-3 py-1.5 rounded-lg">
                클립보드에 복사됨!
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4">
              <pre className="text-xs text-green-400 font-mono leading-relaxed whitespace-pre-wrap break-all">
                {chartToJson(recordedNotes)}
              </pre>
            </div>

            <div className="border-t border-white/5 px-4 py-3">
              <div className="grid grid-cols-7 gap-1 mb-2">
                {LANE_KEYS.map((k, i) => {
                  const count = recordedNotes.filter((n) => n.key === i + 1).length;
                  return (
                    <div key={i} className="text-center">
                      <div className="text-white/30 text-xs">{k === "Space" ? "SP" : k}</div>
                      <div className="text-white/60 text-xs font-bold">{count}</div>
                    </div>
                  );
                })}
              </div>
              <div className="text-white/30 text-xs text-center">
                총 {recordedNotes.length}개 노트
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
