"""Small spherical-geometry helpers. Coordinates are (lng, lat) to match GeoJSON."""

import math

EARTH_RADIUS_M = 6_371_008.8
METERS_PER_MILE = 1609.344

Coord = tuple[float, float]


def haversine_m(a: Coord, b: Coord) -> float:
    lng1, lat1, lng2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))


def lerp(a: Coord, b: Coord, t: float) -> Coord:
    # Linear interpolation is accurate enough within one polyline segment (tens of meters).
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def offset_point(origin: Coord, east_m: float, north_m: float) -> Coord:
    lat = origin[1] + math.degrees(north_m / EARTH_RADIUS_M)
    lng = origin[0] + math.degrees(east_m / (EARTH_RADIUS_M * math.cos(math.radians(origin[1]))))
    return (lng, lat)


def perpendicular_unit(a: Coord, b: Coord) -> tuple[float, float]:
    """Unit vector (east, north) perpendicular to the a->b direction, in a local flat frame."""
    east = (b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    north = b[1] - a[1]
    length = math.hypot(east, north) or 1.0
    return (-north / length, east / length)
