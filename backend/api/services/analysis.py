"""Orchestrates one route analysis: geocode, route, sample, forecast, classify, rank."""

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import httpx

from .errors import InvalidInput
from .geo import METERS_PER_MILE, haversine_m, simplify
from .geocoding import Place, geocode
from .heatmap import HEATMAP_HOURS, build_heatmap, corridor_grid
from .http import make_client
from .recommender import RankedRoute, recommend, route_metrics
from .risk import Risk, assess
from .routing import Route, SamplePoint, get_route_options, sample_checkpoints
from .weather import HourlySeries, conditions_at, fetch_forecasts, location_key

# Open-Meteo serves 16 forecast days; keep a day of margin.
FORECAST_HORIZON = timedelta(days=15)
MAX_PAST_DEPARTURE = timedelta(hours=1)
GEOMETRY_TOLERANCE_DEG = 0.0003  # ~30 m; invisible on the map, cuts payload by ~90%


@dataclass(frozen=True)
class LocationInput:
    label: str
    lat: float | None = None
    lng: float | None = None


@dataclass(frozen=True)
class AnalysisRequest:
    origin: LocationInput
    destination: LocationInput
    departure: datetime
    load_lb: float
    interval_miles: int


async def _resolve(client: httpx.AsyncClient, location: LocationInput) -> Place:
    if location.lat is not None and location.lng is not None:
        return Place(label=location.label, lat=location.lat, lng=location.lng)
    return await geocode(client, location.label)


def _check_forecast_window(departure: datetime, routes: list[Route]) -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    departure = departure.astimezone(timezone.utc)  # forecasts are requested in UTC
    if departure < now - MAX_PAST_DEPARTURE:
        raise InvalidInput("Departure time is in the past. Choose a time from now on.")
    longest = max(r.duration_s for r in routes)
    window_end = departure + max(timedelta(seconds=longest), timedelta(hours=HEATMAP_HOURS)) + timedelta(hours=1)
    if window_end > now + FORECAST_HORIZON:
        raise InvalidInput("Forecasts reach about two weeks ahead. Choose an earlier departure.")
    return departure, window_end


def _checkpoint(index: int, point: SamplePoint, series: HourlySeries, load_lb: float) -> dict:
    c = conditions_at(series, point.eta)
    risk = assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, load_lb)
    return {
        "index": index,
        "lat": round(point.lat, 5),
        "lng": round(point.lng, 5),
        "mile": round(point.mile, 1),
        "eta": point.eta.isoformat(),
        "wind_mph": round(c.wind_mph, 1),
        "gust_mph": round(c.gust_mph, 1),
        "rain_in_hr": round(c.rain_in_hr, 2),
        "snow_in_hr": round(c.snow_in_hr, 2),
        "base_risk": risk.base.key,
        "final_risk": risk.final.key,
        "load_override": risk.load_override,
        "override_reason": risk.override_reason,
        "drivers": list(risk.drivers),
    }


def _route_payload(route: Route, checkpoints: list[dict], departure: datetime) -> tuple[dict, RankedRoute]:
    metrics = route_metrics([(cp["mile"], Risk[cp["final_risk"].upper()]) for cp in checkpoints])
    simplified = simplify(route.coords, GEOMETRY_TOLERANCE_DEG)
    payload = {
        "id": route.id,
        "geometry": {
            "type": "LineString",
            "coordinates": [[round(lng, 5), round(lat, 5)] for lng, lat in simplified],
        },
        "distance_miles": round(route.distance_m / METERS_PER_MILE, 1),
        "duration_s": round(route.duration_s),
        "arrival": (departure + timedelta(seconds=route.duration_s)).isoformat(),
        "summary": {
            "miles_by_risk": {level.key: round(m, 1) for level, m in metrics.miles_by_risk.items()},
            "average_risk": round(metrics.average_risk, 2),
            "load_override_count": sum(cp["load_override"] for cp in checkpoints),
        },
        "checkpoints": checkpoints,
    }
    return payload, RankedRoute(id=route.id, metrics=metrics, duration_s=route.duration_s)


async def _analyze(req: AnalysisRequest) -> dict:
    async with make_client() as client:
        origin, destination = await asyncio.gather(_resolve(client, req.origin), _resolve(client, req.destination))
        if haversine_m((origin.lng, origin.lat), (destination.lng, destination.lat)) < METERS_PER_MILE:
            raise InvalidInput("Origin and destination are less than a mile apart.")

        routes = await get_route_options(client, (origin.lng, origin.lat), (destination.lng, destination.lat))
        departure, window_end = _check_forecast_window(req.departure, routes)

        samples = {r.id: sample_checkpoints(r, req.interval_miles, departure) for r in routes}
        grid, cell_deg = corridor_grid(routes)
        coords = [(p.lng, p.lat) for pts in samples.values() for p in pts] + grid
        series = await fetch_forecasts(client, coords, departure.date(), window_end.date())

    route_payloads, ranked = [], []
    for route in routes:
        checkpoints = [
            _checkpoint(i, p, series[location_key((p.lng, p.lat))], req.load_lb)
            for i, p in enumerate(samples[route.id])
        ]
        payload, rank_input = _route_payload(route, checkpoints, departure)
        route_payloads.append(payload)
        ranked.append(rank_input)

    rec = recommend(ranked)
    heatmap_start = departure.replace(minute=0, second=0, microsecond=0)
    return {
        "origin": {"label": origin.label, "lat": origin.lat, "lng": origin.lng},
        "destination": {"label": destination.label, "lat": destination.lat, "lng": destination.lng},
        "departure": departure.isoformat(),
        "load_lb": req.load_lb,
        "interval_miles": req.interval_miles,
        "recommendation": {
            "route_id": rec.route_id,
            "order": rec.order,
            "reason": rec.reason,
            "unsafe": rec.unsafe,
        },
        "routes": route_payloads,
        "heatmap": build_heatmap(grid, cell_deg, series, heatmap_start),
    }


def analyze(req: AnalysisRequest) -> dict:
    return asyncio.run(_analyze(req))
