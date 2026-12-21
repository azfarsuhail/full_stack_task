"""Weather risk classification and load-weight override rules.

Range boundaries follow the assessment table. Where two ranges share an edge
(e.g. rain 0.25 sits in both "0.10-0.25" and "0.25-0.50"), the value belongs to
the higher tier, except where the table states a strict ">" for No Travel
(rain > 1.00, snow > 3.0), in which case the edge stays in Severe.
"""

from dataclasses import dataclass
from enum import IntEnum


class Risk(IntEnum):
    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5

    @property
    def label(self) -> str:
        return self.name.replace("_", " ").title()

    @property
    def key(self) -> str:
        return self.name.lower()


def classify_wind(mph: float) -> Risk:
    if mph >= 55:
        return Risk.NO_TRAVEL
    if mph >= 45:
        return Risk.SEVERE
    if mph >= 35:
        return Risk.HIGH
    if mph >= 25:
        return Risk.MODERATE
    return Risk.LOW


def classify_rain(in_per_hr: float) -> Risk:
    if in_per_hr > 1.00:
        return Risk.NO_TRAVEL
    if in_per_hr >= 0.50:
        return Risk.SEVERE
    if in_per_hr >= 0.25:
        return Risk.HIGH
    if in_per_hr >= 0.10:
        return Risk.MODERATE
    return Risk.LOW


def classify_snow(in_per_hr: float) -> Risk:
    if in_per_hr > 3.0:
        return Risk.NO_TRAVEL
    if in_per_hr >= 2.0:
        return Risk.SEVERE
    if in_per_hr >= 1.0:
        return Risk.HIGH
    if in_per_hr >= 0.5:
        return Risk.MODERATE
    return Risk.LOW


@dataclass(frozen=True)
class RiskAssessment:
    base: Risk
    final: Risk
    load_override: bool
    override_reason: str | None
    drivers: tuple[str, ...]  # which conditions produced the base risk


def assess(wind_mph: float, rain_in_hr: float, snow_in_hr: float, load_lb: float) -> RiskAssessment:
    by_condition = {
        "wind": classify_wind(wind_mph),
        "rain": classify_rain(rain_in_hr),
        "snow": classify_snow(snow_in_hr),
    }
    base = max(by_condition.values())
    drivers = tuple(name for name, level in by_condition.items() if level == base and base > Risk.LOW)

    final, reason = base, None
    # Wind >= 55 is already No Travel in the base table for every load, so it is never a load override.
    if 45 <= wind_mph < 55 and load_lb > 30_000 and base < Risk.NO_TRAVEL:
        final = Risk.NO_TRAVEL
        reason = f"Wind {wind_mph:.0f} mph with a load over 30,000 lb is No Travel."
    elif 35 <= wind_mph < 45 and load_lb > 40_000 and base < Risk.SEVERE:
        final = Risk.SEVERE
        reason = f"Wind {wind_mph:.0f} mph with a load over 40,000 lb is Severe."

    return RiskAssessment(
        base=base,
        final=final,
        load_override=final > base,
        override_reason=reason,
        drivers=drivers,
    )


def intensity(wind_mph: float, rain_in_hr: float, snow_in_hr: float) -> float:
    """Continuous 0-1 weather intensity for the heatmap.

    Each condition is mapped piecewise-linearly across its tier edges so the
    heatmap shades smoothly instead of stepping at thresholds. 0 means calm,
    1 means at or past the No Travel edge.
    """

    def scale(value: float, edges: tuple[float, ...]) -> float:
        # edges: start of Moderate, High, Severe, No Travel
        points = (0.0, *edges)
        if value >= points[-1]:
            return 1.0
        for i in range(1, len(points)):
            if value < points[i]:
                lo, hi = points[i - 1], points[i]
                return ((i - 1) + (value - lo) / (hi - lo)) / (len(points) - 1)
        return 1.0

    return max(
        scale(wind_mph, (25, 35, 45, 55)),
        scale(rain_in_hr, (0.10, 0.25, 0.50, 1.00)),
        scale(snow_in_hr, (0.5, 1.0, 2.0, 3.0)),
    )
