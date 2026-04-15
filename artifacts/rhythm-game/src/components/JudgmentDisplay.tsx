import { useEffect, useRef } from "react";
import { useGameStore } from "../store/gameStore";

const JUDGMENT_COLORS = {
  perfect: "#00f5ff",
  great: "#a855f7",
  miss: "#ff4455",
};

const JUDGMENT_LABELS = {
  perfect: "PERFECT",
  great: "GREAT",
  miss: "MISS",
};

export default function JudgmentDisplay() {
  const { judgmentEvents, combo, removeJudgmentEvent } = useGameStore();
  const latestJudgment = judgmentEvents[judgmentEvents.length - 1];

  const prevComboRef = useRef(combo);
  const comboAnimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (combo !== prevComboRef.current && combo > 0) {
      const el = comboAnimRef.current;
      if (el) {
        el.classList.remove("combo-pulse");
        void el.offsetWidth;
        el.classList.add("combo-pulse");
      }
    }
    prevComboRef.current = combo;
  }, [combo]);

  useEffect(() => {
    if (!latestJudgment) return;
    const timer = setTimeout(() => {
      removeJudgmentEvent(latestJudgment.id);
    }, 700);
    return () => clearTimeout(timer);
  }, [latestJudgment, removeJudgmentEvent]);

  return (
    <div className="absolute inset-0 pointer-events-none z-20 flex flex-col items-center justify-center gap-2">
      {combo >= 4 && (
        <div
          ref={comboAnimRef}
          className="combo-display"
          style={{
            color:
              combo >= 50
                ? "#ff00ff"
                : combo >= 20
                ? "#a855f7"
                : combo >= 10
                ? "#00f5ff"
                : "rgba(255,255,255,0.9)",
            textShadow:
              combo >= 50
                ? "0 0 30px #ff00ff, 0 0 60px #ff00ff88"
                : combo >= 20
                ? "0 0 20px #a855f7, 0 0 40px #a855f788"
                : combo >= 10
                ? "0 0 15px #00f5ff, 0 0 30px #00f5ff66"
                : "0 0 8px rgba(255,255,255,0.5)",
          }}
        >
          <span className="combo-number">{combo}</span>
          <span className="combo-label">COMBO</span>
        </div>
      )}

      {latestJudgment && (
        <div
          key={latestJudgment.id}
          className="judgment-text"
          style={{
            color: JUDGMENT_COLORS[latestJudgment.type],
            textShadow: `0 0 20px ${JUDGMENT_COLORS[latestJudgment.type]}, 0 0 40px ${JUDGMENT_COLORS[latestJudgment.type]}66`,
          }}
        >
          {JUDGMENT_LABELS[latestJudgment.type]}
        </div>
      )}
    </div>
  );
}
