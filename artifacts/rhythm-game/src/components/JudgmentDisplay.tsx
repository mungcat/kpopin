import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore } from "../store/gameStore";

const JUDGMENT_COLORS = {
  perfect: "#ff5fa2",
  great: "#a855f7",
  miss: "#ff4455",
};

const JUDGMENT_LABELS = {
  perfect: "PERFECT",
  great: "GREAT",
  miss: "MISS",
};

const MILESTONES = [10, 25, 50, 100, 200, 300, 500];

function isMilestone(n: number) {
  return MILESTONES.includes(n);
}

export default function JudgmentDisplay() {
  const { judgmentEvents, combo, removeJudgmentEvent, gameStarted } = useGameStore(
    useShallow((s) => ({
      judgmentEvents: s.judgmentEvents,
      combo: s.combo,
      removeJudgmentEvent: s.removeJudgmentEvent,
      gameStarted: s.gameStarted,
    })),
  );
  const latestJudgment = gameStarted ? judgmentEvents[judgmentEvents.length - 1] : undefined;

  const prevComboRef = useRef(combo);
  const comboAnimRef = useRef<HTMLDivElement>(null);
  const milestoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (combo !== prevComboRef.current && combo > 0) {
      const el = comboAnimRef.current;
      if (el) {
        el.classList.remove("combo-pulse", "combo-milestone");
        void el.offsetWidth;
        if (isMilestone(combo)) {
          el.classList.add("combo-milestone");
        } else {
          el.classList.add("combo-pulse");
        }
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

  const comboColor =
    combo >= 100
      ? "#ff00ff"
      : combo >= 50
      ? "#ff69b4"
      : combo >= 25
      ? "#a855f7"
      : combo >= 10
      ? "#ff5fa2"
      : "rgba(255,255,255,0.9)";

  const comboGlow =
    combo >= 100
      ? "0 0 40px #ff00ff, 0 0 80px #ff00ff55, 0 0 120px #ff00ff22"
      : combo >= 50
      ? "0 0 30px #ff69b4, 0 0 60px #ff69b455"
      : combo >= 25
      ? "0 0 20px #a855f7, 0 0 40px #a855f788"
      : combo >= 10
      ? "0 0 15px #ff5fa2, 0 0 30px #ff5fa266"
      : "0 0 8px rgba(255,255,255,0.5)";

  return (
    <div className="absolute inset-0 pointer-events-none z-20 flex flex-col items-center justify-center gap-2">
      {gameStarted && isMilestone(combo) && combo > 0 && (
        <div
          ref={milestoneRef}
          className="milestone-banner"
          style={{ color: comboColor }}
        >
          🔥 {combo} COMBO! 🔥
        </div>
      )}

      {gameStarted && combo >= 4 && (
        <div
          ref={comboAnimRef}
          className="combo-display"
          style={{ color: comboColor, textShadow: comboGlow }}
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
