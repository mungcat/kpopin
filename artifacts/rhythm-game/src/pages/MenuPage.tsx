import { useState, useEffect, useRef } from "react";
import {
  Play,
  Music,
  Pencil,
  Star,
  Settings,
  Link,
  Loader2,
  HandMetal,
  FileJson,
  ThumbsUp,
  Trophy,
  ArrowLeft,
  Clock,
  ChevronRight,
  Shuffle,
} from "lucide-react";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { extractVideoId } from "../utils/youtube";
import { generateDummyChart } from "../utils/chart";
import { apiUrl, apiFetch } from "../utils/api";
import { PRESET_SONGS } from "../data/presetSongs";
import { loadEditorDraft, loadChart, loadHighScore, getSongId } from "../utils/storage";
import { loadAllFromLibrary, fetchChartFromUrl, parseShareParam, type LibraryEntry } from "../utils/chartLibrary";
import SettingsModal from "../components/SettingsModal";

type InputMode = "youtube" | "json" | "unknown" | "empty";

function detectInputMode(val: string): InputMode {
  if (!val.trim()) return "empty";
  if (extractVideoId(val.trim())) return "youtube";
  try {
    const url = new URL(val.trim());
    if (url.protocol === "http:" || url.protocol === "https:") return "json";
  } catch {}
  return "unknown";
}

function SongCard({
  videoId,
  title,
  artist,
  bpm,
  color,
  highScore,
  hasChart,
  isHandmade,
  noteCount,
  onClick,
  onEdit,
}: {
  videoId: string | null;
  title: string;
  artist: string;
  bpm: number;
  color: string;
  highScore: number;
  hasChart: boolean;
  isHandmade?: boolean;
  noteCount?: number;
  onClick: () => void;
  onEdit?: () => void;
}) {
  const [thumbError, setThumbError] = useState(false);
  const thumb =
    videoId
      ? thumbError
        ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
        : `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`
      : null;

  return (
    <div
      className="song-card group relative rounded-2xl overflow-hidden cursor-pointer border border-white/8 hover:border-white/20 transition-all duration-200"
      style={{ aspectRatio: "16/9", background: "#0a0a1e" }}
      onClick={onClick}
    >
      {thumb ? (
        <img
          src={thumb}
          alt={title}
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          onError={() => setThumbError(true)}
          loading="lazy"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <Music className="w-10 h-10 text-white/10" />
        </div>
      )}

      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(to top, rgba(5,5,16,0.97) 0%, rgba(5,5,16,0.55) 50%, rgba(5,5,16,0.15) 100%)`,
        }}
      />
      <div
        className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        style={{ background: `${color}18`, boxShadow: `inset 0 0 0 2px ${color}44` }}
      />

      {isHandmade && (
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-violet-500/30 border border-violet-400/60 text-violet-300 text-[9px] font-bold px-1.5 py-0.5 rounded-full backdrop-blur-sm">
          <HandMetal className="w-2.5 h-2.5" />
          HANDMADE
        </div>
      )}

      <div className="absolute bottom-0 left-0 right-0 p-3">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-white font-black text-sm sm:text-base leading-tight truncate drop-shadow-lg">{title}</p>
            <p className="text-white/55 text-xs mt-0.5 truncate">
              {artist} · {bpm} BPM
              {noteCount != null && ` · ${noteCount}노트`}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {hasChart && !isHandmade && (
              <span
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                style={{ background: `${color}30`, color, border: `1px solid ${color}55` }}
              >
                채보 있음
              </span>
            )}
            {highScore > 0 && (
              <span className="text-yellow-400 text-[10px] font-mono font-bold leading-none">
                {highScore.toLocaleString()}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150">
        <div
          className="w-12 h-12 rounded-full flex items-center justify-center backdrop-blur-sm"
          style={{ background: `${color}33`, border: `2px solid ${color}88`, boxShadow: `0 0 24px ${color}55` }}
        >
          <Play className="w-5 h-5 text-white ml-0.5" fill="white" />
        </div>
      </div>

      {onEdit && (
        <button
          onClick={(e) => { e.stopPropagation(); onEdit(); }}
          className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition-opacity w-7 h-7 rounded-lg bg-black/50 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white/60 hover:text-white hover:bg-black/70"
          title="에디터로 열기"
          style={{ touchAction: "manipulation" }}
        >
          <Pencil className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

interface CommunityChart {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  videoId: string | null;
  noteCount: number;
  keyMode: 5 | 7;
  shareUrl: string;
  publishedAt: number;
  likes: number;
  weeklyLikes: Record<string, number>;
  plays: number;
  weeklyPlays: Record<string, number>;
}

function getWeekKey(): string {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const sunday = new Date(now);
  sunday.setDate(now.getDate() - dayOfWeek);
  sunday.setHours(0, 0, 0, 0);
  const weekNum = Math.floor(sunday.getTime() / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}

export default function MenuPage() {
  const {
    youtubeUrl,
    setYoutubeUrl,
    setVideoId,
    setVideoTitle,
    setBpm,
    setMode,
    resetGame,
    setChart,
    setSelectedSongId,
    setStartOffset,
    setCommunityChartId,
    setCommunityShareUrl,
    setKeyMode,
    bpm,
  } = useGameStore();

  const { favorites } = useConfigStore();

  const [error, setError] = useState("");
  const [urlInput, setUrlInput] = useState(youtubeUrl);
  const [bpmInput, setBpmInput] = useState(String(bpm));
  const [fetchingTitle, setFetchingTitle] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [highScores, setHighScores] = useState<Record<string, number>>({});
  const [urlFocused, setUrlFocused] = useState(false);
  const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>([]);
  const [clipboardPasted, setClipboardPasted] = useState(false);
  const [communityTopCharts, setCommunityTopCharts] = useState<CommunityChart[]>([]);
  const [loadingTop, setLoadingTop] = useState(false);
  const [allCommunityCharts, setAllCommunityCharts] = useState<CommunityChart[]>([]);
  const [loadingAll, setLoadingAll] = useState(false);
  const [communityError, setCommunityError] = useState(false);
  const [viewMode, setViewMode] = useState<"home" | "weekly-top" | "latest" | "my-charts">("home");
  const [randomSeed, setRandomSeed] = useState(() => Math.random());
  const fetchRef = useRef(false);
  const urlInputRef = useRef<HTMLInputElement>(null);

  const tryPasteFromClipboard = async (onlyIfEmpty = true) => {
    try {
      const text = await navigator.clipboard.readText();
      const trimmed = text?.trim();
      if (!trimmed) return;
      if (onlyIfEmpty && urlInput.trim()) return;
      if (trimmed === urlInput.trim()) return;
      const isYt = !!extractVideoId(trimmed);
      const isUrl = trimmed.startsWith("http://") || trimmed.startsWith("https://");
      if (isYt || isUrl) {
        setUrlInput(trimmed);
        setError("");
        setClipboardPasted(true);
        setTimeout(() => setClipboardPasted(false), 2500);
      }
    } catch {
    }
  };

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        tryPasteFromClipboard(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [urlInput]);

  const inputMode = detectInputMode(urlInput);

  useEffect(() => {
    const hs: Record<string, number> = {};
    for (const song of PRESET_SONGS) {
      hs[song.videoId] = loadHighScore(getSongId(song.videoId));
    }
    setHighScores(hs);
    setLibraryEntries(loadAllFromLibrary());

    setLoadingTop(true);
    setLoadingAll(true);
    Promise.all([
      fetch(apiUrl("/charts/top")).then((r) => r.json()),
      fetch(apiUrl("/charts")).then((r) => r.json()),
    ])
      .then(([top, all]) => {
        setCommunityTopCharts(Array.isArray(top) ? top : []);
        setAllCommunityCharts(Array.isArray(all) ? all : []);
      })
      .catch(() => { setCommunityError(true); })
      .finally(() => { setLoadingTop(false); setLoadingAll(false); });
  }, []);

  const fetchVideoTitle = async (videoId: string): Promise<string | null> => {
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`
      );
      if (!res.ok) return null;
      const data = await res.json();
      return data.title ?? null;
    } catch {
      return null;
    }
  };

  const parsedBpm = Math.max(40, Math.min(300, parseInt(bpmInput) || 120));

  const startGame = async (mode: "playing" | "editor", opts?: {
    videoId?: string;
    title?: string;
    bpmOverride?: number;
  }) => {
    setError("");
    resetGame();
    const overrideBpm = opts?.bpmOverride ?? parsedBpm;
    setBpm(overrideBpm);

    if (opts?.videoId) {
      setVideoId(opts.videoId);
      setVideoTitle(opts.title ?? null);
      setSelectedSongId(opts.videoId);
      const saved = loadChart(getSongId(opts.videoId));
      setChart(saved && saved.length > 0 ? saved : generateDummyChart(180));
    } else if (urlInput.trim()) {
      const vid = extractVideoId(urlInput.trim());
      if (!vid) {
        setError("유효한 YouTube URL을 입력해주세요.");
        return;
      }
      setYoutubeUrl(urlInput.trim());
      setVideoId(vid);
      setSelectedSongId(null);
      setFetchingTitle(true);
      const title = await fetchVideoTitle(vid);
      setFetchingTitle(false);
      setVideoTitle(title);
      const saved = loadChart(getSongId(vid));
      setChart(saved && saved.length > 0 ? saved : generateDummyChart(180));
    } else {
      setVideoId(null);
      setVideoTitle(null);
      setSelectedSongId(null);
      if (mode === "playing") {
        const draft = loadEditorDraft();
        setChart(draft && draft.length > 0 ? draft : generateDummyChart(120));
      }
    }
    setMode(mode);
  };

  const startFromJsonUrl = async (url: string, mode: "playing" | "editor") => {
    if (fetchRef.current) return;
    fetchRef.current = true;
    setFetchingTitle(true);
    setError("");
    try {
      const chart = await fetchChartFromUrl(url);
      if (!chart) {
        setError("JSON 채보 파일을 불러올 수 없습니다. URL과 CORS 정책을 확인해주세요.");
        return;
      }
      resetGame();
      if (chart.videoId) setVideoId(chart.videoId);
      else setVideoId(null);
      setVideoTitle(chart.title);
      setBpm(chart.bpm);
      setStartOffset(chart.startOffset);
      setChart(chart.notes);
      setSelectedSongId(null);
      setMode(mode);
    } catch {
      setError("URL을 불러오는 중 오류가 발생했습니다.");
    } finally {
      setFetchingTitle(false);
      fetchRef.current = false;
    }
  };

  const handleSubmit = (mode: "playing" | "editor") => {
    if (inputMode === "json") {
      startFromJsonUrl(urlInput.trim(), mode);
    } else {
      startGame(mode);
    }
  };

  const startFromCommunityChart = async (chart: CommunityChart) => {
    if (fetchRef.current) return;
    fetchRef.current = true;
    setFetchingTitle(true);
    setError("");
    try {
      // First try to parse the chart param directly from the shareUrl (no network needed)
      let loaded = null;
      try {
        const urlObj = new URL(chart.shareUrl);
        const chartParam = urlObj.searchParams.get("chart");
        if (chartParam) loaded = parseShareParam(chartParam);
      } catch {}
      // Fallback: fetch the URL (works for plain JSON chart URLs)
      if (!loaded) loaded = await fetchChartFromUrl(chart.shareUrl);
      if (!loaded) {
        setError("커뮤니티 채보를 불러올 수 없습니다.");
        return;
      }
      resetGame();
      if (loaded.videoId) setVideoId(loaded.videoId);
      else setVideoId(null);
      setVideoTitle(loaded.title || chart.title);
      setBpm(loaded.bpm || chart.bpm);
      setStartOffset(loaded.startOffset || 0);
      setKeyMode(chart.keyMode === 5 ? 5 : 7);
      setChart(loaded.notes);
      setSelectedSongId(null);
      setCommunityChartId(chart.id);
      setCommunityShareUrl(chart.shareUrl);
      setMode("playing");
      apiFetch(`/charts/${chart.id}/play`, { method: "POST" }).catch(() => {});
    } catch {
      setError("채보를 불러오는 중 오류가 발생했습니다.");
    } finally {
      setFetchingTitle(false);
      fetchRef.current = false;
    }
  };

  const startFromLibraryEntry = (entry: LibraryEntry, mode: "playing" | "editor") => {
    resetGame();
    if (entry.videoId) {
      setVideoId(entry.videoId);
      setYoutubeUrl(`https://www.youtube.com/watch?v=${entry.videoId}`);
    } else {
      setVideoId(null);
    }
    setVideoTitle(entry.title);
    setBpm(entry.bpm);
    setStartOffset(entry.startOffset);
    setChart(entry.notes);
    setSelectedSongId(null);
    setMode(mode);
  };

  const laneColors = ["#00f5ff", "#a855f7", "#00f5ff", "#ffffff", "#00f5ff", "#a855f7", "#00f5ff"];
  const laneKeys = ["S", "D", "F", "SP", "J", "K", "L"];

  const inputHint =
    inputMode === "json"
      ? "JSON 채보 파일 URL 감지됨"
      : inputMode === "youtube"
      ? "YouTube URL 감지됨"
      : inputMode === "unknown"
      ? "인식할 수 없는 URL"
      : null;

  const inputHintColor =
    inputMode === "json"
      ? "#a855f7"
      : inputMode === "youtube"
      ? "#00f5ff"
      : "#ef4444";

  const latestCharts = allCommunityCharts.slice(0, 3);

  const randomPick = (() => {
    if (allCommunityCharts.length === 0) return null;
    const shownIds = new Set([
      ...communityTopCharts.map((c) => c.id),
      ...latestCharts.map((c) => c.id),
    ]);
    const pool = allCommunityCharts.filter((c) => !shownIds.has(c.id));
    if (pool.length === 0) return null;
    return pool[Math.floor(randomSeed * pool.length) % pool.length];
  })();

  const weeklyTopAll = [...allCommunityCharts].sort((a, b) => {
    const week = getWeekKey();
    const aScore = (a.weeklyLikes?.[week] ?? 0) * 5 + (a.weeklyPlays?.[week] ?? 0);
    const bScore = (b.weeklyLikes?.[week] ?? 0) * 5 + (b.weeklyPlays?.[week] ?? 0);
    return bScore - aScore;
  });

  const renderCommunityCard = (chart: CommunityChart, idx?: number, showMedal = false) => {
    const week = getWeekKey();
    const weekLikes = chart.weeklyLikes?.[week] ?? 0;
    const totalPlays = chart.plays ?? 0;
    const medals = ["🥇", "🥈", "🥉"];
    return (
      <div
        key={chart.id}
        className="relative rounded-2xl overflow-hidden cursor-pointer border border-white/8 hover:border-yellow-400/30 transition-all duration-200 group"
        style={{ background: "#0a0a1e", aspectRatio: "16/9" }}
        onClick={() => startFromCommunityChart(chart)}
      >
        {chart.videoId ? (
          <img
            src={`https://img.youtube.com/vi/${chart.videoId}/maxresdefault.jpg`}
            alt={chart.title}
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            onError={(e) => {
              (e.target as HTMLImageElement).src = `https://img.youtube.com/vi/${chart.videoId}/hqdefault.jpg`;
            }}
            loading="lazy"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Music className="w-10 h-10 text-white/10" />
          </div>
        )}
        <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(5,5,16,0.97) 0%, rgba(5,5,16,0.55) 50%, rgba(5,5,16,0.1) 100%)" }} />
        {showMedal && idx !== undefined && medals[idx] && (
          <div className="absolute top-2.5 left-2.5 text-base leading-none">{medals[idx]}</div>
        )}
        <div className="absolute bottom-0 left-0 right-0 p-2.5">
          <p className="text-white text-xs font-bold leading-snug truncate">{chart.title}</p>
          <p className="text-white/40 text-[10px] truncate">{chart.artist}</p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ background: "rgba(0,245,255,0.15)", color: "#00f5ff" }}>
              {chart.keyMode}K
            </span>
            <span className="text-white/30 text-[10px]">BPM {chart.bpm}</span>
            <div className="ml-auto flex items-center gap-2">
              <div className="flex items-center gap-0.5 text-white/30 text-[10px]">
                <Play className="w-2.5 h-2.5" />
                {totalPlays.toLocaleString()}
              </div>
              <div className="flex items-center gap-1 text-yellow-400 text-[10px] font-bold">
                <ThumbsUp className="w-2.5 h-2.5" />
                {weekLikes}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="page-scrollable bg-[#050510] flex flex-col items-center relative">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {[...Array(14)].map((_, i) => (
          <div
            key={i}
            className="absolute w-px bg-gradient-to-b from-transparent via-cyan-500/10 to-transparent"
            style={{ left: `${(i + 1) * 7}%`, top: 0, bottom: 0 }}
          />
        ))}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(0,245,255,0.08),transparent)]" />
      </div>

      {viewMode !== "home" ? (
        <div className="relative z-10 w-full max-w-4xl px-4 py-5 flex flex-col gap-4">
          <div className="flex items-center gap-3 pb-2 border-b border-white/8">
            <button
              onClick={() => setViewMode("home")}
              className="flex items-center justify-center w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-white/50 hover:text-white hover:bg-white/8 transition-all shrink-0"
              style={{ touchAction: "manipulation" }}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              {viewMode === "weekly-top" ? (
                <Trophy className="w-4 h-4 text-yellow-400 shrink-0" />
              ) : viewMode === "my-charts" ? (
                <HandMetal className="w-4 h-4 text-violet-400 shrink-0" />
              ) : (
                <Clock className="w-4 h-4 text-cyan-400 shrink-0" />
              )}
              <h2 className="text-sm font-black tracking-widest text-white">
                {viewMode === "weekly-top" ? "이주의 인기 채보" : viewMode === "my-charts" ? "내가 만든 채보" : "최신 채보"}
              </h2>
              {viewMode === "weekly-top" && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full ml-1" style={{ background: "rgba(250,188,36,0.15)", color: "#fbbf24", border: "1px solid rgba(250,188,36,0.35)" }}>WEEKLY</span>
              )}
            </div>
            <span className="ml-auto text-white/20 text-[10px] shrink-0">
              {viewMode === "weekly-top" ? `${weeklyTopAll.length}개` : viewMode === "my-charts" ? `${libraryEntries.length}개` : `${allCommunityCharts.length}개`}
            </span>
          </div>

          {viewMode === "my-charts" ? (
            libraryEntries.length === 0 ? (
              <div className="text-center py-12 text-white/20 text-sm">아직 만든 채보가 없습니다</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {libraryEntries.map((entry) => (
                  <SongCard
                    key={entry.id}
                    videoId={entry.videoId}
                    title={entry.title || "제목 없음"}
                    artist={entry.artist || "Unknown"}
                    bpm={entry.bpm}
                    color="#a855f7"
                    highScore={entry.videoId ? loadHighScore(getSongId(entry.videoId)) : 0}
                    hasChart={true}
                    isHandmade={true}
                    noteCount={entry.noteCount}
                    onClick={() => startFromLibraryEntry(entry, "playing")}
                    onEdit={() => startFromLibraryEntry(entry, "editor")}
                  />
                ))}
              </div>
            )
          ) : (viewMode === "weekly-top" ? loadingTop : loadingAll) ? (
            <div className="flex items-center gap-2 text-white/30 text-xs py-10 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" />
              불러오는 중...
            </div>
          ) : (viewMode === "weekly-top" ? weeklyTopAll : allCommunityCharts).length === 0 ? (
            <div className="text-center py-12 text-white/20 text-sm">
              아직 공개된 채보가 없습니다
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(viewMode === "weekly-top" ? weeklyTopAll : allCommunityCharts).map((chart, idx) =>
                renderCommunityCard(chart, idx, viewMode === "weekly-top")
              )}
            </div>
          )}
        </div>
      ) : (
      <div className="relative z-10 w-full max-w-4xl px-4 py-5 flex flex-col gap-6">

        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: "linear-gradient(135deg, #00f5ff22, #a855f722)", border: "1px solid rgba(0,245,255,0.2)" }}
            >
              <Music className="w-4 h-4 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-violet-500 leading-none">
                BMS.tube
              </h1>
              <p className="text-white/25 text-[10px] tracking-widest uppercase leading-none mt-0.5">5 / 7Key Rhythm Game</p>
            </div>
          </div>
          <button
            onClick={() => setShowSettings(true)}
            className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/35 hover:text-white hover:bg-white/8 transition-all"
            style={{ touchAction: "manipulation" }}
          >
            <Settings className="w-4 h-4" />
          </button>
        </header>

        <div
          className={`w-full rounded-2xl border transition-all duration-200 overflow-hidden ${
            urlFocused
              ? inputMode === "json"
                ? "border-violet-400/50 shadow-[0_0_30px_rgba(168,85,247,0.15)]"
                : "border-cyan-400/50 shadow-[0_0_30px_rgba(0,245,255,0.15)]"
              : "border-white/10"
          }`}
          style={{ background: "rgba(10,10,30,0.8)", backdropFilter: "blur(12px)" }}
        >
          <div className="px-4 pt-4 pb-3">
            <div className="flex items-center gap-2 mb-2">
              {inputMode === "json" ? (
                <FileJson className="w-3.5 h-3.5 text-violet-400" />
              ) : (
                <Link className="w-3.5 h-3.5 text-cyan-400" />
              )}
              <span
                className="text-xs font-bold tracking-widest uppercase transition-colors"
                style={{ color: urlFocused && inputHint ? inputHintColor : "rgba(0,245,255,0.7)" }}
              >
                {inputHint && urlFocused ? inputHint : "YouTube · Shorts · JSON 채보 URL"}
              </span>
            </div>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <input
                  ref={urlInputRef}
                  type="text"
                  value={urlInput}
                  onChange={(e) => { setUrlInput(e.target.value); setError(""); setClipboardPasted(false); }}
                  onFocus={() => { setUrlFocused(true); tryPasteFromClipboard(true); }}
                  onBlur={() => setUrlFocused(false)}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmit("playing")}
                  placeholder="YouTube · Shorts · JSON 채보 URL..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm placeholder-white/15 focus:outline-none focus:border-cyan-400/60 transition-colors"
                />
                {inputMode !== "empty" && inputMode !== "unknown" && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <div
                      className="w-2 h-2 rounded-full animate-pulse"
                      style={{ background: inputMode === "json" ? "#a855f7" : "#4ade80" }}
                    />
                  </div>
                )}
              </div>
              {inputMode !== "json" && (
                <div className="flex items-center gap-1 bg-black/40 border border-white/10 rounded-xl px-3">
                  <span className="text-white/30 text-xs">BPM</span>
                  <input
                    type="number"
                    min={40}
                    max={300}
                    value={bpmInput}
                    onChange={(e) => setBpmInput(e.target.value)}
                    className="w-12 bg-transparent text-white text-sm font-bold text-right focus:outline-none tabular-nums"
                  />
                </div>
              )}
            </div>
            {clipboardPasted && !error && (
              <p className="text-green-400/80 text-[10px] mt-1.5 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" />
                클립보드에서 자동으로 붙여넣기했습니다
              </p>
            )}
            {error && <p className="text-red-400 text-xs mt-1.5">{error}</p>}
            {inputMode === "json" && !error && !clipboardPasted && (
              <p className="text-violet-400/60 text-[10px] mt-1.5">
                GitHub Gist, Raw JSON 파일 등 외부 채보 URL을 지원합니다
              </p>
            )}
          </div>

          <div className="flex border-t border-white/8">
            <button
              onClick={() => handleSubmit("playing")}
              disabled={fetchingTitle}
              className="flex-1 flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-cyan-500/20 to-violet-500/20 hover:from-cyan-500/30 hover:to-violet-500/30 text-white font-bold text-sm transition-all disabled:opacity-50"
              style={{ touchAction: "manipulation" }}
            >
              {fetchingTitle ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              {fetchingTitle ? "불러오는 중..." : "게임 시작"}
            </button>
            <div className="w-px bg-white/8" />
            <button
              onClick={() => handleSubmit("editor")}
              disabled={fetchingTitle}
              className="flex-1 flex items-center justify-center gap-2 py-3 bg-white/3 hover:bg-white/6 text-violet-300 font-bold text-sm transition-all disabled:opacity-50"
              style={{ touchAction: "manipulation" }}
            >
              <Pencil className="w-4 h-4" />
              에디터
            </button>
          </div>
        </div>

        {favorites.length > 0 && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <Star className="w-3.5 h-3.5 text-yellow-400" />
              <h2 className="text-white/50 text-xs font-bold tracking-widest uppercase">즐겨찾기</h2>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-4 px-4 snap-x snap-mandatory scrollbar-none">
              {favorites.slice(0, 8).map((url) => {
                const vid = extractVideoId(url);
                if (!vid) return null;
                const hs = highScores[vid] ?? 0;
                return (
                  <button
                    key={url}
                    onClick={() => startGame("playing", { videoId: vid })}
                    className="snap-start shrink-0 w-28 rounded-xl overflow-hidden border border-white/8 hover:border-yellow-400/40 transition-all relative group"
                    style={{ aspectRatio: "16/9" }}
                  >
                    <img
                      src={`https://img.youtube.com/vi/${vid}/mqdefault.jpg`}
                      alt={vid}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                    <div className="absolute bottom-1 left-1.5 right-1.5">
                      <p className="text-white/80 text-[9px] font-mono truncate">{vid}</p>
                      {hs > 0 && <p className="text-yellow-400 text-[8px] font-bold">{hs.toLocaleString()}</p>}
                    </div>
                    <Star className="absolute top-1.5 right-1.5 w-2.5 h-2.5 text-yellow-400 opacity-70" />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {randomPick && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <Shuffle className="w-3.5 h-3.5 text-pink-400" />
              <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">랜덤 추천</h2>
              <span
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                style={{ background: "rgba(236,72,153,0.15)", color: "#f472b6", border: "1px solid rgba(236,72,153,0.35)" }}
              >
                RANDOM
              </span>
              <button
                onClick={() => setRandomSeed(Math.random())}
                className="ml-auto flex items-center gap-1 text-white/25 hover:text-pink-400 text-[10px] transition-colors"
                style={{ touchAction: "manipulation" }}
                title="다른 곡 추천"
              >
                <Shuffle className="w-3 h-3" />
                다른 곡
              </button>
            </div>
            <div
              className="relative rounded-2xl overflow-hidden cursor-pointer border border-white/8 hover:border-pink-400/40 transition-all duration-200 group"
              style={{ background: "#0a0a1e" }}
              onClick={() => startFromCommunityChart(randomPick)}
            >
              <div className="relative w-full" style={{ aspectRatio: "16/5" }}>
                <img
                  src={`https://img.youtube.com/vi/${randomPick.videoId}/mqdefault.jpg`}
                  alt={randomPick.title}
                  className="w-full h-full object-cover"
                  style={{ filter: "brightness(0.35)" }}
                />
                <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/30 to-transparent" />
                <div className="absolute inset-0 flex items-center gap-4 px-5">
                  <div
                    className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center border border-pink-400/50 group-hover:bg-pink-400/20 transition-colors"
                    style={{ background: "rgba(236,72,153,0.1)" }}
                  >
                    <Play className="w-4 h-4 text-pink-300 ml-0.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-white font-bold text-sm truncate leading-tight">{randomPick.title}</p>
                    <p className="text-white/40 text-[11px] truncate">{randomPick.artist}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: "rgba(0,245,255,0.1)", color: "#00f5ff", border: "1px solid rgba(0,245,255,0.2)" }}>
                        {randomPick.keyMode}K
                      </span>
                      <span className="text-white/25 text-[10px]">BPM {randomPick.bpm}</span>
                      <span className="text-white/25 text-[10px]">· {randomPick.noteCount}노트</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {libraryEntries.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <HandMetal className="w-3.5 h-3.5 text-violet-400" />
                <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">내가 만든 채보</h2>
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                  style={{ background: "rgba(168,85,247,0.2)", color: "#a855f7", border: "1px solid rgba(168,85,247,0.4)" }}
                >
                  HANDMADE
                </span>
              </div>
              {libraryEntries.length > 1 && (
                <button
                  onClick={() => setViewMode("my-charts")}
                  className="flex items-center gap-1 text-white/30 hover:text-violet-400 text-[10px] transition-colors"
                  style={{ touchAction: "manipulation" }}
                >
                  더보기 <ChevronRight className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3">
              {libraryEntries.slice(0, 1).map((entry) => (
                <SongCard
                  key={entry.id}
                  videoId={entry.videoId}
                  title={entry.title || "제목 없음"}
                  artist={entry.artist || "Unknown"}
                  bpm={entry.bpm}
                  color="#a855f7"
                  highScore={entry.videoId ? loadHighScore(getSongId(entry.videoId)) : 0}
                  hasChart={true}
                  isHandmade={true}
                  noteCount={entry.noteCount}
                  onClick={() => startFromLibraryEntry(entry, "playing")}
                  onEdit={() => startFromLibraryEntry(entry, "editor")}
                />
              ))}
            </div>
          </section>
        )}

        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-3.5 h-3.5 text-yellow-400" />
              <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">이주의 인기 채보</h2>
              <span
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                style={{ background: "rgba(250,188,36,0.15)", color: "#fbbf24", border: "1px solid rgba(250,188,36,0.35)" }}
              >
                WEEKLY
              </span>
            </div>
            {!loadingTop && !communityError && allCommunityCharts.length > 3 && (
              <button
                onClick={() => setViewMode("weekly-top")}
                className="flex items-center gap-1 text-white/30 hover:text-yellow-400 text-[10px] transition-colors"
                style={{ touchAction: "manipulation" }}
              >
                더보기
                <ChevronRight className="w-3 h-3" />
              </button>
            )}
          </div>

          {loadingTop ? (
            <div className="flex items-center gap-2 text-white/30 text-xs py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              불러오는 중...
            </div>
          ) : communityError ? (
            <p className="text-white/20 text-xs py-3">서버에 연결할 수 없습니다</p>
          ) : communityTopCharts.length === 0 ? (
            <p className="text-white/20 text-xs py-3">아직 추천된 채보가 없습니다 — 먼저 채보를 공유해보세요!</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {communityTopCharts.map((chart, idx) => renderCommunityCard(chart, idx, true))}
            </div>
          )}
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">최신 채보</h2>
              <span
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                style={{ background: "rgba(0,245,255,0.1)", color: "#00f5ff", border: "1px solid rgba(0,245,255,0.25)" }}
              >
                NEW
              </span>
            </div>
            {!loadingAll && !communityError && allCommunityCharts.length > 3 && (
              <button
                onClick={() => setViewMode("latest")}
                className="flex items-center gap-1 text-white/30 hover:text-cyan-400 text-[10px] transition-colors"
                style={{ touchAction: "manipulation" }}
              >
                더보기
                <ChevronRight className="w-3 h-3" />
              </button>
            )}
          </div>

          {loadingAll ? (
            <div className="flex items-center gap-2 text-white/30 text-xs py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              불러오는 중...
            </div>
          ) : communityError ? (
            <p className="text-white/20 text-xs py-3">서버에 연결할 수 없습니다</p>
          ) : latestCharts.length === 0 ? (
            <p className="text-white/20 text-xs py-3">아직 등록된 채보가 없습니다 — 에디터에서 첫 번째 채보를 만들어보세요!</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {latestCharts.map((chart, idx) => renderCommunityCard(chart, idx, false))}
            </div>
          )}
        </section>

        <section>
          <div className="bg-white/3 border border-white/8 rounded-2xl p-3.5">
            <p className="text-white/25 text-[10px] font-bold tracking-widest uppercase mb-2.5">키 배치</p>
            <div className="flex justify-center gap-1.5">
              {laneKeys.map((key, i) => (
                <div
                  key={i}
                  className="flex-1 max-w-[44px] h-9 rounded-lg border flex items-center justify-center text-[11px] sm:text-xs font-bold"
                  style={{
                    borderColor: laneColors[i] + "40",
                    color: laneColors[i],
                    background: laneColors[i] + "0e",
                  }}
                >
                  {key}
                </div>
              ))}
            </div>
          </div>
        </section>

        <footer className="pb-4 text-center">
          <p className="text-white/12 text-[10px]">
            Perfect ±80ms · Great ±150ms · 콤보 보너스 최대 3× · 채보 공유는 URL 링크로
          </p>
        </footer>
      </div>
      )}

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentUrl={urlInput || undefined}
        />
      )}
    </div>
  );
}
