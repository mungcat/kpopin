import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Lang = "en" | "ko";

/**
 * 🌐 기본 언어 자동 감지 (2026-10 영문화)
 * - 브라우저 언어가 한국어(ko*)면 한국어, 그 외는 **영어 기본**(글로벌 유저 우선).
 * - 한 번 사용자가 설정에서 고르면 localStorage(`bmstube_lang`)에 저장돼 그 선택이 우선한다.
 */
export function detectLang(): Lang {
  try {
    if (typeof navigator === "undefined") return "en";
    const nav = (navigator.language || "").toLowerCase();
    const all = (navigator.languages || []).map((l) => String(l).toLowerCase());
    if (all.length === 0) all.push(nav);
    const isKo = all.some((l) => l === "ko" || l.startsWith("ko-"));
    return isKo ? "ko" : "en";
  } catch {
    return "en";
  }
}

interface LangState {
  lang: Lang;
  setLang: (l: Lang) => void;
}

export const useLangStore = create<LangState>()(
  persist(
    (set) => ({
      lang: detectLang(),
      setLang: (l) => set({ lang: l === "ko" ? "ko" : "en" }),
    }),
    { name: "bmstube_lang" },
  ),
);

/** `<html lang>` 속성을 언어와 동기화(스크린리더·브라우저 번역 제안 정확도) */
export function syncDocumentLang(lang: Lang) {
  try {
    document.documentElement.lang = lang;
  } catch {
    /* noop */
  }
}
syncDocumentLang(useLangStore.getState().lang);
useLangStore.subscribe((s) => syncDocumentLang(s.lang));
