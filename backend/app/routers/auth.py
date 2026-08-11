from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db
from app.models import User
from app.schemas import TokenResponse, UserCreate, UserLogin, UserPublic
from app.services.authentication import authenticate_user, register_user
from app.services.rate_limits import enforce_auth_rate_limit

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(
    data: UserCreate,
    request: Request,
    db: Session = Depends(get_db),
):
    enforce_auth_rate_limit(request, action="register", identity=str(data.email))
    return register_user(db, data)


@router.post("/login", response_model=TokenResponse)
def login(
    data: UserLogin,
    request: Request,
    db: Session = Depends(get_db),
):
    enforce_auth_rate_limit(request, action="login", identity=str(data.email))
    return authenticate_user(db, data)


@router.get("/me", response_model=UserPublic)
def me(user: User = Depends(get_current_user)):
    return user
