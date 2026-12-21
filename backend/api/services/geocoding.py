"""Place search via Photon (OpenStreetMap data)."""

from dataclasses import dataclass

import httpx
from django.conf import settings

from .errors import LocationNotFound
from .http import get_json


@dataclass(frozen=True)
class Place:
    label: str
    lat: float
    lng: float


def _label(props: dict) -> str:
    parts = [props.get("name"), props.get("city"), props.get("state"), props.get("countrycode")]
    seen: list[str] = []
    for part in parts:
        if part and part not in seen:
            seen.append(part)
    return ", ".join(seen)


async def search_places(client: httpx.AsyncClient, query: str, limit: int = 5) -> list[Place]:
    data = await get_json(
        client,
        f"{settings.PHOTON_BASE_URL}/api/",
        {"q": query, "limit": limit, "lang": "en"},
        "The geocoding service",
    )
    places: dict[str, Place] = {}
    for feature in data.get("features", []):
        lng, lat = feature["geometry"]["coordinates"][:2]
        label = _label(feature.get("properties", {}))
        # OSM often has a city as a node, a boundary and a place; keep the first (best-ranked) one.
        places.setdefault(label, Place(label=label, lat=lat, lng=lng))
    return list(places.values())


async def geocode(client: httpx.AsyncClient, query: str) -> Place:
    places = await search_places(client, query, limit=1)
    if not places:
        raise LocationNotFound(f'No location matches "{query}". Check the spelling or pick a suggestion.')
    return places[0]
