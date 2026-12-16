/**
 * API 주소/호출 단일 진입점.
 *
 * - 개발(Vite dev, 5173): VITE_API_BASE 미설정 → "/api" (vite proxy가 8080으로 전달)
 * - 베타(단일 포트, 8080): Express가 정적 파일과 /api를 함께 서빙 → "/api" 그대로 동작
 * - 외부 도메인 분리 시: VITE_API_BASE=https://api.example.com/api 로 지정
 */
const RAW_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api";
export const API_BASE = RAW_BASE.replace(/\/+$/, "");

import { useEffect, useState } from "react";
import { getLang, t } from "../i18n";
import { getOrCreateVid } from "./visit";

/** 베타 초대코드 (?code=XXXX 로 접속하면 localStorage에 저장되어 이후 자동 전송) */
const CODE_KEY = "bmstube_beta_code";

export function initBetaCode(): void {
  try {
    const fromUrl = new URL(window.location.href).searchParams.get("code");
    if (fromUrl) localStorage.setItem(CODE_KEY, fromUrl);
  } catch {
    /* noop */
  }
}

export function getBetaCode(): string | null {
  try {
    return localStorage.getItem(CODE_KEY);
  } catch {
    return null;
  }
}

/** 사용자가 UI에서 직접 입력한 초대코드를 저장 (외부 접속 시 ?code= 없이도 발행 가능) */
export function setBetaCode(code: string): void {
  try {
    localStorage.setItem(CODE_KEY, code.trim());
  } catch {
    /* noop */
  }
}

export function clearBetaCode(): void {
  try {
    localStorage.removeItem(CODE_KEY);
  } catch {
    /* noop */
  }
}

/** 로컬(직접 접속)인지 여부 — 외부 접속이면 초대코드 안내를 노출 */
export function isLocalOrigin(): boolean {
  try {
    const h = window.location.hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "";
  } catch {
    return true;
  }
}

/** "bmsbeta-XXXX" 또는 초대 링크 전체를 붙여넣어도 코드만 추출 */
export function normalizeBetaCode(input: string): string {
  const raw = input.trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const q = u.searchParams.get("code");
    if (q) return q.trim();
  } catch {
    /* URL 아님 */
  }
  const m = raw.match(/[?&]code=([^&\s]+)/);
  if (m) return decodeURIComponent(m[1]).trim();
  return raw;
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

/**
 * 발행용 제목 정리 — 서버는 1~80자만 허용한다.
 * 유튜브 제목(해시태그 포함)은 80자를 넘기기 쉬워서, 넘치면 잘라서 보낸다.
 */
export const PUBLISH_TITLE_MAX = 80;

export function sanitizePublishTitle(input: string): string {
  const s = (input ?? "").trim() || "Untitled";
  if (s.length <= PUBLISH_TITLE_MAX) return s;
  return s.slice(0, PUBLISH_TITLE_MAX - 1).trimEnd() + "…";
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  // 📱 익명 기기ID — 좋아요 하루 1회·플레이 판정을 기기 기준으로 하기 위함(서버는 해시만 저장)
  if (!headers.has("x-device-id")) {
    try {
      headers.set("x-device-id", getOrCreateVid());
    } catch {
      /* noop */
    }
  }
  const code = getBetaCode();
  if (code) headers.set("x-beta-code", code);
  // 🌐 서버 에러 문구도 같은 언어로 오게 한다 — 사용자가 설정에서 고른 언어를 명시 전송
  if (!headers.has("Accept-Language")) {
    headers.set("Accept-Language", getLang() === "ko" ? "ko-KR,ko;q=0.9" : "en-US,en;q=0.9");
  }
  return fetch(apiUrl(path), { ...init, headers });
}

/**
 * 🔐 편집 권한(초대코드 등급) 조회 — 2026-12-11 종호님.
 *
 * *"7키버튼이 아무한테나 오픈되있어서 쓰레기 7키채보생성만 생성되고 … 비권한자가 채보 못 건들게 해줘"*
 * → 서버(`GET /api/me`)가 코드 등급을 알려주고, 앱은 그 값으로 편집 UI 를 여닫는다.
 *   `release`(정식 코드) = 편집·발행 · `submit`(제출 코드) = 초안 제출 · `null` = 보기 전용.
 *
 * ⚠️ 네트워크 실패 시 **마지막으로 알던 값을 쓴다**(없으면 열어둔다) — 서버가 잠깐 죽었을 때
 *    종호님(정식 코드)이 에디터에 못 들어가는 쪽이 더 나쁘다고 판단했다. 발행은 서버가 다시 검사한다.
 */
const EDIT_KEY = "kpopin:can_edit";
let editCache: boolean | null = null;
const editSubs = new Set<(v: boolean | null) => void>();

export function getCachedCanEdit(): boolean | null {
  if (editCache !== null) return editCache;
  try {
    const raw = localStorage.getItem(EDIT_KEY);
    editCache ??= raw === null ? null : raw === "1";
  } catch {
    /* noop */
  }
  return editCache;
}

export function canEditNow(): boolean {
  return getCachedCanEdit() !== false;
}

function putCanEdit(v: boolean) {
  editCache = v;
  try {
    localStorage.setItem(EDIT_KEY, v ? "1" : "0");
  } catch {
    /* noop */
  }
  editSubs.forEach((f) => f(v));
}

/** 서버에서 등급을 받아 편집 가능 여부를 갱신(앱 시작 시 1회) */
export async function loadCanEdit(): Promise<boolean> {
  try {
    const res = await apiFetch("/me");
    if (!res.ok) return canEditNow();
    const data = (await res.json()) as { tier?: string | null; canEdit?: boolean };
    const ok = data.canEdit ?? data.tier === "release";
    putCanEdit(!!ok);
    return !!ok;
  } catch {
    return canEditNow();
  }
}

/** 입력한 코드가 유효한지 **저장 없이** 서버에 물어본다 (적용 전 검증용) */
export async function checkBetaCode(code: string): Promise<boolean> {
  try {
    const res = await fetch(apiUrl("/me"), {
      headers: { "x-beta-code": code, "Accept-Language": getLang() === "ko" ? "ko-KR,ko;q=0.9" : "en-US,en;q=0.9" },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { tier?: string | null; canEdit?: boolean };
    return !!(data.canEdit ?? data.tier === "release");
  } catch {
    return false;
  }
}

/** 구독 훅(React) — utils/api.ts 에 React 의존을 늘리지 않도록 최소 구현 */
export function useCanEdit(): boolean | null {
  const [v, setV] = useState<boolean | null>(() => getCachedCanEdit());
  useEffect(() => {
    editSubs.add(setV);
    void loadCanEdit();
    return () => {
      editSubs.delete(setV);
    };
  }, []);
  return v;
}

/** 발행(POST /charts) 실패 응답을 사용자용 문구로 변환 — 조용히 실패하지 않도록 */
export async function describePublishError(res: Response): Promise<string> {
  let detail = "";
  try {
    const body = await res.json();
    if (typeof body?.error === "string") detail = body.error;
  } catch {
    /* 본문 없음 */
  }
  if (res.status === 403) {
    return getBetaCode()
      ? t("초대코드가 올바르지 않아 공개에 실패했어요 — 🔑 버튼에서 코드를 다시 입력해주세요.")
      : t("초대코드가 없어 공개할 수 없어요 — 🔑 버튼에서 코드를 입력하면 바로 다시 시도됩니다.");
  }
  if (res.status === 429) {
    return t("요청이 너무 많아요 — 1분 뒤에 다시 시도해주세요.");
  }
  if (res.status === 400) {
    if (detail.includes("title")) {
      return t("곡 제목이 비었거나 80자를 넘었어요 — 곡 정보 편집에서 제목을 짧게 바꿔주세요.");
    }
    return `${t("서버가 발행을 거부했어요 (HTTP 400)")}${detail ? ` — ${detail}` : ""}`;
  }
  return `${t("공개 실패 (HTTP {status})", { status: res.status })}${detail ? ` — ${detail}` : ""}`;
}
