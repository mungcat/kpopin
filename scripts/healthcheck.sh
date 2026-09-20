#!/usr/bin/env bash
# ============================================================
#  BMS.tube 워치독 — 정상이면 아무것도 출력하지 않는다(무음).
#  이상이 있으면 자동 재시작을 시도하고 결과를 출력한다.
#  (Hermes cron의 no_agent 잡에 연결해 텔레그램 알림으로 사용)
# ============================================================
set -uo pipefail

ROOT="/c/my_apps/BMStube"
PORT=8080
URL="http://127.0.0.1:${PORT}/api/healthz"
LOG="$ROOT/logs/healthcheck.log"

mkdir -p "$ROOT/logs"

check() {
  curl -sf -m 5 "$URL" >/dev/null 2>&1
}

if check; then
  # 정상: 터널 프로세스만 조용히 확인 (없으면 알림)
  if ! tasklist 2>/dev/null | grep -qi "cloudflared.exe"; then
    echo "⚠️ BMS.tube: 게임 서버는 정상인데 **터널(cloudflared)이 꺼져 있어요**. 외부 접속이 안 됩니다."
    echo "재시작: \`powershell -ExecutionPolicy Bypass -File scripts/beta-up.ps1 -SkipBuild\`"
  fi
  exit 0
fi

# 비정상 → 재시작
echo "⚠️ BMS.tube 다운 감지 ($(date '+%Y-%m-%d %H:%M')) — 자동 재시작 시도 중..."
echo "restart attempt $(date '+%F %T')" >>"$LOG"

powershell -NoProfile -ExecutionPolicy Bypass -File "C:/my_apps/BMStube/scripts/beta-up.ps1" -SkipBuild >>"$LOG" 2>&1
sleep 10

if check; then
  URL_TXT=""
  [ -f "$ROOT/logs/current-url.txt" ] && URL_TXT=$(cat "$ROOT/logs/current-url.txt")
  echo "✅ 자동 재시작 성공!"
  if [ -n "$URL_TXT" ]; then
    echo "접속 주소: $URL_TXT"
    echo "(터널이 새로 뜨면 주소가 바뀔 수 있어요)"
  fi
else
  echo "❌ 자동 재시작도 실패했어요. 확인 필요: $ROOT/logs/api.err.log"
  tail -5 "$ROOT/logs/api.err.log" 2>/dev/null
fi