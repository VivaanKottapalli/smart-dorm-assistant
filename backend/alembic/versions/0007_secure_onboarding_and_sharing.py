"""Add secure device onboarding and account sharing.

Revision ID: 0007_onboarding_sharing
Revises: 0006_firmware_ota
"""
import sqlalchemy as sa

from alembic import op

revision = "0007_onboarding_sharing"
down_revision = "0006_firmware_ota"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "devices",
        sa.Column("description", sa.String(500), nullable=False, server_default=""),
    )
    op.add_column(
        "devices",
        sa.Column("hardware_id", sa.String(96), nullable=True),
    )
    op.create_index(
        "ix_devices_hardware_id",
        "devices",
        ["hardware_id"],
        unique=True,
    )

    op.create_table(
        "device_onboarding_sessions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("public_id", sa.String(48), nullable=False),
        sa.Column(
            "device_id",
            sa.Integer(),
            sa.ForeignKey("devices.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "owner_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("setup_code_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(40), nullable=False),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("hardware_id", sa.String(96)),
        sa.Column("firmware_version", sa.String(100)),
        sa.Column("failure_code", sa.String(64)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True)),
        sa.Column("first_reading_at", sa.DateTime(timezone=True)),
        sa.Column("last_attempt_at", sa.DateTime(timezone=True)),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "device_id",
            name="uq_device_onboarding_sessions_device_id",
        ),
    )
    op.create_index(
        "ix_device_onboarding_sessions_public_id",
        "device_onboarding_sessions",
        ["public_id"],
        unique=True,
    )
    op.create_index(
        "ix_device_onboarding_sessions_owner_user_id",
        "device_onboarding_sessions",
        ["owner_user_id"],
    )
    op.create_index(
        "ix_device_onboarding_sessions_setup_code_hash",
        "device_onboarding_sessions",
        ["setup_code_hash"],
        unique=True,
    )

    op.create_table(
        "device_memberships",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "device_id",
            sa.Integer(),
            sa.ForeignKey("devices.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "device_id",
            "user_id",
            name="uq_device_memberships_device_user",
        ),
    )
    op.create_index(
        "ix_device_memberships_device_id",
        "device_memberships",
        ["device_id"],
    )
    op.create_index(
        "ix_device_memberships_user_id",
        "device_memberships",
        ["user_id"],
    )

    op.create_table(
        "device_invitations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("public_id", sa.String(48), nullable=False),
        sa.Column(
            "device_id",
            sa.Integer(),
            sa.ForeignKey("devices.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "invited_by_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("recipient_email", sa.String(255), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("active_key", sa.String(16)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint(
            "device_id",
            "recipient_email",
            "active_key",
            name="uq_device_invitations_active_recipient",
        ),
    )
    op.create_index(
        "ix_device_invitations_public_id",
        "device_invitations",
        ["public_id"],
        unique=True,
    )
    op.create_index(
        "ix_device_invitations_device_id",
        "device_invitations",
        ["device_id"],
    )
    op.create_index(
        "ix_device_invitations_recipient_email",
        "device_invitations",
        ["recipient_email"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_device_invitations_recipient_email",
        table_name="device_invitations",
    )
    op.drop_index(
        "ix_device_invitations_device_id",
        table_name="device_invitations",
    )
    op.drop_index(
        "ix_device_invitations_public_id",
        table_name="device_invitations",
    )
    op.drop_table("device_invitations")
    op.drop_index(
        "ix_device_memberships_user_id",
        table_name="device_memberships",
    )
    op.drop_index(
        "ix_device_memberships_device_id",
        table_name="device_memberships",
    )
    op.drop_table("device_memberships")
    op.drop_index(
        "ix_device_onboarding_sessions_setup_code_hash",
        table_name="device_onboarding_sessions",
    )
    op.drop_index(
        "ix_device_onboarding_sessions_owner_user_id",
        table_name="device_onboarding_sessions",
    )
    op.drop_index(
        "ix_device_onboarding_sessions_public_id",
        table_name="device_onboarding_sessions",
    )
    op.drop_table("device_onboarding_sessions")
    op.drop_index("ix_devices_hardware_id", table_name="devices")
    op.drop_column("devices", "hardware_id")
    op.drop_column("devices", "description")
