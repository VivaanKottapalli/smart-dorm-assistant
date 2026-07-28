from datetime import datetime, timedelta, timezone
import hashlib
import os
import secrets
import bcrypt
import jwt
from dotenv import load_dotenv

load_dotenv()

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = int(os.getenv("ACCESS_TOKEN_MINUTES", "60"))
if not JWT_SECRET_KEY:
    raise ValueError("JWT_SECRET_KEY was not found. Add it to your .env file.")

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()

def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed_password.encode())
    except ValueError:
        return False

def create_access_token(user_id: int) -> str:
    payload = {"sub": str(user_id), "exp": datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_MINUTES)}
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)

def decode_access_token(token: str) -> int | None:
    try:
        return int(jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None

def generate_device_api_key() -> str:
    return f"sda_{secrets.token_urlsafe(32)}"

def hash_device_api_key(api_key: str) -> str:
    return hashlib.sha256(api_key.encode()).hexdigest()
