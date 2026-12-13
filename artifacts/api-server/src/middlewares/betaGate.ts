import type { RequestHandler } from "express";
import { logger } from "../lib/logger";
import { pickLang, msg } from "../i18n";
import { clientIp } from "./rateLimit";
import { envFlag } from "../env";

/**
 * ❌ 잘못된 코드 시도 제한 — 무차별 대입 방지 (2026-12-13 코드리뷰)
 * 같은 IP 가 10분에 10번 틀리면 그 뒤로는 검증조차 하지 않고 429 로 돌려보낸다.
 */
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const FAIL_MAX = 10;
const failures = new Map<string, number[]>();

setInterval(() => {
  const cutoff = Date.now() - FAIL_WINDOW_MS;
  for (const [ip, times] of failures) {
    const kept = times.filter((t) => t > cutoff);
    if (kept.length === 0) failures.delete(ip);
    else failures.set(ip, kept);
  }
}, FAIL_WINDOW_MS).unref?.();

function recentFailures(ip: string): number[] {
  const cutoff = Date.now() - FAIL_WINDOW_MS;
  const kept = (failures.get(ip) ?? []).filter((t) => t > cutoff);
  if (kept.length > 0) failures.set(ip, kept);
  else failures.delete(ip);
  return kept;
}

function noteFailure(ip: string): void {
  const times = recentFailures(ip);
  times.push(Date.now());
  failures.set(ip, times);
}


/**
 * 허용할 베타 초대코드 목록.
 *
 * `BETA_INVITE_CODE`(또는 `BETA_INVITE_CODES`)에 **쉼표·세미콜론·공백·줄바꿈**으로 여러 개를 넣으면
 * 그 중 아무거나 통과한다. (2026-09 사용자 요청: "초대코드 헷갈리니깐 betacode2도 되게" →
 * 기억하기 쉬운 짧은 코드를 기존 코드와 **함께** 허용)
 *
 * 비어 있으면 게이트 비활성(=로컬 개발).
 */
export function allowedBetaCodes(): string[] {
  const raw = `${process.env.BETA_INVITE_CODES ?? ""},${process.env.BETA_INVITE_CODE ?? ""}`;
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** 대소문자 무시 비교 — 손으로 입력하는 코드라 'Betacode2'처럼 쳐도 통과시키는 게 덜 헷갈린다 */
export function isAllowedBetaCode(provided: string, codes = allowedBetaCodes()): boolean {
  const p = provided.trim().toLowerCase();
  if (p.length === 0) return false;
  return codes.some((c) => c.toLowerCase() === p);
}

/**
 * 베타 초대코드 게이트.
 *
 * - 허용 코드가 없으면(=로컬 개발) 게이트 비활성.
 * - 설정되어 있으면 쓰기 요청(POST)에 x-beta-code 헤더 또는 ?code= 쿼리가 필요하다.
 *   프론트엔드는 초대 링크(`...?code=XXXX`)로 접속하면 localStorage에 저장해 자동 전송한다.
 */
export function requireBetaCode(): RequestHandler {
  return (req, res, next) => {
    const codes = allowedBetaCodes();
    if (codes.length === 0) {
      // fail-open(개발 편의) vs fail-closed(운영 실수 방지) — `BETA_FAIL_CLOSED=1` 이면 막는다
      if (envFlag("BETA_FAIL_CLOSED")) {
        logger.error("beta gate: BETA_FAIL_CLOSED=1 인데 초대코드가 설정되지 않았습니다");
        res.status(503).json({
          error: msg(pickLang(req), "초대코드 설정 오류로 잠시 사용할 수 없습니다.", "Invite codes are not configured on the server."),
        });
        return;
      }
      next();
      return;
    }

    const ip = clientIp(req);
    if (recentFailures(ip).length >= FAIL_MAX) {
      res.status(429).json({
        error: msg(pickLang(req), "코드 입력 시도가 너무 많습니다. 10분 후 다시 시도해주세요.", "Too many wrong codes. Try again in 10 minutes."),
      });
      return;
    }

    const fromHeader = req.header("x-beta-code");
    const rawQuery = req.query.code;
    const fromQuery = typeof rawQuery === "string" ? rawQuery : Array.isArray(rawQuery) ? String(rawQuery[0] ?? "") : "";
    const provided = (fromHeader ?? fromQuery ?? "").trim();

    if (!isAllowedBetaCode(provided, codes)) {
      noteFailure(ip);
      logger.warn({ ip, path: req.path }, "beta code rejected");
      res
        .status(403)
        .json({ error: msg(pickLang(req), "베타 초대코드가 필요합니다.", "A beta invite code is required.") });
      return;
    }
    next();
  };
}

/**
 * 🔓 **제출 전용 코드** (2026-11-20 종호님 확정) — "프리릴리즈까지만 주고, 퀄리티 좋으면 릴리즈 권한"
 *
 * 정식 코드(`BETA_INVITE_CODE`)와 달리, 이 코드로 발행하면 **커뮤니티에 바로 공개되지 않는다.**
 * 채보는 `data/pub/autochart/<vid>.json` 과 관리목록(`unreleased_manage.json`)의 **'배포전'** 으로만 들어가고,
 * 종호님이 듣고·편집하고 **발행을 눌렀을 때만** 라이브가 된다.
 * → 신규 제작자에게 "검수 게이트"를 주는 장치. (기본값 없음 = 기능 비활성)
 */
export function allowedSubmitCodes(): string[] {
  const raw = `${process.env.BETA_SUBMIT_CODES ?? ""},${process.env.BETA_SUBMIT_CODE ?? ""}`;
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** 제출 코드 판정 (대소문자 무시) */
export function isAllowedSubmitCode(provided: string, codes = allowedSubmitCodes()): boolean {
  const p = provided.trim().toLowerCase();
  if (p.length === 0) return false;
  return codes.some((c) => c.toLowerCase() === p);
}

/** 코드 등급 — 정식(릴리즈) 코드가 있으면 그쪽이 우선 */
export type CodeTier = "release" | "submit";

export function codeTier(provided: string): CodeTier | null {
  // 코드가 쉼표·세미콜론·공백으로 여러 개 붙어 와도(초대 링크 `?code=a,b` 형태) 각각을 본다.
  // 실측 2026-11-20: `?code=bmsbeta-XXXX,betacode2` 링크로 들어온 사용자는 "a,b" 통째로 저장돼 **발행 403** 이었다.
  const parts = provided.split(/[,;\s]+/).map((s) => s.trim()).filter((s) => s.length > 0);
  if (parts.length === 0) return null;
  if (parts.some((p) => isAllowedBetaCode(p))) return "release";
  if (parts.some((p) => isAllowedSubmitCode(p))) return "submit";
  return null;
}

/**
 * 정식 코드 **또는** 제출 코드를 받는 게이트 — 통과 등급을 `req.betaTier` 에 심는다.
 * (설정된 코드가 하나도 없으면 게이트 비활성 = 로컬 개발 → release 로 취급)
 */
export function requireAnyCode(): RequestHandler {
  return (req, res, next) => {
    const anyConfigured = allowedBetaCodes().length + allowedSubmitCodes().length > 0;
    if (!anyConfigured) {
      if (envFlag("BETA_FAIL_CLOSED")) {
        logger.error("beta gate: BETA_FAIL_CLOSED=1 인데 초대코드가 설정되지 않았습니다");
        res.status(503).json({
          error: msg(pickLang(req), "초대코드 설정 오류로 잠시 사용할 수 없습니다.", "Invite codes are not configured on the server."),
        });
        return;
      }
      (req as any).betaTier = "release";
      next();
      return;
    }
    const ip = clientIp(req);
    if (recentFailures(ip).length >= FAIL_MAX) {
      res.status(429).json({
        error: msg(pickLang(req), "코드 입력 시도가 너무 많습니다. 10분 후 다시 시도해주세요.", "Too many wrong codes. Try again in 10 minutes."),
      });
      return;
    }
    const fromHeader = req.header("x-beta-code");
    const rawQuery = req.query.code;
    const fromQuery = typeof rawQuery === "string" ? rawQuery : Array.isArray(rawQuery) ? String(rawQuery[0] ?? "") : "";
    const provided = (fromHeader ?? fromQuery ?? "").trim();
    const tier = codeTier(provided);
    if (!tier) {
      noteFailure(ip);
      logger.warn({ ip, path: req.path }, "beta code rejected");
      res
        .status(403)
        .json({ error: msg(pickLang(req), "베타 초대코드가 필요합니다.", "A beta invite code is required.") });
      return;
    }
    (req as any).betaTier = tier;
    next();
  };
}

/** shareUrl 등 입력 검증: http(s) URL만 허용 */
export function isHttpUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > 8000)
    return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
