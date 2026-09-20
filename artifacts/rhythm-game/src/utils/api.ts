/**
 * API 주소/호출 단일 진입점.
 *
 * - 개발(Vite dev, 5173): VITE_API_BASE 미설정 → "/api" (vite proxy가 8080으로 전달)
 * - 베타(단일 포트, 8080): Express가 정적 파일과 /api를 함께 서빙 → "/api" 그대로 동작
 * - 외부 도메인 분리 시: VITE_API_BASE=https://api.example.com/api 로 지정
 */
const RAW_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api";
export const API_BASE = RAW_BASE.replace(/\/+$/, "");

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

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const code = getBetaCode();
  if (code) headers.set("x-beta-code", code);
  return fetch(apiUrl(path), { ...init, headers });
}
