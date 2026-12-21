"""Route options from OSRM and checkpoint sampling along a route polyline."""

import asyncio
import bisect
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import httpx
from django.conf import settings
from django.core.cache import cache

from .errors import NoRouteFound
from .geo import METERS_PER_MILE, Coord, haversine_m, lerp, offset_point, perpendicular_unit
from .http import get_json

ROUTE_COUNT = 3
# Detours longer than this multiple of the fastest route's duration are not useful options.
MAX_DETOUR_RATIO = 1.6
# Two routes sharing more than this fraction of their grid cells count as the same corridor.
MAX_OVERLAP = 0.85
OVERLAP_CELL_DEG = 0.05
MPH_TO_MPS = 0.44704


@dataclass
class Route:
    coords: list[Coord]
    seg_distance_m: list[float]
    seg_duration_s: list[float]
    id: str = ""
    cum_distance_m: list[float] = field(init=False)
    cum_duration_s: list[float] = field(init=False)

    def __post_init__(self):
        self.cum_distance_m = [0.0]
        self.cum_duration_s = [0.0]
        for d, t in zip(self.seg_distance_m, self.seg_duration_s):
            self.cum_distance_m.append(self.cum_distance_m[-1] + d)
            self.cum_duration_s.append(self.cum_duration_s[-1] + t)

    @property
    def distance_m(self) -> float:
        return self.cum_distance_m[-1]

    @property
    def duration_s(self) -> float:
        return self.cum_duration_s[-1]


@dataclass(frozen=True)
class SamplePoint:
    lng: float
    lat: float
    mile: float
    elapsed_s: float
    eta: datetime


def parse_osrm_route(raw: dict, max_speed_mph: float) -> Route:
    coords = [tuple(c) for c in raw["geometry"]["coordinates"]]
    seg_distance = [haversine_m(a, b) for a, b in zip(coords, coords[1:])]

    annotated = [x for leg in raw.get("legs", []) for x in (leg.get("annotation") or {}).get("duration", [])]
    if len(annotated) == len(seg_distance):
        seg_duration = annotated
    else:
        # No per-segment annotation: spread the total duration proportionally to distance.
        total = sum(seg_distance) or 1.0
        seg_duration = [raw["duration"] * d / total for d in seg_distance]

    # The public OSRM server routes cars. Trucks rarely exceed the cap, so never let a segment run faster.
    min_seconds_per_meter = 1 / (max_speed_mph * MPH_TO_MPS)
    seg_duration = [max(t, d * min_seconds_per_meter) for d, t in zip(seg_distance, seg_duration)]

    return Route(coords=coords, seg_distance_m=seg_distance, seg_duration_s=seg_duration)


async def _osrm_routes(client: httpx.AsyncClient, waypoints: list[Coord], alternatives: int) -> list[dict]:
    path = ";".join(f"{lng:.5f},{lat:.5f}" for lng, lat in waypoints)
    cache_key = f"osrm:{alternatives}:{path}"
    if (cached := cache.get(cache_key)) is not None:
        return cached
    data = await get_json(
        client,
        f"{settings.OSRM_BASE_URL}/route/v1/driving/{path}",
        {
            "alternatives": str(alternatives) if alternatives else "false",
            "overview": "full",
            "geometries": "geojson",
            "annotations": "duration",
            "steps": "false",
        },
        "The routing service",
    )
    routes = data.get("routes", []) if data.get("code") == "Ok" else []
    cache.set(cache_key, routes)
    return routes


def _cells(route: Route) -> set[tuple[int, int]]:
    return {(int(lng / OVERLAP_CELL_DEG), int(lat / OVERLAP_CELL_DEG)) for lng, lat in route.coords}


def is_distinct(candidate: Route, chosen: list[Route]) -> bool:
    cand = _cells(candidate)
    for other in chosen:
        cells = _cells(other)
        if len(cand & cells) / max(1, min(len(cand), len(cells))) > MAX_OVERLAP:
            return False
    return True


def detour_waypoints(route: Route, origin: Coord, destination: Coord) -> list[Coord]:
    """Via points pushed sideways off the fastest route, nearest-first, alternating sides."""
    straight = haversine_m(origin, destination)
    side = perpendicular_unit(origin, destination)
    vias = []
    for fraction, spread in ((0.5, 0.12), (0.5, 0.22), (0.35, 0.18), (0.65, 0.18)):
        anchor = point_at_distance(route, route.distance_m * fraction)
        offset = min(max(straight * spread, 15_000), 160_000)
        for sign in (1, -1):
            vias.append(offset_point(anchor, side[0] * offset * sign, side[1] * offset * sign))
    return vias


def _locate(route: Route, meters: float) -> tuple[int, float]:
    """Segment index and fraction along it for a distance from the route start."""
    i = min(max(bisect.bisect_right(route.cum_distance_m, meters) - 1, 0), len(route.coords) - 2)
    seg = route.seg_distance_m[i]
    return i, ((meters - route.cum_distance_m[i]) / seg if seg else 0.0)


def point_at_distance(route: Route, meters: float) -> Coord:
    i, t = _locate(route, meters)
    return lerp(route.coords[i], route.coords[i + 1], t)


async def get_route_options(client: httpx.AsyncClient, origin: Coord, destination: Coord) -> list[Route]:
    max_speed = settings.TRUCK_MAX_SPEED_MPH
    raw = await _osrm_routes(client, [origin, destination], alternatives=ROUTE_COUNT - 1)
    if not raw:
        raise NoRouteFound("No drivable route connects these two places.")

    chosen: list[Route] = []
    for candidate in (parse_osrm_route(r, max_speed) for r in raw):
        if len(chosen) < ROUTE_COUNT and is_distinct(candidate, chosen):
            chosen.append(candidate)

    if len(chosen) < ROUTE_COUNT:
        # OSRM often returns fewer alternatives on long trips; force corridors via side waypoints.
        vias = detour_waypoints(chosen[0], origin, destination)
        results = await asyncio.gather(
            *(_osrm_routes(client, [origin, via, destination], alternatives=0) for via in vias),
            return_exceptions=True,
        )
        limit = chosen[0].duration_s * MAX_DETOUR_RATIO
        for result in results:
            if isinstance(result, BaseException) or not result or len(chosen) >= ROUTE_COUNT:
                continue
            candidate = parse_osrm_route(result[0], max_speed)
            if candidate.duration_s <= limit and is_distinct(candidate, chosen):
                chosen.append(candidate)

    chosen.sort(key=lambda r: r.duration_s)
    for index, route in enumerate(chosen):
        route.id = "ABC"[index]
    return chosen


def sample_checkpoints(route: Route, interval_miles: float, departure: datetime) -> list[SamplePoint]:
    """Points every `interval_miles` along the route, plus the exact start and end."""
    interval_m = interval_miles * METERS_PER_MILE
    targets = [0.0]
    while targets[-1] + interval_m < route.distance_m:
        targets.append(targets[-1] + interval_m)
    if route.distance_m - targets[-1] > 1:
        targets.append(route.distance_m)

    points = []
    for meters in targets:
        i, t = _locate(route, meters)
        lng, lat = lerp(route.coords[i], route.coords[i + 1], t)
        elapsed = route.cum_duration_s[i] + route.seg_duration_s[i] * t
        points.append(
            SamplePoint(
                lng=lng,
                lat=lat,
                mile=meters / METERS_PER_MILE,
                elapsed_s=elapsed,
                eta=departure + timedelta(seconds=elapsed),
            )
        )
    return points
