import type { ChartNote } from "../store/gameStore";

export interface ChartData {
  version: 2;
  startOffset: number;
  bpm: number;
  notes: ChartNote[];
  keyMode?: 5 | 7;
  /**
   * 🐢 **간주(브레이킹) 구간** `[[t0, t1], ...]` — 곡 중간 무음/간주라 노트가 없는 구간 (Phase 5).
   *  플레이 중 이 구간에 들어가면 반투명 패널 + 스킵 버튼이 뜬다(자동 아님).
   */
  breaks?: [number, number][];
  /** 🎚 구간별 격자(BPM·앵커) — 브레이크·인트로 뒤에서도 마디가 다시 맞는다 */
  gridSegments?: { t: number; bpm: number; offset: number; bar0: number; cons?: number }[];
  /**
   * ♻️ **이식 구간**[lo, hi] — 기존에 발행한 채보에서 그대로 복사해 온 시간 범위(2026-11-09 종호님).
   *  에디터의 구간(🅰~🅱) 패널에서 **한 번에 선택**하기 위한 값(플레이는 영향 없음).
   *  서버 자동채보 JSON 의 `transplant.region_dst` 에서 읽고, 편집본(draft)에는 `transplantRange` 로 다시 쓴다.
   */
  transplantRange?: [number, number];
}

/** ♻️ 이식 구간 검증 — 숫자 쌍이고 hi>lo 일 때만 통과(그 외 null) */
export function sanitizeTransplantRange(raw: unknown): [number, number] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const lo = Number(raw[0]);
  const hi = Number(raw[1]);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo || lo < 0) return null;
  return [parseFloat(lo.toFixed(3)), parseFloat(hi.toFixed(3))];
}

/**
 * 🐢 간주 구간 검증/정규화 (2026-11-08 · Phase 5)
 *  - `[t0,t1]` 형태의 숫자 쌍만 통과
 *  - 최소 길이 **1.5초**(그보다 짧으면 간주로 볼 의미가 없다 — 스킵 버튼이 깜빡이기만 한다)
 *  - 음수 시작 금지 · 최대 20개 · 시간순 정렬
 *  ⚠️ 서버(자동채보)나 공유 URL 이 이상한 값을 보내도 게임이 깨지지 않게 여기서 한 번 더 거른다.
 */
export function sanitizeBreaks(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  const out: [number, number][] = [];
  for (const b of raw) {
    if (!Array.isArray(b) || b.length < 2) continue;
    const t0 = Number(b[0]);
    const t1 = Number(b[1]);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    if (t0 < 0 || t1 - t0 < 1.5) continue;
    out.push([parseFloat(t0.toFixed(3)), parseFloat(t1.toFixed(3))]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, 20);
}

export function chartToJson(
  notes: ChartNote[],
  startOffset = 0,
  bpm = 120,
  keyMode: 5 | 7 = 7,
  gridSegments?: { t: number; bpm: number; offset: number; bar0: number; cons?: number }[],
  breaks?: [number, number][],
  transplantRange?: [number, number] | null,
): string {
  const data: ChartData = { version: 2, startOffset, bpm, notes, keyMode };
  // 🎚 격자 세그먼트(구간별 BPM·앵커) — 있으면 저장/발행 JSON 에 함께 실어 보낸다
  if (gridSegments && gridSegments.length) data.gridSegments = gridSegments;
  // 🐢 **간주(브레이크) 구간** — ⚠️ 2026-11-08 발견: 여기서 안 실어 보내서 에디터가 저장/발행할 때마다
  //    브레이크가 사라졌다(종호님 *"브레이크 포인트도 적용도 안 됐는데"*). 반드시 포함한다.
  const br = (breaks ?? []).filter((b) => Array.isArray(b) && b.length === 2 && b[1] > b[0]);
  if (br.length) data.breaks = br;
  // ♻️ 이식 구간 — 편집본을 다시 열어도 '자동 선택' 버튼이 살아 있게 함께 저장한다
  const tr = sanitizeTransplantRange(transplantRange ?? undefined);
  if (tr) data.transplantRange = tr;
  return JSON.stringify(data, null, 2);
}

export function parseChartData(json: string): { notes: ChartNote[]; startOffset: number; bpm: number; keyMode: 5 | 7; breaks: [number, number][]; gridSegments: { t: number; bpm: number; offset: number; bar0: number; cons?: number }[]; transplantRange: [number, number] | null } {
  try {
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed)) {
      return { notes: parsed.filter(isValidNote), startOffset: 0, bpm: 120, keyMode: 7, breaks: [], gridSegments: [], transplantRange: null };
    }
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.notes)) {
      return {
        notes: parsed.notes.filter(isValidNote),
        startOffset: typeof parsed.startOffset === "number" ? parsed.startOffset : 0,
        bpm: typeof parsed.bpm === "number" ? parsed.bpm : 120,
        /**
         * 🔢 키 모드 — 편집기 포맷(`keyMode`)을 우선하고, **없으면 생성 파이프라인의 `km` 를 존중**한다.
         *  ⚠️ 예전엔 `km` 을 무시하고 무조건 7 로 떨어졌다 → **5키로 만든 채보가 에디터·게임에서
         *     7키(6·7레인에 노트 없음)로 보였다**(2026-12-08 종호님 제보: "5키로 만들었는데 갑자기 7키 전환").
         */
        keyMode:
          parsed.keyMode === 5 || parsed.keyMode === 7
            ? parsed.keyMode
            : parsed.km === 5
              ? 5
              : 7,
        // 🐢 간주 구간 (Phase 5) — 서버 `breaks` 를 그대로 받되 여기서 한 번 검증한다
        breaks: sanitizeBreaks(parsed.breaks),
        gridSegments: Array.isArray(parsed.gridSegments)
          ? parsed.gridSegments.filter(
              (s: unknown): s is { t: number; bpm: number; offset: number; bar0: number } =>
                !!s && typeof s === "object" && Number.isFinite((s as { bpm?: number }).bpm),
            )
          : [],
        // ♻️ 이식 구간 — 편집본(`transplantRange`) 우선, 없으면 서버 JSON 의 `transplant.region_dst`
        transplantRange:
          sanitizeTransplantRange(parsed.transplantRange) ??
          sanitizeTransplantRange((parsed.transplant as { region_dst?: unknown } | undefined)?.region_dst),
      };
    }
    return { notes: [], startOffset: 0, bpm: 120, keyMode: 7, breaks: [], gridSegments: [], transplantRange: null };
  } catch {
    return { notes: [], startOffset: 0, bpm: 120, keyMode: 7, breaks: [], gridSegments: [], transplantRange: null };
  }
}

export function parseChart(json: string): ChartNote[] {
  return parseChartData(json).notes;
}

function isValidNote(n: unknown): n is ChartNote {
  return (
    n !== null &&
    typeof n === "object" &&
    typeof (n as ChartNote).time === "number" &&
    typeof (n as ChartNote).key === "number" &&
    (n as ChartNote).key >= 1 &&
    (n as ChartNote).key <= 7
  );
}

export function generateDummyChart(durationSeconds = 120, keyMode: 5 | 7 = 7): ChartNote[] {
  const notes: ChartNote[] = [];
  const BPM = 128;
  const beatInterval = 60 / BPM;
  const K = keyMode;

  const patterns7 = [
    [1, 2, 3, 4, 5, 6, 7],
    [1, 3, 5, 7, 2, 4, 6],
    [4, 3, 2, 1, 5, 6, 7],
    [1, 4, 7, 4, 1, 4, 7],
    [2, 4, 6, 4, 2, 4, 6],
    [1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2],
    [3, 3, 5, 5, 7, 7, 4, 4],
    [1, 5, 2, 6, 3, 7, 4],
  ];
  const patterns5 = [
    [1, 2, 3, 4, 5],
    [1, 3, 5, 3, 1],
    [5, 4, 3, 2, 1],
    [1, 3, 5, 3, 2, 4],
    [2, 4, 2, 4, 3],
    [1, 2, 3, 4, 5, 4, 3, 2],
    [3, 3, 5, 5, 1, 1, 3],
    [1, 4, 2, 5, 3],
  ];
  const patterns = K === 5 ? patterns5 : patterns7;

  let time = 2.0;
  let patternIdx = 0;
  let noteInPattern = 0;

  while (time < durationSeconds - 2) {
    const pattern = patterns[patternIdx % patterns.length];
    const key = pattern[noteInPattern % pattern.length];
    notes.push({ time: parseFloat(time.toFixed(3)), key });

    const addDouble = Math.random() < 0.12;
    if (addDouble) {
      let doubleKey = ((key + 2) % K) + 1;
      if (doubleKey === key) doubleKey = ((key + 1) % K) + 1;
      notes.push({ time: parseFloat(time.toFixed(3)), key: doubleKey });
    }

    const density = time < 30 ? 1 : time < 60 ? 0.85 : time < 90 ? 0.7 : 0.6;
    const interval = beatInterval * (Math.random() < density ? 0.5 : 1.0);
    time += interval * (0.9 + Math.random() * 0.2);

    noteInPattern++;
    if (noteInPattern % pattern.length === 0) {
      patternIdx++;
      noteInPattern = 0;
    }
  }

  return notes.sort((a, b) => a.time - b.time);
}

export const LANE_KEYS = ["A", "S", "D", "SP", "L", ";", "'"];
export const LANE_KEY_CODES = ["KeyA", "KeyS", "KeyD", "Space", "KeyL", "Semicolon", "Quote"];
export const LANE_COLORS = ["#ff5fa2", "#b98cff", "#ff5fa2", "#ffffff", "#ff5fa2", "#b98cff", "#ff5fa2"];
export const LANE_COLORS_DIM = ["#ff5fa244", "#b98cff44", "#ff5fa244", "#ffffff44", "#ff5fa244", "#b98cff44", "#ff5fa244"];

/** 5K 기본 키 (2026-09 사용자 요청): A · S · SPACE · L · ; */
export const LANE_KEYS_5K = ["A", "S", "SP", "L", ";"];
export const LANE_KEY_CODES_5K = ["KeyA", "KeyS", "Space", "KeyL", "Semicolon"];
export const LANE_COLORS_5K = ["#b98cff", "#ff5fa2", "#ffffff", "#ff5fa2", "#b98cff"];
export const LANE_COLORS_DIM_5K = ["#b98cff44", "#ff5fa244", "#ffffff44", "#ff5fa244", "#b98cff44"];

/**
 * 🎹 레인 키 매핑 — `KeyboardEvent.code` 배열. 사용자가 설정(SettingsModal)에서 바꿀 수 있다.
 * 저장 위치: `configStore.laneKeyMap`(localStorage `keybeat_config`).
 * 값이 비었거나 개수/중복이 어긋나면(설정 손상) 기본값으로 안전하게 되돌린다.
 */
export interface LaneKeyMap {
  "5": string[];
  "7": string[];
}

export function defaultLaneKeyMap(): LaneKeyMap {
  return { "5": [...LANE_KEY_CODES_5K], "7": [...LANE_KEY_CODES] };
}

export function resolveLaneKeyCodes(keyMode: 5 | 7, map?: Partial<LaneKeyMap> | null): string[] {
  const slot = keyMode === 5 ? "5" : "7";
  const fallback = [...(keyMode === 5 ? LANE_KEY_CODES_5K : LANE_KEY_CODES)];
  const custom = map?.[slot];
  if (!Array.isArray(custom) || custom.length !== fallback.length) return fallback;
  if (custom.some((c) => typeof c !== "string" || !c)) return fallback;
  if (new Set(custom).size !== custom.length) return fallback;
  return [...custom];
}

/** `KeyboardEvent.code` → 화면에 보여줄 짧은 표기 (A, SP, ;, ← …) */
const KEY_CODE_LABELS: Record<string, string> = {
  Space: "SP",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Enter: "↵",
  Backspace: "⌫",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ShiftLeft: "L⇧",
  ShiftRight: "R⇧",
  NumpadAdd: "N+",
  NumpadSubtract: "N-",
  NumpadMultiply: "N*",
  NumpadDivide: "N/",
  NumpadDecimal: "N.",
  NumpadEnter: "N↵",
};

export function keyCodeLabel(code: string): string {
  if (KEY_CODE_LABELS[code]) return KEY_CODE_LABELS[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "N" + code.slice(6);
  return code;
}

export function resolveLaneKeys(keyMode: 5 | 7, map?: Partial<LaneKeyMap> | null): string[] {
  return resolveLaneKeyCodes(keyMode, map).map(keyCodeLabel);
}

/**
 * 키 설정에서 **바인딩 금지**할 코드 — 시스템/브라우저 단축키라 게임 키로 쓰면
 * 설정 창이 닫히거나(Ctrl/Alt/Meta) 탭 이동(Tab) 등이 일어난다.
 */
export function isBindableKeyCode(code: string): boolean {
  if (!code || code === "Unidentified") return false;
  if (/^F([1-9]|1[0-2])$/.test(code)) return false;
  if (/^(Control|Alt|Meta|OS)(Left|Right)?$/.test(code)) return false;
  if (/^(Audio|Media|Browser|Launch)/.test(code)) return false;
  return !["Escape", "Tab", "CapsLock", "ContextMenu", "PrintScreen", "ScrollLock", "Pause", "Insert"].includes(code);
}

export function getLaneKeys(keyMode: 5 | 7) {
  return resolveLaneKeys(keyMode);
}
export function getLaneKeyCodes(keyMode: 5 | 7) {
  return resolveLaneKeyCodes(keyMode);
}
export function getLaneColors(keyMode: 5 | 7) {
  return keyMode === 5 ? LANE_COLORS_5K : LANE_COLORS;
}

export const BASE_NOTE_FALL_TIME = 1.8;
export const NOTE_FALL_TIME = 1.8;
/**
 * 캔버스(레인) 바닥 판정 존 높이(px, CSS 기준).
 * NoteCanvas(노트 그리기)와 HitVfxCanvas(히트 이펙트)가 **반드시 같은 값**을 써야
 * 이펙트가 판정선에서 터진다. (예전에는 VFX가 80을 따로 써서 이펙트가 40px 위에서 터졌다)
 */
export const KEY_ZONE_HEIGHT = 120;
/** 판정 창 — 2026-10 사용자 요청으로 2차 완화(70/110/160 → 90/140/200 → **110/170/230ms**).
 *  ⚠️ MISS(230ms)가 1/8 간격(빠른 BPM에서 150ms)보다 훨씬 커져 창이 크게 겹친다 →
 *     그때는 반드시 **가장 이른 노트부터 소비(FIFO)** 해야 미스가 안 난다(gameStore.processPlayHit 참고). */
export const PERFECT_WINDOW = 0.11;
export const GREAT_WINDOW = 0.17;
export const MISS_WINDOW = 0.23;

/** 1단계(박자 듣기) 최대 시간(초) — 이보다 짧은 곡은 곡 전체를 듣는다 */
export const TEMPO_STAGE_MAX_SEC = 30;

/**
 * 1단계(박자 듣기) 목표 시간 = min(30초, 영상 길이).
 * 영상 길이를 못 읽었거나 3초 이하면 기본 30초로 둔다.
 */
export function tempoStageTarget(durationSec: number, maxSec: number = TEMPO_STAGE_MAX_SEC): number {
  if (!Number.isFinite(durationSec) || durationSec <= 3) return maxSec;
  return Math.min(maxSec, Math.floor(durationSec));
}

/**
 * 롱노트 홀드 틱 간격 = 16분음표(1/4박).
 * 누르고 있는 동안 이 간격마다 틱이 발생해 콤보가 이어진다.
 *
 * ⚠️ BPM이 0/누락/비정상인 채보(커뮤니티에 BPM 없이 발행된 채보)가 실제로 있다.
 *    예전 `60 / Math.max(1, bpm) / 4`는 bpm=0일 때 **틱 간격 15초**가 되어
 *    "롱노트를 아무리 잡고 있어도 콤보가 안 오른다"로 보였다(사용자 신고).
 *    → 비정상 BPM은 120(0.125초 = 16분음표)으로 폴백한다.
 */
export function holdTickInterval(bpm: number): number {
  const safe =
    Number.isFinite(bpm) && bpm >= 40 && bpm <= 300 ? bpm : 120;
  return 60 / safe / 4;
}

// ─────────────────────────────────────────────────────────────
// 박자(템포) 자동 셋업 — 탭 몇 번으로 BPM + 그리드 오프셋을 한 번에
// ─────────────────────────────────────────────────────────────

export interface TapRecord {
  /** performance.now()/1000 — 리듬 간격 측정용(플레이어 지연 영향 없음) */
  wall: number;
  /** 비디오 재생 시각(초) — 그리드 오프셋 산출용 */
  video: number;
}

export interface TapTempoResult {
  bpm: number;
  /** 비트 그리드의 시작 시각(초) — startOffset로 그대로 사용 */
  offset: number;
  tapCount: number;
  /** 이상치 제거 후 실제 사용된 간격 수 */
  usedCount: number;
  /** 탭 정확도(중앙값 대비 흩어진 정도, ms). 작을수록 안정적 */
  spreadMs: number;
  confidence: "ok" | "low";
  /** 🔻 역산 앵커 — 그리드의 1박 기준으로 삼은 탭(원본 taps 배열 인덱스) */
  anchorIndex: number;
  /** 그 탭의 실제 탭 시각(초) */
  anchorVideo: number;
  /** 회귀 추정으로 보정된 앵커 박의 시각(초) — 사람 손떨림 ±수십ms 제거 */
  anchorBeat: number;
}

export interface TapTempoOptions {
  /**
   * 그리드 기준(1박)으로 삼을 탭 — 원본 taps 배열 인덱스.
   * ⚠️ 기본은 첫 유효 탭이다. 즉 "영상 0초"가 아니라 **유저가 탭하기 시작한 지점**이 그리드의 기준이 된다.
   * 첫 탭이 잘못됐으면(잘못된 구간에서 시작했거나 딴 박자였으면) 이 값만 바꿔 재역산한다.
   */
  anchorIndex?: number;
}

/**
 * 격자 위상을 [0, beat) 범위로 접는다(같은 격자를 대표하는 다른 표현).
 * ⚠️ 기본 역산은 **접지 않는다**: startOffset은 'Sync' 버튼과 같은 의미(절대 영상 시각)여야
 *    유저가 "Start 4.000s"를 보고 이해할 수 있다. 이 함수는 위상 비교/검증용 유틸이다.
 */
export function foldOffset(anchorSec: number, beat: number): number {
  if (!(beat > 0)) return Math.max(0, parseFloat(anchorSec.toFixed(3)));
  const k = Math.floor(anchorSec / beat);
  let off = anchorSec - k * beat;
  if (off < 0) off += beat;
  if (beat - off < 1e-6) off = 0;
  return parseFloat(off.toFixed(3));
}

/**
 * 🔻 역산의 정의식 — 앵커(첫 탭 등)를 그리드의 **1박**으로 삼은 격자 시작점.
 *
 * 반환값은 앵커 시각 그대로(절대 초)다. 영상 0초는 계산에 전혀 들어가지 않고,
 * 격자는 이 지점에서 beat 간격으로 **양방향**으로 깔리므로 앞 구간 노트도 같은 격자에 붙는다.
 * `computeTapTempo`는 이를 회귀 보정값(anchorBeat)에 적용한다.
 */
export function anchorOffset(anchorSec: number, bpm: number): number {
  if (!(bpm > 0)) return Math.max(0, parseFloat(anchorSec.toFixed(3)));
  return Math.max(0, parseFloat(anchorSec.toFixed(3)));
}

/** 사람 탭 BPM을 음악적으로 쓸 만한 범위(70~200)로 정규화 */
function normalizeTempo(bpm: number): number {
  let b = bpm;
  while (b < 70) b *= 2;
  while (b > 200) b /= 2;
  return b;
}

/**
 * 탭 시각들로 BPM과 그리드 오프셋을 추정한다.
 * - BPM: 월클록 간격의 중앙값 기준으로 ±25% 밖의 이상치를 버리고 평균 → 안정적
 * - offset: 첫 탭 위치에서 시작해 각 탭의 비트 위상(circular mean)만큼 보정
 */
export function computeTapTempo(taps: TapRecord[], opts?: TapTempoOptions): TapTempoResult | null {
  if (taps.length < 4) return null;

  // 1) 선형회귀(최소제곱)로 비트 간격 추정 — 단순 평균 IOI보다 노이즈/이상치에 강하다
  const fitLine = (idx: number[]) => {
    const n = idx.length;
    if (n < 3) return null;
    const mi = idx.reduce((a, b) => a + b, 0) / n;
    const mt = idx.reduce((a, i) => a + taps[i].wall, 0) / n;
    let num = 0;
    let den = 0;
    for (const i of idx) {
      num += (i - mi) * (taps[i].wall - mt);
      den += (i - mi) ** 2;
    }
    if (den <= 0) return null;
    const slope = num / den;
    const intercept = mt - slope * mi;
    const residuals = idx.map((i) => taps[i].wall - (intercept + slope * i));
    const mean = residuals.reduce((a, b) => a + b, 0) / residuals.length;
    const variance =
      residuals.reduce((a, b) => a + (b - mean) ** 2, 0) / residuals.length;
    return { slope, intercept, residuals, spread: Math.sqrt(variance) };
  };

  let allIdx = taps.map((_, i) => i);
  let line = fitLine(allIdx);
  if (!line || !(line.slope > 0.12 && line.slope < 3)) return null;

  // 2) 회귀선에서 크게 벗어난 탭(딴 박자/딴 손가락) 제거 후 재적합
  const tol = Math.max(0.05, line.slope * 0.25);
  const keptIdx = allIdx.filter((i) => Math.abs(line!.residuals[i]) <= tol);
  if (keptIdx.length >= 3) {
    const refit = fitLine(keptIdx);
    if (refit && refit.slope > 0.12 && refit.slope < 3) {
      line = refit;
      allIdx = keptIdx;
    }
  }

  const beatRaw = line.slope;
  const bpmRaw = normalizeTempo(60 / beatRaw);
  const rounded = Math.round(bpmRaw * 10) / 10;
  const bpm = Math.abs(rounded - Math.round(rounded)) < 0.2 ? Math.round(rounded) : rounded;

  // 3) 🔻 그리드 오프셋 = **앵커(첫 탭) 기준 역산**
  //    예전엔 모든 탭의 위상 평균(circular mean)을 썼는데, 뒤쪽 탭이 흔들리면 그리드 전체가 밀렸다.
  //    이제는 "유저가 이 박자로 간다"고 고른 탭 하나를 정확히 격자선에 놓고 0초 방향으로 되짚는다
  //    → 영상 0초를 신뢰하지 않고, 앞쪽의 잘못 편집된 구간에도 그리드가 끌려가지 않는다.
  const beat = 60 / bpm;

  /** 비디오 시각 도메인 회귀 — 앵커 박의 정확한 시각을 추정(사람 손떨림 제거) */
  const fitVideo = (idx: number[]) => {
    const n = idx.length;
    if (n < 2) return null;
    const mi = idx.reduce((a, b) => a + b, 0) / n;
    const mv = idx.reduce((a, i) => a + taps[i].video, 0) / n;
    let num = 0;
    let den = 0;
    for (const i of idx) {
      num += (i - mi) * (taps[i].video - mv);
      den += (i - mi) ** 2;
    }
    if (den <= 0) return null;
    const slope = num / den;
    return { slope, intercept: mv - slope * mi };
  };

  const wanted = typeof opts?.anchorIndex === "number" ? opts.anchorIndex : allIdx[0];
  const anchorIndex = allIdx.includes(wanted) ? wanted : allIdx[0];
  const anchorVideo = taps[anchorIndex].video;

  const vfit = fitVideo(allIdx);
  const vSlope = vfit ? vfit.slope : NaN;
  // 영상이 탭하는 동안 제대로 흐르지 않았으면(슬로프가 beat와 동떨어짐) 탭 원시 시각으로 폴백
  const anchorBeat =
    vfit && vSlope > beat * 0.6 && vSlope < beat * 1.6
      ? vfit.intercept + vSlope * anchorIndex
      : anchorVideo;
  // 그리드 시작 = 앵커 박의 시각(절대 초). 예전처럼 '모든 탭의 위상 평균'을 쓰지 않는다 →
  // 앵커 탭이 곧 1박이고, 격자는 거기서 양방향(뒤로도)으로 깔린다. 영상 0초는 신뢰하지 않는다.
  const offset = Math.max(0, anchorBeat);

  // 4) 안정도: 탭 간격의 흩어짐(ms). 작을수록 정확한 BPM
  const spreadMs = Math.round(line.spread * 1000);

  return {
    bpm,
    offset: parseFloat(offset.toFixed(3)),
    tapCount: taps.length,
    usedCount: allIdx.length,
    spreadMs,
    confidence: allIdx.length >= 6 && spreadMs <= 60 ? "ok" : "low",
    anchorIndex,
    anchorVideo: parseFloat(anchorVideo.toFixed(3)),
    anchorBeat: parseFloat(anchorBeat.toFixed(3)),
  };
}

/** 정박 스냅 격자 — beat 단위 (1 = 1/4박, 0.5 = 1/8박, 0.25 = 1/16박) */
export const SNAP_UNITS: { label: string; beats: number }[] = [
  { label: "1/4", beats: 1 },
  { label: "1/8", beats: 0.5 },
  { label: "1/16", beats: 0.25 },
];
/** 기본 격자 = 1/8박 (정박 위주로 가까운 쪽에 붙임) */
export const DEFAULT_SNAP_BEATS = 0.5;
/** 격자선에서 이 비율보다 멀리 떨어진 노트는 건드리지 않는다 (의도한 엇박 보존) */
export const SNAP_TOLERANCE_RATIO = 0.45;

/** 이 정도 시간차면 같은 화음으로 본다(스냅이 화음을 뭉개도 OK / 트릴은 보존) */
export const SNAP_CHORD_EPS = 0.06;

/**
 * 시각을 가장 가까운 정박 격자선으로 붙인다.
 * 격자 간격의 `toleranceRatio`(기본 45%)보다 멀리 있으면 그대로 둔다 —
 * "가까운 쪽으로 어느 정도"만 스냅하고, 일부러 넣은 엇박은 살린다.
 */
export function snapTimeToGrid(
  time: number,
  bpm: number,
  offset: number,
  unitBeats: number = DEFAULT_SNAP_BEATS,
  toleranceRatio: number = SNAP_TOLERANCE_RATIO,
): number {
  if (bpm <= 0 || unitBeats <= 0) return time;
  const step = (60 / bpm) * unitBeats;
  const idx = Math.round((time - offset) / step);
  const snapped = offset + idx * step;
  if (Math.abs(snapped - time) > step * toleranceRatio) return time;
  return Math.max(0, parseFloat(snapped.toFixed(3)));
}

/**
 * 노트 하나를 정박 격자에 맞춘다 (롱노트 duration도 칸 단위로 반올림).
 * `taken`(시각 → {key, 원본시각})을 넘기면, **다른 레인 + 시간차가 큰** 노트와 같은 시각이 되는 스냅은
 * 취소하고 원본 시각을 유지한다 → 빠른 트릴(ABAB)이 화음(AB 동시)으로 뭉개지지 않는다.
 */
export function snapNoteToGrid(
  note: ChartNote,
  bpm: number,
  offset: number,
  unitBeats: number = DEFAULT_SNAP_BEATS,
  toleranceRatio: number = SNAP_TOLERANCE_RATIO,
  taken?: Map<string, { key: number; time: number }>,
): ChartNote {
  if (bpm <= 0 || unitBeats <= 0) return note;
  const step = (60 / bpm) * unitBeats;
  let time = snapTimeToGrid(note.time, bpm, offset, unitBeats, toleranceRatio);
  if (taken) {
    const owner = taken.get(time.toFixed(3));
    if (owner && owner.key !== note.key && Math.abs(note.time - owner.time) > SNAP_CHORD_EPS) {
      time = note.time; // 트릴 보존 (화음 의도였다면 시간차가 SNAP_CHORD_EPS 이하)
    }
    taken.set(time.toFixed(3), { key: note.key, time: note.time });
  }
  const next: ChartNote = { ...note, time };
  if (typeof note.duration === "number" && note.duration > 0) {
    const steps = Math.max(1, Math.round(note.duration / step));
    next.duration = parseFloat((steps * step).toFixed(3));
  }
  return next;
}

/**
 * 녹음된 노트를 BPM 그리드에 스냅(양자화)한다.
 * 사람이 탭한 시각은 ±수십 ms 흔들려서, 그리드에 붙여주면 박자가 훨씬 정갈해진다.
 * - time: offset 기준 `unitBeats` 격자(기본 1/8박)로 반올림 — 45% 넘게 벗어나면 유지
 * - duration(롱노트): 최소 1칸, 칸 단위 반올림
 * - 스냅 후 같은 (time,key) 중복은 제거
 */
export function snapNotesToGrid(
  notes: ChartNote[],
  bpm: number,
  offset: number,
  unitBeats: number = DEFAULT_SNAP_BEATS,
  toleranceRatio: number = SNAP_TOLERANCE_RATIO,
): ChartNote[] {
  if (bpm <= 0 || notes.length === 0) return notes;
  const seen = new Set<string>();
  const taken = new Map<string, { key: number; time: number }>();
  const out: ChartNote[] = [];
  for (const n of [...notes].sort((a, b) => a.time - b.time)) {
    const next = snapNoteToGrid(n, bpm, offset, unitBeats, toleranceRatio, taken);
    const dedupeKey = `${n.key}:${next.time.toFixed(3)}`;
    if (seen.has(dedupeKey)) continue; // 스냅으로 겹쳐진 노트는 하나만 남김
    seen.add(dedupeKey);
    out.push(next);
  }
  return out;
}

/** 그리드 이동(1/2 ↔ ×2) 시 같은 위치가 유지되도록 배율만 바꾼다 */
export function scaleTempo(bpm: number, factor: 0.5 | 2): number {
  const v = bpm * factor;
  return Math.abs(v - Math.round(v)) < 0.2 ? Math.round(v) : Math.round(v * 10) / 10;
}
