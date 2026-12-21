from datetime import datetime, timedelta, timezone

import pytest

from api.services.geo import METERS_PER_MILE, haversine_m
from api.services.routing import Route, is_distinct, parse_osrm_route, sample_checkpoints

DEPARTURE = datetime(2026, 12, 22, 8, 0, tzinfo=timezone.utc)


def straight_route(miles: float, mph: float = 60.0, points: int = 50) -> Route:
    """A due-east route along the equator, where 1 degree of longitude is ~69.1 miles."""
    span_deg = miles * METERS_PER_MILE / haversine_m((0, 0), (1, 0))
    coords = [(span_deg * i / points, 0.0) for i in range(points + 1)]
    seg = [haversine_m(a, b) for a, b in zip(coords, coords[1:])]
    speed_mps = mph * METERS_PER_MILE / 3600
    return Route(coords=coords, seg_distance_m=seg, seg_duration_s=[d / speed_mps for d in seg])


@pytest.mark.parametrize("interval, expected_miles", [
    (10, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 103]),
    (25, [0, 25, 50, 75, 100, 103]),
    (50, [0, 50, 100, 103]),
])
def test_checkpoints_every_interval_plus_start_and_end(interval, expected_miles):
    points = sample_checkpoints(straight_route(103), interval, DEPARTURE)
    assert [round(p.mile) for p in points] == expected_miles


def test_route_exactly_divisible_does_not_duplicate_the_end():
    points = sample_checkpoints(straight_route(100), 25, DEPARTURE)
    assert [round(p.mile) for p in points] == [0, 25, 50, 75, 100]


def test_eta_follows_cumulative_travel_time():
    points = sample_checkpoints(straight_route(120, mph=60), 25, DEPARTURE)
    assert points[0].eta == DEPARTURE
    assert points[1].eta == pytest.approx(DEPARTURE + timedelta(minutes=25), abs=timedelta(seconds=2))
    assert points[-1].eta == pytest.approx(DEPARTURE + timedelta(hours=2), abs=timedelta(seconds=2))


def test_checkpoint_positions_lie_on_the_polyline():
    route = straight_route(103)
    for p in sample_checkpoints(route, 25, DEPARTURE):
        assert p.lat == pytest.approx(0.0)
        assert haversine_m((0, 0), (p.lng, p.lat)) / METERS_PER_MILE == pytest.approx(p.mile, rel=1e-3)


def osrm_route(coords, duration, annotation=None):
    leg = {"annotation": {"duration": annotation}} if annotation is not None else {}
    return {"geometry": {"coordinates": coords}, "duration": duration, "legs": [leg]}


def test_parse_uses_annotations_and_caps_truck_speed():
    # Two ~69 mi segments. OSRM claims 30 min each (138 mph); the 65 mph cap must win.
    raw = osrm_route([[0, 0], [1, 0], [2, 0]], 3600, annotation=[1800, 1800])
    route = parse_osrm_route(raw, max_speed_mph=65)
    miles = route.distance_m / METERS_PER_MILE
    assert route.duration_s == pytest.approx(miles / 65 * 3600)


def test_parse_keeps_slower_annotated_segments():
    raw = osrm_route([[0, 0], [1, 0], [2, 0]], 12_000, annotation=[5000, 7000])
    route = parse_osrm_route(raw, max_speed_mph=65)
    assert route.seg_duration_s == [5000, 7000]


def test_parse_spreads_duration_when_annotation_missing():
    raw = osrm_route([[0, 0], [1, 0], [3, 0]], 9000)
    route = parse_osrm_route(raw, max_speed_mph=200)
    assert route.seg_duration_s[1] == pytest.approx(2 * route.seg_duration_s[0], rel=1e-3)
    assert route.duration_s == pytest.approx(9000)


def test_identical_routes_are_not_distinct_but_separate_corridors_are():
    a = straight_route(200)
    shifted = Route(
        coords=[(lng, lat + 1.0) for lng, lat in a.coords],
        seg_distance_m=a.seg_distance_m,
        seg_duration_s=a.seg_duration_s,
    )
    assert not is_distinct(a, [a])
    assert is_distinct(shifted, [a])
