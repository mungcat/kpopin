#!/usr/bin/env bash
# ============================================================
#  BMS.tube — SQLite 백업 (일관 스냅샷 + 7일 보관)
#  사용: bash scripts/backup-db.sh
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -W)"
node "$ROOT/scripts/backup-db.mjs"