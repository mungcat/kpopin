import type { RequestHandler } from "express";
import { logger } from "../lib/logger";

/**
 * 베타 초대코드 게이트.
 *
 * - BETA_INVITE_CODE 가 비어 있으면(=로컬 개발) 게이트 비활성.
 * - 설정되어 있으면 쓰기 요청(POST)에 x-beta-code 헤더 또는 ?code= 쿼리가 필요하다.
 *   프론트엔드는 초대 링크(`...?code=XXXX`)로 접속하면 localStorage에 저장해 자동 전송한다.
 */
export function requireBetaCode(): RequestHandler {
  return (req, res, next) => {
    const expected = (process.env.BETA_INVITE_CODE ?? "").trim();
    if (expected.length === 0) {
      next();
      return;
    }

    const fromHeader = req.header("x-beta-code");
    const fromQuery =
      typeof req.query.code === "string" ? req.query.code : undefined;
    const provided = (fromHeader ?? fromQuery ?? "").trim();

    if (provided !== expected) {
      logger.warn({ ip: req.ip, path: req.path }, "beta code rejected");
      res.status(403).json({ error: "베타 초대코드가 필요합니다." });
      return;
    }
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
