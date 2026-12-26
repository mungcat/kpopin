import { useEffect, useRef, useState } from "react";
import { Trophy, Sparkles, Loader2 } from "lucide-react";
import { useT } from "../i18n";
import { useConfigStore } from "../store/configStore";
import { useGameStore } from "../store/gameStore";
import { fetchMission } from "../utils/mission";
import {
  fetchTop,
  RANK_CUTOFF,
  getNickname,
  submitScore,
  type ScoreRow,
} from "../utils/scores";

/**
 * 🏆 랭킹 등록 화면 — **리절트 직전**에 뜬다 (2026-10-24 신설)
 *
 * 사용자 확정
 *  · 등록 자격 = 세션 최고 콤보가 현재 **컷오프(30위)** 기록을 넘었을 때 (2026-12-09 종호님: 10위 → 30위.
 *    목록이 30명보다 짧으면 무조건 자격)
 *  · 닉네임 + 코멘트 입력 → 등록 → **내 순위 위에서부터 아래로 스크롤**되며
 *    내 행에 "짜잔" 팝 애니메이션 → 다음 페이지(이어서 하기)로
 *  · **건너뛰기 버튼은 항상 노출**(등록 안 하고 바로 리절트로)
 *  · 금칙어·링크는 서버가 제거한다(sanitize)
 */

interface Props {
  combo: number;
  score: number;
  accuracy: number;
  chartId: string | null;
  videoId: string | null;
  rows: ScoreRow[];
  onDone: () => void;
}

export function RankingRegister({ combo, score, accuracy, chartId, videoId, rows, onDone }: Props) {
  const t = useT();
  const [nickname, setNickname] = useState(() => getNickname());
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<"input" | "done">("input");
  const [list, setList] = useState<ScoreRow[]>(rows);
  const [myRow, setMyRow] = useState<ScoreRow | null>(null);
  const [notice, setNotice] = useState("");
  /** 서버가 갱신하지 않은 경우(이미 더 높은 기록 보유) — '등록 완료' 대신 안내를 띄운다 */
  const [noChange, setNoChange] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 🎯 내 현재 미션 버프 — 최종 점수 미리보기용 */
  const [missionBonus, setMissionBonus] = useState(0);
  useEffect(() => {
    let alive = true;
    fetchMission()
      .then((d) => {
        if (alive) setMissionBonus(d.me?.bonus ?? 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const myRowRef = useRef<HTMLDivElement>(null);

  // 등록 완료 → 내 순위 위에서부터 스크롤 → 짜잔
  useEffect(() => {
    if (phase !== "done") return;
    const el = myRowRef.current;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [phase, myRow]);

  const submit = async () => {
    const nick = nickname.trim();
    if (!nick) {
      setNotice(t("닉네임을 입력해주세요"));
      return;
    }
    setBusy(true);
    const res = await submitScore({
      nickname: nick,
      comment: comment.trim(),
      combo,
      score,
      accuracy,
      chartId,
      videoId,
      // 🤖 오토플레이로 친 기록은 서버가 거부한다(방어선 — 클라이언트도 오토일 땐 이 화면을 안 띄운다)
      // 중간에 매뉴얼로 돌렸어도 오토 사용 이력이 있으면 서버가 거부하게 플래그를 세운다
      autoPlay: useConfigStore.getState().autoPlay || useGameStore.getState().autoUsedThisRun,
    });
    setBusy(false);

    if (!res.ok) {
      setNotice(res.error ?? t("등록에 실패했어요"));
      // 그래도 내 기록/순위가 오면 보여준다(오늘 이미 등록한 경우 등)
      if (res.row) {
        setMyRow(res.row);
        const fresh = await fetchTop(RANK_CUTOFF).catch(() => null);
        if (fresh) setList(fresh.rows ?? []);
        setPhase("done");
      }
      return;
    }

    // ⚠️ 갱신되지 않음(이미 더 높은 내 기록이 있음) → 새 기록이 아니므로 "짜잔" 없이 안내만
    if (res.updated === false) {
      setNoChange(true);
      setNotice(res.error ?? t("이미 더 높은 기록이 있어요 — 기존 기록을 유지합니다"));
      const fresh = await fetchTop(RANK_CUTOFF).catch(() => null);
      if (fresh) {
        setList(fresh.rows ?? []);
        setMyRow(fresh.me ?? res.row ?? null);
      } else {
        setMyRow(res.row ?? null);
      }
      setPhase("done");
      return;
    }

    setNotice("");
    const fresh = await fetchTop(RANK_CUTOFF).catch(() => null);
    if (fresh) {
      setList(fresh.rows ?? []);
      setMyRow(fresh.me ?? res.row ?? null);
    } else {
      setMyRow(res.row ?? null);
    }
    setPhase("done");
  };

  const medalColor = (rank: number) =>
    rank === 1 ? "#FFD79A" : rank === 2 ? "#D8D8E0" : rank === 3 ? "#E0A96D" : "rgba(255,255,255,0.35)";

  return (
    <div className="relative z-10 w-full max-w-4xl px-4 py-5 pb-24 flex flex-col gap-4" data-testid="ranking-register">
      <div className="flex items-center gap-2 pb-2 border-b border-white/8">
        <Trophy className="w-4 h-4 text-yellow-400 shrink-0" />
        <h2 className="text-sm font-black tracking-widest text-white">{t("랭킹 등록")}</h2>
        <button
          onClick={onDone}
          data-testid="ranking-skip"
          className="ml-auto text-white/35 hover:text-white text-[11px] font-bold transition-colors"
          style={{ touchAction: "manipulation" }}
        >
          {t("건너뛰기")}
        </button>
      </div>

      <div
        className="rounded-2xl px-4 py-3 border"
        style={{
          borderColor: "rgba(255,95,162,0.4)",
          background: "linear-gradient(90deg, rgba(255,95,162,0.14), rgba(168,85,247,0.12))",
        }}
      >
        <p className="text-white/50 text-[11px]">{t("세션 최고 콤보")}</p>
        <p className="text-white font-black text-2xl tabular-nums" data-testid="register-combo">
          {combo.toLocaleString()}
        </p>
        <p className="text-white/35 text-[10px] tabular-nums">
          {score.toLocaleString()} · {accuracy.toFixed(1)}%
        </p>
        {missionBonus > 0 && (
          <p className="text-amber-200/90 text-[11px] font-bold tabular-nums mt-1" data-testid="register-final-score">
            {t("기본 {base} + 미션 {bonus} = 최종 {final}", {
              base: combo.toLocaleString(),
              bonus: missionBonus.toLocaleString(),
              final: (combo + missionBonus).toLocaleString(),
            })}
          </p>
        )}
      </div>

      {phase === "input" ? (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="text-white/45 text-[11px] font-bold">{t("닉네임")}</span>
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value.slice(0, 12))}
              maxLength={12}
              placeholder={t("닉네임")}
              data-testid="nickname-input"
              className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none focus:border-pink-400/40"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-white/45 text-[11px] font-bold">
              {t("코멘트")}
              <span className="ml-1 text-white/25 font-normal">{comment.length}/60</span>
            </span>
            <input
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, 60))}
              maxLength={60}
              placeholder={t("한마디 남기기 (선택)")}
              data-testid="comment-input"
              className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none focus:border-pink-400/40"
            />
          </label>
          <p className="text-white/25 text-[10px] leading-relaxed">
            {t("링크·금칙어는 자동으로 제거돼요 · 기기당 1행, 더 높은 콤보면 갱신됩니다")}
          </p>
          {notice && <p className="text-red-400 text-[11px]" data-testid="register-notice">{notice}</p>}
          <button
            onClick={() => void submit()}
            disabled={busy}
            data-testid="register-submit"
            className="w-full py-3 rounded-2xl font-black text-sm text-white transition-all active:scale-[0.99]"
            style={{
              touchAction: "manipulation",
              background: "linear-gradient(90deg, #ff5fa2, #a855f7)",
            }}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin inline" /> : t("등록")}
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 text-pink-300 text-[11px] font-bold" data-testid="register-done">
            {noChange ? <Trophy className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            {noChange ? t("이미 더 높은 기록이 있어요 — 기존 기록을 유지합니다") : t("등록 완료!")}
            {myRow?.rank != null && <span className="text-white/50">· {myRow.rank}{t("위")}</span>}
          </div>
          <div
            ref={scrollRef}
            className="flex flex-col gap-1.5 max-h-[38dvh] overflow-y-auto rounded-xl border border-white/8 p-2"
            data-testid="register-list"
          >
            {list.map((r, i) => (
              <div
                key={`${r.rank}-${r.nickname}-${i}`}
                ref={r.me ? myRowRef : undefined}
                data-testid={r.me ? "register-my-row" : "register-row"}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2 border ${
                  r.me ? `kp-rank-row${noChange ? "" : " kp-rank-pop"}` : "border-white/8 bg-white/4"
                }`}
              >
                <span
                  className="w-6 shrink-0 text-center font-black text-xs tabular-nums"
                  style={{ color: medalColor(r.rank) }}
                >
                  {r.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-white text-[11px] font-bold truncate">{r.nickname}</p>
                  {r.comment && <p className="text-white/40 text-[10px] truncate">{r.comment}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className="text-white font-black text-xs tabular-nums">
                    {(r.finalScore ?? r.combo).toLocaleString()}
                  </p>
                  {(r.missionBonus ?? 0) > 0 && (
                    <p className="text-amber-200/70 text-[9px] tabular-nums">
                      {t("기본 {base} + 미션 {bonus}", {
                        base: r.combo.toLocaleString(),
                        bonus: (r.missionBonus ?? 0).toLocaleString(),
                      })}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
          <button
            onClick={onDone}
            data-testid="ranking-continue"
            className="w-full py-3 rounded-2xl font-black text-sm text-white"
            style={{ touchAction: "manipulation", background: "linear-gradient(90deg, #ff5fa2, #a855f7)" }}
          >
            {t("이어서 하기")}
          </button>
        </>
      )}
    </div>
  );
}
