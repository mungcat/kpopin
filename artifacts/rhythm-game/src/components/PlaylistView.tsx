import { useEffect, useMemo, useState, type ComponentType } from "react";
import { ArrowLeft, Play, Search, Star, Plus, X, Shuffle, ThumbsUp } from "lucide-react";
import { useT } from "../i18n";
import { setPlayQueue } from "../utils/playQueue";
import { shuffle } from "../utils/autoNext";
import { favKeyOf, isSameFavorite, useConfigStore, type FavoriteItem } from "../store/configStore";
import { makeFavorite, toggleFavorite } from "../utils/favorites";
import { ConfirmDialog } from "./ConfirmDialog";
import { FULL_CHART_SEC } from "./FullBadge";
import { ytThumbUrl } from "../utils/thumbFit";
import { matchArtistName, matchChart, normSearch, searchTokens } from "../utils/search";
import { difficultyLabel, difficultyScore } from "../utils/difficulty";

/**
 * 🎧 플레이리스트 탭 (2026-10-24 신설) — 사용자 확정 사양
 *
 * - 즐겨찾기(내 플레이리스트)가 길어지면 스크롤 부담 → **최근 5개만 보여주고 `더보기` 로 뎁스**,
 *   뎁스에는 **뒤로가기**.
 * - **인기 아티스트** = 이 게임에서 **플레이+추천 합계가 많은 순**(서버 목록 집계).
 * - **아티스트·곡 검색** → 결과에서 담기/빼기 + 바로 플레이.
 * - 플레이 가능 대상 = 즐겨찾기 곡 + 검색/아티스트에서 담은 곡 **모두**.
 *
 * ⚠️ 썸네일은 MenuPage 의 `Thumb`(4:5 세로 패널 + 좌우 블러)을 prop 으로 받아 그대로 재사용한다
 *    (세로 영상 판정·얼굴 포커스 로직을 중복 구현하지 않기 위함).
 */

/**
 * 🔎 채보 길이(초) — 롱폼/숏폼 자동 분류 기준 (2026-11-07 종호님 확정: **95초 이상 = 롱폼**)
 * ⚠️ 서버 `/api/charts` 의 `durationSec`(마지막 노트 끝) 를 쓴다. 값이 없는(구버전) 행은 분류 불가 →
 *    롱폼/숏폼 필터에서 제외하고 '전체'에서만 보이게 한다(오분류 방지).
 */

/**
 * 🎤 아티스트명 변형 정규화 (2026-12-19 종호님 신고: "예나하고 에스파 아티스트명 중복이있네")
 * DB는 건드리지 않고 표시/그룹핑 단계에서만 같은 아티스트를 합친다.
 *  · 앞의 [릴레이댄스] 같은 대괄호 접두 제거
 *  · 끝의 괄호 병기 제거: 'YENA(최예나)' → YENA, 'CORTIS (코르티스)' → CORTIS
 *    (단 '(G)I-DLE'처럼 앞에 붙은 괄호는 이름의 일부라 유지)
 *  · 영문명 뒤 한글 병기 제거: 'aespa 에스파' → aespa, 'IVE 아이브' → IVE
 *  · 키는 소문자 + 영숫자/한글만 → 'BIGBANG -'와 'BIGBANG'도 합쳐진다
 * 표시명은 가장 곡 많은 표기를 쓴다.
 */
const artistKeyOf = (raw: string): string => {
  let s = (raw || "").trim();
  s = s.replace(/^(\[[^\]]*\]\s*)+/, "");
  s = s.replace(/\s*\([^)]*\)\s*$/, "");
  s = s.replace(/^(.*[A-Za-z0-9])\s+[\uac00-\ud7a3]+$/, "$1");
  return s.toLowerCase().replace(/[^0-9a-z\uac00-\ud7a3]/g, "");
};

export const LONG_FORM_SEC = FULL_CHART_SEC; // = 🏁FULL 기준(95초) — FullBadge.tsx 가 단일 출처

export type KindFilter = "all" | "long" | "short";
export type KmFilter = "all" | "5" | "7";
export type SortKey = "new" | "popular" | "easy" | "hard" | "bpm" | "title";

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "new", label: "최신순" },
  { key: "popular", label: "인기순" },
  // 🎚️ 난이도 = 노트수/플레이시간(초당 밀도) — 2026-12-29 종호님 지시
  { key: "easy", label: "쉬운순" },
  { key: "hard", label: "어려운순" },
  { key: "bpm", label: "BPM 순" },
  { key: "title", label: "제목 순" },
];

const FILTER_STORE_KEY = "kpopin_playlist_filter_v1";

export interface PlaylistChart {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  videoId: string | null;
  keyMode: number;
  noteCount?: number;
  likes?: number;
  plays?: number;
  /** 이번 주 추천수 — 키는 getWeekKey() (`W<주번호>`). 홈 카드와 같은 기준 */
  weeklyLikes?: Record<string, number>;
  /** 채보 길이(초) — 서버가 채보 본문에서 계산해 내려준다(롱폼/숏폼 분류용) */
  durationSec?: number | null;
  /** 난이도 점수·등급(A안 피크 블렌드) — 서버가 노트 배열로 계산해 내려준다 */
  difficultyScore?: number | null;
  difficultyTier?: "쉬움" | "보통" | "어려움" | "아주어려움" | null;
}

interface Props {
  charts: PlaylistChart[];
  verticalSet: Set<string>;
  /** MenuPage 의 Thumb 컴포넌트(재사용) */
  Thumb: ComponentType<{
    src: string;
    alt: string;
    vertical: boolean;
    videoId?: string | null;
  }>;
  /**
   * ⚠️ 2026-11-07: 같은 영상의 5K/7K 처럼 **videoId 가 같은 채보가 둘 이상**일 수 있어
   *    chartId 도 함께 넘긴다(재생 해석은 chartId 우선). 예전처럼 videoId 만 넘기면
   *    7키 카드를 눌러도 5키 본문이 로드된다.
   */
  onPlay: (videoId: string, chartId?: string | null) => void;
}

type Depth =
  | { kind: "root" }
  | { kind: "all" }
  | { kind: "artist"; artist: string; artistKey: string };

const thumbUrl = (vid: string) => ytThumbUrl(vid) ?? "";

export function PlaylistView({ charts, verticalSet, Thumb, onPlay }: Props) {
  const t = useT();
  const { favorites, removeFavorite } = useConfigStore();
  /** 🗨️ 즐겨찾기 해제 확인 팝업 대상 (2026-11-21) — key + 제목(팝업 문구는 공통) */
  const [pendingRemove, setPendingRemove] = useState<{ key: string; title: string } | null>(null);
  const [depth, setDepth] = useState<Depth>({ kind: "root" });
  const [q, setQ] = useState("");

  // ── 🎚️ 카테고리 필터 (2026-11-07 종호님 요청) ───────────────────────────
  //  롱폼/숏폼(길이 자동) · 5키/7키(keyMode) · 정렬. localStorage 로 탭 이동에도 유지한다
  //  (configStore 의 persist/migrate 를 건드리지 않으려고 별도 키를 쓴다 — 마이그레이션 리스크 0).
  const [kind, setKind] = useState<KindFilter>("all");
  const [km, setKm] = useState<KmFilter>("all");
  const [sort, setSort] = useState<SortKey>("new");
  const [limit, setLimit] = useState(20);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FILTER_STORE_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as { kind?: KindFilter; km?: KmFilter; sort?: SortKey };
      if (v.kind) setKind(v.kind);
      if (v.km) setKm(v.km);
      if (v.sort && SORTS.some((x) => x.key === v.sort)) setSort(v.sort);
    } catch {
      /* noop */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(FILTER_STORE_KEY, JSON.stringify({ kind, km, sort }));
    } catch {
      /* noop */
    }
  }, [kind, km, sort]);

  /** 길이 분류 — durationSec 이 없는(구버전) 행은 분류 불가(null) */
  const kindOf = (c: PlaylistChart): "long" | "short" | null =>
    c.durationSec == null ? null : c.durationSec >= LONG_FORM_SEC ? "long" : "short";

  const passes = (c: PlaylistChart) => {
    if (km !== "all" && String(c.keyMode ?? 5) !== km) return false;
    if (kind !== "all" && kindOf(c) !== kind) return false;
    return true;
  };

  /**
   * 📋 목록에는 발행된 전곡을 다 보여준다 (2026-12-19 종호님 긴급 신고:
   * "기존 뮤비로 롱폼 전이시켜서 만든거 발행하면 그게 이전컨텐츠가 지워져버리네?")
   * 예전엔 같은 곡(제목+아티스트+롱/숏) 중복을 숨겨서, 롱폼 전이본을 발행하면
   * 이전 버전이 목록에서 사라져 보였다. 데이터는 있었고 표시만 숨긴 것.
   * 이제 숨기지 않는다 — BiiiG 6개, 기립 5개, Magnetic 5개 버전이 전부 보인다.
   */
  const visibleCharts = charts;

  /** 둘러보기 기준 집합 — 발행 전곡 */
  const baseSet = visibleCharts;

  /**
   * 🔢 개수 표시는 **실제 발행 수**(서버 목록 전체) 기준 (2026-12-19 종호님 신고:
   * "풀송 리스트가 전체 발행된 컨텐츠 개수랑 안맞는거같다")
   * 예전엔 중복 제거본으로 세서 전체 344곡인데 261, 풀송 45곡인데 34로 보였다.
   * 목록도 발행 전곡을 다 보여주므로 필터 개수와 목록 개수가 일치한다.
   */
  const counts = useMemo(() => {
    let long = 0;
    let short = 0;
    let k5 = 0;
    let k7 = 0;
    for (const c of charts) {
      const k = c.durationSec == null ? null : c.durationSec >= LONG_FORM_SEC ? "long" : "short";
      if (k === "long") long++;
      else if (k === "short") short++;
      if ((c.keyMode ?? 5) === 5) k5++;
      else k7++;
    }
    return { all: charts.length, long, short, k5, k7 };
  }, [charts]);

  /** 필터+정렬 적용 목록 */
  const browse = useMemo(() => {
    const arr = baseSet.filter(passes).slice();
    if (sort === "popular")
      arr.sort((a, b) => (b.plays ?? 0) + (b.likes ?? 0) - ((a.plays ?? 0) + (a.likes ?? 0)));
    else if (sort === "easy" || sort === "hard") {
      // 난이도 점수 없는 곡은 어느 방향이든 뒤로
      const dir = sort === "easy" ? 1 : -1;
      arr.sort((a, b) => {
        const da = difficultyScore(a);
        const db = difficultyScore(b);
        if (da == null && db == null) return 0;
        if (da == null) return 1;
        if (db == null) return -1;
        return (da - db) * dir;
      });
    }
    else if (sort === "bpm") arr.sort((a, b) => (a.bpm ?? 0) - (b.bpm ?? 0));
    else if (sort === "title") arr.sort((a, b) => (a.title || "").localeCompare(b.title || "", "ko"));
    // sort === "new" → 서버가 최신순으로 내려준 순서 유지
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseSet, kind, km, sort]);

  const fmtDur = (s?: number | null) =>
    s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

  /** 서버 목록으로 제목·아티스트·BPM 을 하이드레이트 (설정 모달에서 URL만 담은 항목 대비) */
  const byVideo = useMemo(() => {
    const m = new Map<string, PlaylistChart>();
    for (const c of charts) if (c.videoId) m.set(c.videoId, c);
    return m;
  }, [charts]);

  /**
   * 🎧 내 플레이리스트(담은 곡) 전곡 재생 목록 — 사용자 요청(2026-10-24).
   *  videoId 가 있는 항목만, 담은 순서(최신순) 그대로. 제목/아티스트는 서버 목록 우선.
   */
  const favPlayItems = useMemo(
    () =>
      favorites
        .filter((f) => !!f.videoId)
        .map((f) => {
          const meta = f.videoId ? byVideo.get(f.videoId) : undefined;
          return {
            id: f.chartId || meta?.id || "",
            videoId: f.videoId as string,
            title: meta?.title || f.title || f.videoId || "",
            artist: meta?.artist || f.artist || "",
          };
        }),
    [favorites, byVideo],
  );

  /** 담은 곡을 순서대로 재생 — 첫 곡은 바로, 나머지는 리절트가 큐로 이어 넘긴다 */
  const playFavoritesAll = () => {
    if (favPlayItems.length === 0) return;
    // 🔀 순서는 매번 랜덤 (2026-10-24 사용자 요청 — 담은 순서 고정은 지루하다)
    const items = shuffle(favPlayItems);
    setPlayQueue(t("내 플레이리스트"), items, 1);
    onPlay(items[0].videoId, items[0].id);
  };

  /**
   * 🏆 아티스트 랭킹 — 썸네일 블록, 인기도(플레이+추천 합계) 순 (2026-12-19 종호님 요청:
   * "아티스트 랭킹도 섬네일하고 인기도 블록으로 정렬되고 누르면 플레이 리스트가 나오는 방식")
   * 대표 썸네일 = 그 아티스트에서 가장 인기 있는 곡의 MV. 곡 수는 실제 발행 곡 수.
   */
  const [artistLimit, setArtistLimit] = useState(10);
  const popularArtists = useMemo(() => {
    const agg = new Map<
      string,
      {
        score: number; plays: number; likes: number; count: number;
        topVideoId: string | null; topScore: number;
        names: Map<string, number>;
      }
    >();
    for (const c of charts) {
      const a = (c.artist || "").trim();
      if (!a || a.toLowerCase() === "unknown") continue;
      const key = artistKeyOf(a);
      if (!key) continue;
      const cur =
        agg.get(key) ??
        { score: 0, plays: 0, likes: 0, count: 0, topVideoId: null, topScore: -1, names: new Map() };
      cur.names.set(a, (cur.names.get(a) ?? 0) + 1);
      cur.count++;
      cur.plays += c.plays ?? 0;
      cur.likes += c.likes ?? 0;
      cur.score += (c.plays ?? 0) + (c.likes ?? 0);
      const songScore = (c.plays ?? 0) + (c.likes ?? 0);
      if (c.videoId && songScore > cur.topScore) {
        cur.topScore = songScore;
        cur.topVideoId = c.videoId;
      }
      agg.set(key, cur);
    }
    return [...agg.entries()]
      .sort((x, y) => y[1].score - x[1].score)
      .map(([key, v]) => ({
        key,
        // 표시명 = 가장 곡 많은 표기 (예: 'aespa 에스파' 1곡보다 'aespa' 18곡)
        artist: [...v.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
        score: v.score, plays: v.plays, likes: v.likes, count: v.count, topVideoId: v.topVideoId,
      }));
  }, [charts]);

  /**
   * 🔎 검색 (2026-11-29 종호님 신고로 전면 교체)
   *   · 공백·기호·대소문자·자모(NFD) 무시 + **아티스트 한글↔영문 별칭** 매칭 → utils/search.ts
   *   · 검색어 여러 단어는 AND(순서 무관): "뉴진스 attention" 도 매칭
   *   · ⚠️ **검색에는 카테고리 필터(5K/7K·롱폼/숏폼)를 적용하지 않는다**
   *     (2026-11-29 종호님: *"검색에 필터 없는 게 무슨 차이? 검색은 필터 미적용해도 될 듯"*)
   *     예전엔 필터가 AND 로 걸려서, 검색 중엔 화면에 안 보이는 필터가 '있는 곡'을 숨겼다.
   *     찾고 싶은 곡이 있으면 필터와 무관하게 나와야 한다 — 필터는 '둘러보기'에만 적용.
   */
  const qTokens = useMemo(() => searchTokens(q), [q]);
  const [searchLimit, setSearchLimit] = useState(40);
  useEffect(() => setSearchLimit(40), [q]);
  /** 검색 결과 — 인기순 정렬, 개수는 전체를 보여주고 목록만 더보기로 늘린다(예전엔 40개에서 잘렸다) */
  const searchResults = useMemo(
    () =>
      qTokens.length
        ? visibleCharts
            .filter((c) => matchChart(c, qTokens))
            .slice()
            .sort((a, b) => (b.plays ?? 0) + (b.likes ?? 0) - ((a.plays ?? 0) + (a.likes ?? 0)))
        : [],
    [visibleCharts, qTokens],
  );
  /** 검색어에 걸리는 아티스트 블록 (한글↔영문 별칭 포함) */
  const searchArtists = useMemo(
    () => (qTokens.length ? popularArtists.filter((a) => matchArtistName(a.artist, qTokens)) : []),
    [popularArtists, qTokens],
  );

  /** 🎚️ 카테고리 필터 바 — 종호님 UI 취향: 섹션 제목 바로 아래 **풀폭·고대비(그라디언트)** */
  const FilterBar = () => {
    const seg = (active: boolean) =>
      active
        ? {
            background: "linear-gradient(135deg,#ff5fa2,#a855f7)",
            color: "#fff",
            boxShadow: "0 4px 16px rgba(255,95,162,0.32)",
            border: "1px solid transparent",
          }
        : {
            background: "rgba(255,255,255,0.06)",
            color: "rgba(255,255,255,0.62)",
            border: "1px solid rgba(255,255,255,0.12)",
          };
    const chip = (
      active: boolean,
      label: string,
      n: number,
      onClick: () => void,
      tid: string,
    ) => (
      <button
        onClick={onClick}
        data-testid={tid}
        className="py-2.5 rounded-xl text-[12px] font-black active:scale-[0.98] transition-transform"
        style={{ ...seg(active), touchAction: "manipulation" }}
      >
        {label} <span className="text-[10px] opacity-70">{n}</span>
      </button>
    );
    return (
      <div className="flex flex-col gap-2" data-testid="playlist-filter">
        <div className="grid grid-cols-3 gap-2">
          {chip(kind === "all", t("전체"), counts.all, () => setKind("all"), "filter-kind-all")}
          {chip(kind === "long", t("롱폼"), counts.long, () => setKind("long"), "filter-kind-long")}
          {chip(kind === "short", t("숏폼"), counts.short, () => setKind("short"), "filter-kind-short")}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {chip(km === "all", t("전체"), counts.all, () => setKm("all"), "filter-km-all")}
          {chip(km === "5", "5K", counts.k5, () => setKm("5"), "filter-km-5")}
          {chip(km === "7", "7K", counts.k7, () => setKm("7"), "filter-km-7")}
        </div>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          data-testid="playlist-sort"
          aria-label={t("정렬")}
          className="w-full py-2.5 px-3 rounded-xl text-[12px] font-bold outline-none"
          style={{
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.12)",
            color: "#fff",
            touchAction: "manipulation",
          }}
        >
          {SORTS.map((s) => (
            <option key={s.key} value={s.key} style={{ color: "#111" }}>
              {t(s.label)}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const favOf = (videoId: string | null, chartId?: string | null) =>
    favorites.find((f) => isSameFavorite(f, { chartId: chartId ?? null, videoId, url: "" }));

  /**
   * 즐겨찾기 항목 → 서버 목록 메타(제목/아티스트).
   * ⚠️ chartId 우선(2026-11-07): 같은 영상의 5K/7K 는 videoId 가 같아서 videoId 만 보면
   *    제목·키 배지가 엉뚱한 채보 것을 보여준다.
   */
  const metaOf = (f: { chartId?: string | null; videoId?: string | null }) =>
    (f.chartId ? charts.find((c) => c.id === f.chartId) : undefined) ??
    (f.videoId ? byVideo.get(f.videoId) : undefined);

  /** 담기/빼기 토글 — 서버 좋아요는 건드리지 않는다(추천 버튼과 별개 경로) */
  const toggle = (c: { id: string; title: string; artist: string; videoId: string | null }) => {
    toggleFavorite(
      makeFavorite({
        chartId: c.id,
        videoId: c.videoId,
        title: c.title,
        artist: c.artist,
      }),
    );
  };

  const Card = ({
    videoId,
    title,
    artist,
    chartId,
    removable,
    chart,
  }: {
    videoId: string | null;
    title: string;
    artist: string;
    chartId?: string | null;
    removable?: boolean;
    /** 있으면 롱폼/숏폼 · 길이 · 키 배지를 함께 보여준다 (2026-11-07) */
    chart?: PlaylistChart;
  }) => {
    if (!videoId) return null;
    const fav = favOf(videoId, chartId);
    const k = chart ? chart.durationSec == null ? null : chart.durationSec >= LONG_FORM_SEC ? "long" : "short" : null;
    return (
      <div
        className="flex items-center gap-2.5 bg-white/4 border border-white/8 rounded-xl p-2 hover:border-pink-400/30 transition-all"
        data-testid="playlist-card"
      >
        <button
          onClick={() => onPlay(videoId, chartId)}
          className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
          style={{ touchAction: "manipulation" }}
        >
          <div
            className="relative w-14 shrink-0 rounded-lg overflow-hidden border border-white/8"
            style={{ aspectRatio: "16/9" }}
          >
            <Thumb
              src={thumbUrl(videoId)}
              alt={title}
              vertical={verticalSet.has(videoId)}
              videoId={videoId}
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/25">
              <Play className="w-3.5 h-3.5 text-white/85" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-white text-[11px] font-bold truncate">{title}</p>
            <p className="text-white/40 text-[10px] truncate">{artist}</p>
            {chart && (
              <p className="text-[8.5px] mt-0.5 flex flex-nowrap items-center gap-[3px] whitespace-nowrap" data-testid="playlist-card-meta">
                {/* 🏁 롱폼(풀버전)만 칩으로 표시 — 숏폼은 기본값이라 붙이지 않는다(2026-11-09 종호님) */}
                {k === "long" && (
                  <span
                    className="shrink-0 whitespace-nowrap px-1 py-px rounded-md font-black"
                    style={{ background: "rgba(168,85,247,0.22)", color: "#d8b4fe" }}
                  >
                    {t("롱폼")}
                  </span>
                )}
                {chart.durationSec != null && <span className="shrink-0 whitespace-nowrap text-white/35">{fmtDur(chart.durationSec)}</span>}
                <span
                  data-testid="keymode-badge"
                  className={(chart.keyMode ?? 5) === 7 ? "shrink-0 whitespace-nowrap px-1 py-px rounded-md font-black" : "shrink-0 whitespace-nowrap text-white/35"}
                  style={(chart.keyMode ?? 5) === 7 ? { background: "rgba(34,211,238,0.20)", color: "#a5f3fc" } : undefined}
                >
                  {chart.keyMode ?? 5}K
                </span>
                {/* 🏁 FULL 뱃지는 여기 넣지 않는다 — 바로 왼쪽의 `롱폼/숏폼` 칩과 **같은 기준(≥95초)** 이라 중복.
                    (2026-11-09 종호님: "long ver 하고 full 은 같은 의미 아니야?") */}
                {chart.noteCount ? <span className="shrink-0 whitespace-nowrap text-white/25">{t("{n}노트", { n: chart.noteCount })}</span> : null}
                {difficultyLabel(chart) && (
                  <span className="shrink-0 whitespace-nowrap text-white/35" data-testid="difficulty-label">{t(difficultyLabel(chart)!)}</span>
                )}
                {/* 📊 홈 카드와 같은 톤으로 **추천수(이번 주) + 토탈 플레이** (2026-11-29 종호님:
                    "각 개별 곡리스트나 아티스트 블럭에 홈 유아이랑 맞춰서 … 추천수 토탈 플레이 카운트") */}
                <span className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap" data-testid="playlist-card-stats">
                  <span className="flex items-center gap-0.5 text-white/30">
                    <Play className="w-2.5 h-2.5" />
                    {(chart.plays ?? 0).toLocaleString()}
                  </span>
                  {/* 👍 = 누적 추천수 (2026-11-29 종호님: "홈에는 추천 수 한개짜리들이 여러개 있는데 블럭에는 다 0이네?"
                      → 홈의 👍 는 '이번 주' 추천수라 주간 리셋 직후엔 거의 다 0. 블럭은 누적으로 보여준다) */}
                  <span className="flex items-center gap-0.5 text-yellow-400 font-bold">
                    <ThumbsUp className="w-2.5 h-2.5" />
                    {(chart.likes ?? 0).toLocaleString()}
                  </span>
                </span>
              </p>
            )}
          </div>
        </button>
        <button
          onClick={() => {
            // 해제는 확인 팝업을 거친다 (2026-11-21)
            if (removable && fav) setPendingRemove({ key: favKeyOf(fav), title });
            else toggle({ id: chartId || videoId, title, artist, videoId });
          }}
          aria-label={fav ? t("빼기") : t("담기")}
          data-testid="playlist-toggle"
          className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center transition-colors"
          style={{
            touchAction: "manipulation",
            background: fav ? "rgba(250,188,36,0.16)" : "rgba(255,255,255,0.05)",
            border: `1px solid ${fav ? "rgba(250,188,36,0.4)" : "rgba(255,255,255,0.1)"}`,
            color: fav ? "#fbbf24" : "#ffffff66",
          }}
        >
          {removable && fav ? (
            <X className="w-3.5 h-3.5" />
          ) : (
            <Star className="w-3.5 h-3.5" fill={fav ? "#fbbf24" : "none"} />
          )}
        </button>
      </div>
    );
  };

  /** 🏆 아티스트 랭킹 행 — 작은 썸네일 + 가로로 긴 한 줄 (2026-12-19 종호님: "2단배열이 비효율적, 섬네일을 줄이고 가로로 길게") */
  const ArtistBlock = ({
    artist,
    artistKey,
    rank,
    count,
    plays,
    likes,
    topVideoId,
  }: {
    artist: string;
    artistKey: string;
    rank?: number;
    count: number;
    plays: number;
    likes: number;
    topVideoId: string | null;
  }) => (
    <button
      onClick={() => setDepth({ kind: "artist", artist, artistKey })}
      data-testid="artist-rank-block"
      className="w-full flex items-center gap-2.5 text-left rounded-xl px-2 py-1.5 bg-white/4 border border-white/8 hover:border-violet-400/40 transition-all active:scale-[0.99]"
      style={{ touchAction: "manipulation" }}
    >
      {rank !== undefined && (
        <span className="w-5 shrink-0 text-center text-white/60 text-[12px] font-black">{rank}</span>
      )}
      <div className="relative shrink-0 overflow-hidden rounded-lg" style={{ width: 56, aspectRatio: "16/9" }}>
        {topVideoId ? (
          <Thumb
            src={thumbUrl(topVideoId)}
            alt={artist}
            vertical={verticalSet.has(topVideoId)}
            videoId={topVideoId}
          />
        ) : (
          <div className="absolute inset-0 bg-white/5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-white text-[13px] font-black truncate">{artist}</p>
        <p className="text-white/40 text-[10px] mt-0.5">{t("{n}곡", { n: count })}</p>
      </div>
      <span className="shrink-0 flex items-center gap-2 text-white/50 text-[11px]">
        <span className="flex items-center gap-0.5">
          <Play className="w-3 h-3" />
          {plays.toLocaleString()}
        </span>
        <span className="flex items-center gap-0.5 text-yellow-400 font-bold">
          <ThumbsUp className="w-3 h-3" />
          {likes.toLocaleString()}
        </span>
      </span>
    </button>
  );

  const BackBar = ({ label, count }: { label: string; count?: number }) => (
    <div className="flex items-center gap-3 pb-2 border-b border-white/8">
      <button
        onClick={() => setDepth({ kind: "root" })}
        aria-label={t("뒤로")}
        data-testid="playlist-back"
        className="flex items-center justify-center w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-white/50 hover:text-white transition-all shrink-0"
        style={{ touchAction: "manipulation" }}
      >
        <ArrowLeft className="w-4 h-4" />
      </button>
      <h2 className="text-sm font-black tracking-widest text-white">{label}</h2>
      {count !== undefined && (
        <span className="ml-auto text-white/20 text-[10px] shrink-0">{t("{n}곡", { n: count })}</span>
      )}
    </div>
  );

  // ── 뎁스: 전체 즐겨찾기 ──────────────────────────────────────────
  if (depth.kind === "all") {
    return (
      <div className="flex flex-col gap-3" data-testid="playlist-all">
        <BackBar label={t("내 플레이리스트")} count={favorites.length} />
        {favPlayItems.length > 0 && (
          <button
            onClick={playFavoritesAll}
            data-testid="fav-play-all"
            className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl text-white text-[13px] font-black transition-transform active:scale-[0.99] shadow-lg"
            style={{ touchAction: "manipulation", background: "linear-gradient(90deg, #ff5fa2, #a855f7)" }}
          >
            <Shuffle className="w-4 h-4" />
            {t("전곡 재생")} ({favPlayItems.length}) · {t("랜덤 순서")}
          </button>
        )}
        <div className="flex flex-col gap-2">
          {favorites.map((f) => {
            const meta = metaOf(f);
            return (
              <Card
                key={favKeyOf(f)}
                chart={meta}
                videoId={f.videoId}
                chartId={f.chartId}
                title={meta?.title || f.title || f.videoId || ""}
                artist={meta?.artist || f.artist || ""}
                removable
              />
            );
          })}
        </div>
      </div>
    );
  }

  // ── 뎁스: 아티스트 곡만 ─────────────────────────────────────────
  if (depth.kind === "artist") {
    // 🧹 같은 곡은 하나만 (아티스트 블럭에서 같은 노래가 연속으로 나오던 문제)
    const list = visibleCharts.filter((c) => artistKeyOf(c.artist || "") === depth.artistKey);
    return (
      <div className="flex flex-col gap-3" data-testid="playlist-artist">
        <BackBar label={depth.artist} count={list.length} />
        {/* 🎧 아티스트 전곡 재생 (2026-10-24 사용자 요청) — 첫 곡을 지금 틀고, 나머지는 리절트가 이어서 넘긴다 */}
        {list.filter((c) => c.videoId).length > 1 && (
          <button
            onClick={() => {
              const items = list
                .filter((c) => !!c.videoId)
                .map((c) => ({
                  id: c.id,
                  videoId: c.videoId as string,
                  title: c.title,
                  artist: c.artist,
                }));
              // 🔀 순서는 랜덤 (2026-10-24 사용자 요청)
              const picked = shuffle(items);
              setPlayQueue(depth.artist, picked, 1); // 첫 곡은 지금 재생 → 큐는 다음 곡부터
              onPlay(picked[0].videoId, picked[0].id);
            }}
            data-testid="artist-play-all"
            className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl text-white text-[13px] font-black transition-transform active:scale-[0.99] shadow-lg"
            style={{ touchAction: "manipulation", background: "linear-gradient(90deg, #ff5fa2, #a855f7)" }}
          >
            <Shuffle className="w-4 h-4" />
            {t("전곡 재생")} ({list.filter((c) => !!c.videoId).length}) · {t("랜덤 순서")}
          </button>
        )}
        <div className="flex flex-col gap-2">
          {list.map((c) => (
            <Card
              key={c.id}
              chart={c}
              videoId={c.videoId}
              chartId={c.id}
              title={c.title}
              artist={c.artist}
            />
          ))}
        </div>
      </div>
    );
  }

  // ── 루트: 검색 + 인기 아티스트 + 최근 즐겨찾기 5 ─────────────────
  return (
    <div className="flex flex-col gap-4" data-testid="playlist-root">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/30" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("아티스트나 곡 이름으로 검색")}
          data-testid="playlist-search"
          className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2.5 text-white text-xs placeholder:text-white/25 outline-none focus:border-pink-400/40"
        />
      </div>

      {q.trim() ? (
        <div className="flex flex-col gap-2">
          {searchArtists.length > 0 && (
            <>
              <h3 className="text-white/50 text-[11px] font-bold tracking-widest uppercase">
                {t("아티스트")} ({searchArtists.length})
              </h3>
              <div className="flex flex-col gap-1.5">
                {searchArtists.map((a) => (
                  <ArtistBlock key={a.key} artist={a.artist} artistKey={a.key} count={a.count} plays={a.plays} likes={a.likes} topVideoId={a.topVideoId} />
                ))}
              </div>
            </>
          )}
          <h3 className="text-white/50 text-[11px] font-bold tracking-widest uppercase mt-1">
            {t("곡")} ({searchResults.length})
          </h3>
          {searchResults.length === 0 ? (
            <p className="text-center text-white/25 text-xs py-8" data-testid="playlist-no-results">
              {t("검색 결과가 없어요")}
            </p>
          ) : (
            <>
              {searchResults.slice(0, searchLimit).map((c) => (
                <Card
                  key={c.id}
                  chart={c}
                  videoId={c.videoId}
                  chartId={c.id}
                  title={c.title}
                  artist={c.artist}
                />
              ))}
              {searchResults.length > searchLimit && (
                <button
                  onClick={() => setSearchLimit(searchLimit + 40)}
                  data-testid="search-more"
                  className="w-full py-2.5 rounded-xl bg-white/4 border border-white/8 text-white/60 text-[11px] font-bold hover:border-violet-400/30 transition-all"
                  style={{ touchAction: "manipulation" }}
                >
                  {t("더 보기")} ({searchResults.length - searchLimit})
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {/* 🎚️ 곡 찾아보기는 **내 플레이리스트 아래**로 이동 (2026-11-08 종호님: "곡찾아보기는 마이플레이 리스트 밑으로 보내") */}
          {popularArtists.length > 0 && (
            <section data-testid="playlist-popular-artists">
              <div className="flex items-center gap-2 mb-2">
                <h3 className="text-white/50 text-[11px] font-bold tracking-widest uppercase">
                  {t("아티스트 랭킹")}
                </h3>
                <span className="ml-auto text-white/30 text-[10px]">
                  {t("전체 {n}명", { n: popularArtists.length })}
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {popularArtists.slice(0, artistLimit).map((a, i) => (
                  <ArtistBlock key={a.key} artist={a.artist} artistKey={a.key} count={a.count} plays={a.plays} likes={a.likes} topVideoId={a.topVideoId} rank={i + 1} />
                ))}
              </div>
              {popularArtists.length > artistLimit && (
                <button
                  onClick={() => setArtistLimit(artistLimit + 10)}
                  data-testid="artist-rank-more"
                  className="w-full mt-2 py-2.5 rounded-xl bg-white/4 border border-white/8 text-white/60 text-[11px] font-bold hover:border-violet-400/30 transition-all"
                  style={{ touchAction: "manipulation" }}
                >
                  {t("더 보기")} ({popularArtists.length - artistLimit})
                </button>
              )}
            </section>
          )}

          <section data-testid="playlist-recent">
            <div className="flex items-center gap-2 mb-2">
              <Star className="w-3.5 h-3.5 text-yellow-400" />
              <h3 className="text-white/50 text-[11px] font-bold tracking-widest uppercase">
                {t("내 플레이리스트")}
              </h3>
              {favorites.length > 5 && (
                <button
                  onClick={() => setDepth({ kind: "all" })}
                  data-testid="playlist-see-all"
                  className="ml-auto text-white/30 hover:text-yellow-400 text-[10px] transition-colors"
                  style={{ touchAction: "manipulation" }}
                >
                  {t("더보기")} ({favorites.length})
                </button>
              )}
            </div>
            {/* 🎧 담은 곡 전곡 재생 — 크게! (2026-10-24 사용자: "잘 안 보이는데?") */}
            {/* ⚠️ 조건은 **1곡부터**(2026-10-24 사용자: 담은 곡이 1개라 버튼이 안 보였다) */}
            {favPlayItems.length > 0 && (
              <button
                onClick={playFavoritesAll}
                data-testid="fav-play-all"
                className="w-full mb-2.5 flex items-center justify-center gap-2 py-3 rounded-2xl text-white text-[13px] font-black transition-transform active:scale-[0.99] shadow-lg"
                style={{
                  touchAction: "manipulation",
                  background: "linear-gradient(90deg, #ff5fa2, #a855f7)",
                  boxShadow: "0 6px 20px rgba(255,95,162,0.28)",
                }}
              >
                <Shuffle className="w-4 h-4" />
                {t("전곡 재생")} ({favPlayItems.length}) · {t("랜덤 순서")}
              </button>
            )}
            {favorites.length === 0 ? (
              <p className="text-white/25 text-xs py-6 text-center" data-testid="playlist-empty">
                {t("플레이리스트가 비어 있어요")}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {favorites.slice(0, 5).map((f) => {
                  const meta = metaOf(f);
                  return (
                    <Card
                      key={favKeyOf(f)}
                      chart={meta}
                      videoId={f.videoId}
                      chartId={f.chartId}
                      title={meta?.title || f.title || f.videoId || ""}
                      artist={meta?.artist || f.artist || ""}
                      removable
                    />
                  );
                })}
                {favorites.length > 5 && (
                  <button
                    onClick={() => setDepth({ kind: "all" })}
                    className="w-full py-2 rounded-xl bg-white/4 border border-white/8 text-white/60 text-[11px] font-bold hover:border-yellow-400/30 transition-all flex items-center justify-center gap-1.5"
                    style={{ touchAction: "manipulation" }}
                    data-testid="playlist-see-all-bottom"
                  >
                    <Plus className="w-3 h-3" />
                    {t("전체 보기")} ({favorites.length})
                  </button>
                )}
              </div>
            )}
          </section>

          {/* 🎚️ 곡 찾아보기 — 카테고리(롱폼/숏폼·5K/7K) 필터 + 정렬 (2026-11-07 종호님 요청)
              📍 위치: 내 플레이리스트 **아래** (2026-11-08 종호님 지시) */}
          <section data-testid="playlist-browse">
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-white/50 text-[11px] font-bold tracking-widest uppercase">
                {t("곡 찾아보기")}
              </h3>
              <span className="ml-auto text-white/30 text-[10px]" data-testid="browse-count">
                {t("전체 {all}곡 · 풀송 {long}곡", { all: counts.all, long: counts.long })}
              </span>
            </div>
            <p className="text-white/30 text-[10px] mb-2" data-testid="browse-shown-count">
              {t("{n}곡 표시", { n: browse.length })}
            </p>
            {FilterBar()}
            {/* 🎧 필터·정렬된 목록 전곡 재생 (2026-11-09 종호님: "풀버전만 필터 걸었으면 풀버전만 전곡재생")
                · 대상 = 화면에 보이는 `limit` 이 아니라 **필터·정렬을 통과한 전체**(browse)
                · 순서는 랜덤(연속 재생 취향) · 첫 곡은 지금 재생하고 나머지는 리절트가 이어 넘긴다 */}
            {browse.filter((c) => !!c.videoId).length > 1 && (
              <button
                onClick={() => {
                  const items = browse
                    .filter((c) => !!c.videoId)
                    .map((c) => ({
                      id: c.id,
                      videoId: c.videoId as string,
                      title: c.title,
                      artist: c.artist,
                    }));
                  const picked = shuffle(items);
                  setPlayQueue(t("곡 찾아보기"), picked, 1);
                  onPlay(picked[0].videoId, picked[0].id);
                }}
                data-testid="browse-play-all"
                className="w-full mt-2.5 flex items-center justify-center gap-2 py-3 rounded-2xl text-white text-[13px] font-black transition-transform active:scale-[0.99] shadow-lg"
                style={{
                  touchAction: "manipulation",
                  background: "linear-gradient(90deg, #ff5fa2, #a855f7)",
                  boxShadow: "0 6px 20px rgba(255,95,162,0.28)",
                }}
              >
                <Shuffle className="w-4 h-4" />
                {t("전곡 재생")} ({browse.filter((c) => !!c.videoId).length}) · {t("랜덤 순서")}
              </button>
            )}
            <div className="flex flex-col gap-2 mt-2.5">
              {browse.slice(0, limit).map((c) => (
                <Card
                  key={c.id}
                  chart={c}
                  videoId={c.videoId}
                  chartId={c.id}
                  title={c.title}
                  artist={c.artist}
                />
              ))}
              {browse.length === 0 && (
                <p className="text-center text-white/25 text-xs py-6" data-testid="browse-empty">
                  {t("조건에 맞는 곡이 없어요")}
                </p>
              )}
              {browse.length > limit && (
                <button
                  onClick={() => setLimit(limit + 20)}
                  data-testid="browse-more"
                  className="w-full py-2.5 rounded-xl bg-white/4 border border-white/8 text-white/60 text-[11px] font-bold hover:border-violet-400/30 transition-all"
                  style={{ touchAction: "manipulation" }}
                >
                  {t("더 보기")} ({browse.length - limit})
                </button>
              )}
            </div>
          </section>
        </>
      )}

      {/* 🗨️ 즐겨찾기 해제 확인 팝업 (2026-11-21) */}
      <ConfirmDialog
        open={!!pendingRemove}
        testId="playlist-unfav-confirm"
        message={t("즐겨찾기를 해제할까요?")}
        confirmLabel={t("해제")}
        cancelLabel={t("취소")}
        onConfirm={() => {
          if (pendingRemove) removeFavorite(pendingRemove.key);
          setPendingRemove(null);
        }}
        onCancel={() => setPendingRemove(null)}
      />
    </div>
  );
}
