"""Hourly forecasts from Open-Meteo, batched per request and cached per location."""

import asyncio
import math
from dataclasses import dataclass
from datetime import date, datetime, timezone

import httpx
from django.conf import settings
from django.core.cache import cache

from .errors import ProviderUnavailable
from .geo import Coord
from .http import get_json

LOCATIONS_PER_REQUEST = 50
# Open-Meteo rejects bursts of parallel requests from one client ("Too many concurrent requests").
MAX_CONCURRENT_REQUESTS = 2
RETRY_DELAY_SECONDS = 1.5
HOURLY_FIELDS = "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"


@dataclass(frozen=True)
class HourlySeries:
    start_epoch_h: int  # first hour, as hours since the Unix epoch (UTC)
    wind_mph: tuple[float, ...]
    gust_mph: tuple[float, ...]
    rain_in: tuple[float, ...]  # liquid rain + showers in the preceding hour
    snow_in: tuple[float, ...]  # snowfall in the preceding hour


@dataclass(frozen=True)
class Conditions:
    wind_mph: float
    gust_mph: float
    rain_in_hr: float
    snow_in_hr: float


def location_key(coord: Coord) -> tuple[float, float]:
    # ~1 km grid: finer than the forecast model resolution, coarse enough to share cache hits.
    return (round(coord[0], 2), round(coord[1], 2))


def _epoch_hours(moment: datetime) -> float:
    return moment.timestamp() / 3600


def _value(values: tuple[float, ...], index: int) -> float:
    index = min(max(index, 0), len(values) - 1)
    return values[index] or 0.0


def conditions_at(series: HourlySeries, moment: datetime) -> Conditions:
    """Forecast at an exact moment.

    Wind is an instantaneous value, so it is interpolated between the two
    surrounding hours. Rain and snow are totals over the hour ending at each
    timestamp, so the moment takes the bucket that contains it.
    """
    offset = _epoch_hours(moment) - series.start_epoch_h
    lower = math.floor(offset)
    frac = offset - lower

    def interpolate(values):
        return _value(values, lower) * (1 - frac) + _value(values, lower + 1) * frac

    bucket = math.ceil(offset)
    return Conditions(
        wind_mph=interpolate(series.wind_mph),
        gust_mph=interpolate(series.gust_mph),
        rain_in_hr=_value(series.rain_in, bucket),
        snow_in_hr=_value(series.snow_in, bucket),
    )


def _parse_location(payload: dict) -> HourlySeries:
    hourly = payload["hourly"]
    first = datetime.fromisoformat(hourly["time"][0]).replace(tzinfo=timezone.utc)
    rain = hourly["rain"]
    showers = hourly.get("showers") or [0.0] * len(rain)
    return HourlySeries(
        start_epoch_h=round(_epoch_hours(first)),
        wind_mph=tuple(v or 0.0 for v in hourly["wind_speed_10m"]),
        gust_mph=tuple(v or 0.0 for v in hourly["wind_gusts_10m"]),
        rain_in=tuple((r or 0.0) + (s or 0.0) for r, s in zip(rain, showers)),
        snow_in=tuple(v or 0.0 for v in hourly["snowfall"]),
    )


async def _fetch_batch(client: httpx.AsyncClient, keys: list[tuple[float, float]], start: date, end: date):
    params = {
        "latitude": ",".join(f"{lat:.2f}" for _, lat in keys),
        "longitude": ",".join(f"{lng:.2f}" for lng, _ in keys),
        "hourly": HOURLY_FIELDS,
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "GMT",
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
    }
    if settings.OPEN_METEO_API_KEY:
        params["apikey"] = settings.OPEN_METEO_API_KEY
    url = f"{settings.OPEN_METEO_BASE_URL}/v1/forecast"
    try:
        data = await get_json(client, url, params, "The weather service")
    except ProviderUnavailable as exc:
        if "concurrent" not in exc.message.lower():
            raise
        await asyncio.sleep(RETRY_DELAY_SECONDS)
        data = await get_json(client, url, params, "The weather service")
    if isinstance(data, dict) and data.get("error"):
        raise ProviderUnavailable(f"The weather service rejected the request: {data.get('reason', 'unknown')}")
    payloads = data if isinstance(data, list) else [data]
    if len(payloads) != len(keys):
        raise ProviderUnavailable("The weather service returned an incomplete forecast.")
    return {key: _parse_location(p) for key, p in zip(keys, payloads)}


async def fetch_forecasts(
    client: httpx.AsyncClient, coords: list[Coord], start: date, end: date
) -> dict[tuple[float, float], HourlySeries]:
    """Hourly series for every coordinate, keyed by `location_key`. Cached for a short TTL."""
    keys = list(dict.fromkeys(location_key(c) for c in coords))
    cache_ids = {key: f"om:{key[0]}:{key[1]}:{start}:{end}" for key in keys}
    cached = cache.get_many(list(cache_ids.values()))
    result = {key: cached[cid] for key, cid in cache_ids.items() if cid in cached}

    missing = [key for key in keys if key not in result]
    batches = [missing[i : i + LOCATIONS_PER_REQUEST] for i in range(0, len(missing), LOCATIONS_PER_REQUEST)]
    gate = asyncio.Semaphore(MAX_CONCURRENT_REQUESTS)

    async def limited(batch):
        async with gate:
            return await _fetch_batch(client, batch, start, end)

    for fetched in await asyncio.gather(*(limited(b) for b in batches)):
        result.update(fetched)
        cache.set_many({cache_ids[key]: series for key, series in fetched.items()})
    return result
