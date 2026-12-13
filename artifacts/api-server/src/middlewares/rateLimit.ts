import type { Request, RequestHandler } from "express";
import { pickLang, msg } from "../i18n";

/**
 * 아주 가벼운 in-memory 슬라이딩 윈도우 레이트리밋.
 * 베타 규모(동시 10명 내외)에는 충분하고, 외부 의존성이 없다.
 */
const buckets = new Map<string, number[]>();

/** 메모리 누수 방지: 10분마다 만료된 버킷 정리 */
setInterval(
  () => {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [key, times] of buckets) {
      const kept = times.filter((t) => t > cutoff);
      if (kept.length === 0) buckets.delete(key);
      else buckets.set(key, kept);
    }
  },
  10 * 60 * 1000,
).unref?.();

export function clientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0)
    return fwd.split(",")[0].trim();
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** 같은 윈도우를 공유할 키 (기본: IP + 경로 분류) */
  keyPrefix: string;
}

export function rateLimit({
  windowMs,
  max,
  keyPrefix,
}: RateLimitOptions): RequestHandler {
  return (req, res, next) => {
    const key = `${keyPrefix}:${clientIp(req)}`;
    const now = Date.now();
    const times = (buckets.get(key) ?? []).filter((t) => t > now - windowMs);

    if (times.length >= max) {
      const retryAfter = Math.ceil((times[0] + windowMs - now) / 1000);
      res.setHeader("Retry-After", String(Math.max(retryAfter, 1)));
      res
        .status(429)
        .json({
          error: msg(pickLang(req), "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.", "Too many requests. Please try again shortly."),
        });
      return;
    }

    times.push(now);
    buckets.set(key, times);
    next();
  };
}
