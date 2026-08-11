"""Add durable telemetry identity and device queue health.

Revision ID: 0004_telemetry_resilience
Revises: 0003_normalize_legacy_schema
"""
import sqlalchemy as sa

from alembic import op

revision = "0004_telemetry_resilience"
down_revision = "0003_normalize_legacy_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sensor_readings", sa.Column("event_id", sa.String(80)))
    op.add_column("sensor_readings", sa.Column("device_sequence", sa.BigInteger()))
    op.add_column("sensor_readings", sa.Column("captured_at", sa.DateTime(timezone=True)))
    op.add_column(
        "sensor_readings",
        sa.Column("time_trusted", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "sensor_readings",
        sa.Column("schema_version", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "sensor_readings",
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_unique_constraint(
        "uq_sensor_readings_device_event_id",
        "sensor_readings",
        ["device_id", "event_id"],
    )

    op.add_column(
        "devices",
        sa.Column(
            "hardware_model",
            sa.String(64),
            nullable=False,
            server_default="esp32-generic",
        ),
    )
    op.add_column(
        "devices",
        sa.Column(
            "expected_reporting_interval_seconds",
            sa.Integer(),
            nullable=False,
            server_default="5",
        ),
    )
    op.add_column(
        "devices",
        sa.Column(
            "buffered_reading_count",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column("devices", sa.Column("oldest_buffered_at", sa.DateTime(timezone=True)))
    op.add_column("devices", sa.Column("oldest_buffered_age_seconds", sa.BigInteger()))
    op.add_column(
        "devices",
        sa.Column(
            "dropped_reading_count",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "devices",
        sa.Column("last_upload_success_at", sa.DateTime(timezone=True)),
    )
    op.add_column(
        "devices",
        sa.Column(
            "retry_state",
            sa.String(32),
            nullable=False,
            server_default="idle",
        ),
    )


def downgrade() -> None:
    op.drop_column("devices", "retry_state")
    op.drop_column("devices", "last_upload_success_at")
    op.drop_column("devices", "dropped_reading_count")
    op.drop_column("devices", "oldest_buffered_age_seconds")
    op.drop_column("devices", "oldest_buffered_at")
    op.drop_column("devices", "buffered_reading_count")
    op.drop_column("devices", "expected_reporting_interval_seconds")
    op.drop_column("devices", "hardware_model")
    op.drop_constraint(
        "uq_sensor_readings_device_event_id",
        "sensor_readings",
        type_="unique",
    )
    op.drop_column("sensor_readings", "retry_count")
    op.drop_column("sensor_readings", "schema_version")
    op.drop_column("sensor_readings", "time_trusted")
    op.drop_column("sensor_readings", "captured_at")
    op.drop_column("sensor_readings", "device_sequence")
    op.drop_column("sensor_readings", "event_id")
