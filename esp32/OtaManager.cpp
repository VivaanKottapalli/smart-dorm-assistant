#include "OtaManager.h"

#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <Update.h>
#include <WiFi.h>
#include <mbedtls/sha256.h>

#include <algorithm>

#include "FirmwareConfig.h"
#include "HttpTransport.h"
#include "OtaPolicy.h"
#include "ProvisioningManager.h"
#include "ProvisioningPolicy.h"

namespace {
bool jsonString(const String& json, const char* key, char* output,
                size_t outputSize) {
  if (outputSize == 0) return false;
  const String marker = String("\"") + key + "\"";
  int position = json.indexOf(marker);
  if (position < 0) return false;
  position = json.indexOf(':', position + marker.length());
  if (position < 0) return false;
  position = json.indexOf('"', position + 1);
  if (position < 0) return false;
  ++position;
  size_t written = 0;
  bool escaped = false;
  for (; position < static_cast<int>(json.length()); ++position) {
    const char value = json[position];
    if (!escaped && value == '"') {
      output[written] = '\0';
      return true;
    }
    if (!escaped && value == '\\') {
      escaped = true;
      continue;
    }
    char decoded = value;
    if (escaped) {
      if (value == 'n') decoded = '\n';
      if (value == 'r') decoded = '\r';
      if (value == 't') decoded = '\t';
      escaped = false;
    }
    if (written + 1 < outputSize) output[written++] = decoded;
  }
  output[0] = '\0';
  return false;
}

bool jsonUnsigned(const String& json, const char* key, uint32_t& output) {
  const String marker = String("\"") + key + "\"";
  int position = json.indexOf(marker);
  if (position < 0) return false;
  position = json.indexOf(':', position + marker.length());
  if (position < 0) return false;
  ++position;
  while (position < static_cast<int>(json.length()) &&
         isspace(static_cast<unsigned char>(json[position]))) {
    ++position;
  }
  char* end = nullptr;
  output = strtoul(json.c_str() + position, &end, 10);
  return end != json.c_str() + position;
}

bool jsonOptionalString(const String& json, const char* key, char* output,
                        size_t outputSize) {
  const String marker = String("\"") + key + "\"";
  const int position = json.indexOf(marker);
  if (position < 0) return false;
  const int separator = json.indexOf(':', position + marker.length());
  if (separator < 0) return false;
  int valueStart = separator + 1;
  while (valueStart < static_cast<int>(json.length()) &&
         isspace(static_cast<unsigned char>(json[valueStart]))) {
    ++valueStart;
  }
  if (json.substring(valueStart).startsWith("null")) {
    if (outputSize > 0) output[0] = '\0';
    return true;
  }
  return jsonString(json, key, output, outputSize);
}

void digestHex(const unsigned char* digest, char* output) {
  for (size_t index = 0; index < 32; ++index) {
    snprintf(output + index * 2, 3, "%02x", digest[index]);
  }
  output[64] = '\0';
}
}  // namespace

bool OtaManager::begin() {
  ready_ = preferences_.begin("smart-ota", false);
  return ready_;
}

String OtaManager::apiBaseUrl() const {
  char serverUrl[192];
  char ignoredKey[97];
  if (!provisioningManager.copyCredentials(
          serverUrl, sizeof(serverUrl), ignoredKey, sizeof(ignoredKey))) {
    return "";
  }
  char origin[192];
  if (!ProvisioningPolicy::telemetryApiOrigin(
          serverUrl, origin, sizeof(origin))) {
    return "";
  }
  return String(origin);
}

bool OtaManager::checkPending(PendingUpdate& update, bool& hasUpdate) {
  hasUpdate = false;
  const String url = apiBaseUrl() + "/api/device/firmware/pending";
  if (url.startsWith("/")) return false;
  char ignoredUrl[192];
  char apiKey[97];
  if (!provisioningManager.copyCredentials(
          ignoredUrl, sizeof(ignoredUrl), apiKey, sizeof(apiKey))) {
    return false;
  }
  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  if (!HttpTransport::begin(
          http, plain, secure, url, FirmwareConfig::OTA_NETWORK_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    return false;
  }
  http.addHeader("X-Device-API-Key", apiKey);
  const int status = http.GET();
  if (status != 200) {
    http.end();
    if (status == 401) {
      Serial.println(
          "[auth] firmware check rejected credentials; returning to setup");
      provisioningManager.requestFactoryReset();
    }
    return false;
  }
  const String body = http.getString();
  http.end();
  if (body.indexOf("\"update\":null") >= 0) return true;
  if (!jsonUnsigned(body, "update_id", update.id) ||
      !jsonUnsigned(body, "file_size", update.fileSize) ||
      !jsonString(body, "version", update.version, sizeof(update.version)) ||
      !jsonString(body, "sha256", update.sha256, sizeof(update.sha256)) ||
      !jsonString(body, "hardware_model", update.hardware,
                  sizeof(update.hardware)) ||
      !jsonOptionalString(body, "minimum_current_version",
                          update.minimumCurrentVersion,
                          sizeof(update.minimumCurrentVersion)) ||
      !jsonString(body, "download_url", update.downloadUrl,
                  sizeof(update.downloadUrl))) {
    return false;
  }
  if (!OtaPolicy::validSemver(update.version) ||
      !OtaPolicy::validSha256(update.sha256) ||
      (update.minimumCurrentVersion[0] != '\0' &&
       !OtaPolicy::validSemver(update.minimumCurrentVersion))) {
    return false;
  }
  hasUpdate = true;
  return true;
}

bool OtaManager::pollPrimaryAlert() {
  const String url = apiBaseUrl() + "/api/device/alerts/primary";
  if (url.startsWith("/")) return false;
  char ignoredUrl[192];
  char apiKey[97];
  if (!provisioningManager.copyCredentials(
          ignoredUrl, sizeof(ignoredUrl), apiKey, sizeof(apiKey))) {
    return false;
  }
  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  if (!HttpTransport::begin(
          http, plain, secure, url, FirmwareConfig::OTA_NETWORK_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    return false;
  }
  http.addHeader("X-Device-API-Key", apiKey);
  const int status = http.GET();
  if (status != 200) {
    http.end();
    if (status == 401) {
      Serial.println(
          "[auth] alert check rejected credentials; returning to setup");
      provisioningManager.requestFactoryReset();
    }
    return false;
  }
  const String body = http.getString();
  http.end();
  if (body.indexOf("\"alert\":null") >= 0) {
    deviceState.updateRemoteAlert(false);
    return true;
  }
  char message[40];
  if (!jsonString(body, "message", message, sizeof(message))) return false;
  deviceState.updateRemoteAlert(true, message);
  return true;
}

bool OtaManager::reportStatus(uint32_t updateId, const char* state,
                              int progress, const char* failureCode,
                              const char* message,
                              const char* installedVersion) {
  const String url =
      apiBaseUrl() + "/api/device/firmware/" + String(updateId) + "/status";
  if (url.startsWith("/")) return false;
  char ignoredUrl[192];
  char apiKey[97];
  if (!provisioningManager.copyCredentials(
          ignoredUrl, sizeof(ignoredUrl), apiKey, sizeof(apiKey))) {
    return false;
  }
  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  if (!HttpTransport::begin(
          http, plain, secure, url, FirmwareConfig::OTA_NETWORK_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-API-Key", apiKey);

  char body[520];
  const int length = snprintf(
      body, sizeof(body),
      "{\"state\":\"%s\"%s%s%s%s%s%s%s%s}",
      state,
      progress >= 0 ? ",\"progress_percent\":" : "",
      progress >= 0 ? String(progress).c_str() : "",
      failureCode ? ",\"failure_code\":\"" : "",
      failureCode ? failureCode : "",
      failureCode ? "\"" : "",
      message ? ",\"message\":\"" : "",
      message ? message : "",
      message ? "\"" : "");
  if (length <= 0 || static_cast<size_t>(length) >= sizeof(body)) {
    http.end();
    return false;
  }
  if (installedVersion != nullptr) {
    const size_t used = strlen(body);
    if (used == 0 || body[used - 1] != '}') {
      http.end();
      return false;
    }
    body[used - 1] = '\0';
    const int appended = snprintf(
        body + used - 1, sizeof(body) - used + 1,
        ",\"installed_version\":\"%s\"}", installedVersion);
    if (appended <= 0 ||
        static_cast<size_t>(appended) >= sizeof(body) - used + 1) {
      http.end();
      return false;
    }
  }
  const int status = http.POST(
      reinterpret_cast<uint8_t*>(body), strlen(body));
  http.end();
  return status >= 200 && status < 300;
}

void OtaManager::deferFailure(uint32_t updateId, const char* code,
                              const char* message) {
  preferences_.putUInt("result_id", updateId);
  preferences_.putString("result", "failed");
  preferences_.putString("code", code);
  preferences_.putString("message", message);
}

void OtaManager::clearDeferredResult() {
  preferences_.remove("result_id");
  preferences_.remove("result");
  preferences_.remove("code");
  preferences_.remove("message");
  preferences_.remove("target");
}

bool OtaManager::reportDeferredResult() {
  const uint32_t updateId = preferences_.getUInt("result_id", 0);
  if (updateId == 0) return true;
  const String result = preferences_.getString("result", "");
  const String target = preferences_.getString("target", "");
  if (result == "boot") {
    if (target == FirmwareConfig::VERSION) {
      if (!reportStatus(updateId, "SUCCESS", 100, nullptr,
                        "Firmware boot validation passed.",
                        FirmwareConfig::VERSION)) {
        return false;
      }
      deviceState.updateOta(OtaState::SUCCESS, 100,
                            FirmwareConfig::VERSION, "Update successful");
    } else {
      if (!reportStatus(updateId, "FAILED", -1, "BOOT_ROLLBACK",
                        "Candidate image did not remain active.")) {
        return false;
      }
      deviceState.updateOta(OtaState::FAILED, 0, target.c_str(),
                            "Rolled back safely");
    }
  } else if (result == "await_reboot") {
    if (!reportStatus(updateId, "REBOOTING", 98, nullptr,
                      "Rebooting into the verified candidate image.")) {
      return false;
    }
    preferences_.putString("result", "boot");
    deviceState.updateOta(OtaState::REBOOTING, 100, target.c_str(),
                          "Rebooting safely");
    delay(500);
    ESP.restart();
    return true;
  } else if (result == "failed") {
    const String code = preferences_.getString("code", "UPDATE_FAILED");
    const String message =
        preferences_.getString("message", "Update stopped safely.");
    if (!reportStatus(updateId, "FAILED", -1, code.c_str(),
                      message.c_str())) {
      return false;
    }
  }
  clearDeferredResult();
  return true;
}

bool OtaManager::downloadAndInstall(const PendingUpdate& update) {
  inProgress_ = true;
  deviceState.updateOta(OtaState::UPDATE_AVAILABLE, 0, update.version,
                        "Approved update");

  const String downloadUrl(update.downloadUrl);
  char ignoredUrl[192];
  char apiKey[97];
  if (!provisioningManager.copyCredentials(
          ignoredUrl, sizeof(ignoredUrl), apiKey, sizeof(apiKey))) {
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Credentials unavailable");
    inProgress_ = false;
    return false;
  }
  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  const char* headerKeys[] = {"Content-Type", "X-Firmware-SHA256"};
  http.collectHeaders(headerKeys, 2);
  if (!HttpTransport::begin(
          http, plain, secure, downloadUrl,
          FirmwareConfig::OTA_NETWORK_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    deferFailure(update.id, "UNSAFE_TRANSPORT",
                 "OTA requires HTTPS with a configured CA or an allowed private LAN URL.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Unsafe transport");
    inProgress_ = false;
    return false;
  }
  http.addHeader("X-Device-API-Key", apiKey);
  const int status = http.GET();
  if (status != 200) {
    http.end();
    deferFailure(update.id, "DOWNLOAD_HTTP_ERROR",
                 "Firmware download request failed.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Download refused");
    inProgress_ = false;
    return false;
  }
  const int contentLength = http.getSize();
  const String contentType = http.header("Content-Type");
  const String headerChecksum = http.header("X-Firmware-SHA256");
  if (!contentType.startsWith("application/octet-stream") ||
      !OtaPolicy::secureEquals(update.sha256, headerChecksum.c_str()) ||
      !OtaPolicy::validImageSize(
          update.fileSize, contentLength,
          FirmwareConfig::OTA_MAX_FIRMWARE_BYTES,
          ESP.getFreeSketchSpace())) {
    http.end();
    deferFailure(update.id, "INVALID_FIRMWARE_METADATA",
                 "Firmware size, type, space, or checksum metadata was invalid.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Metadata rejected");
    inProgress_ = false;
    return false;
  }
  if (!reportStatus(update.id, "DOWNLOADING", 1, nullptr,
                    "Downloading the approved firmware.")) {
    http.end();
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Status report failed");
    inProgress_ = false;
    return false;
  }
  if (!Update.begin(update.fileSize, U_FLASH)) {
    http.end();
    deferFailure(update.id, "OTA_PARTITION_UNAVAILABLE",
                 "No safe inactive OTA partition was available.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "No OTA partition");
    inProgress_ = false;
    return false;
  }

  mbedtls_sha256_context sha;
  mbedtls_sha256_init(&sha);
  mbedtls_sha256_starts(&sha, 0);
  NetworkClient* stream = http.getStreamPtr();
  uint8_t buffer[4096];
  uint32_t received = 0;
  uint32_t lastDataMs = millis();
  bool streamFailed = false;

  deviceState.updateOta(OtaState::DOWNLOADING, 1, update.version,
                        "Downloading");
  while (received < update.fileSize) {
    if (WiFi.status() != WL_CONNECTED) {
      streamFailed = true;
      break;
    }
    const int available = stream->available();
    if (available <= 0) {
      if (!stream->connected() ||
          millis() - lastDataMs > FirmwareConfig::OTA_NETWORK_TIMEOUT_MS) {
        streamFailed = true;
        break;
      }
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }
    const size_t requested = min<size_t>(
        sizeof(buffer),
        min<size_t>(available, update.fileSize - received));
    const int bytes = stream->readBytes(
        reinterpret_cast<char*>(buffer), requested);
    if (bytes <= 0) {
      streamFailed = true;
      break;
    }
    lastDataMs = millis();
    if (Update.write(buffer, bytes) != static_cast<size_t>(bytes)) {
      streamFailed = true;
      break;
    }
    mbedtls_sha256_update(&sha, buffer, bytes);
    received += bytes;
    const uint8_t progress =
        1 + static_cast<uint8_t>((received * 74ULL) / update.fileSize);
    deviceState.updateOta(OtaState::DOWNLOADING, progress, update.version,
                          "Downloading");
    vTaskDelay(pdMS_TO_TICKS(1));
  }
  http.end();

  unsigned char digest[32];
  mbedtls_sha256_finish(&sha, digest);
  mbedtls_sha256_free(&sha);
  if (streamFailed || received != update.fileSize) {
    Update.abort();
    deferFailure(update.id, "NETWORK_INTERRUPTED",
                 "Download stopped; the installed firmware was not replaced.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Network interrupted");
    inProgress_ = false;
    return false;
  }

  deviceState.updateOta(OtaState::VERIFYING, 82, update.version,
                        "Verifying SHA-256");
  if (!reportStatus(update.id, "VERIFYING", 82, nullptr,
                    "Verifying file size and SHA-256.")) {
    Update.abort();
    deferFailure(update.id, "STATUS_SYNC_FAILED",
                 "Verification stopped because server state could not be synchronized.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Server sync failed");
    inProgress_ = false;
    return false;
  }
  char actualChecksum[65];
  digestHex(digest, actualChecksum);
  if (!OtaPolicy::secureEquals(update.sha256, actualChecksum)) {
    Update.abort();
    deferFailure(update.id, "CHECKSUM_MISMATCH",
                 "SHA-256 verification failed; the existing firmware remains active.");
    reportDeferredResult();
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Checksum mismatch");
    inProgress_ = false;
    return false;
  }

  deviceState.updateOta(OtaState::INSTALLING, 92, update.version,
                        "Finalizing image");
  if (!reportStatus(
          update.id, "INSTALLING", 92, nullptr,
          "Checksum verified; finalizing the inactive partition.")) {
    Update.abort();
    deferFailure(update.id, "STATUS_SYNC_FAILED",
                 "Installation stopped because server state could not be synchronized.");
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Server sync failed");
    inProgress_ = false;
    return false;
  }
  preferences_.putUInt("result_id", update.id);
  preferences_.putString("result", "await_reboot");
  preferences_.putString("target", update.version);
  if (!Update.end(true) || !Update.isFinished()) {
    Update.abort();
    deferFailure(update.id, "INSTALL_FINALIZE_FAILED",
                 "The candidate image could not be finalized.");
    reportDeferredResult();
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Install stopped");
    inProgress_ = false;
    return false;
  }

  if (!reportStatus(update.id, "REBOOTING", 98, nullptr,
                    "Rebooting into the verified candidate image.")) {
    // The image is valid and selected. Keep the durable "await_reboot" marker
    // so a later connected tick can report REBOOTING before restarting.
    deviceState.updateOta(OtaState::INSTALLING, 96, update.version,
                          "Awaiting server");
    inProgress_ = false;
    return false;
  }
  preferences_.putString("result", "boot");
  deviceState.updateOta(OtaState::REBOOTING, 100, update.version,
                        "Rebooting safely");
  delay(500);
  ESP.restart();
  return true;
}

void OtaManager::tick(const DeviceSnapshot& snapshot) {
  if (!ready_ || snapshot.wifiState != WifiState::CONNECTED) return;
  if (millis() < FirmwareConfig::OTA_INITIAL_DELAY_MS) return;
  if (!reportDeferredResult()) return;
  if (inProgress_) return;
  if (lastAlertCheckMs_ == 0 ||
      millis() - lastAlertCheckMs_ >= 60000UL) {
    lastAlertCheckMs_ = millis();
    pollPrimaryAlert();
  }
  if (lastCheckMs_ != 0 &&
      millis() - lastCheckMs_ < FirmwareConfig::OTA_CHECK_INTERVAL_MS) {
    return;
  }
  lastCheckMs_ = millis();

  deviceState.updateOta(OtaState::CHECKING, 0, FirmwareConfig::VERSION,
                        "Checking release");
  PendingUpdate update;
  bool hasUpdate = false;
  if (!checkPending(update, hasUpdate)) {
    deviceState.updateOta(OtaState::FAILED, 0, FirmwareConfig::VERSION,
                          "Update check failed");
    return;
  }
  if (!hasUpdate) {
    deviceState.updateOta(OtaState::IDLE, 0, FirmwareConfig::VERSION,
                          "Firmware current");
    return;
  }
  if (!OtaPolicy::validSemver(FirmwareConfig::VERSION) ||
      !OtaPolicy::validSemver(update.version) ||
      strcmp(update.hardware, FirmwareConfig::HARDWARE_MODEL) != 0 ||
      (update.minimumCurrentVersion[0] != '\0' &&
       OtaPolicy::compareSemver(FirmwareConfig::VERSION,
                                update.minimumCurrentVersion) < 0) ||
      OtaPolicy::compareSemver(update.version, FirmwareConfig::VERSION) <= 0) {
    deferFailure(update.id, "INCOMPATIBLE_RELEASE",
                 "The approved release was incompatible or not newer.");
    reportDeferredResult();
    deviceState.updateOta(OtaState::FAILED, 0, update.version,
                          "Release rejected");
    return;
  }
  if (snapshot.freeHeapBytes < FirmwareConfig::OTA_MIN_FREE_HEAP_BYTES ||
      snapshot.wifiRssi < FirmwareConfig::OTA_MIN_WIFI_RSSI ||
      snapshot.bufferedReadingCount > 0) {
    deviceState.updateOta(OtaState::UPDATE_AVAILABLE, 0, update.version,
                          "Waiting for stability");
    return;
  }
  downloadAndInstall(update);
}
