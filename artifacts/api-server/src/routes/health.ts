import { Router, type IRouter } from "express";
import { getDbMeta, countCharts } from "@workspace/db";

const router: IRouter = Router();

const STARTED_AT = new Date().toISOString();

/**
 * 헬스체크 — **readiness** 로 쓸 수 있어야 한다.
 *
 * 예전엔 DB 오류를 삼키고 항상 200 `{status:"ok"}` 을 돌려줘서, DB 가 깨져도
 * 워치독이 "정상"으로 판단했다(2026-12-13 코드리뷰).
 * 이제는 DB 조회 실패 시 **503** + `status:"degraded"` 를 반환하고,
 * 버전·시작시각을 함께 줘서 "프로세스 재시작" 과 "DB 고장" 을 구분할 수 있게 한다.
 */
router.get("/healthz", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");

  const meta = getDbMeta();

  let charts: number | null = null;
  let dbError: string | null = null;
  try {
    charts = countCharts().charts;
  } catch (err) {
    charts = null;
    dbError = err instanceof Error ? err.message : String(err);
  }

  const dbOk = dbError === null;

  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? "ok" : "degraded",
    version: process.env["npm_package_version"] ?? "dev",
    startedAt: STARTED_AT,
    uptimeSec: Math.round(process.uptime()),
    db: {
      file: meta.file,
      exists: meta.exists,
      charts,
      ok: dbOk,
      ...(dbError ? { error: dbError } : {}),
    },
  });
});

export default router;
