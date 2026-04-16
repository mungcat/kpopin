import { useEffect, useState } from "react";
import { useGameStore } from "../store/gameStore";
import { Trophy, RotateCcw, Home, ThumbsUp, Share2, Check } from "lucide-react";
import { saveHighScore, loadHighScore, getSongId } from "../utils/storage";

const API = "/api";
const LIKED_KEY = "keybeat_liked_charts";

function getLikedCharts(): Set<string> {
  try {
    const raw = localStorage.getItem(LIKED_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch {}
  return new Set();
}

function saveLikedChart(id: string) {
  try {
    const set = getLikedCharts();
    set.add(id);
    localStorage.setItem(LIKED_KEY, JSON.stringify([...set]));
  } catch {}
}

export default function ResultPage() {
  const {
    score,
    maxCombo,
    perfectCount,
    greatCount,
    missCount,
    chart,
    retryFromResult,
    videoId,
    setMode,
    resetGame,
    setVideoId,
    videoTitle,
    communityChartId,
    communityShareUrl,
  } = useGameStore();

  const [prevHighScore, setPrevHighScore] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [liked, setLiked] = useState(false);
  const [liking, setLiking] = useState(false);
  const [likeCount, setLikeCount] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const songId = getSongId(videoId);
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

  useEffect(() => {
    const prev = loadHighScore(songId);
    setPrevHighScore(prev);
    if (score > prev) {
      setIsNewRecord(true);
      saveHighScore(songId, score);
    }
  }, [songId, score]);

  useEffect(() => {
    if (communityChartId) {
      const alreadyLiked = getLikedCharts().has(communityChartId);
      setLiked(alreadyLiked);
    }
  }, [communityChartId]);

  const handleLike = async () => {
    if (!communityChartId || liked || liking) return;
    setLiking(true);
    try {
      const res = await fetch(`${API}/charts/${communityChartId}/like`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        saveLikedChart(communityChartId);
        setLiked(true);
        setLikeCount(data.weeklyLikes ?? null);
      }
    } catch {}
    setLiking(false);
  };

  const handleShare = async () => {
    const title = videoTitle || "BMS.tube";
    const text = `🎶 ${title}\n정확도 ${accuracy.toFixed(1)}% · ${rank.label}랭크 달성!\nBMS.tube에서 도전해보세요!`;
    const gameUrl = communityShareUrl || (videoId ? `${window.location.origin}/?v=${videoId}` : window.location.origin);
    const sharePageUrl = videoId
      ? `${window.location.origin}/api/share?v=${encodeURIComponent(videoId)}&t=${encodeURIComponent(title)}&back=${encodeURIComponent(gameUrl)}`
      : gameUrl;

    if (navigator.share) {
      try {
        await navigator.share({ title: `🎶 ${title} - BMS.tube`, text, url: sharePageUrl });
        return;
      } catch {}
    }

    try {
      await navigator.clipboard.writeText(sharePageUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleRetry = () => {
    retryFromResult();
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

      <div className="relative z-10 w-full max-w-xs flex flex-col items-center gap-4">
        <div className="flex items-center gap-2">
          <Trophy className="w-6 h-6 text-yellow-400" />
          <h1 className="text-2xl font-black tracking-widest text-white">RESULT</h1>
        </div>

        {videoTitle && (
          <p className="text-white/40 text-xs tracking-wide text-center">♪ {videoTitle}</p>
        )}

        <div className="flex items-center gap-4">
          <div
            className="text-6xl sm:text-7xl font-black"
            style={{
              color: rank.color,
              textShadow: `0 0 30px ${rank.color}, 0 0 60px ${rank.color}44`,
            }}
          >
            {rank.label}
          </div>
          {isNewRecord && (
            <div className="flex flex-col items-center">
              <div
                className="text-xs font-black tracking-widest px-2 py-1 rounded-lg border"
                style={{
                  color: "#fbbf24",
                  borderColor: "#fbbf2455",
                  background: "#fbbf2411",
                  animation: "pulse-text 1s ease-in-out infinite",
                }}
              >
                NEW RECORD!
              </div>
            </div>
          )}
        </div>

        <div className="w-full bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3">
          <div className="text-center">
            <div className="text-white/40 text-xs tracking-widest mb-1">SCORE</div>
            <div className="text-3xl font-black text-cyan-300 tabular-nums">
              {score.toLocaleString()}
            </div>
            {!isNewRecord && prevHighScore > 0 && (
              <div className="text-white/25 text-xs mt-1">
                최고 기록: {prevHighScore.toLocaleString()}
              </div>
            )}
            {isNewRecord && prevHighScore > 0 && (
              <div className="text-yellow-400/60 text-xs mt-1">
                이전 기록: {prevHighScore.toLocaleString()}
              </div>
            )}
          </div>

          <div className="h-px bg-white/10" />

          <div className="grid grid-cols-2 gap-3">
            <div className="text-center">
              <div className="text-white/40 text-xs">ACCURACY</div>
              <div className="text-lg font-bold text-white">
                {accuracy.toFixed(1)}%
              </div>
            </div>
            <div className="text-center">
              <div className="text-white/40 text-xs">MAX COMBO</div>
              <div className="text-lg font-bold text-violet-300">{maxCombo}x</div>
            </div>
          </div>

          <div className="h-px bg-white/10" />

          <div className="grid grid-cols-3 gap-2">
            <div className="text-center bg-cyan-500/10 rounded-xl p-2">
              <div className="text-cyan-400 text-[10px] font-semibold">PERFECT</div>
              <div className="text-xl font-black text-cyan-300">{perfectCount}</div>
            </div>
            <div className="text-center bg-violet-500/10 rounded-xl p-2">
              <div className="text-violet-400 text-[10px] font-semibold">GREAT</div>
              <div className="text-xl font-black text-violet-300">{greatCount}</div>
            </div>
            <div className="text-center bg-red-500/10 rounded-xl p-2">
              <div className="text-red-400 text-[10px] font-semibold">MISS</div>
              <div className="text-xl font-black text-red-300">{missCount}</div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 w-full">
          {communityChartId && (
            <button
              onClick={handleLike}
              disabled={liked || liking}
              className="w-full flex items-center justify-center gap-2 font-bold py-3 rounded-2xl transition-all"
              style={{
                touchAction: "manipulation",
                background: liked
                  ? "rgba(168,85,247,0.18)"
                  : liking
                  ? "rgba(168,85,247,0.12)"
                  : "linear-gradient(90deg, rgba(168,85,247,0.35), rgba(0,245,255,0.25))",
                border: liked ? "1px solid rgba(168,85,247,0.5)" : "1px solid rgba(168,85,247,0.3)",
                color: liked ? "#c084fc" : liking ? "#a78bfa" : "#e9d5ff",
              }}
            >
              <ThumbsUp className="w-4 h-4" />
              {liked
                ? `추천 완료${likeCount !== null ? ` (이번 주 ${likeCount}명)` : ""}`
                : liking
                ? "추천 중..."
                : "채보 추천하기"}
            </button>
          )}

          <button
            onClick={handleShare}
            className="w-full flex items-center justify-center gap-2 font-bold py-3 rounded-2xl transition-all"
            style={{
              touchAction: "manipulation",
              background: copied
                ? "rgba(34,197,94,0.15)"
                : "rgba(0,245,255,0.08)",
              border: copied
                ? "1px solid rgba(34,197,94,0.4)"
                : "1px solid rgba(0,245,255,0.2)",
              color: copied ? "#4ade80" : "rgba(0,245,255,0.8)",
            }}
          >
            {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            {copied ? "링크 복사됨!" : "공유하기"}
          </button>

          <div className="flex gap-2 w-full">
            <button
              onClick={handleRetry}
              className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold py-3 rounded-2xl"
              style={{ touchAction: "manipulation" }}
            >
              <RotateCcw className="w-4 h-4" />
              다시하기
            </button>
            <button
              onClick={handleMenu}
              className="flex-1 flex items-center justify-center gap-2 bg-white/5 border border-white/10 text-white/60 font-bold py-3 rounded-2xl"
              style={{ touchAction: "manipulation" }}
            >
              <Home className="w-4 h-4" />
              종료
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
