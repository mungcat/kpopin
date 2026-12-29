import { useEffect, useRef, useState } from "react";
import { useGameStore } from "./store/gameStore";
import MenuPage from "./pages/MenuPage";
import GamePage from "./pages/GamePage";
import EditorPage from "./pages/EditorPage";
import ResultPage from "./pages/ResultPage";
import { parseShareParam, fetchChartFromUrl, type ParsedShareChart } from "./utils/chartLibrary";
import { chartToJson, parseChartData } from "./utils/chart";
import { saveChartJson, loadChartJson, saveEditSource, markEditResumed, editDraftKey, editStateId } from "./utils/storage";
import { setReturnTab } from "./utils/returnTab";
import * as playOriginStore from "./utils/playOrigin";
import { t } from "./i18n";

function LoadingOverlay({ message }: { message: string }) {
  return (
    <div className="fixed inset-0 z-[9999] bg-[#150a1e] flex flex-col items-center justify-center gap-5">
      <div
        className="w-14 h-14 rounded-2xl flex items-center justify-center"
        style={{ background: "linear-gradient(135deg, #ff5fa222, #a855f722)", border: "1px solid rgba(255,95,162,0.25)" }}
      >
        <svg viewBox="0 0 24 24" className="w-7 h-7 text-pink-400 animate-pulse" fill="currentColor">
          <path d="M12 3a9 9 0 100 18A9 9 0 0012 3zm0 2a7 7 0 110 14A7 7 0 0112 5zm-1 3v5l4 2.5-.75 1.3L10 14V8h1z" />
        </svg>
      </div>
      <div className="text-center">
        <h1
          className="kp-wordmark text-3xl animate-pulse"
          style={{ animationDuration: "1.2s" }}
        >
          K-pop'in
        </h1>
        <p className="text-white/30 text-xs tracking-widest mt-1 animate-pulse" style={{ animationDuration: "1.2s" }}>
          {message}
        </p>
        <p className="text-white/20 text-[10px] tracking-widest mt-2">
          Tap the rhythm, feel the K-pop.
        </p>
      </div>
      <div className="flex gap-1.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="w-1.5 h-1.5 rounded-full bg-pink-400/60"
            style={{
              animation: "bounce 1s ease-in-out infinite",
              animationDelay: `${i * 0.15}s`,
            }}
          />
        ))}
      </div>
      <style>{`
        @keyframes bounce {
          0%, 100% { transform: translateY(0); opacity: 0.4; }
          50% { transform: translateY(-6px); opacity: 1; }
        }
      `}</style>
    </div>
  );
}

/**
 * 🔖 빌드 식별자 — **지금 실제로 로드된 번들 파일의 해시**를 읽어온다.
 *
 * 왜: 베타 배포 후 "업데이트가 반영됐나?"를 눈으로 확인할 방법이 없었다(2026-10 사용자 문의
 * "몇 번 새로고침해도 반영 안 된 것 같다"). 화면 구석에 로드된 번들 해시를 띄워 두면
 * 캐시된 옛 번들일 때 배포본과 해시가 다르게 보여 즉시 구분된다.
 * (vite 는 내용 해시로 파일명을 만들므로 이 값이 곧 빌드 판본이다. 개발 모드는 "dev")
 */
function buildTag(): string {
  const src = Array.from(document.scripts)
    .map((s) => s.src)
    .find((s) => s.includes("/assets/index-") && s.endsWith(".js"));
  const m = src?.match(/index-([\w-]+)\.js/);
  return m ? m[1] : "dev";
}

/**
 * 🔄 새 배포 감지 — 서버의 `index.html` 이 참조하는 번들 해시가 **지금 로드된 것과 다르면** true.
 *
 * 왜: 베타에서 "새로고침해도 예전 화면이 보인다"는 혼란이 반복됐다(2026-10 사용자 문의).
 *   브라우저가 옛 index.html(또는 페이지 자체)을 캐시에 물고 있으면 새 번들이 영영 안 뜬다.
 *   → `index.html` 을 **no-store 로 직접 받아** 해시를 비교하고, 다르면 새로고침 버튼을 띄운다.
 *   확인 시점: 앱 시작 · 탭 복귀(visibilitychange) · 60초마다.
 *   (개발 모드는 index.html 이 /assets/index-*.js 를 참조하지 않으므로 배너가 뜨지 않는다)
 */
function useUpdateAvailable(): boolean {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const current = buildTag();
    if (current === "dev") return;
    let stopped = false;
    const check = async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL || "/"}index.html?ts=${Date.now()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const html = await res.text();
        const m = html.match(/assets\/index-([\w-]+)\.js/);
        if (!stopped && m && m[1] !== current) setStale(true);
      } catch {
        /* 오프라인/네트워크 오류 — 조용히 무시 */
      }
    };
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, 60_000);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);
  return stale;
}

export default function App() {
  const updateAvailable = useUpdateAvailable();
  const {
    mode,
    setMode,
    setChart,
    setVideoId,
    setVideoTitle,
    setChartMeta,
    setBpm,
    setStartOffset,
    setKeyMode,
    setBreaks,        // 🐢 Phase 5 — 간주(브레이킹) 구간
    setTransplantRange,   // ♻️ 이식 구간(에디터 '🔁 이식' 자동 선택용)
    setEditorMode,
    playOrigin,
    setPlayOrigin,
  } = useGameStore();

  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState(t("채보 불러오는 중..."));

  // edit=true → 자동채보를 '매뉴얼 터치업'용으로 에디터에 바로 로드(초안 저장 후 에디터 모드)
  function applyChart(parsed: ParsedShareChart, edit = false) {
    if (parsed.videoId) {
      setVideoId(parsed.videoId);
      setVideoTitle(parsed.title || null);
    } else {
      setVideoId(null);
      setVideoTitle(parsed.title || null);
    }
    // 🏷️ 채보 파일의 정리된 곡명/아티스트를 실어 보낸다 — 에디터 자동 채움이 원제목 파싱보다 우선한다
    setChartMeta({ videoId: parsed.videoId ?? null, title: parsed.title || "", artist: parsed.artist || "" });
    setBpm(parsed.bpm);
    setStartOffset(parsed.startOffset);
    setChart(parsed.notes);
    setBreaks(parsed.breaks || []);   // 🐢 Phase 5 — 채보의 간주 구간(없으면 빈 배열)
    setTransplantRange(parsed.transplantRange ?? null);   // ♻️ 이식 구간(없으면 null)
    if (parsed.keyMode) setKeyMode(parsed.keyMode);
    if (edit && parsed.videoId) {
      // 에디터가 키모드별 초안을 읽어 노트·BPM·오프셋을 채운다 (같은 영상의 5K/7K 분리)
      const draftKey = editDraftKey(parsed.videoId, parsed.keyMode);
      const stateId = editStateId(parsed.videoId, parsed.keyMode);
      const incoming = chartToJson(parsed.notes, parsed.startOffset, parsed.bpm, parsed.keyMode);
      // 🔒 편집본 보존(2026-10-25 사용자 제보 "뒤로 갔다가 링크 다시 열면 편집한 게 날아간다"):
      //   같은 곡의 편집본이 이미 있으면 원본으로 **덮어쓰지 않는다** → 이어서 편집 가능.
      //   ('원본으로 초기화'를 누를 때 쓸 원본은 따로 저장해 둔다.)
      //   ※ 링크가 어떤 이유로든 실패해도 **반드시 편집 화면으로 들어가야** 하므로 방어적으로 처리.
      try {
        const existing = loadChartJson(draftKey);
        const existingParsed = existing ? parseChartData(existing) : null;
        const keepExisting = !!existingParsed && existingParsed.keyMode === parsed.keyMode && existingParsed.notes.length > 0 && existing !== incoming;
        saveEditSource(stateId, incoming);
        if (keepExisting) markEditResumed(stateId);
        else saveChartJson(draftKey, incoming);
      } catch (e) {
        console.warn("[kpopin:edit] 편집본 보존 실패 → 원본으로 진행", e);
        try {
          saveChartJson(draftKey, incoming);
        } catch {}
      }
      setEditorMode("edit");   // 매뉴얼 터치업: 바로 편집 모드로
      setMode("editor");
    } else {
      setMode("playing");
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jsonParam = params.get("json");
    const chartParam = params.get("chart");
    const vParam = params.get("v");
    const editMode = params.get("edit") === "1" || params.get("mode") === "editor";
    // 🎛️ 메이킹 탭의 '플레이/편집' 링크가 실어 보내는 표시 (2026-11-07)
    const originParam = params.get("origin");
    const mvid = params.get("mvid");
    const medit = params.get("medit");

    const clearUrl = () => {
      const url = new URL(window.location.href);
      url.search = "";
      window.history.replaceState({}, "", url.toString());
    };

    /**
     * 🎛️ 메이킹 출신 플레이면 리절트를 '메이킹 전용 결과'로 바꾼다 + 뒤로가기가 메이킹 탭으로 오게 한다.
     *   (편집 링크로 들어온 경우는 대상 아님 — 에디터에는 이미 '편집' 화면이 있다)
     */
    const markMakingOrigin = () => {
      if (editMode || originParam !== "making" || !mvid) {
        // 🚫 **메이킹 출신이 아닌 진입** → 남아 있는 메이킹 표시를 지운다 (2026-11-08 종호님 제보)
        //    "메이킹 이외의 구간에서 실행한 인게임은 전부 홈하고 동일하기 나와야지?"
        //    sessionStorage 는 30분 살아남아서, 메이킹 테스트 후 공유/플레이리스트 링크로 들어오면
        //    메이킹 전용 리절트가 잘못 떴다.
        playOriginStore.clearPlayOrigin();
        setPlayOrigin(null);
        return;
      }
      const stored = playOriginStore.setPlayOrigin({
        vid: mvid,
        edit: medit ? decodeURIComponent(medit) : undefined,
      });
      setPlayOrigin(stored);
      setReturnTab("making"); // 새로고침·뒤로가기로 앱이 다시 떠도 메이킹 탭으로
    };

    if (jsonParam) {
      setLoadingMsg(t("외부 채보 파일 불러오는 중..."));
      setLoading(true);
      fetchChartFromUrl(jsonParam)
        .then((parsed) => {
          setLoading(false);
          if (!parsed || parsed.notes.length === 0) return;
          markMakingOrigin();
          applyChart(parsed, editMode);
          clearUrl();
        })
        .catch(() => setLoading(false));
      return;
    }

    if (chartParam) {
      setLoadingMsg(t("채보 데이터 파싱 중..."));
      setLoading(true);
      setTimeout(() => {
        const parsed = parseShareParam(chartParam);
        setLoading(false);
        if (!parsed || parsed.notes.length === 0) return;
        if (vParam) parsed.videoId = vParam;
        markMakingOrigin();
        applyChart(parsed, editMode);
        clearUrl();
      }, 100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 🔙 메이킹 출신 플레이에서 뒤로가기 → 홈이 아니라 **메이킹 탭**으로 (2026-11-07 종호님 요청).
   *   왜 pushState 가 필요한가: 앱은 채보 로드 후 `replaceState` 로 주소를 비우기 때문에
   *   뒤로가기가 "같은 주소"로 가서 아무 일도 안 일어난다 → 게임 진입 시 히스토리를 한 칸 쌓아
   *   뒤로가기가 **우리 핸들러로** 들어오게 만든다.
   *   ⚠️ 이 히스토리 조작은 **메이킹 출신 플레이일 때만** 한다(다른 동선의 뒤로가기 동작 불변).
   */
  const pushedRef = useRef(false);
  useEffect(() => {
    if (!playOrigin) {
      pushedRef.current = false;
      return;
    }
    if (!pushedRef.current) {
      window.history.pushState({ kpopinMaking: 1 }, "");
      pushedRef.current = true;
    }
  }, [playOrigin]);

  useEffect(() => {
    if (!playOrigin) return;
    const onPop = () => {
      const s = useGameStore.getState();
      playOriginStore.clearPlayOrigin();
      s.setPlayOrigin(null);
      s.resetGame();
      setReturnTab("making");
      s.setMode("menu");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [playOrigin]);

  if (loading) {
    return <LoadingOverlay message={loadingMsg} />;
  }

  return (
    <div className="dark flex justify-center w-full min-h-[100dvh] bg-[#150a1e]">
      {/* 🔄 새 배포 감지 배너 — 탭하면 캐시를 우회해 새 버전을 받는다(플레이 중엔 숨김) */}
      {updateAvailable && mode !== "playing" && (
        <button
          onClick={() => window.location.replace(`${window.location.pathname}?v=${Date.now()}`)}
          className="fixed top-0 left-0 right-0 z-[9999] py-2 text-center text-xs font-bold text-white"
          style={{ background: "linear-gradient(90deg, #ff5fa2, #a855f7)" }}
          data-testid="update-banner"
        >
          🔄 새 버전이 있어요 — 여기를 탭해서 새로고침
        </button>
      )}
      {/* 🔖 빌드 식별자 — 플레이 화면에서는 노트에 방해되지 않게 숨긴다.
          모바일에서 눈에 띄도록 화면 **하단 가운데**에 둔다(2026-10: 구석에 뒀더니 못 찾음). */}
      {mode !== "playing" && (
        <div
          className="fixed left-0 right-0 z-[9998] flex justify-center pointer-events-none select-none"
          style={{
            // ⚠️ 메뉴 화면에는 **하단 고정 네비**가 있어서 겹친다(2026-10-24 사용자 지적) → 네비 위로 띄운다
            bottom: mode === "menu" ? "calc(64px + env(safe-area-inset-bottom, 0px))" : "4px",
          }}
          data-testid="build-tag"
          title="지금 로드된 번들 해시 (배포본과 다르면 캐시된 옛 버전)"
        >
          <span className="text-[10px] tracking-wider text-white/50 px-2 py-0.5 rounded-full bg-black/25">
            build {buildTag()}
          </span>
        </div>
      )}
      {/*
        ⚠️ `sm:max-w-[480px]` 는 **폰 프레임(앱 셸)** 용이다. 그런데 720x1280 숏폼 녹화 뷰포트가
        딱 `sm`(640~1023px) 구간이라 **게임 화면이 480px로 캡** → 업로드 영상에 양옆 120px씩 여백이 생겼다
        (2026-10 사용자 신고 "인스타/유튜브 숏폼에 꽉 안 차고 여백이 있다").
        → **플레이·리절트는 전체 폭**(녹화본이 프레임을 꽉 채운다), 메뉴·에디터는 기존 폰 프레임 유지.
      */}
      <div
        className={`relative w-full h-full ${
          mode === "playing" || mode === "result"
            ? // ⚠️ 숏폼 녹화 뷰포트(720x1280)가 sm 구간이라 480 캡에 걸려 양옆 여백이 생겼다 → 캡 해제.
              //    단, **진짜 데스크톱(lg=1024px~)에서는** 폰과 같은 한 줄기(560px)로 묶어 늘어짐을 막는다.
              "max-w-none lg:max-w-[560px]"
            : "sm:max-w-[480px] lg:max-w-none"
        }`}
      >
        {mode === "menu" && <MenuPage />}
        {/*
          🚀 2026-11-18 (종호님 신고: "다음곡 로딩할때 셔플하면 너무 오래걸린다"):
          결과 화면에서도 게임 화면을 **언마운트하지 않는다**. 언마운트하면 유튜브 iframe 이 사라져
          다음 곡마다 플레이어를 처음부터 부팅한다(1~3초). `invisible`(visibility:hidden) 로 숨기면
          레이아웃·캔버스 크기가 그대로 유지돼 복귀가 안전하고, 플레이어는 `cueVideoById` 로 곡만 갈아끼운다.
        */}
        {(mode === "playing" || mode === "result") && (
          <div
            className={`w-full h-full ${
              mode === "playing" ? "" : "invisible pointer-events-none absolute inset-0"
            }`}
            aria-hidden={mode !== "playing"}
          >
            <GamePage />
          </div>
        )}
        {mode === "editor" && <EditorPage />}
        {mode === "result" && <ResultPage />}
      </div>
    </div>
  );
}
