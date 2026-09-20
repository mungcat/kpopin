import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getDbMeta, countCharts } from "@workspace/db";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  const meta = getDbMeta();

  let charts: number | null = null;
  try {
    charts = countCharts().charts;
  } catch {
    charts = null;
  }

  res.json({
    ...data,
    uptimeSec: Math.round(process.uptime()),
    db: { file: meta.file, exists: meta.exists, charts },
  });
});

export default router;