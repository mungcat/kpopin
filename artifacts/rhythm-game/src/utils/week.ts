/**
 * 📅 주차 키 (`W<주번호>`) — 일요일 00:00 경계. 서버 `weeklyLikes`/`weeklyPlays` 키와 같은 규칙.
 * (원래 MenuPage 안의 로컬 함수였다 — 플레이리스트 카드에서도 같은 기준이 필요해 2026-11-29 공용으로 이동)
 */
export function getWeekKey(): string {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const sunday = new Date(now);
  sunday.setDate(now.getDate() - dayOfWeek);
  sunday.setHours(0, 0, 0, 0);
  const weekNum = Math.floor(sunday.getTime() / (7 * 24 * 60 * 60 * 1000));
  return `W${weekNum}`;
}
