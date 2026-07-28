-- Run this once if your sensor_readings table already exists.
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    location VARCHAR(200) NOT NULL DEFAULT '',
    api_key_hash VARCHAR(64) UNIQUE NOT NULL,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_seen TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS device_id INTEGER;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS location VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS device_type VARCHAR(50) NOT NULL DEFAULT 'ESP32';
ALTER TABLE devices ADD COLUMN IF NOT EXISTS firmware_version VARCHAR(100);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS api_key_prefix VARCHAR(16);
ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS wifi_rssi INTEGER;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS uptime_seconds BIGINT;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS wifi_rssi INTEGER;
ALTER TABLE sensor_readings ADD COLUMN IF NOT EXISTS uptime_seconds BIGINT;
DO $$ BEGIN
    ALTER TABLE sensor_readings ADD CONSTRAINT sensor_readings_device_id_fkey
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS ix_sensor_readings_device_id ON sensor_readings(device_id);
CREATE INDEX IF NOT EXISTS ix_devices_owner_id ON devices(owner_id);
CREATE INDEX IF NOT EXISTS ix_sensor_readings_timestamp ON sensor_readings(timestamp);
CREATE INDEX IF NOT EXISTS ix_sensor_readings_device_timestamp
    ON sensor_readings(device_id, timestamp);

-- Before enforcing NOT NULL, assign or remove any legacy readings with no device.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM sensor_readings WHERE device_id IS NULL) THEN
        ALTER TABLE sensor_readings ALTER COLUMN device_id SET NOT NULL;
    ELSE
        RAISE NOTICE 'device_id remains nullable: backfill legacy sensor_readings first';
    END IF;
END $$;
