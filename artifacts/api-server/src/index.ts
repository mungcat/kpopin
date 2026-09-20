import * as dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";

async function ensureSchema() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS charts (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT 'Unknown',
        bpm INTEGER NOT NULL DEFAULT 120,
        video_id TEXT,
        note_count INTEGER NOT NULL DEFAULT 0,
        key_mode INTEGER NOT NULL DEFAULT 5,
        share_url TEXT NOT NULL,
        published_at BIGINT NOT NULL,
        likes INTEGER NOT NULL DEFAULT 0,
        weekly_likes JSONB NOT NULL DEFAULT '{}'
      )
    `);
  } catch (err) {
    logger.warn({ err }, "Schema ensure failed (non-fatal)");
  }
}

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

ensureSchema().then(() => {
  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port }, "Server listening");
  });
});
