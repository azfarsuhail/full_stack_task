import httpx
from django.conf import settings

from .errors import ProviderTimeout, ProviderUnavailable


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=settings.HTTP_TIMEOUT_SECONDS,
        headers={"User-Agent": settings.HTTP_USER_AGENT},
        limits=httpx.Limits(max_connections=8),
    )


def _reason(response: httpx.Response) -> str:
    try:
        return str(response.json().get("reason", "too many requests")).rstrip(".")
    except ValueError:
        return "too many requests"


async def get_json(client: httpx.AsyncClient, url: str, params: dict, provider: str) -> dict:
    try:
        response = await client.get(url, params=params)
    except httpx.TimeoutException as exc:
        raise ProviderTimeout(f"{provider} did not respond in time. Try again in a moment.") from exc
    except httpx.HTTPError as exc:
        raise ProviderUnavailable(f"Could not reach {provider}.") from exc

    if response.status_code == 429:
        raise ProviderUnavailable(f"{provider} rate limit reached ({_reason(response)}). Wait and retry.")
    if response.status_code >= 500:
        raise ProviderUnavailable(f"{provider} returned an error ({response.status_code}).")
    try:
        return response.json()
    except ValueError as exc:
        raise ProviderUnavailable(f"{provider} returned an unreadable response.") from exc
