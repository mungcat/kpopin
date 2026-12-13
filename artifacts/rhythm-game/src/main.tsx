import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./utils/captureParams"; // 🎬 캡처 파라미터 스냅샷(앱이 주소를 비우기 전에 보존) — 최우선 로드
import { initBetaCode } from "./utils/api";
import { pingVisit } from "./utils/visit";

initBetaCode();
pingVisit(); // 📊 DAU 집계용 익명 방문 핑(개인정보 없음)

document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("selectstart", (e) => e.preventDefault());
document.addEventListener("dragstart", (e) => e.preventDefault());

document.addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false }
);

document.addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false }
);

createRoot(document.getElementById("root")!).render(<App />);
