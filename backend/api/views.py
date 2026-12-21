import asyncio
import logging

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import AnalyzeRequestSerializer
from .services.analysis import analyze
from .services.errors import ServiceError
from .services.geocoding import search_places
from .services.http import make_client

logger = logging.getLogger(__name__)


def _error(exc: ServiceError) -> Response:
    return Response({"detail": exc.message}, status=exc.status_code)


class AnalyzeRouteView(APIView):
    def post(self, request):
        serializer = AnalyzeRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            return Response(analyze(serializer.to_request()))
        except ServiceError as exc:
            logger.info("analysis failed: %s", exc.message)
            return _error(exc)


class GeocodeView(APIView):
    def get(self, request):
        query = request.query_params.get("q", "").strip()
        if len(query) < 3:
            return Response({"results": []})

        async def run():
            async with make_client() as client:
                return await search_places(client, query)

        try:
            places = asyncio.run(run())
        except ServiceError as exc:
            return _error(exc)
        return Response({"results": [{"label": p.label, "lat": p.lat, "lng": p.lng} for p in places]})


class HealthView(APIView):
    def get(self, request):
        return Response({"status": "ok"}, status=status.HTTP_200_OK)
