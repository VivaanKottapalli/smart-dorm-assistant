"""Compatibility imports for the refactored model package."""

from app.models import Base, Device, SensorReading, User


__all__ = ["Base", "User", "Device", "SensorReading"]
