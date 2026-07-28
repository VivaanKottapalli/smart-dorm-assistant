#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <Wire.h>

#include "ButtonInput.h"
#include "DeviceState.h"
#include "DisplayUi.h"
#include "FirmwareConfig.h"
#include "secrets.h"

namespace {
Adafruit_SSD1306 display(FirmwareConfig::OLED_WIDTH,
                         FirmwareConfig::OLED_HEIGHT, &Wire,
                         FirmwareConfig::OLED_RESET_PIN);
DHT dht(FirmwareConfig::DHT_PIN, DHT11);
DisplayUi displayUi(display);

float smoothedTemperatureC = NAN;
float smoothedHumidity = NAN;

void debugTaskStack(const char* taskName, uint32_t& lastReportMs) {
  if (!FirmwareConfig::DEBUG_STACK_WATERMARKS) return;
  const uint32_t nowMs = millis();
  if (nowMs - lastReportMs < FirmwareConfig::STACK_REPORT_INTERVAL_MS) return;
  lastReportMs = nowMs;
  Serial.printf("[stack] %s high-water=%u words\n", taskName,
                static_cast<unsigned>(uxTaskGetStackHighWaterMark(nullptr)));
}

float smooth(float previous, float sample) {
  constexpr float alpha = 0.25F;
  return std::isfinite(previous) ? previous + alpha * (sample - previous)
                                 : sample;
}

uint8_t calculateScore(float temperatureC, bool temperatureValid,
                       float humidity, bool humidityValid, float light,
                       bool lightValid, float noise, bool noiseValid,
                       char* limitingFactor, size_t factorSize) {
  float score = 100.0F;
  float largestPenalty = 0.0F;
  const char* factor = "All factors good";

  auto applyPenalty = [&](float penalty, const char* label) {
    score -= penalty;
    if (penalty > largestPenalty) {
      largestPenalty = penalty;
      factor = label;
    }
  };

  if (temperatureValid) {
    const float distance = temperatureC < 20.0F
                               ? 20.0F - temperatureC
                               : temperatureC > 24.0F ? temperatureC - 24.0F
                                                     : 0.0F;
    applyPenalty(min(35.0F, distance * 7.0F), "Temperature");
  }
  if (humidityValid) {
    const float distance = humidity < 35.0F
                               ? 35.0F - humidity
                               : humidity > 60.0F ? humidity - 60.0F : 0.0F;
    applyPenalty(min(30.0F, distance * 1.5F), "Humidity");
  }
  if (lightValid && light < FirmwareConfig::LOW_LIGHT_LUX) {
    applyPenalty(min(20.0F, (FirmwareConfig::LOW_LIGHT_LUX - light) / 4.0F),
                 "Low light");
  }
  if (noiseValid && noise > 45.0F) {
    applyPenalty(min(25.0F, (noise - 45.0F) * 1.25F), "Noise");
  }
  if (!temperatureValid && !humidityValid && !lightValid && !noiseValid) {
    score = 0;
    factor = "Waiting for data";
  }
  snprintf(limitingFactor, factorSize, "%s", factor);
  return static_cast<uint8_t>(constrain(lroundf(score), 0L, 100L));
}

uint16_t calculateSensorAlerts(float temperatureC, bool temperatureValid,
                               float humidity, bool humidityValid, float light,
                               bool lightValid, float noise, bool noiseValid) {
  uint16_t alerts = ALERT_NONE;
  if (temperatureValid &&
      temperatureC > FirmwareConfig::HIGH_TEMPERATURE_C) {
    alerts |= ALERT_HIGH_TEMPERATURE;
  }
  if (humidityValid &&
      humidity > FirmwareConfig::HIGH_HUMIDITY_PERCENT) {
    alerts |= ALERT_HIGH_HUMIDITY;
  }
  if (lightValid && light < FirmwareConfig::LOW_LIGHT_LUX) {
    alerts |= ALERT_LOW_LIGHT;
  }
  if (noiseValid && noise > FirmwareConfig::HIGH_NOISE_DB) {
    alerts |= ALERT_EXCESSIVE_NOISE;
  }
  return alerts;
}

void sensorTask(void*) {
  dht.begin();
  TickType_t lastWake = xTaskGetTickCount();
  uint32_t lastStackReportMs = 0;

  while (true) {
    const float humiditySample = dht.readHumidity();
    const float temperatureSampleC = dht.readTemperature(false);
    const bool temperatureValid =
        std::isfinite(temperatureSampleC) && temperatureSampleC >= -40.0F &&
        temperatureSampleC <= 80.0F;
    const bool humidityValid =
        std::isfinite(humiditySample) && humiditySample >= 0.0F &&
        humiditySample <= 100.0F;

    if (temperatureValid) {
      smoothedTemperatureC =
          smooth(smoothedTemperatureC, temperatureSampleC);
    }
    if (humidityValid) {
      smoothedHumidity = smooth(smoothedHumidity, humiditySample);
    }

    // No light/noise sensor pins exist in the current hardware definition.
    const float light = NAN;
    const float noise = NAN;
    const bool lightValid = false;
    const bool noiseValid = false;
    char limitingFactor[18];
    const uint8_t score =
        calculateScore(smoothedTemperatureC, temperatureValid, smoothedHumidity,
                       humidityValid, light, lightValid, noise, noiseValid,
                       limitingFactor, sizeof(limitingFactor));
    const uint16_t alerts =
        calculateSensorAlerts(smoothedTemperatureC, temperatureValid,
                              smoothedHumidity, humidityValid, light, lightValid,
                              noise, noiseValid);

    deviceState.updateSensors(
        smoothedTemperatureC, temperatureValid, smoothedHumidity, humidityValid,
        light, lightValid, noise, noiseValid, score, limitingFactor, millis(),
        alerts);

    if (FirmwareConfig::DEBUG_LOGGING) {
      Serial.printf("[sensor] temp=%.1fC humidity=%.1f%% valid=%d/%d\n",
                    smoothedTemperatureC, smoothedHumidity, temperatureValid,
                    humidityValid);
    }
    debugTaskStack("sensor", lastStackReportMs);
    vTaskDelayUntil(&lastWake,
                    pdMS_TO_TICKS(FirmwareConfig::SENSOR_INTERVAL_MS));
  }
}

void networkTask(void*) {
  uint32_t reconnectCount = 0;
  uint32_t backoffMs = FirmwareConfig::WIFI_INITIAL_BACKOFF_MS;
  uint32_t nextAttemptMs = 0;
  bool connectionStarted = false;
  uint32_t lastStackReportMs = 0;

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);

  while (true) {
    const uint32_t nowMs = millis();
    if (WiFi.status() == WL_CONNECTED) {
      const String ip = WiFi.localIP().toString();
      deviceState.updateNetwork(WifiState::CONNECTED, WiFi.RSSI(), ip.c_str(),
                                reconnectCount);
      backoffMs = FirmwareConfig::WIFI_INITIAL_BACKOFF_MS;
      connectionStarted = false;
    } else if (!connectionStarted ||
               static_cast<int32_t>(nowMs - nextAttemptMs) >= 0) {
      deviceState.updateNetwork(WifiState::CONNECTING, -127, "--",
                                reconnectCount);
      WiFi.disconnect(false, false);
      WiFi.begin(ssid, password);
      connectionStarted = true;
      ++reconnectCount;
      nextAttemptMs = nowMs + backoffMs;
      backoffMs = min<uint32_t>(backoffMs * 2,
                                FirmwareConfig::WIFI_MAX_BACKOFF_MS);
      if (FirmwareConfig::DEBUG_LOGGING) {
        Serial.printf("[wifi] connect attempt %lu\n",
                      static_cast<unsigned long>(reconnectCount));
      }
    } else {
      deviceState.updateNetwork(WifiState::DISCONNECTED, -127, "--",
                                reconnectCount);
    }

    debugTaskStack("network", lastStackReportMs);
    vTaskDelay(pdMS_TO_TICKS(250));
  }
}

bool uploadSnapshot(const DeviceSnapshot& snapshot, int32_t& responseCode) {
  if (snapshot.wifiState != WifiState::CONNECTED ||
      !snapshot.temperatureValid || !snapshot.humidityValid) {
    responseCode = -1;
    return false;
  }

  const float temperatureF =
      snapshot.temperatureC * 9.0F / 5.0F + 32.0F;
  // Preserve the backend contract: unavailable physical sensors remain zero in
  // telemetry, while the UI keeps them explicitly unavailable.
  const float payloadLight = snapshot.lightValid ? snapshot.lightLux : 0.0F;
  const float payloadNoise = snapshot.noiseValid ? snapshot.noiseDb : 0.0F;
  char json[420];
  const int length = snprintf(
      json, sizeof(json),
      "{\"temperature\":%.2f,\"humidity\":%.2f,\"light\":%.1f,"
      "\"noise\":%.1f,\"wifi_rssi\":%ld,\"uptime_seconds\":%lu,"
      "\"firmware_version\":\"%s\"}",
      temperatureF, snapshot.humidityPercent, payloadLight, payloadNoise,
      static_cast<long>(snapshot.wifiRssi),
      static_cast<unsigned long>(snapshot.uptimeSeconds),
      FirmwareConfig::VERSION);
  if (length <= 0 || static_cast<size_t>(length) >= sizeof(json)) {
    responseCode = -2;
    return false;
  }

  HTTPClient http;
  http.setTimeout(FirmwareConfig::HTTP_TIMEOUT_MS);
  if (!http.begin(serverUrl)) {
    responseCode = -3;
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-API-Key", deviceApiKey);
  responseCode = http.POST(reinterpret_cast<uint8_t*>(json), length);
  http.end();
  return responseCode >= 200 && responseCode < 300;
}

void telemetryTask(void*) {
  TickType_t lastWake = xTaskGetTickCount();
  uint32_t lastStackReportMs = 0;
  while (true) {
    DeviceSnapshot snapshot;
    if (deviceState.snapshot(snapshot)) {
      int32_t responseCode = -1;
      bool success = false;
      for (uint8_t attempt = 0;
           attempt < FirmwareConfig::MAX_UPLOAD_ATTEMPTS; ++attempt) {
        success = uploadSnapshot(snapshot, responseCode);
        if (success || responseCode == 401 || responseCode == 403) break;
        if (attempt + 1 < FirmwareConfig::MAX_UPLOAD_ATTEMPTS) {
          vTaskDelay(pdMS_TO_TICKS(500UL << attempt));
        }
      }
      deviceState.updateTelemetry(responseCode, success, millis());
      if (FirmwareConfig::DEBUG_LOGGING) {
        Serial.printf("[upload] status=%ld success=%d\n",
                      static_cast<long>(responseCode), success);
      }
    }
    debugTaskStack("telemetry", lastStackReportMs);
    vTaskDelayUntil(&lastWake,
                    pdMS_TO_TICKS(FirmwareConfig::UPLOAD_INTERVAL_MS));
  }
}

void displayTask(void*) {
  if (!displayUi.begin()) {
    Serial.println("[oled] SSD1306 initialization failed");
    vTaskDelete(nullptr);
    return;
  }
  Serial.println("[oled] SSD1306 ready");

  TickType_t lastWake = xTaskGetTickCount();
  uint32_t lastStackReportMs = 0;
  while (true) {
    DeviceSnapshot snapshot;
    if (deviceState.snapshot(snapshot)) {
      ButtonEvent event;
      while (buttonEventQueue != nullptr &&
             xQueueReceive(buttonEventQueue, &event, 0) == pdTRUE) {
        displayUi.handleButton(event, snapshot);
      }
      displayUi.tick(snapshot, millis());
    }
    debugTaskStack("display", lastStackReportMs);
    vTaskDelayUntil(
        &lastWake,
        pdMS_TO_TICKS(FirmwareConfig::OLED_REFRESH_INTERVAL_MS));
  }
}

void heartbeatTask(void*) {
  TickType_t lastWake = xTaskGetTickCount();
  uint32_t lastStackReportMs = 0;
  while (true) {
    deviceState.updateHeartbeat(millis() / 1000UL, ESP.getFreeHeap());
    debugTaskStack("heartbeat", lastStackReportMs);
    vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(1000));
  }
}
}  // namespace

void setup() {
  Serial.begin(115200);
  Wire.begin(FirmwareConfig::I2C_SDA_PIN, FirmwareConfig::I2C_SCL_PIN);

  if (!deviceState.begin()) {
    Serial.println("[fatal] state synchronization initialization failed");
    while (true) vTaskDelay(pdMS_TO_TICKS(1000));
  }
  buttonEventQueue = xQueueCreate(8, sizeof(ButtonEvent));
  if (buttonEventQueue == nullptr) {
    Serial.println("[fatal] button event queue allocation failed");
    while (true) vTaskDelay(pdMS_TO_TICKS(1000));
  }

  xTaskCreatePinnedToCore(sensorTask, "sensors",
                          FirmwareConfig::SENSOR_TASK_STACK, nullptr, 2, nullptr,
                          1);
  xTaskCreatePinnedToCore(networkTask, "network",
                          FirmwareConfig::NETWORK_TASK_STACK, nullptr, 2,
                          nullptr, 0);
  xTaskCreatePinnedToCore(telemetryTask, "telemetry",
                          FirmwareConfig::TELEMETRY_TASK_STACK, nullptr, 1,
                          nullptr, 0);
  xTaskCreatePinnedToCore(displayTask, "display",
                          FirmwareConfig::DISPLAY_TASK_STACK, nullptr, 1,
                          nullptr, 1);
  xTaskCreatePinnedToCore(buttonTask, "buttons",
                          FirmwareConfig::BUTTON_TASK_STACK, nullptr, 1, nullptr,
                          1);
  xTaskCreatePinnedToCore(heartbeatTask, "heartbeat",
                          FirmwareConfig::HEARTBEAT_TASK_STACK, nullptr, 1,
                          nullptr, 1);
}

void loop() {
  // All work is task-owned. Keep the Arduino loop task cooperative.
  vTaskDelay(pdMS_TO_TICKS(1000));
}
