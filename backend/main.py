from fastapi import FastAPI, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from database import engine, SessionLocal
import models
from fastapi.middleware.cors import CORSMiddleware

models.Base.metadata.create_all(bind=engine)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class SensorData(BaseModel):
    temperature: float
    humidity: float
    light: float
    noise: float

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

@app.get("/")
def home():
    return {"message": "Smart Dorm Assistant backend is running"}

@app.post("/sensor-data")
def receive_sensor_data(data: SensorData, db: Session = Depends(get_db)):
    reading = models.SensorReading(
        temperature=data.temperature,
        humidity=data.humidity,
        light=data.light,
        noise=data.noise
    )

    db.add(reading)
    db.commit()
    db.refresh(reading)

    return {"status": "success", "data": reading}

@app.get("/sensor-data")
def get_sensor_data(db: Session = Depends(get_db)):
    return db.query(models.SensorReading).all()

@app.get("/latest")
def get_latest_reading(db: Session = Depends(get_db)):
    reading = db.query(models.SensorReading).order_by(models.SensorReading.id.desc()).first()

    if reading is None:
        return {"message": "No readings"}

    return reading

@app.get("/stats")
def get_stats(db: Session = Depends(get_db)):
    return {"total_readings": db.query(models.SensorReading).count()}

@app.get("/average")
def get_average(db: Session = Depends(get_db)):
    readings = db.query(models.SensorReading).all()

    if len(readings) == 0:
        return {"message": "No readings"}

    avg_temp = sum(reading.temperature for reading in readings) / len(readings)
    avg_humidity = sum(reading.humidity for reading in readings) / len(readings)
    avg_light = sum(reading.light for reading in readings) / len(readings)
    avg_noise = sum(reading.noise for reading in readings) / len(readings)

    return {
        "average_temperature": round(avg_temp, 2),
        "average_humidity": round(avg_humidity, 2),
        "average_light": round(avg_light, 2),
        "average_noise": round(avg_noise, 2)
    }

@app.get("/highest-temperature")
def get_highest_temperature(db: Session = Depends(get_db)):
    readings = db.query(models.SensorReading).all()

    if len(readings) == 0:
        return {"message": "No readings"}

    highest = readings[0].temperature

    for reading in readings:
        if reading.temperature > highest:
            highest = reading.temperature

    return {"highest_temperature": highest}

@app.get("/history")
def get_history(db: Session = Depends(get_db)):
    readings = db.query(models.SensorReading).all()
    return readings