from datetime import datetime, timezone

import pytest

from api.services.weather import HourlySeries, conditions_at

START = datetime(2026, 12, 22, 0, 0, tzinfo=timezone.utc)
SERIES = HourlySeries(
    start_epoch_h=round(START.timestamp() / 3600),
    wind_mph=(10, 20, 30, 40),
    gust_mph=(15, 25, 35, 45),
    rain_in=(0.0, 0.1, 0.3, 0.0),  # totals for the hour ending at each timestamp
    snow_in=(0.0, 0.0, 0.0, 1.2),
)


def at(hour: int, minute: int = 0):
    return conditions_at(SERIES, START.replace(hour=hour, minute=minute))


def test_wind_is_interpolated_between_hours():
    assert at(1, 30).wind_mph == pytest.approx(25)
    assert at(1, 30).gust_mph == pytest.approx(30)


def test_on_the_hour_uses_that_hour_exactly():
    c = at(2)
    assert c.wind_mph == pytest.approx(30)
    assert c.rain_in_hr == pytest.approx(0.3)


def test_precipitation_uses_the_bucket_containing_the_moment():
    # 01:30 falls in the hour ending 02:00.
    assert at(1, 30).rain_in_hr == pytest.approx(0.3)
    assert at(2, 15).snow_in_hr == pytest.approx(1.2)


def test_moments_outside_the_series_clamp_to_the_edges():
    assert conditions_at(SERIES, START.replace(hour=9)).wind_mph == pytest.approx(40)
