import "./env";

import app from "./app";
import { logger } from "./lib/logger";
import { ensureSchema, DB_FILE } from "@workspace/db";
import type { Server } from "node:http";

ensureSchema();
logger.info({ dbFile: DB_FILE }, "SQLite schema ready");

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

/**
 * 바인딩 주소.
 * - 기본 127.0.0.1: 공개 경로는 Tailscale Funnel(로컬 프록시)뿐이라 LAN 직접 접속을 막는다.
 * - LAN 에서 폰으로 붙어야 할 때만 `.env` 에 `HOST=0.0.0.0` 을 넣는다.
 */
const host = (process.env["HOST"] ?? "127.0.0.1").trim() || "127.0.0.1";

const server: Server = app.listen(port, host, () => {
  logger.info({ port, host }, "Server listening");
});

server.on("error", (err) => {
  logger.error({ err, port, host }, "Error listening on port");
  process.exit(1);
});

/**
 * 정상 종료 — 진행 중인 요청을 끝내고 포트를 닫는다.
 * (예전엔 핸들러가 없어서 재시작 스크립트가 프로세스를 강제 종료했다)
 */
let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down");

  server.close((err) => {
    if (err) logger.error({ err }, "Error while closing server");
    logger.info("Server closed");
    process.exit(err ? 1 : 0);
  });

  // 연결이 안 끊기는 경우(keep-alive 등) 8초 뒤 강제 종료
  setTimeout(() => {
    logger.warn("Forced exit after shutdown timeout");
    process.exit(1);
  }, 8000).unref();
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => shutdown(sig));
}
