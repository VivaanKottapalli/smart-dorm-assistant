"""Normalize safe legacy indexes, nullability, and reading timestamps.

Revision ID: 0003_normalize_legacy_schema
Revises: 0002_phase2_device_fields
"""
import os

import sqlalchemy as sa

from alembic import op

revision = "0003_normalize_legacy_schema"
down_revision = "0002_phase2_device_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    op.execute("DROP INDEX IF EXISTS ix_users_id")
    op.execute("DROP INDEX IF EXISTS ix_devices_id")
    op.execute("DROP INDEX IF EXISTS ix_sensor_readings_id")

    inspector = sa.inspect(bind)
    columns = {column["name"]: column for column in inspector.get_columns("sensor_readings")}
    null_device_count = bind.execute(
        sa.text("SELECT COUNT(*) FROM sensor_readings WHERE device_id IS NULL")
    ).scalar_one()
    if null_device_count:
        configured_device_id = os.getenv("LEGACY_READING_DEVICE_ID")
        if configured_device_id:
            legacy_device_id = int(configured_device_id)
        else:
            candidates = bind.execute(
                sa.text(
                    """
                    SELECT device_id
                    FROM sensor_readings
                    WHERE device_id IS NOT NULL
                    GROUP BY device_id
                    ORDER BY device_id
                    """
                )
            ).scalars().all()
            if len(candidates) != 1:
                raise RuntimeError(
                    "Legacy readings need a device owner. Set "
                    "LEGACY_READING_DEVICE_ID to an existing devices.id, then retry."
                )
            legacy_device_id = candidates[0]
        device_exists = bind.execute(
            sa.text("SELECT 1 FROM devices WHERE id = :device_id"),
            {"device_id": legacy_device_id},
        ).first()
        if device_exists is None:
            raise RuntimeError("LEGACY_READING_DEVICE_ID does not reference a device.")
        bind.execute(
            sa.text(
                "UPDATE sensor_readings SET device_id = :device_id "
                "WHERE device_id IS NULL"
            ),
            {"device_id": legacy_device_id},
        )

    for name in ("temperature", "humidity", "light", "noise", "device_id", "timestamp"):
        if columns[name]["nullable"]:
            null_count = bind.execute(
                sa.text(f"SELECT COUNT(*) FROM sensor_readings WHERE {name} IS NULL")
            ).scalar_one()
            if null_count:
                raise RuntimeError(
                    f"Cannot make sensor_readings.{name} required: "
                    f"{null_count} legacy rows contain NULL."
                )
            op.alter_column("sensor_readings", name, nullable=False)

    timestamp_type = columns["timestamp"]["type"]
    if not getattr(timestamp_type, "timezone", False):
        op.execute(
            """
            ALTER TABLE sensor_readings
            ALTER COLUMN timestamp TYPE TIMESTAMPTZ
            USING timestamp AT TIME ZONE current_setting('TimeZone')
            """
        )


def downgrade() -> None:
    # The removed indexes duplicated primary-key indexes. Recreating them would
    # intentionally reintroduce unnecessary indexes, so downgrade is a no-op.
    pass
