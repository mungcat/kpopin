/**
 * 🎛️ 메이킹 출신 플레이 표시 (2026-11-07 종호님 요청)
 *
 * 요청: "메이킹 탭에서 테스트 눌러 플레이 들어가면 리절트 대신 **메이킹으로 / 편집하기 / 바로 발행 / 삭제**
 *        가 있는 별도 결과로 나오면 좋겠고, 뒤로가기 눌렀을 때도 메이킹으로 나오게."
 *
 * 왜 sessionStorage 인가:
 *   메이킹 목록의 '플레이' 는 `<a href="?json=/pub/autochart/<vid>.json">` **전체 페이지 이동**이라
 *   (앱이 리로드됨) React 메모리 상태가 날아간다. 그래서 "이 플레이가 메이킹에서 시작됐다" 는 사실과
 *   대상 vid(편집·발행·삭제에 쓸 스토어 키)를 **세션 저장소**에 남긴다. 탭을 닫으면 사라진다.
 *
 * ⚠️ 소비 방식: `getPlayOrigin()` 은 **읽어도 지우지 않는다**(리절트 → 다시하기 → 뒤로가기 등
 *    같은 세션 안에서 여러 번 필요). 정리는 `clearPlayOrigin()` 을 명시적으로 호출할 때만 한다
 *    (메이킹으로 복귀 / 홈 복귀 / 만료 30분).
 */
export interface PlayOriginInfo {
  /** 스토어 키(= /api/manage/remove·편집 URL 에 쓰는 vid). 예: `dQw4w9WgXcQ` 또는 `<vid>__7k` */
  vid: string;
  /** 상대 경로 — 편집 화면으로 바로 갈 때 사용 (`?json=...&edit=1`) */
  edit?: string;
  play?: string;
  at: number;
}

const KEY = "kpopin:play_origin";
/** 안전 만료 — 세션에 남은 값이 다음 날까지 살아 있으면 안 된다 */
const MAX_AGE_MS = 30 * 60 * 1000;

export function setPlayOrigin(info: Omit<PlayOriginInfo, "at">): PlayOriginInfo {
  const full: PlayOriginInfo = { ...info, at: Date.now() };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(full));
  } catch {
    /* 사파리 프라이빗 모드 등 — 기능만 조용히 비활성화 */
  }
  return full;
}

export function getPlayOrigin(): PlayOriginInfo | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as PlayOriginInfo;
    if (!v?.vid || !Number.isFinite(v.at)) return null;
    if (Date.now() - v.at > MAX_AGE_MS) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return v;
  } catch {
    return null;
  }
}

export function clearPlayOrigin(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
