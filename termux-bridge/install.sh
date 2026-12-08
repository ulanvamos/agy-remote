#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

INSTALL_DIR="${HOME}/.agy-bridge"
BIN_PATH="${PREFIX:-/usr/local}/bin/agy-bridge"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> AGY Remote Termux Bridge kuruluyor..."

if ! command -v python3 >/dev/null 2>&1; then
  echo "==> python3 kuruluyor..."
  pkg update -y && pkg install -y python
fi

mkdir -p "${INSTALL_DIR}"
cp "${SCRIPT_DIR}/agy_bridge.py" "${INSTALL_DIR}/agy_bridge.py"
chmod +x "${INSTALL_DIR}/agy_bridge.py"

if [ -d "${SCRIPT_DIR}/../android-app/app/src/main/assets/ui" ]; then
  rm -rf "${INSTALL_DIR}/ui"
  cp -r "${SCRIPT_DIR}/../android-app/app/src/main/assets/ui" "${INSTALL_DIR}/ui"
fi

cat > "${BIN_PATH}" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

DATA_DIR="${HOME}/.agy-bridge"
PID_FILE="${DATA_DIR}/bridge.pid"
LOG_FILE="${DATA_DIR}/bridge.log"
HOST="${AGY_BRIDGE_HOST:-127.0.0.1}"
PORT="${AGY_BRIDGE_PORT:-8787}"
TOKEN="${AGY_BRIDGE_TOKEN:-}"

is_running() {
  if [ -f "${PID_FILE}" ]; then
    local pid
    pid="$(cat "${PID_FILE}")"
    if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

case "${1:-start}" in
  start)
    if is_running; then
      echo "agy-bridge zaten çalışıyor (PID $(cat "${PID_FILE}")) -> http://${HOST}:${PORT}"
      exit 0
    fi
    command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true
    mkdir -p "${DATA_DIR}"
    nohup python3 "${DATA_DIR}/agy_bridge.py" --host "${HOST}" --port "${PORT}" --token "${TOKEN}" > "${LOG_FILE}" 2>&1 &
    echo $! > "${PID_FILE}"
    sleep 0.5
    if is_running; then
      echo "agy-bridge başlatıldı (PID $(cat "${PID_FILE}")) -> http://${HOST}:${PORT}"
    else
      echo "agy-bridge başlatılamadı! Log:"
      cat "${LOG_FILE}"
      exit 1
    fi
    ;;
  stop)
    if is_running; then
      kill "$(cat "${PID_FILE}")" 2>/dev/null || true
      rm -f "${PID_FILE}"
      echo "agy-bridge durduruldu."
    else
      rm -f "${PID_FILE}"
      echo "agy-bridge zaten çalışmıyor."
    fi
    command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock || true
    ;;
  restart)
    "$0" stop || true
    sleep 0.4
    "$0" start
    ;;
  status)
    if is_running; then
      echo "RUNNING (PID $(cat "${PID_FILE}")) -> http://${HOST}:${PORT}"
    else
      echo "STOPPED"
      exit 1
    fi
    ;;
  logs)
    tail -n 60 -f "${LOG_FILE}"
    ;;
  fg)
    exec python3 "${DATA_DIR}/agy_bridge.py" --host "${HOST}" --port "${PORT}" --token "${TOKEN}"
    ;;
  *)
    echo "Kullanım: agy-bridge {start|stop|restart|status|logs|fg}"
    exit 1
    ;;
esac
EOF

chmod +x "${BIN_PATH}"

# Android APK'nın tek tıkla Termux servisini başlatabilmesi için external apps izni
mkdir -p "${HOME}/.termux"
PROPS="${HOME}/.termux/termux.properties"
if [ ! -f "${PROPS}" ] || ! grep -q "^allow-external-apps\s*=\s*true" "${PROPS}"; then
  echo "allow-external-apps = true" >> "${PROPS}"
  echo "==> ~/.termux/termux.properties içine allow-external-apps = true eklendi."
fi

# Termux:Boot desteği (opsiyonel otomatik başlatma)
mkdir -p "${HOME}/.termux/boot"
cat > "${HOME}/.termux/boot/start-agy-bridge.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock || true
agy-bridge start
EOF
chmod +x "${HOME}/.termux/boot/start-agy-bridge.sh"

echo ""
echo "✅ Kurulum tamamlandı!"
echo "   Başlatmak için : agy-bridge start"
echo "   Durum kontrol  : agy-bridge status"
echo "   Logları izle   : agy-bridge logs"
echo ""
echo "Not: Termux'u bir kez kapatıp açarsan allow-external-apps ayarı aktif olur"
echo "     ve AGY Remote Android uygulaması köprüyü tek tıkla başlatabilir."
