#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <WiFi.h>
#include <Wire.h>

#include "ButtonInput.h"
#include "DeviceState.h"
#include "DisplayUi.h"
#include "FirmwareConfig.h"
#include "HttpTransport.h"
#include "OtaManager.h"
#include "ProvisioningManager.h"
#include "TelemetryPolicy.h"
#include "TelemetryQueue.h"
#include "TimeKeeper.h"
#include "secrets.h"

#ifdef CONFIG_APP_ROLLBACK_ENABLE
extern "C" bool verifyOta() {
  return ESP.getFreeHeap() >= FirmwareConfig::OTA_MIN_FREE_HEAP_BYTES &&
         ESP.getFlashChipSize() >= 4UL * 1024UL * 1024UL;
}
#endif

namespace {
Adafruit_SSD1306 display(FirmwareConfig::OLED_WIDTH,
                         FirmwareConfig::OLED_HEIGHT, &Wire,
                         FirmwareConfig::OLED_RESET_PIN);
DHT dht(FirmwareConfig::DHT_PIN, DHT11);
DisplayUi displayUi(display);
TelemetryQueue telemetryQueue;
TimeKeeper timeKeeper;
OtaManager otaManager;
bool telemetryQueueReady = false;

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

void provisioningTask(void*) {
  uint32_t lastStackReportMs = 0;
  while (true) {
    provisioningManager.tick();
    if (WiFi.status() == WL_CONNECTED) {
      timeKeeper.tick(true);
    }
    debugTaskStack("provisioning", lastStackReportMs);
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

class DiscardResponseStream final : public Stream {
 public:
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
  void flush() override {}
  size_t write(uint8_t) override { return 1; }
  size_t write(const uint8_t*, size_t size) override { return size; }
};

class TelemetryHttpSession {
 public:
  int32_t post(const char* url, const char* apiKey, char* body,
               size_t bodyLength) {
    if (!ensure(url)) return -3;

    http_.addHeader("Content-Type", "application/json");
    http_.addHeader("X-Device-API-Key", apiKey);
    const int32_t responseCode =
        http_.POST(reinterpret_cast<uint8_t*>(body), bodyLength);
    if (responseCode < 0) {
      reset();
      return responseCode;
    }

    DiscardResponseStream responseSink;
    if (http_.writeToStream(&responseSink) < 0) {
      // The telemetry commit may already have succeeded; idempotent event IDs
      // make a later retry safe after rebuilding the connection.
      reset();
    }
    return responseCode;
  }

 private:
  bool ensure(const char* url) {
    if (ready_ && url_ == url) return true;
    reset();
    if (!HttpTransport::begin(
            http_, plain_, secure_, String(url),
            FirmwareConfig::HTTP_TIMEOUT_MS,
            FirmwareConfig::SERVER_ROOT_CA_PEM,
            FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
      return false;
    }
    http_.setReuse(true);
    url_ = url;
    ready_ = true;
    return true;
  }

  void reset() {
    if (ready_) http_.end();
    plain_.stop();
    secure_.stop();
    ready_ = false;
    url_ = "";
  }

  HTTPClient http_;
  WiFiClient plain_;
  NetworkClientSecure secure_;
  String url_;
  bool ready_ = false;
};

TelemetryHttpSession telemetryHttpSession;

bool uploadRecord(const TelemetryRecord& record, const DeviceSnapshot& snapshot,
                  const char* retryState, int32_t& responseCode) {
  if (snapshot.wifiState != WifiState::CONNECTED) {
    responseCode = -1;
    return false;
  }

  char eventId[40];
  telemetryQueue.eventId(record, eventId, sizeof(eventId));
  const bool recordTimeTrusted =
      (record.flags & TELEMETRY_FLAG_TIME_TRUSTED) != 0;
  char captureField[64] = "";
  if (recordTimeTrusted) {
    char capturedAt[24];
    timeKeeper.iso8601(record.capturedEpochSeconds, capturedAt,
                       sizeof(capturedAt));
    snprintf(captureField, sizeof(captureField),
             ",\"captured_at\":\"%s\"", capturedAt);
  }

  const size_t bufferedCount = telemetryQueueReady ? telemetryQueue.size() : 0;
  const bool nowTrusted = timeKeeper.trusted();
  const uint64_t nowEpoch = timeKeeper.epochSeconds();
  const uint32_t oldestAge =
      telemetryQueueReady
          ? telemetryQueue.oldestAgeSeconds(millis(), nowEpoch, nowTrusted)
          : 0;
  char oldestField[64] = "";
  uint64_t oldestEpoch = 0;
  if (telemetryQueueReady &&
      telemetryQueue.oldestTrustedTimestamp(oldestEpoch)) {
    char oldestAt[24];
    timeKeeper.iso8601(oldestEpoch, oldestAt, sizeof(oldestAt));
    snprintf(oldestField, sizeof(oldestField),
             ",\"oldest_buffered_at\":\"%s\"", oldestAt);
  }

  char json[960];
  const int length = snprintf(
      json, sizeof(json),
      "{\"temperature\":%.2f,\"humidity\":%.2f,\"light\":%.1f,"
      "\"noise\":%.1f,\"wifi_rssi\":%ld,\"uptime_seconds\":%lu,"
      "\"firmware_version\":\"%s\",\"event_id\":\"%s\","
      "\"device_sequence\":%llu,\"time_trusted\":%s,"
      "\"schema_version\":%u,\"retry_count\":%u,"
      "\"buffered_reading_count\":%u,"
      "\"oldest_buffered_age_seconds\":%lu,"
      "\"dropped_reading_count\":%llu,\"retry_state\":\"%s\"%s%s}",
      record.temperatureF, record.humidityPercent, record.light, record.noise,
      static_cast<long>(record.wifiRssi),
      static_cast<unsigned long>(record.capturedUptimeMs / 1000UL),
      FirmwareConfig::VERSION, eventId,
      static_cast<unsigned long long>(record.sequence),
      recordTimeTrusted ? "true" : "false",
      static_cast<unsigned>(record.schemaVersion),
      static_cast<unsigned>(record.retryCount),
      static_cast<unsigned>(bufferedCount),
      static_cast<unsigned long>(oldestAge),
      static_cast<unsigned long long>(
          telemetryQueueReady ? telemetryQueue.droppedCount() : 0),
      retryState, captureField, oldestField);
  if (length <= 0 || static_cast<size_t>(length) >= sizeof(json)) {
    responseCode = -2;
    return false;
  }

  char serverUrl[192];
  char apiKey[97];
  if (!provisioningManager.copyCredentials(
          serverUrl, sizeof(serverUrl), apiKey, sizeof(apiKey))) {
    responseCode = -3;
    return false;
  }
  responseCode = telemetryHttpSession.post(
      serverUrl, apiKey, json, static_cast<size_t>(length));
  return responseCode >= 200 && responseCode < 300;
}

void telemetryTask(void*) {
  TickType_t lastWake = xTaskGetTickCount();
  uint32_t lastStackReportMs = 0;
  uint32_t nextAttemptMs = 0;
  uint16_t failureCount = 0;
  bool authenticationPaused = false;
  bool firstUploadAnnounced = false;

  while (true) {
    DeviceSnapshot snapshot;
    if (deviceState.snapshot(snapshot)) {
      const uint32_t nowMs = millis();
      const bool due =
          static_cast<int32_t>(nowMs - nextAttemptMs) >= 0;
      const bool connected =
          snapshot.wifiState == WifiState::CONNECTED &&
          provisioningManager.readyForTelemetry() &&
          !otaManager.inProgress();
      if (authenticationPaused && due) authenticationPaused = false;

      bool attemptedUpload = false;
      bool uploadedSuccessfully = false;
      int32_t responseCode = -1;
      const size_t queueBefore =
          telemetryQueueReady ? telemetryQueue.size() : 0;

      TelemetryRecord current;
      // Buffer readings during a network outage only when they belong to an
      // already-verified device. An unassigned monitor in setup must not carry
      // pre-ownership data into the next account that provisions it.
      bool currentValid = provisioningManager.hasVerifiedIdentity() &&
                          snapshot.temperatureValid && snapshot.humidityValid;
      if (currentValid) {
        const float temperatureF =
            snapshot.temperatureC * 9.0F / 5.0F + 32.0F;
        current = telemetryQueue.createRecord(
            temperatureF, snapshot.humidityPercent,
            snapshot.lightValid ? snapshot.lightLux : 0.0F,
            snapshot.noiseValid ? snapshot.noiseDb : 0.0F, snapshot.wifiRssi,
            nowMs, timeKeeper.epochSeconds(), timeKeeper.trusted());
      }

      // The normal path sends a current reading directly when no backlog
      // exists. Any queued data always takes precedence afterward.
      if (currentValid && queueBefore == 0 && connected && due &&
          !authenticationPaused) {
        attemptedUpload = true;
        uploadedSuccessfully =
            uploadRecord(current, snapshot, "idle", responseCode);
        const auto disposition =
            TelemetryPolicy::classifyHttpStatus(responseCode);
        if (disposition == TelemetryPolicy::UploadDisposition::SUCCESS) {
          failureCount = 0;
          if (!firstUploadAnnounced) {
            Serial.println(
                "{\"type\":\"progress\",\"protocol_version\":1,"
                "\"status\":\"first_reading_sent\"}");
            firstUploadAnnounced = true;
          }
          nextAttemptMs = nowMs + FirmwareConfig::UPLOAD_INTERVAL_MS;
        } else if (
            disposition ==
            TelemetryPolicy::UploadDisposition::CREDENTIALS_REVOKED) {
          // The backend no longer recognizes this identity. Clear the saved
          // identity and queue so readings from the old ownership context can
          // never be replayed into a newly provisioned device.
          authenticationPaused = true;
          ++failureCount;
          nextAttemptMs = nowMs + FirmwareConfig::AUTHENTICATION_RECHECK_MS;
          Serial.println(
              "[auth] device credentials revoked; returning to setup");
          provisioningManager.requestFactoryReset();
        } else if (
            disposition ==
            TelemetryPolicy::UploadDisposition::AUTHENTICATION_PAUSE) {
          if (telemetryQueueReady && !telemetryQueue.enqueue(current)) {
            telemetryQueue.noteDrop();
          }
          authenticationPaused = true;
          ++failureCount;
          nextAttemptMs =
              nowMs + FirmwareConfig::AUTHENTICATION_RECHECK_MS;
        } else if (
            disposition == TelemetryPolicy::UploadDisposition::RETRYABLE) {
          if (telemetryQueueReady && !telemetryQueue.enqueue(current)) {
            telemetryQueue.noteDrop();
          }
          ++failureCount;
          nextAttemptMs = nowMs + TelemetryPolicy::exponentialBackoffMs(
                                      failureCount,
                                      FirmwareConfig::RETRY_INITIAL_BACKOFF_MS,
                                      FirmwareConfig::RETRY_MAX_BACKOFF_MS,
                                      esp_random() % 1000UL);
        } else {
          // A permanent 4xx means retrying the same invalid record cannot
          // succeed. Count the loss and keep the device responsive.
          if (telemetryQueueReady) telemetryQueue.noteDrop();
          ++failureCount;
          nextAttemptMs = nowMs + FirmwareConfig::UPLOAD_INTERVAL_MS;
        }
      } else if (currentValid) {
        if (!telemetryQueueReady || !telemetryQueue.enqueue(current)) {
          if (telemetryQueueReady) telemetryQueue.noteDrop();
        }
      }

      // Do not retry a just-failed live reading in the same cycle. Existing
      // backlog is drained oldest-first with bounded, paced requests.
      if (!attemptedUpload && connected && due && !authenticationPaused &&
          telemetryQueueReady) {
        for (uint8_t drained = 0;
             drained < FirmwareConfig::QUEUE_DRAIN_PER_CYCLE; ++drained) {
          TelemetryRecord queued;
          if (!telemetryQueue.peek(queued)) break;
          attemptedUpload = true;
          responseCode =
              -1;
          const bool success =
              uploadRecord(queued, snapshot, "draining", responseCode);
          const auto disposition =
              TelemetryPolicy::classifyHttpStatus(responseCode);
          if (success ||
              disposition == TelemetryPolicy::UploadDisposition::SUCCESS) {
            if (!telemetryQueue.acknowledge(queued.sequence)) break;
            uploadedSuccessfully = true;
            failureCount = 0;
            if (!firstUploadAnnounced) {
              Serial.println(
                  "{\"type\":\"progress\",\"protocol_version\":1,"
                  "\"status\":\"first_reading_sent\"}");
              firstUploadAnnounced = true;
            }
            vTaskDelay(pdMS_TO_TICKS(FirmwareConfig::QUEUE_DRAIN_PACE_MS));
            continue;
          }
          uploadedSuccessfully = false;
          if (disposition ==
              TelemetryPolicy::UploadDisposition::CREDENTIALS_REVOKED) {
            authenticationPaused = true;
            ++failureCount;
            nextAttemptMs =
                nowMs + FirmwareConfig::AUTHENTICATION_RECHECK_MS;
            Serial.println(
                "[auth] device credentials revoked; returning to setup");
            provisioningManager.requestFactoryReset();
          } else if (disposition ==
              TelemetryPolicy::UploadDisposition::AUTHENTICATION_PAUSE) {
            telemetryQueue.incrementRetry(queued.sequence);
            authenticationPaused = true;
            ++failureCount;
            nextAttemptMs =
                nowMs + FirmwareConfig::AUTHENTICATION_RECHECK_MS;
          } else if (disposition ==
                     TelemetryPolicy::UploadDisposition::RETRYABLE) {
            telemetryQueue.incrementRetry(queued.sequence);
            ++failureCount;
            nextAttemptMs = nowMs + TelemetryPolicy::exponentialBackoffMs(
                                        failureCount,
                                        FirmwareConfig::RETRY_INITIAL_BACKOFF_MS,
                                        FirmwareConfig::RETRY_MAX_BACKOFF_MS,
                                        esp_random() % 1000UL);
          } else {
            telemetryQueue.discard(queued.sequence);
            ++failureCount;
            nextAttemptMs = nowMs + FirmwareConfig::UPLOAD_INTERVAL_MS;
          }
          break;
        }
      }

      if (attemptedUpload) {
        deviceState.updateTelemetry(responseCode, uploadedSuccessfully, nowMs);
      }
      const size_t queueAfter =
          telemetryQueueReady ? telemetryQueue.size() : 0;
      const char* retryState =
          authenticationPaused ? "authentication_paused"
          : !connected         ? "offline"
          : queueAfter > 0     ? "backoff"
                               : "idle";
      deviceState.updateQueueHealth(
          static_cast<uint16_t>(min<size_t>(queueAfter, UINT16_MAX)),
          telemetryQueueReady
              ? telemetryQueue.oldestAgeSeconds(
                    nowMs, timeKeeper.epochSeconds(), timeKeeper.trusted())
              : 0,
          telemetryQueueReady ? telemetryQueue.droppedCount() : 0, retryState,
          timeKeeper.trusted());
      if (FirmwareConfig::DEBUG_LOGGING) {
        Serial.printf(
            "[upload] status=%ld success=%d queued=%u retry=%s time=%s\n",
            static_cast<long>(responseCode), uploadedSuccessfully,
            static_cast<unsigned>(queueAfter), retryState,
            timeKeeper.trusted() ? "trusted" : "uptime");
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
        const UiAction action = displayUi.handleButton(event, snapshot);
        if (action == UiAction::START_RECONFIGURATION) {
          provisioningManager.requestReconfiguration();
        } else if (action == UiAction::CANCEL_RECONFIGURATION) {
          provisioningManager.requestCancel();
        } else if (action == UiAction::FACTORY_RESET) {
          provisioningManager.requestFactoryReset();
        }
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

void otaTask(void*) {
  TickType_t lastWake = xTaskGetTickCount();
  uint32_t lastStackReportMs = 0;
  while (true) {
    DeviceSnapshot snapshot;
    if (deviceState.snapshot(snapshot)) {
      otaManager.tick(snapshot);
    }
    debugTaskStack("ota", lastStackReportMs);
    vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(1000));
  }
}

void resetTelemetryIdentity() {
  if (!telemetryQueueReady) return;
  if (!telemetryQueue.resetForNewDevice()) {
    Serial.println("[storage] telemetry identity reset failed");
    telemetryQueueReady = false;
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
  telemetryQueueReady = telemetryQueue.begin();
  if (!telemetryQueueReady) {
    Serial.println(
        "[storage] LittleFS telemetry queue unavailable; live upload continues");
  } else {
    Serial.printf("[storage] telemetry queue ready with %u buffered readings\n",
                  static_cast<unsigned>(telemetryQueue.size()));
  }
  if (!otaManager.begin()) {
    Serial.println("[ota] persistent result tracking unavailable; OTA disabled");
  }
  if (!provisioningManager.begin(ssid, password, serverUrl, deviceApiKey,
                                 resetTelemetryIdentity)) {
    Serial.println(
        "[setup] provisioning storage unavailable; network remains offline");
  }
  buttonEventQueue = xQueueCreate(8, sizeof(ButtonEvent));
  if (buttonEventQueue == nullptr) {
    Serial.println("[fatal] button event queue allocation failed");
    while (true) vTaskDelay(pdMS_TO_TICKS(1000));
  }

  xTaskCreatePinnedToCore(sensorTask, "sensors",
                          FirmwareConfig::SENSOR_TASK_STACK, nullptr, 2, nullptr,
                          1);
  xTaskCreatePinnedToCore(provisioningTask, "provisioning",
                          FirmwareConfig::PROVISIONING_TASK_STACK, nullptr, 2,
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
  xTaskCreatePinnedToCore(otaTask, "ota", FirmwareConfig::OTA_TASK_STACK,
                          nullptr, 1, nullptr, 0);
}

void loop() {
  // All work is task-owned. Keep the Arduino loop task cooperative.
  vTaskDelay(pdMS_TO_TICKS(1000));
}
