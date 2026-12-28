import { Router, type IRouter } from "express";
import { pickLang, msg } from "../i18n";
import fs from "node:fs";
import path from "node:path";
import {
  listCharts,
  getChart,
  insertChart,
  incrementCounter,
  decrementCounter,
  bumpOncePerDay,
  hasInteraction,
  recordInteraction,
  hasDevicePlayedChart,
  hashScoreVid,
  clearInteraction,
  recordVisit,
  getDailyLikeCounts,
  getBoostPenalties,
  saveBoostSnapshot,
  getBoostSnapshot,
  applyBoostPenalty,
  getDau,
  kstDay,
  type ChartRow,
} from "@workspace/db";
import {
  requireAnyCode,
  isHttpUrl,
  codeTier,
  allowedBetaCodes,
  allowedSubmitCodes,
} from "../middlewares/betaGate";
import { rateLimit, clientIp } from "../middlewares/rateLimit";
import { sharePageHandler } from "../lib/sharePage";
import { chartDifficulty } from "../lib/difficulty";

const router: IRouter = Router();

/**
 * 📱 기기 키 — 클라이언트가 보내는 익명 기기ID(x-device-id, 랭킹/DAU와 같은 vid)를
 * 해시해 `dev:<해시>` 로 쓴다. 원본 ID는 저장하지 않는다.
 * 헤더가 없으면(옛 캐시 클라이언트) null → 호출 쪽에서 IP로 폴백한다.
 */
function deviceKey(req: { headers: Record<string, unknown> }): string | null {
  const raw = String(req.headers["x-device-id"] ?? "").trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(raw)) return null;
  return `dev:${hashScoreVid(raw)}`;
}

// 📊 DAU 집계: 익명 브라우저 ID만 받아 하루 1회 카운트 (IP·개인정보 저장 안 함)
//    🆕 2026-12-05: 유입경로(`ref`)도 함께 받아 저장한다 — 쇼츠/itch/HN 등 채널별 유입을 나중에 볼 수 있다.
router.post("/visit", (req, res) => {
  const vid = String((req.body ?? {}).vid ?? "").slice(0, 80);
  const ref = String((req.body ?? {}).ref ?? "").slice(0, 40);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(vid)) {
    res.status(400).json({ ok: false, error: "invalid_vid" });
    return;
  }
  res.json({ ok: true, counted: recordVisit(vid, ref) });
});

// 📊 DAU 조회: 오늘 + 최근 N일
router.get("/stats/dau", (req, res) => {
  const days = Math.min(90, Math.max(1, Number(req.query.days ?? 14) || 14));
  const rows = getDau(days);
  const today = rows.find((r) => r.day === kstDay()) ?? { day: kstDay(), users: 0 };
  const last7 = rows.slice(0, 7);
  const avg7 = last7.length
    ? Math.round((last7.reduce((s, r) => s + r.users, 0) / last7.length) * 10) / 10
    : 0;
  res.json({ today, rows, avg7 });
});

/** 로컬/사설/더미 오리진 판별 — 이런 shareUrl은 외부 사용자가 열 수 없다 */
function isLocalOrDummyOrigin(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".test") ||
      host.endsWith(".invalid") ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
}

/** 터널이 띄운 현재 공개 주소 (logs/current-url.txt). 없으면 null */
function tunnelPublicUrl(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "../../logs/current-url.txt"),
    path.resolve(process.cwd(), "logs/current-url.txt"),
  ];
  for (const c of candidates) {
    try {
      const url = fs.readFileSync(c, "utf-8").trim();
      if (/^https?:\/\/[^\s]+$/.test(url)) return url.replace(/\/+$/, "");
    } catch {
      /* 다음 후보 */
    }
  }
  return null;
}

/** 요청이 들어온 실제 오리진(프록시 뒤여도 공개 주소가 잡히도록) */
function requestOrigin(req: {
  protocol: string;
  get(name: string): string | undefined;
}): string {
  const rawHost = req.get("x-forwarded-host") || req.get("host") || "";
  const proto = req.get("x-forwarded-proto") || req.protocol || "https";
  if (
    !rawHost ||
    /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(rawHost)
  ) {
    // 로컬에서 발행한 경우: 터널 공개 주소가 있으면 그것을 쓴다 (공유 링크가 살아있도록)
    return tunnelPublicUrl() ?? "https://kpopin.app";
  }
  // https인데 개발용 포트(:8080 등)가 박혀 있으면 공유 링크가 깨지므로 제거
  let host = rawHost;
  if (proto === "https") {
    const m = rawHost.match(/^(.*):(\d+)$/);
    if (
      m &&
      ["80", "3000", "5000", "8000", "8080", "8443", "9000"].includes(m[2])
    ) {
      host = m[1];
    }
  }
  return `${proto}://${host}`;
}

/** shareUrl 오리진이 로컬/더미면 요청 오리진으로 치환해 공유 가능하게 만든다 */
function normalizeShareUrl(
  shareUrl: string,
  req: Parameters<typeof requestOrigin>[0],
): string {
  if (!isLocalOrDummyOrigin(shareUrl)) return shareUrl;
  try {
    const src = new URL(shareUrl);
    const base = new URL(requestOrigin(req));
    src.protocol = base.protocol;
    // 주의: Node의 URL.host setter는 기존 포트를 지우지 않는다 → hostname/port를 따로 설정
    src.hostname = base.hostname;
    src.port = base.port;
    return src.toString();
  } catch {
    return shareUrl;
  }
}

/** shareUrl의 ?chart=<base64 JSON> 파라미터를 디코드해 canonical chart_data로 변환 */
function decodeChartDataFromShareUrl(shareUrl: string): string | null {
  try {
    const param = new URL(shareUrl).searchParams.get("chart");
    if (!param) return null;
    const json = decodeURIComponent(
      escape(
        Buffer.from(param.replace(/ /g, "+"), "base64").toString("binary"),
      ),
    );
    const payload = JSON.parse(json);
    if (!Array.isArray(payload.notes) || payload.notes.length === 0)
      return null;
    return JSON.stringify({
      title: typeof payload.title === "string" ? payload.title : "Shared Chart",
      artist: typeof payload.artist === "string" ? payload.artist : "Unknown",
      bpm: Number(payload.bpm) || 120,
      vid: payload.vid ?? null,
      offset: Number(payload.offset) || 0,
      km: payload.km === 5 ? 5 : 7,
      notes: payload.notes,
    });
  } catch {
    return null;
  }
}

/**
 * 주차 키: **KST 일요일 00:00 시작** 기준.
 * ⚠️ 2026-12-20: 서버 컨테이너는 UTC라 로컬 시간으로 계산하면 일요일 00:00~09:00 KST에
 *    프런트(KST 기기)와 주차 키가 어긋났다 — 추천은 옛 주 버킷에 기록되는데 카드는
 *    새 주 버킷을 조회해 0으로 보였다. 프런트 utils/week.ts와 동일한 KST 고정 식으로 통일.
 *    주번호 자체는 기존과 연속된다(2026-12-13 주 = W2971, 12-20 주 = W2972).
 */
function getWeekKey(nowMs: number = Date.now()): string {
  const kst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const sundayUtc = Date.UTC(
    kst.getUTCFullYear(),
    kst.getUTCMonth(),
    kst.getUTCDate() - kst.getUTCDay(),
  );
  const weekNum = Math.floor(sundayUtc / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}

/**
 * 주간 랭킹 비교자.
 *
 * 🆕 **2026-11-15 종호님 확정 — 주간 스코어링 개편**
 *   `score = 좋아요 일별점수(오늘 10·어제 5·그저께 3·4일째부터 0, 롱폼 2배) + 주간플레이 × 0.5 × 신곡배수(18→등차→7일째 1)` (2026-12-20 개편)
 *   🆕 **2026-12-11 종호님 재조정** — *"조회수 비중을 조금 낮추고 추천 비중을 강화하고,
 *     조회수 기반 신곡 부스트를 더 강화"* + *"고인물만 계속 띄우지 말고 top-3가 바뀌었으면"*
 *     · 추천 5 → **10** · 기본 플레이 1 → **0.5** · 신곡 배수 2 → **6부터 하루 단위 감쇠**
 *     · 실측 효과(이번 주): 1위 고인물(체포하겠어) → **신곡 2곡이 1·2위**, 3위가 고인물.
 *       4주 top-3 비교에서 **1위 변경 4/4**(종전 3/4).
 *     · 이전 문구(11-15): `score = 주간추천 × 5 + 주간플레이 × (신곡이면 2, 아니면 1)`
 *   · **신곡 배수** = 발행일(`charts.published_at`)로부터 **하루마다 한 단계씩 감쇠** — 아래 `NEW_CHART_DAILY_MULT`
 *     (2026-12-16: 시작 배수 6 → **10**, 나이 판정은 수정일이 아닌 **발행일 기준**으로 변경 — 채보 수정으로 부스트 재부여 안 됨)
 *   · 점수가 같으면 → 주간 추천 → 주간 플레이 → 최신순(수정일 기준)
 *
 * ⚠️ 왜 바꿨나 (2026-11-15 종호님: *"추천이 별로 없으니 오래된 곡이 유리한거같은데?"*)
 *   예전엔 **주간 추천 desc → 누적 플레이 desc** 였다. 추천이 거의 안 쌓이는 현실에서
 *   실질 1순위가 **누적 플레이**가 되어, 초기화되지 않는 누적치를 많이 가진 **오래된 곡이 계속 유리**했다.
 *   → 누적 play 를 **주간 플레이**(매주 초기화)로 교체하고, 신곡에 ×2 부스트를 준다.
 *   (참고: 그 이전엔 `weeklyLikes*5 + weeklyPlays` 가중합이었는데, 그때는 추천 0·플레이 6 이
 *    추천 1·플레이 0 을 이기는 문제가 있어 사전식 비교로 바꿨던 것이다.)
 */
const NEW_CHART_BOOST_DAYS = 7;
/** 기본 플레이 가중 (2026-12-11: 1 → 0.5, "조회수 비중 낮추기" — 누적형 고인물 독식 완화) */
const WEEKLY_PLAY_WEIGHT = 0.5;
/**
 * 🆕 **신곡 일자별 플레이 배수 — 등차 감쇠** (2026-12-20 종호님 확정:
 *   발행 당일 18배에서 일주일 후 1배까지 매일 같은 폭으로 감소)
 *   `mult(d) = 18 - (17/7)×d` (d = 발행일로부터 지난 일수(KST 날짜 차이), 0 = 발행일).
 *   18 → 15.57 → 13.14 → 10.71 → 8.29 → 5.86 → 3.43 → 1.0, 7일 이상은 부스트 없음(×1).
 */
const NEW_CHART_DAILY_MULT = Array.from(
  { length: NEW_CHART_BOOST_DAYS },
  (_, d) => Math.round((18 - ((18 - 1) / 7) * d) * 1000) / 1000,
);

/**
 * 💿 **롱폼(풀송) 가산 — 추천 점수를 2배로** (2026-12-11 종호님 확정).
 *   롱폼 = 채보 길이 **95초 이상**(`chartDurationSec`) — 숏폼/롱폼 자동 분류와 같은 기준.
 *   가산은 **추천에만** 적용(재생 가중은 그대로) → 롱폼 채보를 우대한다.
 *   실측(이번 주): 롱폼 곡들이 1~3계단 상승, 숏폼이 그만큼 밀림. 1위(숏폼·추천 29)는 유지.
 */
const LONGFORM_SEC = 95;
const LONGFORM_LIKE_MULT = 2;

/** 발행일로부터 지난 일수(KST 날짜 차이, 발행일=0). 발행일 미상이면 -1 */
function chartAgeDays(c: ChartRow, now = Date.now()): number {
  const last = Number(c.publishedAt ?? 0);
  if (!last) return -1;
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.round(
    (Date.parse(kstDay(now)) - Date.parse(kstDay(last))) / dayMs,
  );
}

/** 신곡 나이(일) — **발행일(publishedAt) 기준** (수정으로는 부스트 재부여 안 됨). 부스트 기간 밖이면 -1 */
function newChartAgeDays(c: ChartRow, now = Date.now()): number {
  const age = chartAgeDays(c, now);
  return age >= 0 && age < NEW_CHART_BOOST_DAYS ? age : -1;
}

/**
 * 📉 **신곡 버프 차감** (2026-12-22 종호님 확정, 2026-12-23 00:00 KST 첫 적용)
 *   매일 00:00 직전 홈 인기차트 1위는 버프 나이 +2일, 2위는 +1일, **매일 누적**된다
 *   (연속 1위면 매일 +2, 1위 다음 날 2위면 +1 추가). 3위는 차감 없이 정상 노화.
 *   차감은 배율 계산의 실효 나이(effective age)에만 적용 — 플레이/좋아요 카운터 무관.
 *   실효 나이 7일 이상이면 배율 1이라 그 이후 차감은 영향이 없다.
 */
const BOOST_PENALTY_START_DAY = "2026-12-23";

let boostPenaltyCache: { at: number; map: Record<string, number> } | null = null;

function boostPenaltyDays(chartId: string, now = Date.now()): number {
  if (!boostPenaltyCache || now - boostPenaltyCache.at >= 2000) {
    boostPenaltyCache = { at: now, map: getBoostPenalties() };
  }
  return boostPenaltyCache.map[chartId] ?? 0;
}

/** 신곡 여부 — 발행일이 7일 이내 */
function isNewChart(c: ChartRow, now = Date.now()): boolean {
  return newChartAgeDays(c, now) >= 0;
}

/**
 * 신곡이면 일자별 배수(18 → 등차 감소 → 7일째 1), 아니면 1.
 * 실효 나이 = 실제 나이 + 누적 차감일(📉 위 규칙). 실효 나이 7 이상이면 1.
 */
function newChartPlayMult(c: ChartRow, now = Date.now()): number {
  const age = chartAgeDays(c, now);
  if (age < 0) return 1;
  const effectiveAge = age + boostPenaltyDays(c.id, now);
  return effectiveAge < NEW_CHART_BOOST_DAYS
    ? (NEW_CHART_DAILY_MULT[effectiveAge] ?? 1)
    : 1;
}

/** 롱폼(풀송) 여부 — 채보 길이 95초 이상. 길이 미상(null)이면 가산 없음 */
function isLongformChart(c: ChartRow): boolean {
  const d = chartDurationSec(c);
  return d !== null && d >= LONGFORM_SEC;
}

/**
 * 🆕 **좋아요 점수 — 받은 날 기준 차등** (2026-12-20 종호님 확정)
 *   오늘 받은 좋아요 10점 · 어제 5점 · 그저께 3점 · 4일째부터 0점.
 *   매일 좋아요를 유지하는 곡이 상위에 남게 하려는 의도 — 주간 누적 좋아요는 더 이상 쓰지 않는다.
 *   롱폼(≥95초) 좋아요 점수 2배는 유지. 집계는 interactions like 행 실제 기록 기준.
 */
const LIKE_DAY_WEIGHTS = [10, 5, 3];

let likeCountsCache: { day: string; at: number; counts: Record<string, number[]> } | null =
  null;

/** 최근 3일(오늘·어제·그저께, KST) 곡별 좋아요 수 — 정렬 중 반복 조회를 막는 짧은 캐시 */
function recentLikeCounts(now = Date.now()): Record<string, number[]> {
  const day = kstDay(now);
  if (likeCountsCache && likeCountsCache.day === day && now - likeCountsCache.at < 2000) {
    return likeCountsCache.counts;
  }
  const dayMs = 24 * 60 * 60 * 1000;
  const counts = getDailyLikeCounts([
    kstDay(now),
    kstDay(now - dayMs),
    kstDay(now - 2 * dayMs),
  ]);
  likeCountsCache = { day, at: now, counts };
  return counts;
}

function likeScore(c: ChartRow, now = Date.now()): number {
  const counts = recentLikeCounts(now)[c.id] ?? [];
  const base = LIKE_DAY_WEIGHTS.reduce((sum, w, i) => sum + (counts[i] ?? 0) * w, 0);
  return base * (isLongformChart(c) ? LONGFORM_LIKE_MULT : 1);
}

/** 주간 랭킹 점수 — 홈 '주간 랭킹' 표시·정렬에 같이 쓴다(투명성) */
function weeklyScore(c: ChartRow, week: string, now = Date.now()): number {
  const plays = c.weeklyPlays?.[week] ?? 0;
  return likeScore(c, now) + plays * WEEKLY_PLAY_WEIGHT * newChartPlayMult(c, now);
}

function compareWeeklyRank(
  a: ChartRow,
  b: ChartRow,
  week: string,
  now: number = Date.now(),
): number {
  const sa = weeklyScore(a, week, now);
  const sb = weeklyScore(b, week, now);
  if (sb !== sa) return sb - sa;
  const aLikes = a.weeklyLikes?.[week] ?? 0;
  const bLikes = b.weeklyLikes?.[week] ?? 0;
  if (bLikes !== aLikes) return bLikes - aLikes;
  const aPlays = a.weeklyPlays?.[week] ?? 0;
  const bPlays = b.weeklyPlays?.[week] ?? 0;
  if (bPlays !== aPlays) return bPlays - aPlays;
  return Math.max(b.updatedAt ?? 0, b.publishedAt) - Math.max(a.updatedAt ?? 0, a.publishedAt);
}

/**
 * 📉 버프 차감 스케줄러 — 자정 직전 순위 캡처 + 자정 이후 1회 적용.
 *
 * - 23:55~23:59 KST: 그 시점 홈 인기차트 1·2위를 다음 날 적용분 스냅샷으로 저장
 *   (틱마다 덮어써서 마지막 캡처가 00:00 직전 순위에 가장 가깝다).
 * - 00:00 KST 이후: 오늘 적용분 스냅샷이 있으면 차감을 적용한다.
 *   적용은 DB 로그(effective_day PK)로 멱등이라 틱이 여러 번 돌아도 한 번만 차감된다.
 *   자정을 넘겨 재시작돼도 스냅샷이 남아 있어 첫 틱에서 적용된다.
 * - 스냅샷이 없는 날(23:55~00:00 내내 서버 다운)은 그날 차감을 건너뛴다 —
 *   자정 이후 순위로 소급 적용하면 기준(00시 직전 순위)이 어긋나기 때문.
 * - 점수 0인 곡은 순위에 들어도 차감 대상에서 제외한다(동점 타이브레이크로 뽑힌 곡 보호).
 */
function boostPenaltyTick(now: number = Date.now()): void {
  try {
    const kst = new Date(now + 9 * 60 * 60 * 1000);
    const today = kstDay(now);
    const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();

    if (minutes >= 23 * 60 + 55) {
      // 자정 직전 캡처 → 내일 적용분
      const effectiveDay = kstDay(now + 24 * 60 * 60 * 1000);
      if (effectiveDay < BOOST_PENALTY_START_DAY) return;
      const week = getWeekKey(now);
      const ranked = listCharts()
        .sort((a, b) => compareWeeklyRank(a, b, week, now))
        .slice(0, 2)
        .map((c) => (weeklyScore(c, week, now) > 0 ? c.id : null));
      saveBoostSnapshot({
        effectiveDay,
        firstChartId: ranked[0] ?? null,
        secondChartId: ranked[1] ?? null,
        capturedAt: now,
      });
      return;
    }

    if (today < BOOST_PENALTY_START_DAY) return;
    const snap = getBoostSnapshot(today);
    if (!snap) return;
    const applied = applyBoostPenalty(
      today,
      snap.firstChartId,
      snap.secondChartId,
      now,
    );
    if (applied) boostPenaltyCache = null; // 다음 점수 계산부터 즉시 반영
  } catch {
    /* 차감 실패가 API 응답을 막으면 안 된다 — 다음 틱에서 재시도 */
  }
}

const boostPenaltyTimer = setInterval(() => boostPenaltyTick(), 20_000);
boostPenaltyTimer.unref?.();
boostPenaltyTick();

/** 오늘 날짜 키 (중복 좋아요/재생 판정용, KST 기준) */
function getDayKey(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * ⚡ 목록 응답에서 shareUrl 에 박힌 `?chart=<base64 채보본문>` 을 떼어낸다 — 2026-10
 *
 * 실측(78곡): `/api/charts` 307KB 중 **282KB(91%)가 이 파라미터**였다(곡당 평균 3.6KB).
 * 곡이 늘수록 선형으로 커져 모바일에서 셀렉트/다음곡 고르기가 느려졌다.
 * 서버가 `chart_data`(=SSOT)를 들고 있고 앱은 `GET /charts/:id/chart` 로 본문을 받으므로
 * **본문이 저장된 행(hasChart=true)에서는 이 파라미터가 완전한 중복**이다.
 * ⚠️ 본문이 없는(레거시) 행은 기존처럼 그대로 둔다 — 앱의 2·3순위 폴백이 그 값에 의존한다.
 */
function stripEmbeddedChart(shareUrl: string): string {
  try {
    const url = new URL(shareUrl);
    if (!url.searchParams.has("chart")) return shareUrl;
    url.searchParams.delete("chart");
    return url.toString();
  } catch {
    return shareUrl;
  }
}

/**
 * 🔎 채보 길이(초) — **롱폼/숏폼 자동 분류용** (2026-11-07 종호님 확정: 95초 이상 = 롱폼)
 *
 * 왜 서버가 계산하나: 목록 화면이 곡 길이를 알아야 하는데(플레이리스트 카테고리 필터),
 * `charts` 테이블에는 길이 컬럼이 없다. 그런데 `listCharts()` 가 이미 `chart_data`(=채보 본문 JSON)를
 * 들고 오므로 **마지막 노트의 끝 시각**을 여기서 뽑으면 DB 마이그레이션 없이 해결된다.
 * 곡 수가 늘어도 매 요청 파싱은 낭비이므로 **id 기준으로 캐시**한다(발행된 채보는 불변).
 * ⚠️ 영상 길이가 아니라 **채보 길이**다 — 필터/정렬 목적상 이게 맞고, 마지막 노트 이후는 어차피 빈 구간이다.
 */
const durationCache = new Map<string, number | null>();

function chartDurationSec(c: ChartRow): number | null {
  if (durationCache.has(c.id)) return durationCache.get(c.id) ?? null;
  let max: number | null = null;
  try {
    if (c.chartData) {
      const j = JSON.parse(c.chartData) as {
        notes?: { time?: number; duration?: number }[];
      };
      for (const n of j.notes ?? []) {
        const end = (Number(n.time) || 0) + (Number(n.duration) || 0);
        if (max === null || end > max) max = end;
      }
      if (max !== null) max = Math.round(max * 10) / 10;
    }
  } catch {
    max = null; // 깨진 본문은 '분류 불가'로 둔다(프런트가 '전체'에서만 노출)
  }
  durationCache.set(c.id, max);
  return max;
}

/** DB row → API 응답 (기존 응답 스키마와 100% 동일하게 유지) */
function toPublic(c: ChartRow) {
  const difficulty = chartDifficulty(c);
  return {
    id: c.id,
    title: c.title,
    artist: c.artist,
    bpm: c.bpm,
    videoId: c.videoId,
    noteCount: c.noteCount,
    keyMode: c.keyMode,
    shareUrl: c.chartData ? stripEmbeddedChart(c.shareUrl) : c.shareUrl,
    publishedAt: c.publishedAt,
    /** 🆕 2026-11-15: 채보 수정일(ms) — 주간 랭킹 신곡 부스트 기준 */
    updatedAt: c.updatedAt,
    likes: c.likes,
    weeklyLikes: c.weeklyLikes,
    plays: c.plays,
    weeklyPlays: c.weeklyPlays,
    /** 🆕 신곡 여부(발행/수정 7일 이내) — 프런트가 랭킹 정렬·'NEW' 표시에 쓴다 */
    isNew: isNewChart(c),
    /** 🆕 주간 랭킹 점수(좋아요 일별점수 + 주간플레이×0.5×신곡배수) — 프런트 정렬이 서버와 일치하도록 내려준다 */
    weeklyScore: weeklyScore(c, getWeekKey()),
    /** 🆕 최근 3일 좋아요 수 [오늘, 어제, 그저께](KST) — 프런트 폴백 점수 계산용 */
    recentLikes: recentLikeCounts()[c.id] ?? [0, 0, 0],
    /** 📉 신곡 버프 누적 차감일 (2026-12-22 규칙) — 프런트 폴백 점수 계산용 */
    boostPenaltyDays: boostPenaltyDays(c.id),
    /** 서버에 채보 본문이 저장돼 있는지 (true면 shareUrl 없이도 재생 가능) */
    hasChart: !!c.chartData,
    /** 🎚️ 채보 길이(초) — 롱폼(≥95초)/숏폼 자동 분류용. null = 길이 미상(구버전 행) */
    durationSec: chartDurationSec(c),
    /** 🎚️ 난이도 점수(A안 피크 블렌드, lib/difficulty.ts) — 카드 등급·쉬운순/어려운순 정렬용. null = 본문 없음 */
    difficultyScore: difficulty?.score ?? null,
    /** 🎚️ 난이도 등급(쉬움/보통/어려움/아주어려움) — i18n 키 그대로 */
    difficultyTier: difficulty?.tier ?? null,
  };
}

/**
 * 🔐 내 권한 조회 — 에디터/관리 화면이 **편집 가능한지** 판단하는 용도 (2026-12-11 종호님).
 *
 * 왜: 편집 화면이 **아무에게나 열려 있어** 7키 같은 잘못된 채보가 양산됐다
 * (*"비권한자가 채보 못 건들게 해줘"*). 발행(POST /charts)은 이미 코드로 막혀 있지만
 * 편집·삭제 UI 는 클라이언트에 그대로 노출돼 있었다 → 앱이 자기 등급을 알 수 있게 한다.
 *
 * 등급: `release`(정식) = 편집 + 라이브 발행 · `submit`(제출) = 편집 + 초안 제출(검수 대기).
 *       `null` = 코드 없음/잘못된 코드 → **보기 전용**(편집 UI 잠금).
 * ⚠️ submit 도 '편집 허용'으로 둔다 — 초대받은 제작자가 채보를 만들어 제출하는 게 이 게임의 통로다.
 *    라이브 공개 차단은 서버(POST /charts 의 tier 판정)가 그대로 담당한다.
 * 코드가 하나도 설정되지 않은 로컬 개발에선 `release`(게이트 비활성과 동일).
 */
router.get("/me", (req, res) => {
  try {
    const anyConfigured = allowedBetaCodes().length + allowedSubmitCodes().length > 0;
    const fromHeader = req.header("x-beta-code");
    const rawQuery = req.query.code;
    const fromQuery =
      typeof rawQuery === "string" ? rawQuery : Array.isArray(rawQuery) ? String(rawQuery[0] ?? "") : "";
    const provided = (fromHeader ?? fromQuery ?? "").trim();
    const tier = anyConfigured ? codeTier(provided) : "release";
    res.json({ tier: tier ?? null, gateEnabled: anyConfigured, canEdit: !anyConfigured || tier !== null });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.get("/charts", (_req, res) => {
  try {
    res.json(listCharts().map(toPublic));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.get("/charts/top", (_req, res) => {
  try {
    const week = getWeekKey();
    const sorted = listCharts()
      .sort((a, b) => compareWeeklyRank(a, b, week))
      .slice(0, 3);
    res.json(sorted.map(toPublic));
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

/**
 * 🔓 **검수 대기 제출** (2026-11-20) — 제출 전용 코드로 온 채보를 **라이브가 아니라 '배포전'에 넣는다.**
 *
 * 왜: 정식 코드는 즉시 커뮤니티·주간랭킹에 노출되고 우리 쇼츠 파이프라인 후보(DB)까지 들어간다.
 *     신규 제작자에게는 검수 게이트가 필요하다(퀄리티 보증 전).
 * 어디로: ① `data/pub/autochart/<vid>.json`(=앱이 재생하는 파일) ② 관리목록 `unreleased_manage.json` 의 `pre`
 *        → 종호님이 관리목록 '배포전' 탭에서 듣고·편집하고 **발행을 눌러야** DB(charts)에 들어가 공개된다.
 * ⛔ DB `charts` 에는 **절대 넣지 않는다** — 넣는 순간 커뮤니티에 뜬다.
 */
const SUB_DATA_DIR = path.resolve(__dirname, "../../../data");
const SUB_PUB_DIR = path.join(SUB_DATA_DIR, "pub", "autochart");
const SUB_MANAGE_FILE = path.join(SUB_DATA_DIR, "unreleased_manage.json");

type SubmitDoc = { vid: string; title: string; artist: string; bpm: number; offset: number; km: number; notes: any[] };

function readManageStore(): { version: number; secret: string; items: Record<string, any> } {
  try {
    const s = JSON.parse(fs.readFileSync(SUB_MANAGE_FILE, "utf8"));
    if (s && typeof s === "object" && s.items) return s;
  } catch {
    /* 파일 없음 → 아래에서 생성 */
  }
  return { version: 1, secret: Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10), items: {} };
}

function writeManageStore(s: AnyObj) {
  fs.mkdirSync(SUB_DATA_DIR, { recursive: true });
  const tmp = SUB_MANAGE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1), "utf8");
  fs.renameSync(tmp, SUB_MANAGE_FILE);
}
type AnyObj = { version: number; secret: string; items: Record<string, any> };

/** 제출 채보를 '배포전'으로 저장 — 반환값은 검수 화면에서 쓰는 vid */
function saveSubmission(input: {
  videoId: unknown;
  title: string;
  artist?: unknown;
  bpm?: unknown;
  keyMode?: unknown;
  startOffset?: unknown;
  chartData: string | null;
  submitter?: unknown;
}): { vid: string; notes: number } {
  const vid = String(input.videoId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(vid)) throw new Error("videoId_required");
  let parsed: any = null;
  try {
    parsed = input.chartData ? JSON.parse(input.chartData) : null;
  } catch {
    parsed = null;
  }
  const notes: any[] = Array.isArray(parsed?.notes) ? parsed.notes : [];
  if (!notes.length) throw new Error("notes_required");

  const doc: SubmitDoc = {
    vid,
    title: String(parsed?.title ?? input.title ?? "").slice(0, 120),
    artist: String(parsed?.artist ?? input.artist ?? "Unknown").slice(0, 80),
    bpm: Number(parsed?.bpm ?? input.bpm) || 120,
    offset: Number(parsed?.offset ?? input.startOffset) || 0,
    km: Number(parsed?.km ?? input.keyMode) === 5 ? 5 : 7,
    notes,
  };
  fs.mkdirSync(SUB_PUB_DIR, { recursive: true });
  const file = path.join(SUB_PUB_DIR, `${vid}.json`);
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(doc), "utf8");
  fs.renameSync(tmp, file);

  const store = readManageStore();
  const now = new Date().toISOString();
  const prev = store.items[vid] ?? {};
  const who = String(input.submitter ?? "").replace(/\s+/g, " ").slice(0, 24).trim();
  store.items[vid] = {
    ...prev,
    vid,
    title: doc.title,
    artist: doc.artist,
    bpm: doc.bpm,
    notes: notes.length,
    km: doc.km,
    status: "unreleased",
    from: "external",
    added_at: prev.added_at ?? now,
    note: `외부 제출${who ? ` · ${who}` : ""} (검수 대기)`,
    history: [...(prev.history ?? []), { at: now, action: "submit", detail: `외부 제출${who ? ` · ${who}` : ""}` }].slice(-20),
  };
  writeManageStore(store);
  return { vid, notes: notes.length };
}

router.post(
  "/charts",
  requireAnyCode(),
  rateLimit({ windowMs: 60_000, max: 10, keyPrefix: "publish" }),
  (req, res) => {
    const {
      title,
      artist,
      bpm,
      videoId,
      noteCount,
      keyMode,
      shareUrl,
      notes,
      startOffset,
      submitter,
    } = req.body ?? {};
    const cleanTitle = typeof title === "string" ? title.trim() : "";

    if (!cleanTitle || cleanTitle.length > 80) {
      res
        .status(400)
        .json({ error: msg(pickLang(req), "title(1~80자)은 필수입니다.", "title (1-80 characters) is required.") });
      return;
    }

    // 채보 본문: notes 배열이 있으면 서버에 저장(커뮤니티 로딩의 SSOT).
    // notes가 없으면 shareUrl의 ?chart= 파라미터를 디코드해서라도 확보한다.
    let chartData: string | null = null;
    if (Array.isArray(notes) && notes.length > 0) {
      chartData = JSON.stringify({
        title: cleanTitle,
        artist: typeof artist === "string" ? artist : "Unknown",
        bpm: Number(bpm) || 120,
        vid: videoId ?? null,
        offset: Number(startOffset) || 0,
        km: keyMode === 5 ? 5 : 7,
        notes,
      });
    } else if (typeof shareUrl === "string") {
      chartData = decodeChartDataFromShareUrl(shareUrl);
    }

    if (!isHttpUrl(shareUrl) && !chartData) {
      res
        .status(400)
        .json({ error: msg(pickLang(req), "shareUrl은 http(s) URL이어야 합니다.", "shareUrl must be an http(s) URL.") });
      return;
    }

    const safeShareUrl = isHttpUrl(shareUrl)
      ? normalizeShareUrl(shareUrl, req)
      : `${requestOrigin(req)}/`;

    // 🔓 제출 전용 코드 = 검수 대기로만 접수(라이브 공개 아님) — 위 saveSubmission 주석 참조
    if ((req as any).betaTier === "submit") {
      try {
        const saved = saveSubmission({ videoId, title: cleanTitle, artist, bpm, keyMode, startOffset, chartData, submitter });
        res.status(202).json({
          ok: true,
          pending: true,
          status: "review",
          vid: saved.vid,
          noteCount: saved.notes,
          message: msg(
            pickLang(req),
            "검수 대기로 접수됐어요 — 확인 후 공개됩니다.",
            "Submitted for review — it goes live after we check it.",
          ),
        });
      } catch (e: any) {
        const why = String(e?.message ?? "");
        res.status(400).json({
          error:
            why === "videoId_required"
              ? msg(pickLang(req), "YouTube 주소(videoId)가 있어야 제출할 수 있어요.", "A YouTube video ID is required to submit.")
              : msg(pickLang(req), "채보 노트가 비어 있어 제출할 수 없어요.", "The chart has no notes, so it can't be submitted."),
        });
      }
      return;
    }

    try {
      const row = insertChart({
        title: cleanTitle,
        artist,
        bpm,
        videoId,
        noteCount:
          Number(noteCount) ||
          (chartData ? JSON.parse(chartData).notes.length : 0),
        keyMode,
        shareUrl: safeShareUrl,
        chartData,
      });
      res.status(201).json(toPublic(row));
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

/** 서버에 저장된 채보 본문 반환 — 외부 사용자가 shareUrl 오리진과 무관하게 재생 가능 */
router.get("/charts/:id/chart", (req, res) => {
  try {
    const row = getChart(String(req.params.id));
    if (!row) {
      res.status(404).json({ error: "Chart not found" });
      return;
    }
    if (!row.chartData) {
      res
        .status(404)
        .json({
          error: msg(pickLang(req), "이 채보는 서버에 본문이 저장돼 있지 않습니다.", "This chart has no stored body on the server."),
        });
      return;
    }
    const parsed = JSON.parse(row.chartData);
    res.json({
      id: row.id,
      title: parsed.title ?? row.title,
      artist: parsed.artist ?? row.artist,
      bpm: parsed.bpm ?? row.bpm,
      videoId: parsed.vid ?? row.videoId,
      startOffset: parsed.offset ?? 0,
      keyMode: parsed.km === 5 ? 5 : row.keyMode === 5 ? 5 : 7,
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      shareUrl: row.shareUrl,
    });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

router.post(
  "/charts/:id/like",
  rateLimit({ windowMs: 60_000, max: 60, keyPrefix: "like" }),
  (req, res) => {
    try {
      const id = String(req.params.id);
      const existing = getChart(id);
      if (!existing) {
        res.status(404).json({ error: "Chart not found" });
        return;
      }
      /**
       * 🛡 **추천은 "실제로 플레이한 사람"만 카운트한다** (2026-11-15 종호님 확정)
       *
       * 왜: 추천만 반복하면 플레이 없이 주간 랭킹을 올릴 수 있었다(어뷰징).
       *   → 서버가 `interactions`·`play_log` 에서 **그 기기의 플레이 기록**을 확인하고,
       *     없으면 **카운트하지 않고** `counted:false` 로 알려준다(앱은 "플레이 후 반영" 안내).
       * ⚠️ 플레이 1회 = 그 차트에 대해 영구 통과(하루 1회 제한은 아래 bumpOncePerDay 가 담당).
       */
      // 2026-12-16 종호님: 좋아요는 기기별 하루 1회(IP 아님). 플레이 판정도 기기 기준.
      const dev = deviceKey(req);
      const likeKey = dev ?? clientIp(req);
      const played =
        hasInteraction("play", likeKey, id) ||
        (dev !== null && hasDevicePlayedChart(dev.slice(4), id));
      if (!played) {
        res.json({
          likes: existing.likes,
          weeklyLikes: existing.weeklyLikes[getWeekKey()] ?? 0,
          counted: false,
          reason: "play_required",
          message: msg(
            pickLang(req),
            "플레이한 뒤에 추천이 반영됩니다.",
            "Play the chart first — then your like counts.",
          ),
        });
        return;
      }
      // 같은 기기가 하루에 한 번만 반영 (중복 요청은 현재 값만 반환)
      if (!bumpOncePerDay("like", likeKey, id, getDayKey())) {
        res.json({
          likes: existing.likes,
          weeklyLikes: existing.weeklyLikes[getWeekKey()] ?? 0,
          counted: false,
          alreadyCounted: true,
          reason: "already_today",
        });
        return;
      }
      const row = incrementCounter(id, "likes", getWeekKey())!;
      res.json({
        likes: row.likes,
        weeklyLikes: row.weeklyLikes[getWeekKey()] ?? 0,
        counted: true,
      });
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

/**
 * 🚫 **추천 되돌리기 폐지** (2026-11-21 종호님 리뉴얼)
 *
 * 추천은 이제 **곡마다 하루 1회 · 누르면 그날 고정**이다. 예전엔 이 경로가 카운트를 내리고
 * `interactions` 의 like 기록까지 지워 **'하루 1회' 규칙이 실효 없었다**(같은 날 무한 재추천).
 * → 앱은 이 엔드포인트를 **더 이상 호출하지 않는다**(즐겨찾기 해제와 무관 — 둘은 완전 분리).
 *   하위호환용으로 남기되 **아무것도 바꾸지 않는다**(카운트도, 기록도).
 */
router.post(
  "/charts/:id/unlike",
  rateLimit({ windowMs: 60_000, max: 60, keyPrefix: "unlike" }),
  (req, res) => {
    try {
      const id = String(req.params.id);
      const existing = getChart(id);
      if (!existing) {
        res.status(404).json({ error: "Chart not found" });
        return;
      }
      res.json({
        likes: existing.likes,
        weeklyLikes: existing.weeklyLikes[getWeekKey()] ?? 0,
        counted: false,
        removed: false,
        reason: "undo_disabled",
      });
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

router.post(
  "/charts/:id/play",
  rateLimit({ windowMs: 60_000, max: 120, keyPrefix: "play" }),
  (req, res) => {
    try {
      const id = String(req.params.id);
      const existing = getChart(id);
      if (!existing) {
        res.status(404).json({ error: "Chart not found" });
        return;
      }
      // 2026-12-16 종호님: 플레이 횟수는 실제 횟수 그대로 센다(중복 제거 없음).
      // 같은 기기/IP가 같은 곡을 여러 번 쳐도 매번 +1 (주간 플레이도 동일).
      // 플레이한 기기 기록은 좋아요 가드용으로만 남긴다(카운트와 무관).
      recordInteraction("play", deviceKey(req) ?? clientIp(req), id, getDayKey());
      const row = incrementCounter(id, "plays", getWeekKey())!;
      res.json({ plays: row.plays });
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

router.get("/og-image", (_req, res) => {
  const fallback = "https://img.youtube.com/vi/jN104kieDsY/maxresdefault.jpg";
  try {
    const week = getWeekKey();
    const top = [...listCharts()].sort((a, b) =>
      compareWeeklyRank(a, b, week),
    )[0];
    res.redirect(
      302,
      top?.videoId
        ? `https://img.youtube.com/vi/${top.videoId}/maxresdefault.jpg`
        : fallback,
    );
  } catch {
    res.redirect(302, fallback);
  }
});

/**
 * 👍 **수요(추천) 카운터 — 배포 전 곡도 대상** (2026-12-12 종호님)
 *   *"권한없는 사람도 배포전 곡이라도 수요를 알기 전에 라이크를 누를 수 있게, 하루 1회 유효"*
 *   배포 전 곡은 `charts` 행이 없어 기존 like(chart id)로는 불가 → **videoId 기준 별도 카운터**.
 *   저장: data/demand.json  ·  하루 1회 제한은 IP|날짜 키로.
 */
const DEMAND_FILE = path.join(path.resolve(__dirname, "../../../data"), "demand.json");
type DemandEntry = { count: number; keys: string[] };
function readDemand(): Record<string, DemandEntry> {
  try {
    return JSON.parse(fs.readFileSync(DEMAND_FILE, "utf8")) as Record<string, DemandEntry>;
  } catch {
    return {};
  }
}
function writeDemand(d: Record<string, DemandEntry>): void {
  try {
    fs.mkdirSync(path.dirname(DEMAND_FILE), { recursive: true });
    fs.writeFileSync(DEMAND_FILE, JSON.stringify(d), "utf8");
  } catch {
    /* 쓰기 실패는 조용히 */
  }
}

router.get("/demand", (_req, res) => {
  const d = readDemand();
  const counts: Record<string, number> = {};
  for (const [vid, e] of Object.entries(d)) counts[vid] = e.count;
  res.json({ counts });
});

router.get("/demand/:vid", (req, res) => {
  const d = readDemand();
  res.json({ count: d[String(req.params.vid)]?.count ?? 0 });
});

router.post("/demand/:vid", rateLimit({ windowMs: 60_000, max: 60, keyPrefix: "demand" }), (req, res) => {
  const vid = String(req.params.vid).slice(0, 20);
  if (!vid) {
    res.status(400).json({ error: "vid required" });
    return;
  }
  const dayKey = `${clientIp(req)}|${getDayKey()}`;
  const d = readDemand();
  const e = d[vid] ?? (d[vid] = { count: 0, keys: [] });
  if (e.keys.includes(dayKey)) {
    res.json({ count: e.count, counted: false, reason: "already_today" });
    return;
  }
  e.keys.push(dayKey);
  if (e.keys.length > 5000) e.keys = e.keys.slice(-5000);
  e.count += 1;
  writeDemand(d);
  res.json({ count: e.count, counted: true });
});

router.get("/share", sharePageHandler);

export default router;
