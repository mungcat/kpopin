import { useRef, useState, useCallback, useEffect } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import GameEngine from "../components/GameEngine";
import { ArrowLeft, Copy, Trash2, Download, FileJson, X, Play } from "lucide-react";
import { chartToJson, LANE_KEYS, LANE_COLORS, saveChartToStorage, clearChartStorage } from "../utils/chart";

export default function EditorPage() {
  const {
    videoId,
    recordedNotes,
    clearRecordedNotes,
    laneActive,
    setMode,
    resetGame,
    setIsVideoReady,
    addRecordedNote,
    setLaneActive,
    startTestPlay,
  } = useGameStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const [copied, setCopied] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const lastTimeRef = useRef(0);

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
    }
  }, [videoId, setIsVideoReady]);

  useEffect(() => {
    saveChartToStorage(recordedNotes);
  }, [recordedNotes]);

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
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = json;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const json = chartToJson(recordedNotes);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chart-${videoId ?? "demo"}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearAll = () => {
    clearRecordedNotes();
    clearChartStorage();
  };

  const getCurrentTimeValue = useCallback(async () => {
    if (!playerRef.current) return lastTimeRef.current;
    try {
      const t = await playerRef.current.getCurrentTime();
      lastTimeRef.current = t;
      return t;
    } catch {
      return lastTimeRef.current;
    }
  }, []);

  const handleLaneTap = useCallback(async (laneIndex: number) => {
    setLaneActive(laneIndex, true);
    const t = await getCurrentTimeValue();
    addRecordedNote({ time: parseFloat(t.toFixed(3)), key: laneIndex + 1 });
    setTimeout(() => setLaneActive(laneIndex, false), 120);
  }, [setLaneActive, addRecordedNote, getCurrentTimeValue]);

  const handleTestPlay = () => {
    if (recordedNotes.length === 0) return;
    startTestPlay();
  };

  return (
    <div
      className="bg-[#050510] flex flex-col overflow-hidden"
      style={{ height: "100dvh" }}
    >
      <GameEngine playerRef={playerRef} />

      <div className="flex items-center justify-between px-3 py-2.5 bg-black/60 backdrop-blur-sm border-b border-violet-500/20 shrink-0">
        <button
          onClick={handleBack}
          className="flex items-center gap-1 text-white/40 text-sm transition-colors"
          style={{ touchAction: "manipulation" }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">메뉴</span>
        </button>
        <div className="text-violet-300 text-xs sm:text-sm font-bold tracking-wider">
          채보 에디터
        </div>
        <div className="flex items-center gap-2">
          <span className="text-white/30 text-xs">{recordedNotes.length}개</span>
          <button
            onClick={() => setShowJson(true)}
            className="text-white/40 hover:text-cyan-300 transition-colors"
            style={{ touchAction: "manipulation" }}
          >
            <FileJson className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        {videoId && (
          <div className="w-full shrink-0" style={{ maxHeight: "40dvh" }}>
            <YouTube
              videoId={videoId}
              opts={{
                width: "100%",
                height: "100%",
                playerVars: { autoplay: 0, controls: 1, modestbranding: 1 },
              }}
              onReady={onReady}
              className="w-full"
              style={{ width: "100%", aspectRatio: "16/9" }}
            />
          </div>
        )}

        {!videoId && (
          <div className="p-3 text-center text-white/30 text-xs shrink-0">
            URL 없이 에디터 모드 — 타임스탬프만 기록됩니다
          </div>
        )}

        <div className="shrink-0 px-3 py-3">
          <p className="text-white/30 text-xs text-center mb-3">
            레인을 터치하거나 키보드를 눌러 기록
          </p>
          <div className="flex gap-1.5">
            {LANE_KEYS.map((key, i) => {
              const color = LANE_COLORS[i];
              const active = laneActive[i];
              return (
                <button
                  key={i}
                  className="flex-1 h-16 rounded-xl border flex items-center justify-center text-sm font-bold transition-all duration-75"
                  style={{
                    borderColor: active ? color : "rgba(255,255,255,0.1)",
                    background: active ? color + "22" : "rgba(0,0,0,0.35)",
                    color: color,
                    boxShadow: active ? `0 0 18px ${color}55` : "none",
                    touchAction: "manipulation",
                  }}
                  onPointerDown={(e) => { e.preventDefault(); handleLaneTap(i); }}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-3 min-h-0">
          <div className="bg-black/30 border border-white/5 rounded-xl p-3 h-full min-h-[80px]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-white/40 text-xs tracking-widest uppercase">최근 기록</span>
              <div className="flex gap-3">
                <button onClick={handleCopy} className="text-white/40 hover:text-cyan-300 transition-colors" style={{ touchAction: "manipulation" }}>
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button onClick={handleClearAll} className="text-white/40 hover:text-red-400 transition-colors" style={{ touchAction: "manipulation" }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recordedNotes.slice(-40).map((note, idx) => {
                const color = LANE_COLORS[note.key - 1];
                return (
                  <span
                    key={idx}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded-md border"
                    style={{ color, borderColor: color + "44", background: color + "11" }}
                  >
                    {note.time.toFixed(2)}s·{note.key}
                  </span>
                );
              })}
              {recordedNotes.length === 0 && (
                <p className="text-white/20 text-xs">아직 기록된 노트가 없습니다</p>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 px-3 pb-4">
          <button
            onClick={handleTestPlay}
            disabled={recordedNotes.length === 0}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm transition-all"
            style={{
              touchAction: "manipulation",
              background: recordedNotes.length > 0
                ? "linear-gradient(90deg, #7c3aed, #00f5ff)"
                : "rgba(255,255,255,0.05)",
              color: recordedNotes.length > 0 ? "#fff" : "rgba(255,255,255,0.2)",
              boxShadow: recordedNotes.length > 0 ? "0 0 24px rgba(0,245,255,0.25)" : "none",
              cursor: recordedNotes.length > 0 ? "pointer" : "not-allowed",
            }}
          >
            <Play className="w-4 h-4" />
            Test Play ({recordedNotes.length}개 노트)
          </button>
        </div>
      </div>

      {showJson && (
        <div className="absolute inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <span className="text-cyan-300 font-bold text-sm tracking-widest">채보 JSON</span>
            <div className="flex items-center gap-3">
              <button
                onClick={handleCopy}
                className="flex items-center gap-1.5 bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-semibold px-3 py-1.5 rounded-lg"
                style={{ touchAction: "manipulation" }}
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? "복사됨!" : "복사"}
              </button>
              <button
                onClick={handleDownload}
                className="flex items-center gap-1.5 bg-violet-500/20 border border-violet-500/30 text-violet-300 text-xs font-semibold px-3 py-1.5 rounded-lg"
                style={{ touchAction: "manipulation" }}
              >
                <Download className="w-3.5 h-3.5" />
                저장
              </button>
              <button
                onClick={() => setShowJson(false)}
                className="text-white/40 hover:text-white transition-colors"
                style={{ touchAction: "manipulation" }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            <div className="grid grid-cols-7 gap-2 mb-4 text-center">
              {LANE_KEYS.map((k, i) => (
                <div key={i}>
                  <div className="text-white/30 text-xs">{k}</div>
                  <div className="font-bold text-sm" style={{ color: LANE_COLORS[i] }}>
                    {recordedNotes.filter((n) => n.key === i + 1).length}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-white/40 text-xs mb-3 text-center">총 {recordedNotes.length}개 노트</div>
            <pre className="text-xs text-green-400 font-mono leading-relaxed whitespace-pre-wrap break-all bg-black/40 rounded-xl p-3">
              {chartToJson(recordedNotes)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
