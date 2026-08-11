from datetime import timedelta

import jwt

from app.config import settings
from app.security import (
    create_access_token,
    create_websocket_ticket,
    decode_access_token,
    decode_websocket_ticket,
)
from app.services.rate_limits import SlidingWindowRateLimiter
from app.utils.datetime import utc_now


def test_access_tokens_include_v1_claims_and_validate_context():
    token = create_access_token(42)
    claims = jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
        audience=settings.jwt_audience,
        issuer=settings.jwt_issuer,
    )
    assert claims["sub"] == "42"
    assert claims["token_use"] == "access"
    assert claims["jti"]
    assert decode_access_token(token) == 42

    wrong_context = jwt.encode(
        {
            "sub": "42",
            "exp": utc_now() + timedelta(minutes=5),
            "iss": "another-service",
            "aud": settings.jwt_audience,
            "token_use": "access",
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    assert decode_access_token(wrong_context) is None


def test_legacy_access_token_remains_valid_during_v1_rollout():
    legacy = jwt.encode(
        {
            "sub": "7",
            "exp": utc_now() + timedelta(minutes=5),
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    assert decode_access_token(legacy) == 7


def test_websocket_tickets_are_not_access_tokens():
    ticket = create_websocket_ticket(3, 9)
    assert decode_access_token(ticket) is None
    assert decode_websocket_ticket(ticket) == {"user_id": 3, "device_id": 9}


def test_sliding_window_rate_limiter_has_deterministic_retry_after():
    limiter = SlidingWindowRateLimiter()
    assert limiter.check("login", limit=2, window_seconds=60, now=100) == (
        True,
        0,
    )
    assert limiter.check("login", limit=2, window_seconds=60, now=101) == (
        True,
        0,
    )
    allowed, retry_after = limiter.check(
        "login",
        limit=2,
        window_seconds=60,
        now=102,
    )
    assert not allowed
    assert retry_after == 59
    assert limiter.check("login", limit=2, window_seconds=60, now=161) == (
        True,
        0,
    )


def test_sliding_window_rate_limiter_bounds_identity_cardinality():
    limiter = SlidingWindowRateLimiter(max_tracked_keys=2)
    assert limiter.check("one", limit=2, window_seconds=60, now=100) == (True, 0)
    assert limiter.check("two", limit=2, window_seconds=60, now=100) == (True, 0)
    assert limiter.check("three", limit=2, window_seconds=60, now=100) == (
        True,
        0,
    )
    assert limiter.tracked_key_count == 2
