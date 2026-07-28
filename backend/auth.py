"""Compatibility imports for the refactored authentication router."""

from app.dependencies import get_current_user, get_db
from app.routers.auth import router


__all__ = ["router", "get_db", "get_current_user"]
