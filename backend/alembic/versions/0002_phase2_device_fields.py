"""Add Phase 2 device lifecycle and telemetry fields.

Revision ID: 0002_phase2_device_fields
Revises: 0001_initial
"""
import sqlalchemy as sa

from alembic import op

revision = "0002_phase2_device_fields"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("api_key_prefix", sa.String(16), nullable=True))
    op.add_column(
        "devices",
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column("devices", sa.Column("wifi_rssi", sa.Integer(), nullable=True))
    op.add_column("devices", sa.Column("uptime_seconds", sa.BigInteger(), nullable=True))
    op.add_column(
        "devices",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )


def downgrade() -> None:
    op.drop_column("devices", "updated_at")
    op.drop_column("devices", "uptime_seconds")
    op.drop_column("devices", "wifi_rssi")
    op.drop_column("devices", "is_enabled")
    op.drop_column("devices", "api_key_prefix")
