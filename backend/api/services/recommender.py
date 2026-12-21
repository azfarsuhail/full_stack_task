"""Route risk metrics and ranking.

Each stretch between two consecutive checkpoints takes the worse of its two
endpoint risks: the truck passes through both conditions on that stretch, so
the conservative reading is the safe one for a driver.
"""

from dataclasses import dataclass

from .risk import Risk


@dataclass(frozen=True)
class RouteMetrics:
    miles_by_risk: dict[Risk, float]
    average_risk: float

    def miles(self, level: Risk) -> float:
        return self.miles_by_risk.get(level, 0.0)


@dataclass(frozen=True)
class RankedRoute:
    id: str
    metrics: RouteMetrics
    duration_s: float


@dataclass(frozen=True)
class Recommendation:
    route_id: str
    order: list[str]
    reason: str
    unsafe: bool  # every option crosses a No Travel stretch


def route_metrics(checkpoints: list[tuple[float, Risk]]) -> RouteMetrics:
    """`checkpoints` are (mile marker, final risk) pairs ordered along the route."""
    miles = {level: 0.0 for level in Risk}
    for (mile_a, risk_a), (mile_b, risk_b) in zip(checkpoints, checkpoints[1:]):
        miles[max(risk_a, risk_b)] += mile_b - mile_a

    total = sum(miles.values())
    if total == 0:
        average = float(checkpoints[0][1]) if checkpoints else float(Risk.LOW)
    else:
        average = sum(level * m for level, m in miles.items()) / total
    return RouteMetrics(miles_by_risk=miles, average_risk=average)


def _sort_key(route: RankedRoute) -> tuple:
    m = route.metrics
    no_travel = round(m.miles(Risk.NO_TRAVEL), 1)
    return (
        no_travel > 0,  # unsafe routes are never ranked above a passable one
        no_travel,
        round(m.miles(Risk.SEVERE), 1),
        round(m.miles(Risk.HIGH), 1),
        round(m.average_risk, 2),
        round(route.duration_s / 60),
    )


def _fmt_minutes(seconds: float) -> str:
    minutes = round(seconds / 60)
    hours, mins = divmod(minutes, 60)
    return f"{hours} h {mins} min" if hours else f"{mins} min"


def _reason(best: RankedRoute, other: RankedRoute | None) -> str:
    """Explain `best` against `other`: the fastest route if it lost, else the runner-up."""
    b = best.metrics
    if b.miles(Risk.NO_TRAVEL) > 0:
        return (
            f"Every route crosses No Travel conditions. Route {best.id} has the least "
            f"({b.miles(Risk.NO_TRAVEL):.0f} mi). Delay departure rather than drive it now."
        )
    if other is None:
        return f"Route {best.id} is the only distinct route found between these points."

    r = other.metrics
    best_key, other_key = _sort_key(best), _sort_key(other)
    if other_key[0]:
        return (
            f"Route {best.id} avoids the {r.miles(Risk.NO_TRAVEL):.0f} mi of No Travel conditions "
            f"on Route {other.id}."
        )
    if best_key[2] != other_key[2]:
        return (
            f"Route {best.id} has the fewest Severe miles: {b.miles(Risk.SEVERE):.0f} mi "
            f"vs {r.miles(Risk.SEVERE):.0f} mi on Route {other.id}."
        )
    if best_key[3] != other_key[3]:
        return (
            f"Severe miles tie, and Route {best.id} has the fewest High miles: "
            f"{b.miles(Risk.HIGH):.0f} mi vs {r.miles(Risk.HIGH):.0f} mi on Route {other.id}."
        )
    if best_key[4] != other_key[4]:
        return (
            f"Severe and High miles tie, and Route {best.id} has the lowest average risk: "
            f"{b.average_risk:.2f} vs {r.average_risk:.2f} on Route {other.id}."
        )
    if best_key[5] != other_key[5]:
        return (
            f"Weather risk is equal, so the fastest route wins: Route {best.id} saves "
            f"{_fmt_minutes(other.duration_s - best.duration_s)} over Route {other.id}."
        )
    return f"Routes {best.id} and {other.id} are equal on risk and time."


def recommend(routes: list[RankedRoute]) -> Recommendation:
    if not routes:
        raise ValueError("recommend() needs at least one route")
    ranked = sorted(routes, key=_sort_key)
    best = ranked[0]
    fastest = min(routes, key=lambda r: r.duration_s)
    other = fastest if fastest is not best else (ranked[1] if len(ranked) > 1 else None)
    return Recommendation(
        route_id=best.id,
        order=[r.id for r in ranked],
        reason=_reason(best, other),
        unsafe=best.metrics.miles(Risk.NO_TRAVEL) > 0,
    )
