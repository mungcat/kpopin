import { useGameStore } from "./store/gameStore";
import MenuPage from "./pages/MenuPage";
import GamePage from "./pages/GamePage";
import EditorPage from "./pages/EditorPage";
import ResultPage from "./pages/ResultPage";

export default function App() {
  const { mode } = useGameStore();

  return (
    <div className="dark">
      {mode === "menu" && <MenuPage />}
      {mode === "playing" && <GamePage />}
      {mode === "editor" && <EditorPage />}
      {mode === "result" && <ResultPage />}
    </div>
  );
}
