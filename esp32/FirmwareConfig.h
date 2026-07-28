#pragma once

#include <Arduino.h>

namespace FirmwareConfig {

inline constexpr char VERSION[] = "2.0.0-oled";
inline constexpr char DEVICE_NAME[] = "Smart Dorm";

// Hardware values preserved from the existing firmware.
inline constexpr uint8_t OLED_WIDTH = 128;
inline constexpr uint8_t OLED_HEIGHT = 64;
inline constexpr int8_t OLED_RESET_PIN = -1;
inline constexpr uint8_t OLED_I2C_ADDRESS = 0x3C;
inline constexpr int8_t I2C_SDA_PIN = 21;
inline constexpr int8_t I2C_SCL_PIN = 22;
inline constexpr int8_t DHT_PIN = 4;

// No button pins existed in the repository. Leave disabled until wired.
// Set ACTION_BUTTON_PIN for one-button navigation. Optionally set NEXT/PREV too.
inline constexpr int8_t ACTION_BUTTON_PIN = -1;
inline constexpr int8_t NEXT_BUTTON_PIN = -1;
inline constexpr int8_t PREVIOUS_BUTTON_PIN = -1;
inline constexpr bool BUTTON_ACTIVE_LOW = true;

inline constexpr uint32_t SENSOR_INTERVAL_MS = 2000;
inline constexpr uint32_t UPLOAD_INTERVAL_MS = 5000;
inline constexpr uint32_t OLED_REFRESH_INTERVAL_MS = 200;
inline constexpr uint32_t HTTP_TIMEOUT_MS = 5000;
inline constexpr uint8_t MAX_UPLOAD_ATTEMPTS = 3;
inline constexpr uint32_t WIFI_INITIAL_BACKOFF_MS = 1000;
inline constexpr uint32_t WIFI_MAX_BACKOFF_MS = 30000;

inline constexpr uint32_t AUTO_ROTATE_INTERVAL_MS = 8000;
inline constexpr uint32_t MANUAL_ROTATION_PAUSE_MS = 20000;
inline constexpr uint32_t RETURN_HOME_IDLE_MS = 45000;
inline constexpr uint32_t BOOT_ANIMATION_MS = 2200;
inline constexpr uint32_t TRANSITION_MS = 180;
inline constexpr uint32_t ALERT_INTERRUPT_MS = 6000;
inline constexpr uint32_t LONG_PRESS_MS = 1200;
inline constexpr uint32_t FACTORY_RESET_PRESS_MS = 9000;
inline constexpr uint32_t BUTTON_DEBOUNCE_MS = 35;

inline constexpr bool USE_FAHRENHEIT = true;
inline constexpr float HIGH_TEMPERATURE_C = 27.0F;
inline constexpr float LOW_TEMPERATURE_C = 17.0F;
inline constexpr float HIGH_HUMIDITY_PERCENT = 70.0F;
inline constexpr float LOW_LIGHT_LUX = 80.0F;
inline constexpr float HIGH_NOISE_DB = 70.0F;

inline constexpr bool DEBUG_LOGGING = true;
inline constexpr bool DEBUG_STACK_WATERMARKS = true;
inline constexpr uint32_t STACK_REPORT_INTERVAL_MS = 30000;

inline constexpr uint32_t SENSOR_TASK_STACK = 3072;
inline constexpr uint32_t NETWORK_TASK_STACK = 4096;
inline constexpr uint32_t TELEMETRY_TASK_STACK = 6144;
inline constexpr uint32_t DISPLAY_TASK_STACK = 4096;
inline constexpr uint32_t BUTTON_TASK_STACK = 2048;
inline constexpr uint32_t HEARTBEAT_TASK_STACK = 2048;

}  // namespace FirmwareConfig
