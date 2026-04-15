import { useState, useEffect } from "react";
import { Play, Music, Pencil, BookOpen } from "lucide-react";
import { useGameStore } from "../store/gameStore";
import { extractVideoId } from "../utils/youtube";
import { LANE_KEYS, generateDummyChart, loadChartFromStorage } from "../utils/chart";

export default function MenuPage() {
  const {
    youtubeUrl,
    setYoutubeUrl,
    setVideoId,
    setVideoTitle,
    setMode,
    resetGame,
    setChart,
  } = useGameStore();

  const [error, setError] = useState("");
  const [urlInput, setUrlInput] = useState(youtubeUrl);
  const [savedChartCount, setSavedChartCount] = useState(0);
  const [fetchingTitle, setFetchingTitle] = useState(false);

  useEffect(() => {
    const saved = loadChartFromStorage();
    setSavedChartCount(saved ? saved.length : 0);
  }, []);

  const fetchVideoTitle = async (videoId: string): Promise<string | null> => {
    try {
      setFetchingTitle(true);
      const res = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`
      );
      if (!res.ok) return null;
      const data = await res.json();
      return data.title ?? null;
    } catch {
      return null;
    } finally {
      setFetchingTitle(false);
    }
  };

  const handleStart = async (mode: "playing" | "editor") => {
    setError("");
    resetGame();

    if (urlInput.trim()) {
      const videoId = extractVideoId(urlInput.trim());
      if (!videoId) {
        setError("유효한 유튜브 URL 또는 영상 ID를 입력해주세요.");
        return;
      }
      setYoutubeUrl(urlInput.trim());
      setVideoId(videoId);

      const title = await fetchVideoTitle(videoId);
      setVideoTitle(title);
    } else {
      setVideoId(null);
      setVideoTitle(null);

      if (mode === "playing") {
        const saved = loadChartFromStorage();
        if (saved && saved.length > 0) {
          setChart(saved);
        } else {
          setChart(generateDummyChart(120));
        }
      }
    }

    setMode(mode);
  };

  const laneColors = ["#00f5ff", "#a855f7", "#00f5ff", "#ffffff", "#00f5ff", "#a855f7", "#00f5ff"];

  return (
    <div
      className="bg-[#050510] flex flex-col items-center justify-center relative overflow-hidden px-4"
      style={{ minHeight: "100dvh" }}
    >
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {[...Array(14)].map((_, i) => (
          <div
            key={i}
            className="absolute w-px bg-gradient-to-b from-transparent via-cyan-500/15 to-transparent"
            style={{ left: `${(i + 1) * 7}%`, top: 0, bottom: 0 }}
          />
        ))}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,245,255,0.06)_0%,transparent_70%)]" />
      </div>

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center gap-5 py-8">
        <div className="text-center">
          <div className="flex items-center justify-center gap-2 mb-1">
            <Music className="w-6 h-6 text-cyan-400" />
            <h1 className="text-3xl sm:text-4xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-500">
              KEYBEAT
            </h1>
          </div>
          <p className="text-cyan-300/50 text-xs tracking-widest uppercase">
            YouTube 7Key Rhythm Game
          </p>
        </div>

        <div className="w-full bg-white/5 border border-cyan-500/20 rounded-2xl p-4 backdrop-blur-sm space-y-3">
          <div>
            <label className="block text-cyan-300 text-xs font-semibold tracking-widest uppercase mb-1.5">
              YouTube URL{" "}
              <span className="text-white/30 font-normal normal-case">(선택)</span>
            </label>
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleStart("playing")}
              placeholder="https://youtube.com/watch?v=... (비워두면 저장 채보)"
              className="w-full bg-black/40 border border-cyan-500/30 rounded-xl px-3 py-2.5 text-white text-sm placeholder-white/15 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
            />
            {error && <p className="mt-1.5 text-red-400 text-xs">{error}</p>}
          </div>

          {!urlInput.trim() && savedChartCount > 0 && (
            <div className="flex items-center gap-2 bg-violet-500/10 border border-violet-500/25 rounded-xl px-3 py-2">
              <BookOpen className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <p className="text-violet-300 text-xs">
                저장된 채보 {savedChartCount}개 노트 — 게임 시작 시 자동 로드
              </p>
            </div>
          )}

          <div className="flex gap-2">
            <button
              onClick={() => handleStart("playing")}
              disabled={fetchingTitle}
              className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 active:from-cyan-400 active:to-violet-500 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-cyan-500/20 disabled:opacity-60"
              style={{ touchAction: "manipulation" }}
            >
              <Play className="w-4 h-4" />
              {fetchingTitle ? "로딩..." : "게임 시작"}
            </button>
            <button
              onClick={() => handleStart("editor")}
              disabled={fetchingTitle}
              className="flex-1 flex items-center justify-center gap-2 bg-white/5 active:bg-white/10 border border-violet-500/30 active:border-violet-400 text-violet-300 font-bold py-3 rounded-xl transition-all disabled:opacity-60"
              style={{ touchAction: "manipulation" }}
            >
              <Pencil className="w-4 h-4" />
              에디터
            </button>
          </div>
        </div>

        <div className="w-full bg-white/4 border border-white/8 rounded-2xl p-4 backdrop-blur-sm">
          <p className="text-white/35 text-[10px] font-semibold tracking-widest uppercase mb-3">
            키 배치 / 레인
          </p>
          <div className="flex justify-center gap-1.5">
            {LANE_KEYS.map((key, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <div
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg border flex items-center justify-center text-xs font-bold"
                  style={{
                    borderColor: laneColors[i] + "55",
                    color: laneColors[i],
                    background: laneColors[i] + "11",
                  }}
                >
                  {key}
                </div>
                <span className="text-white/25 text-[10px]">{i + 1}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="text-white/20 text-xs text-center space-y-1">
          <p>Perfect ±80ms / Great ±150ms</p>
          <p className="text-white/15">
            {savedChartCount > 0
              ? `에디터 채보 저장됨 (${savedChartCount}노트) · URL 없이 바로 시작 가능`
              : "URL 없이 시작하면 자동 생성 채보(2분)로 플레이"}
          </p>
        </div>
      </div>
    </div>
  );
}
