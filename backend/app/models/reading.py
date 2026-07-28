from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.datetime import utc_now


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (
        Index("ix_sensor_readings_device_timestamp", "device_id", "timestamp"),
        UniqueConstraint(
            "device_id",
            "event_id",
            name="uq_sensor_readings_device_event_id",
        ),
    )

    id = Column(Integer, primary_key=True)
    temperature = Column(Float, nullable=False)
    humidity = Column(Float, nullable=False)
    light = Column(Float, nullable=False)
    noise = Column(Float, nullable=False)
    wifi_rssi = Column(Integer, nullable=True)
    uptime_seconds = Column(BigInteger, nullable=True)
    event_id = Column(String(80), nullable=True)
    device_sequence = Column(BigInteger, nullable=True)
    captured_at = Column(DateTime(timezone=True), nullable=True)
    time_trusted = Column(Boolean, nullable=False, default=False)
    schema_version = Column(Integer, nullable=False, default=1)
    retry_count = Column(Integer, nullable=False, default=0)
    timestamp = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    device = relationship("Device", back_populates="readings")
