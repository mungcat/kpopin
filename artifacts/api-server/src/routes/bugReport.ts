import { Router, type IRouter } from "express";
import fs from "node:fs";
import path from "node:path";
import { rateLimit } from "../middlewares/rateLimit";
import { allowedBetaCodes, isAllowedBetaCode } from "../middlewares/betaGate";

/**
 * 🐞 재생/소리 버그 리포트 수집 (2026-12-19 — "재생하면 음악이 안 나온다" 신고 하루 3건 대응)
 *
 * 원칙:
 *  - **동의 기반**: 클라이언트가 동의 체크 후 보낸 것만 받는다(consent=true 필수).
 *    자동 전송은 클라이언트에도 없다.
 *  - **최소 수집**: 진단에 필요한 항목만 화이트리스트로 저장한다.
 *    이름·이메일·IP 원본은 저장하지 않는다(IP는 레이트리밋 판정에만 쓰고 버린다).
 *  - 저장: data/bug-reports.jsonl 한 줄씩 append (manage 파일과 같은 data 디렉터리 패턴).
 *  - 조회: 베타 초대코드(?code= 또는 x-beta-code 헤더)가 있어야만. 코드가
 *    설정 안 된 환경에서는 조회 자체를 막는다(fail-closed, 공개 조회 금지).
 */
const router: IRouter = Router();

const DATA_DIR = path.resolve(__dirname, "../../../data");
const REPORT_FILE = path.join(DATA_DIR, "bug-reports.jsonl");
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB 넘으면 오래된 절반을 잘라낸다

const SYMPTOMS = new Set(["no-sound", "no-video", "both", "video-stopped", "stalled", "other"]);
const SOURCES = new Set(["game", "diag", "test"]);

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

router.post(
  "/bug-report",
  rateLimit({ windowMs: 10 * 60_000, max: 10, keyPrefix: "bug-report" }),
  (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body["consent"] !== true) {
      res.status(400).json({ error: "consent required" });
      return;
    }
    if (JSON.stringify(body).length > 8192) {
      res.status(413).json({ error: "too large" });
      return;
    }
    const symptom = str(body["symptom"], 32);
    const source = str(body["source"], 16);
    const report = {
      at: new Date().toISOString(),
      symptom: SYMPTOMS.has(symptom) ? symptom : "other",
      source: SOURCES.has(source) ? source : "game",
      videoId: str(body["videoId"], 32),
      title: str(body["title"], 120),
      userAgent: str(body["userAgent"], 300),
      platform: str(body["platform"], 64),
      inAppBrowser: bool(body["inAppBrowser"]),
      inAppName: str(body["inAppName"], 32),
      // 단계별 사용자 직접 답변 — 플레이어 상태가 정상이어도 실제 소리가
      // 안 들리는 경우(무음 스위치·출력 경로·인앱 차단)를 가르는 핵심 신호
      beepHeard: bool(body["beepHeard"]),
      diagHeard: bool(body["diagHeard"]),
      diagMoving: bool(body["diagMoving"]),
      gameHeard: bool(body["gameHeard"]),
      audioCtxState: str(body["audioCtxState"], 32),
      audioSampleRate: num(body["audioSampleRate"]),
      connection: str(body["connection"], 32),
      screen: str(body["screen"], 32),
      language: str(body["language"], 32),
      touch: bool(body["touch"]),
      online: bool(body["online"]),
      healthzMs: num(body["healthzMs"]),
      ytEvents: str(body["ytEvents"], 600),
      playerState: num(body["playerState"]),
      errorCode: num(body["errorCode"]),
      currentTime: num(body["currentTime"]),
      muted: bool(body["muted"]),
      volume: num(body["volume"]),
      note: str(body["note"], 200),
    };
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      try {
        const st = fs.statSync(REPORT_FILE);
        if (st.size > MAX_FILE_BYTES) {
          const lines = fs.readFileSync(REPORT_FILE, "utf8").split("\n").filter(Boolean);
          fs.writeFileSync(REPORT_FILE, lines.slice(Math.floor(lines.length / 2)).join("\n") + "\n");
        }
      } catch {
        /* 파일 없음 — 첫 리포트 */
      }
      fs.appendFileSync(REPORT_FILE, JSON.stringify(report) + "\n");
    } catch {
      res.status(500).json({ error: "save failed" });
      return;
    }
    res.json({ ok: true });
  },
);

/** 최근 리포트 조회 — 초대코드 필수, 공개 조회 금지 */
router.get("/bug-report", (req, res) => {
  const codes = allowedBetaCodes();
  const provided = String(req.get("x-beta-code") ?? req.query["code"] ?? "");
  if (codes.length === 0 || !isAllowedBetaCode(provided, codes)) {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  let reports: unknown[] = [];
  try {
    reports = fs
      .readFileSync(REPORT_FILE, "utf8")
      .split("\n")
      .filter(Boolean)
      .slice(-100)
      .map((line) => {
        try {
          return JSON.parse(line) as unknown;
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .reverse();
  } catch {
    reports = [];
  }
  res.json({ count: reports.length, reports });
});

export default router;
