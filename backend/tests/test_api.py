"""API tests with every provider mocked, so the whole pipeline runs offline."""

from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
import respx
from django.core.cache import cache
from rest_framework.test import APIClient

ORIGIN = {"label": "Origin", "lat": 40.0, "lng": -100.0}
DESTINATION = {"label": "Destination", "lat": 40.0, "lng": -98.0}


@pytest.fixture(autouse=True)
def clear_cache():
    cache.clear()


def line(*points, steps=40):
    coords = []
    for (x1, y1), (x2, y2) in zip(points, points[1:]):
        coords += [[x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps] for i in range(steps)]
    coords.append(list(points[-1]))
    return coords


def osrm_payload():
    direct = line((-100, 40), (-98, 40))
    north = line((-100, 40), (-99, 41.5), (-98, 40))
    south = line((-100, 40), (-99, 38.5), (-98, 40))
    routes = [
        {"geometry": {"coordinates": c}, "duration": hours * 3600, "legs": [{}]}
        for c, hours in ((direct, 2.5), (north, 4.0), (south, 4.5))
    ]
    return {"code": "Ok", "routes": routes}


def windy_middle(lat: float, lng: float) -> float:
    """50 mph wind on the middle of the direct route only."""
    return 50.0 if abs(lat - 40) < 0.3 and -99.6 < lng < -98.4 else 5.0


def open_meteo(request: httpx.Request) -> httpx.Response:
    q = request.url.params
    lats = [float(v) for v in q["latitude"].split(",")]
    lngs = [float(v) for v in q["longitude"].split(",")]
    start, end = date.fromisoformat(q["start_date"]), date.fromisoformat(q["end_date"])
    hours = ((end - start).days + 1) * 24
    times = [(datetime.combine(start, datetime.min.time()) + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(hours)]
    payloads = []
    for lat, lng in zip(lats, lngs):
        wind = windy_middle(lat, lng)
        payloads.append({"hourly": {
            "time": times,
            "wind_speed_10m": [wind] * hours,
            "wind_gusts_10m": [wind + 10] * hours,
            "rain": [0.0] * hours,
            "showers": [0.0] * hours,
            "snowfall": [0.0] * hours,
        }})
    return httpx.Response(200, json=payloads if len(payloads) > 1 else payloads[0])


def body(**overrides):
    data = {
        "origin": ORIGIN,
        "destination": DESTINATION,
        "departure": (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
        "load_lb": 35_000,
        "interval_miles": 10,
    }
    data.update(overrides)
    return data


def post(data):
    return APIClient().post("/api/routes/analyze/", data, format="json")


@respx.mock
def test_full_analysis_avoids_route_with_load_driven_no_travel():
    respx.get(url__regex=r".*/route/v1/driving/.*").mock(return_value=httpx.Response(200, json=osrm_payload()))
    respx.get(url__regex=r".*/v1/forecast.*").mock(side_effect=open_meteo)

    response = post(body())
    assert response.status_code == 200, response.json()
    data = response.json()

    routes = {r["id"]: r for r in data["routes"]}
    assert set(routes) == {"A", "B", "C"}
    direct = routes["A"]  # fastest, so it is labelled A
    assert direct["summary"]["miles_by_risk"]["no_travel"] > 0
    assert direct["summary"]["load_override_count"] > 0

    escalated = [cp for cp in direct["checkpoints"] if cp["load_override"]]
    assert all(cp["base_risk"] == "severe" and cp["final_risk"] == "no_travel" for cp in escalated)
    assert "30,000" in escalated[0]["override_reason"]

    rec = data["recommendation"]
    assert rec["route_id"] == "B"
    assert rec["order"] == ["B", "C", "A"]
    assert not rec["unsafe"]
    assert "No Travel" in rec["reason"]

    first, last = direct["checkpoints"][0], direct["checkpoints"][-1]
    assert first["mile"] == 0 and last["mile"] == direct["distance_miles"]
    assert direct["geometry"]["type"] == "LineString"

    heat = data["heatmap"]
    assert heat["hours"] == 48
    assert len(heat["intensity"]) == len(heat["points"])
    assert all(len(row) == 49 for row in heat["intensity"])


@respx.mock
def test_light_load_is_not_escalated():
    respx.get(url__regex=r".*/route/v1/driving/.*").mock(return_value=httpx.Response(200, json=osrm_payload()))
    respx.get(url__regex=r".*/v1/forecast.*").mock(side_effect=open_meteo)

    data = post(body(load_lb=20_000)).json()
    direct = next(r for r in data["routes"] if r["id"] == "A")
    assert direct["summary"]["load_override_count"] == 0
    assert direct["summary"]["miles_by_risk"]["no_travel"] == 0
    assert direct["summary"]["miles_by_risk"]["severe"] > 0


@respx.mock
def test_text_locations_are_geocoded():
    photon = respx.get(url__regex=r".*/api/.*").mock(return_value=httpx.Response(200, json={"features": []}))
    response = post(body(origin={"label": "Nowhere at all"}))
    assert photon.called
    assert response.status_code == 422
    assert "Nowhere at all" in response.json()["detail"]


@respx.mock
def test_provider_timeout_returns_504():
    respx.get(url__regex=r".*/route/v1/driving/.*").mock(side_effect=httpx.ConnectTimeout("slow"))
    response = post(body())
    assert response.status_code == 504
    assert "did not respond" in response.json()["detail"]


@respx.mock
def test_no_route_returns_422():
    respx.get(url__regex=r".*/route/v1/driving/.*").mock(return_value=httpx.Response(400, json={"code": "NoRoute"}))
    assert post(body()).status_code == 422


@respx.mock
def test_past_departure_is_rejected():
    respx.get(url__regex=r".*/route/v1/driving/.*").mock(return_value=httpx.Response(200, json=osrm_payload()))
    past = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
    response = post(body(departure=past))
    assert response.status_code == 400
    assert "past" in response.json()["detail"]


@pytest.mark.parametrize("overrides", [
    {"interval_miles": 30},
    {"load_lb": -5},
    {"origin": {"label": "x", "lat": 40.0}},
    {"departure": "not a date"},
])
def test_invalid_input_is_rejected_before_any_provider_call(overrides):
    assert post(body(**overrides)).status_code == 400


def test_same_origin_and_destination_is_rejected():
    response = post(body(destination=ORIGIN))
    assert response.status_code == 400
    assert "less than a mile" in response.json()["detail"]


@respx.mock
def test_geocode_endpoint():
    respx.get(url__regex=r".*/api/.*").mock(return_value=httpx.Response(200, json={"features": [
        {"geometry": {"coordinates": [-104.98, 39.74]},
         "properties": {"name": "Denver", "state": "Colorado", "countrycode": "US"}},
    ]}))
    data = APIClient().get("/api/geocode/", {"q": "Denver"}).json()
    assert data["results"] == [{"label": "Denver, Colorado, US", "lat": 39.74, "lng": -104.98}]


def test_geocode_ignores_short_queries():
    assert APIClient().get("/api/geocode/", {"q": "de"}).json() == {"results": []}
