"""Weather intensity grid along the trip corridor for hours 0-48 after departure."""

import math
from datetime import datetime, timedelta

from .geo import Coord, offset_point, perpendicular_unit
from .risk import intensity
from .routing import Route, point_at_distance
from .weather import HourlySeries, conditions_at, location_key

HEATMAP_HOURS = 48
MAX_POINTS = 140
# Corridor half-width, in grid cells, on each side of every route.
CORRIDOR_HALF_WIDTH_CELLS = 1


def _grid_for(routes: list[Route], cell_deg: float) -> list[Coord]:
    """`cell_deg` is the longitude step. Rows are spaced by cell_deg * cos(latitude), which makes
    cells square on the ground and on a Web Mercator map, so heatmap kernels overlap evenly."""
    mid_lat = sum(c[1] for r in routes for c in (r.coords[0], r.coords[-1])) / (2 * len(routes))
    lat_deg = cell_deg * math.cos(math.radians(mid_lat))
    cell_m = lat_deg * 111_000
    cells: dict[tuple[int, int], Coord] = {}
    for route in routes:
        steps = max(2, math.ceil(route.distance_m / cell_m))
        for step in range(steps + 1):
            meters = route.distance_m * step / steps
            here = point_at_distance(route, meters)
            ahead = point_at_distance(route, min(meters + cell_m, route.distance_m))
            behind = point_at_distance(route, max(meters - cell_m, 0))
            side = perpendicular_unit(behind, ahead)
            for k in range(-CORRIDOR_HALF_WIDTH_CELLS, CORRIDOR_HALF_WIDTH_CELLS + 1):
                lng, lat = offset_point(here, side[0] * cell_m * k, side[1] * cell_m * k)
                cell = (round(lng / cell_deg), round(lat / lat_deg))
                cells.setdefault(cell, (cell[0] * cell_deg, cell[1] * lat_deg))
    return list(cells.values())


def corridor_grid(routes: list[Route]) -> tuple[list[Coord], float]:
    """Regular grid points covering all routes, sized to stay under MAX_POINTS forecast locations."""
    longest = max(r.distance_m for r in routes)
    cell_deg = min(max(longest / 111_000 / 45, 0.05), 1.0)
    while True:
        points = _grid_for(routes, cell_deg)
        if len(points) <= MAX_POINTS or cell_deg >= 1.0:
            return points, cell_deg
        cell_deg *= 1.25


def build_heatmap(
    points: list[Coord], cell_deg: float, series: dict[tuple[float, float], HourlySeries], start: datetime
) -> dict:
    """Intensity per point per hour. Columns are hours 0..HEATMAP_HOURS from `start`."""
    moments = [start + timedelta(hours=h) for h in range(HEATMAP_HOURS + 1)]
    rows = []
    for point in points:
        s = series[location_key(point)]
        row = []
        for moment in moments:
            c = conditions_at(s, moment)
            row.append(round(intensity(c.wind_mph, c.rain_in_hr, c.snow_in_hr), 3))
        rows.append(row)
    return {
        "start": start.isoformat(),
        "hours": HEATMAP_HOURS,
        "cell_deg": cell_deg,
        "points": [[round(lng, 4), round(lat, 4)] for lng, lat in points],
        "intensity": rows,
    }
