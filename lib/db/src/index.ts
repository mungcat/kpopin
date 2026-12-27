/**
 * 로컬 SQLite 데이터 레이어 (Node.js 24 내장 node:sqlite 사용)
 *
 * - 네이티브 컴파일/외부 서비스 의존성 0개 (Docker·Postgres·Supabase 불필요)
 * - DB 파일 위치: <repo root>/data/bms.db (환경변수 DB_PATH로 재정의 가능)
 */
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/** cwd에서 위로 올라가며 pnpm-workspace.yaml(=repo root)을 찾는다.
 *  esbuild 번들 후에도 import.meta.url이 dist/를 가리키는 문제를 피하기 위함. */
function findRepoRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return start;
}

const repoRoot = findRepoRoot(process.cwd());
export const DB_FILE =
  process.env.DB_PATH && process.env.DB_PATH.trim().length > 0
    ? path.resolve(process.env.DB_PATH)
    : path.join(repoRoot, "data", "bms.db");

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

export const db = new DatabaseSync(DB_FILE);
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA busy_timeout = 5000");

/** charts 테이블 보장 (컬럼 드리프트 없이 한 곳에서 정의) */
export function ensureSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS charts (
      id           TEXT PRIMARY KEY,
      title        TEXT    NOT NULL,
      artist       TEXT    NOT NULL DEFAULT 'Unknown',
      bpm          INTEGER NOT NULL DEFAULT 120,
      video_id     TEXT,
      note_count   INTEGER NOT NULL DEFAULT 0,
      key_mode     INTEGER NOT NULL DEFAULT 5,
      share_url    TEXT    NOT NULL,
      published_at INTEGER NOT NULL,
      /* 🆕 2026-11-15: 채보 **수정일** — 주간 랭킹의 "신곡 부스트" 기준(발행일 또는 수정일 7일 이내).
         채보 본문(chart_data)·메타가 갱신될 때마다 갱신된다(insertChart 시엔 published_at 과 동일). */
      updated_at   INTEGER,
      likes        INTEGER NOT NULL DEFAULT 0,
      weekly_likes TEXT    NOT NULL DEFAULT '{}',
      plays        INTEGER NOT NULL DEFAULT 0,
      weekly_plays TEXT    NOT NULL DEFAULT '{}',
      chart_data   TEXT
    );
  `);
  // 마이그레이션: 기존 DB에 없는 컬럼을 추가한다
  //  · chart_data — 커뮤니티 채보 로딩을 shareUrl 파싱 → 서버 저장 방식으로 전환(2026-10)
  //  · updated_at — 주간 랭킹 신곡 부스트 기준(2026-11-15). 기존 행은 published_at 으로 백필해
  //    "예전 곡이 갑자기 신곡으로 뜨는" 일이 없게 한다(백필 후엔 두 값이 같다).
  try {
    const cols = new Set(
      (db.prepare(`PRAGMA table_info(charts)`).all() as Array<{ name?: string }>).map((c) =>
        String(c?.name ?? ""),
      ),
    );
    if (!cols.has("chart_data")) {
      db.exec(`ALTER TABLE charts ADD COLUMN chart_data TEXT`);
    }
    if (!cols.has("updated_at")) {
      db.exec(`ALTER TABLE charts ADD COLUMN updated_at INTEGER`);
    }
    db.exec(`UPDATE charts SET updated_at = published_at WHERE updated_at IS NULL`);
  } catch {
    /* 컬럼 확인 실패 시 무시 (CREATE TABLE이 이미 처리) */
  }
  db.exec(
    `CREATE INDEX IF NOT EXISTS charts_published_at_idx ON charts (published_at DESC);`,
  );

  // 좋아요/재생 중복 방지용 (IP+채보+종류+날짜 단위로 하루 1회)
  db.exec(`
        CREATE TABLE IF NOT EXISTS interactions (
          ip       TEXT NOT NULL,
          chart_id TEXT NOT NULL,
          kind     TEXT NOT NULL,
          day      TEXT NOT NULL,
          PRIMARY KEY (ip, chart_id, kind, day)
        );
      `);

  // 📊 DAU(일간 활성 사용자) 집계 — 개인정보/IP를 저장하지 않고 익명 ID 해시만 하루 1행
  //    🆕 2026-12-05: `ref` = **유입경로**(마케팅 채널 귀속). `?ref=yt`·`?utm_source=ig` 등에서 온다.
  //    ⚠️ 신규 컬럼이므로 **기존 DB 에는 ALTER** 로 붙인다(아래). 옛 행은 NULL = '(기록전)'.
  db.exec(`
        CREATE TABLE IF NOT EXISTS visits (
          day  TEXT    NOT NULL,
          vid  TEXT    NOT NULL,
          seen INTEGER NOT NULL,
          ref  TEXT,
          PRIMARY KEY (day, vid)
        );
      `);
  try {
    const vcols = new Set(
      (db.prepare(`PRAGMA table_info(visits)`).all() as Array<{ name?: string }>).map((c) =>
        String(c?.name ?? ""),
      ),
    );
    if (!vcols.has("ref")) db.exec(`ALTER TABLE visits ADD COLUMN ref TEXT`);
  } catch {
    /* 컬럼 확인 실패 시 무시 (CREATE TABLE이 이미 처리) */
  }
  db.exec(`CREATE INDEX IF NOT EXISTS visits_day_idx ON visits (day);`);

  // 🏆 게임 점수 랭킹 (세션 최고 콤보 탑10) — 2026-10-24 신설
  //   · 로그인이 없으므로 **익명 기기ID 해시(visits 와 같은 방식)** 를 PK 로 쓴다(원본 ID 미저장).
  //   · 기기당 1행 · 더 높은 콤보일 때만 갱신 → 중복·연타 제출이 순위를 부풀리지 못한다.
  db.exec(`
        CREATE TABLE IF NOT EXISTS scores (
          vid        TEXT PRIMARY KEY,
          nickname   TEXT    NOT NULL,
          comment    TEXT    NOT NULL DEFAULT '',
          combo      INTEGER NOT NULL,
          score      INTEGER NOT NULL DEFAULT 0,
          accuracy   REAL    NOT NULL DEFAULT 0,
          chart_id   TEXT,
          video_id   TEXT,
          day        TEXT    NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS scores_combo_idx ON scores (combo DESC, updated_at ASC);`,
  );
  // 🏁 등록 시점의 **런(run)** — 랭킹 행을 펼치면 "그 런에서 친 곡 순서"를 보여준다 (2026-11-28)
  try {
    db.exec(`ALTER TABLE scores ADD COLUMN run_id TEXT`);
  } catch {
    /* 이미 있으면 무시 */
  }
  // 🚫 어뷰징(콤보 조작) 감지 — 블라인드 + 24시간 뒤 자동 삭제 (2026-12-08 종호님)
  //   · `flagged=1` 이면 랭킹 칸에 기록 대신 경고가 뜨고 콤보/점수는 감춘다.
  //   · `flagged_at` + 24시간이 지나면 **조회 시점에** 행을 지운다(별도 크론 불필요).
  for (const sql of [
    `ALTER TABLE scores ADD COLUMN flagged INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE scores ADD COLUMN flag_reason TEXT`,
    `ALTER TABLE scores ADD COLUMN flagged_at INTEGER`,
  ]) {
    try {
      db.exec(sql);
    } catch {
      /* 이미 있으면 무시 */
    }
  }

  // 🎧 플레이 로그 (랭킹 '펼치기' — 누가 어떤 순서로 어떤 곡을 몇 점으로 끝냈나) — 2026-11-28 신설
  //   · 기기·주차·곡 단위 1행. 같은 곡을 다시 하면 plays +1, 점수는 **최고값**만 남긴다.
  //   · `first_at` = 그 주에 이 곡을 **처음** 끝낸 시각 → 목록의 '순서'(따라하기 순서).
  //   · `last_at` = 마지막으로 끝낸 시각 → 랭킹 접힘 상태의 "마지막 곡" 표시.
  //   · 콤보 랭킹(주간)과 같은 경계에서 초기화된다(주차 키 = kstWeekStart).
  db.exec(`
        CREATE TABLE IF NOT EXISTS play_log (
          week_key   TEXT    NOT NULL,
          vid        TEXT    NOT NULL,
          chart_id   TEXT    NOT NULL,
          video_id   TEXT,
          title      TEXT    NOT NULL DEFAULT '',
          artist     TEXT    NOT NULL DEFAULT '',
          score      INTEGER NOT NULL DEFAULT 0,
          combo      INTEGER NOT NULL DEFAULT 0,
          accuracy   REAL    NOT NULL DEFAULT 0,
          plays      INTEGER NOT NULL DEFAULT 1,
          first_at   INTEGER NOT NULL,
          last_at    INTEGER NOT NULL,
          PRIMARY KEY (week_key, vid, chart_id)
        );
      `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS play_log_week_vid_idx ON play_log (week_key, vid, first_at ASC);`,
  );
  // 🏁 **런(run)** = 한 세션(탭)의 연속 플레이 묶음 (2026-11-28 종호님:
  //   *"4곡 플레이해서 랭킹 등록했으면 그 4곡을 리스트로 … 따라하는 의미가 있잖아"*)
  //   → 랭킹 행을 펼치면 **그 등록이 나온 런의 곡 순서**를 보여주고 그대로 따라한다.
  try {
    db.exec(`ALTER TABLE play_log ADD COLUMN run_id TEXT`);
  } catch {
    /* 이미 있으면 무시 (기존 DB 마이그레이션) */
  }
  db.exec(
    `CREATE INDEX IF NOT EXISTS play_log_run_idx ON play_log (week_key, vid, run_id, first_at ASC);`,
  );

  // 🏁 런별 **플레이 순서** 전용 테이블 (2026-11-29 종호님 신고로 신설)
  //   왜 play_log 로는 안 되나: play_log 는 (week_key, vid, chart_id) 로 **주 단위 1행**이라,
  //   어제 친 곡을 오늘 다시 치면 run_id 가 옛 런에 남아 → **오늘 런 목록에서 그 곡이 빠진다**.
  //   실측(2026-11-29 싱싱이): 캐치캐치(00:21·13:34 2회) → 오늘 런(13:35~) 펼치기에 2곡만 뜸 ✗
  //   → 런 기록은 **런마다 별도 행**으로 남겨 순서를 정확히 보존한다(play_log 는 주간 집계 그대로).
  db.exec(`
        CREATE TABLE IF NOT EXISTS run_plays (
          run_id     TEXT NOT NULL,
          week_key   TEXT NOT NULL,
          vid        TEXT NOT NULL,
          chart_id   TEXT NOT NULL,
          video_id   TEXT,
          title      TEXT NOT NULL DEFAULT '',
          artist     TEXT NOT NULL DEFAULT '',
          score      INTEGER NOT NULL DEFAULT 0,
          combo      INTEGER NOT NULL DEFAULT 0,
          accuracy   REAL    NOT NULL DEFAULT 0,
          at         INTEGER NOT NULL,
          first_at   INTEGER NOT NULL,
          PRIMARY KEY (run_id, chart_id)
        );
      `);
  db.exec(`CREATE INDEX IF NOT EXISTS run_plays_run_idx ON run_plays (run_id, at ASC);`);
  // 1회 백필 — 기존 play_log 의 런 기록을 옮겨온다(비어 있을 때만). at = 그 런에서 처음 친 시각 근사.
  try {
    const cnt = Number(
      (db.prepare(`SELECT COUNT(*) AS n FROM run_plays`).get() as { n?: number } | undefined)?.n ?? 0,
    );
    if (cnt === 0) {
      db.exec(`
        INSERT OR IGNORE INTO run_plays
          (run_id, week_key, vid, chart_id, video_id, title, artist, score, combo, accuracy, at, first_at)
        SELECT run_id, week_key, vid, chart_id, video_id, title, artist, score, combo, accuracy,
               first_at, first_at
          FROM play_log WHERE run_id IS NOT NULL AND run_id <> ''
      `);
    }
  } catch {
    /* 백필 실패해도 신규 기록은 정상 동작 */
  }

  // 🎯 주간 미션 (풀버전 랭킹 코너) — 2026-11-09 신설
  //   · mission_weeks: 주차별 미션 3곡(채보 스냅샷 포함) + 리셋 시점 집계 스냅샷
  //   · mission_progress: 주차·기기·곡별 진행(완주/최고 정확도/올콤보). 곡별 **최고**만 남긴다.
  db.exec(`
        CREATE TABLE IF NOT EXISTS mission_weeks (
          week_key   TEXT PRIMARY KEY,
          songs      TEXT NOT NULL,
          snapshot   TEXT,
          created_at INTEGER NOT NULL
        );
      `);
  db.exec(`
        CREATE TABLE IF NOT EXISTS mission_progress (
          week_key   TEXT NOT NULL,
          vid        TEXT NOT NULL,
          video_id   TEXT NOT NULL,
          cleared    INTEGER NOT NULL DEFAULT 0,
          accuracy   REAL    NOT NULL DEFAULT 0,
          all_combo  INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (week_key, vid, video_id)
        );
      `);
  db.exec(
    `CREATE INDEX IF NOT EXISTS mission_progress_week_idx ON mission_progress (week_key, video_id);`,
  );

  // 📉 홈 인기차트 신곡 버프 차감 (2026-12-22 종호님 확정, 2026-12-23 00:00 KST 첫 적용)
  //   · 매일 00:00 직전 순위 1위 = 버프 나이 +2일, 2위 = +1일, 매일 누적.
  //   · boost_penalty: 곡별 누적 차감일. 플레이/좋아요 카운터와 무관한 별도 값이다.
  //   · boost_snapshot: 자정 직전(23:55~23:59) 캡처한 1·2위 — 자정을 넘겨 서버가
  //     재시작돼도 그날 적용 대상을 잃지 않기 위함.
  //   · boost_penalty_log: 적용일(effective_day) PK — 같은 날 중복 적용 방지(멱등).
  db.exec(`
        CREATE TABLE IF NOT EXISTS boost_penalty (
          chart_id     TEXT PRIMARY KEY,
          penalty_days INTEGER NOT NULL DEFAULT 0,
          updated_at   INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS boost_snapshot (
          effective_day   TEXT PRIMARY KEY,
          first_chart_id  TEXT,
          second_chart_id TEXT,
          captured_at     INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS boost_penalty_log (
          effective_day   TEXT PRIMARY KEY,
          first_chart_id  TEXT,
          second_chart_id TEXT,
          applied_at      INTEGER NOT NULL
        );
      `);
}

const VISIT_SALT = process.env.VISIT_SALT || "bmstube-beta-salt";

/** KST(UTC+9) 기준 날짜 키 */
export function kstDay(ts: number = Date.now()): string {
  return new Date(ts + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * KST 기준 **이번 주 시작(일요일) 날짜 키** — 콤보 랭킹의 주간 초기화 경계.
 *
 * ⚠️ 홈 '주간 랭킹'(추천/플레이 주차 키)과 **같은 경계(일요일 00:00 KST)** 를 쓴다 —
 * 두 랭킹이 같은 시점에 초기화되어야 사용자가 헷갈리지 않는다(2026-10-24 사용자 요청).
 * 점수 행은 지우지 않고 `day >= 이번주일요일` 조건으로 **보이지 않게** 한다(지난 주 기록은 보존).
 */
export function kstWeekStart(ts: number = Date.now()): string {
  const shifted = new Date(ts + 9 * 3600 * 1000);
  const dow = shifted.getUTCDay(); // 0 = 일요일
  const start = new Date(shifted.getTime() - dow * 24 * 3600 * 1000);
  return start.toISOString().slice(0, 10);
}

/** 익명 ID → 해시 (원본 ID는 절대 저장하지 않음) */
function hashVid(vid: string): string {
  return crypto
    .createHash("sha256")
    .update(vid + VISIT_SALT)
    .digest("hex")
    .slice(0, 32);
}

/** 유입경로 정규화 — 소문자·영숫자/`_`/`-` 만, 32자 상한. 비면 `direct` */
export function normRef(ref?: string | null): string {
  const s = String(ref ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return s.length > 0 ? s : "direct";
}

/** 방문 기록 — 같은 사람은 하루에 1번만 카운트된다. `ref` = 그날 도착한 유입경로. */
export function recordVisit(vid: string, ref?: string | null, ts: number = Date.now()): boolean {
  const info = db
    .prepare(`INSERT OR IGNORE INTO visits (day, vid, seen, ref) VALUES (?, ?, ?, ?)`)
    .run(kstDay(ts), hashVid(vid), ts, normRef(ref));
  return Number(info.changes) > 0;
}

/** 유입경로별 방문 집계 (최근 N일) — 마케팅 리포트용. `ref` 없던 옛 행은 '(기록전)' */
export function getVisitSources(days: number = 7): Array<{ day: string; ref: string; users: number }> {
  return db
    .prepare(
      `SELECT day, COALESCE(ref, '(기록전)') AS ref, COUNT(*) AS users
         FROM visits GROUP BY day, COALESCE(ref,'(기록전)')
        ORDER BY day DESC, users DESC LIMIT ?`,
    )
    .all(Math.max(1, days) * 20) as Array<{ day: string; ref: string; users: number }>;
}

/** 일자별 DAU (최신순) */
export function getDau(days: number = 14): Array<{ day: string; users: number }> {
  return db
    .prepare(
      `SELECT day, COUNT(*) AS users FROM visits GROUP BY day ORDER BY day DESC LIMIT ?`,
    )
    .all(days) as Array<{ day: string; users: number }>;
}

export interface ChartRow {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  videoId: string | null;
  noteCount: number;
  keyMode: number;
  shareUrl: string;
  publishedAt: number;
  /** 🆕 2026-11-15: 채보 수정일(ms). 랭킹 신곡 부스트 기준 = max(publishedAt, updatedAt) */
  updatedAt: number;
  likes: number;
  weeklyLikes: Record<string, number>;
  plays: number;
  weeklyPlays: Record<string, number>;
  /** 서버에 저장된 채보 본문(JSON 문자열). 구버전 행은 null */
  chartData: string | null;
}

export interface InsertChartInput {
  title: string;
  artist?: string | null;
  bpm?: number | null;
  videoId?: string | null;
  noteCount?: number | null;
  keyMode?: number | null;
  shareUrl: string;
  /** 채보 본문 JSON 문자열 (notes/startOffset 포함). 커뮤니티 로딩의 SSOT */
  chartData?: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapRow(r: any): ChartRow {
  const parse = (v: unknown): Record<string, number> => {
    try {
      const parsed = JSON.parse(String(v ?? "{}"));
      return parsed && typeof parsed === "object"
        ? (parsed as Record<string, number>)
        : {};
    } catch {
      return {};
    }
  };
  return {
    id: String(r.id),
    title: String(r.title),
    artist: String(r.artist ?? "Unknown"),
    bpm: Number(r.bpm ?? 120),
    videoId: r.video_id == null ? null : String(r.video_id),
    noteCount: Number(r.note_count ?? 0),
    keyMode: Number(r.key_mode ?? 5),
    shareUrl: String(r.share_url),
    publishedAt: Number(r.published_at),
    // 기존 행(updated_at 컬럼 도입 전)은 published_at 으로 본다 — 백필과 같은 규칙
    updatedAt: Number(r.updated_at ?? r.published_at ?? 0),
    likes: Number(r.likes ?? 0),
    weeklyLikes: parse(r.weekly_likes),
    plays: Number(r.plays ?? 0),
    weeklyPlays: parse(r.weekly_plays),
    chartData: r.chart_data == null ? null : String(r.chart_data),
  };
}

const SELECT_ALL = `SELECT * FROM charts`;

export function listCharts(): ChartRow[] {
  return (
    db.prepare(`${SELECT_ALL} ORDER BY published_at DESC`).all() as any[]
  ).map(mapRow);
}

export function getChart(id: string): ChartRow | null {
  const row = db.prepare(`${SELECT_ALL} WHERE id = ?`).get(id) as any;
  return row ? mapRow(row) : null;
}

/** video_id 로 채보 메타 1건 — 플레이 로그의 표시명(곡명·아티스트)을 **서버 값으로** 채울 때 쓴다 */
export function getChartMetaByVideoId(videoId: string): ChartRow | null {
  const v = String(videoId ?? "").trim();
  if (!v) return null;
  const row = db.prepare(`${SELECT_ALL} WHERE video_id = ? LIMIT 1`).get(v) as any;
  return row ? mapRow(row) : null;
}

export function countCharts(): { charts: number } {
  const row = db.prepare(`SELECT COUNT(*) AS n FROM charts`).get() as any;
  return { charts: Number(row?.n ?? 0) };
}

/** 채보 삭제 (운영/테스트 데이터 정리용). 삭제됐으면 true */
/**
 * 🔄 **발행된 채보 본문 갱신** (2026-11-08 종호님: *"발행/갱신 시 DB chart_data 동기화"*)
 *
 * 왜 필요: 앱은 `GET /charts/:id/chart` 로 **DB 의 `chart_data`** 를 재생한다(SSOT).
 *   파이프라인(.py)이 아무리 `pub/autochart/<vid>.json` 을 새로 만들어도 DB 는 옛 채보 그대로라
 *   앱에서는 **아무 것도 안 바뀐 것처럼** 보였다 → 이 함수로 DB 본문을 밀어넣는다.
 */
export function updateChartData(
  videoId: string,
  patch: { chartData: string; noteCount?: number | null; bpm?: number | null },
): number {
  const stmt = db.prepare(
    // 🆕 updated_at 을 함께 갱신한다 — 채보를 고친 곡은 주간 랭킹의 '신곡 부스트'(7일)를 다시 받는다(2026-11-15)
    "UPDATE charts SET chart_data = ?, note_count = COALESCE(?, note_count), bpm = COALESCE(?, bpm), updated_at = ? WHERE video_id = ?",
  );
  const r = stmt.run(patch.chartData, patch.noteCount ?? null, patch.bpm ?? null, Date.now(), videoId);
  return Number(r.changes ?? 0);
}

export function deleteChart(id: string): boolean {
  const info = db.prepare(`DELETE FROM charts WHERE id = ?`).run(id);
  db.prepare(`DELETE FROM interactions WHERE chart_id = ?`).run(id);
  return Number(info.changes ?? 0) > 0;
}

export function insertChart(input: InsertChartInput): ChartRow {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  db.prepare(
    `INSERT INTO charts
      (id, title, artist, bpm, video_id, note_count, key_mode, share_url,
       published_at, updated_at, likes, weekly_likes, plays, weekly_plays, chart_data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '{}', 0, '{}', ?)`,
  ).run(
    id,
    String(input.title).slice(0, 80),
    String(input.artist || "Unknown").slice(0, 60),
    Number(input.bpm) || 120,
    input.videoId ? String(input.videoId).slice(0, 20) : null,
    Number(input.noteCount) || 0,
    input.keyMode === 5 ? 5 : 7,
    String(input.shareUrl).slice(0, 8000),
    Date.now(),
    Date.now(),                                  // 🆕 updated_at = 발행 시각(첫 발행 = 수정 없음)
    input.chartData ? String(input.chartData).slice(0, 8_000_000) : null,
  );
  const created = getChart(id);
  if (!created) throw new Error("insert failed");
  return created;
}

function bumpWeekly(
  current: Record<string, number>,
  week: string,
): Record<string, number> {
  const next = { ...current };
  next[week] = (next[week] ?? 0) + 1;
  return next;
}

/** 주간 카운터와 누적 카운터를 함께 증가 (likes / plays 공용) */
export function incrementCounter(
  id: string,
  field: "likes" | "plays",
  week: string,
): ChartRow | null {
  const chart = getChart(id);
  if (!chart) return null;

  const isLike = field === "likes";
  const weekly = isLike ? chart.weeklyLikes : chart.weeklyPlays;
  const nextWeekly = bumpWeekly(weekly, week);
  const nextTotal = (isLike ? chart.likes : chart.plays) + 1;

  const weeklyCol = isLike ? "weekly_likes" : "weekly_plays";
  const totalCol = isLike ? "likes" : "plays";

  db.prepare(
    `UPDATE charts SET ${totalCol} = ?, ${weeklyCol} = ? WHERE id = ?`,
  ).run(nextTotal, JSON.stringify(nextWeekly), id);

  return getChart(id);
}

/** 주간 카운터와 누적 카운터를 함께 **감소** (취소용 · 0 아래로 내려가지 않음) — 2026-11-15 */
export function decrementCounter(
  id: string,
  field: "likes" | "plays",
  week: string,
): ChartRow | null {
  const chart = getChart(id);
  if (!chart) return null;

  const isLike = field === "likes";
  const weekly = isLike ? chart.weeklyLikes : chart.weeklyPlays;
  const nextWeekly = { ...weekly };
  // 그 주의 값만 내린다(음수 방지) · 누적도 0 아래로 내리지 않는다
  nextWeekly[week] = Math.max(0, (nextWeekly[week] ?? 0) - 1);
  const nextTotal = Math.max(0, (isLike ? chart.likes : chart.plays) - 1);

  const weeklyCol = isLike ? "weekly_likes" : "weekly_plays";
  const totalCol = isLike ? "likes" : "plays";

  db.prepare(
    `UPDATE charts SET ${totalCol} = ?, ${weeklyCol} = ? WHERE id = ?`,
  ).run(nextTotal, JSON.stringify(nextWeekly), id);

  return getChart(id);
}

export function getDbMeta(): { file: string; exists: boolean } {
  return { file: DB_FILE, exists: fs.existsSync(DB_FILE) };
}

/* ------------------------------------------------------------------ */
/* 좋아요 하루 1회 제한 (기기 + 채보 + 종류 + 날짜) · 플레이 기록     */
/* 2026-12-16 종호님: 플레이 횟수는 실제 횟수 그대로(중복 제거 없음),   */
/* 좋아요만 기기별 하루 1회. interactions.ip 칸에는 기기 키(dev:해시)  */
/* 또는 옛 클라이언트 폴백용 IP가 들어간다.                            */
/* ------------------------------------------------------------------ */

/** "score" = 랭킹 제출 하루 1회 제한용 (2026-10-24 추가) */
export type InteractionKind = "like" | "play" | "score";

/** 오늘 하루 처음 발생한 상호작용이면 true (중복이면 false) */
export function bumpOncePerDay(
  kind: InteractionKind,
  ip: string,
  chartId: string,
  day: string,
): boolean {
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO interactions (ip, chart_id, kind, day) VALUES (?, ?, ?, ?)`,
    )
    .run(ip, chartId, kind, day);
  return Number(info.changes ?? 0) > 0;
}

/**
 * 🛡 **이 IP가 해당 채보에 대해 해당 종류의 상호작용을 한 적이 있나** (2026-11-15)
 *
 * 왜: 추천(like) 카운트를 **실제 플레이한 사람에게만** 주기 위한 어뷰징 가드.
 *   플레이 화면(결과)을 거치지 않고 추천만 반복하면 순위를 조작할 수 있었다(종호님 지적).
 * ⚠️ 날짜와 무관하게 "한 번이라도" 플레이했으면 통과시킨다 — 하루 1회 제한은 bumpOncePerDay 가 따로 건다.
 */
/** 상호작용 기록만 남긴다(카운터 증가 여부와 무관) — 플레이한 기기 판정용 */
export function recordInteraction(
  kind: InteractionKind,
  key: string,
  chartId: string,
  day: string,
): void {
  db.prepare(
    `INSERT OR IGNORE INTO interactions (ip, chart_id, kind, day) VALUES (?, ?, ?, ?)`,
  ).run(key, chartId, kind, day);
}

/** 이 기기(해시 vid)가 해당 채보를 완료한 기록이 play_log에 있나 — 좋아요 가드용 */
export function hasDevicePlayedChart(vidHash: string, chartId: string): boolean {
  const row = db
    .prepare(`SELECT 1 AS x FROM play_log WHERE vid = ? AND chart_id = ? LIMIT 1`)
    .get(vidHash, chartId);
  return !!row;
}

export function hasInteraction(
  kind: InteractionKind,
  ip: string,
  chartId: string,
): boolean {
  const row = db
    .prepare(`SELECT 1 AS x FROM interactions WHERE ip = ? AND chart_id = ? AND kind = ? LIMIT 1`)
    .get(ip, chartId, kind);
  return !!row;
}

/** 특정 상호작용 기록 삭제(추천 취소 시) — 실제로 지웠으면 true */
/**
 * 최근 N일(오늘 포함, KST 날짜 키 배열 순서대로) 곡별 좋아요 수.
 * 홈 인기차트 좋아요 점수(오늘 10 · 어제 5 · 그저께 3 · 4일째부터 0) 계산용 —
 * interactions like 행의 실제 기록 기준이다.
 * 반환: chartId -> dayKeys 와 같은 순서의 개수 배열.
 */
export function getDailyLikeCounts(
  dayKeys: string[],
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (dayKeys.length === 0) return out;
  const placeholders = dayKeys.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT chart_id, day, COUNT(*) AS n FROM interactions
        WHERE kind = 'like' AND day IN (${placeholders})
        GROUP BY chart_id, day`,
    )
    .all(...dayKeys) as Array<{ chart_id: string; day: string; n: number }>;
  const idx = new Map(dayKeys.map((d, i) => [d, i]));
  for (const r of rows) {
    const i = idx.get(r.day);
    if (i === undefined) continue;
    const arr = (out[r.chart_id] ??= dayKeys.map(() => 0));
    arr[i] = Number(r.n ?? 0);
  }
  return out;
}

export function clearInteraction(
  kind: InteractionKind,
  ip: string,
  chartId: string,
): boolean {
  const info = db
    .prepare(`DELETE FROM interactions WHERE ip = ? AND chart_id = ? AND kind = ?`)
    .run(ip, chartId, kind);
  return Number(info.changes ?? 0) > 0;
}

/* ------------------------------------------------------------------ */
/* 🏆 게임 점수 랭킹 (세션 최고 콤보 탑10)                              */
/* ------------------------------------------------------------------ */

export interface ScoreRow {
  /** 해시된 기기ID (응답에 노출하지 않는다) */
  vid: string;
  nickname: string;
  comment: string;
  combo: number;
  score: number;
  accuracy: number;
  chartId: string | null;
  videoId: string | null;
  day: string;
  createdAt: number;
  updatedAt: number;
  /** 🏁 등록 시점의 런(한 세션의 연속 플레이 묶음) — 펼치기에서 "그 런의 곡 순서"를 찾는 키 */
  runId: string | null;
  /** 🚫 어뷰징으로 감지된 행(블라인드 대상) — 기록 대신 경고를 띄운다 (2026-12-08) */
  flagged: boolean;
  /** 감지 사유(운영 확인용) */
  flagReason: string | null;
  /** 감지 시각(ms) — 여기서 24시간이 지나면 조회 시점에 삭제된다 */
  flaggedAt: number | null;
}

export interface UpsertScoreInput {
  /** 이미 해시된 기기ID */
  vid: string;
  nickname: string;
  comment: string;
  combo: number;
  score: number;
  accuracy: number;
  chartId?: string | null;
  videoId?: string | null;
  /** KST 주 시작(일요일) 날짜 키 — 주간 초기화 경계. 주어지면 새 주에 리셋된다 */
  weekStart?: string;
  /** 🏁 등록 시점의 런 id (클라이언트가 세션마다 생성) */
  runId?: string | null;
}

/** 원본 기기ID → 저장용 해시 (개인정보: 원본은 절대 저장하지 않는다) */
export function hashScoreVid(vid: string): string {
  return hashVid(vid);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapScore(r: any): ScoreRow {
  return {
    vid: String(r.vid),
    nickname: String(r.nickname ?? ""),
    comment: String(r.comment ?? ""),
    combo: Number(r.combo ?? 0),
    score: Number(r.score ?? 0),
    accuracy: Number(r.accuracy ?? 0),
    chartId: r.chart_id == null ? null : String(r.chart_id),
    videoId: r.video_id == null ? null : String(r.video_id),
    day: String(r.day ?? ""),
    createdAt: Number(r.created_at ?? 0),
    updatedAt: Number(r.updated_at ?? 0),
    runId: r.run_id == null ? null : String(r.run_id),
    flagged: Number(r.flagged ?? 0) === 1,
    flagReason: r.flag_reason == null ? null : String(r.flag_reason),
    flaggedAt: r.flagged_at == null ? null : Number(r.flagged_at),
  };
}

/** 주 무관 원본 행 (upsert 내부용) */
function rawScoreRow(vid: string): ScoreRow | null {
  const row = db.prepare(`SELECT * FROM scores WHERE vid = ?`).get(vid) as any;
  return row ? mapScore(row) : null;
}

/**
 * 기기 기록 — `weekStart` 를 주면 **이번 주 기록만**(주간 초기화).
 * 지난 주에 세운 기록은 이번 주엔 없는 것으로 취급된다(= 새 주에 다시 도전).
 */
export function getScore(vid: string, weekStart?: string): ScoreRow | null {
  const row = weekStart
    ? (db
        .prepare(`SELECT * FROM scores WHERE vid = ? AND day >= ?`)
        .get(vid, weekStart) as any)
    : (db.prepare(`SELECT * FROM scores WHERE vid = ?`).get(vid) as any);
  return row ? mapScore(row) : null;
}

/** 콤보 탑 N (동률이면 먼저 달성한 사람이 위) — weekStart 를 주면 이번 주만 */
export function getTopScores(limit: number = 10, weekStart?: string): ScoreRow[] {
  // 한 번에 최대 100명까지 (2026-12-09: 랭킹 '더보기'가 20명씩 늘어난다)
  const n = Math.max(1, Math.min(100, Math.floor(limit)));
  if (weekStart) {
    return (
      db
        .prepare(
          `SELECT * FROM scores WHERE day >= ? ORDER BY combo DESC, updated_at ASC LIMIT ?`,
        )
        .all(weekStart, n) as any[]
    ).map(mapScore);
  }
  return (
    db
      .prepare(
        `SELECT * FROM scores ORDER BY combo DESC, updated_at ASC LIMIT ?`,
      )
      .all(n) as any[]
  ).map(mapScore);
}

/** 나보다 콤보가 높은 사람 수 + 1 (동률은 같은 순위) — weekStart 를 주면 이번 주만 */
export function getScoreRank(combo: number, weekStart?: string): number {
  const row = (
    weekStart
      ? db
          .prepare(`SELECT COUNT(*) AS n FROM scores WHERE combo > ? AND day >= ?`)
          .get(Math.floor(combo), weekStart)
      : db.prepare(`SELECT COUNT(*) AS n FROM scores WHERE combo > ?`).get(Math.floor(combo))
  ) as any;
  return Number(row?.n ?? 0) + 1;
}

/**
 * 🎯 미션 버프가 반영된 랭킹 행 (2026-12-27 적용)
 *
 * 최종 랭킹 점수 = 기본 콤보(`combo`) + 이번 주 미션 추가 점수(`missionBonus`).
 * 버프는 주차 키(`weekStart` = 일요일 00:00 KST 경계)로만 계산하므로,
 * 주가 바뀌면 지난주 버프는 자동으로 사라지고 새 주 미션으로 다시 쌓인다.
 */
export interface RankedScoreRow extends ScoreRow {
  missionBonus: number;
  missionSongBonus: number;
  missionBadgeBonus: number;
  finalScore: number;
  achievement: MissionAchievement | null;
}

function allScoreRows(weekStart?: string): ScoreRow[] {
  const rows = (
    weekStart
      ? db.prepare(`SELECT * FROM scores WHERE day >= ?`).all(weekStart)
      : db.prepare(`SELECT * FROM scores`).all()
  ) as any[];
  return rows.map(mapScore);
}

function withMissionBonus(rows: ScoreRow[], weekStart: string): RankedScoreRow[] {
  const achByVid = getMissionAchievementsByVid(
    weekStart,
    rows.map((r) => r.vid),
  );
  return rows
    .map((row) => {
      const achievement = achByVid.get(row.vid) ?? null;
      const missionBonus = achievement?.bonus ?? 0;
      return {
        ...row,
        missionBonus,
        missionSongBonus: achievement?.songBonus ?? 0,
        missionBadgeBonus: achievement?.badgeBonus ?? 0,
        finalScore: row.combo + missionBonus,
        achievement,
      };
    })
    .sort((a, b) => {
      if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
      // 동률이면 최종 점수에 먼저 도달한 쪽이 위 (기본 기록 갱신/버프 획득 중 늦은 쪽 = 도달 시각)
      const aAt = Math.max(a.updatedAt, a.achievement?.bonusUpdatedAt ?? 0);
      const bAt = Math.max(b.updatedAt, b.achievement?.bonusUpdatedAt ?? 0);
      if (aAt !== bAt) return aAt - bAt;
      return b.combo - a.combo;
    });
}

/**
 * 최종 점수(기본 콤보 + 미션 버프) 기준 탑 N.
 * ⚠️ 기본 콤보만으로 먼저 자르면 버프로 진입할 사람이 누락되므로, 이번 주 전원을 합산한 뒤 자른다.
 */
export function getRankedScores(limit: number = 10, weekStart: string): RankedScoreRow[] {
  const n = Math.max(1, Math.min(100, Math.floor(limit)));
  return withMissionBonus(allScoreRows(weekStart), weekStart).slice(0, n);
}

/** 최종 점수 기준 순위 — 나보다 최종 점수가 높은 사람 수 + 1 (동률은 같은 순위) */
export function getFinalScoreRank(finalScore: number, weekStart: string): number {
  const target = Math.floor(finalScore);
  return (
    withMissionBonus(allScoreRows(weekStart), weekStart).filter(
      (r) => r.finalScore > target,
    ).length + 1
  );
}

/** 한 기기의 최종 점수(기본 콤보 + 이번 주 미션 버프) */
export function finalScoreOf(row: ScoreRow, weekStart: string): number {
  const ach = getMissionAchievementsByVid(weekStart, [row.vid]).get(row.vid);
  return row.combo + (ach?.bonus ?? 0);
}

/** 기기당 1행 upsert — 기존 기록보다 콤보가 높을 때만 갱신한다 */
export function upsertScore(input: UpsertScoreInput): {
  updated: boolean;
  row: ScoreRow;
} {
  const now = Date.now();
  const combo = Math.floor(input.combo);
  // ⚠️ 주 무관 원본으로 찾는다 — 이번 주 기록이 없어도 **행은 이미 존재**할 수 있고(지난 주 기록),
  //    그때 INSERT 하면 vid PK 충돌이 난다(2026-10-24 주간 초기화 도입 시 주의).
  const prev = rawScoreRow(input.vid);
  const sameWeek = !!prev && !!input.weekStart && prev.day >= input.weekStart;

  if (!prev) {
    db.prepare(
      `INSERT INTO scores
        (vid, nickname, comment, combo, score, accuracy, chart_id, video_id, day, run_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.vid,
      input.nickname,
      input.comment,
      combo,
      Math.floor(input.score),
      input.accuracy,
      input.chartId ?? null,
      input.videoId ?? null,
      kstDay(now),
      input.runId ? String(input.runId).slice(0, 40) : null, // 🏁 등록 시점의 런
      now,
      now,
    );
    return { updated: true, row: getScore(input.vid)! };
  }

  // 새 주(주간 초기화)면 콤보가 낮아도 이번 주 기록으로 덮어쓴다. 같은 주면 더 높을 때만 갱신.
  if (!sameWeek || combo > prev.combo) {
    db.prepare(
      `UPDATE scores
          SET nickname = ?, comment = ?, combo = ?, score = ?, accuracy = ?,
              chart_id = ?, video_id = ?, day = ?, run_id = ?, updated_at = ?
        WHERE vid = ?`,
    ).run(
      input.nickname,
      input.comment,
      combo,
      Math.floor(input.score),
      input.accuracy,
      input.chartId ?? null,
      input.videoId ?? null,
      kstDay(now),
      input.runId ? String(input.runId).slice(0, 40) : null, // 🏁 갱신 시점의 런
      now,
      input.vid,
    );
    return { updated: true, row: getScore(input.vid)! };
  }

  // 더 높지 않으면 기존 기록 유지 (닉네임/코멘트도 덮어쓰지 않는다 — 수정 UI 없음이 확정 사항)
  return { updated: false, row: prev };
}

/* ------------------------------------------------------------------ */
/* 🚫 어뷰징(콤보 조작) 감지 — 블라인드 + 24시간 뒤 삭제 (2026-12-08)     */
/*   · 판정 = **그 런(세션)에서 사람이 낼 수 있는 상한**을 넘는 콤보만.    */
/*   · ⚠️ 2026-12-09 종호님 정정: 등록 콤보는 **'세션 최고 콤보'**라서     */
/*     이어하기로 곡을 넘어가며 **누적**된다(콤보 2,000+ 면 노트당 ×6).   */
/*     그래서 '곡 하나의 이론상 최대'나 '곡별 상한의 단순 합'으로 자르면   */
/*     정상 플레이(실측: 23곡 연속 → 5,827)를 조작으로 **오탐**한다.       */
/*     → 이제 **런의 플레이 순서 그대로 콤보를 누적 시뮬레이션**한 값을    */
/*       상한으로 쓴다(이어받은 콤보까지 반영).                          */
/* ------------------------------------------------------------------ */

/**
 * 한 채보를 **풀콤보**로 칠 때의 콤보 증가량 (피버 배수 + 롱노트 16분음표 틱).
 *
 * `startCombo` = 그 곡에 **이어받은** 콤보(세션 누적분). 피버 배수는 '진행 중 콤보'로
 * 정해지므로, 이어받은 값이 클수록 한 곡에서 늘어나는 양도 커진다(콤보 2,000+ = ×6).
 */
export function chartComboGain(chartData: string | null, startCombo = 0): number {
  if (!chartData) return 0;
  let j: { bpm?: number; notes?: { time?: number; duration?: number }[] };
  try {
    j = JSON.parse(chartData) as typeof j;
  } catch {
    return 0;
  }
  const notes = j.notes ?? [];
  if (notes.length === 0) return 0;
  const bpmNum = Number(j.bpm);
  const bpm = bpmNum >= 40 && bpmNum <= 300 ? bpmNum : 120;
  const tick = 60 / bpm / 4; // 롱노트 홀드 틱 = 16분음표
  const tiers: Array<[number, number]> = [
    [100, 2],
    [300, 3],
    [500, 4],
    [1000, 5],
    [2000, 6],
  ];
  let combo = Math.max(0, Math.floor(startCombo));
  const start = combo;
  const sorted = [...notes].sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
  for (const n of sorted) {
    let mult = 1;
    for (const [at, m] of tiers) if (combo >= at) mult = m;
    combo += mult;
    const dur = Number(n.duration) || 0;
    if (dur > 0) combo += Math.floor(dur / tick);
  }
  return combo - start;
}

/** 한 채보를 **0부터** 칠 때의 이론상 최대 콤보 (이어받기 없음 · 진단/참고용) */
export function chartMaxCombo(chartData: string | null): number {
  return chartComboGain(chartData, 0);
}

let globalComboCache: { at: number; max: number } | null = null;

/** DB 전체 채보 중 이론상 최대 콤보 — 5분 캐시(채보가 늘어도 여유가 크다) */
export function globalMaxCombo(): number {
  const now = Date.now();
  if (globalComboCache && now - globalComboCache.at < 5 * 60_000) {
    return globalComboCache.max;
  }
  let max = 0;
  for (const r of db.prepare(`SELECT chart_data FROM charts`).all() as any[]) {
    const m = chartMaxCombo(r.chart_data == null ? null : String(r.chart_data));
    if (m > max) max = m;
  }
  if (max <= 0) max = 5000; // 채보가 하나도 없을 때의 안전 기본값
  globalComboCache = { at: now, max };
  return max;
}

/** 🚫 이 콤보가 **그 런에서 불가능**한가 (= 조작으로 판정)
 *
 *  판정 = **런 누적 시뮬레이션 상한 × 여유배수(1.5)** 초과.
 *
 *  ⚠️ 옛 ①'DB 전체 하드 상한'(곡 하나의 이론상 최대 = 3,199) 검사는 **삭제**했다
 *  (2026-12-09 종호님): 등록 콤보가 '세션 최고 콤보'(이어하기 누적)라 곡 하나 상한을
 *  정상적으로 넘는다 → 23곡 연속 플레이의 5,827 같은 정상 기록을 오탐했다.
 *  런은 주간 초기화·탭 종료 시 함께 초기화되므로 다른 주·다른 탭 값은 섞이지 않는다.
 */
export function isAbusiveCombo(combo: number, ceiling?: number): boolean {
  if (ceiling && ceiling > 0 && combo > ceiling * COMBO_FLAG_MARGIN) return true;
  return false;
}

/** 런 기준 판정의 여유 배수 — 이 배수를 넘어야 조작으로 본다(같은 런 다른 곡·판정 여유 흡수) */
export const COMBO_FLAG_MARGIN = 1.5;

/**
 * 🚫 **그 플레이에서 나올 수 있는 콤보 상한** — 그 런(세션)의 플레이 **순서대로**
 *    콤보를 누적 시뮬레이션한 값(이어받은 콤보까지 반영).
 *
 *  · 등록 콤보는 게임의 **세션 최고 콤보**라 이어하기로 곡을 넘어가며 누적된다.
 *    피버 배수는 진행 중 콤보로 정해지므로(2,000+ = 노트당 ×6) 몇 곡만 넘겨도 수천이 된다.
 *    → 가장 관대한 해석 = **한 곡도 빠짐없이 풀콤보로 이어받았다**고 가정한 누적값.
 *  · 실측(2026-12-09 종호님): `ㅇㅇ` 23곡 연속 → 마지막 Supernova 5,827 (정상) ·
 *    `누차` 3곡 → 598 (정상). 옛 방식(곡별 상한 **단순 합**)은 이 둘을 3,199·379로 잘라 오탐했다.
 *  · 런이 없거나 채보를 못 찾으면 시뮬레이션 값이 0이 되므로 그때는 등록 채보 하나만 계산한다
 *    (한 곡만 부풀린 조작은 여전히 걸린다).
 */
export function comboCeilingForRun(opts: {
  vid: string;
  weekStart: string;
  runId?: string | null;
  chartId?: string | null;
  videoId?: string | null;
}): number {
  /** 채보 id/영상 id → 채보 본문 (없으면 data=null) */
  const resolve = (
    chartId?: string | null,
    videoId?: string | null,
  ): { id: string | null; data: string | null } => {
    const byId = chartId ? getChart(chartId) : null;
    if (byId) return { id: byId.id, data: byId.chartData };
    const byVideo = videoId ? getChartMetaByVideoId(videoId) : null;
    return { id: byVideo?.id ?? null, data: byVideo?.chartData ?? null };
  };

  const charts: (string | null)[] = [];
  const runIds = new Set<string>();

  // 1) 런에서 친 곡들 — **플레이 순서**(run_plays 는 at ASC). 같은 곡 재도전도 각각 센다.
  const run = getRunPlays(opts.vid, opts.weekStart, opts.runId ?? null);
  for (const row of run.rows) {
    const { id, data } = resolve(row.chartId ?? null, row.videoId ?? null);
    if (id) runIds.add(id);
    charts.push(data);
  }

  // 2) 등록 채보가 런 목록에 없으면 **마지막 곡**으로 붙인다(지금 등록하는 곡 = 세션의 끝)
  const reg = resolve(opts.chartId ?? null, opts.videoId ?? null);
  if (reg.data && !(reg.id && runIds.has(reg.id))) charts.push(reg.data);

  // 3) 누적 시뮬레이션 — 곡마다 '이어받은 콤보'에서 출발해 풀콤보로 쳤다고 가정
  let combo = 0;
  for (const data of charts) combo += chartComboGain(data, combo);
  return combo;
}

/** 블라인드 유지 시간 — 이 시간이 지나면 행을 삭제한다 */
export const FLAG_TTL_MS = 24 * 60 * 60 * 1000;

/** 어뷰징 행 표시(블라인드) — 이미 표시된 행은 최초 시각을 유지한다 */
export function flagScore(vid: string, reason: string, ts: number = Date.now()): boolean {
  const info = db
    .prepare(
      `UPDATE scores SET flagged = 1, flag_reason = ?, flagged_at = COALESCE(flagged_at, ?) WHERE vid = ?`,
    )
    .run(reason, ts, vid);
  return Number(info.changes ?? 0) > 0;
}

/** 🧹 블라인드 24시간 경과분 삭제 — 랭킹 조회 시점에 호출(별도 크론 불필요) */
export function purgeExpiredFlaggedScores(ts: number = Date.now()): number {
  const info = db
    .prepare(`DELETE FROM scores WHERE flagged = 1 AND flagged_at IS NOT NULL AND flagged_at <= ?`)
    .run(ts - FLAG_TTL_MS);
  return Number(info.changes ?? 0);
}

/** 현재 어뷰징으로 표시된 행(운영 점검용) */
export function listFlaggedScores(): ScoreRow[] {
  return (
    db.prepare(`SELECT * FROM scores WHERE flagged = 1 ORDER BY flagged_at DESC`).all() as any[]
  ).map(mapScore);
}

/* ------------------------------------------------------------------ */
/* 🎧 플레이 로그 — 랭킹 '펼치기'(곡 순서·점수) + '따라하기' (2026-11-28) */
/*   · 랭킹 행을 펼치면 "이 사람이 어떤 순서로 어떤 곡을 몇 점으로 끝냈나" */
/*   · 접힘 상태용 요약(곡 수 + 마지막 곡)도 여기서 뽑는다             */
/* ------------------------------------------------------------------ */

export interface PlayLogRow {
  chartId: string;
  videoId: string | null;
  title: string;
  artist: string;
  score: number;
  combo: number;
  accuracy: number;
  /** 같은 곡을 이번 주에 몇 번 끝냈나 (재도전 표시용) */
  plays: number;
  /** 그 주에 이 곡을 처음 끝낸 시각(ms) = 목록 순서 */
  firstAt: number;
  lastAt: number;
  /** 🏁 이 플레이가 속한 런(세션 묶음) */
  runId?: string | null;
}

export interface PlaySummary {
  /** 이번 주에 끝낸 **서로 다른 곡** 수 */
  songs: number;
  /** 🏆 그 주 **최고 점수 곡** — 접힘 상태의 "♪" 는 마지막 곡이 아니라 최고점 곡을 가리킨다(2026-11-28 종호님) */
  bestTitle: string;
  bestArtist: string;
  bestVideoId: string | null;
  bestScore: number;
  bestCombo: number;
  lastAt: number;
}

export interface RecordPlayInput {
  /** 이미 해시된 기기ID */
  vid: string;
  weekKey: string;
  chartId: string;
  videoId?: string | null;
  title?: string | null;
  artist?: string | null;
  score: number;
  combo: number;
  accuracy: number;
  /** 🏁 이 플레이가 속한 런(한 세션의 연속 플레이 묶음) */
  runId?: string | null;
  ts?: number;
}

/**
 * 🔑 랭킹 공개 키 — 행마다 **주차 한정 불투명 토큰**을 내려주고, 펼치기 요청은 이 키로만 받는다.
 * (기기 해시를 그대로 노출하지 않기 위한 것 · 주가 바뀌면 자동 무효)
 */
export function playKeyFor(vid: string, weekKey: string): string {
  return crypto
    .createHash("sha256")
    .update(`play|${weekKey}|${vid}|${VISIT_SALT}`)
    .digest("hex")
    .slice(0, 20);
}

/** 공개 키 → 기기 해시(같은 주차에서만). 못 찾으면 null */
export function resolvePlayKey(key: string, weekKey: string): string | null {
  const k = String(key || "").trim();
  if (!/^[a-f0-9]{10,40}$/.test(k)) return null;
  const rows = db
    .prepare(`SELECT DISTINCT vid FROM scores WHERE day >= ?`)
    .all(weekKey) as Array<{ vid: string }>;
  for (const r of rows) if (playKeyFor(r.vid, weekKey) === k) return r.vid;
  return null;
}

/**
 * 플레이 1회 기록(곡 단위 upsert).
 *  · 같은 곡 재도전 → plays +1, 점수/콤보/정확도는 **더 높을 때만** 갱신.
 *  · `first_at` 은 절대 덮어쓰지 않는다(= 목록 순서 보존).
 */
export function recordPlay(input: RecordPlayInput): void {
  const ts = input.ts ?? Date.now();
  db.prepare(
    `INSERT INTO play_log
       (week_key, vid, chart_id, video_id, title, artist, score, combo, accuracy, plays, run_id, first_at, last_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
     ON CONFLICT(week_key, vid, chart_id) DO UPDATE SET
       plays    = plays + 1,
       score    = MAX(score, excluded.score),
       combo    = MAX(combo, excluded.combo),
       accuracy = MAX(accuracy, excluded.accuracy),
       video_id = COALESCE(excluded.video_id, video_id),
       title    = CASE WHEN excluded.title  <> '' THEN excluded.title  ELSE title  END,
       artist   = CASE WHEN excluded.artist <> '' THEN excluded.artist ELSE artist END,
       /* 🏁 런은 **최고 점수를 세운 그 플레이의 런**으로 맞춘다(등록 곡 ↔ 런 대응) */
       run_id   = CASE WHEN excluded.score > score THEN COALESCE(excluded.run_id, run_id) ELSE run_id END,
       last_at  = excluded.last_at`,
  ).run(
    input.weekKey,
    input.vid,
    input.chartId,
    input.videoId ?? null,
    String(input.title ?? "").slice(0, 120),
    String(input.artist ?? "").slice(0, 80),
    Math.max(0, Math.floor(input.score || 0)),
    Math.max(0, Math.floor(input.combo || 0)),
    Math.max(0, Math.min(100, Number(input.accuracy) || 0)),
    input.runId ? String(input.runId).slice(0, 40) : null,
    ts,
    ts,
  );

  // 🏁 런 기록(런마다 별도 행) — 같은 런에서 같은 곡을 다시 치면 점수만 최고값, **순서는 처음 친 시각** 유지.
  //    (play_log 의 run_id 는 '최고점수를 세운 런' 규칙이라 재플레이 시 옛 런에 남는다 → 그 문제를 여기서 해결)
  const runId = input.runId ? String(input.runId).slice(0, 40) : null;
  if (runId) {
    db.prepare(
      `INSERT INTO run_plays
         (run_id, week_key, vid, chart_id, video_id, title, artist, score, combo, accuracy, at, first_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(run_id, chart_id) DO UPDATE SET
         score    = MAX(score, excluded.score),
         combo    = MAX(combo, excluded.combo),
         accuracy = MAX(accuracy, excluded.accuracy),
         video_id = COALESCE(excluded.video_id, video_id),
         title    = CASE WHEN excluded.title  <> '' THEN excluded.title  ELSE title  END,
         artist   = CASE WHEN excluded.artist <> '' THEN excluded.artist ELSE artist END,
         at       = MIN(at, excluded.at)`,
    ).run(
      runId,
      input.weekKey,
      input.vid,
      input.chartId,
      input.videoId ?? null,
      String(input.title ?? "").slice(0, 120),
      String(input.artist ?? "").slice(0, 80),
      Math.max(0, Math.floor(input.score || 0)),
      Math.max(0, Math.floor(input.combo || 0)),
      Math.max(0, Math.min(100, Number(input.accuracy) || 0)),
      ts,
      ts,
    );
  }
}

/**
 * 🏁 **한 런(세션)의 곡 순서** — 랭킹 행을 펼치면 "그 등록이 나온 런에서 친 곡들"을 순서대로 보여준다.
 * (2026-11-28 종호님: *"4곡 플레이해서 랭킹 등록했으면 그 4곡을 리스트로 … 따라하는 의미가 있잖아"*)
 */
export function getRunPlays(
  vid: string,
  weekKey: string,
  runId: string | null,
): { rows: PlayLogRow[]; total: number } {
  const r = String(runId ?? "").trim();
  if (!r) return { rows: [], total: 0 };

  // 🏁 1순위 = run_plays(런마다 별도 행 → 순서·소속 정확). 비어 있으면 옛 play_log 로 폴백(구 데이터 보호).
  let rows = db
    .prepare(
      `SELECT chart_id, video_id, title, artist, score, combo, accuracy, at, first_at, run_id
         FROM run_plays WHERE run_id = ? AND week_key = ? AND vid = ?
         ORDER BY at ASC LIMIT ?`,
    )
    .all(r, weekKey, vid, RUN_LIST_MAX) as Array<Record<string, unknown>>;
  let total = Number(
    (
      db
        .prepare(`SELECT COUNT(*) AS n FROM run_plays WHERE run_id = ? AND week_key = ? AND vid = ?`)
        .get(r, weekKey, vid) as { n?: number } | undefined
    )?.n ?? 0,
  );
  if (rows.length === 0) {
    rows = db
      .prepare(
        `SELECT chart_id, video_id, title, artist, score, combo, accuracy, plays, first_at, last_at, run_id
           FROM play_log WHERE week_key = ? AND vid = ? AND run_id = ?
           ORDER BY first_at ASC LIMIT ?`,
      )
      .all(weekKey, vid, r, RUN_LIST_MAX) as Array<Record<string, unknown>>;
    total = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM play_log WHERE week_key = ? AND vid = ? AND run_id = ?`,
          )
          .get(weekKey, vid, r) as { n?: number } | undefined
      )?.n ?? 0,
    );
  }
  return {
    rows: rows.map((x) => ({
      chartId: String(x.chart_id),
      videoId: x.video_id == null ? null : String(x.video_id),
      title: String(x.title ?? ""),
      artist: String(x.artist ?? ""),
      score: Number(x.score ?? 0),
      combo: Number(x.combo ?? 0),
      accuracy: Number(x.accuracy ?? 0),
      plays: Number(x.plays ?? 1),
      firstAt: Number(x.first_at ?? x.at ?? 0),
      lastAt: Number(x.last_at ?? x.at ?? 0),
      runId: x.run_id == null ? null : String(x.run_id),
    })),
    total: Math.max(total, rows.length),
  };
}

/** 한 런에서 내려주는 곡 수 상한 (초과분은 total 로 알린다) */
const RUN_LIST_MAX = 50;

/** 한 사람의 이번 주 플레이 목록 — 순서 = 그 주에 처음 끝낸 시각 */
export function getPlayLog(vid: string, weekKey: string): PlayLogRow[] {
  const rows = db
    .prepare(
      `SELECT chart_id, video_id, title, artist, score, combo, accuracy, plays, first_at, last_at
         FROM play_log WHERE week_key = ? AND vid = ? ORDER BY first_at ASC LIMIT 200`,
    )
    .all(weekKey, vid) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    chartId: String(r.chart_id),
    videoId: r.video_id == null ? null : String(r.video_id),
    title: String(r.title ?? ""),
    artist: String(r.artist ?? ""),
    score: Number(r.score ?? 0),
    combo: Number(r.combo ?? 0),
    accuracy: Number(r.accuracy ?? 0),
    plays: Number(r.plays ?? 1),
    firstAt: Number(r.first_at ?? 0),
    lastAt: Number(r.last_at ?? 0),
  }));
}

/** 랭킹 목록용 요약(여러 명 한 번에) — 접힘 상태의 "N곡 · 마지막 곡" */
export function getPlaySummaries(
  vids: string[],
  weekKey: string,
): Map<string, PlaySummary> {
  const out = new Map<string, PlaySummary>();
  const list = [...new Set(vids.filter(Boolean))];
  if (list.length === 0) return out;
  const ph = list.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT vid, COUNT(*) AS songs, MAX(last_at) AS last_at
         FROM play_log WHERE week_key = ? AND vid IN (${ph}) GROUP BY vid`,
    )
    .all(weekKey, ...list) as Array<{ vid: string; songs: number; last_at: number }>;
  for (const r of rows) {
    // 🏆 최고 점수 곡(동률이면 콤보 → 먼저 끝낸 것) — "♪" 표시의 기준
    const best = db
      .prepare(
        `SELECT title, artist, video_id, score, combo, last_at FROM play_log
           WHERE week_key = ? AND vid = ?
           ORDER BY score DESC, combo DESC, first_at ASC LIMIT 1`,
      )
      .get(weekKey, r.vid) as Record<string, unknown> | undefined;
    out.set(String(r.vid), {
      songs: Number(r.songs ?? 0),
      bestTitle: String(best?.title ?? ""),
      bestArtist: String(best?.artist ?? ""),
      bestVideoId: best?.video_id == null ? null : String(best.video_id),
      bestScore: Number(best?.score ?? 0),
      bestCombo: Number(best?.combo ?? 0),
      lastAt: Number(r.last_at ?? 0),
    });
  }
  return out;
}

/**
 * 🏆 **랭킹에 등록된 곡의 플레이 기록 1건** (2026-11-28 종호님 지시)
 *
 * 왜: 랭킹 행은 "세션 최고 콤보"지만 **점수·정확도는 그 순간 친 곡(등록 곡)** 의 값이다.
 *   종호님: *"저 플레이가 랭킹 등록 곡이 아니라 그냥 사용자가 플레이한 로그… 등록한 곡 플레이를 보여주란거였어"*
 *   → 펼치기 패널은 **그 곡 하나의 기록**(점수·콤보·정확도·몇 회)만 보여준다.
 */
export function getPlayEntry(
  vid: string,
  weekKey: string,
  videoId: string | null,
): PlayLogRow | null {
  const v = String(videoId ?? "").trim();
  if (!v) return null;
  const r = db
    .prepare(
      `SELECT chart_id, video_id, title, artist, score, combo, accuracy, plays, first_at, last_at, run_id
         FROM play_log WHERE week_key = ? AND vid = ? AND video_id = ?
         ORDER BY first_at ASC LIMIT 1`,
    )
    .get(weekKey, vid, v) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    chartId: String(r.chart_id),
    videoId: r.video_id == null ? null : String(r.video_id),
    title: String(r.title ?? ""),
    artist: String(r.artist ?? ""),
    score: Number(r.score ?? 0),
    combo: Number(r.combo ?? 0),
    accuracy: Number(r.accuracy ?? 0),
    plays: Number(r.plays ?? 1),
    firstAt: Number(r.first_at ?? 0),
    lastAt: Number(r.last_at ?? 0),
    runId: r.run_id == null ? null : String(r.run_id),
  };
}

/** 그 주에 기록된 플레이 수(잘림 판정용) — 목록은 200곡까지만 내려간다 */
export function countPlayLog(vid: string, weekKey: string): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM play_log WHERE week_key = ? AND vid = ?`)
    .get(weekKey, vid) as { n?: number } | undefined;
  return Number(row?.n ?? 0);
}

/* ------------------------------------------------------------------ */
/* 🎯 주간 미션 (풀버전 랭킹 코너) — 2026-11-09 신설                   */
/*   · 미션곡 3곡 = 쉬움(쇼츠) → 어려움(쇼츠) → 롱폼(FULL)  [고정 순서]  */
/*   · 별 = 곡별 '완주'(끝까지 플레이) ★1 · 뱃지 = 3곡 합산(상위 1개만)   */
/*   · 주간 한정 — 콤보 랭킹과 **같은 경계**(일요일 00:00 KST)에서 초기화 */
/* ------------------------------------------------------------------ */

/** 롱폼(풀버전) 기준 — 마지막 노트 끝 시각이 이 값 이상이면 FULL (클라 `LONG_FORM_SEC` 와 동일) */
export const FULL_CHART_SEC = 95;
/** 등급 기준 — 결과 화면 `getRank()` 와 동일해야 뱃지가 어긋나지 않는다 */
export const MISSION_RANK_S = 95;
export const MISSION_RANK_A = 85;

/**
 * 채보 본문(JSON 문자열) → **마지막 노트의 끝 시각(초)**. 길이/롱폼 판정의 SSOT.
 * (routes/charts.ts 의 `durationSec` 계산과 같은 규칙 — 영상 길이가 아니라 '채보 길이')
 */
export function chartDurationSecFromData(chartData: string | null): number | null {
  if (!chartData) return null;
  try {
    const j = JSON.parse(chartData) as {
      notes?: { time?: number; duration?: number }[];
    };
    let max: number | null = null;
    for (const n of j.notes ?? []) {
      const end = (Number(n.time) || 0) + (Number(n.duration) || 0);
      if (max === null || end > max) max = end;
    }
    return max === null ? null : Math.round(max * 10) / 10;
  } catch {
    return null;
  }
}

/** 주차 키 = KST 주 시작(일요일) 날짜. 콤보 랭킹과 **같은 경계**에서 초기화된다. */
export function missionWeekKey(ts: number = Date.now()): string {
  return kstWeekStart(ts);
}

/** 이전 주차 키 (주 시작 − 7일) */
export function prevMissionWeekKey(weekKey: string): string {
  const d = new Date(`${weekKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

export type MissionDifficulty = "easy" | "hard" | "longform";
/** 뱃지 — 상위 하나만 표시(ALLCOMBO > SSS > AAA) */
export type MissionBadge = "ALLCOMBO" | "SSS" | "AAA";

export interface MissionSong {
  videoId: string;
  chartId: string;
  /** 진행 순서 1..3 = 쉬움 → 어려움 → 롱폼 */
  order: number;
  difficulty: MissionDifficulty;
  title: string;
  artist: string;
  noteCount: number;
  keyMode: number;
  durationSec: number | null;
  full: boolean;
}

export interface MissionProgressRow {
  videoId: string;
  cleared: boolean;
  accuracy: number;
  allCombo: boolean;
  updatedAt: number;
}

export interface MissionWeekSnapshot {
  weekKey: string;
  songs: string[];
  users: number;
  /** { "0": n, "1": n, "2": n, "3": n } — 별 개수 분포 */
  stars: Record<string, number>;
  /** { NONE, AAA, SSS, ALLCOMBO } — 뱃지 분포 */
  badges: Record<string, number>;
  /** 🎯 미션 버프 분포 (2026-12-27~) — 구 스냅샷에는 없을 수 있다 */
  bonusUsers?: number;
  bonusAvg?: number;
  bonusMax?: number;
}

export interface MissionWeek {
  weekKey: string;
  songs: MissionSong[];
  snapshot: MissionWeekSnapshot | null;
  createdAt: number;
}

/** 결정적 난수(주차 시드) — 같은 주엔 항상 같은 3곡, 주가 바뀌면 새로 뽑힌다 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weekSeed(weekKey: string): number {
  return crypto
    .createHash("sha256")
    .update(`mission:${weekKey}:${VISIT_SALT}`)
    .digest()
    .readUInt32BE(0);
}

/** 곡별 별 개수(0~3) = 완주한 미션곡 수 */
export function countMissionStars(per: MissionProgressRow[]): number {
  return per.filter((p) => p.cleared).length;
}

/**
 * 3곡 합산 뱃지 — **3곡 모두 완주**해야 자격이 생긴다.
 * · 3곡 모두 올콤보 → ALLCOMBO · 3곡 모두 정확도 ≥95 → SSS · ≥85 → AAA · 그 외 null
 */
export function computeMissionBadge(per: MissionProgressRow[]): MissionBadge | null {
  const cleared = per.filter((p) => p.cleared);
  if (cleared.length < 3) return null;
  if (per.length >= 3 && per.every((p) => p.allCombo)) return "ALLCOMBO";
  const minAcc = Math.min(...per.map((p) => p.accuracy));
  if (minAcc >= MISSION_RANK_S) return "SSS";
  if (minAcc >= MISSION_RANK_A) return "AAA";
  return null;
}

/* ------------------------------------------------------------------ */
/* 🏅 개인 업적 뱃지 (2026-11-10 종호님)                               */
/*   "별 대신 뱃지를 달아라 · 더 높은 등급은 개인에게만 보여주지 말고  */
/*    랭킹의 개인 업적에도 공개해라 (그래야 열심히 하지)"              */
/* ------------------------------------------------------------------ */

/**
 * 곡별 등급 — 지금까지의 별(★=완주) 표시를 대신한다.
 * · `PERFECT`(프리플) = 정확도 100.0 (전부 PERFECT 판정)
 * · `ALLCOMBO`(올콤보) = 노미스 (정확도 100 미만)
 * · `S`/`A`/`B`/`C`/`D` = 정확도 구간 (95 / 85 / 70 / 55 / 그 아래)
 */
export type MissionGrade = "PERFECT" | "ALLCOMBO" | "S" | "A" | "B" | "C" | "D";

/** 정확도 → 등급 */
export function accuracyGrade(acc: number): MissionGrade {
  if (acc >= 100) return "PERFECT";
  if (acc >= MISSION_RANK_S) return "S";
  if (acc >= MISSION_RANK_A) return "A";
  if (acc >= 70) return "B";
  if (acc >= 55) return "C";
  return "D";
}

/** 곡 하나의 최고 등급 (미완주 = null) */
export function perSongGrade(p: {
  cleared: boolean;
  accuracy: number;
  allCombo: boolean;
}): MissionGrade | null {
  if (!p.cleared) return null;
  if (p.accuracy >= 100) return "PERFECT";
  if (p.allCombo) return "ALLCOMBO";
  return accuracyGrade(p.accuracy);
}

/** 3곡 합산 뱃지 서열(높을수록 상위) — 랭킹 정렬·강조에 쓴다 */
export const MISSION_BADGE_RANK: Record<MissionBadge, number> = {
  ALLCOMBO: 3,
  SSS: 2,
  AAA: 1,
};

/* ------------------------------------------------------------------ */
/* 🎯 미션 버프 — 그레이드·뱃지 추가 점수 (2026-12-24 기획, 12-27 적용) */
/*   · 최종 랭킹 점수 = 기본 콤보 + 미션 추가 점수                      */
/*   · 곡당 최고 그레이드 1개만 · 뱃지는 상위 1개만 · 전체 상한 +2,000  */
/*   · 그 주에만 해당한다(주차 키 기준 계산 → 리셋과 함께 초기화)         */
/*   · 그 주 안에서는 최고 기록 갱신 가능 — 그레이드가 오르면 차액만 반영 */
/*     (곡별 최고 기록만 남기는 mission_progress 구조가 이를 보장한다)    */
/*   · 점수표는 이 상수 하나로 관리한다(첫 주 분포 보고 조정 가능)        */
/* ------------------------------------------------------------------ */

export const MISSION_GRADE_BONUS: Record<MissionGrade, number> = {
  D: 10,
  C: 20,
  B: 40,
  A: 80,
  S: 150,
  ALLCOMBO: 250,
  PERFECT: 400,
};

export const MISSION_BADGE_BONUS: Record<MissionBadge, number> = {
  AAA: 150,
  SSS: 400,
  ALLCOMBO: 800,
};

export const MISSION_BONUS_MAX = 2000;

export interface MissionBonusBreakdown {
  /** 미션곡 순서(쉬움→어려움→롱폼)와 같은 순서의 곡별 추가 점수 */
  perSongBonus: number[];
  grades: (MissionGrade | null)[];
  badge: MissionBadge | null;
  songBonus: number;
  badgeBonus: number;
  /** 곡별 + 뱃지 (상한 적용 후) */
  total: number;
}

/**
 * 미션 진행 기록 → 추가 점수 내역. **서버에서만 계산**한다(클라이언트 제출값 불신).
 * `songs` 를 주면 그 3곡 순서로 정렬하고, 미완주 곡은 0점이다.
 */
export function computeMissionBonus(
  per: MissionProgressRow[],
  songs?: MissionSong[],
): MissionBonusBreakdown {
  const byVideo = new Map(per.map((p) => [p.videoId, p]));
  const aligned: MissionProgressRow[] =
    songs && songs.length > 0
      ? songs.map(
          (s) =>
            byVideo.get(s.videoId) ?? {
              videoId: s.videoId,
              cleared: false,
              accuracy: 0,
              allCombo: false,
              updatedAt: 0,
            },
        )
      : per.slice(0, 3);
  const grades = aligned.map((p) => perSongGrade(p));
  const perSongBonus = grades.map((g) => (g ? MISSION_GRADE_BONUS[g] : 0));
  const songBonus = perSongBonus.reduce((a, b) => a + b, 0);
  const badge = computeMissionBadge(aligned);
  const badgeBonus = badge ? MISSION_BADGE_BONUS[badge] : 0;
  return {
    perSongBonus,
    grades,
    badge,
    songBonus,
    badgeBonus,
    total: Math.min(MISSION_BONUS_MAX, songBonus + badgeBonus),
  };
}

/** 랭킹 공개용 개인 업적 — 곡별 등급 + 합산 뱃지 + 🎯 미션 버프 내역 */
export interface MissionAchievement {
  stars: number;
  grades: (MissionGrade | null)[];
  badge: MissionBadge | null;
  badgeRank: number;
  /** 🏅 화면에 **하나만** 표시하는 최고 뱃지 (2026-11-10 종호님: "뱃지는 하나만, 제일 높은 등급") */
  best: MissionBestBadge | null;
  /** 🎯 미션 추가 점수 총합 (곡별 + 뱃지, 상한 +2,000) */
  bonus: number;
  songBonus: number;
  badgeBonus: number;
  /** 미션곡 순서와 같은 순서의 곡별 추가 점수 */
  perSongBonus: number[];
  /** 버프가 마지막으로 바뀐 시각(동률 정렬용) */
  bonusUpdatedAt: number;
}

/** 곡별 등급 + 3곡 합산 뱃지를 **하나의 서열**로 묶은 타입 (ALLCOMBO 는 양쪽 공통) */
export type MissionBestBadge = MissionBadge | MissionGrade;

/** 높을수록 상위 — 3곡 합산 뱃지 > 곡별 등급 */
export const MISSION_BEST_RANK: Record<string, number> = {
  ALLCOMBO: 10,
  SSS: 9,
  AAA: 8,
  PERFECT: 7,
  S: 6,
  A: 5,
  B: 4,
  C: 3,
  D: 2,
};

/** 3곡 합산 + 곡별 등급 중 **가장 높은 것 하나**만 고른다
 *
 *  🔒 2026-11-15 (종호님 신고: "랭킹 올콤보 뱃지가 하나만 해도 나온다")
 *    `올콤보` 는 **3곡 모두 올콤보(합산)** 일 때만 나온다 → 곡별 올콤보는 대표 뱃지 후보에서 **제외**.
 *    (곡별 올콤보 랭크 10 > 합산 SSS 9 라서 1곡만 노미스여도 랭킹 대표가 올콤보로 올라오던 버그)
 */
export function bestMissionBadge(
  grades: (MissionGrade | null)[],
  badge: MissionBadge | null,
): MissionBestBadge | null {
  let best: MissionBestBadge | null = badge ?? null;
  for (const g of grades) {
    if (!g || g === "ALLCOMBO") continue; // 곡별 올콤보는 대표 뱃지로 쓰지 않는다(3곡 합산에서만)
    if (!best || (MISSION_BEST_RANK[g] ?? 0) > (MISSION_BEST_RANK[best] ?? 0)) best = g;
  }
  return best;
}

/** 여러 기기(vid)의 이번 주 업적을 한 번에 모아 **랭킹에 공개**한다 */
export function getMissionAchievementsByVid(
  weekKey: string,
  vids: string[],
): Map<string, MissionAchievement> {
  const out = new Map<string, MissionAchievement>();
  if (vids.length === 0) return out;
  const songs = getMissionWeek(weekKey)?.songs ?? [];
  const marks = vids.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT vid, video_id, cleared, accuracy, all_combo, updated_at FROM mission_progress
        WHERE week_key = ? AND vid IN (${marks})`,
    )
    .all(weekKey, ...vids) as any[];
  const byVid = new Map<string, any[]>();
  for (const r of rows) {
    const list = byVid.get(String(r.vid)) ?? [];
    list.push(r);
    byVid.set(String(r.vid), list);
  }
  const orderOf = new Map(songs.map((s, i) => [s.videoId, i]));
  for (const [vid, list] of byVid) {
    // 곡 순서(쉬움→어려움→롱폼)로 정렬 — 랭킹에서 뱃지 순서가 뒤섞이지 않게
    list.sort(
      (a, b) =>
        (orderOf.get(String(a.video_id)) ?? 99) - (orderOf.get(String(b.video_id)) ?? 99),
    );
    const per = list.map((r) => ({
      videoId: String(r.video_id),
      cleared: Number(r.cleared) === 1,
      accuracy: Number(r.accuracy) || 0,
      allCombo: Number(r.all_combo) === 1,
      updatedAt: Number(r.updated_at) || 0,
    })) as MissionProgressRow[];
    // 🎯 버프 내역이 곡별 등급·합산 뱃지의 단일 계산 경로다(표시와 점수가 어긋나지 않게)
    const bonus = computeMissionBonus(per, songs);
    const { grades, badge } = bonus;
    out.set(vid, {
      stars: countMissionStars(per),
      grades,
      badge,
      badgeRank: badge ? MISSION_BADGE_RANK[badge] : 0,
      best: bestMissionBadge(grades, badge),
      bonus: bonus.total,
      songBonus: bonus.songBonus,
      badgeBonus: bonus.badgeBonus,
      perSongBonus: bonus.perSongBonus,
      bonusUpdatedAt: per.reduce((m, p) => Math.max(m, p.updatedAt), 0),
    });
  }
  return out;
}

interface EnrichedChart {
  c: ChartRow;
  durationSec: number | null;
  full: boolean;
}

/**
 * 이번 주 미션 3곡 선정 — **쉬움(쇼츠 하위 3분위) → 어려움(쇼츠 상위 3분위) → 롱폼(FULL)**
 *
 * · 주차 키를 시드로 한 결정적 난수 → 같은 주엔 3곡이 고정되고, 주가 바뀌면 새로 뽑힌다("매주 랜덤").
 * · `exclude`(지난주 미션곡)는 가능하면 피한다(같은 곡 연속 방지) — 풀이 좁으면 그냥 쓴다.
 * · 롱폼(FULL) 풀이 비어 있으면(신생 DB) 중간 3분위로 채운다 — 풀이 자라면 자동으로 롱폼이 들어온다.
 */
export function pickMissionSongs(weekKey: string, exclude: string[] = []): MissionSong[] {
  const rng = mulberry32(weekSeed(weekKey));
  const rows: EnrichedChart[] = listCharts()
    // 🎹 7키 시범운영(2026-12-28): 난이도가 있어 주간 미션 강제 후보에서는 제외한다.
    .filter((c) => !!c.videoId && Number(c.keyMode) !== 7)
    .map((c) => {
      const durationSec = chartDurationSecFromData(c.chartData);
      return { c, durationSec, full: durationSec !== null && durationSec >= FULL_CHART_SEC };
    });
  const fullPool = rows.filter((r) => r.full);
  const shorts = rows
    .filter((r) => !r.full && r.c.noteCount > 0)
    .sort((a, b) => a.c.noteCount - b.c.noteCount);
  const third = Math.max(1, Math.floor(shorts.length / 3));
  const easyTier = shorts.slice(0, third);
  const hardTier = shorts.slice(Math.max(third, shorts.length - third));
  const midTier = shorts.slice(third, Math.max(third, shorts.length - third));

  const excluded = new Set(exclude);
  const seen = new Set<string>();
  const choose = (pool: EnrichedChart[]): EnrichedChart | null => {
    if (pool.length === 0) return null;
    for (let i = 0; i < 32; i++) {
      const cand = pool[Math.floor(rng() * pool.length)];
      if (!cand || seen.has(cand.c.videoId as string)) continue;
      if (excluded.has(cand.c.videoId as string) && i < 24) continue; // 지난주 곡은 가능하면 회피
      return cand;
    }
    return pool.find((p) => !seen.has(p.c.videoId as string)) ?? null;
  };

  const picked: { r: EnrichedChart; difficulty: MissionDifficulty }[] = [];
  const take = (pool: EnrichedChart[], difficulty: MissionDifficulty) => {
    if (picked.length >= 3) return;
    const hit = choose(pool);
    if (!hit) return;
    picked.push({ r: hit, difficulty });
    seen.add(hit.c.videoId as string);
  };
  take(easyTier, "easy"); // 1) 쉬움
  take(hardTier, "hard"); // 2) 어려움
  take(fullPool, "longform"); // 3) 롱폼
  take(midTier, "hard"); // 롱폼 풀이 비었을 때 폴백
  while (picked.length < 3) {
    const before = picked.length;
    take(shorts.concat(fullPool), "hard");
    if (picked.length === before) break; // 더 뽑을 게 없음
  }

  return picked.slice(0, 3).map((p, i) => ({
    videoId: p.r.c.videoId as string,
    chartId: p.r.c.id,
    order: i + 1,
    difficulty: p.difficulty,
    title: p.r.c.title,
    artist: p.r.c.artist,
    noteCount: p.r.c.noteCount,
    keyMode: p.r.c.keyMode,
    durationSec: p.r.durationSec,
    full: p.r.full,
  }));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapMissionWeek(r: any): MissionWeek {
  let songs: MissionSong[] = [];
  try {
    const parsed = JSON.parse(String(r.songs ?? "[]"));
    if (Array.isArray(parsed)) songs = parsed as MissionSong[];
  } catch {
    /* noop */
  }
  let snapshot: MissionWeekSnapshot | null = null;
  try {
    if (r.snapshot) snapshot = JSON.parse(String(r.snapshot)) as MissionWeekSnapshot;
  } catch {
    /* noop */
  }
  return {
    weekKey: String(r.week_key),
    songs,
    snapshot,
    createdAt: Number(r.created_at ?? 0),
  };
}

/** 주차 미션 (없으면 null) */
export function getMissionWeek(weekKey: string): MissionWeek | null {
  const row = db
    .prepare(`SELECT * FROM mission_weeks WHERE week_key = ?`)
    .get(weekKey) as any;
  return row ? mapMissionWeek(row) : null;
}

/** 주차 미션 3곡을 확정한다(없으면 이번 주 것을 뽑아 저장). 지난주 스냅샷도 여기서 남긴다. */
export function ensureMissionWeek(weekKey: string): MissionWeek {
  const existing = getMissionWeek(weekKey);
  if (existing) return existing;
  const prevKey = prevMissionWeekKey(weekKey);
  const prev = getMissionWeek(prevKey);
  const songs = pickMissionSongs(
    weekKey,
    prev ? prev.songs.map((s) => s.videoId) : [],
  );
  db.prepare(
    `INSERT OR REPLACE INTO mission_weeks (week_key, songs, snapshot, created_at)
     VALUES (?, ?, ?, ?)`,
  ).run(
    weekKey,
    JSON.stringify(songs),
    prev?.snapshot ? JSON.stringify(prev.snapshot) : null,
    Date.now(),
  );
  // 🗂️ 리셋 시점 보관 — 지난주 집계가 아직 없으면 지금 남긴다(이력 조회용)
  if (prev && !prev.snapshot) writeMissionSnapshot(prevKey);
  return getMissionWeek(weekKey) ?? { weekKey, songs, snapshot: prev?.snapshot ?? null, createdAt: Date.now() };
}

export function getMissionProgress(weekKey: string, vid: string): MissionProgressRow[] {
  const rows = db
    .prepare(
      `SELECT video_id, cleared, accuracy, all_combo, updated_at FROM mission_progress WHERE week_key = ? AND vid = ?`,
    )
    .all(weekKey, vid) as any[];
  return rows.map((r) => ({
    videoId: String(r.video_id),
    cleared: Number(r.cleared) === 1,
    accuracy: Number(r.accuracy) || 0,
    allCombo: Number(r.all_combo) === 1,
    updatedAt: Number(r.updated_at ?? 0),
  }));
}

/**
 * 곡별 진행 기록 — **미션곡이 아니면 아무것도 저장하지 않는다**(false).
 * 곡별로 '최고'만 남긴다(정확도 max · 올콤보/완주는 sticky).
 * ⚠️ 클라이언트 자기신고값이라 위조 가능하다 — 랭킹과 같은 수준의 방어(오토 거부·서버 상한)만 둔다.
 */
export function recordMissionProgress(
  weekKey: string,
  vid: string,
  videoId: string,
  input: { accuracy: number; allCombo: boolean },
): boolean {
  const week = getMissionWeek(weekKey);
  if (!week || !week.songs.some((s) => s.videoId === videoId)) return false;
  const acc = Number.isFinite(input.accuracy)
    ? Math.max(0, Math.min(100, input.accuracy))
    : 0;
  db.prepare(
    `INSERT INTO mission_progress (week_key, vid, video_id, cleared, accuracy, all_combo, updated_at)
     VALUES (?, ?, ?, 1, ?, ?, ?)
     ON CONFLICT(week_key, vid, video_id) DO UPDATE SET
       cleared   = 1,
       accuracy  = MAX(accuracy, excluded.accuracy),
       all_combo = MAX(all_combo, excluded.all_combo),
       updated_at = excluded.updated_at`,
  ).run(weekKey, vid, videoId, acc, input.allCombo ? 1 : 0, Date.now());
  return true;
}

/** 랭킹 목록용 — 곡별 기록을 한 번에 모아 `vid → 별 개수` 맵으로 돌려준다 */
export function getMissionStarsByVid(
  weekKey: string,
  vids: string[],
): Map<string, number> {
  const out = new Map<string, number>();
  if (vids.length === 0) return out;
  const marks = vids.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT vid, COUNT(*) AS stars FROM mission_progress
        WHERE week_key = ? AND cleared = 1 AND vid IN (${marks})
        GROUP BY vid`,
    )
    .all(weekKey, ...vids) as any[];
  for (const r of rows) out.set(String(r.vid), Number(r.stars ?? 0));
  return out;
}

/** 주차 집계 스냅샷을 남긴다(리셋 직전 보관 — 지난주 미션 3곡·별/뱃지 분포) */
export function writeMissionSnapshot(weekKey: string): MissionWeekSnapshot | null {
  const week = getMissionWeek(weekKey);
  if (!week) return null;
  const rows = db
    .prepare(
      `SELECT vid, video_id, cleared, accuracy, all_combo FROM mission_progress WHERE week_key = ?`,
    )
    .all(weekKey) as any[];
  const byVid = new Map<string, MissionProgressRow[]>();
  for (const r of rows) {
    const list = byVid.get(String(r.vid)) ?? [];
    list.push({
      videoId: String(r.video_id),
      cleared: Number(r.cleared) === 1,
      accuracy: Number(r.accuracy) || 0,
      allCombo: Number(r.all_combo) === 1,
      updatedAt: 0,
    });
    byVid.set(String(r.vid), list);
  }
  const stars: Record<string, number> = { "0": 0, "1": 0, "2": 0, "3": 0 };
  const badges: Record<string, number> = { NONE: 0, AAA: 0, SSS: 0, ALLCOMBO: 0 };
  let bonusUsers = 0;
  let bonusSum = 0;
  let bonusMax = 0;
  for (const per of byVid.values()) {
    const s = String(countMissionStars(per));
    stars[s] = (stars[s] ?? 0) + 1;
    const b = computeMissionBadge(per) ?? "NONE";
    badges[b] = (badges[b] ?? 0) + 1;
    const bonus = computeMissionBonus(per, week.songs).total;
    if (bonus > 0) bonusUsers += 1;
    bonusSum += bonus;
    bonusMax = Math.max(bonusMax, bonus);
  }
  const snap: MissionWeekSnapshot = {
    weekKey,
    songs: week.songs.map((s) => s.videoId),
    users: byVid.size,
    stars,
    badges,
    bonusUsers,
    bonusAvg: byVid.size ? Math.round((bonusSum / byVid.size) * 10) / 10 : 0,
    bonusMax,
  };
  db.prepare(`UPDATE mission_weeks SET snapshot = ? WHERE week_key = ?`).run(
    JSON.stringify(snap),
    weekKey,
  );
  return snap;
}


/* ───────── 📉 홈 인기차트 신곡 버프 차감 (2026-12-22) ───────── */

export interface BoostSnapshot {
  effectiveDay: string;
  firstChartId: string | null;
  secondChartId: string | null;
  capturedAt: number;
}

/** 곡별 누적 버프 차감일 전체 (chart_id → 일수) */
export function getBoostPenalties(): Record<string, number> {
  const rows = db
    .prepare(`SELECT chart_id, penalty_days FROM boost_penalty`)
    .all() as any[];
  const out: Record<string, number> = {};
  for (const r of rows) out[String(r.chart_id)] = Number(r.penalty_days ?? 0);
  return out;
}

/** 자정 직전 순위 스냅샷 저장 (같은 적용일이면 최신 캡처로 덮어씀) */
export function saveBoostSnapshot(snap: BoostSnapshot): void {
  db.prepare(
    `INSERT INTO boost_snapshot (effective_day, first_chart_id, second_chart_id, captured_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(effective_day) DO UPDATE SET
       first_chart_id = excluded.first_chart_id,
       second_chart_id = excluded.second_chart_id,
       captured_at = excluded.captured_at`,
  ).run(snap.effectiveDay, snap.firstChartId, snap.secondChartId, snap.capturedAt);
}

export function getBoostSnapshot(effectiveDay: string): BoostSnapshot | null {
  const r = db
    .prepare(`SELECT * FROM boost_snapshot WHERE effective_day = ?`)
    .get(effectiveDay) as any;
  if (!r) return null;
  return {
    effectiveDay: String(r.effective_day),
    firstChartId: r.first_chart_id == null ? null : String(r.first_chart_id),
    secondChartId: r.second_chart_id == null ? null : String(r.second_chart_id),
    capturedAt: Number(r.captured_at ?? 0),
  };
}

/**
 * 차감 적용 — 적용일당 정확히 한 번만 (멱등).
 * 로그 행 삽입과 누적값 증가를 한 트랜잭션으로 묶어, 재실행/재시작에도 중복 차감되지 않는다.
 * 이미 적용된 날이면 false.
 */
export function applyBoostPenalty(
  effectiveDay: string,
  firstChartId: string | null,
  secondChartId: string | null,
  now: number = Date.now(),
): boolean {
  db.exec("BEGIN IMMEDIATE");
  try {
    const info = db
      .prepare(
        `INSERT OR IGNORE INTO boost_penalty_log
           (effective_day, first_chart_id, second_chart_id, applied_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(effectiveDay, firstChartId, secondChartId, now);
    if (Number(info.changes) === 0) {
      db.exec("COMMIT");
      return false;
    }
    const bump = db.prepare(
      `INSERT INTO boost_penalty (chart_id, penalty_days, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(chart_id) DO UPDATE SET
         penalty_days = penalty_days + excluded.penalty_days,
         updated_at = excluded.updated_at`,
    );
    if (firstChartId) bump.run(firstChartId, 2, now);
    if (secondChartId) bump.run(secondChartId, 1, now);
    db.exec("COMMIT");
    return true;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* 이미 종료된 트랜잭션 */
    }
    throw e;
  }
}

/** 적용 기록 조회 (검증·보고용) */
export function getBoostPenaltyLog(
  effectiveDay: string,
): { effectiveDay: string; firstChartId: string | null; secondChartId: string | null; appliedAt: number } | null {
  const r = db
    .prepare(`SELECT * FROM boost_penalty_log WHERE effective_day = ?`)
    .get(effectiveDay) as any;
  if (!r) return null;
  return {
    effectiveDay: String(r.effective_day),
    firstChartId: r.first_chart_id == null ? null : String(r.first_chart_id),
    secondChartId: r.second_chart_id == null ? null : String(r.second_chart_id),
    appliedAt: Number(r.applied_at ?? 0),
  };
}
