"""Compatibility imports for older scripts and tests."""

from app.database import Base, SessionLocal, engine


__all__ = ["Base", "SessionLocal", "engine"]
