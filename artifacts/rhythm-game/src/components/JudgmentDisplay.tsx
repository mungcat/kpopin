import { useEffect } from "react";
import { useGameStore } from "../store/gameStore";

const JUDGMENT_COLORS = {
  perfect: "#00f5ff",
  great: "#a855f7",
  miss: "#ef4444",
};

const JUDGMENT_LABELS = {
  perfect: "PERFECT",
  great: "GREAT",
  miss: "MISS",
};

export default function JudgmentDisplay() {
  const { judgmentEvents, removeJudgmentEvent } = useGameStore();

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];

    judgmentEvents.forEach((event) => {
      const timer = setTimeout(() => {
        removeJudgmentEvent(event.id);
      }, 600);
      timers.push(timer);
    });

    return () => timers.forEach(clearTimeout);
  }, [judgmentEvents, removeJudgmentEvent]);

  return (
    <div className="absolute inset-0 pointer-events-none z-20">
      {judgmentEvents.map((event) => (
        <div
          key={event.id}
          className="absolute text-center font-bold text-lg tracking-widest animate-bounce"
          style={{
            color: JUDGMENT_COLORS[event.type],
            textShadow: `0 0 10px ${JUDGMENT_COLORS[event.type]}`,
            top: "40%",
            left: "50%",
            transform: "translateX(-50%)",
            animation: "fadeUp 0.6s ease-out forwards",
          }}
        >
          {JUDGMENT_LABELS[event.type]}
        </div>
      ))}
    </div>
  );
}
