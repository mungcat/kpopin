import { useGameStore } from "../store/gameStore";
import { useT } from "../i18n";

/**
 * 🐢 **구간 뛰어넘기 패널** (Phase 5, 2026-11-08)
 *
 * 왜: MV 중간(또는 처음)에 **무음/간주 구간**이 있으면 그 구간엔 칠 노트가 없고,
 *     자동채보 싱크도 그 구간을 넘기며 어긋난다.
 *     (종호님: *"뮤비 중간에 쉬는시간있어서 싱크가 후반에 틀어지던데 … 간주점프(스킵) 기능"*)
 *
 * 동작
 *  - GameEngine 이 매 프레임 `inBreak`/`breakEnd` 를 갱신한다(채보 `breaks` 기준).
 *  - 이 패널이 아래에서 올라오고 **구간 뛰어넘기** 버튼이 뜬다. 스킵은 **자동이 아니다**.
 *  - 버튼을 누르면 `requestBreakSkip()` → GameEngine 이 시크 + 시계 재앵커.
 *  - 도착점은 **다음 노트 2초 전**(생성측 `_detect_breaks` 의 `lead`), 즉 노트가 내려오기 전에 여유를 준다.
 *
 * 🎨 디자인 (2026-11-08 종호님 재조정):
 *    *"스킵버튼 아까 너무 좀 밤티나던데… 좀 약간 은은하게 뮤비감상에 방해안되게 반투명 강화하고"*
 *    → 형광 테두리·그라디언트 제거. **아주 옅은 반투명 유리(blur)** + 얇은 흰 테두리 + 낮은 대비로
 *      MV 감상을 방해하지 않게. 높이도 낮춰 화면을 적게 가린다(예전엔 큼직한 판이 MV를 덮었다).
 */
export default function BreakOverlay() {
  const inBreak = useGameStore((s) => s.inBreak);
  const breakEnd = useGameStore((s) => s.breakEnd);
  const currentTime = useGameStore((s) => s.currentTime);
  const requestBreakSkip = useGameStore((s) => s.requestBreakSkip);
  const t = useT();

  const remain = breakEnd != null ? Math.max(0, breakEnd - currentTime) : 0;

  return (
    <div
      className="absolute inset-x-0 bottom-0 z-40 pointer-events-none"
      style={{
        transform: inBreak ? "translateY(0)" : "translateY(115%)",
        transition: "transform 300ms cubic-bezier(.22,1,.36,1), opacity 300ms ease",
        opacity: inBreak ? 1 : 0,
      }}
      aria-hidden={!inBreak}
    >
      <div
        data-testid="break-panel"
        className="mx-3 mb-3 rounded-2xl px-3.5 py-2.5 pointer-events-auto flex items-center gap-3"
        style={{
          // 🫧 은은한 유리 — MV가 비쳐 보이도록 아주 옅게 (예전 0.84 → 0.34)
          background: "rgba(10, 7, 16, 0.34)",
          backdropFilter: "blur(16px) saturate(115%)",
          WebkitBackdropFilter: "blur(16px) saturate(115%)",
          border: "1px solid rgba(255,255,255,0.08)",
          boxShadow: "0 4px 20px rgba(0,0,0,0.18)",
        }}
      >
        <div className="flex-1 min-w-0">
          <p className="text-white/40 text-[10px] font-semibold tracking-wider">
            {t("쉬는 구간")} ·{" "}
            <span className="tabular-nums" data-testid="break-remain">
              {remain.toFixed(1)}s
            </span>
          </p>
          <p className="text-white/50 text-[10px] leading-tight truncate">
            {t("넘기면 노트 나오기 2초 전으로 이동해요")}
          </p>
        </div>

        {/* ⏭ 은은한 버튼 — 크기는 충분하되(터치 44px) 형광·그라디언트 없이 담백하게 */}
        <button
          onClick={requestBreakSkip}
          data-testid="break-skip"
          className="shrink-0 px-4 py-2.5 rounded-xl text-[13px] font-bold text-white/85 transition-colors active:bg-white/20"
          style={{
            background: "rgba(255,255,255,0.10)",
            border: "1px solid rgba(255,255,255,0.14)",
            touchAction: "manipulation",
          }}
        >
          {t("구간 뛰어넘기")}
          <span aria-hidden className="opacity-50 ml-1">⏭</span>
        </button>
      </div>
    </div>
  );
}
