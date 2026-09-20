import { useRef, useState, useCallback, useEffect } from "react";
import YouTube, { type YouTubeEvent } from "react-youtube";
import type { YouTubePlayer } from "youtube-player/dist/types";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import GameEngine from "../components/GameEngine";
import NoteCanvas from "../components/NoteCanvas";
import TimelineEditor from "../components/TimelineEditor";
import SettingsModal from "../components/SettingsModal";
import ChartLibraryModal from "../components/ChartLibraryModal";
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
  Save,
  FolderOpen,
  Share2,
  Check,
  User,
  Link,
} from "lucide-react";
import { chartToJson, parseChartData, getLaneKeys, getLaneColors } from "../utils/chart";
import { saveChartJson, loadChartJson } from "../utils/storage";
import {
  saveToLibrary,
  generateShareUrl,
  type LibraryEntry,
} from "../utils/chartLibrary";
import { apiFetch } from "../utils/api";
import { extractVideoId } from "../utils/youtube";

export default function EditorPage() {
  const {
    videoId,
    youtubeUrl,
    setYoutubeUrl,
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
    setVideoId,
    setVideoTitle,
    bpm,
    startOffset,
    laneActive,
    addRecordedNote,
    setLaneActive,
    keyMode,
    setKeyMode,
    editorMode,
    setEditorMode,
    changeOffset,
  } = useGameStore();

  const { scrollSpeed } = useConfigStore();

  const playerRef = useRef<YouTubePlayer | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastTimeRef = useRef(0);
  const touchPressRef = useRef<Map<number, { wallStart: number; videoTime: number }>>(new Map());
  const tapTimesRef = useRef<number[]>([]);
  const lastMetronomeTimeRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showChangeVideo, setShowChangeVideo] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [syncFlash, setSyncFlash] = useState(false);
  const [publishFlash, setPublishFlash] = useState(false);
  const [savedToLib, setSavedToLib] = useState(false);
  const [communityStatus, setCommunityStatus] = useState<"idle" | "ok" | "fail">("idle");
  const [videoTitle, setLocalVideoTitle] = useState("");
  const [songTitleInput, setSongTitleInput] = useState("");
  const [artistInput, setArtistInput] = useState("");
  const [changeVideoInput, setChangeVideoInput] = useState("");
  const [showInfoEdit, setShowInfoEdit] = useState(false);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);

  useEffect(() => {
    if (!videoId) {
      setIsVideoReady(true);
      return;
    }
    fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
      .then((r) => r.json())
      .then((d) => {
        const t = d.title || "";
        setLocalVideoTitle(t);
        setVideoTitle(t);
        if (!songTitleInput) {
          const parts = t.split(/[-–—|]/);
          setSongTitleInput(parts[0]?.trim() || t);
          setArtistInput(parts[1]?.trim() || "");
        }
      })
      .catch(() => {});
  }, [videoId]);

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

  const playMetronomeTick = useCallback(() => {
    if (!audioContextRef.current) {
      try {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      } catch {
        return;
      }
    }

    const ctx = audioContextRef.current;
    if (ctx.state === "suspended") {
      ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.frequency.value = 800; // 800Hz 톤
    osc.type = "sine";

    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);

    osc.start(now);
    osc.stop(now + 0.1);
  }, []);

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    tapTimesRef.current.push(now);
    tapTimesRef.current = tapTimesRef.current.filter((t) => now - t < 5000).slice(-8);
    if (tapTimesRef.current.length >= 2) {
      const diffs = [];
      for (let i = 1; i < tapTimesRef.current.length; i++) {
        diffs.push(tapTimesRef.current[i] - tapTimesRef.current[i - 1]);
      }
      const avgDiff = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const newBpm = Math.round(60000 / avgDiff);
      if (newBpm >= 40 && newBpm <= 300) {
        setBpm(newBpm);
      }
    }
  }, [setBpm]);

  const handleSyncStart = useCallback(async () => {
    const t = await getCurrentTime();
    setStartOffset(parseFloat(t.toFixed(3)));
    setSyncFlash(true);
    setTimeout(() => setSyncFlash(false), 1000);
  }, [getCurrentTime, setStartOffset]);

  const handleLanePress = useCallback(async (laneIndex: number) => {
    if (!gameStarted) return;
    if (touchPressRef.current.has(laneIndex)) return;
    const wallStart = performance.now();
    setLaneActive(laneIndex, true);
    const t = await getCurrentTime();
    touchPressRef.current.set(laneIndex, {
      wallStart,
      videoTime: parseFloat(t.toFixed(3)),
    });
  }, [gameStarted, setLaneActive, getCurrentTime]);

  const handleLaneRelease = useCallback((laneIndex: number) => {
    const press = touchPressRef.current.get(laneIndex);
    touchPressRef.current.delete(laneIndex);
    setLaneActive(laneIndex, false);
    if (!press || !gameStarted) return;
    const holdDuration = Math.max(0, (performance.now() - press.wallStart) / 1000 - 0.02);
    const minHoldDuration = 30 / bpm;
    if (holdDuration >= minHoldDuration) {
      addRecordedNote({
        time: press.videoTime,
        key: laneIndex + 1,
        duration: parseFloat(holdDuration.toFixed(3)),
      });
    } else {
      addRecordedNote({ time: press.videoTime, key: laneIndex + 1 });
    }
  }, [gameStarted, setLaneActive, addRecordedNote, bpm]);

  // 메트로놈 Tick 재생 useEffect
  useEffect(() => {
    if (!metronomeEnabled || !gameStarted || bpm <= 0) return;

    const beatInterval = (60 / bpm) * 1000; // ms 단위
    const checkInterval = 50; // 50ms마다 체크

    const interval = setInterval(async () => {
      const currentTime = await getCurrentTime();
      const timeSinceOffset = (currentTime - startOffset) * 1000; // ms 단위

      // 현재 시간이 offset 이후인지 확인
      if (timeSinceOffset < 0) return;

      // 마지막 Tick 이후 경과 시간
      const timeSinceLastTick = timeSinceOffset - lastMetronomeTimeRef.current;

      // beatInterval에 가까워지면 Tick 재생
      if (timeSinceLastTick >= beatInterval - checkInterval) {
        playMetronomeTick();
        lastMetronomeTimeRef.current = timeSinceOffset;
      }
    }, checkInterval);

    return () => clearInterval(interval);
  }, [metronomeEnabled, gameStarted, bpm, startOffset, getCurrentTime, playMetronomeTick]);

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
    a.download = `bmstube_${videoId || "chart"}.json`;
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

  const handleSaveToLibrary = useCallback(() => {
    if (recordedNotes.length === 0) return;
    const entry = saveToLibrary({
      videoId: videoId ?? null,
      title: songTitleInput || videoTitle || videoId || "Untitled",
      artist: artistInput || "Unknown",
      bpm,
      startOffset,
      keyMode,
      notes: recordedNotes,
    });
    setSavedToLib(true);
    setTimeout(() => setSavedToLib(false), 2500);
    setCommunityStatus("idle");
    const shareUrl = generateShareUrl(entry);
    apiFetch("/charts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: entry.title,
        artist: entry.artist,
        bpm: entry.bpm,
        videoId: entry.videoId,
        noteCount: entry.noteCount,
        keyMode: entry.keyMode,
        shareUrl,
      }),
    })
      .then((res) => {
        setCommunityStatus(res.ok ? "ok" : "fail");
      })
      .catch(() => {
        setCommunityStatus("fail");
      });
  }, [recordedNotes, videoId, songTitleInput, artistInput, videoTitle, bpm, startOffset, keyMode]);

  const handlePublish = useCallback(() => {
    if (recordedNotes.length === 0) return;
    const entry: LibraryEntry = {
      id: "preview",
      videoId: videoId ?? null,
      title: songTitleInput || videoTitle || "Untitled",
      artist: artistInput || "Unknown",
      bpm,
      startOffset,
      keyMode,
      notes: recordedNotes,
      noteCount: recordedNotes.length,
      savedAt: Date.now(),
    };
    const url = generateShareUrl(entry);
    navigator.clipboard.writeText(url).catch(() => {
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    });
    setPublishFlash(true);
    setTimeout(() => setPublishFlash(false), 3000);
  }, [recordedNotes, videoId, songTitleInput, artistInput, videoTitle, bpm, startOffset]);

  const handleLoadFromLibrary = useCallback((entry: LibraryEntry) => {
    useGameStore.setState({ recordedNotes: entry.notes });
    setBpm(entry.bpm);
    setStartOffset(entry.startOffset);
    setSongTitleInput(entry.title);
    setArtistInput(entry.artist);
    if (entry.videoId && entry.videoId !== videoId) {
      setVideoId(entry.videoId);
      setYoutubeUrl(`https://youtu.be/${entry.videoId}`);
      setIsVideoReady(false);
    }
    setShowLibrary(false);
  }, [videoId, setBpm, setStartOffset, setVideoId, setYoutubeUrl, setIsVideoReady]);

  useEffect(() => {
    if (!showChangeVideo) return;
    navigator.clipboard.readText().then((text) => {
      const vid = extractVideoId(text.trim());
      if (vid) setChangeVideoInput(text.trim());
    }).catch(() => {});
  }, [showChangeVideo]);

  const handleChangeVideo = useCallback(() => {
    const vid = extractVideoId(changeVideoInput.trim());
    if (!vid) return;
    setVideoId(vid);
    setYoutubeUrl(`https://youtu.be/${vid}`);
    setIsVideoReady(false);
    setLocalVideoTitle("");
    setSongTitleInput("");
    setArtistInput("");
    setChangeVideoInput("");
    setShowChangeVideo(false);
  }, [changeVideoInput, setVideoId, setYoutubeUrl, setIsVideoReady]);

  const handleTestPlay = useCallback(() => {
    if (recordedNotes.length === 0) return;
    setSelectedSongId(videoId);
    setChart([...recordedNotes].sort((a, b) => a.time - b.time));
    startTestPlay();
  }, [recordedNotes, setChart, setSelectedSongId, startTestPlay, videoId]);

  const handleBack = () => {
    resetGame();
    setMode("menu");
  };

  const displayTitle = songTitleInput || videoTitle || videoId || "DEMO MODE";

  return (
    <div
      className="bg-[#050510] flex flex-col overflow-hidden relative"
      style={{ height: "100dvh" }}
    >
      <GameEngine playerRef={playerRef} />

      <div className="relative z-10 flex flex-col lg:flex-row w-full" style={{ height: "100dvh" }}>
        {/* Left Panel */}
        <div className="flex flex-col lg:w-[400px] xl:w-[480px] shrink-0 lg:border-r lg:border-white/5 bg-[#0a0a15] z-20 overflow-y-auto">
          <div className="px-3 py-2 bg-black/60 backdrop-blur-sm border-b border-white/8 shrink-0">
          <div className="flex items-center gap-2">
            <button onClick={handleBack} className="text-white/40 hover:text-white/80 transition-colors shrink-0">
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="flex-1 min-w-0">
              {showChangeVideo ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={changeVideoInput}
                    onChange={(e) => setChangeVideoInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleChangeVideo()}
                    placeholder="YouTube URL 붙여넣기..."
                    autoFocus
                    className="flex-1 bg-black/50 border border-cyan-500/40 rounded-lg px-2.5 py-1 text-white text-xs focus:outline-none"
                  />
                  <button
                    onClick={handleChangeVideo}
                    className="px-2 py-1 bg-cyan-500/20 border border-cyan-500/40 rounded-lg text-cyan-300 text-xs hover:bg-cyan-500/30 transition-colors"
                  >
                    변경
                  </button>
                  <button onClick={() => setShowChangeVideo(false)} className="text-white/30">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <p className="text-white/75 text-xs font-bold truncate">{displayTitle}</p>
                  <button
                    onClick={() => setShowChangeVideo(true)}
                    className="text-white/25 hover:text-white/60 shrink-0"
                    title="영상 변경"
                  >
                    <Link className="w-3 h-3" />
                  </button>
                </div>
              )}
              {!showChangeVideo && (
                <p className="text-white/25 text-[10px]">
                  {recordedNotes.length}노트 · BPM {bpm}
                  {startOffset > 0 && ` · Start ${startOffset.toFixed(2)}s`}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => setShowInfoEdit(!showInfoEdit)}
                className={`p-1.5 rounded-lg border transition-colors ${showInfoEdit ? "bg-violet-500/20 border-violet-400/30 text-violet-300" : "bg-white/5 border-white/10 text-white/35 hover:text-white"}`}
                title="곡 정보 편집"
              >
                <User className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setShowJson(true)}
                className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-white/35 hover:text-cyan-300 transition-colors"
              >
                <FileJson className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setShowSettings(true)}
                className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-white/35 hover:text-white transition-colors"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {showInfoEdit && (
            <div className="flex gap-2 mt-2">
              <input
                type="text"
                value={songTitleInput}
                onChange={(e) => setSongTitleInput(e.target.value)}
                placeholder="곡 제목"
                className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 text-white text-xs placeholder-white/20 focus:outline-none focus:border-violet-400/50"
              />
              <input
                type="text"
                value={artistInput}
                onChange={(e) => setArtistInput(e.target.value)}
                placeholder="아티스트"
                className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 text-white text-xs placeholder-white/20 focus:outline-none focus:border-violet-400/50"
              />
              <button
                onClick={() => setShowInfoEdit(false)}
                className="text-white/30 hover:text-white/70 transition-colors"
              >
                <Check className="w-4 h-4 text-green-400" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5 px-3 py-2 bg-black/35 border-b border-white/5 shrink-0">
          <div className="flex gap-2 items-center">
            <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 shrink-0">
              <span className="text-white/30 text-[10px]">BPM</span>
              <input
                type="number"
                value={bpm}
                onChange={(e) => setBpm(Math.max(40, Math.min(300, parseInt(e.target.value) || 120)))}
                className="w-10 bg-transparent text-white font-bold text-sm text-right focus:outline-none"
              />
              <button
                onClick={handleTapTempo}
                className="ml-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white/70 text-[10px] font-bold transition-colors"
                title="여러 번 눌러 BPM 측정"
              >
                TAP
              </button>
              <button
                onClick={() => setMetronomeEnabled(!metronomeEnabled)}
                className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                  metronomeEnabled
                    ? "bg-green-500/30 text-green-300 border border-green-500/50"
                    : "bg-white/10 hover:bg-white/20 text-white/70 border border-white/20"
                }`}
                title="메트로놈 Tick 소리 켜기/끄기"
              >
                {metronomeEnabled ? "♪" : "♪"}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleSyncStart}
                className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-bold transition-all ${
                  syncFlash
                    ? "bg-green-500/25 border-green-400 text-green-300"
                    : "bg-white/5 border-white/10 text-white/45 hover:text-white hover:border-white/20"
                }`}
              >
                <Crosshair className="w-3 h-3" />
                {syncFlash ? `${startOffset.toFixed(3)}s ✓` : "Sync"}
              </button>
              <div className="flex flex-col gap-0.5">
                <button
                  onClick={() => changeOffset(0.01)}
                  className="px-1.5 py-0 rounded bg-white/5 hover:bg-white/15 text-white/50 text-[8px] leading-tight"
                  title="오프셋 +10ms"
                >
                  +10ms
                </button>
                <button
                  onClick={() => changeOffset(-0.01)}
                  className="px-1.5 py-0 rounded bg-white/5 hover:bg-white/15 text-white/50 text-[8px] leading-tight"
                  title="오프셋 -10ms"
                >
                  -10ms
                </button>
              </div>
            </div>

            <div className="flex rounded-lg overflow-hidden border border-white/10 shrink-0">
              {([5, 7] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    if (keyMode === k) return;
                    if (
                      recordedNotes.length > 0 &&
                      !confirm(`${k}K로 변경하면 기존 ${7 - k + (k === 5 ? 2 : 0)}개 레인의 노트가 제거될 수 있습니다. 계속할까요?`)
                    ) return;
                    setKeyMode(k);
                    useGameStore.setState({ recordedNotes: recordedNotes.filter(n => n.key <= k) });
                  }}
                  className={`px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    keyMode === k
                      ? "bg-cyan-500/25 text-cyan-300"
                      : "bg-transparent text-white/35 hover:text-white/70"
                  }`}
                >
                  {k}K
                </button>
              ))}
            </div>

            <div className="flex rounded-lg overflow-hidden border border-white/10 shrink-0 ml-1">
              <button
                onClick={() => setEditorMode("record")}
                className={`px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  editorMode === "record"
                    ? "bg-red-500/25 text-red-300"
                    : "bg-transparent text-white/35 hover:text-white/70"
                }`}
              >
                REC
              </button>
              <button
                onClick={() => {
                  setEditorMode("edit");
                  setGameStarted(false);
                  playerRef.current?.pauseVideo();
                }}
                className={`px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  editorMode === "edit"
                    ? "bg-violet-500/25 text-violet-300"
                    : "bg-transparent text-white/35 hover:text-white/70"
                }`}
              >
                EDIT
              </button>
            </div>

            <div className="flex-1" />

            {editorMode === "record" && (
              !gameStarted ? (
                <button
                  onClick={handleStartRecording}
                  disabled={!isVideoReady}
                  className="flex items-center gap-1.5 bg-red-600/25 border border-red-500/45 text-red-300 hover:text-red-200 px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-40 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  REC
                </button>
              ) : (
                <button
                  onClick={handleStopRecording}
                  className="flex items-center gap-1.5 bg-red-600/55 border border-red-400 text-white px-3 py-1.5 rounded-lg text-xs font-bold animate-pulse"
                >
                  <Square className="w-3.5 h-3.5" />
                  STOP
                </button>
              )
            )}
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={handleSaveToLibrary}
              disabled={recordedNotes.length === 0}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all disabled:opacity-35 ${
                savedToLib
                  ? "bg-green-500/20 border-green-400 text-green-300"
                  : "bg-white/5 border-white/10 text-white/50 hover:text-green-300 hover:border-green-500/30"
              }`}
            >
              {savedToLib ? <Check className="w-3 h-3" /> : <Save className="w-3 h-3" />}
              {savedToLib ? "저장됨" : "저장"}
            </button>

            <button
              onClick={() => setShowLibrary(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-white/5 border-white/10 text-white/50 hover:text-cyan-300 hover:border-cyan-500/30 text-xs font-bold transition-colors"
            >
              <FolderOpen className="w-3 h-3" />
              불러오기
            </button>

            <button
              onClick={handlePublish}
              disabled={recordedNotes.length === 0}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all disabled:opacity-35 ${
                publishFlash
                  ? "bg-violet-500/30 border-violet-400 text-violet-200"
                  : "bg-violet-500/15 border-violet-500/30 text-violet-300 hover:text-violet-100 hover:border-violet-400/50"
              }`}
            >
              {publishFlash ? <Check className="w-3 h-3" /> : <Share2 className="w-3 h-3" />}
              {publishFlash ? "링크 복사됨!" : "공유"}
            </button>

            <div className="flex-1" />

            <button
              onClick={handleClear}
              className="flex items-center gap-1 bg-white/4 border border-white/8 text-white/35 hover:text-red-300 hover:border-red-500/25 px-2 py-1.5 rounded-lg text-xs font-bold transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 bg-white/4 border border-white/8 text-white/35 hover:text-white px-2 py-1.5 rounded-lg text-xs font-bold transition-colors"
            >
              <Upload className="w-3 h-3" />
            </button>

            <button
              onClick={handleExport}
              className={`flex items-center gap-1 border px-2 py-1.5 rounded-lg text-xs font-bold transition-all ${
                saved
                  ? "bg-green-500/20 border-green-500/40 text-green-300"
                  : "bg-white/4 border-white/8 text-white/35 hover:text-cyan-300"
              }`}
            >
              <Download className="w-3 h-3" />
            </button>

            <button
              onClick={handleTestPlay}
              disabled={recordedNotes.length === 0}
              className="ml-1 flex items-center gap-1 bg-violet-600/25 border border-violet-500/40 text-violet-300 hover:text-violet-100 px-2.5 py-1.5 rounded-lg text-xs font-bold disabled:opacity-30 transition-colors"
            >
              테스트
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          {communityStatus !== "idle" && (
            <p className={`text-[10px] font-semibold ${communityStatus === "ok" ? "text-cyan-400/70" : "text-red-400/70"}`}>
              {communityStatus === "ok"
                ? "✓ 커뮤니티에 공개됨 — 다른 기기의 커뮤니티 탭에서 확인하세요"
                : "✗ 커뮤니티 공개 실패 — 라이브러리에서 ↑ 버튼으로 다시 시도하세요"}
            </p>
          )}
          </div>
        </div>

        {videoId ? (
          <div className="shrink-0 border-b border-white/5" style={{ maxHeight: "30dvh" }}>
            <YouTube
              key={videoId}
              videoId={videoId}
              opts={{
                width: "100%",
                height: "100%",
                playerVars: {
                  autoplay: 0,
                  controls: 1,
                  modestbranding: 1,
                  rel: 0,
                  iv_load_policy: 3,
                },
              }}
              onReady={onReady}
              onError={() => setIsVideoReady(true)}
              className="w-full"
              style={{ width: "100%", display: "block", maxHeight: "30dvh", aspectRatio: "16/9" }}
            />
          </div>
        ) : (
          <div className="shrink-0 flex items-center justify-center gap-2 px-4 py-2 bg-white/3 border-b border-white/5">
            <p className="text-white/25 text-xs">URL 없이 편집 중 — 타임스탬프만 기록됩니다</p>
            <button
              onClick={() => setShowChangeVideo(true)}
              className="text-cyan-400 text-xs font-bold flex items-center gap-1 hover:text-cyan-300"
            >
              <Link className="w-3 h-3" />
              영상 추가
            </button>
          </div>
        )}

        <div className="hidden lg:flex flex-col items-center mt-auto mb-10 px-6 opacity-30 pointer-events-none">
          <div className="text-center text-xs tracking-widest leading-relaxed">
            <p className="mb-2 font-bold">KEYBOARD SHORTCUTS</p>
            <p>SPACE : Play / Pause</p>
            <p>{getLaneKeys(keyMode).join(" · ")} : Note placement</p>
          </div>
        </div>

        </div> {/* End Left Panel */}

        {/* Right Panel */}
        <div className="flex-1 flex flex-col relative min-w-0 bg-black/40 h-full">

        <div className="shrink-0 px-3 pt-2 pb-1">
          <div className="flex gap-1">
            {getLaneKeys(keyMode).map((key, i) => {
              const color = getLaneColors(keyMode)[i];
              const active = laneActive[i];
              return (
                <button
                  key={i}
                  className="flex-1 h-12 rounded-xl border flex items-center justify-center text-xs font-bold transition-all duration-75"
                  style={{
                    borderColor: active ? color : "rgba(255,255,255,0.08)",
                    background: active ? color + "20" : "rgba(0,0,0,0.30)",
                    color: active ? color : "rgba(255,255,255,0.4)",
                    boxShadow: active ? `0 0 16px ${color}44` : "none",
                    touchAction: "manipulation",
                  }}
                  onPointerDown={(e) => { e.preventDefault(); handleLanePress(i); }}
                  onPointerUp={(e) => { e.preventDefault(); handleLaneRelease(i); }}
                  onPointerCancel={(e) => { e.preventDefault(); handleLaneRelease(i); }}
                >
                  {key}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 relative min-h-0">
          {editorMode === "edit" ? (
            <TimelineEditor playerRef={playerRef} />
          ) : (
            <NoteCanvas />
          )}
        </div>

        {gameStarted && (
          <div className="absolute top-28 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 bg-red-600/20 border border-red-500/35 text-red-300 px-4 py-1.5 rounded-full text-xs font-bold pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
            녹음 중 — 짧게 탭 = 일반 노트 · 길게 누르기 = 롱노트
          </div>
        )}
        </div> {/* End Right Panel */}
      </div>

      {showJson && (
        <div className="absolute inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
            <span className="text-cyan-300 font-bold text-sm">채보 JSON (v2)</span>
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
            <div className={`grid gap-2 mb-4 text-center`} style={{ gridTemplateColumns: `repeat(${keyMode}, minmax(0, 1fr))` }}>
              {getLaneKeys(keyMode).map((k, i) => (
                <div key={i}>
                  <div className="text-white/30 text-xs">{k}</div>
                  <div className="font-bold text-sm" style={{ color: getLaneColors(keyMode)[i] }}>
                    {recordedNotes.filter((n) => n.key === i + 1).length}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-white/40 text-xs mb-3 text-center">
              총 {recordedNotes.length}노트 · BPM {bpm} · Start {startOffset.toFixed(3)}s
            </div>
            <pre className="text-xs text-green-400 font-mono leading-relaxed whitespace-pre-wrap break-all bg-black/40 rounded-xl p-3">
              {chartToJson(recordedNotes, startOffset, bpm)}
            </pre>
          </div>
        </div>
      )}

      <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />

      {showLibrary && (
        <ChartLibraryModal
          onClose={() => setShowLibrary(false)}
          onLoad={handleLoadFromLibrary}
        />
      )}

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentUrl={youtubeUrl || (videoId ? `https://youtu.be/${videoId}` : undefined)}
        />
      )}
    </div>
  );
}
