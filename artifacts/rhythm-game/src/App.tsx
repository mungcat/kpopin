import { useEffect } from "react";
import { useGameStore } from "./store/gameStore";
import MenuPage from "./pages/MenuPage";
import GamePage from "./pages/GamePage";
import EditorPage from "./pages/EditorPage";
import ResultPage from "./pages/ResultPage";
import { parseShareParam } from "./utils/chartLibrary";

export default function App() {
  const { mode, setMode, setChart, setVideoId, setVideoTitle, setBpm, setStartOffset } = useGameStore();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const chartParam = params.get("chart");
    if (!chartParam) return;

    const parsed = parseShareParam(chartParam);
    if (!parsed || parsed.notes.length === 0) return;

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

    const url = new URL(window.location.href);
    url.searchParams.delete("chart");
    window.history.replaceState({}, "", url.toString());
  }, []);

  return (
    <div className="dark">
      {mode === "menu" && <MenuPage />}
      {mode === "playing" && <GamePage />}
      {mode === "editor" && <EditorPage />}
      {mode === "result" && <ResultPage />}
    </div>
  );
}
