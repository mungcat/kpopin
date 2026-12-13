import { useState, useEffect, useCallback } from "react";
import {
  X,
  Trash2,
  Play,
  Clock,
  Music,
  Copy,
  Check,
  FolderOpen,
  HandMetal,
  Globe,
  Sparkles,
  Upload,
  Loader2,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import {
  loadAllFromLibrary,
  deleteFromLibrary,
  generateShareUrl,
  generateShareParam,
  parseShareParam,
  type LibraryEntry,
} from "../utils/chartLibrary";
import { apiFetch, getBetaCode, sanitizePublishTitle } from "../utils/api";
import { t, currentLocale } from "../i18n";
import { ytThumbUrl } from "../utils/thumbFit";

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
  if (diff < 60) return t("방금 전");
  if (diff < 3600) return t("{n}분 전", { n: Math.floor(diff / 60) });
  if (diff < 86400) return t("{n}시간 전", { n: Math.floor(diff / 3600) });
  if (diff < 604800) return t("{n}일 전", { n: Math.floor(diff / 86400) });
  return new Date(ts).toLocaleDateString(currentLocale(), {
    month: "short",
    day: "numeric",
  });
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

export default function ChartLibraryModal({
  onClose,
  onLoad,
}: ChartLibraryModalProps) {
  const [tab, setTab] = useState<Tab>("my");
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [pruneBusy, setPruneBusy] = useState(false);
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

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
      if (!res.ok) throw new Error(t("서버 오류"));
      const data = await res.json();
      setCommunityCharts(Array.isArray(data) ? data : []);
    } catch {
      setCommunityError(t("채보를 불러오지 못했습니다"));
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
    setPublishError(null);
    try {
      const shareUrl = generateShareUrl(entry);
      const res = await apiFetch("/charts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // 서버 제한(1~80자) — 긴 유튜브 제목은 잘라서 전송
          title: sanitizePublishTitle(entry.title),
          artist: entry.artist,
          bpm: entry.bpm,
          videoId: entry.videoId,
          noteCount: entry.noteCount,
          keyMode: entry.keyMode,
          startOffset: entry.startOffset,
          // 채보 본문을 서버에 저장 → 다른 사람이 shareUrl 오리진과 무관하게 재생 가능
          notes: entry.notes,
          shareUrl,
        }),
      });
      if (res.ok) {
        setPublishedIds((prev) => new Set([...prev, entry.id]));
      } else {
        // 실패를 조용히 삼키지 않고 이유를 보여준다
        let detail = "";
        try {
          const body = await res.json();
          if (typeof body?.error === "string") detail = body.error;
        } catch {}
        if (res.status === 403) {
          setPublishError(
            getBetaCode()
              ? t("초대코드가 올바르지 않아 공개에 실패했어요. 에디터 상단 🔑 버튼에서 코드를 다시 입력해주세요.")
              : t("초대코드가 없어 공개할 수 없어요. 에디터 상단 🔑 버튼에서 코드를 입력하면 바로 재시도됩니다."),
          );
        } else if (res.status === 429) {
          setPublishError(t("요청이 너무 많아요. 1분 뒤에 다시 시도해주세요."));
        } else {
          setPublishError(
            `${t("공개 실패 (HTTP {status})", { status: res.status })}${detail ? ` — ${detail}` : ""}`,
          );
        }
      }
    } catch {
      setPublishError(
        t("네트워크 오류로 공개에 실패했어요. 잠시 후 다시 시도해주세요."),
      );
    }
    setPublishingId(null);
  };

  const handleLoadCommunity = async (chart: CommunityChart) => {
    // 1순위: 서버에 저장된 채보 본문
    try {
      const res = await apiFetch(
        `/charts/${encodeURIComponent(chart.id)}/chart`,
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.notes) && data.notes.length > 0) {
          const entry: LibraryEntry = {
            id: `community-${chart.id}`,
            videoId: data.videoId ?? chart.videoId,
            title: data.title ?? chart.title,
            artist: data.artist ?? chart.artist,
            bpm: typeof data.bpm === "number" ? data.bpm : chart.bpm,
            startOffset:
              typeof data.startOffset === "number" ? data.startOffset : 0,
            keyMode: data.keyMode === 5 ? 5 : (chart.keyMode ?? 7),
            notes: data.notes,
            noteCount: data.notes.length,
            savedAt: chart.publishedAt,
          };
          onLoad(entry);
          return;
        }
      }
    } catch {}
    // 2순위: shareUrl의 chart 파라미터 파싱 (서버 저장 이전 데이터 호환)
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
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-white/10 flex flex-col overflow-hidden"
        style={{ background: "rgba(8,8,24,0.99)", maxHeight: "82dvh" }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/8 shrink-0">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-pink-400" />
            <h2 className="text-white font-black text-sm tracking-widest">
              {t("채보 라이브러리")}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-white/40 hover:text-white transition-colors"
          >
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
            {t("내가 만든 채보")}
            {entries.length > 0 && (
              <span
                className="text-[9px] px-1.5 py-0.5 rounded-full font-bold"
                style={{
                  background: "rgba(168,85,247,0.25)",
                  color: "#a855f7",
                }}
              >
                {entries.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab("community")}
            className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-bold tracking-widest uppercase transition-colors ${
              tab === "community"
                ? "text-pink-300 border-b-2 border-pink-400 bg-pink-500/5"
                : "text-white/30 hover:text-white/60"
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            {t("커뮤니티")}
            {communityCharts.length > 0 && (
              <span
                className="text-[9px] px-1.5 py-0.5 rounded-full font-bold"
                style={{ background: "rgba(255,95,162,0.15)", color: "#ff5fa2" }}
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
                  {t("이 기기에만 저장됩니다 · 다른 기기에서는")}{" "}
                  <span className="text-pink-400/70">{t("커뮤니티 탭")}</span>
                  {t("확인하세요")}
                </p>
              </div>
              {/* 🧹 **서버에 없는 항목 정리** (2026-11-08 종호님:
                  *"에디터 리스트에 13곡 안지워지고 남은건 로컬 캐시인가? 왜 계속 안지워지는데?"*)
                  이 목록은 **폰 localStorage**(`keybeat_lib_*`)라 서버에서 채보를 지워도 남는다 →
                  서버(관리 목록 + `/pub` 파일)에 없는 항목만 골라 지우는 버튼을 둔다. */}
              <button
                data-testid="btn-prune-library"
                disabled={pruneBusy}
                onClick={async () => {
                  if (pruneBusy) return;
                  setPruneBusy(true);
                  try {
                    const all = loadAllFromLibrary();
                    let known = new Set<string>();
                    try {
                      const r = await fetch("/api/manage/list");
                      const d = (await r.json()) as Record<string, unknown> | unknown[];
                      const arr = (Array.isArray(d) ? d : ((d as Record<string, unknown>)?.items ?? [])) as Array<
                        Record<string, unknown>
                      >;
                      known = new Set(arr.map((x) => String(x?.vid ?? x?.videoId ?? "")).filter(Boolean));
                    } catch {
                      /* 서버 목록 실패 → pub 파일만으로 판단 */
                    }
                    const stale: LibraryEntry[] = [];
                    for (const e of all) {
                      const v = e.videoId;
                      if (!v || known.has(v)) continue;
                      let ok = false;
                      try {
                        const rr = await fetch(`/pub/autochart/${v}.json`, { cache: "no-store" });
                        ok = rr.ok;
                      } catch {
                        ok = false;
                      }
                      if (!ok) stale.push(e);
                    }
                    if (!stale.length) {
                      alert(t("서버에 없는 항목이 없습니다"));
                      return;
                    }
                    if (!confirm(t("서버에 없는 채보 {n}개를 이 기기 목록에서 지울까요?", { n: stale.length }))) return;
                    stale.forEach((e) => deleteFromLibrary(e.id));
                    setEntries(loadAllFromLibrary());
                    alert(t("{n}개 정리 완료", { n: stale.length }));
                  } finally {
                    setPruneBusy(false);
                  }
                }}
                className="w-full px-4 py-2.5 border-b border-white/8 bg-amber-500/15 text-amber-200 text-[11px] font-bold tracking-wide active:bg-amber-500/30 transition-colors disabled:opacity-50"
              >
                {pruneBusy ? t("정리 중…") : t("🧹 서버에 없는 항목 정리")}
              </button>
              {publishError && (
                <div className="px-4 py-2.5 bg-red-500/10 border-b border-red-500/25 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-red-300 text-[10px] font-semibold leading-relaxed">
                      {publishError}
                    </p>
                    <button
                      onClick={() => setPublishError(null)}
                      className="text-red-400/60 text-[9px] underline mt-0.5"
                    >
                      {t("닫기")}
                    </button>
                  </div>
                </div>
              )}
              {entries.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <HandMetal className="w-10 h-10 text-white/10" />
                  <p className="text-white/30 text-sm">
                    {t("저장된 채보가 없습니다")}
                  </p>
                  <p className="text-white/15 text-xs">
                    {t("에디터에서 채보를 저장해보세요")}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/5">
                  {entries.map((entry) => {
                    const thumb = entry.videoId
                      ? ytThumbUrl(entry.videoId)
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
                              onError={(e) => {
                                (e.target as HTMLImageElement).style.display =
                                  "none";
                              }}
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
                          <p className="text-white text-sm font-bold truncate">
                            {entry.title}
                          </p>
                          <div className="flex items-center gap-2 text-[10px] text-white/35">
                            <span>{entry.artist}</span>
                            <span>·</span>
                            <span>{entry.bpm} BPM</span>
                            <span>·</span>
                            <span>{t("{n}노트", { n: entry.noteCount })}</span>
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
                                ? "bg-pink-500/20 border-pink-400 text-pink-300"
                                : isPublishing
                                  ? "bg-white/5 border-white/10 text-white/30"
                                  : "bg-white/5 border-white/10 text-white/40 hover:text-pink-300 hover:border-pink-500/30"
                            }`}
                            title={isPublished ? t("공개됨") : t("커뮤니티에 공개")}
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
                                : "bg-white/5 border-white/10 text-white/40 hover:text-pink-300 hover:border-pink-500/30"
                            }`}
                            title={t("공유 링크 복사")}
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            onClick={() => handleDelete(entry.id)}
                            className={`p-1.5 rounded-lg border transition-all ${
                              isDeleteConfirm
                                ? "bg-red-500/30 border-red-400 text-red-300"
                                : "bg-white/5 border-white/10 text-white/35 hover:text-red-400 hover:border-red-500/30"
                            }`}
                            title={
                              isDeleteConfirm ? t("한 번 더 눌러 삭제") : t("삭제")
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onLoad(entry)}
                            className="flex items-center gap-1 bg-violet-500/20 border border-violet-500/30 text-violet-300 hover:text-violet-100 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors"
                          >
                            <Play className="w-3 h-3" />
                            {t("불러오기")}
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
              <div className="px-4 py-3 bg-pink-500/5 border-b border-white/5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-pink-400" />
                    <p className="text-pink-400/70 text-[11px] font-bold">
                      {t("채보 저장 시 자동으로 전체 공개됩니다 (베타)")}
                    </p>
                  </div>
                  <button
                    onClick={fetchCommunity}
                    disabled={communityLoading}
                    className="p-1.5 rounded-lg text-white/30 hover:text-pink-300 transition-colors disabled:opacity-40"
                    title={t("새로고침")}
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${communityLoading ? "animate-spin" : ""}`}
                    />
                  </button>
                </div>
              </div>

              {communityLoading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Loader2 className="w-8 h-8 text-pink-400/40 animate-spin" />
                  <p className="text-white/30 text-xs">{t("채보 불러오는 중...")}</p>
                </div>
              ) : communityError ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Globe className="w-8 h-8 text-white/10" />
                  <p className="text-white/30 text-xs">{communityError}</p>
                  <button
                    onClick={fetchCommunity}
                    className="text-pink-400/60 text-xs border border-pink-400/20 px-3 py-1.5 rounded-lg hover:bg-pink-400/10 transition-colors"
                  >
                    {t("다시 시도")}
                  </button>
                </div>
              ) : communityCharts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3">
                  <Globe className="w-10 h-10 text-white/10" />
                  <p className="text-white/30 text-sm">
                    {t("공개된 채보가 없습니다")}
                  </p>
                  <p className="text-white/15 text-xs">
                    {t("내 채보에서 ↑ 버튼으로 첫 번째로 공개해보세요!")}
                  </p>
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
                            src={ytThumbUrl(chart.videoId) ?? ""}
                            alt={chart.title}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display =
                                "none";
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Music className="w-4 h-4 text-white/20" />
                          </div>
                        )}
                        <div className="absolute bottom-0.5 left-0.5">
                          <Globe className="w-2.5 h-2.5 text-pink-300 drop-shadow" />
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-white text-sm font-bold truncate">
                          {chart.title}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] text-white/35">
                          <span>{chart.artist}</span>
                          <span>·</span>
                          <span>{chart.bpm} BPM</span>
                          {chart.noteCount > 0 && (
                            <>
                              <span>·</span>
                              <span>{t("{n}노트", { n: chart.noteCount })}</span>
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
                          className="flex items-center gap-1 bg-pink-500/20 border border-pink-500/30 text-pink-300 hover:text-pink-100 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors"
                        >
                          <Play className="w-3 h-3" />
                          {t("불러오기")}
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
            {t("공유 링크는 채보 데이터를 URL에 포함합니다 · K-pop'in 베타")}
          </p>
        </div>
      </div>
    </div>
  );
}
