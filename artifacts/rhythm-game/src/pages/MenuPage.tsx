import { useState, useEffect, useRef, useMemo } from "react";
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
  ChevronDown,
  Shuffle,
  Zap,
  RefreshCw,

} from "lucide-react";
import { BottomNav, VIEW_META, type MenuView } from "../components/BottomNav";
import { clearPlayOrigin } from "../utils/playOrigin";   // 🚫 메이킹 출신 표시 해제 (2026-11-08)
import { PlaylistView } from "../components/PlaylistView";
import { ComboRankView } from "../components/ComboRankView";
import { VersionChip } from "../components/FullBadge";
import { MakingView } from "../components/MakingView";
import { SocialLinks } from "../components/SocialLinks";
import { setReturnTab, takeReturnTab } from "../utils/returnTab";
import { useGameStore } from "../store/gameStore";
import { useT } from "../i18n";
import { focusVars, getCachedVertical, loadFocusMap, loadThumbFrames, thumbImgClass, useVerticalThumb, ytThumbUrl } from "../utils/thumbFit";
import { getWeekKey } from "../utils/week";
import { difficultyLabel } from "../utils/difficulty";
import type { CSSProperties } from "react";
import { favKeyOf, useConfigStore } from "../store/configStore";
import { extractVideoId } from "../utils/youtube";
import { generateDummyChart } from "../utils/chart";
import { apiUrl, apiFetch } from "../utils/api";
import { PRESET_SONGS } from "../data/presetSongs";
import {
  loadEditorDraft,
  loadChart,
  loadHighScore,
  getSongId,
} from "../utils/storage";
import {
  loadAllFromLibrary,
  fetchChartFromUrl,
  type LibraryEntry,
  type ParsedShareChart,
} from "../utils/chartLibrary";
import {
  getFeaturedPool,
  isAutoRecommendable,
  loadCommunityChartBody,
  primeCommunityChartsCache,
  resetSessionStats,
  type CommunityChartMeta,
} from "../utils/autoNext";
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

/**
 * 🖼️ 썸네일 — **카드 크기는 가로(16:9) 그대로 두고**, 세로(Shorts) 곡이면 **안쪽만 4:5 세로 패널 + 좌우 블러**.
 * (2026-10 사용자 확정: "가로로 긴 원래 사이즈에 내부 섬네일만 4:5로 바꾸고 나머지 블러처리.
 *  카드 자체를 4:5로 키우면 스크롤이 너무 길어진다")
 * · 4:5 패널 = 세로 영상의 70% 를 보여주고, 얼굴 포커스가 '어디를 자를지'를 정한다(CSS 변수 --kp-s/--kp-ty)
 * · 좌우 블러 = 같은 썸네일을 흐려 깔아둔다(같은 URL → 추가 다운로드 0)
 */
function Thumb({
  src,
  alt,
  vertical,
  videoId,
  onError,
  extraClass = "",
  extraStyle,
}: {
  src: string;
  alt: string;
  vertical: boolean;
  videoId?: string | null;
  onError?: () => void;
  extraClass?: string;
  extraStyle?: CSSProperties;
}) {
  const [failed, setFailed] = useState(false);
  const finalSrc =
    failed && videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : src;
  const handleError = () => {
    setFailed(true);
    onError?.();
  };

  if (!vertical) {
    return (
      <img
        src={finalSrc}
        alt={alt}
        onError={handleError}
        loading="lazy"
        className={`absolute inset-0 w-full h-full object-cover ${extraClass}`}
        style={extraStyle}
      />
    );
  }
  return (
    <>
      {/* 좌우 블러 배경 — 카드 전체를 같은 썸네일의 흐린 버전으로 채운다 */}
      <img
        src={finalSrc}
        alt=""
        aria-hidden
        loading="lazy"
        className="absolute inset-0 w-full h-full object-cover scale-125 blur-xl opacity-80"
      />
      {/* 안쪽 4:5 세로 패널(선명) — 얼굴 포커스 크롭 */}
      <div
        className="absolute inset-y-0 left-1/2 -translate-x-1/2 h-full overflow-hidden shadow-[0_0_18px_rgba(0,0,0,0.5)]"
        style={{ aspectRatio: "4/5" }}
      >
        <img
          src={finalSrc}
          alt={alt}
          onError={handleError}
          loading="lazy"
          className={`w-full h-full object-cover transition-transform duration-300 ${thumbImgClass(true, "")} ${extraClass}`}
          style={{ ...focusVars(videoId), ...extraStyle }}
        />
      </div>
    </>
  );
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
  const t = useT();
  /** 🖼️ 세로(Shorts) 썸네일이면 좌우 블러를 잘라내고 꽉 채운다 */
  const vertical = useVerticalThumb(videoId);
  // 📉 카드용 저용량 썸네일(mqdefault 320x180 ≈6KB) — 이전 maxresdefault(1280x720 ≈90KB) 대비 ~90% 절감.
  //    큰 화면(히어로)은 여전히 maxresdefault 를 쓴다. 실패 시 Thumb 내부에서 hqdefault 로 폴백.
  const thumb = ytThumbUrl(videoId);

  return (
    <div
      className="song-card group relative rounded-2xl overflow-hidden cursor-pointer border border-white/8 hover:border-white/20 transition-all duration-200"
      style={{ aspectRatio: "16/9", background: "#1c0f26" }}
      onClick={onClick}
    >
      {thumb ? (
        <Thumb
          src={thumb}
          alt={title}
          vertical={vertical}
          videoId={videoId}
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
        style={{
          background: `${color}18`,
          boxShadow: `inset 0 0 0 2px ${color}44`,
        }}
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
            <p className="text-white font-black text-sm sm:text-base leading-tight truncate drop-shadow-lg">
              {title}
            </p>
            <p className="text-white/55 text-xs mt-0.5 truncate">
              {artist} · {bpm} BPM
              {noteCount != null && ` · ${t("{n}노트", { n: noteCount })}`}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {hasChart && !isHandmade && (
              <span
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                style={{
                  background: `${color}30`,
                  color,
                  border: `1px solid ${color}55`,
                }}
              >
                {t("채보 있음")}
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
          style={{
            background: `${color}33`,
            border: `2px solid ${color}88`,
            boxShadow: `0 0 24px ${color}55`,
          }}
        >
          <Play className="w-5 h-5 text-white ml-0.5" fill="white" />
        </div>
      </div>

      {onEdit && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          className="absolute top-2.5 right-2.5 opacity-100 transition-opacity w-8 h-8 rounded-lg bg-black/60 backdrop-blur-sm border border-white/25 flex items-center justify-center text-white/80 hover:text-white hover:bg-black/80"
          title={t("에디터로 열기")}
          style={{ touchAction: "manipulation" }}
          data-testid="btn-card-edit"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

interface CommunityChart extends CommunityChartMeta {}

export default function MenuPage() {
  const t = useT();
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
  const [communityTopCharts, setCommunityTopCharts] = useState<
    CommunityChart[]
  >([]);
  const [loadingTop, setLoadingTop] = useState(false);
  const [allCommunityCharts, setAllCommunityCharts] = useState<
    CommunityChart[]
  >([]);
  const [loadingAll, setLoadingAll] = useState(false);
  const [communityError, setCommunityError] = useState(false);
  // 하단 네비(홈/플레이리스트/랭킹) + 기존 서브뷰를 한 타입으로 관리한다
  // 🔙 돌아갈 탭 복원 — 플레이/에디터에서 뒤로 나올 때 "들어왔던 탭"으로 (2026-10-30 종호님 요청)
  const [viewMode, setViewMode] = useState<MenuView>(
    () => (takeReturnTab() as MenuView | null) ?? "home",
  );
  const [randomSeed, setRandomSeed] = useState(() => Math.random());
  /** URL·에디터 입력 카드는 기본 접힘 — 랜덤 추천/커뮤니티가 메인 동선이다 */
  const [showInput, setShowInput] = useState(false);
  /** 목록 로딩이 한 번이라도 끝났는지 — 입력 카드 자동 펼침 판단용 */
  const [chartsLoaded, setChartsLoaded] = useState(false);
  const fetchRef = useRef(false);
  const urlInputRef = useRef<HTMLInputElement>(null);
  /** '곡 추가' 숏컷이 스크롤할 대상 섹션 */
  const manualSectionRef = useRef<HTMLElement | null>(null);

  /**
   * 헤더 우측 상단 '+ 곡 추가' 숏컷 → **바로 에디터 페이지로 전환**한다(사용자 요청: 스크롤/포커스가 아니라 페이지 전환).
   * ⚠️ 2026-10-25: 이 숏컷 버튼은 **하단 '메이킹' 탭으로 승격**됐다(사용자 확정). 함수는 메이킹 탭의 '② 메이킹' 동선으로 재사용한다.
   * - 입력칸에 값이 있으면 그 영상으로 에디터 진입(`handleSubmit("editor")`와 동일 경로)
   * - 비어 있으면 마지막 에디터 초안(editor_draft)을 불러와 이어서 작업
   * - 잘못된 입력이면 카드를 펼쳐 에러를 보여준다(엉뚱한 페이지로 보내지 않음)
   */
  const handleQuickAdd = () => {
    if (urlInput.trim() && inputMode === "unknown") {
      setShowInput(true);
      setError(t("유효한 YouTube URL을 입력해주세요."));
      return;
    }
    handleSubmit("editor");
  };

  const tryPasteFromClipboard = async (onlyIfEmpty = true) => {
    try {
      const text = await navigator.clipboard.readText();
      const trimmed = text?.trim();
      if (!trimmed) return;
      if (onlyIfEmpty && urlInput.trim()) return;
      if (trimmed === urlInput.trim()) return;
      const isYt = !!extractVideoId(trimmed);
      const isUrl =
        trimmed.startsWith("http://") || trimmed.startsWith("https://");
      if (isYt || isUrl) {
        setUrlInput(trimmed);
        setError("");
        setClipboardPasted(true);
        setShowInput(true); // 주소가 감지되면 접힌 입력 카드를 자동으로 펼친다
        setTimeout(() => setClipboardPasted(false), 2500);
      }
    } catch {}
  };

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        tryPasteFromClipboard(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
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
      // 추천 직후 홈으로 돌아왔을 때 카드 수치가 바로 반영되도록 HTTP 캐시를 쓰지 않는다
      fetch(apiUrl("/charts/top"), { cache: "no-store" }).then((r) => r.json()),
      fetch(apiUrl("/charts"), { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([top, all]) => {
        setCommunityTopCharts(Array.isArray(top) ? top : []);
        setAllCommunityCharts(Array.isArray(all) ? all : []);
        // ⚡ 결과 화면의 '다음 곡 고르기'가 같은 목록을 다시 받아오지 않도록 캐시에 심는다
        if (Array.isArray(all)) primeCommunityChartsCache(all as CommunityChartMeta[]);
      })
      .catch(() => {
        setCommunityError(true);
      })
      .finally(() => {
        setLoadingTop(false);
        setLoadingAll(false);
        setChartsLoaded(true);
      });
  }, []);

  // 접힌 입력 카드는 다음 경우에 자동으로 펼친다:
  //  · 커뮤니티 채보가 하나도 없음(직접 입력이 유일한 진입점)
  //  · 입력/로딩 오류가 발생(오류 문구가 패널 안에 있어서 안 보이면 안 됨)
  // ⚠️ chartsLoaded 가드가 없으면 첫 렌더(아직 목록을 못 받은 상태)에서 매번 펼쳐진다.
  useEffect(() => {
    if (error) {
      setShowInput(true);
      return;
    }
    if (chartsLoaded && !communityError && allCommunityCharts.length === 0) {
      setShowInput(true);
    }
  }, [chartsLoaded, error, communityError, allCommunityCharts.length]);

  const fetchVideoTitle = async (videoId: string): Promise<string | null> => {
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
      );
      if (!res.ok) return null;
      const data = await res.json();
      return data.title ?? null;
    } catch {
      return null;
    }
  };

  const parsedBpm = Math.max(40, Math.min(300, parseInt(bpmInput) || 120));

  const startGame = async (
    mode: "playing" | "editor",
    opts?: {
      videoId?: string;
      title?: string;
      bpmOverride?: number;
    },
  ) => {
    // 🔙 돌아오면 이 탭으로 (홈·플레이리스트 등 어디서 들어왔든)
    setReturnTab(viewMode);
    setError("");
    resetGame();
    /* 🚫 **메이킹 출신 표시 해제** (2026-11-08 종호님 제보)
       "메이킹 이외의 구간에서 실행한 인게임은 전부 홈하고 동일하기 나와야지?"
       → 메이킹 테스트의 sessionStorage 표시(30분 유지)를 지운다. 홈·플레이리스트·에디터 등
         **모든 비(非)메이킹 시작 경로가 여기(startGame)를 지나므로** 한 곳에서 정리된다.
       (메이킹 '플레이' 는 `?json=...&origin=making` 전체 페이지 이동이라 이 경로를 타지 않는다 ✓) */
    clearPlayOrigin();
    // 홈에서 새로 시작 = 새 세션. 이어하기 누적 콤보/연속 곡 수를 새로 센다.
    resetSessionStats();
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
        setError(t("유효한 YouTube URL을 입력해주세요."));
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
      // URL 없이 진입: 마지막 에디터 초안이 있으면 이어서 작업할 수 있게 불러온다
      const draft = loadEditorDraft();
      if (draft && draft.length > 0) {
        setChart(draft);
      } else if (mode === "playing") {
        setChart(generateDummyChart(120));
      } else {
        setChart(generateDummyChart(60));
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
        setError(
          t("JSON 채보 파일을 불러올 수 없습니다. URL과 CORS 정책을 확인해주세요."),
        );
        return;
      }
      resetGame();
      // 홈에서 새로 시작 = 새 세션. 이어하기 누적 콤보/연속 곡 수를 새로 센다.
      resetSessionStats();
      if (chart.videoId) setVideoId(chart.videoId);
      else setVideoId(null);
      setVideoTitle(chart.title);
      setBpm(chart.bpm);
      setStartOffset(chart.startOffset);
      setChart(chart.notes);
      setSelectedSongId(null);
      setMode(mode);
    } catch {
      setError(t("URL을 불러오는 중 오류가 발생했습니다."));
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

  /** 🎛️ 메이킹 탭 '① 애드송' — 링크로 곡 추가. 홈 입력과 **같은 경로**(opts.videoId)로 시작한다. */
  const addSongFromUrl = (raw: string) => {
    const vid = extractVideoId(raw.trim());
    if (!vid) {
      setError(t("유튜브 링크를 확인해주세요"));
      return;
    }
    setError("");
    setYoutubeUrl(raw.trim());
    setUrlInput(raw.trim());
    setReturnTab("making"); // 애드송으로 들어왔으니 나올 때 메이킹 탭으로
    void startGame("playing", { videoId: vid });
  };

  const startFromCommunityChart = async (chart: CommunityChart) => {
    if (fetchRef.current) return;
    fetchRef.current = true;
    setFetchingTitle(true);
    setError("");
    try {
      // 3순위 로딩(서버 저장본 → shareUrl 파라미터 → shareUrl fetch)은 autoNext.ts로 공유했다.
      // 결과 화면의 '다음 곡 자동 시작'도 같은 순서를 써야 해서 단일 구현으로 유지한다.
      const loaded = await loadCommunityChartBody(chart);
      if (!loaded) {
        setError(t("커뮤니티 채보를 불러올 수 없습니다."));
        return;
      }
      resetGame();
      // 홈에서 새로 시작 = 새 세션. 이어하기 누적 콤보/연속 곡 수를 새로 센다.
      resetSessionStats();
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
      setReturnTab(viewMode);
      setMode("playing");
      apiFetch(`/charts/${chart.id}/play`, { method: "POST" }).catch(() => {});
    } catch {
      setError(t("채보를 불러오는 중 오류가 발생했습니다."));
    } finally {
      setFetchingTitle(false);
      fetchRef.current = false;
    }
  };

  /**
   * ⭐ **즐겨찾기 항목 재생** — 홈 즐겨찾기 카드와 플레이리스트가 **같은 경로**를 쓰게 한다 (2026-12-08 종호님 제보)
   *
   * 🐞 신고: *"같은 곡인데 홈화면 즐겨찾기로 들어가면 패턴이 꼬이거나 미스가 뜨는 버그"*
   *  · 원인: **홈 즐겨찾기 카드만** `startGame("playing",{videoId})` 를 불러, 로컬 저장본이 없으면
   *    `generateDummyChart(180)` = **더미 180노트 채보**로 시작했다(실측: 클릭 시 네트워크 요청 0건).
   *    서버 채보(SSOT)를 안 부르니 패턴이 완전히 다르고 미스가 뜬다.
   *  · 그래서 커뮤니티 곡이면 서버 채보 본문으로 시작한다(`startFromCommunityChart`).
   *    chartId 우선(같은 영상의 5K/7K 구분 — 2026-11-07), 없으면 videoId 로 찾는다.
   *  · 서버 목록에 없는 곡(URL만 담은 곡 등)만 로컬/더미 폴백으로 내려간다.
   */
  const playFavorite = (videoId: string, chartId?: string | null) => {
    /* 🚫 메이킹 출신 표시 해제 (2026-11-08 종호님 제보) — sessionStorage(30분)에 남은 옛 표시를 지운다 */
    clearPlayOrigin();
    useGameStore.getState().setPlayOrigin(null);
    const meta =
      (chartId ? allCommunityCharts.find((c) => c.id === chartId) : undefined) ??
      allCommunityCharts.find((c) => c.videoId === videoId);
    if (meta) void startFromCommunityChart(meta);
    else void startGame("playing", { videoId });
  };

  const startFromLibraryEntry = (
    entry: LibraryEntry,
    mode: "playing" | "editor",
  ) => {
    setReturnTab(viewMode);
    resetGame();
    // 홈에서 새로 시작 = 새 세션. 이어하기 누적 콤보/연속 곡 수를 새로 센다.
    resetSessionStats();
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

  const laneColors = [
    "#ff5fa2",
    "#a855f7",
    "#ff5fa2",
    "#ffffff",
    "#ff5fa2",
    "#a855f7",
    "#ff5fa2",
  ];
  const laneKeys = ["S", "D", "F", "SP", "J", "K", "L"];

  const inputHint =
    inputMode === "json"
      ? t("JSON 채보 파일 URL 감지됨")
      : inputMode === "youtube"
        ? t("YouTube URL 감지됨")
        : inputMode === "unknown"
          ? t("인식할 수 없는 URL")
          : null;

  const inputHintColor =
    inputMode === "json"
      ? "#a855f7"
      : inputMode === "youtube"
        ? "#ff5fa2"
        : "#ef4444";

  // 🆕 최신 채보 3개 (2026-12-18 종호님): 최근 7일 발행분에서 섞어 상단 2개 롱폼(95초+),
  //    하단 1개 쇼폼 고정. 최근 7일 콘텐츠가 없거나 형식 풀이 부족하면 기존 최신순으로 폴백.
  //    '더보기'(viewMode=latest)는 allCommunityCharts 전체 최신순 그대로 — 여기 섞기 적용 안 함.
  //    섞기는 마운트 시 randomSeed 기준이라 새로고침/재방문 때 바뀌고, 같은 화면 안에서는 고정.
  //    발행일 가중치(2026-12-27 종호님): 당일 2.00배에서 등차 감쇄해 6일 뒤 1.00배.
  const latestCharts = useMemo(() => {
    const fallback = allCommunityCharts.slice(0, 3);
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recent = allCommunityCharts.filter((c) => c.publishedAt >= cutoff);
    if (recent.length === 0) return fallback;
    // randomSeed 기반 결정적 셔플 (렌더마다 바뀌지 않게)
    let seed = Math.floor(randomSeed * 4294967296) >>> 0;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // 가중 랜덤 순서: 각 곡에 rand^(1/가중치) 키를 매겨 큰 순으로 뽑는다
    // (가중치에 비례하는 확률로, 중복 없이 순서가 정해지는 표준 방식).
    const kstDay = (ts: number) => Math.floor((ts + 9 * 3600 * 1000) / 86400000);
    const todayKst = kstDay(Date.now());
    const weightOf = (c: CommunityChart) => {
      const age = Math.min(6, Math.max(0, todayKst - kstDay(c.publishedAt)));
      return 2 - age / 6; // 당일 2.00 → 6일 뒤 1.00 등차 감쇄
    };
    const shuffled = (arr: CommunityChart[]): CommunityChart[] =>
      arr
        .map((c) => ({ c, key: Math.pow(Math.max(rand(), 1e-12), 1 / weightOf(c)) }))
        .sort((a, b) => b.key - a.key)
        .map((x) => x.c);
    const songKey = (c: CommunityChart) =>
      c.videoId ?? `${c.artist}::${c.title}`.toLowerCase();
    const picked: (CommunityChart | null)[] = [null, null, null];
    const used = new Set<string>();
    const take = (pool: CommunityChart[], slots: number[]) => {
      for (const c of shuffled(pool)) {
        const slot = slots.find((i) => picked[i] === null);
        if (slot === undefined) break;
        if (used.has(songKey(c))) continue;
        picked[slot] = c;
        used.add(songKey(c));
      }
    };
    take(recent.filter((c) => (c.durationSec ?? 0) >= 95), [0, 1]);
    take(recent.filter((c) => (c.durationSec ?? 0) < 95), [2]);
    // 부족분은 기존 방식(최신순)으로 채운다
    for (const c of allCommunityCharts) {
      const slot = picked.findIndex((p) => p === null);
      if (slot === -1) break;
      if (used.has(songKey(c))) continue;
      picked[slot] = c;
      used.add(songKey(c));
    }
    return picked.filter((c): c is CommunityChart => c !== null);
  }, [allCommunityCharts, randomSeed]);

  // 랜덤 추천은 최상단 히어로 카드다 — 아래 섹션(top/최신)과 겹치지 않게 고르되,
  // 후보가 부족하면(채보 3개 이하) 중복을 감수하고 하나는 반드시 띄운다.
  const randomPick = (() => {
    // 🎹 7키 시범운영: 홈 랜덤 카드에는 7키를 노출하지 않는다(최신/인기 카드는 그대로 노출).
    const eligible = allCommunityCharts.filter(isAutoRecommendable);
    if (eligible.length === 0) return null;
    // ⭐ 피쳐 풀 — 고정 10곡 + 최근 발행 롱폼 5곡 로테이션 (utils/autoNext getFeaturedPool).
    //    겉보기엔 똑같은 랜덤 추천이지만 65% 확률로 이 중에서 나온다 (2026-12-18 종호님).
    //    나머지 35%는 기존 완전 랜덤.
    const featured = getFeaturedPool(eligible);
    if (featured.length > 0 && randomSeed < 0.65) {
      return featured[Math.floor((randomSeed / 0.65) * featured.length) % featured.length];
    }
    const shownIds = new Set([
      ...communityTopCharts.map((c) => c.id),
      ...latestCharts.map((c) => c.id),
    ]);
    const fresh = eligible.filter((c) => !shownIds.has(c.id));
    const pool = fresh.length > 0 ? fresh : eligible;
    return pool[Math.floor(randomSeed * pool.length) % pool.length];
  })();

  const weeklyTopAll = [...allCommunityCharts].sort((a, b) => {
    const week = getWeekKey();
    // 🆕 2026-11-15 스코어링 개편 — 서버 /charts/top 의 compareWeeklyRank 와 **동일 규칙**이어야
    //    홈/더보기 순위가 어긋나지 않는다:
    //      score = 주간추천×5 + 주간플레이×(신곡(7일 이내 발행/수정)이면 2, 아니면 1)
    //    ⚠️ 예전엔 주간추천 → **누적 plays** 였다. 추천이 거의 안 쌓이는 현실에서 누적치가 실질 1순위가 되어
    //       오래된 곡이 계속 유리했다(2026-11-15 종호님 지적) → 주간 플레이로 교체 + 신곡 부스트.
    const score = (c: typeof a) => {
      if (typeof c.weeklyScore === "number") return c.weeklyScore;
      // 서버 점수가 없을 때 폴백 — 서버 charts.ts 와 동일 산정식 (2026-12-20):
      //   좋아요 오늘 10·어제 5·그저께 3·4일째부터 0 (롱폼 ≥95초 2배)
      //   + 주간플레이×0.5×신곡배수(발행 당일 18 → 등차 감소 → 7일째 1, KST 날짜 차이)
      const likeBase = [10, 5, 3].reduce(
        (sum, w, i) => sum + (c.recentLikes?.[i] ?? 0) * w,
        0,
      );
      const likeScore = likeBase * ((c.durationSec ?? 0) >= 95 ? 2 : 1);
      const kstDate = (ts: number) =>
        new Date(ts + 9 * 3600 * 1000).toISOString().slice(0, 10);
      const age = c.publishedAt
        ? Math.round(
            (Date.parse(kstDate(Date.now())) - Date.parse(kstDate(c.publishedAt))) /
              (24 * 3600 * 1000),
          )
        : -1;
      // 📉 실효 나이 = 실제 나이 + 누적 차감일 (자정 직전 1위 +2·2위 +1, 매일 누적)
      const effectiveAge = age + (c.boostPenaltyDays ?? 0);
      const mult =
        age >= 0 && effectiveAge < 7 ? 18 - (17 / 7) * effectiveAge : 1;
      return likeScore + (c.weeklyPlays?.[week] ?? 0) * 0.5 * mult;
    };
    const sa = score(a);
    const sb = score(b);
    if (sb !== sa) return sb - sa;
    const aLikes = a.weeklyLikes?.[week] ?? 0;
    const bLikes = b.weeklyLikes?.[week] ?? 0;
    if (bLikes !== aLikes) return bLikes - aLikes;
    const aPlays = a.weeklyPlays?.[week] ?? 0;
    const bPlays = b.weeklyPlays?.[week] ?? 0;
    if (bPlays !== aPlays) return bPlays - aPlays;
    return (b.updatedAt ?? b.publishedAt) - (a.updatedAt ?? a.publishedAt);
  });

  /** 🖼️ 세로(Shorts) 썸네일 판정 결과 집합 — 카드가 블러 여백 없이 꽉 차게 */
  const [verticalSet, setVerticalSet] = useState<Set<string>>(new Set());
  const randomPickVideoId = randomPick?.videoId ?? null;
  useEffect(() => {
    let alive = true;
    void (async () => {
      // 🎯 곡별 크롭값(발행 시점 계산: 배율·얼굴 세로기준)을 먼저 읽는다 → 있으면 캔버스 검출 생략
      await loadFocusMap();
      await loadThumbFrames(); // 🖼️ 프레임 교체(뒤통수 포스터 구제) — 실패해도 무시
      if (!alive) return;
      const ids = new Set<string>();
      for (const c of allCommunityCharts) if (c.videoId) ids.add(c.videoId);
      for (const e of libraryEntries) if (e.videoId) ids.add(e.videoId);
      for (const f of favorites) {
        const v = f.videoId ?? extractVideoId(f.url);
        if (v) ids.add(v);
      }
      if (randomPickVideoId) ids.add(randomPickVideoId);
      if (ids.size === 0) return;
      // ⚠️ 2026-12-15: 서버 맵(thumb-focus.json)에 없는 신규 곡은 캔버스 추정으로 판정하지 않는다.
      //    엣지에너지 휴리스틱이 가로 영상(BE ORIGINAL Attention, 가운데 선명·좌우 단색 배경)을
      //    세로로 오판해 카드가 세로 크롭으로 나왔다. useVerticalThumb 와 동일하게 가로(16:9) 디폴트.
      //    진짜 세로 영상은 발행 시 thumb-focus.json 에 s>2.0 으로 들어와 세로 처리를 받는다.
      if (!alive) return;
      setVerticalSet(new Set([...ids].filter((id) => getCachedVertical(id) === true)));
    })();
    return () => {
      alive = false;
    };
  }, [allCommunityCharts, libraryEntries, favorites, randomPickVideoId]);

  /** 즐겨찾기 항목의 제목·아티스트를 서버 목록에서 채운다(설정 모달에서 URL만으로 추가한 항목 대비) */
  const favoriteMeta = (videoId: string | null, chartId?: string | null) =>
    (chartId ? allCommunityCharts.find((c) => c.id === chartId) : undefined) ??
    (videoId ? allCommunityCharts.find((c) => c.videoId === videoId) ?? null : null);

  const renderCommunityCard = (
    chart: CommunityChart,
    idx?: number,
    showMedal = false,
  ) => {
    const week = getWeekKey();
    const weekLikes = chart.weeklyLikes?.[week] ?? 0;
    const totalPlays = chart.plays ?? 0;
    const medals = ["🥇", "🥈", "🥉"];
    const vertical = chart.videoId ? verticalSet.has(chart.videoId) : false;
    return (
      <div
        key={chart.id}
        className="relative rounded-2xl overflow-hidden cursor-pointer border border-white/8 hover:border-yellow-400/30 transition-all duration-200 group"
        style={{ background: "#1c0f26", aspectRatio: "16/9" }}
        onClick={() => startFromCommunityChart(chart)}
      >
        {chart.videoId ? (
          <Thumb
            src={ytThumbUrl(chart.videoId) ?? ""}
            alt={chart.title}
            vertical={vertical}
            videoId={chart.videoId}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Music className="w-10 h-10 text-white/10" />
          </div>
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to top, rgba(5,5,16,0.97) 0%, rgba(5,5,16,0.55) 50%, rgba(5,5,16,0.1) 100%)",
          }}
        />
        {showMedal && idx !== undefined && medals[idx] && (
          <div className="absolute top-2.5 left-2.5 text-base leading-none">
            {medals[idx]}
          </div>
        )}
        <div className="absolute bottom-0 left-0 right-0 p-2.5">
          <p className="text-white text-xs font-bold leading-snug truncate">
            {chart.title}
          </p>
          <p className="text-white/40 text-[10px] truncate">{chart.artist}</p>
          <div className="flex flex-nowrap items-center gap-1.5 mt-1 overflow-hidden whitespace-nowrap">
            <span
              data-testid="keymode-badge"
              className="shrink-0 whitespace-nowrap text-[9px] font-black px-1 py-0.5 rounded"
              style={
                chart.keyMode === 7
                  ? { background: "rgba(34,211,238,0.22)", color: "#a5f3fc", border: "1px solid rgba(34,211,238,0.45)" }
                  : { background: "rgba(255,95,162,0.15)", color: "#ff5fa2" }
              }
            >
              {chart.keyMode}K
            </span>
            <VersionChip durationSec={chart.durationSec} />
            {/* 좁은 3열 카드 — 소수점은 버리고 한 줄 고정(2026-11-09 줄바꿈 정정) */}
            <span className="shrink-0 text-white/30 text-[9.5px]">BPM {Math.round(chart.bpm ?? 0)}</span>
            {difficultyLabel(chart) && (
              <span className="shrink-0 text-white/35 text-[9.5px]" data-testid="difficulty-label">
                {t(difficultyLabel(chart)!)}
              </span>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <div className="flex items-center gap-0.5 text-white/30 text-[9.5px]">
                <Play className="w-2.5 h-2.5" />
                {totalPlays.toLocaleString()}
              </div>
              <div className="flex items-center gap-0.5 text-yellow-400 text-[9.5px] font-bold">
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
    <div className="page-scrollable kp-glitter bg-[#150a1e] flex flex-col items-center relative">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {[...Array(14)].map((_, i) => (
          <div
            key={i}
            className="absolute w-px bg-gradient-to-b from-transparent via-pink-500/10 to-transparent"
            style={{ left: `${(i + 1) * 7}%`, top: 0, bottom: 0 }}
          />
        ))}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(255,95,162,0.14),transparent)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_40%_at_88%_8%,rgba(185,140,255,0.12),transparent)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_50%_35%_at_8%_62%,rgba(255,215,154,0.06),transparent)]" />
      </div>

      {viewMode !== "home" ? (
        <div className="relative z-10 w-full max-w-4xl px-4 py-5 pb-24 flex flex-col gap-4">
          <div className="flex items-center gap-3 pb-2 border-b border-white/8">
            <button
              onClick={() => setViewMode("home")}
              className="flex items-center justify-center w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-white/50 hover:text-white hover:bg-white/8 transition-all shrink-0"
              style={{ touchAction: "manipulation" }}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              {(() => {
                const meta = VIEW_META[viewMode];
                const Icon = meta.Icon;
                return <Icon className={`w-4 h-4 shrink-0 ${meta.color}`} />;
              })()}
              <h2 className="text-sm font-black tracking-widest text-white">
                {t(VIEW_META[viewMode].label)}
              </h2>
              {viewMode === "weekly-top" && (
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full ml-1"
                  style={{
                    background: "rgba(250,188,36,0.15)",
                    color: "#fbbf24",
                    border: "1px solid rgba(250,188,36,0.35)",
                  }}
                >
                  WEEKLY
                </span>
              )}
            </div>
            <span className="ml-auto text-white/20 text-[10px] shrink-0">
              {viewMode === "weekly-top"
                ? t("{n}개", { n: weeklyTopAll.length })
                : viewMode === "my-charts"
                  ? t("{n}개", { n: libraryEntries.length })
                  : viewMode === "playlist"
                    ? t("{n}개", { n: favorites.length })
                    : viewMode === "combo-top"
                      ? t("이번 주")
                      : t("{n}개", { n: allCommunityCharts.length })}
            </span>
            {/* 🔄 랭킹 새로고침 — 헤더 최우측('이번 주' 옆), 톤다운 (2026-12-09 종호님). 뷰는 이벤트로 다시 불러온다 */}
            {viewMode === "combo-top" && (
              <button
                onClick={() => window.dispatchEvent(new CustomEvent("kpopin:refresh-ranking"))}
                aria-label={t("새로고침")}
                data-testid="combo-rank-refresh"
                className="shrink-0 inline-flex items-center justify-center w-6 h-6 text-white/30 hover:text-white/70 transition-colors"
                style={{ touchAction: "manipulation" }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
            {/* 🔗 공식 SNS — 안쪽 페이지 헤더 우측 끝 (2026-12-09 종호님) */}
            <SocialLinks size="sm" className="shrink-0" />
          </div>

          {viewMode === "playlist" ? (
            /* 🎧 플레이리스트 탭 — 최근 5 + 더보기 뎁스 · 인기 아티스트 · 검색 (2026-10-24) */
            <PlaylistView
              charts={allCommunityCharts}
              verticalSet={verticalSet}
              Thumb={Thumb}
              onPlay={(videoId, chartId) => playFavorite(videoId, chartId)}
            />
          ) : viewMode === "combo-top" ? (
            /* 🏆 콤보 랭킹 탭 — 세션 최고 콤보 탑10 (2026-10-24) */
            <ComboRankView />
          ) : viewMode === "making" ? (
            /* 🎛️ 메이킹 탭 — 애드송·메이킹 + 🗂️ 채보 리스트 (2026-10-30: 로컬 에딩 목록 제거) */
            <MakingView
              onAddSong={addSongFromUrl}
              onMakeNew={handleQuickAdd}
            />
          ) : viewMode === "my-charts" ? (
            libraryEntries.length === 0 ? (
              <div className="text-center py-12 text-white/20 text-sm">
                {t("아직 만든 채보가 없습니다")}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {libraryEntries.map((entry) => (
                  <SongCard
                    key={entry.id}
                    videoId={entry.videoId}
                    title={entry.title || t("제목 없음")}
                    artist={entry.artist || "Unknown"}
                    bpm={entry.bpm}
                    color="#a855f7"
                    highScore={
                      entry.videoId
                        ? loadHighScore(getSongId(entry.videoId))
                        : 0
                    }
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
              {t("불러오는 중...")}
            </div>
          ) : (viewMode === "weekly-top" ? weeklyTopAll : allCommunityCharts)
              .length === 0 ? (
            <div className="text-center py-12 text-white/20 text-sm">
              {t("아직 공개된 채보가 없습니다")}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(viewMode === "weekly-top"
                ? weeklyTopAll
                : allCommunityCharts
              ).map((chart, idx) =>
                renderCommunityCard(chart, idx, viewMode === "weekly-top"),
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="relative z-10 w-full max-w-4xl px-4 py-5 pb-24 flex flex-col gap-6">
          <header className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center"
                style={{
                  background: "linear-gradient(135deg, #ff5fa222, #a855f722)",
                  border: "1px solid rgba(255,95,162,0.2)",
                }}
              >
                <Music className="w-4 h-4 text-pink-400" />
              </div>
              <div>
                <h1 className="kp-wordmark text-2xl leading-none">
                  K-pop'in
                </h1>
                <p className="text-white/25 text-[10px] tracking-widest uppercase leading-none mt-0.5">
                  Where K-pop is Poppin'!
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {/* 🔗 공식 SNS — 홈 헤더 우측 (2026-12-09 종호님) */}
              <SocialLinks size="md" />

              <button
                onClick={() => setShowSettings(true)}
                aria-label={t("설정")}
                className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/35 hover:text-white hover:bg-white/8 transition-all"
                style={{ touchAction: "manipulation" }}
                data-testid="settings-button"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </header>

          {randomPick ? (
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Shuffle className="w-3.5 h-3.5 text-pink-400" />
                <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">
                  {t("랜덤 추천")}
                </h2>
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                  style={{
                    background: "rgba(236,72,153,0.15)",
                    color: "#f472b6",
                    border: "1px solid rgba(236,72,153,0.35)",
                  }}
                >
                  RANDOM
                </span>
                <button
                  onClick={() => setRandomSeed(Math.random())}
                  className="ml-auto flex items-center gap-1 text-white/30 hover:text-pink-400 text-[10px] transition-colors"
                  style={{ touchAction: "manipulation" }}
                  title={t("다른 곡 추천")}
                >
                  <Shuffle className="w-3 h-3" />
                  {t("다른 곡")}
                </button>
              </div>

              <div
                className="relative rounded-2xl overflow-hidden cursor-pointer kp-photocard kp-sheen transition-all duration-200 group"
                onClick={() => startFromCommunityChart(randomPick)}
                data-testid="random-hero"
              >
                <div className="relative w-full" style={{ aspectRatio: "16/9" }}>
                  {randomPick.videoId ? (
                    <Thumb
                      src={ytThumbUrl(randomPick.videoId, "max") ?? ""}
                      alt={randomPick.title}
                      vertical={verticalSet.has(randomPick.videoId)}
                      videoId={randomPick.videoId}
                      extraStyle={{ filter: "brightness(0.55)" }}
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Music className="w-10 h-10 text-white/10" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#150a1e] via-[#150a1e]/45 to-transparent" />

                  <div className="absolute inset-0 flex items-center justify-center">
                    <div
                      className="w-14 h-14 rounded-full flex items-center justify-center backdrop-blur-sm transition-transform duration-200 group-hover:scale-110"
                      style={{
                        background: "rgba(236,72,153,0.28)",
                        border: "2px solid rgba(236,72,153,0.65)",
                        boxShadow: "0 0 30px rgba(236,72,153,0.35)",
                      }}
                    >
                      <Play className="w-6 h-6 text-white ml-0.5" fill="white" />
                    </div>
                  </div>

                  <div className="absolute bottom-0 left-0 right-0 p-3.5">
                    <p className="text-white font-black text-base leading-tight truncate">
                      {randomPick.title}
                    </p>
                    <p className="text-white/50 text-[11px] truncate mt-0.5">
                      {randomPick.artist}
                    </p>
                    <div className="flex flex-nowrap items-center gap-2 mt-1.5 whitespace-nowrap overflow-hidden">
                      <span
                        className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                        style={{
                          background: "rgba(255,95,162,0.12)",
                          color: "#ff5fa2",
                          border: "1px solid rgba(255,95,162,0.25)",
                        }}
                      >
                        {randomPick.keyMode}K
                      </span>
                      <VersionChip durationSec={randomPick.durationSec} />
                      <span className="text-white/35 text-[10px]">
                        BPM {randomPick.bpm}
                      </span>
                      <span className="text-white/35 text-[10px]">
                        · {t("{n}노트", { n: randomPick.noteCount })}
                      </span>
                      {difficultyLabel(randomPick) && (
                        <span className="text-white/35 text-[10px]" data-testid="difficulty-label">
                          · {t(difficultyLabel(randomPick)!)}
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-1 text-yellow-400 text-[10px] font-bold">
                        <ThumbsUp className="w-2.5 h-2.5" />
                        {randomPick.weeklyLikes?.[getWeekKey()] ?? 0}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-white/25 text-[10px] mt-2 flex items-center gap-1">
                <Zap className="w-3 h-3 text-pink-400/70" />
                {t("결과 화면에서 다음 곡도 자동으로 이어집니다")}
              </p>
            </section>
          ) : chartsLoaded && !communityError && allCommunityCharts.length === 0 ? (
            <section>
              <div className="rounded-2xl border border-white/10 bg-white/3 p-5 text-center">
                <Music className="w-7 h-7 text-white/15 mx-auto mb-2" />
                <p className="text-white/40 text-xs">{t("아직 공개된 채보가 없어요")}</p>
                <button
                  onClick={() => setShowInput(true)}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-500/20 to-violet-500/20 border border-white/10 text-white/80 font-bold text-xs"
                  style={{ touchAction: "manipulation" }}
                >
                  <Link className="w-3.5 h-3.5" />
                  {t("YouTube 주소로 시작")}
                </button>
              </div>
            </section>
          ) : null}

          {favorites.length > 0 && (
            <section data-testid="home-favorites">
              <div className="flex items-center gap-2 mb-3">
                <Star className="w-3.5 h-3.5 text-yellow-400" />
                <h2 className="text-white/50 text-xs font-bold tracking-widest uppercase">
                  {t("즐겨찾기")}
                </h2>
                <button
                  onClick={() => setViewMode("playlist")}
                  className="ml-auto flex items-center gap-0.5 text-white/30 hover:text-yellow-400 text-[10px] transition-colors"
                  style={{ touchAction: "manipulation" }}
                  data-testid="favorites-see-all"
                >
                  {t("더보기")}
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-4 px-4 snap-x snap-mandatory scrollbar-none">
                {favorites.slice(0, 5).map((f) => {
                  const vid = f.videoId ?? extractVideoId(f.url);
                  if (!vid) return null;
                  const hs = highScores[vid] ?? 0;
                  const meta = favoriteMeta(vid, f.chartId);
                  const label = meta?.title || f.title || vid;
                  return (
                    <button
                      key={favKeyOf(f)}
                      onClick={() => playFavorite(vid, f.chartId)}
                      className="snap-start shrink-0 w-28 rounded-xl overflow-hidden border border-white/8 hover:border-yellow-400/40 transition-all relative group"
                      style={{ aspectRatio: "16/9" }}
                    >
                      <Thumb
                        src={ytThumbUrl(vid) ?? ""}
                        alt={label}
                        vertical={verticalSet.has(vid)}
                        videoId={vid}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                      <div className="absolute bottom-1 left-1.5 right-1.5">
                        <p className="text-white/85 text-[9px] font-bold truncate">{label}</p>
                        <p className="text-white/40 text-[8px] truncate">
                          {meta?.artist || f.artist || ""}
                          {meta && difficultyLabel(meta) && (
                            <span className="text-white/50" data-testid="difficulty-label">
                              {" · "}{t(difficultyLabel(meta)!)}
                            </span>
                          )}
                        </p>
                        {hs > 0 && (
                          <p className="text-yellow-400 text-[8px] font-bold">
                            {hs.toLocaleString()}
                          </p>
                        )}
                      </div>
                      {meta?.keyMode === 7 && (
                        <span
                          data-testid="keymode-badge"
                          className="absolute top-1.5 left-1.5 rounded px-1 py-px text-[8px] font-black"
                          style={{ background: "rgba(8,145,178,0.88)", color: "#ecfeff" }}
                        >
                          7K
                        </span>
                      )}
                      <Star className="absolute top-1.5 right-1.5 w-2.5 h-2.5 text-yellow-400 opacity-70" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 🗑 '내가 만든 채보(HANDMADE)' 섹션 삭제 — 2026-11-08 종호님: *"홈에서 마이차트 핸드메이드
              카드는 삭제해주고"*. (채보는 하단 '내가 만든 채보' 탭에서 그대로 볼 수 있다) */}

          <section>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-pink-400" />
                <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">
                  {t("최신 채보")}
                </h2>
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                  style={{
                    background: "rgba(255,95,162,0.1)",
                    color: "#ff5fa2",
                    border: "1px solid rgba(255,95,162,0.25)",
                  }}
                >
                  NEW
                </span>
              </div>
              {!loadingAll &&
                !communityError &&
                allCommunityCharts.length > 3 && (
                  <button
                    onClick={() => setViewMode("latest")}
                    className="flex items-center gap-1 text-white/30 hover:text-pink-400 text-[10px] transition-colors"
                    style={{ touchAction: "manipulation" }}
                  >
                    {t("더보기")}
                    <ChevronRight className="w-3 h-3" />
                  </button>
                )}
            </div>

            {loadingAll ? (
              <div className="flex items-center gap-2 text-white/30 text-xs py-4">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t("불러오는 중...")}
              </div>
            ) : communityError ? (
              <p className="text-white/20 text-xs py-3">
                {t("서버에 연결할 수 없습니다")}
              </p>
            ) : latestCharts.length === 0 ? (
              <p className="text-white/20 text-xs py-3">
                {t("아직 등록된 채보가 없습니다 — 에디터에서 첫 번째를 만들어보세요!")}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {latestCharts.map((chart, idx) =>
                  renderCommunityCard(chart, idx, false),
                )}
              </div>
            )}
          </section>

          {/* 랭킹 — 랜덤 추천이 메인 동선이 되면서 아래로 내렸다 */}
          <section data-testid="weekly-ranking">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-3.5 h-3.5 text-yellow-400" />
                <h2 className="text-white/70 text-xs font-bold tracking-widest uppercase">
                  {t("주간 랭킹")}
                </h2>
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                  style={{
                    background: "rgba(250,188,36,0.15)",
                    color: "#fbbf24",
                    border: "1px solid rgba(250,188,36,0.35)",
                  }}
                >
                  WEEKLY
                </span>
              </div>
              {!loadingTop &&
                !communityError &&
                allCommunityCharts.length > 3 && (
                  <button
                    onClick={() => setViewMode("weekly-top")}
                    className="flex items-center gap-1 text-white/30 hover:text-yellow-400 text-[10px] transition-colors"
                    style={{ touchAction: "manipulation" }}
                  >
                    {t("더보기")}
                    <ChevronRight className="w-3 h-3" />
                  </button>
                )}
            </div>

            {loadingTop ? (
              <div className="flex items-center gap-2 text-white/30 text-xs py-4">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t("불러오는 중...")}
              </div>
            ) : communityError ? (
              <p className="text-white/20 text-xs py-3">
                {t("서버에 연결할 수 없습니다")}
              </p>
            ) : communityTopCharts.length === 0 ? (
              <p className="text-white/20 text-xs py-3">
                {t("아직 추천된 채보가 없습니다 — 먼저 채보를 공유해보세요!")}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {communityTopCharts.map((chart, idx) =>
                  renderCommunityCard(chart, idx, true),
                )}
              </div>
            )}
          </section>

          {/* 직접 만들기(YouTube/JSON URL + 에디터) — 파워유저용이라 기본 접힘 */}
          <section data-testid="manual-input" ref={manualSectionRef}>
            <button
              onClick={() => setShowInput((v) => !v)}
              className="w-full flex items-center gap-2 px-3.5 py-3 rounded-2xl bg-white/3 border border-white/8 hover:border-white/15 transition-all"
              style={{ touchAction: "manipulation" }}
              data-testid="manual-input-toggle"
            >
              <Link className="w-3.5 h-3.5 text-pink-400/80" />
              <span className="text-white/60 text-xs font-bold tracking-widest">
                {t("직접 만들기")}
              </span>
              <span className="hidden sm:inline text-white/25 text-[10px]">
                {t("YouTube · Shorts · JSON 채보 · 에디터")}
              </span>
              {showInput ? (
                <ChevronDown className="w-4 h-4 text-white/30 ml-auto shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-white/30 ml-auto shrink-0" />
              )}
            </button>

            {showInput && (
              <div
                className={`mt-3 w-full rounded-2xl border transition-all duration-200 overflow-hidden ${
                  urlFocused
                    ? inputMode === "json"
                      ? "border-violet-400/50 shadow-[0_0_30px_rgba(168,85,247,0.15)]"
                      : "border-pink-400/50 shadow-[0_0_30px_rgba(255,95,162,0.15)]"
                    : "border-white/10"
                }`}
                style={{
                  background: "rgba(10,10,30,0.8)",
                  backdropFilter: "blur(12px)",
                }}
              >
                <div className="px-4 pt-4 pb-3">
                  <div className="flex items-center gap-2 mb-2">
                    {inputMode === "json" ? (
                      <FileJson className="w-3.5 h-3.5 text-violet-400" />
                    ) : (
                      <Link className="w-3.5 h-3.5 text-pink-400" />
                    )}
                    <span
                      className="text-xs font-bold tracking-widest uppercase transition-colors"
                      style={{
                        color:
                          urlFocused && inputHint
                            ? inputHintColor
                            : "rgba(255,95,162,0.7)",
                      }}
                    >
                      {inputHint && urlFocused
                        ? inputHint
                        : t("YouTube · Shorts · JSON 채보 URL")}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <div className="flex-1 relative">
                      <input
                        ref={urlInputRef}
                        type="text"
                        value={urlInput}
                        onChange={(e) => {
                          setUrlInput(e.target.value);
                          setError("");
                          setClipboardPasted(false);
                        }}
                        onFocus={() => {
                          setUrlFocused(true);
                          tryPasteFromClipboard(true);
                        }}
                        onBlur={() => setUrlFocused(false)}
                        onKeyDown={(e) =>
                          e.key === "Enter" && handleSubmit("playing")
                        }
                        placeholder={t("YouTube · Shorts · JSON 채보 URL...")}
                        className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm placeholder-white/15 focus:outline-none focus:border-pink-400/60 transition-colors"
                      />
                      {inputMode !== "empty" && inputMode !== "unknown" && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2">
                          <div
                            className="w-2 h-2 rounded-full animate-pulse"
                            style={{
                              background:
                                inputMode === "json" ? "#a855f7" : "#4ade80",
                            }}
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
                      {t("클립보드에서 자동으로 붙여넣기했습니다")}
                    </p>
                  )}
                  {error && (
                    <p className="text-red-400 text-xs mt-1.5">{error}</p>
                  )}
                  {inputMode === "json" && !error && !clipboardPasted && (
                    <p className="text-violet-400/60 text-[10px] mt-1.5">
                      {t("GitHub Gist, Raw JSON 파일 등 외부 채보 URL을 지원합니다")}
                    </p>
                  )}
                </div>

                <div className="flex border-t border-white/8">
                  <button
                    onClick={() => handleSubmit("playing")}
                    disabled={fetchingTitle}
                    className="flex-1 flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-pink-500/20 to-violet-500/20 hover:from-pink-500/30 hover:to-violet-500/30 text-white font-bold text-sm transition-all disabled:opacity-50"
                    style={{ touchAction: "manipulation" }}
                  >
                    {fetchingTitle ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    {fetchingTitle ? t("불러오는 중...") : t("게임 시작")}
                  </button>
                  <div className="w-px bg-white/8" />
                  <button
                    onClick={() => handleSubmit("editor")}
                    disabled={fetchingTitle}
                    className="flex-1 flex items-center justify-center gap-2 py-3 bg-white/3 hover:bg-white/6 text-violet-300 font-bold text-sm transition-all disabled:opacity-50"
                    style={{ touchAction: "manipulation" }}
                  >
                    <Pencil className="w-4 h-4" />
                    {t("에디터")}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section>
            <div className="bg-white/3 border border-white/8 rounded-2xl p-3.5">
              <p className="text-white/25 text-[10px] font-bold tracking-widest uppercase mb-2.5">
                {t("키 배치")}
              </p>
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
              {t("Perfect ±80ms · Great ±150ms · 콤보 보너스 최대 3× · 채보 공유는 URL 링크로")}
            </p>
          </footer>
        </div>
      )}

      <BottomNav view={viewMode} onChange={setViewMode} />

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentUrl={urlInput || undefined}
        />
      )}
    </div>
  );
}
