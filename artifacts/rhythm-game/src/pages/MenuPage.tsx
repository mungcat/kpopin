import { useState, useEffect } from "react";
import { Play, Music, Pencil, BookOpen, Star, Settings } from "lucide-react";
import { useGameStore } from "../store/gameStore";
import { useConfigStore } from "../store/configStore";
import { extractVideoId } from "../utils/youtube";
import { LANE_KEYS, generateDummyChart } from "../utils/chart";
import { PRESET_SONGS } from "../data/presetSongs";
import {
  loadEditorDraft,
  loadChart,
  loadHighScore,
  getSongId,
} from "../utils/storage";
import SettingsModal from "../components/SettingsModal";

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
  const [draftCount, setDraftCount] = useState(0);
  const [fetchingTitle, setFetchingTitle] = useState(false);
  const [highScores, setHighScores] = useState<Record<string, number>>({});
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    const draft = loadEditorDraft();
    setDraftCount(draft ? draft.length : 0);

    const hs: Record<string, number> = {};
    for (const song of PRESET_SONGS) {
      hs[song.videoId] = loadHighScore(getSongId(song.videoId));
    }
    hs["demo"] = loadHighScore("demo");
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

  const handleStart = async (mode: "playing" | "editor", opts?: {
    videoId?: string;
    title?: string;
    bpmOverride?: number;
    chartOverride?: ReturnType<typeof generateDummyChart>;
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
      if (saved && saved.length > 0) {
        setChart(saved);
      } else if (opts.chartOverride) {
        setChart(opts.chartOverride);
      } else {
        setChart(generateDummyChart(180));
      }
    } else if (urlInput.trim()) {
      const videoId = extractVideoId(urlInput.trim());
      if (!videoId) {
        setError("유효한 유튜브 URL 또는 영상 ID를 입력해주세요.");
        return;
      }
      setYoutubeUrl(urlInput.trim());
      setVideoId(videoId);
      setSelectedSongId(null);

      const title = await fetchVideoTitle(videoId);
      setVideoTitle(title);

      const saved = loadChart(getSongId(videoId));
      if (saved && saved.length > 0) {
        setChart(saved);
      } else {
        setChart(generateDummyChart(180));
      }
    } else {
      setVideoId(null);
      setVideoTitle(null);
      setSelectedSongId(null);

      if (mode === "playing") {
        const draft = loadEditorDraft();
        if (draft && draft.length > 0) {
          setChart(draft);
        } else {
          setChart(generateDummyChart(120));
        }
      }
    }

    setMode(mode);
  };

  const handleFavoritePlay = async (url: string) => {
    const vidId = extractVideoId(url);
    if (!vidId) return;
    const title = await fetchVideoTitle(vidId);
    await handleStart("playing", { videoId: vidId, title: title ?? undefined });
  };

  const laneColors = ["#00f5ff", "#a855f7", "#00f5ff", "#ffffff", "#00f5ff", "#a855f7", "#00f5ff"];

  return (
    <div
      className="bg-[#050510] flex flex-col items-center relative overflow-hidden"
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

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center gap-4 px-4 py-6">
        <div className="w-full flex items-start justify-between">
          <div className="text-center flex-1">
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
          <button
            onClick={() => setShowSettings(true)}
            className="text-white/25 hover:text-white/70 transition-colors mt-1"
            style={{ touchAction: "manipulation" }}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>

        {favorites.length > 0 && (
          <div className="w-full bg-yellow-400/5 border border-yellow-400/15 rounded-2xl overflow-hidden">
            <div className="px-4 pt-3 pb-1 flex items-center gap-2">
              <Star className="w-3.5 h-3.5 text-yellow-400" />
              <span className="text-yellow-300/60 text-[10px] font-bold tracking-widest uppercase">즐겨찾기</span>
            </div>
            <div className="flex flex-col divide-y divide-white/5">
              {favorites.slice(0, 5).map((url) => {
                const vidId = extractVideoId(url);
                const hs = vidId ? (highScores[vidId] ?? 0) : 0;
                return (
                  <button
                    key={url}
                    className="flex items-center gap-3 px-4 py-2.5 text-left active:bg-white/5 transition-colors"
                    style={{ touchAction: "manipulation" }}
                    onClick={() => handleFavoritePlay(url)}
                    disabled={fetchingTitle}
                  >
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 font-black text-xs bg-yellow-400/10 text-yellow-300 border border-yellow-400/20">
                      ★
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-white/80 text-xs font-mono truncate">{vidId}</div>
                      <div className="text-white/30 text-[10px] truncate">{url}</div>
                    </div>
                    {hs > 0 && (
                      <span className="text-yellow-400 text-[10px] font-mono shrink-0">{hs.toLocaleString()}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="w-full bg-white/4 border border-cyan-500/15 rounded-2xl overflow-hidden">
          <div className="px-4 pt-3 pb-1">
            <div className="flex items-center gap-2 mb-2">
              <Star className="w-3.5 h-3.5 text-yellow-400" />
              <span className="text-white/50 text-[10px] font-bold tracking-widest uppercase">추천곡</span>
            </div>
          </div>
          <div className="flex flex-col divide-y divide-white/5">
            {PRESET_SONGS.map((song) => {
              const hs = highScores[song.videoId] ?? 0;
              const hasChart = loadChart(getSongId(song.videoId));
              return (
                <button
                  key={song.id}
                  className="flex items-center gap-3 px-4 py-3 text-left active:bg-white/5 transition-colors"
                  style={{ touchAction: "manipulation" }}
                  onClick={() =>
                    handleStart("playing", {
                      videoId: song.videoId,
                      title: `${song.title} - ${song.artist}`,
                      bpmOverride: song.bpm,
                    })
                  }
                >
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 font-black text-xs"
                    style={{ background: song.color + "22", color: song.color, border: `1px solid ${song.color}44` }}
                  >
                    ♪
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-white text-sm font-bold truncate">{song.title}</div>
                    <div className="text-white/40 text-xs">{song.artist} · {song.bpm} BPM</div>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    {hs > 0 && (
                      <span className="text-yellow-400 text-[10px] font-mono">{hs.toLocaleString()}</span>
                    )}
                    {hasChart ? (
                      <span className="text-green-400 text-[9px] tracking-wider">채보 있음</span>
                    ) : (
                      <span className="text-white/20 text-[9px]">채보 없음</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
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
              placeholder="https://youtube.com/watch?v=..."
              className="w-full bg-black/40 border border-cyan-500/30 rounded-xl px-3 py-2.5 text-white text-sm placeholder-white/15 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all"
            />
            {error && <p className="mt-1.5 text-red-400 text-xs">{error}</p>}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-white/40 text-xs whitespace-nowrap">BPM</label>
              <input
                type="number"
                min={40}
                max={300}
                value={bpmInput}
                onChange={(e) => setBpmInput(e.target.value)}
                className="w-16 bg-black/40 border border-white/15 rounded-lg px-2 py-1.5 text-white text-xs text-center focus:outline-none focus:border-cyan-400 tabular-nums"
              />
            </div>
            <div className="flex-1 h-px bg-white/10" />
            {!urlInput.trim() && draftCount > 0 && (
              <div className="flex items-center gap-1.5 text-violet-300 text-[10px]">
                <BookOpen className="w-3 h-3" />
                <span>초안 {draftCount}개</span>
              </div>
            )}
          </div>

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

        <div className="w-full bg-white/4 border border-white/8 rounded-2xl p-3 backdrop-blur-sm">
          <p className="text-white/35 text-[10px] font-semibold tracking-widest uppercase mb-2">
            키 배치 / 레인
          </p>
          <div className="flex justify-center gap-1.5">
            {LANE_KEYS.map((key, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <div
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center text-[11px] font-bold"
                  style={{
                    borderColor: laneColors[i] + "55",
                    color: laneColors[i],
                    background: laneColors[i] + "11",
                  }}
                >
                  {key}
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="text-white/15 text-[10px] text-center">
          Perfect ±80ms · Great ±150ms · 콤보 보너스 최대 3×
        </p>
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
