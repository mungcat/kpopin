/**
 * 익명 방문 핑 — DAU(일간 활성 사용자) 집계 + 유입경로 귀속 전용.
 *
 * - 브라우저에 랜덤 ID를 만들어 localStorage에 보관하고, 그 ID를 서버로 보낸다.
 * - 서버는 ID를 해시해서 (날짜, 해시) 한 행만 저장 → 개인정보·IP 저장 없음.
 * - 하루에 한 번만 전송한다.
 * - 🆕 2026-12-05 **유입경로(ref)** 함께 전송 — "어제 600명이 어디서 왔나"를 알기 위한 장치.
 *   `?ref=yt` · `?utm_source=ig` · `?source=hn` · `?s=itch` 를 읽는다.
 *   · URL 에 있으면 **그날의 도착 경로**로 기록(= 오늘의 유입을 본다)
 *   · URL 에 없고 검색엔진에서 왔으면(document.referrer) 그 검색엔진으로 기록
 *   · 없으면 **이 브라우저가 처음 본 경로**를 유지(재방문자의 원래 출처 보존)
 *   · 둘 다 없으면 `direct`
 */
const VID_KEY = "bmstube_vid";
const DAY_KEY = "bmstube_vid_day";
const REF_KEY = "bmstube_ref";

/** 유입경로 별칭 → 표준 태그 (같은 채널을 여러 표기로 넣어도 한 줄로 모은다) */
const REF_ALIASES: Record<string, string> = {
  yt: "yt", youtube: "yt", short: "yt", shorts: "yt", ytshorts: "yt",
  ig: "ig", insta: "ig", instagram: "ig", reel: "ig", reels: "ig",
  tt: "tt", tiktok: "tt",
  itch: "itch", itchio: "itch", itch_io: "itch",
  hn: "hn", hackernews: "hn", showhn: "hn",
  reddit: "reddit", rd: "reddit",
  dc: "dc", dcinside: "dc", gall: "dc",
  discord: "discord",
  x: "x", twitter: "x",
  qr: "qr",
};

/** KST(UTC+9) 기준 오늘 날짜 */
function kstToday(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function makeId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* noop */
  }
  return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/** URL 쿼리에서 유입경로를 읽는다. 없으면 null */
function readRefFromUrl(): string | null {
  try {
    const p = new URLSearchParams(window.location.search);
    const raw = (p.get("ref") ?? p.get("utm_source") ?? p.get("source") ?? p.get("s") ?? "")
      .trim()
      .toLowerCase();
    if (!raw) return null;
    const key = raw.replace(/[^a-z0-9_-]+/g, "_").slice(0, 32);
    return REF_ALIASES[key] ?? key;
  } catch {
    return null;
  }
}

/**
 * 🔎 검색엔진 referrer → 유입경로 태그 (2026-12-18)
 * 구글 검색으로 홈/곡 페이지에 들어오면 ref 파라미터가 없어 직접 유입으로 잡혔다.
 * 곡 페이지 서버(songPage.ts)와 같은 규칙으로 판정한다.
 */
function readRefFromReferrer(): string | null {
  try {
    if (!document.referrer) return null;
    const host = new URL(document.referrer).hostname.toLowerCase();
    if (/(^|\.)google\.[a-z.]+$/.test(host)) return "google";
    if (host === "bing.com" || host.endsWith(".bing.com")) return "bing";
    if (host === "duckduckgo.com" || host.endsWith(".duckduckgo.com"))
      return "duckduckgo";
    if (host === "search.naver.com") return "naver";
    if (/^search\.yahoo\.[a-z.]+$/.test(host)) return "yahoo";
  } catch {
    /* referrer 파싱 불가 — 직접 유입 */
  }
  return null;
}

/** 그날의 유입경로 — URL 에 있으면 그것, 검색엔진에서 왔으면 그것, 없으면 처음 저장된 값, 없으면 direct */
function currentRef(): string {
  const fromUrl = readRefFromUrl() ?? readRefFromReferrer();
  try {
    if (fromUrl) {
      localStorage.setItem(REF_KEY, fromUrl);
      return fromUrl;
    }
    return localStorage.getItem(REF_KEY) ?? "direct";
  } catch {
    return fromUrl ?? "direct";
  }
}

/**
 * 익명 기기ID — 없으면 만들어 저장한다.
 * DAU 핑과 **콤보 랭킹 제출**이 같은 값을 쓴다(서버는 해시만 저장).
 */
export function getOrCreateVid(): string {
  try {
    let vid = localStorage.getItem(VID_KEY);
    if (!vid) {
      vid = makeId();
      localStorage.setItem(VID_KEY, vid);
    }
    return vid;
  } catch {
    return makeId();
  }
}

export function pingVisit(): void {
  try {
    const day = kstToday();
    if (localStorage.getItem(DAY_KEY) === day) return; // 오늘은 이미 보냄
    const vid = getOrCreateVid();
    const ref = currentRef();
    fetch("/api/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vid, ref }),
    })
      .then((r) => {
        if (r.ok) localStorage.setItem(DAY_KEY, day);
      })
      .catch(() => {
        /* 집계 실패는 조용히 무시(서비스에는 영향 없음) */
      });
  } catch {
    /* localStorage 불가 환경 무시 */
  }
}
