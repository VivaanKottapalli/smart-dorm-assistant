import os
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
os.environ["DATABASE_URL"] = f"sqlite:///{BACKEND / 'test.db'}"
os.environ["JWT_SECRET_KEY"] = "test-secret-only-at-least-32-characters"
os.environ["ENVIRONMENT"] = "test"

import pytest
from fastapi.testclient import TestClient

from app.database import engine
from app.main import app
from app.models import Base
from app.services.rate_limits import auth_rate_limiter


@pytest.fixture(autouse=True)
def clean_database():
    auth_rate_limiter.reset()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
