/**
 * 🔙 돌아갈 탭 기억 (2026-10-30 종호님 요청)
 *
 * 요청: "채보 테스트하고 뒤로가기 누르면 홈으로 가는데, **들어왔던 채널(탭)로** 돌아가게 해줘."
 *
 * 왜 필요한가: 플레이/에디터/리절트의 뒤로가기는 전부 `setMode("menu")` 로 **메뉴를 새로 마운트**한다.
 *   MenuPage 는 `viewMode` 를 useState 초기값 `"home"` 으로 시작하므로, 어느 탭에서 들어왔든
 *   돌아오면 항상 **홈**이 된다(사용자가 겪은 그 증상).
 *
 * 해결: 곡을 **띄우기 직전에 현재 탭을 sessionStorage 에 적어두고**, MenuPage 가 마운트될 때
 *   그 값을 **한 번만 꺼내 쓴다**(take = 읽고 삭제). 세션 저장소라 앱을 완전히 닫으면 사라진다.
 *   ⚠️ 재생은 URL 파라미터 이동(`?json=`)으로도 일어나므로(App.tsx), 그 경로에서도 클릭 시점에
 *      명시적으로 `setReturnTab("making")` 을 호출한다(ManageListView).
 */

const KEY = "kpopin:return_tab";

export function setReturnTab(tab: string): void {
  try {
    sessionStorage.setItem(KEY, tab);
  } catch {
    /* 사파리 프라이빗 모드 등 저장 실패는 무시 (그냥 홈으로 돌아감) */
  }
}

/** 저장된 탭을 읽고 비운다 — 한 번만 쓰이게(뒤로가기 반복 시 홈으로 자연 복귀) */
export function takeReturnTab(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v) sessionStorage.removeItem(KEY);
    return v;
  } catch {
    return null;
  }
}
