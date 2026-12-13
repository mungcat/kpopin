import { Instagram, Youtube } from "lucide-react";

/**
 * 🔗 **공식 SNS 링크** — 메인 페이지 4개(홈·플레이리스트·랭킹·메이킹) 우측 상단 (2026-12-09 종호님)
 *
 * · 주소는 **실제 계정에서 확인**한 값(2026-12-09):
 *    - YouTube  `K-pop’in` · `@play-kpopin`  (channels?forHandle 로 확인)
 *    - Instagram `play.kpop.in`              (graph.instagram.com /me username 으로 확인)
 * · 톤: 헤더의 기존 아이콘 버튼과 같게 — 흐린 흰색(`text-white/35`) → 호버 시 또렷하게.
 *   `md` = 홈 헤더(설정 버튼과 같은 36px) · `sm` = 안쪽 페이지 헤더(작게, 테두리 없이).
 */
export const IG_URL = "https://www.instagram.com/play.kpop.in";
export const YT_URL = "https://www.youtube.com/@play-kpopin";

const LINKS = [
  { key: "ig", url: IG_URL, label: "Instagram", Icon: Instagram },
  { key: "yt", url: YT_URL, label: "YouTube", Icon: Youtube },
] as const;

export function SocialLinks({
  size = "sm",
  className = "",
}: {
  size?: "sm" | "md";
  className?: string;
}) {
  const md = size === "md";
  return (
    <div className={`flex items-center ${md ? "gap-2" : "gap-1"} ${className}`} data-testid="social-links">
      {LINKS.map(({ key, url, label, Icon }) => (
        <a
          key={key}
          href={url}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={label}
          data-testid={`social-${key}`}
          data-href={url}
          className={`shrink-0 inline-flex items-center justify-center transition-colors ${
            md
              ? "w-9 h-9 rounded-xl bg-white/5 border border-white/10 text-white/35 hover:text-white hover:bg-white/8"
              : "w-7 h-7 rounded-lg text-white/30 hover:text-white hover:bg-white/8"
          }`}
          style={{ touchAction: "manipulation" }}
        >
          <Icon className={md ? "w-4 h-4" : "w-3.5 h-3.5"} />
        </a>
      ))}
    </div>
  );
}
