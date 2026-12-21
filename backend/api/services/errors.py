class ServiceError(Exception):
    """Error with a message that is safe to show the driver."""

    status_code = 502

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class InvalidInput(ServiceError):
    status_code = 400


class LocationNotFound(ServiceError):
    status_code = 422


class NoRouteFound(ServiceError):
    status_code = 422


class ProviderUnavailable(ServiceError):
    status_code = 502


class ProviderTimeout(ServiceError):
    status_code = 504
