from django.urls import path

from .views import AnalyzeRouteView, GeocodeView, HealthView

urlpatterns = [
    path("routes/analyze/", AnalyzeRouteView.as_view()),
    path("geocode/", GeocodeView.as_view()),
    path("health/", HealthView.as_view()),
]
