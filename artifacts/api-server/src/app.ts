import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import fs from "node:fs";
import path from "node:path";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// ---- API ----
app.use("/api", router);

// ---- 정적 프론트 서빙 (단일 포트 베타 모드) ----
// 번들 기준 __dirname = artifacts/api-server/dist → ../../ = artifacts/
const FRONTEND_DIR = path.resolve(__dirname, "../../rhythm-game/dist/public");
const INDEX_HTML = path.join(FRONTEND_DIR, "index.html");

if (fs.existsSync(INDEX_HTML)) {
  app.use(
    express.static(FRONTEND_DIR, {
      index: false,
      setHeaders(res, filePath) {
        // 해시가 붙은 assets는 길게, index.html은 짧게 캐시
        if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-cache");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }),
  );

  // SPA fallback — /api 이외의 GET 요청은 모두 index.html
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(INDEX_HTML);
  });

  logger.info({ FRONTEND_DIR }, "Serving built frontend (single-port beta mode)");
} else {
  logger.warn(
    { FRONTEND_DIR },
    "Frontend build not found — API only. Run: pnpm --filter @workspace/rhythm-game run build",
  );
}

export default app;
