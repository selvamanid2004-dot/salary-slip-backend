#!/usr/bin/env bash
set -euo pipefail

export NVM_DIR="${HOME}/.nvm"
if [ -s "${NVM_DIR}/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "${NVM_DIR}/nvm.sh"
fi

APP_ROOT="/var/www/workpulse"
echo "Updating WorkPulse ERP in ${APP_ROOT}..."

git -C "${APP_ROOT}/backend" pull origin main
cd "${APP_ROOT}/backend" && npm install --omit=dev

git -C "${APP_ROOT}/frontend" pull origin main
cd "${APP_ROOT}/frontend" && npm install && NODE_OPTIONS="--max-old-space-size=512" npm run build

pm2 restart workpulse-erp --update-env
pm2 save
sleep 3
curl -fsS "http://127.0.0.1:5050/api/health" || true
echo ""
echo "Update complete!"
