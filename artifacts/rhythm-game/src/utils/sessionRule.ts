/**
 * 🚫 **세션 집계 규칙** (2026-12-09 종호님)
 *
 * 세션의 `bestCombo` 는 그대로 **랭킹 등록 값**이 되고(`RankingRegister combo={max(session.bestCombo, maxCombo, combo)}`),
 * `carryCombo` 는 **다음 곡 이월 콤보**가 된다. 그래서 오토플레이·에디터/메이킹 테스트처럼
 * '실제 도전'이 아닌 판을 세션에 넣으면, 부풀린 콤보가 실제 기록·이월로 새어 나간다
 * (실측 신고 2026-12-09: `이준서` 1,841 — 같은 기기 정상 플레이 콤보는 5~142뿐).
 *
 * 기록(`logPlay`)·미션·랭킹 자격은 이미 같은 규칙으로 제외한다 → 규칙을 **한 곳에서 공유**한다.
 *
 * ⚠️ 이 파일은 **의존성이 없는 순수 모듈**이다(단위검증에서 그대로 import 하기 위해 —
 *    `utils/autoNext.ts` 는 `api.ts` 를 통해 `import.meta.env` 를 쓰므로 Node 에서 못 부른다).
 */
export interface SessionRuleInput {
  /** 에디터에서 '테스트 플레이'로 들어온 판인가 */
  editorTest?: boolean;
  /** 메이킹(내 채보 테스트) 출신인가 */
  makingMode?: boolean;
  /** 오토플레이(자동 입력)인가 */
  autoPlay?: boolean;
}

/** 세션 최고 콤보·이월 콤보 집계에 **넣어도 되나** (오토·에디터·메이킹 테스트는 제외) */
export function countsTowardSession(o: SessionRuleInput): boolean {
  return !(o.editorTest || o.makingMode || o.autoPlay);
}
