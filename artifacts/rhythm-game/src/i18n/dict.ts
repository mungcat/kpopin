/**
 * 🌐 번역 사전 (2026-10 영문화) — 그룹별 파일을 하나로 합친다.
 *
 * ⚠️ **키는 한국어 원문 그대로**다(gettext 방식).
 *  - 한국어는 원문을 그대로 쓰므로 사전에 키가 빠져도 **한국어 화면이 절대 깨지지 않는다**.
 *    (영어에서 누락된 키는 한국어 원문으로 폴백 → 배포 중에도 안전)
 *  - 새 문구 추가: 코드에 `t("한국어 원문")` 을 쓰고 해당 그룹 파일에 `"한국어 원문": "English"` 추가.
 *  - 변수 치환은 `{name}` 형식 — 예: `t("{n}노트", { n: 12 })` → EN "12 notes" / KO "12노트"
 */
import { EN_CORE } from "./dict.core";
import { EN_MODS } from "./dict.mods";
import { EN_EDITOR } from "./dict.editor";

export const EN: Record<string, string> = {
  ...EN_CORE,
  ...EN_MODS,
  ...EN_EDITOR,
};
