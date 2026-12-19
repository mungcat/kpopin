/**
 * 📅 주차 키 (`W<주번호>`) — **KST 일요일 00:00 경계**. 서버 `weeklyLikes`/`weeklyPlays` 키와 같은 규칙.
 * (원래 MenuPage 안의 로컬 함수였다 — 플레이리스트 카드에서도 같은 기준이 필요해 2026-11-29 공용으로 이동)
 *
 * ⚠️ 2026-12-20: 기기 로컬 시간으로 계산하면 서버(UTC)와 일요일 00:00~09:00 KST 구간에서
 *    주차 키가 어긋나, 방금 누른 추천이 카드에 0으로 보였다(서버는 옛 주 버킷에 기록,
 *    카드는 새 주 버킷 조회). 기기 시간대와 무관하게 KST로 고정한다. 서버 charts.ts와 동일 식.
 */
export function getWeekKey(nowMs: number = Date.now()): string {
  const kst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const sundayUtc = Date.UTC(
    kst.getUTCFullYear(),
    kst.getUTCMonth(),
    kst.getUTCDate() - kst.getUTCDay(),
  );
  const weekNum = Math.floor(sundayUtc / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}
