#!/usr/bin/env bash
set -euo pipefail

echo "========================================================="
echo "  WorkPulse ERP - DigitalOcean Ubuntu Setup (Port 5050)"
echo "========================================================="

# Ensure NVM / Node / PM2 are loaded in non-interactive bash
export NVM_DIR="${HOME}/.nvm"
if [ -s "${NVM_DIR}/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "${NVM_DIR}/nvm.sh"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js not found in PATH."
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: npm not found in PATH."
  exit 1
fi
if ! command -v pm2 >/dev/null 2>&1; then
  echo "Installing pm2 globally..."
  npm install -g pm2
fi

APP_ROOT="/var/www/workpulse"
BACKEND_DIR="${APP_ROOT}/backend"
FRONTEND_DIR="${APP_ROOT}/frontend"
PORT_NUM="5050"

echo "[1/5] Preparing ${APP_ROOT}..."
mkdir -p "${APP_ROOT}"
cd "${APP_ROOT}"

if [ -d "${BACKEND_DIR}/.git" ]; then
  echo "Updating existing backend repo..."
  git -C "${BACKEND_DIR}" pull origin main
else
  git clone https://github.com/selvamanid2004-dot/salary-slip-backend.git "${BACKEND_DIR}"
fi

if [ -d "${FRONTEND_DIR}/.git" ]; then
  echo "Updating existing frontend repo..."
  git -C "${FRONTEND_DIR}" pull origin main
else
  git clone https://github.com/selvamanid2004-dot/salary-slip-frontend.git "${FRONTEND_DIR}"
fi

echo "[2/5] Installing backend dependencies..."
cd "${BACKEND_DIR}"
npm install --omit=dev

echo "[3/5] Installing & building frontend (512MB safe mode)..."
cd "${FRONTEND_DIR}"
npm install
NODE_OPTIONS="--max-old-space-size=512" npm run build

echo "[4/5] Configuring ${BACKEND_DIR}/.env..."
if [ ! -f "${BACKEND_DIR}/.env" ]; then
  read -r -p "Enter DB_HOST [gateway01.ap-southeast-1.prod.aws.tidbcloud.com]: " INPUT_DB_HOST < /dev/tty
  DB_HOST="${INPUT_DB_HOST:-gateway01.ap-southeast-1.prod.aws.tidbcloud.com}"

  read -r -p "Enter DB_PORT [4000]: " INPUT_DB_PORT < /dev/tty
  DB_PORT="${INPUT_DB_PORT:-4000}"

  read -r -p "Enter DB_NAME [salary_slip]: " INPUT_DB_NAME < /dev/tty
  DB_NAME="${INPUT_DB_NAME:-salary_slip}"

  read -r -p "Enter DB_USER (from your local backend/.env): " DB_USER < /dev/tty
  while [ -z "${DB_USER}" ]; do
    read -r -p "DB_USER cannot be empty. Enter DB_USER: " DB_USER < /dev/tty
  done

  read -r -s -p "Enter DB_PASSWORD (hidden input): " DB_PASSWORD < /dev/tty
  echo ""
  while [ -z "${DB_PASSWORD}" ]; do
    read -r -s -p "DB_PASSWORD cannot be empty. Enter DB_PASSWORD: " DB_PASSWORD < /dev/tty
    echo ""
  done

  JWT_SECRET="$(openssl rand -hex 32 2>/dev/null || node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"

  cat > "${BACKEND_DIR}/.env" <<EOF
PORT=${PORT_NUM}
NODE_ENV=production

DB_HOST=${DB_HOST}
DB_PORT=${DB_PORT}
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASSWORD}
DB_NAME=${DB_NAME}
DB_SSL=true

JWT_SECRET=${JWT_SECRET}
LOG_LEVEL=info
EOF
  chmod 600 "${BACKEND_DIR}/.env"
  echo "Created ${BACKEND_DIR}/.env safely."
else
  echo "Existing ${BACKEND_DIR}/.env found — keeping existing database credentials."
fi

echo "[5/5] Starting PM2 service 'workpulse-erp' on port ${PORT_NUM}..."
cd "${BACKEND_DIR}"
pm2 delete workpulse-erp >/dev/null 2>&1 || true
NODE_ENV=production PORT="${PORT_NUM}" pm2 start src/server.js --name workpulse-erp --update-env
pm2 save

echo "Checking server health..."
HEALTH_OK=0
for i in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${PORT_NUM}/api/health" > /tmp/workpulse_health.json 2>/dev/null; then
    if grep -q '"isMySQL":true' /tmp/workpulse_health.json; then
      HEALTH_OK=1
      break
    fi
  fi
  sleep 2
done

PUBLIC_IP="$(curl -fsS -4 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
echo ""
echo "========================================================="
cat /tmp/workpulse_health.json 2>/dev/null || true
echo ""
if [ "${HEALTH_OK}" -eq 1 ]; then
  echo "SUCCESS! Software is LIVE and connected to TiDB Cloud!"
  echo "Shareable Link: http://${PUBLIC_IP}:${PORT_NUM}"
else
  echo "PM2 started. Check logs with: pm2 logs workpulse-erp --lines 40"
  echo "URL: http://${PUBLIC_IP}:${PORT_NUM}"
fi
echo "========================================================="
