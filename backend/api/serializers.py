from rest_framework import serializers

from .services.analysis import AnalysisRequest, LocationInput


class LocationSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=200, trim_whitespace=True)
    lat = serializers.FloatField(min_value=-90, max_value=90, required=False, allow_null=True)
    lng = serializers.FloatField(min_value=-180, max_value=180, required=False, allow_null=True)

    def validate(self, attrs):
        if (attrs.get("lat") is None) != (attrs.get("lng") is None):
            raise serializers.ValidationError("Provide both lat and lng, or neither.")
        return attrs


class AnalyzeRequestSerializer(serializers.Serializer):
    origin = LocationSerializer()
    destination = LocationSerializer()
    departure = serializers.DateTimeField()
    load_lb = serializers.FloatField(min_value=0, max_value=200_000)
    interval_miles = serializers.ChoiceField(choices=[10, 25, 50], default=25)

    def to_request(self) -> AnalysisRequest:
        data = self.validated_data
        return AnalysisRequest(
            origin=LocationInput(**data["origin"]),
            destination=LocationInput(**data["destination"]),
            departure=data["departure"],
            load_lb=data["load_lb"],
            interval_miles=int(data["interval_miles"]),
        )
