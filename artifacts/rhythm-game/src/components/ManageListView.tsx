import { useCallback, useEffect, useRef, useState } from "react";
import { Link2, RefreshCw, Search, Trash2, Wand2, ExternalLink, Pencil, Music } from "lucide-react";
import { useT } from "../i18n";
import { setReturnTab } from "../utils/returnTab";
import { apiFetch, useCanEdit } from "../utils/api";
import { focusVars, thumbImgClass, useVerticalThumb, ytThumbUrl } from "../utils/thumbFit";

/**
 * 🗂️ 채보 리스트 (메이킹 모드 하위 리스트업) — 2026-10-30 종호님 요청
 *
 * 요청 원문: "이전에 만든 리스트들을 딱 들어가면 뜨게 만들고 지우거나 이어 편집할 수 있게,
 *  배포하면 리스트에서 사라지게. 메인 프론트엔드 메이킹 모드에 리스트업. 기존에 발매된 것도
 *  운영중이라고 뜨되 편집해서 재배포. 검색 기능 필요. 상위 10개만 하고 스크롤 내리면 더 나오거나
 *  덜 나오거나. 배포전/배포중/삭제 이런 간단한 UI. 로그인·본인확인은 없어도 됨."
 *
 * 서버가 상태를 자동 판정한다(/api/manage/list):
 *   pre(배포전) → 게임 DB에 없고 발행 대기도 아님
 *   progress(배포중) → 발행 파이프라인의 pending.json/queue.json 에 있음
 *   live(운영중) → 게임 DB(charts)에 발행됨  ← 배포하면 자동으로 이 상태로 넘어가 '배포전' 목록에서 사라진다
 *   deleted(삭제)
 */

type Status = "pre" | "progress" | "live" | "deleted" | "all";

type Row = {
  vid: string;
  title?: string;
  artist?: string;
  status: Exclude<Status, "all">;
  bpm?: number;
  notes?: number;
  dur?: number;
  km?: number;
  match_med_ms?: number;
  match_60ms_pct?: number;
  regen_count?: number;
  added_at?: string;
  published_at?: string;
  warn?: string[];
  /** 🔗 이식(트랜스플랜트) 매칭 요약 — 서버가 data/transplant_report.json 을 실어 보낸다 */
  tp?: {
    transplanted: boolean;
    corr?: number;
    coverage?: number;
    notes_injected?: number;
    src_title?: string;
    src_vid?: string;
    total_notes?: number;
    reason?: string[];
    segments?: { dst: number[]; src: number[]; notes: number; ms: number; pct: number; delta: number }[];
  };
  play: string;
  edit: string;
  in_store?: boolean;
  /** 운영중 DB 채보 id — 7키 생성 시 정확한 원본 본문을 집는 데 쓴다 */
  chart_id?: string;
  /** 같은 영상의 활성 7키본이 이미 있는지 (중복 생성 방지) */
  has_7k?: boolean;
  /** 🔀 7키 마이그레이션 파생 항목이면 원본(5키) vid (2026-11-07) */
  src_vid?: string;
  src_chart_id?: string;
  from?: string;
};

const PAGE = 10;

const CHIPS: { key: Status; label: string; color: string }[] = [
  { key: "pre", label: "배포전", color: "#ff5fa2" },
  { key: "progress", label: "배포중", color: "#ffb340" },
  { key: "live", label: "운영중", color: "#3ddc97" },
  { key: "deleted", label: "삭제", color: "#8b93a5" },
  { key: "all", label: "전체", color: "#7c8cff" },
];

const STATUS_STYLE: Record<string, { label: string; bg: string; fg: string }> = {
  pre: { label: "배포전", bg: "rgba(255,95,162,0.18)", fg: "#ffa8cd" },
  progress: { label: "배포중", bg: "rgba(255,179,64,0.18)", fg: "#ffd493" },
  live: { label: "운영중", bg: "rgba(61,220,151,0.18)", fg: "#9ff0cd" },
  deleted: { label: "삭제", bg: "rgba(139,147,165,0.18)", fg: "#c3c9d6" },
};

const clean = (s?: string) =>
  String(s ?? "")
    .replace(/[\u{1D400}-\u{1D7FF}]/gu, (m) => m.normalize("NFKC"))
    .replace(/^\[[^\]]{1,12}\]\s*/, "")
    .trim();

/**
 * 🖼️ 메이킹 카드 썸네일 (2026-12-16 종호님) — 홈 곡 카드와 같은 방식.
 * 카드 틀은 가로(16:9), 세로(Shorts) 곡이면 안쪽 4:5 패널 + 좌우 블러.
 * 판정 정보가 없으면 가로 기본(useVerticalThumb 규칙 그대로).
 */
function ManageThumb({ vid, title }: { vid: string; title: string }) {
  const videoId = /^[A-Za-z0-9_-]{11}$/.test(vid) ? vid : null;
  const vertical = useVerticalThumb(videoId);
  const [failed, setFailed] = useState(false);
  const src = ytThumbUrl(videoId);
  const finalSrc =
    failed && videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : src;
  return (
    <div
      data-testid="manage-thumb"
      data-vertical={vertical ? "1" : "0"}
      className="relative w-[104px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40"
      style={{ aspectRatio: "16/9" }}
    >
      {finalSrc ? (
        vertical ? (
          <>
            <img
              src={finalSrc}
              alt=""
              aria-hidden
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover scale-125 blur-xl opacity-80"
            />
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2 h-full overflow-hidden"
              style={{ aspectRatio: "4/5" }}
            >
              <img
                src={finalSrc}
                alt={title}
                loading="lazy"
                onError={() => setFailed(true)}
                className={`w-full h-full object-cover ${thumbImgClass(true, "")}`}
                style={focusVars(videoId)}
              />
            </div>
          </>
        ) : (
          <img
            src={finalSrc}
            alt={title}
            loading="lazy"
            onError={() => setFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <Music className="w-6 h-6 text-white/15" />
        </div>
      )}
    </div>
  );
}

export function ManageListView() {
  const t = useT();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status>("pre");
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string>("");
  const [msg, setMsg] = useState<string>("");
  const sentinel = useRef<HTMLDivElement | null>(null);
  const reqId = useRef(0);

  // 👍 수요(추천) — 배포전 곡도 카드에서 바로, 하루 1회 (2026-12-12)
  const [demand, setDemand] = useState<Record<string, number>>({});
  useEffect(() => {
    fetch("/api/demand")
      .then((r) => r.json())
      .then((d) => setDemand(d.counts || {}))
      .catch(() => {});
  }, []);
  const likeDemand = useCallback(
    async (vid: string) => {
      try {
        const r = await fetch(`/api/demand/${encodeURIComponent(vid)}`, { method: "POST" });
        const d = await r.json();
        if (typeof d.count === "number") setDemand((prev) => ({ ...prev, [vid]: d.count }));
        setMsg(d.counted ? t("수요 추천 담김 👍") : t("오늘은 이미 추천했어요"));
      } catch {
        /* noop */
      }
    },
    [t],
  );

  const fetchPage = useCallback(
    async (offset: number, replace: boolean) => {
      const id = ++reqId.current;
      setLoading(true);
      try {
        const u =
          `/api/manage/list?status=${status}&q=${encodeURIComponent(q)}` +
          `&offset=${offset}&limit=${PAGE}&t=${Date.now()}`;
        const r = await fetch(u);
        const d = await r.json();
        if (id !== reqId.current) return; // 늦게 도착한 이전 요청 무시
        if (!d.ok) {
          setMsg(`${t("목록 실패")}: ${d.error ?? r.status}`);
          return;
        }
        setCounts(d.counts ?? {});
        setTotal(d.total ?? 0);
        setHasMore(!!d.has_more);
        setRows((prev) => (replace ? d.items ?? [] : [...prev, ...(d.items ?? [])]));
      } catch (e: any) {
        if (id === reqId.current) setMsg(`${t("네트워크 오류")}: ${e?.message ?? e}`);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [q, status],
  );

  // 검색어/필터 변경 → 첫 페이지부터 다시 (검색은 350ms 디바운스)
  useEffect(() => {
    const timer = setTimeout(() => fetchPage(0, true), q ? 350 : 0);
    return () => clearTimeout(timer);
  }, [fetchPage, q]);

  // 무한 스크롤 — 감시선이 보이면 다음 10개
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || loading) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) fetchPage(rows.length, false);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [fetchPage, hasMore, loading, rows.length]);

  // 🔐 편집 권한 (2026-12-11) — 없으면 플레이만 노출
  const canEdit = useCanEdit() !== false;

  const pollJob = async (job: string, label: string) => {
    setBusy(label);
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const r = await fetch(`/api/manage/job?id=${job}`);
        const d = await r.json();
        if (!d.ok) break;
        if (d.status !== "running") {
          setBusy("");
          setMsg(`${label} ${d.status === "done" ? t("완료 ✅") : t("실패 ⚠️")}`);
          fetchPage(0, true);
          return;
        }
      } catch {
        /* 폴링 오류는 무시하고 계속 */
      }
    }
    setBusy("");
  };

  const regen = async (vid: string, mode: string) => {
    setMsg(`${mode === "variant" ? t("변형") : mode} ${t("재생성 중…")}`);
    const r = await fetch("/api/manage/regen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vid, mode }),
    });
    const d = await r.json();
    if (!d.ok) return setMsg(`${t("재생성 실패")}: ${d.error ?? r.status}`);
    pollJob(d.job, "재생성");
  };

  const remove = async (vid: string, reason: "deleted" | "published") => {
    if (!confirm(reason === "published" ? t("발행됨으로 처리할까요?") : t("리스트에서 삭제할까요?")))
      return;
    setMsg(t("처리 중…"));
    const r = await fetch("/api/manage/remove", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vid, reason }),
    });
    const d = await r.json();
    setMsg(d.ok ? t("완료 ✅") : `${t("실패")}: ${d.error ?? r.status}`);
    fetchPage(0, true);
  };

  const sync = async () => {
    setMsg(t("동기화 중…"));
    const r = await fetch("/api/manage/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const d = await r.json();
    setMsg(d.ok ? `${t("스캔")} ${d.scanned} · ${t("추가")} ${d.added} · ${t("정리")} ${d.removed}` : t("동기화 실패"));
    fetchPage(0, true);
  };

  /**
   * 🔀 7키 시범운영 (2026-12-28 종호님)
   * 운영중/배포전 5키를 1·2·4·6·7 레인으로 옮긴 별도 7키본을 **배포전**에 만든다.
   * 바로 공개하지 않고, 이미 7키본이 있으면 서버가 덮어쓰지 않는다.
   */
  const keymode7 = async (row: Row) => {
    if (row.has_7k) {
      setMsg(t("이미 7키본이 있어요"));
      setQ("");
      setStatus("pre");
      return;
    }
    if (!confirm(t("5키 노트를 1·2·4·6·7 레인으로 옮겨 7키본을 배포전에 만들까요?"))) return;
    setMsg(t("7키 배열로 변환 중…"));
    try {
      const r = await apiFetch("/manage/keymode7", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vid: row.vid, chart_id: row.chart_id }),
      });
      const d = await r.json().catch(() => ({}));
      if (!d.ok) {
        if (d.error === "already_exists") {
          setMsg(t("이미 7키본이 있어요"));
          setQ("");
          setStatus(d.status === "live" ? "live" : "pre");
          if (status === (d.status === "live" ? "live" : "pre") && !q) fetchPage(0, true);
          return;
        }
        setMsg(`${t("7키 변환 실패")}: ${d.error ?? r.status}`);
        return;
      }
      setMsg(`${t("7키 채보 추가됨")} ✅ (${d.notes} ${t("노트")} · ${t("배포전")})`);
      setQ("");
      setStatus("pre");
      if (status === "pre" && !q) fetchPage(0, true);
    } catch {
      setMsg(t("7키 변환 실패"));
    }
  };

  // 🧹 2026-11-26 종호님: *"품질경계/정합 무슨 의미인지 모르겠으니 … 별거아니면 없애"* →
  //    카드 첫 줄의 `정합 41ms · 72%` 같은 개발 수치는 없앤다. 노트가 음악에 잘 붙은
  //    채보만 **짧은 마커**로 표시하고(종호님 취향: 예외만 마커), 아니면 아무것도 안 띄운다.
  //    (판정 기준은 이식 블록과 동일: 중앙오차 ≤50ms & 60ms내 ≥65%)
  const quality = (r: Row) => {
    const med = Number(r.match_med_ms);
    const pct = Number(r.match_60ms_pct);
    if (!Number.isFinite(med) || !Number.isFinite(pct)) return null;
    if (!(med <= 50 && pct >= 65)) return null;
    return { txt: `✓ ${t("음악에 잘 맞아요")}`, color: "#3ddc97" };
  };

  return (
    <div className="flex flex-col gap-3" data-testid="manage-list-view">
      {/* 섹션 제목 — 사용자 취향: 풀폭·고대비 그라디언트 바 */}
      <div
        className="rounded-2xl px-4 py-3 flex items-center gap-2"
        style={{
          background: "linear-gradient(135deg, rgba(124,140,255,0.30), rgba(61,220,151,0.22))",
          border: "1px solid rgba(124,140,255,0.45)",
        }}
      >
        <span className="text-white text-[13px] font-black">🗂️ {t("채보 리스트")}</span>
        <span className="text-white/50 text-[10px] flex-1">
          {t("배포하면 목록에서 빠지고 운영중으로 넘어가요")}
        </span>
        <button
          onClick={sync}
          aria-label={t("동기화")}
          className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-95"
          style={{ background: "rgba(255,255,255,0.10)", border: "1px solid rgba(255,255,255,0.18)" }}
        >
          <RefreshCw className="w-4 h-4 text-white" />
        </button>
      </div>

      {/* 검색 */}
      <div className="flex items-center gap-2 rounded-xl px-3 py-2.5"
        style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)" }}>
        <Search className="w-4 h-4 text-white/40 shrink-0" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("곡명·아티스트 검색")}
          inputMode="search"
          data-testid="manage-search"
          className="flex-1 min-w-0 bg-transparent text-[12px] text-white placeholder-white/25 outline-none"
        />
        {q && (
          <button onClick={() => setQ("")} className="text-white/40 text-[11px]">
            ✕
          </button>
        )}
      </div>

      {/* 상태 칩 — 크고 고대비 */}
      <div className="grid grid-cols-5 gap-1.5">
        {CHIPS.map((c) => {
          const on = status === c.key;
          return (
            <button
              key={c.key}
              onClick={() => setStatus(c.key)}
              data-testid={`manage-chip-${c.key}`}
              className="rounded-xl py-2.5 active:scale-95 transition-transform"
              style={{
                background: on
                  ? `linear-gradient(135deg, ${c.color}, ${c.color}88)`
                  : "rgba(255,255,255,0.05)",
                border: `1px solid ${on ? c.color : "rgba(255,255,255,0.10)"}`,
              }}
            >
              <span className="block text-[10.5px] font-black" style={{ color: on ? "#0b0d11" : "rgba(255,255,255,0.75)" }}>
                {t(c.label)}
              </span>
              <span className="block text-[10px]" style={{ color: on ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.35)" }}>
                {counts[c.key] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {(msg || busy) && (
        <p className="text-[10.5px] text-white/50" data-testid="manage-msg">
          {busy ? `⏳ ${busy}` : msg}
        </p>
      )}

      {/* 리스트 */}
      {rows.length === 0 && !loading ? (
        <p className="text-white/30 text-[11px] py-3 text-center" data-testid="manage-empty">
          {status === "pre" ? t("배포전 채보가 없어요 — 위에서 곡을 추가해보세요") : t("해당하는 채보가 없어요")}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((r) => {
            const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.pre;
            const qy = quality(r);
            return (
              <div
                key={r.vid}
                data-testid="manage-row"
                className="rounded-2xl p-3"
                style={{ background: "rgba(255,255,255,0.035)", border: "1px solid rgba(255,255,255,0.08)" }}
              >
                <div className="flex items-start gap-2.5">
                  <ManageThumb vid={r.src_vid || r.vid} title={clean(r.title) || r.vid} />
                  <div className="min-w-0 flex-1">
                    <span
                      className="inline-block rounded-lg px-2 py-0.5 mb-1 text-[9.5px] font-black"
                      style={{ background: st.bg, color: st.fg }}
                    >
                      {t(st.label)}
                    </span>
                    {(r.km ?? 5) === 7 && (
                      <span
                        data-testid="manage-7k-top-badge"
                        className="inline-block rounded-lg px-2 py-0.5 mb-1 ml-1 text-[9.5px] font-black"
                        style={{ background: "rgba(34,211,238,0.20)", color: "#a5f3fc", border: "1px solid rgba(34,211,238,0.45)" }}
                      >
                        7K
                      </span>
                    )}
                    <p className="text-white text-[12px] font-bold leading-snug break-words">
                      {clean(r.title) || r.vid}
                    </p>
                    <p className="text-white/35 text-[10px] truncate">
                      {r.artist || t("알 수 없음")}
                      {r.dur ? ` · ${Math.round(r.dur)}${t("초")}` : ""}
                      {r.bpm ? ` · BPM ${Number(r.bpm).toFixed(1)}` : ""}
                      {r.notes ? ` · ${r.notes} ${t("노트")}` : ""}
                      {r.km ? ` · ${r.km}${t("키")}` : ""}
                    </p>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      {qy && <span className="text-[9.5px]" style={{ color: qy.color }}>{qy.txt}</span>}
                      {!!r.regen_count && (
                        <span className="text-[9.5px] text-white/35">{t("재생성")} {r.regen_count}회</span>
                      )}
                      {(r.warn ?? [])
                        // 🧹 2026-11-26 종호님: "품질경계/정합은 무슨 의미인지 모르겠다" →
                        //    개발용 수치 경고는 카드에서 숨긴다(아티스트/제목 정정 같은 실제 조치용 경고만 노출).
                        //    '기존 채보 이식: <vid> (구간 …)' 도 아래 🔗 이식 블록이 더 잘 보여주므로 뺀다.
                        .filter((w: any) => !/품질\s*경계|정합|기존 채보 이식/.test(String(w)))
                        .slice(0, 1)
                        .map((w: any, i: number) => (
                        <span key={i} className="text-[9.5px] text-amber-300/80">
                          ⚠ {String(w).slice(0, 28)}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 🔗 이식(매칭) 결과 요약 — 2026-11-08 종호님: *"에디팅 블록에는 매칭결과 요약이 없지?"*
                    풀폭·고대비(사용자 취향) · 이식 O = 구간/노트/커버리지 + 구간별 **쉬운 말** 품질
                    (2026-11-26: 정합 ms/% 등 개발 수치는 카드에서 제거) */}
                {r.tp && (
                  <div
                    data-testid="manage-transplant"
                    className="mt-2 rounded-xl px-2.5 py-2"
                    style={{
                      background: r.tp.transplanted ? "rgba(34,211,238,0.10)" : "rgba(255,255,255,0.045)",
                      border: `1px solid ${r.tp.transplanted ? "rgba(34,211,238,0.42)" : "rgba(255,255,255,0.10)"}`,
                    }}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className="text-[10.5px] font-black"
                        style={{ color: r.tp.transplanted ? "#67e8f9" : "rgba(255,255,255,0.45)" }}
                      >
                        {r.tp.transplanted ? `🔗 ${t("기존 채보 이식")}` : `🔗 ${t("이식 없음")}`}
                      </span>
                      {r.tp.transplanted ? (
                        <>
                          <span className="text-[9.5px] text-white/70">
                            {(r.tp.segments ?? []).length}
                            {t("구간")} · {r.tp.notes_injected}
                            {t("노트")} · {t("커버리지")} {r.tp.coverage}%
                          </span>
                          {r.tp.src_title && (
                            <span className="text-[9.5px] text-white/40">← {String(r.tp.src_title).slice(0, 18)}</span>
                          )}
                        </>
                      ) : (
                        <span className="text-[9.5px] text-white/45">
                          {String((r.tp.reason ?? [])[0] ?? t("게이트 미달")).slice(0, 52)}
                        </span>
                      )}
                    </div>
                    {r.tp.transplanted &&
                      (r.tp.segments ?? []).map((s: any, i: number) => {
                        // 🔎 구간 품질 — 개발 수치(정합 ms/%) 대신 **알아듣는 말**로만 표시한다.
                        //    2026-11-26 종호님: *"품질경계/정합 무슨 의미인지 모르겠으니 설명하고 별거아니면 없애.
                        //    나는 궁금한건 이식 여부와 이식이 잘되었는거야"*
                        //    (판정 기준은 그대로: 중앙오차 ≤50ms & 60ms내 ≥65% = 잘 붙음)
                        const good = Number(s.ms) <= 50 && Number(s.pct) >= 65;
                        return (
                          <p key={i} className="mt-0.5 text-[10px] text-white/70 tabular-nums">
                            <span
                              className="mr-1 px-1 rounded font-bold"
                              style={{
                                background: good ? "rgba(34,197,94,0.20)" : "rgba(251,191,36,0.22)",
                                color: good ? "#86efac" : "#fcd34d",
                              }}
                            >
                              {good ? "✓" : "⚠"}
                            </span>
                            · {Number(s.dst?.[0]).toFixed(1)}~{Number(s.dst?.[1]).toFixed(1)}
                            {t("초")} · {s.notes}
                            {t("노트")} ·{" "}
                            <span style={{ color: good ? "#86efac" : "#fcd34d" }}>
                              {good ? t("곡에 잘 붙었어요") : t("곡과 조금 어긋나요")}
                            </span>
                          </p>
                        );
                      })}
                  </div>
                )}

                {/* 버튼 — 크게 (사용자: 버튼·요소는 크고 눈에 띄게)
                    🔐 편집 권한이 없으면 **플레이만** 남긴다 (2026-12-11 종호님:
                    "비권한자가 채보 못 건들게 해줘") — 서버도 쓰기 요청은 코드로 막지만
                    UI 에서 먼저 숨긴다. */}
                <div className="grid grid-cols-3 gap-1.5 mt-2.5">
                  <a
                    href={r.play}
                    onClick={() => setReturnTab("making")}
                    className="rounded-xl py-2.5 flex items-center justify-center gap-1 active:scale-95"
                    style={{ background: "rgba(124,140,255,0.20)", border: "1px solid rgba(124,140,255,0.45)" }}
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-indigo-100" />
                    <span className="text-[10.5px] font-bold text-indigo-100">{t("플레이")}</span>
                  </a>
                  {/* ✏️ 편집은 권한 없어도 **항상 노출** — 코드 입력 전에도 에디터를 열어볼 수 있게 (2026-12-12 종호님) */}
                  <a
                    href={r.edit}
                    onClick={() => setReturnTab("making")}
                    className="rounded-xl py-2.5 flex items-center justify-center gap-1 active:scale-95"
                    style={{ background: "rgba(168,85,247,0.20)", border: "1px solid rgba(168,85,247,0.45)" }}
                  >
                    <Pencil className="w-3.5 h-3.5 text-violet-100" />
                    <span className="text-[10.5px] font-bold text-violet-100">{t("편집")}</span>
                  </a>
                  {/* 👍 수요(추천) — 플레이·편집 우측, 배포전 곡도 하루 1회 (2026-12-12 종호님) */}
                  <button
                    onClick={() => likeDemand(r.vid)}
                    className="rounded-xl py-2.5 flex items-center justify-center gap-1 active:scale-95"
                    style={{ background: "rgba(255,196,64,0.16)", border: "1px solid rgba(255,196,64,0.45)" }}
                    title={t("이 곡 수요(추천) — 하루 1회")}
                    data-testid="btn-demand-card"
                  >
                    <span className="text-[12px] leading-none">👍</span>
                    <span className="text-[10.5px] font-bold text-amber-100">{demand[r.vid] ?? 0}</span>
                  </button>
                  {canEdit && (
                    <>
                  <button
                    onClick={() => regen(r.vid, "variant")}
                    className="rounded-xl py-2.5 flex items-center justify-center gap-1 active:scale-95"
                    style={{ background: "rgba(61,220,151,0.18)", border: "1px solid rgba(61,220,151,0.42)" }}
                  >
                    <Wand2 className="w-3.5 h-3.5 text-emerald-100" />
                    <span className="text-[10.5px] font-bold text-emerald-100">{t("다시")}</span>
                  </button>
                  <button
                    onClick={() => remove(r.vid, "deleted")}
                    className="rounded-xl py-2.5 flex items-center justify-center gap-1 active:scale-95"
                    style={{ background: "rgba(255,107,107,0.16)", border: "1px solid rgba(255,107,107,0.42)" }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-200" />
                    <span className="text-[10.5px] font-bold text-rose-200">{t("삭제")}</span>
                  </button>
                    </>
                  )}
                </div>

                {canEdit && (r.km ?? 5) === 5 && (r.status === "pre" || r.status === "live") && (
                  <button
                    onClick={() => keymode7(r)}
                    disabled={!!r.has_7k}
                    data-testid="btn-keymode7"
                    className="w-full mt-1.5 rounded-xl py-2.5 text-[11px] font-black active:scale-[0.99] disabled:opacity-45"
                    style={{
                      background: r.has_7k ? "rgba(255,255,255,0.05)" : "rgba(34,211,238,0.18)",
                      border: `1px solid ${r.has_7k ? "rgba(255,255,255,0.12)" : "rgba(34,211,238,0.50)"}`,
                      color: r.has_7k ? "rgba(255,255,255,0.45)" : "#a5f3fc",
                    }}
                  >
                    {r.has_7k ? t("7키본 있음") : `🎹 ${t("7키 채보 추가")} · ${t("배포전으로")}`}
                  </button>
                )}

                {/* 보조 동작 — 편집 계열(다시 만들기 모드 + 발행 처리) */}
                {canEdit && (
                <div className="grid grid-cols-4 gap-1.5 mt-1.5">
                  <button onClick={() => regen(r.vid, "keymode")} className="rounded-lg py-2 text-[9.5px] text-white/60"
                    style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    {t("키모드")}
                  </button>
                  <button onClick={() => regen(r.vid, "dense")} className="rounded-lg py-2 text-[9.5px] text-white/60"
                    style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    {t("촘촘")}
                  </button>
                  <button onClick={() => regen(r.vid, "easy")} className="rounded-lg py-2 text-[9.5px] text-white/60"
                    style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    {t("편하게")}
                  </button>
                  <button onClick={() => remove(r.vid, "published")} className="rounded-lg py-2 text-[9.5px] text-white/60"
                    style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    {t("발행됨")}
                  </button>
                </div>
                )}

                {/* 🎹 7키 시범운영본 표시 — 원본 영상과 연결해 둔다. */}
                {!!r.src_vid && (
                  <p className="mt-1.5 text-center text-[9.5px] text-cyan-200/80" data-testid="manage-7k-badge">
                    {t("7키 변환본")}
                    {r.src_vid ? ` · ${t("원본")} ${String(r.src_vid).slice(0, 11)}` : ""}
                  </p>
                )}
                {!r.src_vid && (r.km ?? 5) === 7 && (
                  <p className="mt-1.5 text-center text-[9.5px] text-cyan-200/80" data-testid="manage-7k-badge">
                    {t("7키 채보")}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 무한 스크롤 감시선 + 폴백 버튼 */}
      <div ref={sentinel} className="h-1" />
      {hasMore && (
        <button
          onClick={() => fetchPage(rows.length, false)}
          disabled={loading}
          data-testid="manage-more"
          className="w-full rounded-xl py-3 text-[11px] font-bold text-white/70 active:scale-[0.99]"
          style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.10)" }}
        >
          {loading ? t("불러오는 중…") : `${t("더 보기")} (${rows.length}/${total})`}
        </button>
      )}
      {!hasMore && rows.length > 0 && (
        <p className="text-white/25 text-[10px] text-center py-1">
          <Link2 className="w-3 h-3 inline mr-1" />
          {t("끝")} · {total}
        </p>
      )}
    </div>
  );
}
