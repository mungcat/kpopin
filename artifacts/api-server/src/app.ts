import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import router from "./routes";
import { logger } from "./lib/logger";
import { sharePageHandler } from "./lib/sharePage";
import { songPageHandler, sitemapHandler } from "./lib/songPage";

const app: Express = express();

/**
 * 프록시 신뢰 범위 — Tailscale Funnel 은 **로컬(127.0.0.1) 프록시**로 들어오므로
 * loopback 만 신뢰하면 실제 클라이언트 IP(x-forwarded-for)를 쓸 수 있다.
 * 외부에서 XFF 를 위조해도 신뢰 대상이 아니라 무시된다(레이트리밋 우회 방지).
 * 앞단에 다른 리버스 프록시를 두면 `TRUST_PROXY=1` 등으로 넓힌다.
 */
app.set("trust proxy", process.env["TRUST_PROXY"]?.trim() || "loopback");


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

/**
 * ⚡ JSON 응답 gzip (의존성 없이 node:zlib) — 2026-10 홈/리절트 로딩 최적화
 *
 * `/api/charts` 는 78곡 기준 **307KB** 였다(그중 91%가 shareUrl 에 박힌 base64 채보 본문).
 * 곡이 늘수록 선형으로 커져 모바일·터널에서 "곡 셀렉트 고르는 시간"이 길어졌다.
 * → gzip 으로 59KB(19%) · shareUrl 정리까지 하면 6KB(2%).
 *
 * ⚠️ Express 5 에는 내장 압축이 없다(`compression` 미들웨어는 의존성 추가 필요 → zlib 직접 사용).
 * ⚠️ res.json 을 감싸므로 **ETag 재검증(304) 동작을 직접 유지**한다 — 예전엔 Express 가
 *    weak ETag 를 붙여 재방문이 304(0바이트)로 끝났다. 그걸 잃으면 오히려 느려진다.
 */
app.use((req, res, next) => {
  if (!/\bgzip\b/i.test(String(req.headers["accept-encoding"] ?? ""))) return next();
  const target = res as unknown as { json: (body?: unknown) => unknown };
  target.json = (body?: unknown) => {
    // ⚠️ 동기 gzipSync 는 큰 응답(수백 KB)에서 이벤트 루프를 막는다 → 비동기 zlib.gzip
    zlib.gzip(Buffer.from(JSON.stringify(body ?? null)), (err, buf) => {
      if (err || !buf) {
        // 압축 실패 시 평문 JSON 으로 폴백 (요청을 죽이지 않는다)
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(body ?? null));
        return;
      }
      const etag = `W/"${createHash("sha1").update(buf).digest("base64url")}"`;
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("ETag", etag);
      if (req.headers["if-none-match"] === etag) {
        res.statusCode = 304;
        res.end();
        return;
      }
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Length", String(buf.length));
      res.end(buf);
    });
    return res;
  };
  next();
});


// 채보 본문(notes 배열)까지 받아야 하므로 넉넉하게 (대형 채보 대비)
app.use(express.json({ limit: "8mb" }));
app.use(express.urlencoded({ extended: true, limit: "8mb" }));

// ---- API ----
app.use("/api", router);

/**
 * ---- /s/<채보id> : 공유 링크 (2026-11-10) ----
 * 그 곡의 OG 태그(제목·썸네일)를 담은 HTML 을 주고 JS 로 **그 곡 플레이**에 진입시킨다.
 * ⚠️ SPA fallback 보다 **먼저** 등록해야 한다(안 그러면 index.html 의 일반 OG 가 나간다).
 * ⚠️ `/api/share?c=` 도 같은 핸들러를 쓴다(구 링크 호환).
 */
app.get("/s/:id", sharePageHandler);

/**
 * ---- /song/<채보id> : 곡별 검색 페이지 + 동적 사이트맵 (2026-12-18) ----
 * 곡명 제목/본문을 서버에서 내려줘 "ILLIT Magnetic rhythm game" 같은 롱테일 검색을 잡는다.
 * ⚠️ 정적 프론트 서빙보다 **먼저** 등록해야 한다 — 특히 /sitemap.xml 은
 *    public/sitemap.xml(홈만 있던 정적 파일)을 이 동적 핸들러가 대체한다.
 */
app.get("/song/:id", songPageHandler);
app.get("/sitemap.xml", sitemapHandler);

/**
 * ---- /pub : 발행용 임시 공개 파일 (릴스 영상·커버·IG OAuth 콜백 페이지) ----
 *
 * ⚠️⚠️ 이 경로는 게임 프론트 빌드 산출물(`dist/public`) **밖**(`<repo>/data/pub`)에 둔다.
 *   vite build 는 `emptyOutDir: true` 라 빌드할 때마다 dist/public 을 **통째로 비운다** →
 *   그 안에 두면 **배포가 도는 순간** Instagram 이 받아가던 영상이 사라져
 *   릴스 컨테이너가 `status_code=ERROR` 로 죽는다(2026-10-04 실사고:
 *   11:45 IG 발행 → 11:46 프론트 배포가 pub/*.mp4 를 삭제 → 컨테이너 3회 연속 실패).
 *   (favicon.svg·opengraph.jpg 는 게임의 `public/` 소스에 있어 빌드가 다시 복사해줘서 살아남는다.
 *    임시 공개 파일도 같은 원리로 **빌드가 건드리지 않는 곳**에 있어야 한다.)
 */
const PUBLICS_DIR = path.resolve(__dirname, "../../../data/pub");
fs.mkdirSync(PUBLICS_DIR, { recursive: true });
app.use(
  "/pub",
  express.static(PUBLICS_DIR, {
    index: false,
    setHeaders(res) {
      // 발행 직후 삭제하는 임시 파일이므로 아무것도 캐시하지 않는다
      res.setHeader("Cache-Control", "no-store");
    },
  }),
);

// ---- 정적 프론트 서빙 (단일 포트 베타 모드) ----
// 번들 기준 __dirname = artifacts/api-server/dist → ../../ = artifacts/
const FRONTEND_DIR = path.resolve(__dirname, "../../rhythm-game/dist/public");
const INDEX_HTML = path.join(FRONTEND_DIR, "index.html");

/**
 * ⚡ 정적 자산 gzip — **미리 만들어 둔 `<파일>.gz`** 를 대신 내려준다 (2026-11-09 실측)
 *
 * 왜: 로컬 베타(8080 + Tailscale 터널)는 CDN 이 없어서 JS/CSS 가 압축 없이 전송됐다.
 *   실측(4Mbps·캐시 끔): JS **576KB 그대로** → gzip 이면 176KB(30%), CSS 155KB → 24KB(15%).
 *   첫 로딩 1.0MB 중 약 530KB(-52%)가 이 한 곳에서 나온다.
 * ⚠️ `.gz` 가 없으면(빌드 스크립트 미실행 등) **원본을 그대로** 서빙한다 → 이 미들웨어가 없어도 안 깨진다.
 * ⚠️ `assets/` 는 해시 파일명이므로 immutable, 그 외(favicon·json)는 no-cache 로 재검증.
 */
const GZIP_TYPES: Record<string, string> = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function staticGzip(root: string) {
  return (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (!/\bgzip\b/i.test(String(req.headers["accept-encoding"] ?? "")))
      return next();
    const rel = decodeURIComponent(String(req.path ?? "")).replace(/^\/+/, "");
    if (!rel || rel.includes("..")) return next();
    const abs = path.join(root, rel);
    const type = GZIP_TYPES[path.extname(abs).toLowerCase()];
    if (!type) return next();
    const gz = `${abs}.gz`;
    let st: fs.Stats;
    try {
      st = fs.statSync(gz);
      if (!fs.statSync(abs).isFile()) return next();
    } catch {
      return next(); // 압축본 없음 → 정적 핸들러가 원본을 서빙
    }
    const etag = `W/"gz-${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("ETag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.statusCode = 304;
      res.end();
      return;
    }
    res.setHeader("Content-Type", type);
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Content-Length", String(st.size));
    res.setHeader(
      "Cache-Control",
      rel.startsWith("assets/")
        ? "public, max-age=31536000, immutable"
        : rel.endsWith(".html")
          ? "no-store, no-cache, must-revalidate, max-age=0"
          : "no-cache",
    );
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(gz).pipe(res);
  };
}

if (fs.existsSync(INDEX_HTML)) {
  // 프론트 정적 핸들러 **앞**에 둔다 (압축본이 있으면 그걸, 없으면 원본)
  app.use(staticGzip(FRONTEND_DIR));
  app.use(
    express.static(FRONTEND_DIR, {
      index: false,
      setHeaders(res, filePath) {
        // ⚠️ index.html 은 **no-store** 로 — no-cache 만으로는 일부 모바일 브라우저가
        //    페이지 자체를 캐시에 물고 놓지 않아 "새로고침해도 업데이트가 안 보이는" 사고가 났다(2026-10).
        //    저장 자체를 금지하고 재검증 헤더까지 함께 보낸다.
        if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
          res.setHeader("Pragma", "no-cache");
          res.setHeader("Expires", "0");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }),
  );

  // SPA fallback — /api·/pub 이외의 GET 요청은 모두 index.html
  //  ⚠️ /pub 을 반드시 제외한다: 없으면 없는 파일 요청이 index.html(200 text/html)로 응답돼
  //     Instagram 이 영상 대신 HTML 을 받아 컨테이너가 ERROR 로 죽는다.
  app.use((req, res, next) => {
    // ⚠️ 삭제된 옛 번들(/assets/index-옛해시.js) 요청은 캐시된 옛 index.html 을 가진
    //    브라우저가 서버에 닿는 유일한 지점이다(옛 HTML 에는 복구 스크립트도 없다).
    //    404 에 Clear-Site-Data: "cache" 를 붙여 그 브라우저의 HTTP 캐시를 비우면
    //    다음 새로고침에서 새 index.html 을 받아 빈 화면에서 빠져나온다(2026-12-16).
    if (req.path.startsWith("/assets/")) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Clear-Site-Data", '"cache"');
      res.status(404).type("text/plain").send("Not found");
      return;
    }
    if (
      (req.method !== "GET" && req.method !== "HEAD") ||
      req.path.startsWith("/api") ||
      req.path.startsWith("/pub") ||
      // ⚠️ 없는 정적 파일에 index.html 을 200 으로 주면 브라우저가 JS 대신 HTML 을
      //    받아 모듈 로딩이 깨진다(2026-12-16 실측). 파일 요청은 404 로.
      /\.[a-z0-9]+$/i.test(req.path)
    ) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.sendFile(INDEX_HTML);
  });

  logger.info(
    { FRONTEND_DIR },
    "Serving built frontend (single-port beta mode)",
  );
} else {
  logger.warn(
    { FRONTEND_DIR },
    "Frontend build not found — API only. Run: pnpm --filter @workspace/rhythm-game run build",
  );
}

export default app;
