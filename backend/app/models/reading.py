from sqlalchemy import BigInteger, Column, DateTime, Float, ForeignKey, Index, Integer
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.datetime import utc_now


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (
        Index("ix_sensor_readings_device_timestamp", "device_id", "timestamp"),
    )

    id = Column(Integer, primary_key=True)
    temperature = Column(Float, nullable=False)
    humidity = Column(Float, nullable=False)
    light = Column(Float, nullable=False)
    noise = Column(Float, nullable=False)
    wifi_rssi = Column(Integer, nullable=True)
    uptime_seconds = Column(BigInteger, nullable=True)
    timestamp = Column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    device_id = Column(
        Integer,
        ForeignKey("devices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    device = relationship("Device", back_populates="readings")
