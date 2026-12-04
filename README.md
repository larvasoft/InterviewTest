# Service Pulse dashboard

FastAPI analytics dashboard for the eight services in `service_usage.json`.

## Run locally

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload
```

Open <http://127.0.0.1:8000>. Interactive API documentation is at <http://127.0.0.1:8000/docs>.

## API

- `GET /api/services` returns available service and region filter values.
- `GET /api/analytics?service=all&region=all&days=30` returns summary metrics, daily trend, service and region comparisons, and the recent deterioration insight. Replace `service=all` with a service name such as `search` to filter. `days` accepts 7–30.

The deterioration insight compares each service's latest seven available days with the preceding seven. It is shown only when both request-weighted error rate and mean observed p95 increased. This is a historical comparison, not a live alert or an SLA assessment.

## Enable HTTPS with Let's Encrypt on Ubuntu

The project includes a one-shot Ubuntu deployment script. Prerequisites:

- Ubuntu server with `systemd`, internet access, and a user that can run `sudo`.
- Project files copied to a directory the `www-data` user can access (for example `/opt/service-pulse`), with `main.py`, `service_usage.json`, `requirements.txt`, `nginx.conf`, `static/`, and `templates/` in the same directory.
- A public DNS hostname pointed at the server (default: `test.divyastrasolutions.com`; any configured IPv6 `AAAA` record must also point there).
- Inbound ports 80 and 443 allowed by the server/provider firewall. Let's Encrypt's HTTP-01 challenge uses port 80.
- An email address for Let's Encrypt registration and certificate notices.

From the project directory, run this single command:

```bash
sudo bash deploy_ubuntu.sh
```

The script interactively asks for the public domain, FastAPI port (default `8000`; valid range `1024`–`65535`, with ports `80` and `443` reserved for Nginx), and registration email. It installs Python, Nginx, and Snap prerequisites; creates a virtual environment; installs the FastAPI requirements; runs the unit tests; starts the app as a systemd service bound to `127.0.0.1:<port>`; enables the Nginx reverse proxy; installs Certbot; obtains the certificate; redirects HTTP to HTTPS; checks the HTTPS API response; and checks automatic renewal. Certbot updates the active Nginx site with the certificate paths and HTTPS settings.

After deployment, inspect app logs with `sudo journalctl -u service-pulse -f`. Check renewal later with:

```bash
sudo certbot renew --dry-run
```
