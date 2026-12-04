#!/usr/bin/env bash
set -Eeuo pipefail

DOMAIN="test.divyastrasolutions.com"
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

if ! runuser -u www-data -- test -x "${APP_DIR}" || ! runuser -u www-data -- test -r "${APP_DIR}/service_usage.json"; then
  echo "The project directory and data file must be readable by www-data. Put the project under /opt/service-pulse or adjust its permissions." >&2
  exit 1
fi

if ! getent ahosts "${DOMAIN}" >/dev/null; then
  echo "${DOMAIN} does not resolve yet. Configure its DNS A/AAAA record, then retry." >&2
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
ExecStart=${APP_DIR}/.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cp "${APP_DIR}/nginx.conf" /etc/nginx/sites-available/service-pulse
ln -sfn /etc/nginx/sites-available/service-pulse /etc/nginx/sites-enabled/service-pulse
nginx -t
systemctl daemon-reload
systemctl enable --now "${SERVICE_NAME}"
systemctl enable --now nginx
systemctl reload nginx

for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:8000/api/services >/dev/null; then
    break
  fi
  sleep 1
done
if ! curl --fail --silent http://127.0.0.1:8000/api/services >/dev/null; then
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
if [[ -z "${CERTBOT_EMAIL}" ]]; then
  echo "An email address is required to register the certificate." >&2
  exit 1
fi

certbot --nginx --non-interactive --agree-tos --email "${CERTBOT_EMAIL}" --redirect -d "${DOMAIN}"
certbot renew --dry-run

echo "Deployment complete: https://${DOMAIN}"
