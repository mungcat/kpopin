import { useMemo } from "react";
import { EN } from "./dict";
import { type Lang, useLangStore } from "./langStore";

export { type Lang, useLangStore, detectLang } from "./langStore";

export type TFunc = (ko: string, vars?: Record<string, string | number>) => string;

/** 변수 치환 — `{name}` 형태 */
function applyVars(out: string, vars?: Record<string, string | number>): string {
  if (!vars) return out;
  let s = out;
  for (const k of Object.keys(vars)) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}

/** 특정 언어로 번역. 한국어는 원문 그대로(키가 없어도 안전). */
export function translate(lang: Lang, ko: string, vars?: Record<string, string | number>): string {
  const out = lang === "en" ? EN[ko] ?? ko : ko;
  return applyVars(out, vars);
}

const cache = new Map<Lang, TFunc>();
function makeT(lang: Lang): TFunc {
  let fn = cache.get(lang);
  if (!fn) {
    fn = (ko, vars) => translate(lang, ko, vars);
    cache.set(lang, fn);
  }
  return fn;
}

/** 컴포넌트 밖(유틸·스토어·이벤트 핸들러)에서 쓰는 번역 — 현재 언어 기준 */
export function t(ko: string, vars?: Record<string, string | number>): string {
  return translate(useLangStore.getState().lang, ko, vars);
}

/**
 * React 컴포넌트용 번역 훅 — 언어가 바뀌면 리렌더되고, 반환 함수는 언어별로 **안정된 참조**다
 * (useEffect 의존성에 넣어도 무한 루프가 생기지 않는다).
 */
export function useT(): TFunc {
  const lang = useLangStore((s) => s.lang);
  return useMemo(() => makeT(lang), [lang]);
}

/** 현재 언어의 Intl 로케일 (날짜·숫자 포맷용) */
export function currentLocale(): string {
  return useLangStore.getState().lang === "ko" ? "ko-KR" : "en-US";
}

/** 현재 언어 */
export function getLang(): Lang {
  return useLangStore.getState().lang;
}

/** 현재 언어 */
export function useLang(): Lang {
  return useLangStore((s) => s.lang);
}
