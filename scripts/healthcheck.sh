#!/usr/bin/env bash
# ============================================================
#  K-pop'in 워치독 — 정상이면 아무것도 출력하지 않는다(무음).
#  이상이 있으면 알림을 출력하고, 필요할 때만 자동 재시작한다.
#  (Hermes cron 의 no_agent 잡에 연결해 텔레그램 알림으로 사용)
#
#  2026-12-13 코드리뷰 반영:
#   · 공개 경로가 Tailscale Funnel 이므로 cloudflared 검사는 의미 없음 → Funnel 기준으로 교체
#   · 로컬 healthz 1회 실패로 즉시 재시작하지 않는다 → **3회 연속 실패**일 때만 재시작
#     (일시적 헬스체크 실패로 서비스가 흔들리던 문제)
# ============================================================
set -uo pipefail

ROOT="/c/my_apps/BMStube"
PORT=8080
LOCAL="http://127.0.0.1:${PORT}/api/healthz"
PUBLIC_HOST="https://sing.tail8e6e1a.ts.net"
PUBLIC="${PUBLIC_HOST}/api/healthz"
LOG="$ROOT/logs/healthcheck.log"
STATE="$ROOT/logs/healthcheck-fails.txt"
FAIL_THRESHOLD=3

mkdir -p "$ROOT/logs"

TSCALE="$(command -v tailscale 2>/dev/null || echo '/c/Program Files/Tailscale/tailscale.exe')"

check_url() {
  curl -sf -m 6 -H 'Cache-Control: no-store' "$1" >/dev/null 2>&1
}

fails() { cat "$STATE" 2>/dev/null || echo 0; }

local_ok=0
check_url "$LOCAL" && local_ok=1

# ---------- 로컬이 죽었을 때 ----------
if [ "$local_ok" -eq 0 ]; then
  n=$(( $(fails) + 1 ))
  echo "$n" >"$STATE"

  if [ "$n" -lt "$FAIL_THRESHOLD" ]; then
    echo "⚠️ K-pop'in: 로컬 헬스체크 실패 ${n}/${FAIL_THRESHOLD} — 일시적일 수 있어 재시작은 보류합니다."
    echo "restart skipped (attempt ${n}) $(date '+%F %T')" >>"$LOG"
    exit 0
  fi

  echo "⚠️ K-pop'in 다운 감지 (${n}회 연속, $(date '+%Y-%m-%d %H:%M')) — 자동 재시작 시도 중..."
  echo "restart attempt $(date '+%F %T') after ${n} failures" >>"$LOG"

  powershell -NoProfile -ExecutionPolicy Bypass -File "C:/my_apps/BMStube/scripts/beta-up.ps1" -SkipBuild >>"$LOG" 2>&1
  sleep 10

  if check_url "$LOCAL"; then
    echo 0 >"$STATE"
    echo "✅ 자동 재시작 성공!"
    check_url "$PUBLIC" && echo "공개 주소도 정상: $PUBLIC_HOST"
  else
    echo "❌ 자동 재시작도 실패했어요. 확인 필요: $ROOT/logs/api.err.log"
    tail -5 "$ROOT/logs/api.err.log" 2>/dev/null
  fi
  exit 0
fi

# ---------- 로컬은 살아 있음 ----------
echo 0 >"$STATE"

# 공개 경로 확인 (Funnel)
if check_url "$PUBLIC"; then
  exit 0
fi

# 공개만 막힌 경우 → Funnel 상태를 확인해서 원인을 구분해 알린다
FUNNEL="$("$TSCALE" funnel status 2>&1 | head -12)"
BACKEND="$("$TSCALE" status --json 2>/dev/null | grep -o '"BackendState":"[A-Za-z]*"' | head -1)"

echo "⚠️ K-pop'in: 서버는 정상인데 **공개 접속($PUBLIC_HOST)이 안 됩니다**."
echo "원인 후보: Tailscale Funnel 꺼짐 / 노드 로그아웃 / DNS"
if [ -n "${BACKEND:-}" ]; then
  echo "Tailscale 상태: $BACKEND"
fi
echo "funnel status:"
echo "${FUNNEL:-（응답 없음）}"
echo ""
echo "복구: \\`powershell -ExecutionPolicy Bypass -File scripts/beta-up.ps1 -SkipBuild -Tunnel tailscale\\`"
echo "로그아웃이면: \\`tailscale up --force-reauth\\` 로 다시 로그인"
exit 0
