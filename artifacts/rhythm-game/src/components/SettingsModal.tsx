import { useState } from "react";
import { X, Star, Trash2, Plus, Bot } from "lucide-react";
import { useConfigStore } from "../store/configStore";
import { extractVideoId } from "../utils/youtube";

interface SettingsModalProps {
  onClose: () => void;
  currentUrl?: string;
}

export default function SettingsModal({ onClose, currentUrl }: SettingsModalProps) {
  const {
    scrollSpeed,
    globalOffset,
    dimmer,
    favorites,
    autoPlay,
    setScrollSpeed,
    setGlobalOffset,
    setDimmer,
    addFavorite,
    removeFavorite,
    setAutoPlay,
  } = useConfigStore();

  const [favInput, setFavInput] = useState("");
  const [favError, setFavError] = useState("");

  const handleAddFavorite = () => {
    const url = favInput.trim() || currentUrl || "";
    if (!url) { setFavError("URL을 입력해주세요."); return; }
    const id = extractVideoId(url);
    if (!id) { setFavError("유효한 YouTube URL이 아닙니다."); return; }
    addFavorite(url);
    setFavInput("");
    setFavError("");
  };

  const sliderClass =
    "w-full h-1.5 rounded-full appearance-none cursor-pointer accent-cyan-400";

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)" }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-white/10 flex flex-col overflow-hidden"
        style={{ background: "rgba(10,10,30,0.98)", maxHeight: "85dvh" }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/8 shrink-0">
          <div>
            <h2 className="text-white font-black text-base tracking-widest">SETTINGS</h2>
            <p className="text-white/30 text-[10px] mt-0.5">설정은 자동 저장됩니다</p>
          </div>
          <button
            onClick={onClose}
            className="text-white/40 hover:text-white transition-colors"
            style={{ touchAction: "manipulation" }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <section>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-3.5 h-3.5 text-violet-400" />
                <span className="text-white/60 text-xs font-bold tracking-widest uppercase">오토 플레이</span>
              </div>
              <button
                onClick={() => setAutoPlay(!autoPlay)}
                className={`relative w-11 h-6 rounded-full border transition-all ${
                  autoPlay
                    ? "bg-violet-500/40 border-violet-400"
                    : "bg-white/5 border-white/15"
                }`}
                style={{ touchAction: "manipulation" }}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
                    autoPlay ? "left-5 bg-violet-300" : "left-0.5 bg-white/30"
                  }`}
                />
              </button>
            </div>
            <p className="text-white/20 text-[10px] mt-1.5">
              {autoPlay ? "노트가 자동으로 Perfect 판정됩니다 · 채보 감상 모드" : "직접 키를 눌러 노트를 처리합니다"}
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">노트 속도</span>
              <span className="text-cyan-300 text-sm font-black tabular-nums">{scrollSpeed.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.1}
              value={scrollSpeed}
              onChange={(e) => setScrollSpeed(parseFloat(e.target.value))}
              className={sliderClass}
            />
            <div className="flex justify-between text-white/20 text-[10px] mt-1">
              <span>0.5× 느림</span>
              <span>3.0× 빠름</span>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">판정 싱크 (Offset)</span>
              <div className="flex items-center gap-2">
                <span
                  className="text-sm font-black tabular-nums"
                  style={{ color: globalOffset === 0 ? "rgba(255,255,255,0.5)" : globalOffset > 0 ? "#a855f7" : "#00f5ff" }}
                >
                  {globalOffset > 0 ? "+" : ""}{globalOffset}ms
                </span>
              </div>
            </div>
            <input
              type="range"
              min={-500}
              max={500}
              step={1}
              value={globalOffset}
              onChange={(e) => setGlobalOffset(parseInt(e.target.value))}
              className={sliderClass}
            />
            <div className="flex justify-between text-white/20 text-[10px] mt-1">
              <span>-500ms 빠르게</span>
              <span>+500ms 늦게</span>
            </div>
            <p className="text-white/20 text-[10px] mt-2">
              노트가 늦게 느껴지면 (+), 빠르게 느껴지면 (-)
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">배경 밝기 (Dimmer)</span>
              <span className="text-white/50 text-sm font-black tabular-nums">{dimmer}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={dimmer}
              onChange={(e) => setDimmer(parseInt(e.target.value))}
              className={sliderClass}
            />
            <div className="flex justify-between text-white/20 text-[10px] mt-1">
              <span>0% 꺼짐</span>
              <span>100% 밝게</span>
            </div>
          </section>

          <section>
            <div className="flex items-center gap-2 mb-3">
              <Star className="w-3.5 h-3.5 text-yellow-400" />
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">즐겨찾기</span>
              <span className="text-white/25 text-[10px]">({favorites.length}/12)</span>
            </div>

            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={favInput}
                onChange={(e) => setFavInput(e.target.value)}
                placeholder={currentUrl || "YouTube URL..."}
                className="flex-1 bg-black/40 border border-white/15 rounded-lg px-3 py-1.5 text-white text-xs placeholder-white/20 focus:outline-none focus:border-cyan-400"
                onKeyDown={(e) => e.key === "Enter" && handleAddFavorite()}
              />
              <button
                onClick={handleAddFavorite}
                className="bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 px-3 py-1.5 rounded-lg text-xs font-bold"
                style={{ touchAction: "manipulation" }}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            {favError && <p className="text-red-400 text-xs mb-2">{favError}</p>}

            {favorites.length === 0 ? (
              <p className="text-white/20 text-xs text-center py-3">즐겨찾기가 없습니다</p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {favorites.map((url) => {
                  const vidId = extractVideoId(url);
                  return (
                    <div
                      key={url}
                      className="flex items-center gap-2 bg-white/5 border border-white/8 rounded-lg px-3 py-1.5"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-white/60 text-[10px] font-mono truncate">{vidId}</p>
                        <p className="text-white/25 text-[9px] truncate">{url}</p>
                      </div>
                      <button
                        onClick={() => removeFavorite(url)}
                        className="text-white/25 hover:text-red-400 transition-colors shrink-0"
                        style={{ touchAction: "manipulation" }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="px-5 py-4 border-t border-white/8 shrink-0">
          <button
            onClick={onClose}
            className="w-full bg-gradient-to-r from-cyan-500/20 to-violet-500/20 border border-white/10 text-white/70 font-bold py-2.5 rounded-xl text-sm"
            style={{ touchAction: "manipulation" }}
          >
            완료
          </button>
        </div>
      </div>
    </div>
  );
}
