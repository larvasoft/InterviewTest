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
