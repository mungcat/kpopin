import { useEffect } from "react";

/**
 * 🗨️ 공용 확인 팝업 — 예/아니오 두 버튼.
 *
 * 2026-11-21 종호님 리뉴얼로 신설:
 *  · 즐겨찾기 해제("즐겨찾기를 해제할까요?") · 추천 하루 1회 초과 안내에 쓴다.
 *  · 버튼은 **크게**(종호님 UI 선호) — 좁은 화면에서 누르기 쉽게 한다.
 *  · 라벨은 호출부에서 **번역해서** 넘긴다(이 컴포넌트는 t() 를 모른다).
 */
export function ConfirmDialog({
  open,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  testId = "confirm-dialog",
}: {
  open: boolean;
  message: string;
  confirmLabel: string;
  /** 생략하면 확인 버튼 하나짜리 안내 팝업이 된다 */
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  testId?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-6"
      style={{ background: "rgba(8,4,14,0.74)" }}
      onClick={onCancel}
      data-testid={testId}
    >
      <div
        className="w-full max-w-[300px] rounded-2xl p-4"
        style={{
          background: "#150A1E",
          border: "1px solid rgba(255,95,162,0.30)",
          boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-white/90 text-sm font-bold text-center leading-relaxed whitespace-pre-line">
          {message}
        </p>
        <div className="flex gap-2 mt-4">
          {cancelLabel && (
            <button
              onClick={onCancel}
              data-testid={`${testId}-cancel`}
              className="flex-1 py-3 rounded-xl font-bold text-sm transition-all"
              style={{
                touchAction: "manipulation",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: "rgba(255,255,255,0.75)",
              }}
            >
              {cancelLabel}
            </button>
          )}
          <button
            onClick={onConfirm}
            data-testid={`${testId}-confirm`}
            className="flex-1 py-3 rounded-xl font-bold text-sm transition-all"
            style={{
              touchAction: "manipulation",
              background: "linear-gradient(90deg, #FF5FA2, #a855f7)",
              border: "1px solid rgba(255,95,162,0.4)",
              color: "#fff",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
