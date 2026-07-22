from sqlalchemy import Column, Integer, Float, DateTime
from datetime import datetime
from database import Base

class SensorReading(Base):
    __tablename__ = "sensor_readings"

    id = Column(Integer, primary_key=True, index=True)
    temperature = Column(Float)
    humidity = Column(Float)
    light = Column(Float)
    noise = Column(Float)
    timestamp = Column(DateTime, default=datetime.now)