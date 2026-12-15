import { useEffect, useState, type CSSProperties } from "react";

/**
 * 🖼️ 유튜브 **세로(Shorts) 썸네일 "꽉 채우기"** 판별 유틸 (2026-10 사용자 요청)
 *
 * 문제: 유튜브는 세로 영상을 **16:9 썸네일(1280x720)** 로 만들면서 가운데에 작은 세로 스트립만
 * 선명하게 두고 **좌우를 블러로 채운다**(실측: 선명한 스트립 = 가로의 약 31.6% = 9:16 비율).
 * 그래서 숏폼 곡 카드는 "조그맣게 + 블러 배경"으로 보인다 → 사용자: "그것보단 좀 짤리더라도
 * 꽉 채우는 게 보기 좋을 것 같음. 얼굴 인식은 가능성 낮으면 일단 단순 크롭."
 *
 * 해결(단순 크롭): 썸네일을 캔버스로 축소해 **좌우 스트립의 엣지(고주파) 에너지**를 가운데와
 * 비교한다. 좌우가 블러면(=세로 영상) → 카드에서 가운데를 `scale(≈3.16)` 로 확대해 꽉 채운다
 * (위아래가 잘리지만 좌우 여백·블러가 사라진다 = 사용자가 원한 모양).
 * 16:9 일반 영상은 좌우 엣지가 가운데와 비슷해 **감지되지 않으므로 기존 `object-cover` 유지**.
 *
 * ⚠️ i.ytimg.com 은 `Access-Control-Allow-Origin: *` 라서 캔버스 픽셀 읽기가 가능하다(실측 확인).
 *    실패하면(오프라인 등) false 로 폴백 = 기존 동작 그대로(안전).
 */

/** 9:16 영상을 16:9 캔버스에 넣었을 때 선명 스트립이 차지하는 가로 비율 */
export const VERTICAL_STRIP_RATIO = (720 / 1280) * (9 / 16); // ≈ 0.3164
/** 그 스트립 폭을 카드 폭까지 늘리는 배율 = 1 / 0.3164 ≈ 3.16 */
export const VERTICAL_FILL_SCALE = Math.round((1 / VERTICAL_STRIP_RATIO) * 100) / 100;

const CACHE_KEY = "bmstube_vertical_thumbs_v3"; // v3: 캔버스 추정 오판(가로→세로) 캐시 무효화 (2026-12-15)
const memory = new Map<string, boolean>();

function loadCache(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}
function saveCache(v: Record<string, boolean>) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(v));
  } catch {
    /* 저장 실패는 무해 */
  }
}

/** 캐시된 판정(동기). 아직 모르면 null */
export function getCachedVertical(videoId: string): boolean | null {
  const m = memory.get(videoId);
  if (m !== undefined) return m;
  const c = loadCache();
  if (typeof c[videoId] === "boolean") {
    memory.set(videoId, c[videoId]);
    return c[videoId];
  }
  return null;
}

function putCache(videoId: string, vertical: boolean) {
  memory.set(videoId, vertical);
  const c = loadCache();
  c[videoId] = vertical;
  saveCache(c);
}

/** 썸네일을 축소해 좌우 블러 여부로 "세로 영상"을 판정 */
export async function detectVerticalThumb(videoId: string): Promise<boolean> {
  const cached = getCachedVertical(videoId);
  if (cached !== null) return cached;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    // ⚠️ mqdefault(320x180 ≈ 2~8KB) 를 쓴다. maxresdefault(1280x720 ≈ 25~180KB) 는
    //    판정 정확도가 동일한데(2026-10 실측 10/10 일치) 10~20배 무겁고,
    //    일부 영상은 maxres 가 404 라 판정이 영영 실패했다(실측: asFnTgUcHVU).
    img.src = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
    await (img.decode
      ? img.decode()
      : new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error("thumb load failed"));
        }));

    const W = 96;
    const H = 54;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, W, H);
    const { data } = ctx.getImageData(0, 0, W, H);
    const lum = (x: number, y: number) => {
      const i = (y * W + x) * 4;
      return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    };
    // 가로 방향 그래디언트(엣지) 평균 세기 — 블러 영역은 급격한 변화가 없어 매우 낮다
    const edgeEnergy = (x0: number, x1: number) => {
      let sum = 0;
      let n = 0;
      for (let y = 2; y < H - 2; y++) {
        for (let x = Math.max(1, x0); x < Math.min(W - 1, x1); x++) {
          sum += Math.abs(lum(x + 1, y) - lum(x - 1, y));
          n++;
        }
      }
      return n ? sum / n : 0;
    };
    const center = edgeEnergy(Math.floor(W * 0.42), Math.ceil(W * 0.58));
    const sides =
      (edgeEnergy(1, Math.floor(W * 0.17)) + edgeEnergy(Math.ceil(W * 0.83), W - 1)) / 2;
    const vertical = center > 0.6 && sides < center * 0.55;
    putCache(videoId, vertical);
    return vertical;
  } catch {
    // ⚠️ 실패를 캐시하지 않으면 페이지를 열 때마다 같은 실패 요청이 반복된다(실측: 404 썸네일).
    //    loadFocusMap 이 앱 시작 시 정답(s>2.0)으로 덮어쓰므로 오판은 다음 로드에서 자동 교정된다.
    putCache(videoId, false);
    return false;
  }
}

/**
 * 컴포넌트용 — 세로 영상 썸네일이면 true.
 *
 * 🆕 **2026-12-11 종호님 지시로 '가로(16:9)가 디폴트'** — *"자꾸 썸네일 16:9로 안 만드는데 그걸
 * 디폴트로 하고 안 될 경우 좌우 블러 처리로 처리 좀."*
 *
 * 왜 캔버스 추정을 **판정에서 뺐나**(실측 2026-12-11): 캔버스 엣지에너지 휴리스틱은
 * 가로 MV 와 세로 숏폼을 **구분하지 못한다** — 가로 MV 실측 center/sides 비율 0.05~0.41,
 * 세로 숏폼 0.06~0.19 로 구간이 완전히 겹쳤다(Klaxon·STIGMATA·GO·FAMOUS vs spicy·KissNTell·카리나).
 * 그래서 가로 MV 가 세로로 오판돼 카드가 4:5 패널 + 좌우 블러로 그려졌다(종호님 신고).
 * → 이제 판정은 **서버 맵(thumb-focus.json, yt-dlp 실제 비율 + 얼굴검출로 오프라인 계산)** 만 쓴다.
 *   맵에 없으면 **가로(16:9) 로 그린다**(디폴트 = 꽉 채우기). 진짜 세로 영상은 맵에 s>2.0 으로
 *   들어 있어 좌우 블러 처리를 그대로 받는다.
 */
export function useVerticalThumb(videoId?: string | null): boolean {
  const [vertical, setVertical] = useState(() =>
    videoId ? getCachedVertical(videoId) ?? false : false,
  );
  useEffect(() => {
    if (!videoId) {
      setVertical(false);
      return;
    }
    let alive = true;
    void (async () => {
      const cached = getCachedVertical(videoId);
      if (cached !== null) {
        setVertical(cached);
        return;
      }
      // ⚠️ 2026-12-06 실측: 곡 카드가 **서버 맵 도착 전에** 먼저 그려지면 오판이 굳는다.
      //    → 서버 맵(정답)을 **기다린 뒤** 캐시를 다시 본다.
      await loadFocusMap();
      const afterMap = getCachedVertical(videoId);
      if (afterMap !== null) {
        if (alive) setVertical(afterMap);
        return;
      }
      // 맵에 없음 = 판정 근거 없음 → **가로(16:9) 디폴트**(종호님 지시, 캔버스 추정은 쓰지 않는다).
      putCache(videoId, false);
      if (alive) setVertical(false);
    })();
    return () => {
      alive = false;
    };
  }, [videoId]);
  return vertical;
}

/**
 * 세로 썸네일용 이미지 클래스 — 좌우 블러를 잘라내고 꽉 채운다.
 * ⚠️ Tailwind 는 **소스에 리터럴로 등장하는 클래스만** CSS 로 생성한다 → 값을 템플릿으로 만들면
 *    클래스가 아예 생성되지 않아 조용히 무시된다(2026-10 실제로 겪음). 그래서 하드코딩한다.
 *    (값을 바꾸려면 이 상수와 VERTICAL_FILL_SCALE 을 함께 수정)
 */
export const VERTICAL_SCALE_CLASS = "kp-thumb-vertical";

export function thumbImgClass(vertical: boolean, extra = "transition-transform duration-300"): string {
  return vertical
    ? "object-cover " + extra + " " + VERTICAL_SCALE_CLASS
    : "object-cover " + extra + " group-hover:scale-105";
}

/**
 * 🎯 세로 영상 크롭: 세로로 **남기는 비율**(0.9 → 위/아래 합쳐 10%만 잘라냄).
 *    배율 k = 1 / 0.9 = 1.11.
 *    📐 4:5 카드(가로:세로 = 0.8)에서는 선명 스트립이 카드 폭의 약 **78%** 를 차지하고,
 *       남는 좌우 약 11%씩은 유튜브 썸네일 **자체의 블러**가 그대로 보인다 → "주변은 블러" 효과가 공짜.
 *       16:9 카드(히어로)에서는 같은 k 로 스트립 35% + 좌우 블러 (배너 표지 느낌).
 *    세로로 10%만 잘라내므로 얼굴이 잘릴 위험이 거의 없고, 포커스는 **어디를 자를지**만 정한다
 *    (대개 아래쪽 = 바닥/발 → 결과적으로 얼굴이 위쪽에 오는 프레이밍).
 */
export const KEEP_H_RATIO = 0.7;
export const FILL_SCALE = Math.round((1 / KEEP_H_RATIO) * 100) / 100; // 1.43
/** 데이터가 없을 때의 밴드 중심 — 아래(바닥·발)를 자르는 쪽이 안전하다 */
const DEFAULT_FOCAL = 0.42;

/** focal(0~1, 이미지 세로 위치) → transform-origin Y 비율 */
function tyForFocal(focal: number): number {
  const k = FILL_SCALE;
  const half = 1 / (2 * k); // 잘라낸 뒤 남는 밴드의 절반 높이 (0.4)
  const f = Math.min(Math.max(focal, half), 1 - half);
  const t = (f - half) / (1 - 1 / k);
  return Math.min(Math.max(t, 0), 1);
}

/* ------------------------------------------------------------------ *
 * 곡별 크롭(배율 + 세로 기준점) — 발행 시점에 계산된 값을 정적으로 받아온다
 *    (thumb-focus.json = DB charts.thumb_focus 를 스크립트가 내보낸 것)
 *    · focal: 얼굴(YuNet) 중심의 세로 위치(0~1) → ty 로 변환해 CSS 에 넘긴다
 *    값이 없으면: 캔버스 검출(세로 여부) + 기본값으로 폴백 — 화면은 항상 정상.
 * ------------------------------------------------------------------ */
export type ThumbFocus = { s: number; focal?: number; ty: number };

let focusMap: Record<string, ThumbFocus> = {};
let focusLoading: Promise<void> | null = null;

/** 곡별 크롭값 로드(앱당 1회). 로드된 곡은 '세로'로 표시해 캔버스 재검출을 건너뛴다. */
export function loadFocusMap(): Promise<void> {
  if (focusLoading) return focusLoading;
  focusLoading = (async () => {
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
      const res = await fetch(`${base}thumb-focus.json`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { map?: Record<string, ThumbFocus> };
      focusMap = data?.map ?? {};
      for (const [vid, f] of Object.entries(focusMap)) {
        // ⚠️ s 는 1280/(720*a) — 9:16→3.16 · 4:5→2.22 · 1:1→1.78 · 16:9→1.78.
        //    '세로'로 볼 것은 s>2.0(9:16·4:5)만. 1:1·16:9(1.78)까지 세로로 표시하면
        //    가로 영상을 4:5 패널로 잘라 오히려 잘못 보인다(2026-10 실측: 24CkWBcaeI4).
        // ⚠️ 맵에 있는 값은 **세로/아님 둘 다 확정**한다 — false 를 심지 않으면 그 영상들이
        //    '미판정'으로 남아 매 로드마다 캔버스 판정(썸네일 다운로드)을 다시 했다(실측: 16건·1.4MB).
        putCache(vid, !!(f && f.s > 2.0));
      }
    } catch {
      /* 폴백: 캔버스 검출 + CSS 기본값 */
    }
  })();
  return focusLoading;
}

/** 이미지에 꽂을 CSS 변수(--kp-s, --kp-ty). 데이터가 없어도 기본값을 돌려준다 */
export function focusVars(videoId?: string | null): CSSProperties {
  const f = videoId ? focusMap[videoId] : undefined;
  const focal = f?.focal ?? DEFAULT_FOCAL;
  return {
    "--kp-s": String(FILL_SCALE),
    "--kp-ty": `${(tyForFocal(focal) * 100).toFixed(1)}%`,
  } as CSSProperties;
}

/* ------------------------------------------------------------------ *
 * 🖼️ 유튜브 썸네일 **프레임 교체** — 공식 포스터가 뒤통수/로고만 나오는 곡 구제 (2026-11-29 종호님)
 *
 * 왜: 유튜브 공식 썸네일(mqdefault)은 **영상 제작사가 고른 포스터**라 바꿀 수 없지만,
 *   같은 영상의 **공식 프레임 변형**(mq1/mq2/mq3 = 영상 25/50/75% 지점)은 우리가 고를 수 있다.
 *   실측: NewJeans 'Attention' (Performance ver.) 공식 포스터 = 뒤통수 → `mq3` = 얼굴 클로즈업.
 *   → `public/thumb-frame.json` 의 `map[videoId] = 1|2|3` 으로 지정. 없으면 기존과 100% 동일(회귀 0).
 * ------------------------------------------------------------------ */
let frameMap: Record<string, number> = {};
let frameLoading: Promise<void> | null = null;

/** 프레임 지정 파일 로드 (앱 시작 시 1회 — MenuPage 의 loadFocusMap 과 같은 지점에서 호출) */
export function loadThumbFrames(): Promise<void> {
  if (frameLoading) return frameLoading;
  frameLoading = (async () => {
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
      const res = await fetch(`${base}thumb-frame.json`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { map?: Record<string, number> };
      const next: Record<string, number> = {};
      for (const [vid, f] of Object.entries(data?.map ?? {})) {
        const n = Number(f);
        if (vid && (n === 1 || n === 2 || n === 3)) next[vid] = n;
      }
      frameMap = next;
    } catch {
      /* 부가 기능 — 실패하면 기본 썸네일 */
    }
  })();
  return frameLoading;
}

export type YtThumbKind = "mq" | "hq" | "max";

/** 유튜브 썸네일 URL (프레임 교체 반영). videoId 가 없으면 null */
export function ytThumbUrl(videoId?: string | null, kind: YtThumbKind = "mq"): string | null {
  if (!videoId) return null;
  const f = frameMap[videoId];
  if (f && kind !== "max") return `https://img.youtube.com/vi/${videoId}/${kind}${f}.jpg`;
  const q = kind === "max" ? "maxresdefault" : kind === "hq" ? "hqdefault" : "mqdefault";
  return `https://img.youtube.com/vi/${videoId}/${q}.jpg`;
}
