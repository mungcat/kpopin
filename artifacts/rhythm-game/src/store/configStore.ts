import { create } from "zustand";
import { persist } from "zustand/middleware";
import { defaultLaneKeyMap, type LaneKeyMap } from "../utils/chart";
import { extractVideoId } from "../utils/youtube";

/**
 * ⭐ 즐겨찾기 = **내 플레이리스트**(2026-10-24 리뉴얼)
 *
 * 사용자 확정: "추천 버튼 = 서버 좋아요 + 내 즐겨찾기 동시 등록 (해제는 즐겨찾기만)" ·
 *             "최근 5개만 보여주고 더보기 뎁스" · 12개 제한 해제(무제한).
 *
 * 기존에는 `string[]`(공유 URL만)이었는데, 플레이리스트에서 **제목·아티스트·썸네일**을
 * 서버 호출 없이 보여주려면 메타가 필요해 구조화했다(옛 데이터는 migrate 로 변환).
 */
export interface FavoriteItem {
  /** 공유 URL — 설정 모달에서 URL만으로 추가한 항목도 있으므로 유지(중복 판정의 최후 키) */
  url: string;
  chartId: string | null;
  videoId: string | null;
  artist: string;
  title: string;
  thumb: string | null;
  addedAt: number;
}

/** 중복 판정/삭제 키 — 서버 채보 id → 영상 id → URL 순으로 강한 키를 쓴다 */
export function favKeyOf(f: Pick<FavoriteItem, "chartId" | "videoId" | "url">): string {
  return f.chartId || f.videoId || f.url;
}

/**
 * 같은 곡인지 판정 — **chartId·videoId·url 중 하나라도 일치하면 같은 곡**이다.
 *
 * ⚠️ 실측 버그(2026-10-24): 키를 `favKeyOf`(chartId 우선) 하나로만 비교하면,
 *   URL로 담은 항목(키=videoId)과 결과 화면 '추천'으로 담은 항목(키=chartId)이
 *   **같은 곡인데도 중복 카드**로 쌓인다 → 두 키를 모두 본다.
 */
export function isSameFavorite(
  a: Pick<FavoriteItem, "chartId" | "videoId" | "url">,
  b: Pick<FavoriteItem, "chartId" | "videoId" | "url">,
): boolean {
  // ⚠️ 2026-11-07: 같은 영상의 **5키/7키는 서로 다른 채보**(chartId 가 다름)라 별개로 담아야 한다.
  //   양쪽 모두 chartId 를 알면 chartId 로만 판정하고, 모르는 경우에만 예전처럼 videoId/url 로 떨어진다.
  if (a.chartId && b.chartId) return a.chartId === b.chartId;
  if (a.videoId && b.videoId && a.videoId === b.videoId) return true;
  return !!a.url && a.url === b.url;
}

export interface ConfigState {
  scrollSpeed: number;
  globalOffset: number;
  dimmer: number;
  /** ⭐ 내 플레이리스트(즐겨찾기) — 12개 제한 없음 */
  favorites: FavoriteItem[];
  autoPlay: boolean;
  /** 홀드 어시스트: 손가락을 계속 누르면 같은 레인의 다음 노트를 자동으로 이어받는다 */
  holdAssist: boolean;
  /** 정박 스냅(녹음 노트를 격자에 붙임) ON/OFF · 타임라인 편집기의 Free/격자와 같은 값 공유 */
  snapEnabled: boolean;
  /** 스냅 격자 — beat 단위 (1 = 1/4박, 0.5 = 1/8박, 0.25 = 1/16박) */
  snapBeats: number;
  /** 스냅 강도 — 격자 간격 대비 허용 비율(0.45 = 가까운 것만, 1 = 전부 붙이기) */
  snapStrength: number;
  /** 결과 화면에서 자동으로 다음 곡(랜덤)을 시작할지 (유튜브 오토플레이식 연속 플레이) */
  autoNextOn: boolean;
  /** 자동 시작까지 기다리는 시간(초). 결과를 읽을 여유를 준다. */
  autoNextDelay: number;
  /** 🎹 레인별 키 매핑(PC) — 5K/7K 각각 `KeyboardEvent.code` 배열 */
  laneKeyMap: LaneKeyMap;
  /**
   * 편집 모드에서 레인 키로 노트를 찍을지 (PC, 기본 OFF).
   * OFF여야 SPACE(5K/7K 가운데 레인 키)를 **재생/정지**로 쓸 수 있다.
   * ON으로 켜면 SPACE는 계속 재생/정지이고 나머지 레인 키만 노트를 찍는다.
   */
  editKeyInput: boolean;

  setScrollSpeed: (v: number) => void;
  setGlobalOffset: (v: number) => void;
  setDimmer: (v: number) => void;
  /** 즐겨찾기 추가(같은 곡이면 맨 앞으로 이동) */
  addFavorite: (item: FavoriteItem) => void;
  /** 즐겨찾기 제거 — 키(`favKeyOf`)로 지운다 */
  removeFavorite: (key: string) => void;
  setAutoPlay: (v: boolean) => void;
  setHoldAssist: (v: boolean) => void;
  setSnapEnabled: (v: boolean) => void;
  setSnapBeats: (v: number) => void;
  setSnapStrength: (v: number) => void;
  setAutoNextOn: (v: boolean) => void;
  setAutoNextDelay: (v: number) => void;
  /** 한 레인의 키를 바꾼다. 같은 모드에서 이미 쓰는 키면 서로 자리를 바꾼다(중복 방지). */
  setLaneKeyCode: (keyMode: 5 | 7, laneIndex: number, code: string) => void;
  /** 해당 모드의 키를 기본값으로 되돌린다 */
  resetLaneKeyMap: (keyMode: 5 | 7) => void;
  setEditKeyInput: (v: boolean) => void;
}

export const useConfigStore = create<ConfigState>()(
  persist(
    (set) => ({
      scrollSpeed: 1.0,
      globalOffset: 0,
      dimmer: 85,
      favorites: [],
      autoPlay: false,
      holdAssist: true,
      snapEnabled: true,
      snapBeats: 0.5,
      snapStrength: 0.45,
      autoNextOn: true,
      autoNextDelay: 8,
      laneKeyMap: defaultLaneKeyMap(),
      editKeyInput: false,

      setScrollSpeed: (v) => set({ scrollSpeed: Math.max(0.5, Math.min(3.0, v)) }),
      setGlobalOffset: (v) => set({ globalOffset: Math.max(-500, Math.min(500, v)) }),
      setDimmer: (v) => set({ dimmer: Math.max(0, Math.min(100, v)) }),
      addFavorite: (item) =>
        set((s) => {
          // 같은 곡(다른 키로 담긴 것 포함)은 하나만 남기고, 담긴 순서는 맨 앞으로
          const kept = s.favorites.filter((f) => !isSameFavorite(f, item));
          // URL만으로 담겨 있던 항목이면 제목·아티스트를 승격해서 정보를 살린다
          const prev = s.favorites.find((f) => isSameFavorite(f, item));
          const merged: FavoriteItem = prev
            ? {
                ...item,
                url: item.url || prev.url,
                title: item.title || prev.title,
                artist: item.artist || prev.artist,
                thumb: item.thumb || prev.thumb,
              }
            : item;
          return {
            favorites: [merged, ...kept],
          };
        }),
      removeFavorite: (key) =>
        set((s) => ({
          // 키가 정확히 같은 항목 + 같은 곡으로 판정되는 항목까지 함께 지운다
          favorites: s.favorites.filter((f) => {
            if (favKeyOf(f) === key) return false;
            return !isSameFavorite(f, { chartId: null, videoId: key, url: key });
          }),
        })),
      setAutoPlay: (v) => set({ autoPlay: v }),
      setHoldAssist: (v) => set({ holdAssist: v }),
      setSnapEnabled: (v) => set({ snapEnabled: v }),
      setSnapBeats: (v) => set({ snapBeats: v > 0 ? v : 0.5 }),
      setSnapStrength: (v) => set({ snapStrength: v > 0 ? v : 0.45 }),
      setAutoNextOn: (v) => set({ autoNextOn: v }),
      setAutoNextDelay: (v) =>
        set({ autoNextDelay: Math.max(5, Math.min(30, Math.round(v) || 8)) }),
      setLaneKeyCode: (keyMode, laneIndex, code) =>
        set((s) => {
          const slot = keyMode === 5 ? "5" : "7";
          const base = defaultLaneKeyMap();
          const cur = (s.laneKeyMap?.[slot] ?? base[slot]).slice();
          if (laneIndex < 0 || laneIndex >= cur.length || !code) return {};
          const dup = cur.indexOf(code);
          if (dup !== -1 && dup !== laneIndex) cur[dup] = cur[laneIndex]; // 자리 바꾸기
          cur[laneIndex] = code;
          return { laneKeyMap: { ...base, ...s.laneKeyMap, [slot]: cur } as LaneKeyMap };
        }),
      resetLaneKeyMap: (keyMode) =>
        set((s) => {
          const slot = keyMode === 5 ? "5" : "7";
          const base = defaultLaneKeyMap();
          return { laneKeyMap: { ...base, ...s.laneKeyMap, [slot]: base[slot] } as LaneKeyMap };
        }),
      setEditKeyInput: (v) => set({ editKeyInput: v }),
    }),
    {
      name: "keybeat_config",
      version: 4,
      // v0 → v1: 예전 dimmer 70은 영상 투명도 21%라 배경이 거의 안 보였다.
      //   옛 기본값(70)을 쓰던 사용자만 새 기본값(85)으로 한 번 올려준다.
      // v1 → v2: 레인 키 매핑(laneKeyMap) 추가 — 없으면 기본값을 채운다.
      // v2 → v3: 편집 모드 키보드 노트 찍기 토글(editKeyInput) 추가 — 기본 OFF(SPACE=재생/정지)
      // v3 → v4: 즐겨찾기 string[] → FavoriteItem[] (2026-10-24 리뉴얼). 옛 항목은
      //   URL에서 videoId 만 뽑아 채우고 제목/아티스트는 비워 둔다(플레이리스트가 서버 목록으로 하이드레이트).
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<ConfigState>;
        if (version < 1 && (state.dimmer === 70 || state.dimmer == null)) {
          state.dimmer = 85;
        }
        if (version < 2) {
          const base = defaultLaneKeyMap();
          const prev = state.laneKeyMap;
          state.laneKeyMap = {
            "5": Array.isArray(prev?.["5"]) ? (prev as LaneKeyMap)["5"] : base["5"],
            "7": Array.isArray(prev?.["7"]) ? (prev as LaneKeyMap)["7"] : base["7"],
          };
        }
        if (version < 3 && typeof state.editKeyInput !== "boolean") {
          state.editKeyInput = false;
        }
        if (version < 4) {
          const raw = (state.favorites ?? []) as unknown[];
          state.favorites = raw
            .map((f): FavoriteItem | null => {
              if (typeof f === "string") {
                const videoId = extractVideoId(f) ?? null;
                return {
                  url: f,
                  chartId: null,
                  videoId,
                  artist: "",
                  title: "",
                  thumb: videoId
                    ? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`
                    : null,
                  addedAt: Date.now(),
                };
              }
              if (f && typeof f === "object") {
                const o = f as Partial<FavoriteItem>;
                if (!o.url) return null;
                const videoId = o.videoId ?? extractVideoId(o.url) ?? null;
                return {
                  url: o.url,
                  chartId: o.chartId ?? null,
                  videoId,
                  artist: o.artist ?? "",
                  title: o.title ?? "",
                  thumb: o.thumb ?? (videoId ? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg` : null),
                  addedAt: typeof o.addedAt === "number" ? o.addedAt : Date.now(),
                };
              }
              return null;
            })
            .filter((x): x is FavoriteItem => x !== null);
        }
        return state as ConfigState;
      },
    }
  )
);
