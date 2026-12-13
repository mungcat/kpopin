/**
 * 환경변수 로딩 — **가장 먼저** 평가되어야 한다.
 *
 * 왜 별도 파일인가: ESM 은 `import` 를 모두 먼저 평가하므로 index.ts 안에서
 * `dotenv.config()` 를 호출하면 `@workspace/db` 같은 모듈이 이미 로드된 뒤가 된다.
 * 그러면 `.env` 의 `DB_PATH` 가 무시되고 기본 경로가 쓰인다(2026-12-13 코드리뷰).
 * → index.ts 첫 줄에서 `import "./env"` 로 이 모듈을 먼저 평가시킨다.
 */
import * as dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

/** "1" / "true" / "yes" 만 참으로 본다 */
export function envFlag(name: string): boolean {
  return /^(1|true|yes|on)$/i.test(String(process.env[name] ?? "").trim());
}
