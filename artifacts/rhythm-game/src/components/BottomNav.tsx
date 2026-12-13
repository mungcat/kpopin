import type { ComponentType } from "react";
import { Clock, HandMetal, Home, Music4, Plus, Star, Trophy } from "lucide-react";
import { useT } from "../i18n";

/**
 * 메인 화면 하단 고정 네비 (카카오톡·인스타식 탭바) — 2026-10-24 신설
 *
 * 사용자 확정: **홈 / 플레이리스트 / 랭킹 3탭** · 설정(⚙)·+곡추가·에디터는 상단 헤더 유지.
 * 스크롤과 무관하게 화면 하단에 고정(fixed)이고, iOS 홈 인디케이터를 피하려고
 * `env(safe-area-inset-bottom)` 만큼 아래 여백을 준다.
 *
 * ⚠️ Tailwind v4 에서 `-translate-x-1/2` 는 `translate:` **속성**이라 transform 애니메이션과 겹치면
 *    이중 이동한다(피버 배지에서 겪음) → 좌우 배치는 `left-0 right-0` + 내부 flex 로만 처리한다.
 */

/** 메인 화면에서 전환 가능한 뷰(=탭 + 기존 서브뷰) */
export type MenuView =
  | "home"
  | "playlist"
  | "combo-top"
  | "weekly-top"
  | "latest"
  | "my-charts"
  | "making";

export interface ViewMeta {
  /** 한국어 원문 = i18n 키 */
  label: string;
  /** lucide 아이콘 또는 커스텀 아이콘(♪➕) — className 만 받는다 */
  Icon: ComponentType<{ className?: string }>;
  /** 아이콘 색 클래스(활성 상태) */
  color: string;
  /** 하단 네비 탭으로 노출할지 */
  tab: boolean;
}

export const VIEW_META: Record<MenuView, ViewMeta> = {
  home: { label: "홈", Icon: Home, color: "text-pink-400", tab: true },
  playlist: { label: "플레이리스트", Icon: Star, color: "text-violet-400", tab: true },
  "combo-top": { label: "랭킹", Icon: Trophy, color: "text-yellow-400", tab: true },
  // 🎛️ 2026-10-25 사용자 확정: 상단 '+ 곡 추가' 를 하단 탭으로 승격 (애드송·메이킹·에딩)
  making: { label: "메이킹", Icon: MakingIcon, color: "text-pink-400", tab: true },
  "weekly-top": { label: "주간 랭킹", Icon: Trophy, color: "text-yellow-400", tab: false },
  latest: { label: "최신 채보", Icon: Clock, color: "text-pink-400", tab: false },
  "my-charts": { label: "내가 만든 채보", Icon: HandMetal, color: "text-violet-400", tab: false },
};

/** ♪➕ 메이킹 탭 아이콘 — 음표 위에 작은 플러스 배지 (사용자: "음표하고 플러스 아이콘") */
function MakingIcon({ className }: { className?: string }) {
  return (
    <span className={`relative inline-flex items-center justify-center ${className ?? ""}`}>
      <Music4 className="h-full w-full" />
      <Plus className="absolute -right-1.5 -top-1.5 h-[10px] w-[10px]" strokeWidth={3.5} />
    </span>
  );
}

const TABS = (Object.keys(VIEW_META) as MenuView[]).filter((k) => VIEW_META[k].tab);

export function BottomNav({
  view,
  onChange,
}: {
  view: MenuView;
  onChange: (v: MenuView) => void;
}) {
  const t = useT();
  return (
    <nav
      data-testid="bottom-nav"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/8"
      style={{
        background: "rgba(21,10,30,0.92)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <div className="mx-auto flex max-w-4xl items-stretch">
        {TABS.map((key) => {
          const { label, Icon, color } = VIEW_META[key];
          const active = view === key;
          return (
            <button
              key={key}
              onClick={() => onChange(key)}
              aria-label={t(label)}
              aria-current={active ? "page" : undefined}
              data-testid={`nav-${key}`}
              className={`flex h-14 flex-1 flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? "" : "text-white/40 hover:text-white/70"
              }`}
              style={{ touchAction: "manipulation" }}
            >
              <Icon className={`h-[18px] w-[18px] ${active ? color : ""}`} />
              <span className={`text-[10px] leading-none ${active ? "font-bold text-white" : ""}`}>
                {t(label)}
              </span>
              <span
                className="block h-[2px] w-6 rounded-full"
                style={{ background: active ? "#FF5FA2" : "transparent" }}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
