# Implementation Plan: Eight-Service Analytics Dashboard

## Overview

Build a FastAPI application that reads `service_usage.json` and serves an analytics dashboard for its eight services. The dashboard will show request volume, errors, observed p95 latency, cost, daily trends, service comparisons, regional summaries, and one compact, data-backed highlight when a service is worsening. Filters will call a FastAPI endpoint so selecting a service changes the analytics returned to the page.

## What the dataset contains

- 241 records covering October 1–30, 2026.
- Eight services and four regions.
- Fields: date, service, region, requests, errors, p95 latency in milliseconds, and USD cost.
- Some service/date pairs have records from multiple regions, so request, error, and cost totals must sum across rows. p95 values are observations and will be labeled as averages when summarized.
- Comparing October 17–23 with October 24–30, `search` has the strongest concurrent deterioration: its request-weighted error rate rose from 0.84% to 2.69% (+1.85 percentage points), and its mean observed p95 rose from 330.9 ms to 1,058.7 ms (+220%). Daily search latency and error rate also climb through the last ten days. The dashboard can surface this as a historical comparison with its dates and metric changes.

## Architecture decisions

- Use FastAPI to serve the HTML dashboard and JSON analytics from one local application.
- Resolve the dataset path relative to `main.py`, so startup does not depend on the shell's current directory.
- Provide `GET /api/services` to populate service and region filter options from the dataset.
- Provide `GET /api/analytics?service=all&region=all&days=30`; accepting a service name filters the returned summary, trend, and breakdown to that service. Validate filter values against the dataset.
- Include a compact deterioration insight by comparing each service's latest seven available days with the preceding seven days. Only highlight a service when both its request-weighted error rate and mean observed p95 increase; include both date windows and deltas. Suppress the insight if there is not enough history or no service meets that condition.
- Use a lightweight HTML, CSS, and JavaScript frontend with inline SVG charts, avoiding a separate frontend build step or chart dependency.
- Default to the latest 30 days in the supplied dataset, and show the actual date coverage rather than implying the file contains live telemetry.

## Task list

### Phase 1: Data API

- [x] Add typed data and response models, load the JSON records, and aggregate totals and daily trends.
- [x] Add `/api/services` and the filterable `/api/analytics` endpoint for service, region, and 7/14/30-day windows.
- [x] Return a data-derived worsening-service insight when both error rate and p95 have risen across two complete seven-day periods.

**Acceptance criteria:** the unfiltered response covers all eight services; a named `service` query returns analytics for that service; invalid filters return a clear client error; totals aggregate multi-region records correctly.

**Files:** `main.py`, `requirements.txt`

### Phase 2: Dashboard

- [x] Add a responsive dashboard page with date, region, and service controls.
- [x] Render headline metrics, daily request/error trends, service comparisons, and regional activity from API responses.
- [x] Show the worsening-service insight as one compact callout with the service, compared dates, and observed deltas.
- [x] Add loading, empty, and API error states, and make filter controls keyboard accessible.

**Acceptance criteria:** the default view shows all eight services; changing the service control requests `/api/analytics` with that service and updates the dashboard; when the supplied data is unfiltered, the insight identifies `search` and reports its October 17–23 to October 24–30 changes (error rate +1.85 percentage points; mean observed p95 +220%); chart and table labels describe the aggregated source data accurately.

**Files:** `templates/dashboard.html`, `static/styles.css`, `static/dashboard.js`

### Phase 3: Run instructions and review

- [x] Document installation and the local FastAPI run command.
- [x] Review route/filter behavior, data aggregation, and responsive/accessibility details against the acceptance criteria.

**Files:** `README.md`

## Dependencies and order

The API defines the data shape first. The dashboard then consumes that API contract. Run instructions come after the application structure is settled.

## Risks and handling

| Risk | Handling |
| --- | --- |
| A p95 value cannot be combined across regions by summing. | Report a clearly labeled arithmetic mean of observed p95 values. |
| The JSON contains historical data rather than current live metrics. | Show the source date range and avoid live-status claims. |
| Some service/date pairs have multiple regional rows. | Sum counts and cost across matching rows; preserve per-observation p95 semantics. |

## Scope note

This plan does not add or run automated tests. The implementation will follow the existing dataset and the criteria above; test execution can be added if requested.

---

# Feature Plan: Custom Date Range and Service Search

## Overview

Extend the dashboard filters so a user can choose an inclusive start/end date and search the service list by name. Both controls should work together and update the displayed analytics through the existing FastAPI endpoint. The available source data spans October 1–30, 2026.

## API and interaction decisions

- Extend `GET /api/services` with the earliest and latest dates in the loaded data, so the date inputs can show valid bounds.
- Extend `GET /api/analytics` with optional `start_date`, `end_date`, and case-insensitive `search` parameters. Keep the existing `service`, `region`, and `days` parameters for compatibility and quick date presets.
- Treat custom start and end dates as inclusive. Require both together, validate that start is not after end, and reject dates outside available data with a clear 422 response. When no custom dates are supplied, continue to use the existing `days` window.
- Interpret `search` as a case-insensitive substring match against normalized service names. Apply it alongside exact service and region filters; an unmatched search returns an empty result with zero totals.
- Apply active filters consistently to headline metrics, daily trend, service and region breakdowns, and record counts. Keep the deterioration callout clearly labeled with the comparison dates it uses.
- Provide quick 7-, 14-, and 30-day presets plus two date inputs; typing in search should be debounced and have a clear action.

## Tasks

### Phase 1: API filters

- [ ] Include dataset date bounds in `/api/services`.
- [ ] Add inclusive custom date filtering and validated service-name search to `/api/analytics`.
- [ ] Define deterministic precedence: custom dates replace the `days` window; exact service and substring search combine as an intersection.

**Acceptance criteria:** valid custom dates return only matching rows; one missing date, reversed dates, or out-of-range dates return a clear client error; search is case-insensitive; no-match search returns a valid empty analytics response; existing service and region filters continue to work.

**Files:** `main.py`

### Phase 2: Dashboard controls

- [ ] Replace the date-only preset selector with quick presets and accessible start/end date controls initialized to the dataset bounds.
- [ ] Add a service search input with a clear button and short debounce; preserve exact service selection and show the active search/filter context.
- [ ] Reload analytics when dates, search, service, or region change; handle invalid ranges and empty results visibly.

**Acceptance criteria:** date selection and search can be combined; changing either updates the dashboard from the API; clearing search restores the unfiltered service list; controls work by keyboard and at mobile widths.

**Files:** `templates/dashboard.html`, `static/styles.css`, `static/dashboard.js`

### Phase 3: Run guidance

- [ ] Update the API examples in the README with a custom date range and service search.

**Files:** `README.md`

## Dependencies and sequence

Extend and define the API contract first, then connect the date and search controls to it, then update the usage examples.
