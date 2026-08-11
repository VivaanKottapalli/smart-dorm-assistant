#pragma once

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

enum class WifiState : uint8_t {
  DISCONNECTED,
  CONNECTING,
  CONNECTED,
};

enum class ProvisioningState : uint8_t {
  UNCONFIGURED,
  SETUP_AP_ACTIVE,
  CONNECTING_WIFI,
  VERIFYING_SERVER,
  CONFIGURED,
  CONNECTION_ERROR,
};

enum class OtaState : uint8_t {
  IDLE,
  CHECKING,
  UPDATE_AVAILABLE,
  DOWNLOADING,
  VERIFYING,
  INSTALLING,
  REBOOTING,
  SUCCESS,
  FAILED,
};

enum AlertFlag : uint16_t {
  ALERT_NONE = 0,
  ALERT_HIGH_TEMPERATURE = 1U << 0,
  ALERT_HIGH_HUMIDITY = 1U << 1,
  ALERT_EXCESSIVE_NOISE = 1U << 2,
  ALERT_LOW_LIGHT = 1U << 3,
  ALERT_DEVICE_OFFLINE = 1U << 4,
  ALERT_UPLOAD_FAILURE = 1U << 5,
  ALERT_REMOTE = 1U << 6,
};

struct DeviceSnapshot {
  float temperatureC = NAN;
  float humidityPercent = NAN;
  float lightLux = NAN;
  float noiseDb = NAN;
  bool temperatureValid = false;
  bool humidityValid = false;
  bool lightValid = false;
  bool noiseValid = false;
  uint8_t environmentScore = 0;
  char limitingFactor[18] = "Waiting for data";

  WifiState wifiState = WifiState::DISCONNECTED;
  int32_t wifiRssi = -127;
  char ipAddress[16] = "--";
  uint32_t reconnectCount = 0;

  int32_t lastHttpStatus = 0;
  uint32_t lastUploadSuccessMs = 0;
  uint32_t lastUploadAttemptMs = 0;
  uint16_t consecutiveUploadFailures = 0;
  uint16_t bufferedReadingCount = 0;
  uint32_t oldestBufferedAgeSeconds = 0;
  uint64_t droppedReadingCount = 0;
  char retryState[24] = "idle";
  bool wallClockTrusted = false;
  OtaState otaState = OtaState::IDLE;
  uint8_t otaProgress = 0;
  char otaVersion[20] = "--";
  char otaMessage[40] = "No update pending";
  char remoteAlertMessage[40] = "";

  uint32_t uptimeSeconds = 0;
  uint32_t lastSensorReadMs = 0;
  uint32_t freeHeapBytes = 0;
  ProvisioningState provisioningState = ProvisioningState::CONFIGURED;
  char setupSsid[33] = "SmartDorm-Setup";
  char setupPassword[16] = "";
  char setupMessage[48] = "Ready for setup";
  char deviceName[33] = "Smart Dorm";
  uint16_t activeAlerts = ALERT_DEVICE_OFFLINE;
};

class DeviceStateStore {
 public:
  bool begin();
  bool snapshot(DeviceSnapshot& out, TickType_t waitTicks = pdMS_TO_TICKS(20)) const;

  void updateSensors(float temperatureC, bool temperatureValid,
                     float humidityPercent, bool humidityValid,
                     float lightLux, bool lightValid,
                     float noiseDb, bool noiseValid,
                     uint8_t score, const char* limitingFactor,
                     uint32_t readAtMs, uint16_t sensorAlerts);
  void updateNetwork(WifiState state, int32_t rssi, const char* ipAddress,
                     uint32_t reconnectCount);
  void updateTelemetry(int32_t httpStatus, bool success, uint32_t attemptedAtMs);
  void updateQueueHealth(uint16_t bufferedCount, uint32_t oldestAgeSeconds,
                         uint64_t droppedCount, const char* retryState,
                         bool wallClockTrusted);
  void updateOta(OtaState state, uint8_t progress, const char* version,
                 const char* message);
  void updateRemoteAlert(bool active, const char* message = nullptr);
  void updateHeartbeat(uint32_t uptimeSeconds, uint32_t freeHeapBytes);
  void setProvisioning(ProvisioningState state,
                       const char* setupSsid = nullptr,
                       const char* setupPassword = nullptr,
                       const char* setupMessage = nullptr);
  void setDeviceName(const char* deviceName);

 private:
  mutable SemaphoreHandle_t mutex_ = nullptr;
  DeviceSnapshot state_;
};

extern DeviceStateStore deviceState;
extern SemaphoreHandle_t i2cMutex;
