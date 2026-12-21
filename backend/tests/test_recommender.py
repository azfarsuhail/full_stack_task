import pytest

from api.services.recommender import RankedRoute, RouteMetrics, recommend, route_metrics
from api.services.risk import Risk

L, M, H, S, N = Risk.LOW, Risk.MODERATE, Risk.HIGH, Risk.SEVERE, Risk.NO_TRAVEL


def metrics(low=0.0, moderate=0.0, high=0.0, severe=0.0, no_travel=0.0, average=None):
    miles = {L: low, M: moderate, H: high, S: severe, N: no_travel}
    total = sum(miles.values()) or 1
    avg = average if average is not None else sum(k * v for k, v in miles.items()) / total
    return RouteMetrics(miles_by_risk=miles, average_risk=avg)


def route(id, hours=10.0, **kw):
    return RankedRoute(id=id, metrics=metrics(**kw), duration_s=hours * 3600)


class TestRouteMetrics:
    def test_stretch_takes_worse_endpoint_risk(self):
        m = route_metrics([(0, L), (25, H), (50, L), (60, L)])
        assert m.miles(H) == 50
        assert m.miles(L) == 10
        assert m.average_risk == pytest.approx((50 * 3 + 10 * 1) / 60)

    def test_all_tiers_are_reported_even_when_zero(self):
        m = route_metrics([(0, L), (10, L)])
        assert set(m.miles_by_risk) == set(Risk)
        assert m.miles(S) == 0

    def test_single_checkpoint_uses_its_own_risk(self):
        assert route_metrics([(0, M)]).average_risk == 2.0


class TestTieBreakers:
    def test_tier1_fewest_severe_miles_wins_even_if_slower_and_more_high(self):
        result = recommend([
            route("A", hours=8, severe=20, high=0, low=400),
            route("B", hours=12, severe=5, high=100, low=320),
        ])
        assert result.route_id == "B"
        assert "Severe" in result.reason

    def test_tier2_fewest_high_miles_when_severe_ties(self):
        result = recommend([
            route("A", hours=8, severe=10, high=60, low=330),
            route("B", hours=9, severe=10, high=30, low=360),
        ])
        assert result.route_id == "B"
        assert "High" in result.reason

    def test_tier3_lowest_average_risk_when_severe_and_high_tie(self):
        result = recommend([
            route("A", hours=8, high=10, moderate=200, low=190),
            route("B", hours=9, high=10, moderate=50, low=340),
        ])
        assert result.route_id == "B"
        assert "average risk" in result.reason

    def test_tier4_shortest_travel_time_when_risk_ties(self):
        result = recommend([
            route("A", hours=10, low=400),
            route("B", hours=9, low=400),
            route("C", hours=11, low=400),
        ])
        assert result.route_id == "B"
        assert result.order == ["B", "A", "C"]
        assert "1 h 0 min" in result.reason

    def test_order_ranks_all_routes(self):
        result = recommend([
            route("A", severe=10, low=100),
            route("B", severe=0, high=50, low=60),
            route("C", severe=0, high=10, low=100),
        ])
        assert result.order == ["C", "B", "A"]

    def test_tiny_float_noise_does_not_decide_a_tier(self):
        result = recommend([
            route("A", hours=9, severe=10.0000001, low=100),
            route("B", hours=10, severe=10.0, low=100),
        ])
        assert result.route_id == "A"


class TestNoTravel:
    def test_route_with_no_travel_is_never_recommended_over_a_passable_one(self):
        result = recommend([
            route("A", hours=6, no_travel=1, low=399),
            route("B", hours=14, severe=200, high=200),
        ])
        assert result.route_id == "B"
        assert not result.unsafe
        assert "No Travel" in result.reason

    def test_all_routes_unsafe_picks_fewest_no_travel_miles_and_flags_it(self):
        result = recommend([
            route("A", no_travel=30, low=370),
            route("B", no_travel=5, severe=100, low=295),
        ])
        assert result.route_id == "B"
        assert result.unsafe
        assert "Delay departure" in result.reason


def test_single_route():
    result = recommend([route("A", low=100)])
    assert result.route_id == "A"
    assert "only" in result.reason


def test_empty_input_is_rejected():
    with pytest.raises(ValueError):
        recommend([])
