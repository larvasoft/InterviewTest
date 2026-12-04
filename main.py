from __future__ import annotations

import json
from collections import defaultdict
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, field_validator

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "service_usage.json"


class UsageRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    service: str
    region: str
    requests: int
    errors: int
    p95_ms: float | None
    cost_usd: float

    @field_validator("service", mode="before")
    @classmethod
    def normalize_service(cls, value: object) -> object:
        return value.strip().casefold() if isinstance(value, str) else value


class Summary(BaseModel):
    requests: int
    errors: int
    error_rate_pct: float
    mean_p95_ms: float | None
    cost_usd: float


class ServiceMetric(Summary):
    service: str


class RegionMetric(Summary):
    region: str


class DailyMetric(BaseModel):
    date: date
    requests: int
    errors: int
    mean_p95_ms: float | None


class DeteriorationInsight(BaseModel):
    service: str
    prior_start: date
    prior_end: date
    recent_start: date
    recent_end: date
    prior_error_rate_pct: float
    recent_error_rate_pct: float
    error_rate_change_pp: float
    prior_mean_p95_ms: float
    recent_mean_p95_ms: float
    p95_change_pct: float


class AnalyticsResponse(BaseModel):
    summary: Summary
    trend: list[DailyMetric]
    services: list[ServiceMetric]
    regions: list[RegionMetric]
    deterioration: DeteriorationInsight | None
    start_date: date
    end_date: date
    rows: int


@lru_cache(maxsize=1)
def load_records() -> tuple[UsageRecord, ...]:
    with DATA_FILE.open(encoding="utf-8") as data_file:
        raw_records = json.load(data_file)
    return tuple(UsageRecord.model_validate(item) for item in raw_records)


def summarize(records: list[UsageRecord]) -> Summary:
    requests = sum(record.requests for record in records)
    errors = sum(record.errors for record in records)
    observed_p95 = [record.p95_ms for record in records if record.p95_ms is not None]
    return Summary(
        requests=requests,
        errors=errors,
        error_rate_pct=round(errors / requests * 100, 3) if requests else 0,
        mean_p95_ms=round(sum(observed_p95) / len(observed_p95), 1) if observed_p95 else None,
        cost_usd=round(sum(record.cost_usd for record in records), 2),
    )


def find_deterioration(records: list[UsageRecord]) -> DeteriorationInsight | None:
    if not records:
        return None
    latest = max(record.date for record in records)
    recent_start = latest - timedelta(days=6)
    prior_end = recent_start - timedelta(days=1)
    prior_start = prior_end - timedelta(days=6)
    candidates: list[DeteriorationInsight] = []

    for service in sorted({record.service for record in records}):
        prior = [r for r in records if r.service == service and prior_start <= r.date <= prior_end]
        recent = [r for r in records if r.service == service and recent_start <= r.date <= latest]
        if not prior or not recent:
            continue
        prior_summary, recent_summary = summarize(prior), summarize(recent)
        if prior_summary.mean_p95_ms is None or recent_summary.mean_p95_ms is None:
            continue
        if recent_summary.error_rate_pct <= prior_summary.error_rate_pct or recent_summary.mean_p95_ms <= prior_summary.mean_p95_ms:
            continue
        candidates.append(DeteriorationInsight(
            service=service, prior_start=prior_start, prior_end=prior_end,
            recent_start=recent_start, recent_end=latest,
            prior_error_rate_pct=prior_summary.error_rate_pct,
            recent_error_rate_pct=recent_summary.error_rate_pct,
            error_rate_change_pp=round(recent_summary.error_rate_pct - prior_summary.error_rate_pct, 3),
            prior_mean_p95_ms=prior_summary.mean_p95_ms,
            recent_mean_p95_ms=recent_summary.mean_p95_ms,
            p95_change_pct=round((recent_summary.mean_p95_ms / prior_summary.mean_p95_ms - 1) * 100, 1)
            if prior_summary.mean_p95_ms else 0,
        ))
    return max(candidates, key=lambda item: item.error_rate_change_pp, default=None)


app = FastAPI(title="Service Pulse", description="Historical analytics for eight services")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.get("/", include_in_schema=False)
def dashboard() -> FileResponse:
    return FileResponse(ROOT / "templates" / "dashboard.html")


@app.get("/api/services")
def get_services() -> dict[str, list[str]]:
    records = load_records()
    return {
        "services": sorted({record.service for record in records}),
        "regions": sorted({record.region for record in records}),
    }


@app.get("/api/analytics", response_model=AnalyticsResponse)
def get_analytics(
    service: Annotated[str, Query(description="Service name, or 'all'")] = "all",
    region: Annotated[str, Query(description="Region name, or 'all'")] = "all",
    days: Annotated[int, Query(ge=7, le=30)] = 30,
) -> AnalyticsResponse:
    records = list(load_records())
    known_services = {record.service for record in records}
    known_regions = {record.region for record in records}
    if service != "all" and service not in known_services:
        raise HTTPException(status_code=404, detail=f"Unknown service: {service}")
    if region != "all" and region not in known_regions:
        raise HTTPException(status_code=404, detail=f"Unknown region: {region}")

    latest = max(record.date for record in records)
    start = max(min(record.date for record in records), latest - timedelta(days=days - 1))
    date_records = [record for record in records if start <= record.date <= latest]
    filtered = [record for record in date_records
                if (service == "all" or record.service == service)
                and (region == "all" or record.region == region)]

    by_date: dict[date, list[UsageRecord]] = defaultdict(list)
    by_service: dict[str, list[UsageRecord]] = defaultdict(list)
    by_region: dict[str, list[UsageRecord]] = defaultdict(list)
    for record in filtered:
        by_date[record.date].append(record)
        by_service[record.service].append(record)
        by_region[record.region].append(record)

    trend = [DailyMetric(date=day, requests=sum(r.requests for r in rows),
                         errors=sum(r.errors for r in rows),
                         mean_p95_ms=summarize(rows).mean_p95_ms)
             for day, rows in sorted(by_date.items())]
    services = [ServiceMetric(service=name, **summarize(rows).model_dump())
                for name, rows in sorted(by_service.items())]
    regions = [RegionMetric(region=name, **summarize(rows).model_dump())
               for name, rows in sorted(by_region.items())]
    comparison_records = [r for r in records if region == "all" or r.region == region]

    return AnalyticsResponse(
        summary=summarize(filtered), trend=trend, services=services, regions=regions,
        deterioration=find_deterioration(comparison_records), start_date=start,
        end_date=latest, rows=len(filtered),
    )
