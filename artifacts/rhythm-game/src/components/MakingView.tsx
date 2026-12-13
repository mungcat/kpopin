import { useState } from "react";
import { Link2, Music4, Plus } from "lucide-react";
import { useT } from "../i18n";
import { ManageListView } from "./ManageListView";

/**
 * 🎛️ 메이킹 탭 (2026-10-25 사용자 확정)
 *
 * 사용자 요청: "에디터 메뉴를 우측상단 + 아이콘에서 하단 메인 메뉴로 옮기고
 *  (음표+플러스 아이콘으로) 에드송·메이킹·에딩 3개로 정리하자"
 * 확정된 2동선 (2026-10-30 종호님: "에딩(마이차트) 부분 지워줘 — 아래 채보 리스트가 너무 밑으로 밀린다"):
 *   ① 애드송 — 유튜브 링크를 붙여 곡 추가(자동채보 → 바로 플레이)
 *   ② 메이킹 — 새 채보 만들기(에디터 진입)
 *   (기존 ③ 에딩 = 내 채보 고치기 로컬 목록 → 삭제. 서버 채보 편집은 아래 🗂️ 채보 리스트의 ✏️편집 버튼으로 일원화)
 *
 * UI 취향(사용자): 섹션 제목 바로 아래 **풀폭·고대비 그라디언트 바**. 작은 회색 칩 금지.
 */

const BAR_STYLE = {
  touchAction: "manipulation" as const,
  background: "linear-gradient(135deg, rgba(255,95,162,0.22), rgba(168,85,247,0.22))",
  border: "1px solid rgba(255,95,162,0.4)",
};

export function MakingView({
  onAddSong,
  onMakeNew,
}: {
  onAddSong: (url: string) => void;
  onMakeNew: () => void;
}) {
  const t = useT();
  const [url, setUrl] = useState("");

  return (
    <div className="flex flex-col gap-3" data-testid="making-view">
      <p className="text-white/40 text-[11px] leading-relaxed">
        {t("유튜브 링크로 곡을 넣거나, 직접 채보를 만들고 고칠 수 있어요")}
      </p>

      {/* ① 애드송 — 링크로 곡 추가 */}
      <div className="rounded-2xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <div className="flex items-center gap-2 mb-2">
          <Link2 className="w-4 h-4 text-pink-300" />
          <p className="text-white text-xs font-black">{t("애드송")}</p>
          <span className="text-white/35 text-[10px]">{t("유튜브 링크로 곡 추가")}</span>
        </div>
        <div className="flex gap-2">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && url.trim()) onAddSong(url.trim());
            }}
            placeholder="https://youtu.be/..."
            inputMode="url"
            autoComplete="off"
            data-testid="making-url-input"
            className="flex-1 min-w-0 rounded-xl px-3 py-2.5 text-[12px] text-white placeholder-white/25 outline-none"
            style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)" }}
          />
          <button
            onClick={() => url.trim() && onAddSong(url.trim())}
            data-testid="making-add-song"
            aria-label={t("곡 추가")}
            className="w-12 shrink-0 rounded-xl flex items-center justify-center active:scale-95 transition-transform"
            style={BAR_STYLE}
          >
            <Plus className="w-5 h-5 text-pink-100" />
          </button>
        </div>
      </div>

      {/* ② 메이킹 — 새 채보 만들기 */}
      <button
        onClick={onMakeNew}
        data-testid="making-new-chart"
        className="w-full flex items-center gap-3 rounded-2xl px-4 py-4 active:scale-[0.99] transition-transform"
        style={BAR_STYLE}
      >
        <Music4 className="w-5 h-5 text-pink-100 shrink-0" />
        <span className="flex-1 text-left">
          <span className="block text-white text-[13px] font-black">{t("메이킹")}</span>
          <span className="block text-white/45 text-[10px]">{t("새 채보 만들기 (에디터)")}</span>
        </span>
        <span className="text-white/40 text-lg">›</span>
      </button>

      {/* ④ 🗂️ 채보 리스트 — 예전에 만든 리스트업: 검색·편집·삭제·배포 상태 (2026-10-30) */}
      <ManageListView />
    </div>
  );
}
