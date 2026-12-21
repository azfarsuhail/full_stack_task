import pytest

from api.services.risk import Risk, assess, classify_rain, classify_snow, classify_wind, intensity

L, M, H, S, N = Risk.LOW, Risk.MODERATE, Risk.HIGH, Risk.SEVERE, Risk.NO_TRAVEL


@pytest.mark.parametrize(
    "mph, expected",
    [
        (0, L), (24.9, L),
        (25, M), (34, M), (34.9, M),
        (35, H), (44, H), (44.9, H),
        (45, S), (54, S), (54.9, S),
        (55, N), (80, N),
    ],
)
def test_wind_thresholds(mph, expected):
    assert classify_wind(mph) == expected


@pytest.mark.parametrize(
    "rate, expected",
    [
        (0, L), (0.09, L),
        (0.10, M), (0.24, M),
        (0.25, H), (0.49, H),
        (0.50, S), (0.99, S), (1.00, S),  # "> 1.00" is strict, so 1.00 stays Severe
        (1.01, N), (2.5, N),
    ],
)
def test_rain_thresholds(rate, expected):
    assert classify_rain(rate) == expected


@pytest.mark.parametrize(
    "rate, expected",
    [
        (0, L), (0.49, L),
        (0.5, M), (0.99, M),
        (1.0, H), (1.99, H),
        (2.0, S), (2.99, S), (3.0, S),  # "> 3.0" is strict, so 3.0 stays Severe
        (3.01, N), (6, N),
    ],
)
def test_snow_thresholds(rate, expected):
    assert classify_snow(rate) == expected


def test_base_risk_is_highest_condition():
    result = assess(wind_mph=10, rain_in_hr=0.3, snow_in_hr=0.6, load_lb=10_000)
    assert result.base == H
    assert result.final == H
    assert result.drivers == ("rain",)
    assert not result.load_override


def test_drivers_list_every_condition_at_the_top_tier():
    result = assess(wind_mph=40, rain_in_hr=0.3, snow_in_hr=0, load_lb=0)
    assert result.drivers == ("wind", "rain")


def test_calm_weather_has_no_drivers():
    assert assess(5, 0, 0, 80_000).drivers == ()


class TestLoadOverrides:
    def test_wind_55_is_no_travel_for_any_load_and_not_a_load_override(self):
        for load in (0, 20_000, 80_000):
            result = assess(55, 0, 0, load)
            assert result.final == N
            assert not result.load_override

    @pytest.mark.parametrize("mph", [45, 50, 54, 54.9])
    def test_wind_45_to_54_heavy_load_is_no_travel(self, mph):
        result = assess(mph, 0, 0, 30_001)
        assert result.base == S
        assert result.final == N
        assert result.load_override
        assert "30,000" in result.override_reason

    def test_wind_45_to_54_at_exactly_30000_lb_is_not_escalated(self):
        result = assess(50, 0, 0, 30_000)
        assert result.final == S
        assert not result.load_override

    @pytest.mark.parametrize("mph", [35, 40, 44, 44.9])
    def test_wind_35_to_44_very_heavy_load_is_severe(self, mph):
        result = assess(mph, 0, 0, 40_001)
        assert result.base == H
        assert result.final == S
        assert result.load_override
        assert "40,000" in result.override_reason

    def test_wind_35_to_44_at_exactly_40000_lb_is_not_escalated(self):
        result = assess(40, 0, 0, 40_000)
        assert result.final == H
        assert not result.load_override

    def test_wind_35_to_44_between_30000_and_40000_lb_is_not_escalated(self):
        assert assess(40, 0, 0, 35_000).final == H

    def test_wind_below_35_is_never_escalated(self):
        result = assess(34.9, 0, 0, 80_000)
        assert result.final == M
        assert not result.load_override

    def test_override_never_lowers_a_worse_base_risk(self):
        result = assess(wind_mph=40, rain_in_hr=1.5, snow_in_hr=0, load_lb=80_000)
        assert result.base == N
        assert result.final == N
        assert not result.load_override

    def test_override_not_flagged_when_base_already_matches(self):
        result = assess(wind_mph=40, rain_in_hr=0.7, snow_in_hr=0, load_lb=80_000)
        assert result.base == S
        assert result.final == S
        assert not result.load_override


@pytest.mark.parametrize(
    "args, expected",
    [
        ((0, 0, 0), 0.0),
        ((25, 0, 0), 0.25),
        ((30, 0, 0), 0.375),
        ((55, 0, 0), 1.0),
        ((0, 0.25, 0), 0.5),
        ((0, 0, 2.5), 0.875),
        ((10, 0.5, 0.2), 0.75),
    ],
)
def test_intensity_is_continuous_across_tier_edges(args, expected):
    assert intensity(*args) == pytest.approx(expected)
