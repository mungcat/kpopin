import {
  favKeyOf,
  isSameFavorite,
  useConfigStore,
  type FavoriteItem,
} from "../store/configStore";
import { apiFetch } from "./api";
import { extractVideoId } from "./youtube";

/** 다른 화면(설정 모달 등)이 configStore 를 직접 안 거치고 쓸 수 있게 재수출 */
export { favKeyOf };

/**
 * ⭐ 추천(=좋아요) ↔ 즐겨찾기(내 플레이리스트) 통합 유틸 — 2026-10-24 리뉴얼
 *
 * 사용자 확정: **"추천 버튼 = 서버 좋아요 + 내 즐겨찾기 동시 등록"**, **해제는 즐겨찾기만**
 * (서버 좋아요 카운트는 되돌릴 수 없으므로 건드리지 않는다).
 *
 * 기존에는 좋아요 로직이 ResultPage 안에만 있었고 즐겨찾기는 설정 모달에서만 추가할 수 있었다
 * → 두 기능을 하나로 합치면서 여기로 모아 여러 화면(리절트·플레이리스트·홈 카드)이 같은 규칙을 쓴다.
 */

/** 좋아요를 이미 보낸 채보 id — 서버도 하루 1회로 막지만, 불필요한 호출을 줄인다 */
const LIKED_KEY = "keybeat_liked_charts";

export function getLikedCharts(): Set<string> {
  try {
    const raw = localStorage.getItem(LIKED_KEY);
    if (raw) return new Set<string>(JSON.parse(raw));
  } catch {
    /* noop */
  }
  return new Set<string>();
}

export function markLiked(id: string): void {
  try {
    const set = getLikedCharts();
    set.add(id);
    localStorage.setItem(LIKED_KEY, JSON.stringify([...set]));
  } catch {
    /* noop */
  }
}

/** 🆕 추천 취소 — 로컬 '이미 보냄' 표시를 지운다(다시 추천할 수 있게). 2026-11-15 */
export function unmarkLiked(id: string): void {
  try {
    const set = getLikedCharts();
    set.delete(id);
    localStorage.setItem(LIKED_KEY, JSON.stringify([...set]));
  } catch {
    /* noop */
  }
}

/** 제목·아티스트가 없어도 담을 수 있게 관대하게 만든다(플레이리스트가 서버 목록으로 하이드레이트) */
export function makeFavorite(input: {
  url?: string | null;
  chartId?: string | null;
  videoId?: string | null;
  artist?: string | null;
  title?: string | null;
  thumb?: string | null;
}): FavoriteItem {
  const url = input.url ?? "";
  const videoId = input.videoId ?? (url ? extractVideoId(url) : null) ?? null;
  return {
    url,
    chartId: input.chartId ?? null,
    videoId,
    artist: input.artist ?? "",
    title: input.title ?? "",
    thumb: input.thumb ?? (videoId ? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg` : null),
    addedAt: Date.now(),
  };
}

/** 내 플레이리스트에 있는지 — chartId 와 videoId 를 **둘 다** 본다(URL로 담은 항목도 잡힌다) */
export function isFavorite(chartId: string | null, videoId?: string | null): boolean {
  return useConfigStore
    .getState()
    .favorites.some((f) =>
      isSameFavorite(f, { chartId, videoId: videoId ?? null, url: "" }),
    );
}

/** 즐겨찾기 토글 — 새로 담겼으면 true, 해제됐으면 false */
export function toggleFavorite(item: FavoriteItem): boolean {
  const st = useConfigStore.getState();
  const existing = st.favorites.find((f) => isSameFavorite(f, item));
  if (existing) {
    st.removeFavorite(favKeyOf(existing));
    return false;
  }
  st.addFavorite(item);
  return true;
}

/**
 * ⭐ 추천(서버 좋아요·인기차트 등록) — 2026-11-21 종호님 리뉴얼
 *
 * 확정: **추천 ↔ 즐겨찾기 완전 분리**
 *  · 추천 = 서버 좋아요(주간 인기차트 점수) **만**. 즐겨찾기는 건드리지 않는다.
 *  · **곡마다 하루 1회**, **되돌리기 없음**(그날은 고정).
 *  · 이미 오늘 누른 곡이면 서버를 부르지 않고 바로 "하루 한 번만 가능" 팝업을 띄운다.
 *  · 플레이 기록이 없는 곡은 서버가 `play_required` 로 거부한다(어뷰징 가드).
 *
 * @returns counted: 실제 카운트 반영 · reason: 미반영/중복 사유 · weeklyLikes: 이번 주 추천 수
 */
export async function likeChart(
  chartId: string | null,
): Promise<{ counted: boolean; reason?: string; weeklyLikes: number | null }> {
  // 서버에 없는 차트(URL만 담은 곡 등) → 카운트 불가
  if (!chartId) return { counted: false, reason: "no_chart", weeklyLikes: null };

  // 🚫 오늘 이미 추천한 곡 — 서버 호출 없이 바로 알린다
  if (isLikedToday(chartId)) {
    return { counted: false, reason: "already_today", weeklyLikes: null };
  }

  try {
    const res = await apiFetch(`/charts/${chartId}/like`, { method: "POST" });
    if (!res.ok) return { counted: false, reason: "error", weeklyLikes: null };
    const data = await res.json();
    const counted = data?.counted === true;
    const reason = typeof data?.reason === "string" ? data.reason : undefined;
    const weeklyLikes = typeof data?.weeklyLikes === "number" ? data.weeklyLikes : null;
    if (counted || reason === "already_today") {
      // 오늘 자로 잠근다(중복 눌림 방지). 서버도 하루 1회로 막지만 화면 판정이 먼저다.
      markLiked(chartId);
      markLikedToday(chartId);
    }
    return { counted, reason, weeklyLikes };
  } catch {
    return { counted: false, reason: "error", weeklyLikes: null };
  }
}

/** 🕛 오늘(한국시간) 추천한 곡 표시 — 날짜가 바뀌면 자동으로 무효 */
const LIKED_DAY_KEY = "keybeat_liked_day";

/** 오늘 날짜 키 (KST, YYYYMMDD) */
function todayKey(): string {
  try {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }).replace(/-/g, "");
  } catch {
    return new Date().toISOString().slice(0, 10).replace(/-/g, "");
  }
}

function getLikedDayMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LIKED_DAY_KEY);
    if (raw) return JSON.parse(raw) as Record<string, string>;
  } catch {
    /* noop */
  }
  return {};
}

/** 오늘 이미 추천한 곡인가 — 아니면 예전 날짜 기록은 지워서 항상 같게 유지 */
export function isLikedToday(chartId: string | null): boolean {
  if (!chartId) return false;
  return getLikedDayMap()[chartId] === todayKey();
}

/** 오늘 추천 기록 — 같은 날 재추천을 화면에서부터 막는다 */
export function markLikedToday(chartId: string): void {
  try {
    const map = getLikedDayMap();
    const today = todayKey();
    for (const k of Object.keys(map)) if (map[k] !== today) delete map[k];
    map[chartId] = today;
    localStorage.setItem(LIKED_DAY_KEY, JSON.stringify(map));
  } catch {
    /* noop */
  }
}

/* ───────── 인기차트 안내 말풍선(하루 1회) ───────── */

const REC_TIP_KEY = "keybeat_rec_tip_day";

/** 오늘 이미 '인기차트 등록' 안내 말풍선을 봤나 */
export function sawRecTipToday(): boolean {
  try {
    return localStorage.getItem(REC_TIP_KEY) === todayKey();
  } catch {
    return true; // 저장 불가 환경에선 띄우지 않는다(스팸 방지)
  }
}

/** 말풍선을 봤다고 기록(하루 1회) */
export function markRecTipSeen(): void {
  try {
    localStorage.setItem(REC_TIP_KEY, todayKey());
  } catch {
    /* noop */
  }
}
