import { useState } from "react";
import { Play, Music, Github } from "lucide-react";
import { useGameStore } from "../store/gameStore";
import { extractVideoId } from "../utils/youtube";
import { LANE_KEYS } from "../utils/chart";

export default function MenuPage() {
  const { youtubeUrl, setYoutubeUrl, setVideoId, setMode, resetGame } = useGameStore();
  const [error, setError] = useState("");
  const [urlInput, setUrlInput] = useState(youtubeUrl);

  const handleStart = (mode: "playing" | "editor") => {
    setError("");
    const videoId = extractVideoId(urlInput.trim());
    if (!urlInput.trim() || !videoId) {
      setError("유효한 유튜브 URL 또는 영상 ID를 입력해주세요.");
      return;
    }
    resetGame();
    setYoutubeUrl(urlInput.trim());
    setVideoId(videoId);
    setMode(mode);
  };

  return (
    <div className="min-h-screen bg-[#050510] flex flex-col items-center justify-center relative overflow-hidden">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {[...Array(20)].map((_, i) => (
          <div
            key={i}
            className="absolute w-px bg-gradient-to-b from-transparent via-cyan-500/20 to-transparent"
            style={{
              left: `${(i + 1) * 5}%`,
              top: 0,
              bottom: 0,
              animationDelay: `${i * 0.3}s`,
            }}
          />
        ))}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,245,255,0.05)_0%,transparent_70%)]" />
      </div>

      <div className="relative z-10 w-full max-w-lg px-6 flex flex-col items-center gap-8">
        <div className="text-center">
          <div className="flex items-center justify-center gap-3 mb-2">
            <Music className="w-8 h-8 text-cyan-400" />
            <h1 className="text-4xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-500">
              KEYBEAT
            </h1>
          </div>
          <p className="text-cyan-300/60 text-sm tracking-widest uppercase">
            YouTube 7Key Rhythm Game
          </p>
        </div>

        <div className="w-full bg-white/5 border border-cyan-500/20 rounded-xl p-6 backdrop-blur-sm space-y-4">
          <div>
            <label className="block text-cyan-300 text-xs font-semibold tracking-widest uppercase mb-2">
              YouTube URL
            </label>
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleStart("playing")}
              placeholder="https://youtube.com/watch?v=..."
              className="w-full bg-black/40 border border-cyan-500/30 rounded-lg px-4 py-3 text-white text-sm placeholder-white/20 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
            />
            {error && (
              <p className="mt-2 text-red-400 text-xs">{error}</p>
            )}
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => handleStart("playing")}
              className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 hover:from-cyan-400 hover:to-violet-500 text-white font-bold py-3 rounded-lg transition-all duration-200 shadow-lg shadow-cyan-500/20"
            >
              <Play className="w-4 h-4" />
              게임 시작
            </button>
            <button
              onClick={() => handleStart("editor")}
              className="flex-1 flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-violet-500/30 hover:border-violet-400 text-violet-300 font-bold py-3 rounded-lg transition-all duration-200"
            >
              채보 에디터
            </button>
          </div>
        </div>

        <div className="w-full bg-white/5 border border-white/10 rounded-xl p-4 backdrop-blur-sm">
          <p className="text-white/40 text-xs font-semibold tracking-widest uppercase mb-3">
            키 배치
          </p>
          <div className="flex justify-center gap-2">
            {LANE_KEYS.map((key, i) => (
              <div
                key={i}
                className="flex flex-col items-center gap-1"
              >
                <div
                  className="w-10 h-10 rounded-md border flex items-center justify-center text-xs font-bold"
                  style={{
                    borderColor: i === 3 ? "rgba(255,255,255,0.3)" : i % 2 === 0 ? "rgba(0,245,255,0.3)" : "rgba(123,47,255,0.3)",
                    color: i === 3 ? "white" : i % 2 === 0 ? "#00f5ff" : "#a855f7",
                    background: "rgba(0,0,0,0.3)",
                  }}
                >
                  {key === "Space" ? "SP" : key}
                </div>
                <span className="text-white/30 text-xs">{i + 1}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-white/20 text-xs text-center">
          Perfect: ±80ms / Great: ±150ms
        </p>
      </div>
    </div>
  );
}
