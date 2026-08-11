import hashlib
import threading
import time
from collections import OrderedDict, deque

from fastapi import Request

from app.config import settings
from app.exceptions import AppError


class SlidingWindowRateLimiter:
    """Small process-local limiter for sensitive authentication endpoints."""

    def __init__(self, *, max_tracked_keys: int = 4096) -> None:
        if max_tracked_keys <= 0:
            raise ValueError("max_tracked_keys must be greater than zero")
        self._events: OrderedDict[str, deque[float]] = OrderedDict()
        self._max_tracked_keys = max_tracked_keys
        self._lock = threading.Lock()

    def _prune_stale_keys(self, cutoff: float) -> None:
        for key, events in list(self._events.items()):
            while events and events[0] <= cutoff:
                events.popleft()
            if not events:
                self._events.pop(key, None)

    def check(
        self,
        key: str,
        *,
        limit: int,
        window_seconds: int,
        now: float | None = None,
    ) -> tuple[bool, int]:
        current = time.monotonic() if now is None else now
        cutoff = current - window_seconds
        with self._lock:
            events = self._events.get(key)
            if events is None:
                if len(self._events) >= self._max_tracked_keys:
                    self._prune_stale_keys(cutoff)
                while len(self._events) >= self._max_tracked_keys:
                    self._events.popitem(last=False)
                events = deque()
                self._events[key] = events
            else:
                self._events.move_to_end(key)
            while events and events[0] <= cutoff:
                events.popleft()
            if len(events) >= limit:
                retry_after = max(1, int(window_seconds - (current - events[0])) + 1)
                return False, retry_after
            events.append(current)
        return True, 0

    @property
    def tracked_key_count(self) -> int:
        with self._lock:
            return len(self._events)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


auth_rate_limiter = SlidingWindowRateLimiter()


def enforce_auth_rate_limit(
    request: Request,
    *,
    action: str,
    identity: str | None = None,
) -> None:
    client = request.client.host if request.client is not None else "unknown"
    keys = [
        (
            f"{action}:ip:{client}",
            settings.auth_ip_attempts,
        )
    ]
    if identity:
        digest = hashlib.sha256(identity.lower().encode()).hexdigest()[:20]
        keys.append((f"{action}:identity:{digest}", settings.auth_identity_attempts))
    retry_after = 0
    for key, limit in keys:
        allowed, retry_after = auth_rate_limiter.check(
            key,
            limit=limit,
            window_seconds=settings.auth_rate_window_seconds,
        )
        if not allowed:
            break
    if retry_after:
        raise AppError(
            429,
            "RATE_LIMITED",
            "Too many authentication attempts. Please wait and try again.",
            headers={"Retry-After": str(retry_after)},
        )
