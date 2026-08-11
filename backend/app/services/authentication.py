import logging

from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.exceptions import AppError
from app.models import User
from app.schemas import UserCreate, UserLogin
from app.security import create_access_token, hash_password, verify_password

logger = logging.getLogger("smart_dorm.auth")
_DUMMY_PASSWORD_HASH = (
    "$2b$12$MAHEb8qGr7mbwTteAlPRSOqkGIpjUiHMGrWE8EmEkJQFAnhqpH/K."
)


def register_user(db: Session, data: UserCreate) -> dict:
    email = data.email.lower().strip()
    username = data.username.strip()
    duplicate = db.query(User.id).filter(
        or_(User.email == email, User.username == username)
    ).first()
    if duplicate:
        raise AppError(
            409,
            "ACCOUNT_CONFLICT",
            "Email or username is already registered.",
        )
    user = User(
        username=username,
        email=email,
        hashed_password=hash_password(data.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(
            409,
            "ACCOUNT_CONFLICT",
            "Email or username is already registered.",
        )
    except SQLAlchemyError:
        db.rollback()
        raise
    db.refresh(user)
    return {"access_token": create_access_token(user.id), "user": user}


def authenticate_user(db: Session, data: UserLogin) -> dict:
    email = data.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    password_matches = verify_password(
        data.password,
        user.hashed_password if user is not None else _DUMMY_PASSWORD_HASH,
    )
    if user is None or not password_matches:
        logger.warning("failed_login")
        raise AppError(
            401,
            "INVALID_CREDENTIALS",
            "Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return {"access_token": create_access_token(user.id), "user": user}
