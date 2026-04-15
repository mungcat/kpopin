import { useState, useEffect } from "react";
import {
  Play,
  Music,
  Pencil,
  Star,
  Settings,
  Link,
  ChevronRight,
  Zap,
} from "lucide-react";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { extractVideoId } from "../utils/youtube";
import { generateDummyChart } from "../utils/chart";
import { PRESET_SONGS } from "../data/presetSongs";
import { loadEditorDraft, loadChart, loadHighScore, getSongId } from "../utils/storage";
import SettingsModal from "../components/SettingsModal";

function SongCard({
  videoId,
  title,
  artist,
  bpm,
  color,
  highScore,
  hasChart,
  onClick,
  onEdit,
}: {
  videoId: string;
  title: string;
  artist: string;
  bpm: number;
  color: string;
  highScore: number;
  hasChart: boolean;
  onClick: () => void;
  onEdit: () => void;
}) {
  const [thumbError, setThumbError] = useState(false);
  const thumb = thumbError
    ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
    : `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;

  return (
    <div
      className="song-card group relative rounded-2xl overflow-hidden cursor-pointer border border-white/8 hover:border-white/20 transition-all duration-200"
      style={{ aspectRatio: "16/9", background: "#0a0a1e" }}
      onClick={onClick}
    >
      <img
        src={thumb}
        alt={title}
        className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        onError={() => setThumbError(true)}
        loading="lazy"
      />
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

      <div className="absolute bottom-0 left-0 right-0 p-3">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-white font-black text-sm sm:text-base leading-tight truncate drop-shadow-lg">{title}</p>
            <p className="text-white/55 text-xs mt-0.5 truncate">{artist} · {bpm} BPM</p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {hasChart && (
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

      <button
        onClick={(e) => { e.stopPropagation(); onEdit(); }}
        className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition-opacity w-7 h-7 rounded-lg bg-black/50 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white/60 hover:text-white hover:bg-black/70"
        title="에디터로 열기"
        style={{ touchAction: "manipulation" }}
      >
        <Pencil className="w-3 h-3" />
      </button>
    </div>
  );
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

  useEffect(() => {
    const hs: Record<string, number> = {};
    for (const song of PRESET_SONGS) {
      hs[song.videoId] = loadHighScore(getSongId(song.videoId));
    }
    setHighScores(hs);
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
      const title = await fetchVideoTitle(vid);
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

  const vidFromInput = extractVideoId(urlInput.trim());
  const laneColors = ["#00f5ff", "#a855f7", "#00f5ff", "#ffffff", "#00f5ff", "#a855f7", "#00f5ff"];
  const laneKeys = ["S", "D", "F", "SP", "J", "K", "L"];

  return (
    <div
      className="bg-[#050510] min-h-dvh flex flex-col items-center relative overflow-x-hidden"
    >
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
                KEYBEAT
              </h1>
              <p className="text-white/25 text-[10px] tracking-widest uppercase leading-none mt-0.5">7Key Rhythm Game</p>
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
              ? "border-cyan-400/50 shadow-[0_0_30px_rgba(0,245,255,0.15)]"
              : "border-white/10"
          }`}
          style={{ background: "rgba(10,10,30,0.8)", backdropFilter: "blur(12px)" }}
        >
          <div className="px-4 pt-4 pb-3">
            <div className="flex items-center gap-2 mb-2">
              <Link className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-cyan-300/70 text-xs font-bold tracking-widest uppercase">YouTube URL로 바로 시작</span>
            </div>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => { setUrlInput(e.target.value); setError(""); }}
                  onFocus={() => setUrlFocused(true)}
                  onBlur={() => setUrlFocused(false)}
                  onKeyDown={(e) => e.key === "Enter" && startGame("playing")}
                  placeholder="https://youtube.com/watch?v=..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm placeholder-white/15 focus:outline-none focus:border-cyan-400/60 transition-colors"
                />
                {vidFromInput && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1 bg-black/40 border border-white/10 rounded-xl px-3">
                <span className="text-white/30 text-xs">BPM</span>
                <input
                  type="number"
                  min={40} max={300}
                  value={bpmInput}
                  onChange={(e) => setBpmInput(e.target.value)}
                  className="w-12 bg-transparent text-white text-sm font-bold text-right focus:outline-none tabular-nums"
                />
              </div>
            </div>
            {error && <p className="text-red-400 text-xs mt-1.5">{error}</p>}
          </div>

          <div className="flex border-t border-white/8">
            <button
              onClick={() => startGame("playing")}
              disabled={fetchingTitle}
              className="flex-1 flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-cyan-500/20 to-violet-500/20 hover:from-cyan-500/30 hover:to-violet-500/30 text-white font-bold text-sm transition-all disabled:opacity-50"
              style={{ touchAction: "manipulation" }}
            >
              <Play className="w-4 h-4" />
              {fetchingTitle ? "로딩 중..." : "게임 시작"}
            </button>
            <div className="w-px bg-white/8" />
            <button
              onClick={() => startGame("editor")}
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

        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Zap className="w-3.5 h-3.5 text-cyan-400" />
              <h2 className="text-white/50 text-xs font-bold tracking-widest uppercase">추천곡</h2>
            </div>
            <span className="text-white/20 text-[10px]">{PRESET_SONGS.length}곡</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {PRESET_SONGS.map((song) => (
              <SongCard
                key={song.id}
                videoId={song.videoId}
                title={song.title}
                artist={song.artist}
                bpm={song.bpm}
                color={song.color}
                highScore={highScores[song.videoId] ?? 0}
                hasChart={!!loadChart(getSongId(song.videoId))}
                onClick={() =>
                  startGame("playing", {
                    videoId: song.videoId,
                    title: `${song.title} - ${song.artist}`,
                    bpmOverride: song.bpm,
                  })
                }
                onEdit={() =>
                  startGame("editor", {
                    videoId: song.videoId,
                    title: `${song.title} - ${song.artist}`,
                    bpmOverride: song.bpm,
                  })
                }
              />
            ))}
          </div>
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

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentUrl={urlInput || undefined}
        />
      )}
    </div>
  );
}
