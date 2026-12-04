#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_NAME="service-pulse"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this script with sudo: sudo bash deploy_ubuntu.sh" >&2
  exit 1
fi

if [[ ! -f "${APP_DIR}/main.py" || ! -f "${APP_DIR}/service_usage.json" ]]; then
  echo "Run this script from the project directory containing main.py and service_usage.json." >&2
  exit 1
fi

read -r -p "Public domain [test.divyastrasolutions.com]: " input_domain
PUBLIC_DOMAIN="${input_domain:-test.divyastrasolutions.com}"
if [[ ! "${PUBLIC_DOMAIN}" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$ ]]; then
  echo "Enter a public hostname such as dashboard.example.com (without https://)." >&2
  exit 1
fi

read -r -p "FastAPI port [8000]: " input_port
APP_PORT="${input_port:-8000}"
if [[ ! "${APP_PORT}" =~ ^[0-9]{1,5}$ ]]; then
  echo "Enter a numeric port from 1 to 65535." >&2
  exit 1
fi
APP_PORT=$((10#${APP_PORT}))
if (( APP_PORT < 1024 || APP_PORT > 65535 || APP_PORT == 80 || APP_PORT == 443 )); then
  echo "Enter an unused port from 1024 to 65535, excluding Nginx ports 80 and 443." >&2
  exit 1
fi

if ! runuser -u www-data -- test -x "${APP_DIR}" || ! runuser -u www-data -- test -r "${APP_DIR}/service_usage.json"; then
  echo "The project directory and data file must be readable by www-data. Put the project under /opt/service-pulse or adjust its permissions." >&2
  exit 1
fi

if ! getent ahosts "${PUBLIC_DOMAIN}" >/dev/null; then
  echo "${PUBLIC_DOMAIN} does not resolve yet. Configure its DNS A/AAAA record, then retry." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y python3 python3-venv python3-pip nginx snapd curl

python3 -m venv "${APP_DIR}/.venv"
"${APP_DIR}/.venv/bin/python" -m pip install --upgrade pip
"${APP_DIR}/.venv/bin/pip" install -r "${APP_DIR}/requirements.txt"

cat >"/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=Service Pulse FastAPI dashboard
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=${APP_DIR}
Environment=PYTHONUNBUFFERED=1
ExecStart=${APP_DIR}/.venv/bin/uvicorn main:app --host 127.0.0.1 --port ${APP_PORT}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sed -e "s|__PUBLIC_DOMAIN__|${PUBLIC_DOMAIN}|g" \
    -e "s|__APP_PORT__|${APP_PORT}|g" \
    "${APP_DIR}/nginx.conf" > /etc/nginx/sites-available/service-pulse
ln -sfn /etc/nginx/sites-available/service-pulse /etc/nginx/sites-enabled/service-pulse
nginx -t
systemctl daemon-reload
systemctl enable --now "${SERVICE_NAME}"
"${APP_DIR}/.venv/bin/python" -m unittest discover -s "${APP_DIR}/tests" -v
systemctl enable --now nginx
systemctl reload nginx

for attempt in {1..30}; do
  if curl --fail --silent "http://127.0.0.1:${APP_PORT}/api/services" >/dev/null; then
    break
  fi
  sleep 1
done
if ! curl --fail --silent "http://127.0.0.1:${APP_PORT}/api/services" >/dev/null; then
  echo "FastAPI did not become ready. Recent service logs:" >&2
  journalctl -u "${SERVICE_NAME}" -n 50 --no-pager >&2
  exit 1
fi

systemctl enable --now snapd.socket
snap wait system seed.loaded
if ! snap list certbot >/dev/null 2>&1; then
  snap install --classic certbot
fi
ln -sfn /snap/bin/certbot /usr/local/bin/certbot

read -r -p "Email for Let's Encrypt certificate notices: " CERTBOT_EMAIL
if [[ ! "${CERTBOT_EMAIL}" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; then
  echo "Enter a valid email address for Let's Encrypt registration." >&2
  exit 1
fi

certbot --nginx --non-interactive --agree-tos --email "${CERTBOT_EMAIL}" --redirect -d "${PUBLIC_DOMAIN}"
certbot renew --dry-run

if ! curl --fail --silent "https://${PUBLIC_DOMAIN}/api/services" | python3 -c 'import json, sys; assert len(json.load(sys.stdin)["services"]) == 8'; then
  echo "HTTPS smoke check failed for the services endpoint." >&2
  exit 1
fi

echo "Deployment complete: https://${PUBLIC_DOMAIN} (FastAPI port ${APP_PORT})"
