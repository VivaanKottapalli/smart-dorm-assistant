from enum import StrEnum


class AlertType(StrEnum):
    HIGH_TEMPERATURE = "HIGH_TEMPERATURE"
    LOW_TEMPERATURE = "LOW_TEMPERATURE"
    HIGH_HUMIDITY = "HIGH_HUMIDITY"
    LOW_HUMIDITY = "LOW_HUMIDITY"
    HIGH_NOISE = "HIGH_NOISE"
    LIGHT_OUTSIDE_RANGE = "LIGHT_OUTSIDE_RANGE"
    LOW_ENVIRONMENT_SCORE = "LOW_ENVIRONMENT_SCORE"
    DEVICE_OFFLINE = "DEVICE_OFFLINE"
    REPEATED_UPLOAD_FAILURE = "REPEATED_UPLOAD_FAILURE"
    FIRMWARE_UPDATE_AVAILABLE = "FIRMWARE_UPDATE_AVAILABLE"


class AlertStatus(StrEnum):
    ACTIVE = "ACTIVE"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    RESOLVED = "RESOLVED"


DEFAULT_ALERT_RULES = {
    AlertType.HIGH_TEMPERATURE: {
        "threshold_max": 82.0,
        "minimum_violation_seconds": 120,
        "cooldown_seconds": 900,
        "hysteresis": 2.0,
    },
    AlertType.LOW_TEMPERATURE: {
        "threshold_min": 60.0,
        "minimum_violation_seconds": 120,
        "cooldown_seconds": 900,
        "hysteresis": 2.0,
    },
    AlertType.HIGH_HUMIDITY: {
        "threshold_max": 70.0,
        "minimum_violation_seconds": 180,
        "cooldown_seconds": 900,
        "hysteresis": 3.0,
    },
    AlertType.LOW_HUMIDITY: {
        "threshold_min": 30.0,
        "minimum_violation_seconds": 180,
        "cooldown_seconds": 900,
        "hysteresis": 3.0,
    },
    AlertType.HIGH_NOISE: {
        "threshold_max": 70.0,
        "minimum_violation_seconds": 30,
        "cooldown_seconds": 600,
        "hysteresis": 5.0,
    },
    AlertType.LIGHT_OUTSIDE_RANGE: {
        "threshold_min": 80.0,
        "threshold_max": 1200.0,
        "minimum_violation_seconds": 180,
        "cooldown_seconds": 900,
        "hysteresis": 20.0,
    },
    AlertType.LOW_ENVIRONMENT_SCORE: {
        "threshold_min": 55.0,
        "minimum_violation_seconds": 180,
        "cooldown_seconds": 900,
        "hysteresis": 5.0,
    },
    AlertType.DEVICE_OFFLINE: {
        "minimum_violation_seconds": 30,
        "cooldown_seconds": 300,
        "hysteresis": 0.0,
    },
    AlertType.REPEATED_UPLOAD_FAILURE: {
        "threshold_max": 3.0,
        "minimum_violation_seconds": 0,
        "cooldown_seconds": 600,
        "hysteresis": 1.0,
    },
    AlertType.FIRMWARE_UPDATE_AVAILABLE: {
        "minimum_violation_seconds": 0,
        "cooldown_seconds": 86400,
        "hysteresis": 0.0,
    },
}
