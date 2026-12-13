import { Router, type IRouter } from "express";
import { pickLang, msg } from "../i18n";
import {
  computeMissionBadge,
  countMissionStars,
  ensureMissionWeek,
  getMissionProgress,
  hashScoreVid,
  missionWeekKey,
  perSongGrade,
  recordMissionProgress,
  type MissionBadge,
  type MissionProgressRow,
  type MissionSong,
} from "@workspace/db";
import { rateLimit } from "../middlewares/rateLimit";

/**
 * 🎯 주간 미션 — 풀버전(롱폼) 미션 코너 API (2026-11-09 신설)
 *
 * 규칙(확정):
 *  · 미션 3곡 = 쉬움(쇼츠) → 어려움(쇼츠) → 롱폼(FULL) — 매주 랜덤, 콤보 랭킹과 같은 경계에서 초기화
 *  · 별 = 곡별 **완주**(끝까지 플레이) ★1 · 뱃지 = 3곡 합산 (ALLCOMBO > SSS > AAA, 상위 하나만)
 *  · 판정은 **서버에서만** 한다(클라이언트는 결과만 알려준다) — 랭킹과 같은 수준의 방어만 둔다.
 *
 * 엔드포인트:
 *  · `GET  /mission?vid=`   → 이번 주 미션 3곡 + 내 진행(별/뱃지)
 *  · `POST /mission/result` → 곡 결과 저장(미션곡일 때만 반영, 곡별 최고만 유지)
 */
const router: IRouter = Router();

const VID_RE = /^[A-Za-z0-9_-]{8,80}$/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

function rankLabel(acc: number): string {
  if (acc >= 95) return "S";
  if (acc >= 85) return "A";
  if (acc >= 70) return "B";
  if (acc >= 55) return "C";
  return "D";
}

function perSongView(songs: MissionSong[], progress: MissionProgressRow[]) {
  const byVideo = new Map(progress.map((p) => [p.videoId, p]));
  return songs.map((s) => {
    const p = byVideo.get(s.videoId);
    return {
      videoId: s.videoId,
      order: s.order,
      cleared: !!p?.cleared,
      star: p?.cleared ? 1 : 0,
      accuracy: p ? Math.round(p.accuracy * 10) / 10 : 0,
      rank: p ? rankLabel(p.accuracy) : null,
      allCombo: !!p?.allCombo,
      /** 🏅 곡별 등급 뱃지(별 대체) — 프리플·올콤보·S~D, 미완주 null (2026-11-10) */
      grade: p
        ? perSongGrade({ cleared: !!p.cleared, accuracy: p.accuracy, allCombo: !!p.allCombo })
        : null,
    };
  });
}

function progressRows(weekKey: string, vid: string): MissionProgressRow[] {
  return getMissionProgress(weekKey, vid);
}

function meView(weekKey: string, vid: string, songs: MissionSong[]) {
  const rows = progressRows(weekKey, vid);
  const order: Record<MissionBadge, number> = { ALLCOMBO: 3, SSS: 2, AAA: 1 };
  const badge = computeMissionBadge(
    songs.map(
      (s) =>
        rows.find((r) => r.videoId === s.videoId) ?? {
          videoId: s.videoId,
          cleared: false,
          accuracy: 0,
          allCombo: false,
          updatedAt: 0,
        },
    ),
  );
  return {
    perSong: perSongView(songs, rows),
    stars: countMissionStars(rows),
    badge,
    badgeRank: badge ? order[badge] : 0,
  };
}

/** 이번 주 미션 + 내 진행 */
router.get("/mission", (req, res) => {
  try {
    const weekKey = missionWeekKey();
    const week = ensureMissionWeek(weekKey);
    const rawVid = String(req.query.vid ?? "").trim();
    const vid = VID_RE.test(rawVid) ? hashScoreVid(rawVid) : null;
    res.json({
      week: { key: week.weekKey, songs: week.songs },
      me: vid ? meView(weekKey, vid, week.songs) : null,
    });
  } catch {
    res.status(500).json({ error: "DB error" });
  }
});

/** 곡 결과 저장 — 미션곡이 아니면 `counted:false` 로 조용히 무시한다(매 곡 결과마다 호출돼도 안전) */
router.post(
  "/mission/result",
  rateLimit({ windowMs: 60_000, max: 40, keyPrefix: "mission" }),
  (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const lang = pickLang(req);
      const rawVid = String(body.vid ?? "").trim();
      const videoId = String(body.videoId ?? "").trim();
      if (!VID_RE.test(rawVid) || !VIDEO_ID_RE.test(videoId)) {
        res.status(400).json({ error: "invalid_vid" });
        return;
      }
      // 🤖 오토플레이는 미션 진행으로 인정하지 않는다(랭킹과 동일 규칙)
      if (body.autoPlay === true) {
        res.status(400).json({
          error: msg(
            lang,
            "오토플레이 기록은 미션에 반영되지 않아요 — 직접 플레이해주세요!",
            "Auto-play runs don't count for missions — play it yourself!",
          ),
        });
        return;
      }
      const accuracy = Number(body.accuracy);
      const allCombo = body.allCombo === true;
      const weekKey = missionWeekKey();
      const week = ensureMissionWeek(weekKey);
      const vid = hashScoreVid(rawVid);
      // ⚠️ 하루 1회 제한을 걸지 않는다 — 미션은 "3곡 모두 완주"가 목표라 하루에 다 끝낼 수 있어야 한다.
      //    (곡별로 최고값만 남기므로 연타 제출로 부풀지 않는다. 분당 요청 제한만 유지)
      const counted = recordMissionProgress(weekKey, vid, videoId, {
        accuracy,
        allCombo,
      });
      const me = meView(weekKey, vid, week.songs);
      res.json({ counted, stars: me.stars, badge: me.badge, perSong: me.perSong });
    } catch {
      res.status(500).json({ error: "DB error" });
    }
  },
);

export default router;
