#include "DeviceState.h"

#include <cstring>

#include "FirmwareConfig.h"

DeviceStateStore deviceState;
SemaphoreHandle_t i2cMutex = nullptr;

namespace {
void copyText(char* destination, size_t destinationSize, const char* source) {
  if (destinationSize == 0) return;
  if (source == nullptr) {
    destination[0] = '\0';
    return;
  }
  snprintf(destination, destinationSize, "%s", source);
}
}  // namespace

bool DeviceStateStore::begin() {
  mutex_ = xSemaphoreCreateMutex();
  i2cMutex = xSemaphoreCreateMutex();
  copyText(state_.deviceName, sizeof(state_.deviceName), FirmwareConfig::DEVICE_NAME);
  return mutex_ != nullptr && i2cMutex != nullptr;
}

bool DeviceStateStore::snapshot(DeviceSnapshot& out, TickType_t waitTicks) const {
  if (mutex_ == nullptr || xSemaphoreTake(mutex_, waitTicks) != pdTRUE) return false;
  out = state_;
  xSemaphoreGive(mutex_);
  return true;
}

void DeviceStateStore::updateSensors(
    float temperatureC, bool temperatureValid, float humidityPercent,
    bool humidityValid, float lightLux, bool lightValid, float noiseDb,
    bool noiseValid, uint8_t score, const char* limitingFactor,
    uint32_t readAtMs, uint16_t sensorAlerts) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.temperatureC = temperatureC;
  state_.humidityPercent = humidityPercent;
  state_.lightLux = lightLux;
  state_.noiseDb = noiseDb;
  state_.temperatureValid = temperatureValid;
  state_.humidityValid = humidityValid;
  state_.lightValid = lightValid;
  state_.noiseValid = noiseValid;
  state_.environmentScore = score;
  copyText(state_.limitingFactor, sizeof(state_.limitingFactor), limitingFactor);
  state_.lastSensorReadMs = readAtMs;
  const uint16_t nonSensorAlerts =
      state_.activeAlerts &
      (ALERT_DEVICE_OFFLINE | ALERT_UPLOAD_FAILURE | ALERT_REMOTE);
  state_.activeAlerts = nonSensorAlerts | sensorAlerts;
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::updateNetwork(WifiState state, int32_t rssi,
                                     const char* ipAddress,
                                     uint32_t reconnectCount) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.wifiState = state;
  state_.wifiRssi = rssi;
  state_.reconnectCount = reconnectCount;
  copyText(state_.ipAddress, sizeof(state_.ipAddress), ipAddress);
  if (state == WifiState::CONNECTED) {
    state_.activeAlerts &= ~ALERT_DEVICE_OFFLINE;
  } else {
    state_.activeAlerts |= ALERT_DEVICE_OFFLINE;
  }
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::updateTelemetry(int32_t httpStatus, bool success,
                                       uint32_t attemptedAtMs) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.lastHttpStatus = httpStatus;
  state_.lastUploadAttemptMs = attemptedAtMs;
  if (success) {
    state_.lastUploadSuccessMs = attemptedAtMs;
    state_.consecutiveUploadFailures = 0;
    state_.activeAlerts &= ~ALERT_UPLOAD_FAILURE;
  } else {
    if (state_.consecutiveUploadFailures < UINT16_MAX) {
      ++state_.consecutiveUploadFailures;
    }
    if (state_.consecutiveUploadFailures >= 3) {
      state_.activeAlerts |= ALERT_UPLOAD_FAILURE;
    }
  }
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::updateQueueHealth(uint16_t bufferedCount,
                                         uint32_t oldestAgeSeconds,
                                         uint64_t droppedCount,
                                         const char* retryState,
                                         bool wallClockTrusted) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.bufferedReadingCount = bufferedCount;
  state_.oldestBufferedAgeSeconds = oldestAgeSeconds;
  state_.droppedReadingCount = droppedCount;
  state_.wallClockTrusted = wallClockTrusted;
  copyText(state_.retryState, sizeof(state_.retryState), retryState);
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::updateOta(OtaState state, uint8_t progress,
                                 const char* version, const char* message) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.otaState = state;
  state_.otaProgress = min<uint8_t>(progress, 100);
  if (version != nullptr) {
    copyText(state_.otaVersion, sizeof(state_.otaVersion), version);
  }
  if (message != nullptr) {
    copyText(state_.otaMessage, sizeof(state_.otaMessage), message);
  }
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::updateRemoteAlert(bool active, const char* message) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  if (active) {
    state_.activeAlerts |= ALERT_REMOTE;
    copyText(state_.remoteAlertMessage, sizeof(state_.remoteAlertMessage),
             message == nullptr ? "Smart Dorm alert" : message);
  } else {
    state_.activeAlerts &= ~ALERT_REMOTE;
    state_.remoteAlertMessage[0] = '\0';
  }
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::updateHeartbeat(uint32_t uptimeSeconds,
                                       uint32_t freeHeapBytes) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.uptimeSeconds = uptimeSeconds;
  state_.freeHeapBytes = freeHeapBytes;
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::setProvisioning(ProvisioningState state,
                                       const char* setupSsid,
                                       const char* setupPassword,
                                       const char* setupMessage) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  state_.provisioningState = state;
  if (setupSsid != nullptr) {
    copyText(state_.setupSsid, sizeof(state_.setupSsid), setupSsid);
  }
  if (setupPassword != nullptr) {
    copyText(state_.setupPassword, sizeof(state_.setupPassword),
             setupPassword);
  }
  if (setupMessage != nullptr) {
    copyText(state_.setupMessage, sizeof(state_.setupMessage), setupMessage);
  }
  xSemaphoreGive(mutex_);
}

void DeviceStateStore::setDeviceName(const char* deviceName) {
  if (xSemaphoreTake(mutex_, pdMS_TO_TICKS(20)) != pdTRUE) return;
  copyText(state_.deviceName, sizeof(state_.deviceName), deviceName);
  xSemaphoreGive(mutex_);
}
