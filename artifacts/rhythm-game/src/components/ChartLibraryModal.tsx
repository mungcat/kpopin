import { useState, useEffect, useCallback } from "react";
import { X, Trash2, Play, Clock, Music, Copy, Check, FolderOpen, HandMetal, Globe, Sparkles, Upload, Loader2, RefreshCw } from "lucide-react";
import {
  loadAllFromLibrary,
  deleteFromLibrary,
  generateShareUrl,
  generateShareParam,
  parseShareParam,
  type LibraryEntry,
} from "../utils/chartLibrary";
import { apiFetch } from "../utils/api";

interface ChartLibraryModalProps {
  onClose: () => void;
  onLoad: (entry: LibraryEntry) => void;
}

type Tab = "my" | "community";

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
}

function timeAgo(ts: number): string {
  const diff = (Date.now() - ts) / 1000;
  if (diff < 60) return "방금 전";
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}일 전`;
  return new Date(ts).toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}

function extractChartParam(shareUrl: string): string | null {
  try {
    const url = new URL(shareUrl);
    return url.searchParams.get("chart");
  } catch {
    const match = shareUrl.match(/[?&]chart=([^&]+)/);
    return match ? match[1] : null;
  }
}

export default function ChartLibraryModal({ onClose, onLoad }: ChartLibraryModalProps) {
  const [tab, setTab] = useState<Tab>("my");
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [publishingId, setPublishingId] = useState<string | null>(null);

  const [communityCharts, setCommunityCharts] = useState<CommunityChart[]>([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityError, setCommunityError] = useState<string | null>(null);

  useEffect(() => {
    setEntries(loadAllFromLibrary());
  }, []);

  const fetchCommunity = useCallback(async () => {
    setCommunityLoading(true);
    setCommunityError(null);
    try {
      const res = await apiFetch("/charts");
      if (!res.ok) throw new Error("서버 오류");
      const data = await res.json();
      setCommunityCharts(Array.isArray(data) ? data : []);
    } catch {
      setCommunityError("채보를 불러오지 못했습니다");
    } finally {
      setCommunityLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "community") fetchCommunity();
  }, [tab, fetchCommunity]);

  const handleDelete = (id: string) => {
    if (deleteConfirm === id) {
      deleteFromLibrary(id);
      setEntries((e) => e.filter((x) => x.id !== id));
      setDeleteConfirm(null);
    } else {
      setDeleteConfirm(id);
      setTimeout(() => setDeleteConfirm(null), 2500);
    }
  };

  const handleCopyLink = async (entry: LibraryEntry) => {
    const url = generateShareUrl(entry);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePublish = async (entry: LibraryEntry) => {
    if (publishingId) return;
    setPublishingId(entry.id);
    try {
      const shareUrl = generateShareUrl(entry);
      const res = await apiFetch("/charts", {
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
      });
      if (res.ok) {
        setPublishedIds((prev) => new Set([...prev, entry.id]));
      }
    } catch {}
    setPublishingId(null);
  };

  const handleLoadCommunity = (chart: CommunityChart) => {
    const param = extractChartParam(chart.shareUrl);
    if (!param) return;
    const parsed = parseShareParam(param);
    if (!parsed) return;
    const entry: LibraryEntry = {
      id: `community-${chart.id}`,
      videoId: chart.videoId,
      title: chart.title,
      artist: chart.artist,
      bpm: chart.bpm,
      startOffset: parsed.startOffset,
      keyMode: chart.keyMode,
      notes: parsed.notes,
      noteCount: chart.noteCount || parsed.notes.length,
      savedAt: chart.publishedAt,
    };
    onLoad(entry);
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-end sm:items-center justify-center"
      style={{ background: "rgba(0,0,0,0.8)", backdropFilter: "blur(8px)" }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-white/10 flex flex-col overflow-hidden"
        style={{ background: "rgba(8,8,24,0.99)", maxHeight: "82dvh" }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/8 shrink-0">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-cyan-400" />
            <h2 className="text-white font-black text-sm tracking-widest">채보 라이브러리</h2>
          </div>
          <button onClick={onClose} className="text-white/40 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex border-b border-white/8 shrink-0">
          <button
            onClick={() => setTab("my")}
            className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold tracking-widest uppercase transition-colors ${
              tab === "my"
                ? "text-violet-300 border-b-2 border-violet-400 bg-violet-500/5"
                : "text-white/30 hover:text-white/60"
            }`}
          >
            <HandMetal className="w-3.5 h-3.5" />
            내가 만든 채보
            {entries.length > 0 && (
              <span
                className="text-[9px] px-1.5 py-0.5 rounded-full font-bold"
                style={{ background: "rgba(168,85,247,0.25)", color: "#a855f7" }}
              >
                {entries.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab("community")}
            className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold tracking-widest uppercase transition-colors ${
              tab === "community"
                ? "text-cyan-300 border-b-2 border-cyan-400 bg-cyan-500/5"
                : "text-white/30 hover:text-white/60"
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            커뮤니티
            {communityCharts.length > 0 && (
              <span
                className="text-[9px] px-1.5 py-0.5 rounded-full font-bold"
                style={{ background: "rgba(0,245,255,0.15)", color: "#00f5ff" }}
              >
                {communityCharts.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {tab === "my" ? (
            <>
            <div className="px-4 py-2.5 bg-violet-500/5 border-b border-white/5 flex items-center gap-2">
              <HandMetal className="w-3 h-3 text-violet-400/60 shrink-0" />
              <p className="text-violet-400/60 text-[10px] font-semibold">
                이 기기에만 저장됩니다 · 다른 기기에서는 <span className="text-cyan-400/70">커뮤니티 탭</span>에서 확인하세요
              </p>
            </div>
            {entries.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <HandMetal className="w-10 h-10 text-white/10" />
                <p className="text-white/30 text-sm">저장된 채보가 없습니다</p>
                <p className="text-white/15 text-xs">에디터에서 채보를 저장해보세요</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {entries.map((entry) => {
                  const thumb = entry.videoId
                    ? `https://img.youtube.com/vi/${entry.videoId}/mqdefault.jpg`
                    : null;
                  const isCopied = copiedId === entry.id;
                  const isDeleteConfirm = deleteConfirm === entry.id;
                  const isPublished = publishedIds.has(entry.id);
                  const isPublishing = publishingId === entry.id;

                  return (
                    <div
                      key={entry.id}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-white/3 transition-colors"
                    >
                      <div className="relative w-14 h-10 rounded-lg overflow-hidden shrink-0 bg-white/5 border border-white/8">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={entry.title}
                            className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Music className="w-4 h-4 text-white/20" />
                          </div>
                        )}
                        <div className="absolute bottom-0.5 left-0.5">
                          <HandMetal className="w-2.5 h-2.5 text-violet-300 drop-shadow" />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-bold truncate">{entry.title}</p>
                        <div className="flex items-center gap-2 text-[10px] text-white/35">
                          <span>{entry.artist}</span>
                          <span>·</span>
                          <span>{entry.bpm} BPM</span>
                          <span>·</span>
                          <span>{entry.noteCount}노트</span>
                          <span>·</span>
                          <span>{entry.keyMode ?? 7}K</span>
                        </div>
                        <div className="flex items-center gap-1 text-[9px] text-white/20 mt-0.5">
                          <Clock className="w-2.5 h-2.5" />
                          {timeAgo(entry.savedAt)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handlePublish(entry)}
                          disabled={isPublished || isPublishing}
                          className={`p-1.5 rounded-lg border transition-all ${
                            isPublished
                              ? "bg-cyan-500/20 border-cyan-400 text-cyan-300"
                              : isPublishing
                              ? "bg-white/5 border-white/10 text-white/30"
                              : "bg-white/5 border-white/10 text-white/40 hover:text-cyan-300 hover:border-cyan-500/30"
                          }`}
                          title={isPublished ? "공개됨" : "커뮤니티에 공개"}
                        >
                          {isPublishing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isPublished ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          onClick={() => handleCopyLink(entry)}
                          className={`p-1.5 rounded-lg border transition-all ${
                            isCopied
                              ? "bg-green-500/20 border-green-400 text-green-300"
                              : "bg-white/5 border-white/10 text-white/40 hover:text-cyan-300 hover:border-cyan-500/30"
                          }`}
                          title="공유 링크 복사"
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => handleDelete(entry.id)}
                          className={`p-1.5 rounded-lg border transition-all ${
                            isDeleteConfirm
                              ? "bg-red-500/30 border-red-400 text-red-300"
                              : "bg-white/5 border-white/10 text-white/35 hover:text-red-400 hover:border-red-500/30"
                          }`}
                          title={isDeleteConfirm ? "한 번 더 눌러 삭제" : "삭제"}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onLoad(entry)}
                          className="flex items-center gap-1 bg-violet-500/20 border border-violet-500/30 text-violet-300 hover:text-violet-100 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors"
                        >
                          <Play className="w-3 h-3" />
                          불러오기
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </>
          ) : (
            <div>
              <div className="px-4 py-3 bg-cyan-500/5 border-b border-white/5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    <p className="text-cyan-400/70 text-[11px] font-bold">
                      채보 저장 시 자동으로 전체 공개됩니다 (베타)
                    </p>
                  </div>
                  <button
                    onClick={fetchCommunity}
                    disabled={communityLoading}
                    className="p-1.5 rounded-lg text-white/30 hover:text-cyan-300 transition-colors disabled:opacity-40"
                    title="새로고침"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${communityLoading ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </div>

              {communityLoading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Loader2 className="w-8 h-8 text-cyan-400/40 animate-spin" />
                  <p className="text-white/30 text-xs">채보 불러오는 중...</p>
                </div>
              ) : communityError ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Globe className="w-8 h-8 text-white/10" />
                  <p className="text-white/30 text-xs">{communityError}</p>
                  <button
                    onClick={fetchCommunity}
                    className="text-cyan-400/60 text-xs border border-cyan-400/20 px-3 py-1.5 rounded-lg hover:bg-cyan-400/10 transition-colors"
                  >
                    다시 시도
                  </button>
                </div>
              ) : communityCharts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Globe className="w-10 h-10 text-white/10" />
                  <p className="text-white/30 text-sm">공개된 채보가 없습니다</p>
                  <p className="text-white/15 text-xs">내 채보에서 ↑ 버튼으로 첫 번째로 공개해보세요!</p>
                </div>
              ) : (
                <div className="divide-y divide-white/5">
                  {communityCharts.map((chart) => (
                    <div
                      key={chart.id}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-white/3 transition-colors"
                    >
                      <div className="relative w-14 h-10 rounded-lg overflow-hidden shrink-0 bg-white/5 border border-white/8">
                        {chart.videoId ? (
                          <img
                            src={`https://img.youtube.com/vi/${chart.videoId}/mqdefault.jpg`}
                            alt={chart.title}
                            className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Music className="w-4 h-4 text-white/20" />
                          </div>
                        )}
                        <div className="absolute bottom-0.5 left-0.5">
                          <Globe className="w-2.5 h-2.5 text-cyan-300 drop-shadow" />
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-bold truncate">{chart.title}</p>
                        <div className="flex items-center gap-2 text-[10px] text-white/35">
                          <span>{chart.artist}</span>
                          <span>·</span>
                          <span>{chart.bpm} BPM</span>
                          {chart.noteCount > 0 && (
                            <>
                              <span>·</span>
                              <span>{chart.noteCount}노트</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{chart.keyMode ?? 7}K</span>
                        </div>
                        <div className="flex items-center gap-1 text-[9px] text-white/20 mt-0.5">
                          <Clock className="w-2.5 h-2.5" />
                          {timeAgo(chart.publishedAt)}
                        </div>
                      </div>
                      <div className="shrink-0">
                        <button
                          onClick={() => handleLoadCommunity(chart)}
                          className="flex items-center gap-1 bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 hover:text-cyan-100 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors"
                        >
                          <Play className="w-3 h-3" />
                          불러오기
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-white/8 shrink-0">
          <p className="text-white/20 text-[10px] text-center">
            공유 링크는 채보 데이터를 URL에 포함합니다 · BMS.tube 베타
          </p>
        </div>
      </div>
    </div>
  );
}
