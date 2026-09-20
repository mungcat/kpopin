import { useEffect, useState } from "react";
import { useGameStore } from "./store/gameStore";
import MenuPage from "./pages/MenuPage";
import GamePage from "./pages/GamePage";
import EditorPage from "./pages/EditorPage";
import ResultPage from "./pages/ResultPage";
import { parseShareParam, fetchChartFromUrl, type ParsedShareChart } from "./utils/chartLibrary";

function LoadingOverlay({ message }: { message: string }) {
  return (
    <div className="fixed inset-0 z-[9999] bg-[#050510] flex flex-col items-center justify-center gap-5">
      <div
        className="w-14 h-14 rounded-2xl flex items-center justify-center"
        style={{ background: "linear-gradient(135deg, #00f5ff22, #a855f722)", border: "1px solid rgba(0,245,255,0.25)" }}
      >
        <svg viewBox="0 0 24 24" className="w-7 h-7 text-cyan-400 animate-pulse" fill="currentColor">
          <path d="M12 3a9 9 0 100 18A9 9 0 0012 3zm0 2a7 7 0 110 14A7 7 0 0112 5zm-1 3v5l4 2.5-.75 1.3L10 14V8h1z" />
        </svg>
      </div>
      <div className="text-center">
        <h1
          className="text-3xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-500 animate-pulse"
          style={{ animationDuration: "1.2s" }}
        >
          BMS.tube
        </h1>
        <p className="text-white/30 text-xs tracking-widest mt-1 animate-pulse" style={{ animationDuration: "1.2s" }}>
          {message}
        </p>
      </div>
      <div className="flex gap-1.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="w-1.5 h-1.5 rounded-full bg-cyan-400/60"
            style={{
              animation: "bounce 1s ease-in-out infinite",
              animationDelay: `${i * 0.15}s`,
            }}
          />
        ))}
      </div>
      <style>{`
        @keyframes bounce {
          0%, 100% { transform: translateY(0); opacity: 0.4; }
          50% { transform: translateY(-6px); opacity: 1; }
        }
      `}</style>
    </div>
  );
}

export default function App() {
  const {
    mode,
    setMode,
    setChart,
    setVideoId,
    setVideoTitle,
    setBpm,
    setStartOffset,
  } = useGameStore();

  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("채보 불러오는 중...");

  function applyChart(parsed: ParsedShareChart) {
    if (parsed.videoId) {
      setVideoId(parsed.videoId);
      setVideoTitle(parsed.title || null);
    } else {
      setVideoId(null);
      setVideoTitle(parsed.title || null);
    }
    setBpm(parsed.bpm);
    setStartOffset(parsed.startOffset);
    setChart(parsed.notes);
    setMode("playing");
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jsonParam = params.get("json");
    const chartParam = params.get("chart");
    const vParam = params.get("v");

    const clearUrl = () => {
      const url = new URL(window.location.href);
      url.search = "";
      window.history.replaceState({}, "", url.toString());
    };

    if (jsonParam) {
      setLoadingMsg("외부 채보 파일 불러오는 중...");
      setLoading(true);
      fetchChartFromUrl(jsonParam)
        .then((parsed) => {
          setLoading(false);
          if (!parsed || parsed.notes.length === 0) return;
          applyChart(parsed);
          clearUrl();
        })
        .catch(() => setLoading(false));
      return;
    }

    if (chartParam) {
      setLoadingMsg("채보 데이터 파싱 중...");
      setLoading(true);
      setTimeout(() => {
        const parsed = parseShareParam(chartParam);
        setLoading(false);
        if (!parsed || parsed.notes.length === 0) return;
        if (vParam) parsed.videoId = vParam;
        applyChart(parsed);
        clearUrl();
      }, 100);
    }
  }, []);

  if (loading) {
    return <LoadingOverlay message={loadingMsg} />;
  }

  return (
    <div className="dark flex justify-center w-full min-h-[100dvh] bg-[#050510]">
      <div className="w-full h-full sm:max-w-[480px] lg:max-w-none">
        {mode === "menu" && <MenuPage />}
        {mode === "playing" && <GamePage />}
        {mode === "editor" && <EditorPage />}
        {mode === "result" && <ResultPage />}
      </div>
    </div>
  );
}
