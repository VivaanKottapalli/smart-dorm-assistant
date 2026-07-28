"""Add firmware releases and device OTA workflows.

Revision ID: 0006_firmware_ota
Revises: 0005_alerts
"""
from alembic import op
import sqlalchemy as sa


revision = "0006_firmware_ota"
down_revision = "0005_alerts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "firmware_releases",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("release_notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("file_name", sa.String(180), nullable=False, unique=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("file_size", sa.BigInteger(), nullable=False),
        sa.Column("hardware_model", sa.String(64), nullable=False),
        sa.Column("minimum_current_version", sa.String(32)),
        sa.Column("channel", sa.String(12), nullable=False, server_default="stable"),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "hardware_model",
            "version",
            "channel",
            name="uq_firmware_release_target_version_channel",
        ),
    )
    op.create_table(
        "firmware_updates",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "device_id",
            sa.Integer(),
            sa.ForeignKey("devices.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "release_id",
            sa.Integer(),
            sa.ForeignKey("firmware_releases.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "requested_by_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("state", sa.String(24), nullable=False, server_default="REQUESTED"),
        sa.Column("active_key", sa.String(12)),
        sa.Column("progress_percent", sa.Float()),
        sa.Column("failure_code", sa.String(64)),
        sa.Column("status_message", sa.String(240)),
        sa.Column("installed_version", sa.String(32)),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("last_reported_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "device_id",
            "active_key",
            name="uq_firmware_updates_device_active_key",
        ),
    )
    op.create_index("ix_firmware_updates_device_id", "firmware_updates", ["device_id"])
    op.create_index("ix_firmware_updates_release_id", "firmware_updates", ["release_id"])
    op.create_index("ix_firmware_updates_state", "firmware_updates", ["state"])


def downgrade() -> None:
    op.drop_index("ix_firmware_updates_state", table_name="firmware_updates")
    op.drop_index("ix_firmware_updates_release_id", table_name="firmware_updates")
    op.drop_index("ix_firmware_updates_device_id", table_name="firmware_updates")
    op.drop_table("firmware_updates")
    op.drop_table("firmware_releases")
