import { useRef, useState, useCallback, useEffect } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import GameEngine from "../components/GameEngine";
import NoteCanvas from "../components/NoteCanvas";
import SettingsModal from "../components/SettingsModal";
import {
  ArrowLeft,
  Play,
  Square,
  Trash2,
  Download,
  Upload,
  Settings,
  Crosshair,
  ChevronRight,
  Copy,
  FileJson,
  X,
} from "lucide-react";
import { chartToJson, parseChartData, LANE_KEYS, LANE_COLORS } from "../utils/chart";
import { saveChartJson, loadChartJson } from "../utils/storage";

export default function EditorPage() {
  const {
    videoId,
    youtubeUrl,
    recordedNotes,
    setMode,
    resetGame,
    setIsVideoReady,
    isVideoReady,
    setGameStarted,
    gameStarted,
    startTestPlay,
    setSelectedSongId,
    setBpm,
    setChart,
    setStartOffset,
    bpm,
    startOffset,
    laneActive,
    addRecordedNote,
    setLaneActive,
  } = useGameStore();

  const { scrollSpeed } = useConfigStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastTimeRef = useRef(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [syncFlash, setSyncFlash] = useState(false);
  const [videoTitle, setVideoTitle] = useState("");

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
      return;
    }
    fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
      .then((r) => r.json())
      .then((d) => setVideoTitle(d.title || ""))
      .catch(() => {});
  }, [videoId, setIsVideoReady]);

  useEffect(() => {
    if (!videoId) return;
    const draft = loadChartJson(`${videoId}_draft`);
    if (draft) {
      const parsed = parseChartData(draft);
      if (parsed.notes.length > 0) {
        useGameStore.setState({ recordedNotes: parsed.notes });
        if (parsed.bpm && parsed.bpm !== 120) setBpm(parsed.bpm);
        if (parsed.startOffset) setStartOffset(parsed.startOffset);
      }
    }
  }, [videoId]);

  useEffect(() => {
    if (recordedNotes.length > 0 && videoId) {
      saveChartJson(`${videoId}_draft`, chartToJson(recordedNotes, startOffset, bpm));
    }
  }, [recordedNotes, videoId, startOffset, bpm]);

  const onReady = useCallback((event: YouTubeEvent) => {
    playerRef.current = event.target;
    setIsVideoReady(true);
  }, [setIsVideoReady]);

  const getCurrentTime = useCallback(async () => {
    if (!playerRef.current) return lastTimeRef.current;
    try {
      const t = await playerRef.current.getCurrentTime();
      lastTimeRef.current = t;
      return t;
    } catch {
      return lastTimeRef.current;
    }
  }, []);

  const handleStartRecording = useCallback(() => {
    if (!isVideoReady) return;
    setGameStarted(true);
    playerRef.current?.playVideo();
  }, [isVideoReady, setGameStarted]);

  const handleStopRecording = useCallback(() => {
    setGameStarted(false);
    playerRef.current?.pauseVideo();
  }, [setGameStarted]);

  const handleSyncStart = useCallback(async () => {
    const t = await getCurrentTime();
    setStartOffset(parseFloat(t.toFixed(3)));
    setSyncFlash(true);
    setTimeout(() => setSyncFlash(false), 1000);
  }, [getCurrentTime, setStartOffset]);

  const handleLaneTap = useCallback(async (laneIndex: number) => {
    setLaneActive(laneIndex, true);
    const t = await getCurrentTime();
    addRecordedNote({ time: parseFloat(t.toFixed(3)), key: laneIndex + 1 });
    setTimeout(() => setLaneActive(laneIndex, false), 120);
  }, [setLaneActive, addRecordedNote, getCurrentTime]);

  const handleClear = useCallback(() => {
    if (confirm("모든 노트를 삭제할까요?")) {
      useGameStore.setState({ recordedNotes: [] });
    }
  }, []);

  const handleExport = useCallback(() => {
    const json = chartToJson(recordedNotes, startOffset, bpm);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `keybeat_chart_${videoId || "custom"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }, [recordedNotes, videoId, startOffset, bpm]);

  const handleCopy = useCallback(async () => {
    const json = chartToJson(recordedNotes, startOffset, bpm);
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
  }, [recordedNotes, startOffset, bpm]);

  const handleImport = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const parsed = parseChartData(text);
      if (parsed.notes.length > 0) {
        useGameStore.setState({ recordedNotes: parsed.notes });
        if (parsed.bpm !== 120) setBpm(parsed.bpm);
        if (parsed.startOffset !== 0) setStartOffset(parsed.startOffset);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }, [setBpm, setStartOffset]);

  const handleTestPlay = useCallback(() => {
    if (recordedNotes.length === 0) return;
    setSelectedSongId(videoId);
    const sorted = [...recordedNotes].sort((a, b) => a.time - b.time);
    setChart(sorted);
    startTestPlay();
  }, [recordedNotes, setChart, setSelectedSongId, startTestPlay, videoId]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  return (
    <div
      className="bg-[#050510] flex flex-col overflow-hidden relative"
      style={{ height: "100dvh" }}
    >
      <GameEngine playerRef={playerRef} />

      {videoId && (
        <div className="absolute inset-0 pointer-events-none z-0">
          <YouTube
            videoId={videoId}
            opts={{
              width: "100%",
              height: "100%",
              playerVars: { autoplay: 0, controls: 0, modestbranding: 1, rel: 0 },
            }}
            onReady={onReady}
            onError={() => setIsVideoReady(true)}
            className="w-full h-full"
            style={{ width: "100%", height: "100%", opacity: 0.15 }}
          />
          <div className="absolute inset-0 bg-[#050510]/72" />
        </div>
      )}

      <div className="relative z-10 flex flex-col" style={{ height: "100dvh" }}>
        <div className="px-3 py-2.5 bg-black/60 backdrop-blur-sm border-b border-white/8 flex items-center gap-2 shrink-0">
          <button onClick={handleBack} className="text-white/40 hover:text-white/80 transition-colors">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-white/75 text-xs font-bold truncate">
              {videoTitle || videoId || "DEMO MODE"}
            </p>
            <p className="text-white/30 text-[10px]">
              {recordedNotes.length} notes · BPM {bpm}
              {startOffset > 0 && ` · Start ${startOffset.toFixed(2)}s`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowJson(true)}
              className="text-white/35 hover:text-cyan-300 transition-colors"
            >
              <FileJson className="w-4 h-4" />
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className="text-white/35 hover:text-white transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 px-3 py-2 bg-black/40 border-b border-white/5 shrink-0">
          <div className="flex gap-2 items-center">
            <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 shrink-0">
              <span className="text-white/35 text-[10px]">BPM</span>
              <input
                type="number"
                value={bpm}
                onChange={(e) => setBpm(Math.max(40, Math.min(300, parseInt(e.target.value) || 120)))}
                className="w-14 bg-transparent text-white font-bold text-sm text-right focus:outline-none"
              />
            </div>

            <button
              onClick={handleSyncStart}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all ${
                syncFlash
                  ? "bg-green-500/30 border-green-400 text-green-300"
                  : "bg-white/5 border-white/10 text-white/50 hover:text-white hover:border-white/25"
              }`}
              title="현재 재생 위치를 비트 기준점으로 설정"
            >
              <Crosshair className="w-3.5 h-3.5" />
              {syncFlash ? `${startOffset.toFixed(2)}s ✓` : "Sync Start"}
            </button>

            {!gameStarted ? (
              <button
                onClick={handleStartRecording}
                disabled={!isVideoReady}
                className="ml-auto flex items-center gap-1.5 bg-red-600/30 border border-red-500/50 text-red-300 hover:text-red-200 px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-40 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                REC
              </button>
            ) : (
              <button
                onClick={handleStopRecording}
                className="ml-auto flex items-center gap-1.5 bg-red-600/60 border border-red-400 text-white px-3 py-1.5 rounded-lg text-xs font-bold animate-pulse"
              >
                <Square className="w-3.5 h-3.5" />
                STOP
              </button>
            )}
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleClear}
              className="flex items-center gap-1 bg-white/5 border border-white/10 text-white/40 hover:text-red-300 hover:border-red-500/30 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              초기화
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 bg-white/5 border border-white/10 text-white/40 hover:text-white px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors"
            >
              <Upload className="w-3 h-3" />
              불러오기
            </button>

            <button
              onClick={handleExport}
              className={`flex items-center gap-1 border px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                saved
                  ? "bg-green-500/20 border-green-500/40 text-green-300"
                  : "bg-cyan-500/20 border-cyan-500/30 text-cyan-300 hover:text-cyan-100"
              }`}
            >
              <Download className="w-3 h-3" />
              {saved ? "저장됨!" : "내보내기"}
            </button>

            <button
              onClick={handleTestPlay}
              disabled={recordedNotes.length === 0}
              className="ml-auto flex items-center gap-1 bg-violet-600/30 border border-violet-500/50 text-violet-300 hover:text-violet-100 px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-30 transition-colors"
            >
              테스트
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="shrink-0 px-3 pt-2 pb-1">
          <div className="flex gap-1.5">
            {LANE_KEYS.map((key, i) => {
              const color = LANE_COLORS[i];
              const active = laneActive[i];
              return (
                <button
                  key={i}
                  className="flex-1 h-14 rounded-xl border flex items-center justify-center text-sm font-bold transition-all duration-75"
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

        <div className="flex-1 relative min-h-0">
          <NoteCanvas />
        </div>

        {gameStarted && (
          <div className="absolute top-32 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 bg-red-600/25 border border-red-500/40 text-red-300 px-4 py-2 rounded-full text-xs font-bold pointer-events-none">
            <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
            녹음 중 — 레인 탭 또는 키보드로 노트 입력
          </div>
        )}
      </div>

      {showJson && (
        <div className="absolute inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
            <span className="text-cyan-300 font-bold text-sm tracking-widest">채보 JSON (v2)</span>
            <div className="flex items-center gap-3">
              <button
                onClick={handleCopy}
                className="flex items-center gap-1.5 bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-semibold px-3 py-1.5 rounded-lg"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? "복사됨!" : "복사"}
              </button>
              <button
                onClick={handleExport}
                className="flex items-center gap-1.5 bg-violet-500/20 border border-violet-500/30 text-violet-300 text-xs font-semibold px-3 py-1.5 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                저장
              </button>
              <button onClick={() => setShowJson(false)} className="text-white/40 hover:text-white">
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
            <div className="text-white/40 text-xs mb-3 text-center">
              총 {recordedNotes.length}개 노트 · BPM {bpm} · Start {startOffset.toFixed(3)}s
            </div>
            <pre className="text-xs text-green-400 font-mono leading-relaxed whitespace-pre-wrap break-all bg-black/40 rounded-xl p-3">
              {chartToJson(recordedNotes, startOffset, bpm)}
            </pre>
          </div>
        </div>
      )}

      <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentUrl={youtubeUrl || (videoId ? `https://youtu.be/${videoId}` : undefined)}
        />
      )}
    </div>
  );
}
