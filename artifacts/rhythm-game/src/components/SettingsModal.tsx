import { useEffect, useState } from "react";
import { X, Bot, Infinity as InfinityIcon, Keyboard, Globe } from "lucide-react";
import { useConfigStore } from "../store/configStore";
import { useLangStore, useT } from "../i18n";
import {
  getLaneColors,
  isBindableKeyCode,
  keyCodeLabel,
  resolveLaneKeyCodes,
} from "../utils/chart";

interface SettingsModalProps {
  onClose: () => void;
  currentUrl?: string;
  /** 지금 플레이 중인 키 모드 — 설정을 열면 그 모드 탭이 기본으로 열린다 */
  keyMode?: 5 | 7;
}

export default function SettingsModal({ onClose, currentUrl, keyMode }: SettingsModalProps) {
  const t = useT();
  const lang = useLangStore((s) => s.lang);
  const setLang = useLangStore((s) => s.setLang);
  const {
    scrollSpeed,
    globalOffset,
    dimmer,
    autoPlay,
    autoNextOn,
    autoNextDelay,
    laneKeyMap,
    setScrollSpeed,
    setGlobalOffset,
    setDimmer,
    setAutoPlay,
    setAutoNextOn,
    setAutoNextDelay,
    setLaneKeyCode,
    resetLaneKeyMap,
  } = useConfigStore();

  /** 🎹 키 설정 — 탭(5K/7K)과 '키 입력 대기' 상태 */
  const [keyTab, setKeyTab] = useState<5 | 7>(keyMode === 7 ? 7 : 5);
  const [captureLane, setCaptureLane] = useState<number | null>(null);
  const [keyNotice, setKeyNotice] = useState("");

  const keyCodes = resolveLaneKeyCodes(keyTab, laneKeyMap);
  const keyColors = getLaneColors(keyTab);

  /**
   * 키 입력 대기 중에는 **캡처 단계**에서 키를 가로챈다.
   * 게임(GameEngine)의 키 핸들러가 window에 있어서, 그냥 두면 설정 중에 누른 키가
   * 노트 판정/게임 시작으로 새어 들어간다 → stopPropagation으로 막는다.
   */
  useEffect(() => {
    if (captureLane === null) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const code = e.code;
      if (code === "Escape") {
        setCaptureLane(null);
        setKeyNotice(t("키 변경을 취소했어요"));
        return;
      }
      if (!isBindableKeyCode(code)) {
        setKeyNotice(t("{key} 키는 사용할 수 없어요 (시스템·브라우저 단축키)", { key: keyCodeLabel(code) }));
        return;
      }
      setLaneKeyCode(keyTab, captureLane, code);
      setKeyNotice(t("레인 {n} → {key} (으)로 바꿨어요", { n: captureLane + 1, key: keyCodeLabel(code) }));
      setCaptureLane(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [captureLane, keyTab, setLaneKeyCode]);

  const sliderClass =
    "w-full h-1.5 rounded-full appearance-none cursor-pointer accent-pink-400";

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
            <p className="text-white/30 text-[10px] mt-0.5">{t("설정은 자동 저장됩니다")}</p>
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
          {/* 🌐 언어 — 영어 기본(글로벌 유저), 한국어 전환 가능. 브라우저 언어로 자동 감지된다. */}
          <section data-testid="language-section">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-pink-400" />
                <span className="text-white/60 text-xs font-bold tracking-widest uppercase">
                  {t("언어")}
                </span>
              </div>
              <div className="flex gap-1.5">
                {(["en", "ko"] as const).map((l) => (
                  <button
                    key={l}
                    data-testid={`lang-${l}`}
                    onClick={() => setLang(l)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                      lang === l ? "bg-pink-500 text-white" : "bg-white/8 text-white/50 hover:text-white/80"
                    }`}
                  >
                    {l === "en" ? "English" : "한국어"}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-3.5 h-3.5 text-violet-400" />
                <span className="text-white/60 text-xs font-bold tracking-widest uppercase">{t("오토 플레이")}</span>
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
              {autoPlay ? t("노트가 자동으로 Perfect 판정됩니다 · 채보 감상 모드") : t("직접 키를 눌러 노트를 처리합니다")}
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <InfinityIcon className="w-3.5 h-3.5 text-pink-400" />
                <span className="text-white/60 text-xs font-bold tracking-widest uppercase">{t("연속 플레이")}</span>
              </div>
              <button
                onClick={() => setAutoNextOn(!autoNextOn)}
                data-testid="autonext-toggle"
                className={`relative w-11 h-6 rounded-full border transition-all ${
                  autoNextOn
                    ? "bg-pink-500/40 border-pink-400"
                    : "bg-white/5 border-white/15"
                }`}
                style={{ touchAction: "manipulation" }}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
                    autoNextOn ? "left-5 bg-pink-200" : "left-0.5 bg-white/30"
                  }`}
                />
              </button>
            </div>
            <p className="text-white/20 text-[10px] mt-1.5">
              {autoNextOn
                ? t("결과 화면에서 자동으로 다음 곡(랜덤)으로 넘어갑니다 · 시작은 탭 한 번 · 화면을 만지면 취소")
                : t("결과 화면에서 멈춥니다 · 다시하기/공유만 표시")}
            </p>
            {autoNextOn && (
              <div className="flex items-center gap-1.5 mt-3">
                <span className="text-white/30 text-[10px] mr-1">{t("대기")}</span>
                {[5, 8, 12].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => setAutoNextDelay(sec)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      autoNextDelay === sec
                        ? "bg-pink-500/20 border-pink-400/60 text-pink-200"
                        : "bg-white/5 border-white/10 text-white/35 hover:text-white/70"
                    }`}
                    style={{ touchAction: "manipulation" }}
                  >
                    {t("{n}초", { n: sec })}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section data-testid="key-map-section">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Keyboard className="w-3.5 h-3.5 text-pink-400" />
                <span className="text-white/60 text-xs font-bold tracking-widest uppercase">{t("키 설정 (PC)")}</span>
              </div>
              <button
                onClick={() => {
                  resetLaneKeyMap(keyTab);
                  setCaptureLane(null);
                  setKeyNotice(t("기본 키로 되돌렸어요"));
                }}
                className="text-white/35 hover:text-white/70 text-[10px] font-bold border border-white/10 rounded-lg px-2 py-1"
                style={{ touchAction: "manipulation" }}
                data-testid="key-reset"
              >
                {t("기본값")}
              </button>
            </div>

            <div className="flex gap-1.5 mb-3">
              {([5, 7] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    setKeyTab(k);
                    setCaptureLane(null);
                    setKeyNotice("");
                  }}
                  data-testid={`key-tab-${k}`}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                    keyTab === k
                      ? "bg-pink-500/20 border-pink-400/60 text-pink-200"
                      : "bg-white/5 border-white/10 text-white/35 hover:text-white/70"
                  }`}
                  style={{ touchAction: "manipulation" }}
                >
                  {k}K
                </button>
              ))}
            </div>

            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${keyTab}, minmax(0, 1fr))` }}
            >
              {keyCodes.map((code, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setCaptureLane(i);
                    setKeyNotice("");
                  }}
                  data-testid={`bind-lane-${i}`}
                  className={`rounded-xl border py-2 transition-all ${
                    captureLane === i
                      ? "bg-pink-500/20 border-pink-400 animate-pulse"
                      : "bg-black/40 border-white/10 hover:border-white/30"
                  }`}
                  style={{ touchAction: "manipulation" }}
                >
                  <div className="text-[9px] tracking-widest" style={{ color: keyColors[i] }}>
                    {t("레인 {n}", { n: i + 1 })}
                  </div>
                  <div
                    className="text-xs font-black mt-0.5"
                    style={{ color: captureLane === i ? "#ffd7e8" : keyColors[i] }}
                  >
                    {captureLane === i ? t("키 입력…") : keyCodeLabel(code)}
                  </div>
                </button>
              ))}
            </div>

            <p className="text-white/20 text-[10px] mt-2 leading-relaxed">
              {keyNotice ||
                t("레인 버튼을 누른 뒤 원하는 키를 누르면 바뀝니다 · 이미 쓰는 키는 서로 자리를 바꿔요 · 모바일은 터치로 플레이")}
            </p>
            <p className="text-white/15 text-[10px] mt-1">
              {t("{n}K 기본: {keys}", { n: keyTab, keys: resolveLaneKeyCodes(keyTab).map(keyCodeLabel).join(" · ") })}
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">{t("노트 속도")}</span>
              <span className="text-pink-300 text-sm font-black tabular-nums">{scrollSpeed.toFixed(1)}×</span>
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
              <span>{t("0.5× 느림")}</span>
              <span>{t("3.0× 빠름")}</span>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">{t("판정 싱크 (Offset)")}</span>
              <div className="flex items-center gap-2">
                <span
                  className="text-sm font-black tabular-nums"
                  style={{ color: globalOffset === 0 ? "rgba(255,255,255,0.5)" : globalOffset > 0 ? "#a855f7" : "#ff5fa2" }}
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
              <span>{t("-500ms 빠르게")}</span>
              <span>{t("+500ms 늦게")}</span>
            </div>
            <p className="text-white/20 text-[10px] mt-2">
              {t("노트가 늦게 느껴지면 (+), 빠르게 느껴지면 (-)")}
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <span className="text-white/60 text-xs font-bold tracking-widest uppercase">{t("배경 밝기 (Dimmer)")}</span>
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
              <span>{t("0% 꺼짐")}</span>
              <span>{t("100% 밝게")}</span>
            </div>
          </section>
        </div>

        <div className="px-5 py-4 border-t border-white/8 shrink-0">
          <button
            onClick={onClose}
            className="w-full bg-gradient-to-r from-pink-500/20 to-violet-500/20 border border-white/10 text-white/70 font-bold py-2.5 rounded-xl text-sm"
            style={{ touchAction: "manipulation" }}
          >
            {t("완료")}
          </button>
        </div>
      </div>
    </div>
  );
}
