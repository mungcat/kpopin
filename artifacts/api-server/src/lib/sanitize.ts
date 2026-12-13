/**
 * 닉네임·코멘트 위생 처리 (**서버 최종 적용** — 2026-10-24 사용자 확정: "금칙어 링크차단 넣자")
 *
 * - 제어문자·개행 → 공백, 연속 공백 축소
 * - **링크/도메인 제거**: http(s)://, www., t.me/, 단축도메인, 흔한 TLD(.com/.kr/…)
 * - **금칙어 마스킹**: 단어 토큰에 금칙어가 포함되면 `***` 로 치환(문장은 유지)
 * - 최대 길이로 절단
 *
 * ⚠️ 클라이언트에서도 같은 규칙을 흉내 낼 수 있지만 **신뢰 경계는 서버**다(이 함수가 최종).
 */
const LINK_RE =
  /(https?:\/\/\S+|www\.\S+|\S+\.(?:com|net|org|kr|io|me|tv|gg|xyz|co|link|shop|app|dev)(?:\/\S*)?|t\.me\/\S*|bit\.ly\/\S*|youtu\.be\/\S*|discord\.gg\/\S*)/gi;

const BAD_WORDS = [
  // 한국어
  "씨발", "시발", "씨팔", "ㅅㅂ", "ㅆㅂ", "병신", "ㅂㅅ", "좆", "좇", "새끼",
  "지랄", "개같", "창녀", "걸레", "니애미", "니엄마",
  // 영어
  "fuck", "fck", "fuk", "shit", "bitch", "asshole", "bastard", "dick",
  "pussy", "retard", "nigger", "faggot",
];

export function sanitizeText(raw: unknown, maxLen: number): string {
  let s = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";

  s = s.replace(LINK_RE, " ").replace(/\s+/g, " ").trim();

  s = s
    .split(" ")
    .map((tok) => {
      const low = tok.toLowerCase();
      const hit = BAD_WORDS.some((w) => low.includes(w));
      return hit ? "*".repeat(Math.max(3, Math.min(8, tok.length))) : tok;
    })
    .join(" ");

  return s.slice(0, maxLen).trim();
}
