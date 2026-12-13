#!/usr/bin/env node
/**
 * ⚡ dist 정적 자산 사전 gzip (2026-11-09 신설)
 *
 * 왜: 로컬 베타(8080+터널)는 CDN 이 없어 JS/CSS 가 **압축 없이** 내려갔다.
 *   실측(4Mbps·캐시끔): JS 576KB 그대로 전송 → gzip 이면 176KB(30%) · CSS 155KB → 24KB(15%).
 *   Express 쪽에서 매 요청 압축하면 CPU 를 쓰므로 **빌드 때 미리 만들어** 정적 파일로 서빙한다
 *   (서버 미들웨어 `staticGz` 가 `<파일>.gz` 를 찾아 Content-Encoding: gzip 으로 내려준다).
 *
 * 안전장치: `.gz` 가 없으면 서버는 **원본을 그대로** 서빙한다(폴백) → 이 스크립트가 안 돌아도 안 깨진다.
 * vite build 는 emptyOutDir 로 dist/public 을 비우므로 옛 .gz 는 자동 정리된다.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, "../artifacts/rhythm-game/dist/public");
const EXT = new Set([".js", ".mjs", ".css", ".svg", ".json", ".html", ".txt"]);
const MIN_BYTES = 1024; // 1KB 미만은 압축 이득이 없다

let made = 0;
let saved = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(p);
      continue;
    }
    if (!EXT.has(path.extname(e.name).toLowerCase())) continue;
    const raw = fs.statSync(p);
    if (raw.size < MIN_BYTES) continue;
    const buf = fs.readFileSync(p);
    const gz = zlib.gzipSync(buf, { level: 9 });
    if (gz.length >= raw.size) continue; // 압축이 손해면 만들지 않는다
    fs.writeFileSync(`${p}.gz`, gz);
    made += 1;
    saved += raw.size - gz.length;
  }
};

if (!fs.existsSync(DIST)) {
  console.error(`[gzip-dist] dist 없음: ${DIST} (vite build 를 먼저 실행)`);
  process.exit(1);
}
walk(DIST);
console.log(
  `[gzip-dist] ${made}개 압축 · ${(saved / 1024).toFixed(0)}KB 절감 · ${DIST}`,
);
