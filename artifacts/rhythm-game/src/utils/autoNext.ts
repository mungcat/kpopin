import {
  apiFetch,
  apiUrl,
} from "./api";
import {
  fetchChartFromUrl,
  parseShareParam,
  type ParsedShareChart,
} from "./chartLibrary";
import { sanitizeBreaks, sanitizeTransplantRange } from "./chart";   // 🐢 간주 구간 · ♻️ 이식 구간 검증

/**
 * 결과 화면 → 다음 곡 자동 시작(유튜브 오토플레이 방식)을 위한 헬퍼 모음.
 *
 * 핵심 원칙:
 * - 순수 Math.random()은 같은 곡이 연속으로 뜬다 → 최근 재생 이력을 반드시 제외한다.
 * - D랭크를 받은 곡은 세션 동안 후보에서 뺀다 (같은 곡을 또 주면 짜증 유발).
 * - 커뮤니티 채보를 못 불러오면 프리셋 곡으로 폴백한다.
 */

export interface CommunityChartMeta {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  videoId: string | null;
  noteCount: number;
  keyMode: 5 | 7;
  shareUrl: string;
  publishedAt: number;
  /** 🆕 2026-11-15: 채보 수정일(ms) — 주간 랭킹 신곡 부스트 기준 */
  updatedAt?: number;
  likes: number;
  weeklyLikes: Record<string, number>;
  plays: number;
  weeklyPlays: Record<string, number>;
  /** 🆕 신곡 여부(발행/수정 7일 이내) — 서버가 계산해 내려준다 */
  isNew?: boolean;
  /** 🆕 주간 랭킹 점수(좋아요 일별점수 + 주간플레이×0.5×신곡배수) — 서버 계산값 */
  weeklyScore?: number;
  /** 🆕 최근 3일 좋아요 수 [오늘, 어제, 그저께](KST) — 서버가 내려준다 */
  recentLikes?: number[];
  /** 📉 신곡 버프 누적 차감일 (2026-12-22 규칙) — 서버가 내려준다 */
  boostPenaltyDays?: number;
  /** 🏁 채보 길이(초) — 서버 `/charts` 가 내려준다. 95초 이상 = 롱폼(FULL 뱃지) */
  durationSec?: number | null;
  /** 🎚️ 난이도 점수·등급(A안 피크 블렌드) — 서버가 노트 배열로 계산해 내려준다 */
  difficultyScore?: number | null;
  difficultyTier?: "쉬움" | "보통" | "어려움" | "아주어려움" | null;
}

const HISTORY_KEY = "bmstube_play_history";
const BAD_KEY = "bmstube_bad_charts";
const SESSION_KEY = "bmstube_session";
const HISTORY_MAX = 30;

function readList(key: string, storage: Storage): string[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]).filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeList(key: string, ids: string[], storage: Storage): void {
  try {
    storage.setItem(key, JSON.stringify(ids));
  } catch {}
}

/** 방금 끝난 곡을 재생 이력에 남긴다 (최신이 앞). */
export function pushPlayedChart(id: string | null | undefined): void {
  if (!id) return;
  const next = [id, ...readList(HISTORY_KEY, localStorage).filter((x) => x !== id)];
  writeList(HISTORY_KEY, next.slice(0, HISTORY_MAX), localStorage);
}

/** 최근 재생한 곡 id 목록(가장 최근부터). */
export function getRecentPlayedIds(limit = 5): string[] {
  return readList(HISTORY_KEY, localStorage).slice(0, limit);
}

/** D랭크를 받은 곡 id 목록 — 세션(탭) 단위로만 기억한다. */
export function getBadChartIds(): string[] {
  return readList(BAD_KEY, sessionStorage);
}

export function markBadChart(id: string | null | undefined): void {
  if (!id) return;
  const next = [id, ...getBadChartIds().filter((x) => x !== id)];
  writeList(BAD_KEY, next.slice(0, 50), sessionStorage);
}

export interface SessionStats {
  plays: number;
  score: number;
  /** 🔁 이어하기: 직전 곡에서 다음 곡으로 물려줄 콤보(= 직전 곡 최종 콤보) */
  carryCombo: number;
  /** 세션 누적 콤보 — 곡이 바뀌어도 계속 더해진다(결과 화면 KPI) */
  totalCombo: number;
  /** 세션 내 단일 최고 콤보 */
  bestCombo: number;
  /** 세션 내 최고 점수 */
  bestScore: number;
  /** 곡별 점수 이력(최근 12곡) — 평균 대비 향상도 계산용 */
  scores: number[];
}

const EMPTY_SESSION: SessionStats = {
  plays: 0,
  score: 0,
  carryCombo: 0,
  totalCombo: 0,
  bestCombo: 0,
  bestScore: 0,
  scores: [],
};

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/**
 * 🗓️ 주간 초기화 경계(한국 일요일 00:00) 를 'YYYY-MM-DD' 로 — **서버의 kstWeekStart 와 같은 규칙**.
 * 기기 시간대와 무관하게 맞추려고 UTC+9 로 밀어서 계산한다.
 *
 * 2026-10-25 사용자 지적: "주간 초기화되면 기록도 다시 초기화해야 할 듯"
 *  → 랭킹은 일요일에 비워지는데 **세션 최고 콤보(지난 주 값)가 남아** 등록 자격(신기록)이 영영 안 맞았다.
 */
export function currentWeekKey(nowMs: number = Date.now()): string {
  const kst = new Date(nowMs + 9 * 3600 * 1000);
  const sunday = new Date(kst.getTime() - kst.getUTCDay() * 86400000);
  return sunday.toISOString().slice(0, 10);
}

/** 세션 기록이 어느 주의 것인지 (주가 바뀌면 세션 통계를 자동 리셋) */
const WEEK_KEY = "bmstube_session_week";

export function getSessionStats(): SessionStats {
  try {
    // 🗓️ 주가 바뀌었으면(일요일 00:00 KST) 세션 기록을 **자동 리셋**한다.
    //    → 새 주 첫 플레이부터 "세션 최고 콤보"가 그 주 기준으로 다시 쌓인다.
    const curWeek = currentWeekKey();
    if (sessionStorage.getItem(WEEK_KEY) !== curWeek) {
      sessionStorage.setItem(WEEK_KEY, curWeek);
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(RUN_KEY); // 🏁 새 주 → 새 런
      return { ...EMPTY_SESSION };
    }
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return { ...EMPTY_SESSION };
    const parsed = JSON.parse(raw) as Partial<SessionStats>;
    return {
      plays: num(parsed.plays),
      score: num(parsed.score),
      carryCombo: num(parsed.carryCombo),
      totalCombo: num(parsed.totalCombo),
      bestCombo: num(parsed.bestCombo),
      bestScore: num(parsed.bestScore),
      scores: Array.isArray(parsed.scores) ? parsed.scores.filter((s) => typeof s === "number") : [],
    };
  } catch {
    return { ...EMPTY_SESSION };
  }
}

/**
 * 결과 화면이 뜰 때마다 1곡으로 집계한다.
 * @param score 이번 곡 점수
 * @param combo 이번 곡 최종 콤보 — 다음 곡이 이어받고, 세션 누적 콤보에도 더해진다
 * @param maxCombo 이번 곡 최고 콤보 — 세션 최고 콤보 갱신용
 */
export function addSessionPlay(score: number, combo = 0, maxCombo = combo): SessionStats {
  const prev = getSessionStats();
  const s = Number.isFinite(score) ? score : 0;
  const c = Math.max(0, Math.round(num(combo)));
  const m = Math.max(0, Math.round(num(maxCombo, c)));
  const next: SessionStats = {
    plays: prev.plays + 1,
    score: prev.score + s,
    carryCombo: c,
    totalCombo: prev.totalCombo + c,
    bestCombo: Math.max(prev.bestCombo, m),
    bestScore: Math.max(prev.bestScore, s),
    scores: [...prev.scores, s].slice(-12),
  };
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function resetSessionStats(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(RUN_KEY); // 🏁 세션이 리셋되면 런도 새로 시작
  } catch {}
}

/**
 * 🏁 **런(run)** = 한 세션(탭)의 연속 플레이 묶음 (2026-11-28 종호님)
 *
 * 왜: 랭킹 펼치기는 *"4곡 플레이해서 등록했으면 **그 4곡**을 순서대로"* 를 보여줘야 한다.
 *   → 플레이마다 이 런 id 를 서버에 함께 보내고, 등록 시점의 런 id 도 같이 보낸다.
 * 세션 통계와 같은 수명(주간 초기화·`resetSessionStats` 때 새로 발급).
 */
const RUN_KEY = "bmstube_run_id";

export function getRunId(): string {
  try {
    const cur = sessionStorage.getItem(RUN_KEY);
    if (cur && /^[A-Za-z0-9_-]{4,40}$/.test(cur)) return cur;
    const id = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(RUN_KEY, id);
    return id;
  } catch {
    return "";
  }
}

/**
 * ⚡ 커뮤니티 목록 캐시 (2026-10)
 * 결과 화면의 '다음 곡 고르기'(+ 🔀 셔플)는 매번 목록 전체를 다시 받아왔다 →
 * 곡이 늘수록(현재 78곡 ≈ 300KB) "고르는 중..." 이 길어졌다.
 * 홈(MenuPage)이 받아온 목록을 `primeCommunityChartsCache()` 로 심어두면
 * 같은 세션 안의 결과 화면·셔플은 네트워크 0회로 즉시 고른다.
 */
let communityCache: CommunityChartMeta[] | null = null;
let communityCacheAt = 0;
let communityInflight: Promise<CommunityChartMeta[]> | null = null;
/** 홈이 새 목록을 받으면 캐시를 갈아끼운다 — 세션 내내 홈 기준 신선도 유지 */
const COMMUNITY_TTL_MS = 10 * 60_000;

/** 홈에서 받아온 목록을 캐시에 심는다(결과 화면 즉시 사용) */
export function primeCommunityChartsCache(charts: CommunityChartMeta[]): void {
  if (Array.isArray(charts) && charts.length > 0) {
    communityCache = charts;
    communityCacheAt = Date.now();
  }
}

export async function fetchCommunityCharts(): Promise<CommunityChartMeta[]> {
  if (communityCache && Date.now() - communityCacheAt < COMMUNITY_TTL_MS) {
    return communityCache;
  }
  if (communityInflight) return communityInflight;
  communityInflight = (async () => {
    try {
      const res = await fetch(apiUrl("/charts"));
      if (!res.ok) return communityCache ?? [];
      const data = await res.json();
      const list = Array.isArray(data) ? (data as CommunityChartMeta[]) : [];
      if (list.length > 0) {
        communityCache = list;
        communityCacheAt = Date.now();
      }
      return list;
    } catch {
      return communityCache ?? [];
    } finally {
      communityInflight = null;
    }
  })();
  return communityInflight;
}

/**
 * ⚡ 채보 본문 세션 캐시 (2026-11-18 종호님 신고: *"다음곡 로딩할때 셔플하면 너무 오래걸린다"*)
 *   실측: 결과 화면 셔플은 후보 3곡의 본문을 **순차로** 받아왔고, 같은 곡을 다시 뽑으면 또 받아왔다.
 *   → 같은 세션에서 한 번 받은 본문은 재사용(왕복 0회). 발행 채보 본문은 거의 변하지 않아 30분 TTL로 충분하다.
 */
const bodyCache = new Map<string, ParsedShareChart>();
const bodyCacheAt = new Map<string, number>();
const BODY_TTL_MS = 10 * 60_000;   // 커뮤니티 목록 캐시(COMMUNITY_TTL_MS)와 같은 신선도로 맞춘다

/**
 * 커뮤니티 채보 본문 3순위 로딩 (서버 저장본 → shareUrl 파라미터 → shareUrl fetch).
 * MenuPage.startFromCommunityChart와 동일한 순서를 유지한다.
 * ⚡ 캐시 래퍼 — 실제 로딩은 아래 uncached 함수가 한다.
 */
export async function loadCommunityChartBody(
  chart: Pick<CommunityChartMeta, "id" | "shareUrl" | "title" | "artist" | "bpm">,
): Promise<ParsedShareChart | null> {
  const key = String(chart?.id ?? chart?.shareUrl ?? "");
  if (key) {
    const hit = bodyCache.get(key);
    if (hit && Date.now() - (bodyCacheAt.get(key) ?? 0) < BODY_TTL_MS) return hit;
  }
  const fresh = await loadCommunityChartBodyUncached(chart);
  if (fresh && fresh.notes.length > 0 && key) {
    bodyCache.set(key, fresh);
    bodyCacheAt.set(key, Date.now());
  }
  return fresh;
}

async function loadCommunityChartBodyUncached(
  chart: Pick<CommunityChartMeta, "id" | "shareUrl" | "title" | "artist" | "bpm">,
): Promise<ParsedShareChart | null> {
  try {
    const res = await apiFetch(`/charts/${encodeURIComponent(chart.id)}/chart`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.notes) && data.notes.length > 0) {
        return {
          videoId: data.videoId ?? null,
          title: data.title ?? chart.title,
          artist: data.artist ?? chart.artist,
          bpm: typeof data.bpm === "number" ? data.bpm : chart.bpm,
          startOffset: typeof data.startOffset === "number" ? data.startOffset : 0,
          keyMode: data.keyMode === 5 ? 5 : 7,
          notes: data.notes,
          breaks: sanitizeBreaks(data.breaks),   // 🐢 Phase 5 — 커뮤니티 채보의 간주 구간
          // ♻️ 이식 구간(기존 채보 재사용 범위) — 있으면 에디터 구간 패널의 '🔁 이식' 이 쓴다
          transplantRange:
            sanitizeTransplantRange(data.transplantRange) ??
            sanitizeTransplantRange(data.transplant?.region_dst),
        };
      }
    }
  } catch {}

  if (chart.shareUrl) {
    try {
      const urlObj = new URL(chart.shareUrl);
      const chartParam = urlObj.searchParams.get("chart");
      if (chartParam) {
        const parsed = parseShareParam(chartParam);
        if (parsed) return parsed;
      }
    } catch {}
    const fetched = await fetchChartFromUrl(chart.shareUrl);
    if (fetched) return fetched;
  }

  return null;
}

export function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 🎹 7키 시범운영: 자동 추천(홈 랜덤·결과 UP NEXT)에서는 제외한다. 직접 고른 목록/최신/인기는 별도다. */
export function isAutoRecommendable(chart: Pick<CommunityChartMeta, "keyMode">): boolean {
  return Number(chart.keyMode) !== 7;
}

/**
 * 다음 곡 후보 풀을 만든다.
 * - currentId: 방금 끝난 곡(당연히 제외)
 * - 최근 재생 이력·D랭크 곡 제외 → 풀이 비면 단계적으로 완화한다.
 * - exclude: "이미 추천해서 보여준 곡"(결과 화면 셔플 버튼) → 같은 곡이 연속으로 뜨지 않게 한다.
 *   ⚠️ 완화 순서에서 exclude 는 **가장 마지막에** 푼다(곡이 1개뿐이어도 후보가 사라지면 안 된다).
 */
export function buildNextPool(
  charts: CommunityChartMeta[],
  currentId: string | null | undefined,
  opts: { historySize?: number; exclude?: Iterable<string> } = {},
): CommunityChartMeta[] {
  const eligible = charts.filter(isAutoRecommendable);
  if (eligible.length === 0) return [];
  const history = new Set(getRecentPlayedIds(opts.historySize ?? 5));
  const bad = new Set(getBadChartIds());
  const avoid = new Set(opts.exclude ?? []);
  const notCurrent = eligible.filter((c) => c.id !== currentId);

  const strict = notCurrent.filter(
    (c) => !history.has(c.id) && !bad.has(c.id) && !avoid.has(c.id),
  );
  if (strict.length > 0) return strict;

  // 이력 완화 (아직 안 보여준 곡 우선)
  const loose = notCurrent.filter((c) => !bad.has(c.id) && !avoid.has(c.id));
  if (loose.length > 0) return loose;

  // D랭크까지 완화
  const looser = notCurrent.filter((c) => !avoid.has(c.id));
  if (looser.length > 0) return looser;

  return notCurrent.length > 0 ? notCurrent : eligible;
}


/**
 * ⭐ 피쳐 풀 (2026-12-18 종호님 지정)
 * 고정 10곡 + 최근 발행 롱폼(95초 이상) 최신순 5곡(고정과 중복 제외) 로테이션.
 * 홈 랜덤 카드는 65%, 결과 페이지 추천곡은 30% 확률로 이 풀에서 나온다.
 * 새 롱폼이 발행되면 오래된 롱폼부터 자동으로 밀려난다.
 */
export const FEATURED_FIXED_IDS = [
  "1796909550325-1lg1c", // (G)I-DLE 클락션 (Klaxon)
  "1796650750598-fbp0t", // aespa Supernova
  "1794631762052-ymzw5", // Hearts2Hearts Lemon Tang (노란 배경 썸네일)
  "1796479484671-lnu4s", // JENNIE like JENNIE
  "1796562718621-hr1vq", // BLACKPINK GO
  "1796735231374-nbdcp", // ALLDAY PROJECT FAMOUS
  "1796391871645-1pisv", // BABYMONSTER DRIP
  "1797343130064-s3bon", // NewJeans Attention (BE ORIGINAL)
  "1794923577796-2ft0h", // NewJeans Hype Boy (롱폼)
  "1797040093106-ghvww", // CORTIS REDRED
];
export const FEATURED_LONGFORM_SEC = 95;
export const FEATURED_ROTATION_COUNT = 5;

export function getFeaturedPool(charts: CommunityChartMeta[]): CommunityChartMeta[] {
  const fixedIds = new Set(FEATURED_FIXED_IDS);
  const eligible = charts.filter(isAutoRecommendable);
  const fixed = eligible.filter((c) => fixedIds.has(c.id));
  const rotation = eligible
    .filter((c) => !fixedIds.has(c.id) && (c.durationSec ?? 0) >= FEATURED_LONGFORM_SEC)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, FEATURED_ROTATION_COUNT);
  return [...fixed, ...rotation];
}

export interface NextPick {
  chart: CommunityChartMeta;
  body: ParsedShareChart;
}

/**
 * 다음에 틀 곡을 고르고 본문까지 미리 받아둔다.
 * 앞에서 고른 후보가 본문 로딩에 실패할 수 있으므로 최대 3개까지 시도한다.
 * ⚡ 2026-11-18: 예전엔 `for` + `await` 로 **순차** 로딩이라 왕복이 3배였다(셔플 체감 지연의 주 원인).
 *    이제 3곡을 **동시에** 받고 **우선순위 순서대로** 첫 성공을 쓴다(실패한 앞 후보만 bad 처리 — 이후 후보는 손대지 않음).
 * @param opts.exclude 결과 화면 셔플: 이미 보여준 후보(같은 곡이 다시 나오지 않게)
 */
export async function pickNextCommunityChart(
  charts: CommunityChartMeta[],
  currentId: string | null | undefined,
  opts: { exclude?: Iterable<string> } = {},
): Promise<NextPick | null> {
  const pool = buildNextPool(charts, currentId, { exclude: opts.exclude });
  // ⭐ 결과 페이지 추천곡: 30% 확률로 피쳐 풀(고정 10 + 최근 롱폼 5), 70%는 기존 로직.
  //    피쳐 후보도 pool(현재 곡·최근 이력·D랭크·이미 보여준 곡 제외)을 통과한 곡만 쓴다.
  const poolIds = new Set(pool.map((c) => c.id));
  const featured = getFeaturedPool(charts).filter((c) => poolIds.has(c.id));
  const useFeatured = featured.length > 0 && Math.random() < 0.3;
  const primary = useFeatured ? shuffle(featured) : shuffle(pool);
  const seen = new Set<string>();
  const cands = [...primary, ...shuffle(pool)]
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .slice(0, 3);
  const results = await Promise.all(
    cands.map((c) => loadCommunityChartBody(c).catch(() => null)),
  );
  for (let i = 0; i < cands.length; i++) {
    const body = results[i];
    if (body && body.notes.length > 0) return { chart: cands[i], body };
    markBadChart(cands[i].id);
  }
  return null;
}
