#!/usr/bin/env bash
# =============================================================================
#  aquapro.sh — AquaPro master launcher for Jetson Nano (offline Docker stack)
#
#  Usage:
#    ./aquapro.sh start       Build images & start all containers
#    ./aquapro.sh stop        Stop all containers (data is preserved)
#    ./aquapro.sh restart     Stop then start
#    ./aquapro.sh status      Show health of each container
#    ./aquapro.sh logs        Follow logs from all services
#    ./aquapro.sh logs <svc>  Follow logs for one service
#                             (mongodb | nodejs | python-bridge | serial-reader)
#    ./aquapro.sh seed        Insert sample data into MongoDB
#    ./aquapro.sh reset       ⚠ Stop + delete ALL data volumes (full reset)
#    ./aquapro.sh shell <svc> Open a bash shell inside a running container
#    ./aquapro.sh ip          Print Jetson LAN IP (for accessing dashboard)
#    ./aquapro.sh help        Show this message
# =============================================================================
set -euo pipefail

COMPOSE_FILE="$(cd "$(dirname "$0")" && pwd)/docker-compose.yml"
PROJECT_NAME="aquapro"

# ── Colours ──────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'

info()    { echo -e "${CYAN}[aquapro]${RESET} $*"; }
success() { echo -e "${GREEN}[aquapro] ✔${RESET} $*"; }
warn()    { echo -e "${YELLOW}[aquapro] ⚠${RESET} $*"; }
error()   { echo -e "${RED}[aquapro] ✘${RESET} $*" >&2; }
header()  { echo -e "\n${BOLD}${CYAN}═══ $* ═══${RESET}\n"; }

# ── Preflight checks ─────────────────────────────────────────────────────────
check_deps() {
  for cmd in docker docker-compose; do
    if ! command -v "$cmd" &>/dev/null; then
      error "$cmd is not installed."
      if [[ "$cmd" == "docker" ]]; then
        echo "  Install Docker:  curl -fsSL https://get.docker.com | sh"
        echo "  Then:            sudo usermod -aG docker \$USER && newgrp docker"
      else
        echo "  Install:         sudo apt install docker-compose -y"
      fi
      exit 1
    fi
  done
}

check_dataset() {
  local data_dir
  data_dir="$(dirname "$COMPOSE_FILE")/data"
  if [[ ! -d "$data_dir" ]]; then
    mkdir -p "$data_dir"
    warn "Created ./data/ folder. Copy your dataset4.xlrd there:"
    warn "  cp /path/to/dataset4.xlrd ./data/"
    warn "Python bridge will not predict until the dataset is present."
  elif [[ ! -f "$data_dir/dataset4.xlrd" ]]; then
    warn "dataset4.xlrd not found in ./data/"
    warn "  Copy it:  cp /path/to/dataset4.xlrd ./data/"
    warn "Fish prediction will be unavailable until the dataset is placed."
  else
    success "Dataset found: ./data/dataset4.xlrd"
  fi
}

check_serial_port() {
  local port="${SERIAL_PORT:-/dev/ttyUSB0}"
  if [[ ! -e "$port" ]]; then
    warn "Serial port $port not found."
    warn "  If ESP32 RX is connected, check: ls /dev/ttyUSB* /dev/ttyACM*"
    warn "  Update SERIAL_PORT in docker-compose.yml if the device name differs."
    warn "  serial-reader container will retry automatically when device appears."
  else
    success "Serial port $port detected"
  fi
}

check_public_folder() {
  local pub_dir
  pub_dir="$(dirname "$COMPOSE_FILE")/aquapro/public"
  if [[ ! -d "$pub_dir" ]]; then
    error "aquapro/public/ not found. The frontend files are missing."
    echo ""
    echo "  Clone the dashboard repo first:"
    echo "    git clone https://github.com/keerthi-raj-m-p/aquapro aquapro_repo"
    echo "    cp -r aquapro_repo/public aquapro/"
    echo ""
    echo "  Then re-run:  ./aquapro.sh start"
    exit 1
  fi
}

# ── Commands ─────────────────────────────────────────────────────────────────
cmd_start() {
  header "Starting AquaPro"
  check_deps
  check_dataset
  check_serial_port
  check_public_folder

  info "Building Docker images (first run may take 5–10 min on Jetson)…"
  docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" build --parallel

  info "Starting containers…"
  docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" up -d

  info "Waiting for services to become healthy…"
  local tries=0
  while [[ $tries -lt 30 ]]; do
    local unhealthy
    unhealthy=$(docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" ps \
                | grep -c "unhealthy\|starting" 2>/dev/null || true)
    [[ "$unhealthy" -eq 0 ]] && break
    sleep 3
    ((tries++))
  done

  echo ""
  cmd_status
  echo ""

  local ip
  ip=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")
  success "AquaPro is running!"
  echo ""
  echo -e "  ${BOLD}Dashboard:${RESET}      http://${ip}:5000"
  echo -e "  ${BOLD}Python bridge:${RESET}  http://${ip}:8001/health"
  echo ""
  echo -e "  ${BOLD}Default login:${RESET}  username=keerthi  password=keerthi@18"
  echo ""
}

cmd_stop() {
  header "Stopping AquaPro"
  check_deps
  docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" down
  success "All containers stopped. Data is preserved."
}

cmd_restart() {
  cmd_stop
  cmd_start
}

cmd_status() {
  check_deps
  echo -e "${BOLD}Container Status:${RESET}"
  docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" ps 2>/dev/null || \
    warn "No containers running. Run: ./aquapro.sh start"
  echo ""

  echo -e "${BOLD}Service Health:${RESET}"
  local services=("aquapro_mongodb" "aquapro_nodejs" "aquapro_python_bridge" "aquapro_serial_reader")
  local names=("MongoDB" "Node.js App" "Python Bridge" "Serial Reader")
  for i in "${!services[@]}"; do
    local cname="${services[$i]}"
    local label="${names[$i]}"
    if docker inspect "$cname" &>/dev/null; then
      local st
      st=$(docker inspect --format='{{.State.Health.Status}}' "$cname" 2>/dev/null || \
           docker inspect --format='{{.State.Status}}' "$cname" 2>/dev/null)
      case "$st" in
        healthy)  echo -e "  ${GREEN}●${RESET} $label" ;;
        running)  echo -e "  ${YELLOW}●${RESET} $label (running, no healthcheck)" ;;
        *)        echo -e "  ${RED}●${RESET} $label ($st)" ;;
      esac
    else
      echo -e "  ${RED}○${RESET} $label (not found)"
    fi
  done
}

cmd_logs() {
  check_deps
  local svc="${1:-}"
  if [[ -n "$svc" ]]; then
    # Map short names to service names in compose
    case "$svc" in
      nodejs|node)          svc="nodejs" ;;
      bridge|python*)       svc="python-bridge" ;;
      serial|reader)        svc="serial-reader" ;;
      mongo|mongodb)        svc="mongodb" ;;
    esac
    docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" logs -f "$svc"
  else
    docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" logs -f
  fi
}

cmd_seed() {
  header "Seeding sample data"
  check_deps
  if ! docker inspect aquapro_nodejs &>/dev/null; then
    error "Node.js container is not running. Start first: ./aquapro.sh start"
    exit 1
  fi
  docker exec aquapro_nodejs node seed.js
  success "Sample data inserted into MongoDB."
}

cmd_reset() {
  header "FULL RESET"
  warn "This will delete ALL data (MongoDB volumes). This cannot be undone."
  read -rp "Type YES to confirm: " confirm
  if [[ "$confirm" != "YES" ]]; then
    info "Cancelled."
    exit 0
  fi
  check_deps
  docker-compose -f "$COMPOSE_FILE" -p "$PROJECT_NAME" down -v
  success "All containers and volumes removed."
}

cmd_shell() {
  check_deps
  local svc="${1:-nodejs}"
  local container
  case "$svc" in
    nodejs|node)     container="aquapro_nodejs" ;;
    bridge|python*)  container="aquapro_python_bridge" ;;
    serial|reader)   container="aquapro_serial_reader" ;;
    mongo|mongodb)   container="aquapro_mongodb" ;;
    *)               container="$svc" ;;
  esac
  info "Opening shell in $container …"
  docker exec -it "$container" bash 2>/dev/null || \
  docker exec -it "$container" sh
}

cmd_ip() {
  local ip
  ip=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")
  echo -e "${BOLD}Jetson LAN IP:${RESET} $ip"
  echo -e "${BOLD}Dashboard:${RESET}     http://${ip}:5000"
}

cmd_help() {
  sed -n '3,20p' "$0" | sed 's/#  //' | sed 's/#//'
}

# ── Dispatcher ───────────────────────────────────────────────────────────────
case "${1:-help}" in
  start)   cmd_start ;;
  stop)    cmd_stop ;;
  restart) cmd_restart ;;
  status)  cmd_status ;;
  logs)    cmd_logs "${2:-}" ;;
  seed)    cmd_seed ;;
  reset)   cmd_reset ;;
  shell)   cmd_shell "${2:-nodejs}" ;;
  ip)      cmd_ip ;;
  help|--help|-h) cmd_help ;;
  *)
    error "Unknown command: $1"
    cmd_help
    exit 1
    ;;
esac
