#!/usr/bin/env bash
set -euo pipefail

PID_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/backend/bin/server.pid"
if [[ -f "$PID_FILE" ]] && kill "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "Stopped."
else
  echo "Not running."
fi
rm -f "$PID_FILE"
