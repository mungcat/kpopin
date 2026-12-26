import { Router, type IRouter } from "express";
import { pickLang, msg } from "../i18n";
import {
  bumpOncePerDay,
  comboCeilingForRun,
  countPlayLog,
  finalScoreOf,
  flagScore,
  getChart,
  getChartMetaByVideoId,
  getFinalScoreRank,
  getMissionAchievementsByVid,
  getPlayEntry,
  getPlayLog,
  getPlaySummaries,
  getRankedScores,
  getRunPlays,
  getScore,
  hashScoreVid,
  isAbusiveCombo,
  kstDay,
  kstWeekStart,
  playKeyFor,
  purgeExpiredFlaggedScores,
  recordPlay,
  resolvePlayKey,
  upsertScore,
  type ScoreRow,
} from "@workspace/db";
import { rateLimit, clientIp } from "../middlewares/rateLimit";
import { sanitizeText } from "../lib/sanitize";

/**
 * 🏆 게임 점수 랭킹 (세션 최고 콤보 탑10) — 2026-10-24 신설
 *
 * - 로그인이 없으므로 **익명 기기ID(`bmstube_vid`)를 해시**해서 키로 쓴다(원본 미저장).
 * - 기기당 1행 · 더 높은 콤보일 때만 갱신(`upsertScore`) → 연타 제출로 순위가 부풀지 않는다.
 * - 추가로 **IP+하루 1회 갱신 제한**(기존 `interactions` 테이블 재사용, chart_id 자리에 "global").
 * - 닉네임/코멘트는 `sanitizeText()` 로 금칙어·링크를 서버에서 제거한다.
 */
const router: IRouter = Router();

/** 서버 상한 — 조작 제출 방어(콤보/점수) */
const MAX_COMBO = 200_000;
const MAX_SCORE = 100_000_000;
const VID_RE = /^[A-Za-z0-9_-]{8,80}$/;
/** 🎧 랭킹 '펼치기' 목록의 **최대 곡 수** — 이보다 많으면 오래된 것부터 잘리고 클라가 "…외 N곡" 으로 표시한다.
 *  (주 200곡 = 사실상 도달 불가 · 서버 응답/UI 길이를 지키기 위한 상한) */
const PLAY_LIST_MAX = 200;
/** 🏁 클라이언트 런 id (세션마다 생성) — 짧은 토큰만 허용 */
function sanitizeRunId(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return /^[A-Za-z0-9_-]{4,40}$/.test(s) ? s : null;
}

function publicRow(
  row: ScoreRow,
  rank: number,
  me: boolean,
  ach: {
    stars: number;
    grades: (string | null)[];
    badge: string | null;
    badgeRank: number;
    best?: string | null;
    bonus?: number;
    songBonus?: number;
    badgeBonus?: number;
    perSongBonus?: number[];
  } = {
    stars: 0,
    grades: [],
    badge: null,
    badgeRank: 0,
    best: null,
    bonus: 0,
    songBonus: 0,
    badgeBonus: 0,
    perSongBonus: [],
  },
  /** 🏆 펼치기용 — 공개 키(주차 한정 불투명 토큰) + 곡 수 + **랭킹에 등록된 곡(그 곡의 기록)**
   *  (2026-11-28 종호님: "그냥 플레이 로그 말고 등록한 곡 기록을 보여줘") */
  play: {
    key?: string;
    songs?: number;
    regChartId?: string | null;
    regVideoId?: string | null;
    regTitle?: string;
    regArtist?: string;
    regScore?: number;
    regCombo?: number;
    regAccuracy?: number;
    regPlays?: number;
    /** 🏁 그 등록이 나온 런의 곡 순서 (펼치기 목록 · 따라하기 대상) */
    runRows?: Array<{
      chartId: string;
      videoId: string | null;
      title: string;
      artist: string;
      score: number;
      combo: number;
      accuracy: number;
      plays: number;
    }>;
    runTotal?: number;
  } = {},
) {
  const missionBonus = ach.bonus ?? 0;
  return {
    rank,
    nickname: row.nickname,
    comment: row.comment,
    /** 기본 콤보 (미션 버프 제외) — `combo` 는 기존 클라이언트 호환용 같은 값 */
    combo: row.combo,
    baseCombo: row.combo,
    /** 🎯 이번 주 미션 추가 점수와 최종 랭킹 점수(정렬 기준) */
    missionBonus,
    missionSongBonus: ach.songBonus ?? 0,
    missionBadgeBonus: ach.badgeBonus ?? 0,
    perSongBonus: ach.perSongBonus ?? [],
    finalScore: row.combo + missionBonus,
    score: row.score,
    accuracy: Math.round(row.accuracy * 10) / 10,
    videoId: row.videoId,
    updatedAt: row.updatedAt,
    me,
    /** 🚫 어뷰징 감지(2026-12-08) — `flagged` 면 **화면은 기록 대신 경고를 띄운다**(블라인드).
     *  24시간이 지나면 조회 시점에 이 행은 삭제된다. */
    flagged: row.flagged,
    flagReason: row.flagReason,
    flaggedAt: row.flaggedAt,
    /** 🎯 이번 주 미션 개인 업적 — 랭킹에 **공개**한다 (2026-11-10)
     *  · `best` = **화면에 표시하는 단 하나의 최고 뱃지**(합산 > 곡별, 종호님 지시로 하나만)
     *  · `grades`·`badge` 는 원본 데이터(호환용), `stars` 는 구 ★ 표시 호환용 */
    stars: ach.stars,
    grades: ach.grades,
    badge: ach.badge,
    badgeRank: ach.badgeRank,
    best: ach.best ?? null,
    /** 🎧 펼치기(2026-11-28) — `key` 로 `GET /plays?key=` 를 호출하면 이 사람의 곡 순서·점수가 나온다 */
    playKey: play.key ?? null,
    songs: play.songs ?? 0,
    /** 🏆 랭킹 등록 곡 — 이 랭킹의 점수/정확도가 나온 **그 곡**(콤보는 세션 누적 최고) */
    regChartId: play.regChartId ?? null,
    regVideoId: play.regVideoId ?? null,
    regTitle: play.regTitle ?? "",
    regArtist: play.regArtist ?? "",
    regScore: play.regScore ?? 0,
    regCombo: play.regCombo ?? 0,
    regAccuracy: play.regAccuracy ?? 0,
    regPlays: play.regPlays ?? 1,
    /** 🏁 런 곡 순서 — 화면은 앞의 4곡만 보여주고 나머지는 "…" 로 접는다 */
    runRows: play.runRows ?? [],
    runTotal: play.runTotal ?? 0,
  };
}

/** 탑 N + (vid 를 주면) 내 기록·순위 */
router.get("/scores/top", (req, res) => {
  try {
    // 🧹 블라인드 24시간 경과분은 **조회 시점에** 삭제한다(별도 크론 불필요).
    purgeExpiredFlaggedScores();
    // 최대 100명 (2026-12-09: 랭킹 '더보기' 20명씩 · 프런트 LIST_MAX 와 맞춘다)
    const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit ?? 10) || 10)));
    const rawVid = String(req.query.vid ?? "").trim();
    // 🗓️ 주간 초기화 — 홈 '주간 랭킹'과 같은 경계(일요일 00:00 KST). 지난 주 기록은 보이지 않는다.
    const weekStart = kstWeekStart();
    const mine = VID_RE.test(rawVid) ? getScore(hashScoreVid(rawVid), weekStart) : null;

    // 🎯 최종 점수(기본 콤보 + 이번 주 미션 버프) 기준 탑 N — 버프로 진입할 사람까지 포함해 정렬한다.
    const top = getRankedScores(limit, weekStart);
    const vids = [
      ...new Set([...top.map((r) => r.vid), ...(mine ? [mine.vid] : [])]),
    ];
    const achByVid = getMissionAchievementsByVid(weekStart, vids);
    // 🎧 곡 수 요약 + 🏆 등록 곡 기록 — 랭킹 목록에 함께 실어 보낸다(펼치기가 추가 요청 없이 즉시 뜬다)
    const sums = getPlaySummaries(vids, weekStart);
    /** 🏆 그 행이 **등록한 곡**(`scores.video_id`)의 플레이 로그 1건 — 없으면 곡 정보만 채보 목록에서 가져온다 */
    const playOf = (row: ScoreRow) => {
      const entry = getPlayEntry(row.vid, weekStart, row.videoId);
      const meta =
        entry || !row.videoId ? null : getChartMetaByVideoId(row.videoId);
      // 🏁 런 = 등록 시점의 런(scores.run_id) · 없으면 등록 곡 로그의 런으로 폴백
      const runId = row.runId ?? entry?.runId ?? null;
      const run = getRunPlays(row.vid, weekStart, runId);
      return {
        key: playKeyFor(row.vid, weekStart),
        songs: sums.get(row.vid)?.songs ?? 0,
        runTotal: run.total,
        runRows: run.rows.map((x) => ({
          chartId: x.chartId,
          videoId: x.videoId,
          title: x.title,
          artist: x.artist,
          score: x.score,
          combo: x.combo,
          accuracy: Math.round(x.accuracy * 10) / 10,
          plays: x.plays,
        })),
        regChartId: entry?.chartId ?? meta?.id ?? null,
        regVideoId: entry?.videoId ?? row.videoId ?? null,
        regTitle: entry?.title || meta?.title || "",
        regArtist: entry?.artist || meta?.artist || "",
        regScore: entry?.score ?? row.score,
        regCombo: entry?.combo ?? row.combo,
        // ⚠️ 원시 float 노출 금지 — 소수 1자리로 반올림(2026-11-28 실측: 92.63157894736842% 로 새어나왔다)
        regAccuracy: Math.round((entry?.accuracy ?? row.accuracy) * 10) / 10,
        regPlays: entry?.plays ?? 1,
      };
    };

    // 동률은 같은 순위(competition ranking: 1,2,2,4) — 최종 점수 기준이며
    // `me.rank`(getFinalScoreRank)와 계산식이 일치해야 목록과 "내 순위"가 어긋나지 않는다.
    let prevFinal = -1;
    let prevRank = 0;
    const rows = top.map((r, i) => {
      const rank = r.finalScore === prevFinal ? prevRank : i + 1;
      prevFinal = r.finalScore;
      prevRank = rank;
      return publicRow(
        r,
        rank,
        mine ? r.vid === mine.vid : false,
        achByVid.get(r.vid) ?? r.achievement ?? undefined,
        playOf(r),
      );
    });
    res.json({
      rows,
      me: mine
        ? publicRow(
            mine,
            getFinalScoreRank(finalScoreOf(mine, weekStart), weekStart),
            true,
            achByVid.get(mine.vid),
            playOf(mine),
          )
        : null,
    });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

/** 내 기록만 (없으면 null — 404 아님) */
router.get("/scores/me", (req, res) => {
  try {
    const rawVid = String(req.query.vid ?? "").trim();
    if (!VID_RE.test(rawVid)) {
      res.status(400).json({ error: "invalid_vid" });
      return;
    }
    const weekStart = kstWeekStart();
    const myVid = hashScoreVid(rawVid);
    const mine = getScore(myVid, weekStart);
    // 🏅 내 기록에도 개인 업적 뱃지를 함께 (랭킹 목록과 같은 모양 유지)
    const ach = mine ? getMissionAchievementsByVid(weekStart, [myVid]).get(myVid) : undefined;
    res.json({
      me: mine
        ? publicRow(
            mine,
            getFinalScoreRank(finalScoreOf(mine, weekStart), weekStart),
            true,
            ach,
          )
        : null,
    });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

/** 등록 (기기당 1행 · 최고 콤보만 갱신) */
router.post(
  "/scores",
  rateLimit({ windowMs: 60_000, max: 12, keyPrefix: "score" }),
  (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const lang = pickLang(req);

      const rawVid = String(body.vid ?? "").trim();
      if (!VID_RE.test(rawVid)) {
        res.status(400).json({ error: "invalid_vid" });
        return;
      }

      const nickname = sanitizeText(body.nickname, 12);
      const comment = sanitizeText(body.comment, 60);
      const combo = Math.floor(Number(body.combo));
      const score = Math.floor(Number(body.score));
      const accuracy = Number(body.accuracy);

      if (!nickname) {
        res.status(400).json({ error: "nickname_required" });
        return;
      }
      if (!Number.isFinite(combo) || combo < 1 || combo > MAX_COMBO) {
        res.status(400).json({ error: "invalid_combo" });
        return;
      }

      const vid = hashScoreVid(rawVid);
      const weekStart = kstWeekStart();
      const existing = getScore(vid, weekStart);
      /** 🎯 순위·행은 최종 점수(기본 콤보 + 이번 주 미션 버프) 기준으로 만든다 */
      const rankRow = (r: ScoreRow) => {
        const ach = getMissionAchievementsByVid(weekStart, [r.vid]).get(r.vid);
        const rank = getFinalScoreRank(r.combo + (ach?.bonus ?? 0), weekStart);
        return { rank, row: publicRow(r, rank, true, ach) };
      };

      // 🤖 **오토플레이 기록은 랭킹에 올리지 않는다** (2026-10-24 사용자 지적 → 어뷰징 방지)
      //  클라이언트도 오토플레이 중엔 등록화면을 띄우지 않지만, 위조 클라이언트를 막기 위해 서버에서도 거부한다.
      //  ⚠️ 로그인이 없어 '정말 오토였는지'를 서버가 독립 검증할 수는 없다(자기신고 플래그) — 캐주얼 어뷰징 차단용.
      if (body.autoPlay === true) {
        res.status(400).json({
          error: msg(
            lang,
            "오토플레이 기록은 랭킹에 등록되지 않아요 — 직접 플레이해주세요!",
            "Auto-play runs aren't ranked — play it yourself!",
          ),
        });
        return;
      }

      /**
       * 🏆 **최고 기록 갱신이 우선** (2026-10-24 사용자 신고로 수정)
       *
       * 예전엔 '하루 1회' 제한을 **먼저** 걸어서, 같은 날 더 높은 콤보를 세워도 등록이 막히고 **옛 기록이 남았다**
       * (사용자 신고: "최고기록을 갱신해서 새로 등록하면 새로운 게 등록이 안 되고 예전 기록이 남음").
       * 이제:
       *  · 같거나 더 낮은 콤보 → 200 + `updated:false` + 안내문구(기존 기록 유지, 랭킹은 그대로)
       *  · **더 높은 콤보 → 하루 제한과 무관하게 갱신**(이게 랭킹의 존재 이유)
       *  · 하루 1회 토큰은 **첫 등록(신규 행 생성)** 에만 소비한다(분당 요청 제한은 별도로 유지).
       */
      if (existing && combo <= existing.combo) {
        const { rank, row } = rankRow(existing);
        res.json({
          updated: false,
          rank,
          row,
          error: msg(
            lang,
            "이미 더 높은 기록이 있어요 — 기존 기록을 유지합니다",
            "Your existing record is higher — kept as is",
          ),
        });
        return;
      }

      // 첫 등록만 하루 1회 토큰을 소비(개선 제출은 위에서 통과됨).
      if (!existing && !bumpOncePerDay("score", clientIp(req), vid, kstDay())) {
        const mine = getScore(vid, weekStart);
        const ranked = mine ? rankRow(mine) : null;
        res.status(429).json({
          error: msg(
            lang,
            "오늘은 이미 랭킹을 등록했어요. 내일 다시 도전해주세요!",
            "Ranking already submitted today — try again tomorrow!",
          ),
          rank: ranked?.rank ?? null,
          row: ranked?.row ?? null,
        });
        return;
      }

      const { updated, row } = upsertScore({
        vid,
        nickname,
        comment,
        combo,
        score: Number.isFinite(score) ? Math.max(0, Math.min(MAX_SCORE, score)) : 0,
        accuracy: Number.isFinite(accuracy)
          ? Math.max(0, Math.min(100, accuracy))
          : 0,
        chartId: body.chartId ? String(body.chartId).slice(0, 80) : null,
        videoId: body.videoId ? String(body.videoId).slice(0, 20) : null,
        // 🏁 등록 시점의 런 — 펼치기에서 "그 런에서 친 곡 순서"를 찾는 키 (2026-11-28)
        runId: sanitizeRunId(body.runId),
        weekStart,
      });

      /**
       * 🚫 **어뷰징 감지 → 블라인드 + 24시간 뒤 삭제** (2026-12-08 종호님)
       *  · 로그인이 없어 '정말 그 콤보가 나왔는지'를 재현 검증할 수는 없다.
       *  · 대신 **그 런(세션)에서 나올 수 있는 상한**을 넘는 콤보만 조작으로 본다.
       *    상한 = 런의 플레이 **순서대로 콤보를 누적 시뮬레이션**한 값(이어받은 콤보 반영) × 1.5.
       *    등록 콤보가 '세션 최고 콤보'(이어하기 누적)라 **반드시 런 전체를 순서대로** 쌓아야 한다
       *    (2026-12-09 종호님: *"21곡이 리스트면 가능한 시나리오"* → 곡별 상한 단순 합/곡 하나
       *     최대로 자르던 옛 판정은 정상 기록을 오탐했다).
       *  · 행은 지우지 않고 **표시만** 한다: 화면은 기록 대신 경고를 띄우고(블라인드),
       *    24시간이 지나면 조회 시점에 삭제된다(증거 보존 + 이의 여지).
       */
      const ceiling = comboCeilingForRun({
        vid,
        weekStart,
        runId: sanitizeRunId(body.runId),
        chartId: body.chartId ? String(body.chartId).slice(0, 80) : null,
        videoId: body.videoId ? String(body.videoId).slice(0, 20) : null,
      });
      if (isAbusiveCombo(combo, ceiling)) {
        flagScore(vid, `이 런에서 불가능한 콤보 ${combo} (그 런 누적 상한 ${ceiling})`);
        const flaggedRow = getScore(vid, weekStart) ?? row;
        res.json({ updated, ...rankRow(flaggedRow) });
        return;
      }

      res.json({ updated, ...rankRow(row) });
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

/**
 * 🎧 **플레이 로그 기록** — 곡을 끝낼 때마다 1회(2026-11-28 신설)
 *
 * 왜: 랭킹(`scores`)은 기기당 1행(세션 최고 콤보)이라 **"누가 어떤 순서로 어떤 곡을 몇 점으로
 * 끝냈나"** 를 알 수 없었다 → 랭킹 행을 펼쳐 곡별 순서를 보여주고 '따라하기'를 하려면 곡 단위 이력이 필요하다.
 *  · 닉네임·코멘트 없이도 기록된다(조용한 자동 로그) · 표시명(곡명/아티스트)은 **서버 charts 값을 우선**한다.
 *  · 🤖 오토플레이는 랭킹과 같은 규칙으로 **기록하지 않는다**(자기신고 플래그).
 *  · 주차 경계는 콤보 랭킹과 동일(일요일 00:00 KST) — 새 주가 되면 그 주 기록부터 다시 쌓인다.
 */
router.post(
  "/plays",
  rateLimit({ windowMs: 60_000, max: 60, keyPrefix: "play" }),
  (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawVid = String(body.vid ?? "").trim();
      if (!VID_RE.test(rawVid)) {
        res.status(400).json({ error: "invalid_vid" });
        return;
      }
      if (body.autoPlay === true) {
        res.json({ ok: true, skipped: "autoplay" });
        return;
      }
      const rawChart = String(body.chartId ?? "").trim().slice(0, 80);
      const rawVideo = String(body.videoId ?? "").trim().slice(0, 20);
      if (!rawChart && !rawVideo) {
        res.status(400).json({ error: "chart_required" });
        return;
      }
      // 표시명은 서버 값 우선(클라이언트 문자열은 신뢰하지 않는다) — 없을 때만 정제해서 쓴다.
      const meta =
        (rawChart ? getChart(rawChart) : null) ??
        (rawVideo ? getChartMetaByVideoId(rawVideo) : null);
      const vid = hashScoreVid(rawVid);
      const weekStart = kstWeekStart();
      recordPlay({
        vid,
        weekKey: weekStart,
        chartId: rawChart || meta?.id || `vid:${rawVideo}`,
        videoId: rawVideo || meta?.videoId || null,
        title: meta?.title ?? sanitizeText(body.title, 60),
        artist: meta?.artist ?? sanitizeText(body.artist, 40),
        score: Number(body.score),
        combo: Number(body.combo),
        accuracy: Number(body.accuracy),
        runId: sanitizeRunId(body.runId),
      });
      res.json({ ok: true, songs: getPlayLog(vid, weekStart).length });
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

/**
 * 🎧 **랭킹 펼치기** — 이번 주 그 사람의 플레이 순서·곡·점수 (2026-11-28 신설)
 *
 * `key` = 랭킹 행이 내려준 **주차 한정 불투명 토큰**(기기 해시 원본은 절대 노출하지 않는다).
 * 순서는 "그 주에 그 곡을 처음 끝낸 시각" 기준 → 결과의 '따라하기'가 같은 순서로 재생된다.
 */
router.get("/plays", (req, res) => {
  try {
    const key = String(req.query.key ?? "").trim();
    const weekStart = kstWeekStart();
    const vid = resolvePlayKey(key, weekStart);
    if (!vid) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const mine = getScore(vid, weekStart);
    const rows = getPlayLog(vid, weekStart);
    const total = countPlayLog(vid, weekStart);
    res.json({
      nickname: mine?.nickname ?? "",
      weekStart,
      /** 내려주는 목록의 **최대 곡 수** — 이보다 많으면 잘린다(`total` 로 판정) */
      max: PLAY_LIST_MAX,
      total,
      rows: rows.map((r) => ({
        chartId: r.chartId,
        videoId: r.videoId,
        title: r.title,
        artist: r.artist,
        score: r.score,
        combo: r.combo,
        accuracy: Math.round(r.accuracy * 10) / 10,
        plays: r.plays,
        firstAt: r.firstAt,
        lastAt: r.lastAt,
      })),
    });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

export default router;
