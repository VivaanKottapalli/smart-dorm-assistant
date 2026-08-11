# syntax=docker/dockerfile:1
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

RUN groupadd --system smartdorm \
    && useradd --system --gid smartdorm --home-dir /app smartdorm

COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt

COPY alembic ./alembic
COPY alembic.ini main.py ./
COPY app ./app
COPY scripts ./scripts

RUN mkdir -p /data/firmware \
    && chown -R smartdorm:smartdorm /app /data/firmware

USER smartdorm
EXPOSE 8010
STOPSIGNAL SIGTERM

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8010", "--timeout-graceful-shutdown", "15"]
