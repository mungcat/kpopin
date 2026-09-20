// SQLite 일관 스냅샷 백업 (WAL 모드에서도 안전)
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const dbFile = process.env.DB_PATH?.trim() || path.join(root, "data", "bms.db");
const destDir = path.join(root, "backups");

if (!fs.existsSync(dbFile)) {
  console.error(`백업 대상 DB가 없습니다: ${dbFile}`);
  process.exit(1);
}
fs.mkdirSync(destDir, { recursive: true });

const stamp = new Date()
  .toLocaleString("sv-SE", { timeZone: "Asia/Seoul" })
  .replace(/[-: ]/g, "")
  .slice(0, 14);
const target = path.join(destDir, `bms-${stamp}.db`);

const db = new DatabaseSync(dbFile);
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
db.close();

console.log(`백업 완료: ${path.relative(root, target)} (${(fs.statSync(target).size / 1024).toFixed(1)} KB)`);

// 7일 초과 백업 정리
const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
let removed = 0;
for (const f of fs.readdirSync(destDir)) {
  if (!f.startsWith("bms-") || !f.endsWith(".db")) continue;
  const full = path.join(destDir, f);
  if (fs.statSync(full).mtimeMs < cutoff) {
    fs.rmSync(full);
    removed++;
  }
}
if (removed > 0) console.log(`오래된 백업 ${removed}개 삭제 (7일 초과)`);

const kept = fs.readdirSync(destDir).filter((f) => f.startsWith("bms-")).length;
console.log(`보관 중인 백업: ${kept}개`);