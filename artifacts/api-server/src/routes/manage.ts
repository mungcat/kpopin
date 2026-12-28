/**
 * 🎛️ 미발행 채보 리스트 관리 (비밀링크 하위페이지) — 2026-10-30 종호님 요청
 *
 * 요구사항:
 *   1) 미발행 채보 리스트 관리 페이지 + **비밀 링크**
 *   2) 발행되거나 / 내가 삭제 누르면 리스트에서 **자동 제거**
 *
 * 설계 메모:
 *   · 리스트의 진실원본 = `data/unreleased_manage.json` (파일 하나, gitignore 대상 아님)
 *   · '발행됨' 판정 = 게임 DB(charts 테이블)의 video_id 집합. 목록 조회 때마다 대조하므로
 *     발행 즉시 **자동으로 목록에서 사라진다**(별도 크론 불필요).
 *   · 정기 채보 제작은 Muse 루틴이 맡고, 간헐 수정은 채팅 요청으로 처리한다.
 *     게임 안에서 Python 채보 제작을 즉시 실행하던 add/regen/gridfit/syncfix는
 *     2026-12-28 종호님 결정으로 제거했다(Fly 웹 서버는 게임·API·DB만 담당).
 */
import { Router, type IRouter } from "express";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { getChart, listCharts, updateChartData } from "@workspace/db";
import { rateLimit } from "../middlewares/rateLimit";
import { requireAnyCode } from "../middlewares/betaGate";
import { envFlag } from "../env";

const router: IRouter = Router();

/**
 * 관리 API 는 삭제까지 가능한 강한 권한 → IP당 분당 240회로 제한.
 */
router.use(rateLimit({ windowMs: 60_000, max: 240, keyPrefix: "manage" }));

const DATA_DIR = path.resolve(__dirname, "../../../data");
const PUB_DIR = path.join(DATA_DIR, "pub", "autochart");
const TRASH_DIR = path.join(PUB_DIR, "_trash");
const MANAGE_FILE = path.join(DATA_DIR, "unreleased_manage.json");
type Item = {
  vid: string;
  title?: string;
  artist?: string;
  added_at?: string;
  note?: string;
  status?: "unreleased" | "deleted" | "published" | "removed";
  bpm?: number;
  notes?: number;
  dur?: number;
  km?: number;
  match_med_ms?: number;
  match_60ms_pct?: number;
  warn?: string[];
  regen_count?: number;
  last_regen_at?: string;
  published_at?: string;
  removed_at?: string;
  history?: { at: string; action: string; detail?: string }[];
  /** 🔀 7키 마이그레이션 파생 항목 전용 — 원본(5키) 스토어 키. vid 는 `<원본>__7k` (2026-11-07) */
  src_vid?: string;
  /** 운영중 5키에서 만든 7키본이면 원본 DB 채보 id (같은 영상의 다른 5키본과 구분) */
  src_chart_id?: string;
  from?: string;
};

type Store = { version: number; secret: string; items: Record<string, Item> };

function readStore(): Store {
  try {
    const s = JSON.parse(fs.readFileSync(MANAGE_FILE, "utf8"));
    if (s && typeof s === "object" && s.items) return s as Store;
  } catch { /* 파일 없음 → 아래에서 생성 */ }
  const store: Store = {
    version: 1,
    secret: randomBytes(16).toString("hex"),
    items: {},
  };
  writeStore(store);
  return store;
}
function writeStore(s: Store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = MANAGE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1), "utf8");
  fs.renameSync(tmp, MANAGE_FILE);
}

/** 비밀키 검증 — 링크 자체가 비밀(파일명 토큰)이고, API도 키 없으면 401 */
function auth(req: any): boolean {
  // 2026-10-30 종호님: "이용자 별로 없으니 로그인·본인확인 없어도 됨"
  //   → 앱(메이킹 모드)에서는 키 없이도 접근 허용. 키를 보냈는데 틀리면 거부(오타 방지).
  // 키 없이 허용하는 게 불안하면 `.env` 에 `MANAGE_REQUIRE_KEY=1` (2026-12-13 리뷰).
  const store = readStore();
  const key = String(req.query.key ?? req.body?.key ?? req.headers["x-manage-key"] ?? "");
  if (!key) return !envFlag("MANAGE_REQUIRE_KEY");
  if (key.length < 8 || !store.secret) return false;
  // 타이밍 공격 방지: 길이가 같을 때만 상수시간 비교
  const a = Buffer.from(key);
  const b = Buffer.from(store.secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
function deny(res: any) {
  res.status(401).json({ ok: false, error: "unauthorized" });
}

/** 배포중(업로드 대기·검증 중) 판별 — 발행 파이프라인의 pending/queue 파일을 읽는다 */
function progressVids(): Set<string> {
  const set = new Set<string>();
  const files = [
    path.join(process.env.LOCALAPPDATA || "", "Temp", "bms-daily", "pending.json"),
    path.join(process.env.LOCALAPPDATA || "", "Temp", "bms-daily", "queue.json"),
  ];
  for (const f of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(f, "utf8"));
      const arr = Array.isArray(raw) ? raw : [raw];
      for (const it of arr) {
        const vid = it?.videoId ?? it?.vid;
        if (vid) set.add(String(vid));
      }
    } catch { /* 파일 없음 = 정상 */ }
  }
  return set;
}

function publishedVids(): Set<string> {
  const set = new Set<string>();
  try {
    for (const row of listCharts() as any[]) {
      const vid = row?.video_id ?? row?.videoId;
      if (vid) set.add(String(vid));
    }
  } catch { /* DB 조회 실패해도 목록은 떠야 한다 */ }
  return set;
}

/**
 * `${videoId}#${keyMode}` 집합 — 2026-11-07 7키 마이그레이션 도입으로 필요해졌다.
 *
 * 같은 영상의 5키/7키는 **서로 다른 채보**인데 video_id 는 동일하다. 예전처럼 video_id 만으로
 * '발행됨'을 판정하면 5K 를 발행하는 순간 7K 항목까지 발행 처리되어 목록에서 사라진다.
 */
function publishedKeys(): Set<string> {
  const set = new Set<string>();
  try {
    for (const row of listCharts() as any[]) {
      const vid = row?.video_id ?? row?.videoId;
      const km = row?.key_mode ?? row?.keyMode ?? 5;
      if (vid) set.add(`${String(vid)}#${Number(km) || 5}`);
    }
  } catch { /* DB 조회 실패해도 목록은 떠야 한다 */ }
  return set;
}

/** ♻️ pub JSON 의 `transplant` 키 → 관리목록 카드가 쓰는 `tp` 형태로 변환.
 *
 *  ⚠️ 왜 필요한가 (2026-12-05 종호님 신고: *"채보 이식구간을 메이킹탭에도 알 수 있게 표기해 주길"*)
 *   · 기존엔 `data/transplant_report.json` **하나만** 봤는데, 그 리포트는 **일부 곡만** 담고 있다
 *     (실측: 배포전 19건 중 리포트에 있는 건 **2건**뿐 → 카드에 🔗 블록 자체가 안 떠서 "알 수가 없다").
 *   · 실제 이식 데이터는 **곡별 pub JSON 안**(`data/pub/autochart/<vid>.json` 의 `transplant`)에 이미 있다
 *     (실측: 배포전 19건 중 **9건**에 존재) → 여기서 읽어 **항상** 이식 여부·구간을 띄운다.
 */
function tpFromPub(tpRaw: any, totalNotes?: number): any {
  if (!tpRaw || typeof tpRaw !== "object") {
    // 이식 정보 자체가 없음 = 이식 시도 안 됨/원본 없음 → 카드에 사유를 띄운다
    return { transplanted: false, reason: ["이식할 기존 채보가 없어요"] };
  }
  const list = Array.isArray(tpRaw.regions) && tpRaw.regions.length > 0 ? tpRaw.regions : [tpRaw];
  const segments = list.map((r: any) => {
    const m = Array.isArray(r?.match) ? r.match : Array.isArray(tpRaw.match) ? tpRaw.match : [];
    return {
      dst: r?.region_dst ?? tpRaw.region_dst,
      src: r?.region ?? tpRaw.region,
      delta: r?.delta ?? tpRaw.delta,
      notes: r?.notes ?? tpRaw.notes,
      ms: m[0],
      pct: m[1],
    };
  });
  const injected = segments.reduce((s: number, x: any) => s + (Number(x.notes) || 0), 0);
  return {
    transplanted: true,
    src_vid: tpRaw.src_vid,
    src_title: tpRaw.src_title,
    corr: tpRaw.corr,
    notes_injected: injected,
    // ⚠️ 100 초과 방지 — 이식 후 노트를 지우면 주입 수가 최종 노트 수보다 커져 "106%" 같은 값이 나온다(혼란).
    coverage: totalNotes ? Math.min(100, Math.round((injected / totalNotes) * 1000) / 10) : undefined,
    segments,
  };
}

function chartStats(vid: string) {
  const empty = {
    bpm: undefined as any,
    notes: undefined as number | undefined,
    km: undefined as any,
    title: undefined as any,
    artist: undefined as any,
    tpRaw: undefined as any,
    exists: false,
  };
  try {
    const p = path.join(PUB_DIR, `${vid}.json`);
    const d = JSON.parse(fs.readFileSync(p, "utf8"));
    return {
      bpm: d?.bpm,
      notes: Array.isArray(d?.notes) ? d.notes.length : undefined,
      km: d?.km,
      title: d?.title,
      artist: d?.artist,
      /** ♻️ pub JSON 안의 이식 정보(있으면) — 리포트에 없는 곡도 카드에 이식구간을 띄우기 위해 함께 돌려준다 */
      tpRaw: d?.transplant,
      exists: true,
    };
  } catch {
    return empty;
  }
}

// ---------------- 라우트 ----------------
/**
 * 목록 (2026-10-30 개편) — 앱 메이킹 모드의 리스트업 + 별도 관리 페이지가 **같은 API**를 쓴다.
 *
 *  · status: pre(배포전) | progress(배포중) | live(운영중) | deleted(삭제) | all
 *  · q: 제목·아티스트·videoId 검색 / offset·limit(기본 10): 무한 스크롤
 *  · 상태는 **자동 판정**한다 — 게임 DB(charts)에 있으면 운영중, 발행 대기(pending/queue)면 배포중.
 *    그래서 배포하면 "배포전" 목록에서 저절로 빠지고 "운영중"으로 옮겨간다(누를 필요 없음).
 *  · DB에만 있는(과거 발행) 곡도 운영중으로 함께 노출 → 편집 후 재배포 가능.
 */
router.get("/manage/list", (req, res) => {
  if (!auth(req)) return deny(res);
  const store = readStore();
  const pubKey = publishedKeys();
  const prog = progressVids();
  const q = String(req.query.q ?? "").trim().toLowerCase();
  const status = String(req.query.status ?? "pre");
  const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 10) || 10));

  // 🔗 이식(트랜스플랜트) 매칭 요약 — 파이프라인이 만든 리포트(data/transplant_report.json)를 그대로 실어 보낸다
  //    (2026-11-08 종호님: *"13개곡도 기존 쇼폼 채보 매칭이 전혀 안된거 같은데 왜 에디팅 블록에는 매칭결과 요약이 없지?"*)
  let tpRep: Record<string, any> = {};
  try {
    tpRep = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "transplant_report.json"), "utf8"));
  } catch {
    /* 리포트 없으면 표시 생략 */
  }

  // 🎹 7키 시범운영: 원본 5키 카드가 "이미 7키본 있음"을 알아야 중복 생성을 막을 수 있다.
  // 배포전/운영중 어느 쪽에 있든 활성 7키본이 있으면 has_7k=true (삭제된 것만 제외).
  const sevenSrcs = new Set<string>();
  for (const [vid, it] of Object.entries(store.items)) {
    if (Number(it.km ?? 5) !== 7) continue;
    if (it.status === "deleted" || it.status === "removed") continue;
    sevenSrcs.add(String(it.src_vid ?? vid.replace(/__7k$/, "")));
  }
  for (const key of pubKey) {
    if (key.endsWith("#7")) sevenSrcs.add(key.slice(0, -2));
  }
  const liveChartIds = new Map<string, string>();
  try {
    for (const c of listCharts()) {
      if (c.videoId) liveChartIds.set(`${c.videoId}#${Number(c.keyMode) || 5}`, c.id);
    }
  } catch { /* DB 조회 실패해도 목록은 뜬다 */ }

  const rows: any[] = [];
  const seen = new Set<string>();
  let changed = false;

  for (const [vid, it] of Object.entries(store.items)) {
    // 🔀 같은 영상의 5K/7K 는 별개 항목 → 판정·중복제거 키에 **키모드를 포함**한다 (2026-11-07)
    const srcVid = String(it.src_vid ?? vid);
    const km = Number(it.km ?? 5) || 5;
    const skey = `${srcVid}#${km}`;
    seen.add(skey);
    let st: string;
    if (it.status === "deleted" || it.status === "removed") {
      // 'removed' = 사용자가 채보를 삭제한 항목(2026-11-08) → 목록 '삭제' 탭에만 노출, 미발행 목록엔 안 뜬다
      st = "deleted";
    } else if (pubKey.has(skey)) {
      st = "live";
      if (it.status !== "published") {
        it.status = "published";
        it.published_at = it.published_at ?? new Date().toISOString();
        changed = true;
      }
    } else if (prog.has(srcVid)) {
      st = "progress";
    } else {
      st = "pre";
    }
    const disk = chartStats(vid);
    rows.push({
      vid,
      chart_id: liveChartIds.get(skey),
      src_vid: it.src_vid,
      src_chart_id: it.src_chart_id,
      has_7k: km === 5 && sevenSrcs.has(srcVid),
      from: it.from,
      title: it.title ?? disk.title,
      artist: it.artist ?? disk.artist,
      status: st,
      added_at: it.added_at,
      published_at: it.published_at,
      bpm: it.bpm ?? disk.bpm,
      notes: it.notes ?? disk.notes,
      dur: it.dur,
      km: it.km ?? disk.km,
      match_med_ms: it.match_med_ms,
      match_60ms_pct: it.match_60ms_pct,
      // 🔗 이식 매칭 요약 — ① 파이프라인 리포트(구간·상관·정합) 우선, ② 없으면 **pub JSON 의 transplant**
      //    (2026-12-05: 리포트가 일부 곡만 담고 있어 배포전 카드에 🔗 블록이 안 뜨던 문제 수정)
      tp: tpRep[vid] ?? tpFromPub(disk.tpRaw, disk.notes),
      warn: it.warn ?? [],
      regen_count: it.regen_count ?? 0,
      in_store: true,
    });
  }

  // 게임에 이미 발행된 곡(=운영중) — 관리목록에 없던 것도 편집·재배포할 수 있게 노출
  try {
    // ⚠️ @workspace/db 의 mapRow 는 **camelCase** 로 매핑한다(videoId/noteCount/keyMode/shareUrl/publishedAt).
    for (const c of listCharts() as any[]) {
      const vid = String(c?.videoId ?? c?.video_id ?? "");
      const km = Number(c?.keyMode ?? c?.key_mode ?? 5) || 5;
      if (!vid || seen.has(`${vid}#${km}`)) continue;
      seen.add(`${vid}#${km}`);
      // ♻️ 운영중(발행된) 곡도 같은 방식으로 이식 여부·구간을 띄운다(2026-12-05)
      const diskLive = chartStats(vid);
      rows.push({
        vid,
        chart_id: c.id,
        has_7k: km === 5 && sevenSrcs.has(vid),
        title: c.title,
        artist: c.artist,
        status: "live",
        published_at: c.publishedAt ? new Date(Number(c.publishedAt)).toISOString() : undefined,
        bpm: c.bpm,
        notes: c.noteCount,
        km: c.keyMode,
        share_url: c.shareUrl,
        tp: tpRep[vid] ?? tpFromPub(diskLive.tpRaw, diskLive.notes ?? (Number(c.noteCount) || undefined)),
        warn: [],
        in_store: false,
      });
    }
  } catch { /* DB 조회 실패해도 목록은 뜬다 */ }

  const counts: Record<string, number> = { pre: 0, progress: 0, live: 0, deleted: 0 };
  for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;

  const rank: Record<string, number> = { pre: 0, progress: 1, live: 2, deleted: 3 };
  const filtered = rows
    .filter((r) => (status === "all" || status === "" ? true : r.status === status))
    .filter((r) => !q || `${r.title ?? ""} ${r.artist ?? ""} ${r.vid}`.toLowerCase().includes(q))
    .sort((a, b) => {
      const d = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      if (d !== 0) return d;
      const ta = String(b.added_at ?? b.published_at ?? "");
      const tb = String(a.added_at ?? a.published_at ?? "");
      return ta.localeCompare(tb);
    });

  const page = filtered.slice(offset, offset + limit).map((r) => {
    /**
     * 🔗 배포전(pre) 곡의 재생·편집 링크 기준 오리진.
     *   예전엔 `sing.tail8e6e1a.ts.net`(개발 PC 펀널)이 하드코딩돼 있어 PC가 꺼지면 열리지 않았다.
     *   → `PUBLIC_BASE_URL`(없으면 kpopin.fly.dev)로 만들어 어디서 열든 동작하게 한다.
     *   발행된 곡은 share_url(이미 fly 도메인)을 그대로 쓰므로 영향 없다.
     */
    const ORIGIN = (process.env.PUBLIC_BASE_URL || "https://kpopin.fly.dev").replace(/\/+$/, "");
    const chartQs = `/pub/autochart/${r.vid}.json`;
    const play = r.share_url || `${ORIGIN}/?json=${chartQs}`;
    const edit = `${ORIGIN}/?json=${chartQs}&edit=1`;
    /**
     * 🎛️ 메이킹 출신 표시 (2026-11-07 종호님 요청)
     *   이 링크로 들어온 플레이는 리절트가 **메이킹 전용 결과**(메이킹으로/편집하기/바로 발행/삭제)로 바뀌고
     *   뒤로가기도 메이킹 탭으로 온다. `mvid` = 스토어 키(편집·삭제·발행에 그대로 사용),
     *   `medit` = 라이브 발행곡처럼 스토어 밖 항목도 편집으로 갈 수 있게 함께 실어 보낸다.
     */
    const withOrigin = (u: string) =>
      `${u}${u.includes("?") ? "&" : "?"}origin=making&mvid=${encodeURIComponent(r.vid)}&medit=${encodeURIComponent(edit)}`;
    return { ...r, play: withOrigin(play), edit: withOrigin(edit) };
  });

  if (changed) writeStore(store);
  res.json({
    ok: true,
    total: filtered.length,
    counts,
    offset,
    limit,
    has_more: offset + limit < filtered.length,
    items: page,
    all_count: rows.length,
  });
});

/**
 * 🔄 **파이프라인 채보 → DB 반영(db-sync)** (2026-11-08 종호님: *"발행/갱신 시 DB 동기화"*)
 *
 * 앱은 DB `chart_data` 를 재생하는데(SSOT) 파이프라인은 pub 파일만 갱신했다 → **앱에 반영이 안 됐다.**
 * 이 엔드포인트가 `pub/autochart/<vid>.json` 을 읽어 **발행된 행의 본문·노트수·BPM 을 갱신**한다.
 * (미발행 곡이면 updated=0 → 발행 전에는 손댈 게 없다고 알려준다)
 */
router.post("/manage/db-sync", (req, res) => {
  if (!auth(req)) return deny(res);
  const vid = String(req.body?.vid ?? "");
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(vid)) return res.status(400).json({ ok: false, error: "bad_vid" });
  const pubPath = path.join(PUB_DIR, `${vid}.json`);
  if (!fs.existsSync(pubPath)) return res.status(404).json({ ok: false, error: "no_pub_chart" });
  let raw = "";
  let parsed: any = null;
  try {
    raw = fs.readFileSync(pubPath, "utf8");
    parsed = JSON.parse(raw);
  } catch {
    return res.status(500).json({ ok: false, error: "bad_json" });
  }
  const noteCount = Array.isArray(parsed?.notes) ? parsed.notes.length : null;
  const bpm = typeof parsed?.bpm === "number" ? parsed.bpm : null;
  let updated = 0;
  try {
    updated = updateChartData(vid, { chartData: raw, noteCount, bpm });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e).slice(0, 120) });
  }
  res.json({
    ok: true,
    vid,
    updated,
    published: updated > 0,
    noteCount,
    bpm,
    breaks: Array.isArray(parsed?.breaks) ? parsed.breaks.length : 0,
    gridSegments: Array.isArray(parsed?.gridSegments) ? parsed.gridSegments.length : 0,
  });
});

/**
 * 🔀 5키 채보 → 7키 시범운영본 생성 (2026-12-28 종호님 요청)
 *
 * · 운영중(릴리즈) 5키든 배포전 5키든, 결과는 항상 **배포전(unreleased)** 별도 항목
 *   (`<videoId>__7k`)으로만 만든다. 바로 공개하지 않는다.
 * · AI 재생성이 아니라 같은 노트 타임라인의 결정적 변환이다.
 * · 기본 대칭 구조를 유지하는 매핑: **1→1, 2→2, 3→4, 4→6, 5→7**.
 *   가운데 3번만 7키 중앙(4)에 두고 양쪽 빈 레인(3·5)은 이후 편집으로 채운다.
 * · 이미 활성 7키본(배포전 또는 운영중)이 있으면 덮어쓰지 않는다. 편집 중인 7키본 보호가 우선이다.
 * · 아무나 만들지 못하게 초대코드(정식/제출) 등급을 요구한다. 제출 등급도 결과는 배포전까지만 간다.
 */
const KM7_MAP: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 6, 5: 7 };

router.post("/manage/keymode7", requireAnyCode(), (req, res) => {
  if (!auth(req)) return deny(res);
  const store = readStore();
  const requestedVid = String(req.body?.vid ?? "").trim();
  const requestedChartId = String(req.body?.chart_id ?? req.body?.chartId ?? "").trim();
  if (!requestedVid && !requestedChartId) {
    return res.status(400).json({ ok: false, error: "vid_required" });
  }
  if (requestedVid.endsWith("__7k")) {
    return res.status(400).json({ ok: false, error: "not_5k", km: 7 });
  }

  // 운영중 카드는 chart_id로 정확한 DB 본문을 집는다. 같은 영상의 다른 5키본을 잘못 복사하면 안 된다.
  const live = requestedChartId ? getChart(requestedChartId) : null;
  if (requestedChartId && !live) {
    return res.status(404).json({ ok: false, error: "chart_not_found" });
  }
  const src = String(live?.videoId ?? requestedVid).trim();
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(src)) {
    return res.status(400).json({ ok: false, error: "bad_vid" });
  }
  if (live && requestedVid && requestedVid !== src) {
    return res.status(400).json({ ok: false, error: "vid_mismatch" });
  }

  const it = store.items[src];
  const srcKm = Number(live?.keyMode ?? it?.km ?? 5) || 5;
  if (srcKm !== 5) return res.status(400).json({ ok: false, error: "not_5k", km: srcKm });
  if (!live && !it) return res.status(404).json({ ok: false, error: "not_found" });
  if (!live && (it?.status === "deleted" || it?.status === "removed")) {
    return res.status(400).json({ ok: false, error: "source_deleted" });
  }

  const key = `${src}__7k`;
  const prev = store.items[key];
  const published7 = publishedKeys().has(`${src}#7`);
  const orphanFile = !prev && fs.existsSync(path.join(PUB_DIR, `${key}.json`));
  if (published7 || orphanFile || (prev && prev.status !== "deleted" && prev.status !== "removed")) {
    return res.status(409).json({
      ok: false,
      error: "already_exists",
      vid: key,
      src_vid: src,
      status: published7 ? "live" : "pre",
    });
  }

  let body: any = null;
  if (live?.chartData) {
    try { body = JSON.parse(live.chartData); } catch { body = null; }
  }
  if (!body) {
    try {
      body = JSON.parse(fs.readFileSync(path.join(PUB_DIR, `${src}.json`), "utf8"));
    } catch {
      return res.status(404).json({ ok: false, error: "body_missing", file: `${src}.json` });
    }
  }
  const bodyKm = Number(body?.km ?? body?.keyMode ?? srcKm) || srcKm;
  if (bodyKm !== 5) return res.status(400).json({ ok: false, error: "not_5k", km: bodyKm });

  const srcNotes: any[] = Array.isArray(body?.notes) ? body.notes : [];
  if (!srcNotes.length) return res.status(400).json({ ok: false, error: "no_notes" });
  const badKeys = [...new Set(srcNotes.map((n) => Number(n?.key)).filter((k) => !(k in KM7_MAP)))];
  if (badKeys.length) {
    return res.status(400).json({ ok: false, error: "not_5k_notes", keys: badKeys.slice(0, 10) });
  }

  const notes = srcNotes.map((n) => ({ ...n, key: KM7_MAP[Number(n.key)] }));
  const baseTitle = String(live?.title ?? it?.title ?? body?.title ?? src).replace(/\s*·\s*7K\s*$/, "");
  const title = `${baseTitle} · 7K`;
  const artist = live?.artist ?? it?.artist ?? body?.artist;
  const bpm = live?.bpm ?? it?.bpm ?? body?.bpm;
  const dur = it?.dur ?? Math.max(...notes.map((n) => (Number(n.time) || 0) + (Number(n.duration) || 0)));
  const out: any = {
    ...body,
    vid: src,
    videoId: src,
    title,
    artist,
    bpm,
    km: 7,
    keyMode: 7,
    notes,
    migrated: {
      from: src,
      src_chart_id: live?.id,
      km_from: 5,
      km_to: 7,
      map: "1,2,4,6,7",
      at: new Date().toISOString(),
    },
  };
  delete out.transplant; // 이식 메타는 5키 기준이라 7키본에선 의미가 없다
  try {
    fs.mkdirSync(PUB_DIR, { recursive: true });
    const target = path.join(PUB_DIR, `${key}.json`);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
    fs.renameSync(tmp, target);
  } catch (e) {
    return res.status(500).json({ ok: false, error: "write_failed", detail: String(e) });
  }

  const now = new Date().toISOString();
  store.items[key] = {
    vid: key,
    src_vid: src,
    src_chart_id: live?.id,
    from: live ? "live-5k-migrate" : "5k-migrate",
    title,
    artist,
    bpm,
    notes: notes.length,
    dur,
    km: 7,
    status: "unreleased",
    added_at: now,
    warn: [],
    regen_count: 0,
    history: [
      { at: now, action: "keymode7", detail: `5K → 7K 1·2·4·6·7 변환 (${notes.length}노트) · 배포전 생성` },
    ],
  };
  writeStore(store);
  res.json({
    ok: true,
    vid: key,
    src_vid: src,
    src_chart_id: live?.id,
    km: 7,
    notes: notes.length,
    title,
    status: "pre",
    map: [1, 2, 4, 6, 7],
  });
});

/** 삭제(리스트에서 제거) — 파일은 _trash 로 이동 */
router.post("/manage/remove", (req, res) => {
  if (!auth(req)) return deny(res);
  const store = readStore();
  const vid = String(req.body?.vid ?? "");
  const it = store.items[vid];
  if (!it) return res.status(404).json({ ok: false, error: "not_found" });
  const reason = String(req.body?.reason ?? "deleted");
  const now = new Date().toISOString();
  it.status = reason === "published" ? "published" : "deleted";
  it.removed_at = now;
  it.history = [...(it.history ?? []), { at: now, action: "remove", detail: reason }].slice(-20);
  writeStore(store);
  try {
    fs.mkdirSync(TRASH_DIR, { recursive: true });
    const src = path.join(PUB_DIR, `${vid}.json`);
    if (fs.existsSync(src)) fs.renameSync(src, path.join(TRASH_DIR, `${vid}.json`));
  } catch { /* 파일 이동 실패는 목록 제거에 영향 없음 */ }
  res.json({ ok: true, vid, status: it.status });
});

/** 동기화 — 디스크에 있는데 목록에 없는 채보를 흡수 + 발행/삭제 정리 */
router.post("/manage/sync", (req, res) => {
  if (!auth(req)) return deny(res);
  const store = readStore();
  const pub = publishedVids();
  const now = new Date().toISOString();
  let added = 0, removed = 0;
  let files: string[] = [];
  try { files = fs.readdirSync(PUB_DIR).filter((f) => f.endsWith(".json")); } catch { /* 없음 */ }
  for (const f of files) {
    const vid = f.replace(/\.json$/, "");
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) continue; // _index.json 등 제외
    const known = store.items[vid];
    if (pub.has(vid)) {
      if (known && known.status !== "published") { known.status = "published"; known.published_at = now; removed++; }
      continue;
    }
    if (known) { if (known.status === "published") { known.status = "unreleased"; delete known.published_at; } continue; }
    const st = chartStats(vid);
    store.items[vid] = {
      vid, title: st.title, artist: st.artist, bpm: st.bpm, notes: st.notes, km: st.km,
      added_at: now, status: "unreleased", warn: [],
      history: [{ at: now, action: "sync", detail: "디스크 스캔으로 흡수" }],
    };
    added++;
  }
  for (const [vid, it] of Object.entries(store.items)) {
    if (it.status === "unreleased" && pub.has(vid)) { it.status = "published"; it.published_at = now; removed++; }
  }
  writeStore(store);
  res.json({ ok: true, scanned: files.length, added, removed });
});

export default router;
