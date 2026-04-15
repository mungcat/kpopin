import { useGameStore } from "../store/gameStore";
import { Trophy, RotateCcw, Home } from "lucide-react";
import { generateDummyChart } from "../utils/chart";

export default function ResultPage() {
  const {
    score,
    maxCombo,
    perfectCount,
    greatCount,
    missCount,
    chart,
    resetGame,
    videoId,
    setMode,
    setVideoId,
    setIsVideoReady,
    setChart,
  } = useGameStore();

  const totalNotes = chart.length;
  const accuracy =
    totalNotes > 0
      ? ((perfectCount * 100 + greatCount * 70) / (totalNotes * 100)) * 100
      : 0;

  const getRank = (acc: number) => {
    if (acc >= 95) return { label: "S", color: "#00f5ff" };
    if (acc >= 85) return { label: "A", color: "#a855f7" };
    if (acc >= 70) return { label: "B", color: "#22d3ee" };
    if (acc >= 55) return { label: "C", color: "#84cc16" };
    return { label: "D", color: "#ef4444" };
  };

  const rank = getRank(accuracy);

  const handleRetry = () => {
    resetGame();
    setIsVideoReady(false);
    setMode("playing");
  };

  const handleMenu = () => {
    resetGame();
    setVideoId(null);
    setMode("menu");
  };

  return (
    <div
      className="bg-[#050510] flex items-center justify-center relative overflow-hidden px-4"
      style={{ height: "100dvh" }}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,245,255,0.08)_0%,transparent_60%)]" />

      <div className="relative z-10 w-full max-w-xs flex flex-col items-center gap-5">
        <div className="flex items-center gap-2">
          <Trophy className="w-7 h-7 text-yellow-400" />
          <h1 className="text-2xl sm:text-3xl font-black tracking-widest text-white">RESULT</h1>
        </div>

        <div
          className="text-7xl sm:text-8xl font-black"
          style={{
            color: rank.color,
            textShadow: `0 0 30px ${rank.color}, 0 0 60px ${rank.color}44`,
          }}
        >
          {rank.label}
        </div>

        <div className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="text-center">
            <div className="text-white/40 text-xs tracking-widest mb-1">SCORE</div>
            <div className="text-3xl sm:text-4xl font-black text-cyan-300 tabular-nums">
              {score.toLocaleString()}
            </div>
          </div>

          <div className="h-px bg-white/10" />

          <div className="grid grid-cols-2 gap-3">
            <div className="text-center">
              <div className="text-white/40 text-xs">ACCURACY</div>
              <div className="text-lg sm:text-xl font-bold text-white">
                {accuracy.toFixed(1)}%
              </div>
            </div>
            <div className="text-center">
              <div className="text-white/40 text-xs">MAX COMBO</div>
              <div className="text-lg sm:text-xl font-bold text-violet-300">{maxCombo}x</div>
            </div>
          </div>

          <div className="h-px bg-white/10" />

          <div className="grid grid-cols-3 gap-2">
            <div className="text-center bg-cyan-500/10 rounded-xl p-3">
              <div className="text-cyan-400 text-xs font-semibold">PERFECT</div>
              <div className="text-xl font-black text-cyan-300">{perfectCount}</div>
            </div>
            <div className="text-center bg-violet-500/10 rounded-xl p-3">
              <div className="text-violet-400 text-xs font-semibold">GREAT</div>
              <div className="text-xl font-black text-violet-300">{greatCount}</div>
            </div>
            <div className="text-center bg-red-500/10 rounded-xl p-3">
              <div className="text-red-400 text-xs font-semibold">MISS</div>
              <div className="text-xl font-black text-red-300">{missCount}</div>
            </div>
          </div>
        </div>

        <div className="flex gap-3 w-full">
          <button
            onClick={handleRetry}
            className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold py-3 rounded-2xl"
            style={{ touchAction: "manipulation" }}
          >
            <RotateCcw className="w-4 h-4" />
            다시 하기
          </button>
          <button
            onClick={handleMenu}
            className="flex-1 flex items-center justify-center gap-2 bg-white/5 border border-white/10 text-white/60 font-bold py-3 rounded-2xl"
            style={{ touchAction: "manipulation" }}
          >
            <Home className="w-4 h-4" />
            메뉴
          </button>
        </div>
      </div>
    </div>
  );
}
