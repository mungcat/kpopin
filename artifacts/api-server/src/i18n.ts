/**
 * 🌐 서버 측 최소 i18n (2026-10 영문화)
 *
 * 왜 필요한가: 클라이언트가 영어 UI를 보여주는데 서버가 한국어 에러를 돌려주면(발행 실패 등)
 * 화면이 뒤섞인다. → **Accept-Language** 를 보고 같은 언어로 응답한다.
 * (프런트는 사용자가 설정에서 고른 언어를 Accept-Language 로 명시 전송한다)
 *
 * 기본은 **영어**(글로벌 유저 우선). 첫 번째 언어가 ko* 일 때만 한국어.
 */
import type { Request } from "express";

export type Lang = "en" | "ko";

export function pickLang(req: Pick<Request, "headers">): Lang {
  const al = String(req.headers["accept-language"] || "").toLowerCase();
  if (!al) return "en";
  const first = al.split(",")[0]?.trim() || "";
  return first.startsWith("ko") ? "ko" : "en";
}

/** 한국어/영어 문구 선택 */
export function msg(lang: Lang, ko: string, en: string): string {
  return lang === "ko" ? ko : en;
}
