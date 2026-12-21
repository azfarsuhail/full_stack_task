import math
from datetime import datetime, timezone

import pytest

from api.services.geo import haversine_m
from api.services.heatmap import HEATMAP_HOURS, MAX_POINTS, build_heatmap, corridor_grid
from api.services.routing import Route
from api.services.weather import HourlySeries, location_key


def diagonal_route(start, end, points=200) -> Route:
    coords = [
        (start[0] + (end[0] - start[0]) * i / points, start[1] + (end[1] - start[1]) * i / points)
        for i in range(points + 1)
    ]
    seg = [haversine_m(a, b) for a, b in zip(coords, coords[1:])]
    return Route(coords=coords, seg_distance_m=seg, seg_duration_s=[d / 25 for d in seg])


@pytest.mark.parametrize("start, end", [((-122, 47), (-117, 47.6)), ((-88, 42), (-105, 39.7)), ((-80, 26), (-80.3, 27))])
def test_grid_stays_within_budget_and_hugs_the_route(start, end):
    route = diagonal_route(start, end)
    points, cell_deg = corridor_grid([route])
    assert 0 < len(points) <= MAX_POINTS
    lat_step_km = cell_deg * math.cos(math.radians((start[1] + end[1]) / 2)) * 111
    for point in points:
        nearest = min(haversine_m(point, c) for c in route.coords[::4]) / 1000
        assert nearest < lat_step_km * 2.5


def test_rows_are_compressed_by_latitude_so_cells_are_square_on_the_map():
    points, cell_deg = corridor_grid([diagonal_route((-100, 60), (-95, 61))])
    lats = sorted({round(lat, 6) for _, lat in points})
    lat_step = min(b - a for a, b in zip(lats, lats[1:]))
    assert lat_step == pytest.approx(cell_deg * math.cos(math.radians(60.5)), rel=0.02)


def test_heatmap_has_one_row_per_point_and_49_hours():
    points = [(-100.0, 40.0), (-99.0, 40.0)]
    start = datetime(2026, 12, 22, 0, tzinfo=timezone.utc)
    series = HourlySeries(
        start_epoch_h=round(start.timestamp() / 3600),
        wind_mph=tuple(float(h) for h in range(60)),
        gust_mph=(0.0,) * 60,
        rain_in=(0.0,) * 60,
        snow_in=(0.0,) * 60,
    )
    heat = build_heatmap(points, 1.0, {location_key(p): series for p in points}, start)
    assert heat["hours"] == HEATMAP_HOURS
    assert len(heat["intensity"]) == 2
    assert all(len(row) == HEATMAP_HOURS + 1 for row in heat["intensity"])
    assert heat["intensity"][0][0] == 0.0
    assert heat["intensity"][0][25] == pytest.approx(0.25)  # 25 mph is the Moderate edge
    assert heat["intensity"][0][48] == pytest.approx(0.825)  # 48 mph: 3/10 into Severe
