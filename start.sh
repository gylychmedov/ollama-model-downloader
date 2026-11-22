#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

info() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m==>\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m==>\033[0m %s\n' "$*" >&2; exit 1; }

wait_for() {
  local timeout=$1; shift
  local elapsed=0
  until "$@" >/dev/null 2>&1; do
    (( elapsed >= timeout )) && return 1
    sleep 2; elapsed=$((elapsed + 2))
  done
}

need() {
  command -v "$1" >/dev/null && return
  command -v brew >/dev/null || fail "$1 is missing and Homebrew is not installed. Install $1 manually."
  info "Installing $2 via Homebrew..."
  brew install "$2"
}

# --- .env ---
if [[ -f .env ]]; then
  set -a; source .env; set +a
fi
export OLLAMA_MODELS_DIR="${OLLAMA_MODELS_DIR:-$HOME/.ollama/models}"
export DOWNLOAD_CONNECTIONS="${DOWNLOAD_CONNECTIONS:-4}"
export WEB_PORT="${WEB_PORT:-3470}"
export DB_NAME="${DB_NAME:-ai_model_downloader}"
export DB_USER="${DB_USER:-ai_model_downloader}"
export DB_PASSWORD="${DB_PASSWORD:-ai_model_downloader}"
export PGHOST="${PGHOST:-localhost}"
export PGPORT="${PGPORT:-5432}"
export DATABASE_URL="${DATABASE_URL:-postgres://$DB_USER:$DB_PASSWORD@$PGHOST:$PGPORT/$DB_NAME?sslmode=disable}"

BIN_DIR="$ROOT_DIR/backend/bin"
PID_FILE="$BIN_DIR/server.pid"
LOG_FILE="$BIN_DIR/server.log"
mkdir -p "$BIN_DIR"

# --- Tools ---
need go go
need npm node
need psql postgresql@17
command -v ollama >/dev/null || warn "Ollama is not installed. Downloads work, but you need Ollama to run installed models (brew install ollama)."

# --- Postgres (shared local server, project-specific role and database) ---
if ! pg_isready -q -h "$PGHOST" -p "$PGPORT"; then
  info "Starting local Postgres..."
  pg_bin="$(dirname "$(readlink -f "$(command -v psql)")")"
  formula="$(basename "$(dirname "$(dirname "$pg_bin")")")"
  pg_data="${PGDATA:-$(brew --prefix 2>/dev/null || echo /opt/homebrew)/var/$formula}"
  if ! HOMEBREW_NO_AUTO_UPDATE=1 brew services start "$formula" >/dev/null 2>&1; then
    [[ -d "$pg_data" ]] || fail "Postgres is not running on $PGHOST:$PGPORT and no data dir was found at $pg_data. Set PGDATA in .env."
    "$pg_bin/pg_ctl" -D "$pg_data" -l "$pg_data/server.log" start >/dev/null
  fi
  wait_for 30 pg_isready -h "$PGHOST" -p "$PGPORT" || fail "Postgres did not start on $PGHOST:$PGPORT."
fi

psql_admin() { psql -h "$PGHOST" -p "$PGPORT" -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
if [[ "$(psql_admin -c "SELECT 1 FROM pg_roles WHERE rolname = '$DB_USER'")" != "1" ]]; then
  info "Creating Postgres role $DB_USER..."
  psql_admin -c "CREATE ROLE \"$DB_USER\" LOGIN PASSWORD '$DB_PASSWORD'"
fi
if [[ "$(psql_admin -c "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'")" != "1" ]]; then
  info "Creating Postgres database $DB_NAME..."
  psql_admin -c "CREATE DATABASE \"$DB_NAME\" OWNER \"$DB_USER\""
fi

# --- Ollama models dir ---
mkdir -p "$OLLAMA_MODELS_DIR"
info "Ollama models dir: $OLLAMA_MODELS_DIR"

# --- Stop a previous run ---
if [[ -f "$PID_FILE" ]]; then
  kill "$(cat "$PID_FILE")" 2>/dev/null && wait_for 20 bash -c "! kill -0 $(cat "$PID_FILE")" || true
  rm -f "$PID_FILE"
fi
if lsof -iTCP:"$WEB_PORT" -sTCP:LISTEN -t >/dev/null 2>&1; then
  fail "Port $WEB_PORT is already in use by another process. Set a different WEB_PORT in .env."
fi

# --- Build ---
info "Building backend..."
(cd backend && go build -trimpath -o bin/server ./cmd/server)

info "Building frontend..."
if [[ ! -d frontend/node_modules || frontend/package-lock.json -nt frontend/node_modules ]]; then
  (cd frontend && npm ci --no-audit --no-fund)
fi
(cd frontend && npm run build >/dev/null)

# --- Run ---
info "Starting server..."
ADDR=":$WEB_PORT" WEB_DIR="$ROOT_DIR/frontend/dist" nohup "$BIN_DIR/server" >"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"

backend_ready() {
  curl -sf "http://localhost:$WEB_PORT/api/health" >/dev/null && return 0
  kill -0 "$(cat "$PID_FILE")" 2>/dev/null || return 2
  return 1
}
elapsed=0
until backend_ready; do
  status=$?
  if (( status == 2 )) || (( elapsed >= 60 )); then
    tail -n 50 "$LOG_FILE"
    fail "Server did not become healthy. Check: tail -f $LOG_FILE"
  fi
  sleep 1; elapsed=$((elapsed + 1))
done

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"

info "Ready!"
echo
echo "   This Mac:  http://localhost:$WEB_PORT"
[[ -n "$LAN_IP" ]] && echo "   Network:   http://$LAN_IP:$WEB_PORT"
echo
echo "   Logs:  tail -f backend/bin/server.log"
echo "   Stop:  ./stop.sh"
