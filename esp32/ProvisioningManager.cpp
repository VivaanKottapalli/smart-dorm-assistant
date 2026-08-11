#include "ProvisioningManager.h"

#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <WiFi.h>
#include <esp_random.h>

#include <algorithm>
#include <cstddef>
#include <cstring>

#include "FirmwareConfig.h"
#include "HttpTransport.h"
#include "ProvisioningPolicy.h"
#include "TelemetryPolicy.h"

ProvisioningManager provisioningManager;

namespace {
constexpr char ACTIVE_CONFIG_KEY[] = "active";
constexpr char PENDING_CONFIG_KEY[] = "pending";
constexpr int TRANSPORT_POLICY_REJECTED = -1001;
constexpr int INVALID_PROVISIONING_RESPONSE = -1002;
const IPAddress PORTAL_ADDRESS(192, 168, 4, 1);
const IPAddress PORTAL_NETMASK(255, 255, 255, 0);

bool retryableProvisioningResponse(int responseCode) {
  if (responseCode < 0) {
    return responseCode != TRANSPORT_POLICY_REJECTED &&
           responseCode != INVALID_PROVISIONING_RESPONSE;
  }
  return responseCode == 408 || responseCode == 425 ||
         responseCode == 429 || responseCode >= 500;
}

const char PORTAL_HTML[] PROGMEM = R"HTML(
<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Smart Dorm setup</title>
<style>
:root{font-family:Inter,system-ui,sans-serif;color:#f6f8ff;background:#080b11}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;
padding:20px;background:radial-gradient(circle at 80% 0,#172547 0,transparent 38%),#080b11}
main{width:min(100%,560px);border:1px solid #273044;border-radius:24px;padding:28px;
background:#0d111a;box-shadow:0 28px 80px #0009}.eyebrow{color:#8aa8ff;font-size:11px;
letter-spacing:.18em;text-transform:uppercase}h1{font-size:clamp(30px,8vw,46px);
line-height:1;margin:12px 0}p{color:#9ca6b8;line-height:1.6}label{display:block;
font-size:12px;font-weight:700;margin-top:18px;color:#c9d0dd}input{width:100%;
margin-top:8px;border:1px solid #30394b;border-radius:12px;padding:14px;color:#fff;
background:#090d14;font:inherit}input:focus{outline:2px solid #86a6ff;outline-offset:2px}
.row{display:grid;grid-template-columns:1fr auto;gap:10px}.scan{align-self:end;
height:49px;border:1px solid #35405a;border-radius:12px;background:#151b28;color:#fff;
padding:0 16px}.hidden{display:flex;gap:9px;align-items:center;font-weight:500}
.hidden input{width:auto;margin:0}button[type=submit]{width:100%;margin-top:24px;border:0;
border-radius:12px;padding:15px;background:#edf2ff;color:#0a0d13;font-weight:800}
button:disabled{opacity:.55}.status{min-height:24px;margin-top:14px;color:#a9b9e9}
.note{border-top:1px solid #252c3a;margin-top:24px;padding-top:18px;font-size:12px}
</style></head><body><main><div class="eyebrow">Smart Dorm Assistant</div>
<h1>Connect your monitor.</h1>
<p>Choose Wi-Fi and enter the temporary setup code shown in your Smart Dorm
dashboard. The permanent credential never appears in your browser.</p>
<form id="setup"><input type="hidden" name="token" value="{{TOKEN}}">
<div class="row"><label>Wi-Fi name<input id="ssid" name="ssid" list="networks"
maxlength="32" autocomplete="off" required><datalist id="networks"></datalist>
</label><button class="scan" type="button" id="scan">Scan</button></div>
<label class="hidden"><input type="checkbox" name="hidden" value="1">
Hidden network</label>
<label>Wi-Fi password<input name="password" type="password" maxlength="63"
autocomplete="new-password" placeholder="Leave empty only for open Wi-Fi"></label>
<label>One-time Smart Dorm setup code<input name="setup_code" type="text"
maxlength="11" autocomplete="one-time-code" autocapitalize="characters"
placeholder="ABCDE-23456" required></label>
<button type="submit">Verify and connect</button><div class="status" id="status"
role="status" aria-live="polite"></div></form>
<p class="note">The setup code expires quickly and works once. Credentials
never appear in status responses or serial logs. Production setup uses HTTPS.</p>
</main><script>
const form=document.querySelector('#setup'),status=document.querySelector('#status'),
scan=document.querySelector('#scan'),list=document.querySelector('#networks');
let statusTimer;
const statusCopy={setup:'Setup is ready.',connecting:'Connecting to dorm Wi-Fi…',
verifying:'Wi-Fi connected. Verifying this monitor…',
configured:'Connected. You can return to the Smart Dorm dashboard.'};
async function pollStatus(){clearTimeout(statusTimer);try{
const r=await fetch('/api/status',{cache:'no-store'}),j=await r.json();
status.textContent=statusCopy[j.state]||j.message||'Preparing setup…';
if(j.state!=='configured')statusTimer=setTimeout(pollStatus,900)}
catch{status.textContent=
'The setup network is switching. Return to the dashboard to follow progress.'}}
scan.onclick=async()=>{scan.disabled=true;status.textContent='Scanning…';try{
const r=await fetch('/api/networks',{cache:'no-store'}),j=await r.json();list.innerHTML='';
j.networks.forEach(n=>{const o=document.createElement('option');o.value=n.ssid;
o.label=`${n.rssi} dBm${n.secure?' · secured':' · open'}`;list.append(o)});
status.textContent=j.networks.length?`${j.networks.length} networks found.`:
'No networks found. Enter a hidden SSID manually.'}catch{status.textContent=
'Scan failed. Enter the network name manually.'}finally{scan.disabled=false}};
form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector(
'button[type=submit]');button.disabled=true;status.textContent='Validating…';
try{const r=await fetch('/api/configure',{method:'POST',body:new URLSearchParams(
new FormData(form)),headers:{'Content-Type':'application/x-www-form-urlencoded'}});
const j=await r.json();status.textContent=j.message;if(r.ok){form.reset();
statusTimer=setTimeout(pollStatus,300)}}
catch{status.textContent='The monitor did not accept the request. Try again.'}
finally{button.disabled=false}};
</script></body></html>
)HTML";

bool elapsed(uint32_t nowMs, uint32_t sinceMs, uint32_t intervalMs) {
  return static_cast<uint32_t>(nowMs - sinceMs) >= intervalMs;
}
}  // namespace

void ProvisioningManager::copyText(char* destination, size_t destinationSize,
                                   const char* source) {
  if (destination == nullptr || destinationSize == 0) return;
  snprintf(destination, destinationSize, "%s", source == nullptr ? "" : source);
}

bool ProvisioningManager::begin(
    const char* fallbackSsid, const char* fallbackPassword,
    const char* fallbackServerUrl, const char* fallbackApiKey,
    IdentityChangedCallback identityChangedCallback) {
  configMutex_ = xSemaphoreCreateMutex();
  identityChangedCallback_ = identityChangedCallback;
  reconnectBackoffMs_ = FirmwareConfig::WIFI_INITIAL_BACKOFF_MS;
  deriveDefaultProvisioningUrl(fallbackServerUrl);
  if (configMutex_ == nullptr || !preferences_.begin("smart-config", false)) {
    deviceState.setProvisioning(ProvisioningState::CONNECTION_ERROR, nullptr,
                                nullptr, "NVS unavailable");
    return false;
  }

  buildAccessPointIdentity();
  configurePortalRoutes();
  deviceState.setProvisioning(ProvisioningState::UNCONFIGURED);

  StoredConfig stored;
  if (loadStoredConfig(stored)) {
    activeConfig_ = stored;
    hasActiveConfig_ = true;
    candidateUsesSetupCode_ = false;
    startConnection(activeConfig_, false);
    Serial.println("[setup] loaded versioned credentials from NVS");
    return true;
  }

  StoredConfig fallback;
  if (makeFallbackConfig(fallbackSsid, fallbackPassword, fallbackServerUrl,
                         fallbackApiKey, fallback)) {
    Serial.println(
        "[setup] using compile-time fallback until device verification succeeds");
    candidateUsesSetupCode_ = false;
    startConnection(fallback, true);
    return true;
  }

  // No verified identity exists. Clear any durable readings left by an older
  // firmware or deleted account before this monitor can be assigned again.
  // This prevents telemetry captured under one ownership context from being
  // replayed after a new setup-code exchange.
  if (identityChangedCallback_ != nullptr) identityChangedCallback_();
  startPortal("Enter WiFi and setup code");
  return true;
}

void ProvisioningManager::deriveDefaultProvisioningUrl(
    const char* fallbackServerUrl) {
  defaultProvisioningUrl_[0] = '\0';
  char origin[160];
  if (!ProvisioningPolicy::telemetryApiOrigin(
          fallbackServerUrl, origin, sizeof(origin))) {
    return;
  }
  const int written =
      snprintf(defaultProvisioningUrl_, sizeof(defaultProvisioningUrl_),
               "%s/device-provisioning/exchange", origin);
  if (written <= 0 ||
      static_cast<size_t>(written) >= sizeof(defaultProvisioningUrl_)) {
    defaultProvisioningUrl_[0] = '\0';
  }
}

void ProvisioningManager::hardwareIdentifier(char* output,
                                             size_t outputSize) const {
  if (output == nullptr || outputSize == 0) return;
  snprintf(output, outputSize, "esp32-%012llX",
           static_cast<unsigned long long>(
               ESP.getEfuseMac() & 0xFFFFFFFFFFFFULL));
}

void ProvisioningManager::buildAccessPointIdentity() {
  const uint64_t chipId = ESP.getEfuseMac();
  snprintf(accessPointSsid_, sizeof(accessPointSsid_), "SmartDorm-%06llX",
           static_cast<unsigned long long>(chipId & 0xFFFFFFULL));
  const uint32_t secret = esp_random();
  snprintf(accessPointPassword_, sizeof(accessPointPassword_), "dorm-%08lx",
           static_cast<unsigned long>(secret));
  snprintf(setupToken_, sizeof(setupToken_), "%08lx%08lx",
           static_cast<unsigned long>(esp_random()),
           static_cast<unsigned long>(esp_random()));
}

void ProvisioningManager::configurePortalRoutes() {
  webServer_.on("/", HTTP_GET, [this]() { handleRoot(); });
  webServer_.on("/api/networks", HTTP_GET,
                [this]() { handleNetworkScan(); });
  webServer_.on("/api/configure", HTTP_POST,
                [this]() { handleConfigure(); });
  webServer_.on("/api/status", HTTP_GET, [this]() { handleStatus(); });
  webServer_.on("/generate_204", HTTP_ANY, [this]() { redirectToPortal(); });
  webServer_.on("/hotspot-detect.html", HTTP_ANY,
                [this]() { redirectToPortal(); });
  webServer_.on("/connecttest.txt", HTTP_ANY,
                [this]() { redirectToPortal(); });
  webServer_.on("/ncsi.txt", HTTP_ANY, [this]() { redirectToPortal(); });
  webServer_.onNotFound([this]() { redirectToPortal(); });
}

bool ProvisioningManager::loadSlot(const char* key, StoredConfig& config) {
  if (preferences_.getBytesLength(key) != sizeof(config)) return false;
  if (preferences_.getBytes(key, &config, sizeof(config)) != sizeof(config)) {
    return false;
  }
  return validConfig(config);
}

bool ProvisioningManager::loadStoredConfig(StoredConfig& config) {
  StoredConfig active;
  StoredConfig pending;
  const bool activeValid = loadSlot(ACTIVE_CONFIG_KEY, active);
  const bool pendingValid = loadSlot(PENDING_CONFIG_KEY, pending);
  if (!activeValid && !pendingValid) {
    if (preferences_.isKey(ACTIVE_CONFIG_KEY) ||
        preferences_.isKey(PENDING_CONFIG_KEY)) {
      Serial.println("[setup] discarded corrupt credential record");
      clearStoredConfig();
    }
    return false;
  }
  config =
      pendingValid && (!activeValid || pending.revision > active.revision)
          ? pending
          : active;
  if ((config.flags & FLAG_VERIFIED) == 0) return false;
  if (!activeValid || config.revision != active.revision) {
    preferences_.putBytes(ACTIVE_CONFIG_KEY, &config, sizeof(config));
  }
  preferences_.remove(PENDING_CONFIG_KEY);
  return true;
}

bool ProvisioningManager::validConfig(const StoredConfig& config) const {
  if (config.magic != CONFIG_MAGIC ||
      config.storageVersion != CONFIG_STORAGE_VERSION ||
      config.recordSize != sizeof(config) ||
      memchr(config.ssid, '\0', sizeof(config.ssid)) == nullptr ||
      memchr(config.password, '\0', sizeof(config.password)) == nullptr ||
      memchr(config.serverUrl, '\0', sizeof(config.serverUrl)) == nullptr ||
      memchr(config.apiKey, '\0', sizeof(config.apiKey)) == nullptr) {
    return false;
  }
  if (!TelemetryPolicy::validateRecordEnvelope(
          reinterpret_cast<const uint8_t*>(&config), sizeof(config),
          offsetof(StoredConfig, crc), CONFIG_MAGIC,
          CONFIG_STORAGE_VERSION)) {
    return false;
  }
  char normalized[sizeof(config.serverUrl)];
  return ProvisioningPolicy::validSsid(config.ssid) &&
         ProvisioningPolicy::validWifiPassword(config.password) &&
         ProvisioningPolicy::validDeviceApiKey(config.apiKey) &&
         ProvisioningPolicy::normalizeTelemetryUrl(
             config.serverUrl, normalized, sizeof(normalized)) &&
         strcmp(config.serverUrl, normalized) == 0;
}

void ProvisioningManager::sealConfig(StoredConfig& config) const {
  config.magic = CONFIG_MAGIC;
  config.storageVersion = CONFIG_STORAGE_VERSION;
  config.recordSize = sizeof(config);
  config.crc = 0;
  TelemetryPolicy::sealRecord(
      reinterpret_cast<uint8_t*>(&config), sizeof(config),
      offsetof(StoredConfig, crc));
}

bool ProvisioningManager::saveConfig(StoredConfig config) {
  config.revision =
      hasActiveConfig_ ? std::max(activeConfig_.revision + 1, config.revision)
                       : std::max<uint32_t>(1, config.revision);
  config.flags |= FLAG_VERIFIED;
  sealConfig(config);
  if (preferences_.putBytes(PENDING_CONFIG_KEY, &config, sizeof(config)) !=
      sizeof(config)) {
    return false;
  }
  StoredConfig verified;
  if (!loadSlot(PENDING_CONFIG_KEY, verified) ||
      preferences_.putBytes(ACTIVE_CONFIG_KEY, &verified, sizeof(verified)) !=
          sizeof(verified)) {
    return false;
  }
  preferences_.remove(PENDING_CONFIG_KEY);
  candidateConfig_ = verified;
  return true;
}

void ProvisioningManager::clearStoredConfig() {
  preferences_.remove(PENDING_CONFIG_KEY);
  preferences_.remove(ACTIVE_CONFIG_KEY);
}

bool ProvisioningManager::makeFallbackConfig(
    const char* ssid, const char* password, const char* serverUrl,
    const char* apiKey, StoredConfig& output) {
  if (ProvisioningPolicy::isPlaceholder(ssid) ||
      ProvisioningPolicy::isPlaceholder(password) ||
      ProvisioningPolicy::isPlaceholder(serverUrl) ||
      ProvisioningPolicy::isPlaceholder(apiKey) ||
      !ProvisioningPolicy::validSsid(ssid) ||
      !ProvisioningPolicy::validWifiPassword(password) ||
      !ProvisioningPolicy::validDeviceApiKey(apiKey)) {
    return false;
  }
  char normalized[sizeof(output.serverUrl)];
  if (!ProvisioningPolicy::normalizeTelemetryUrl(
          serverUrl, normalized, sizeof(normalized))) {
    return false;
  }
  output = StoredConfig{};
  copyText(output.ssid, sizeof(output.ssid), ssid);
  copyText(output.password, sizeof(output.password), password);
  copyText(output.serverUrl, sizeof(output.serverUrl), normalized);
  copyText(output.apiKey, sizeof(output.apiKey), apiKey);
  sealConfig(output);
  return true;
}

void ProvisioningManager::startPortal(const char* message) {
  readyForTelemetry_ = false;
  WiFi.disconnect(false, false);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAPConfig(PORTAL_ADDRESS, PORTAL_ADDRESS, PORTAL_NETMASK);
  if (!WiFi.softAP(accessPointSsid_, accessPointPassword_)) {
    copyText(portalMessage_, sizeof(portalMessage_), "Setup AP failed");
    deviceState.setProvisioning(ProvisioningState::CONNECTION_ERROR, nullptr,
                                nullptr, portalMessage_);
    mode_ = Mode::RETRY_WAIT;
    nextActionAtMs_ = millis() + FirmwareConfig::WIFI_MAX_BACKOFF_MS;
    return;
  }
  dnsServer_.start(FirmwareConfig::PROVISIONING_DNS_PORT, "*",
                   WiFi.softAPIP());
  webServer_.begin();
  portalRunning_ = true;
  stateStartedAtMs_ = millis();
  mode_ = Mode::PORTAL;
  copyText(portalMessage_, sizeof(portalMessage_), message);
  deviceState.setProvisioning(ProvisioningState::SETUP_AP_ACTIVE,
                              accessPointSsid_, accessPointPassword_,
                              portalMessage_);
  deviceState.updateNetwork(WifiState::DISCONNECTED, -127, "--",
                            reconnectCount_);
  Serial.printf("[setup] portal active ssid=%s address=%s\n", accessPointSsid_,
                WiFi.softAPIP().toString().c_str());
}

void ProvisioningManager::stopPortal() {
  if (!portalRunning_) return;
  webServer_.stop();
  dnsServer_.stop();
  WiFi.softAPdisconnect(true);
  portalRunning_ = false;
}

void ProvisioningManager::startConnection(const StoredConfig& config,
                                          bool requiresVerification) {
  if (!candidateUsesSetupCode_) stopPortal();
  candidateConfig_ = config;
  candidateRequiresVerification_ = requiresVerification;
  readyForTelemetry_ = false;
  WiFi.mode(portalRunning_ ? WIFI_AP_STA : WIFI_STA);
  // This monitor is continuously USB-powered; disabling station power-save
  // avoids the intermittent local-network reachability seen on some APs.
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(false);
  WiFi.disconnect(false, false);
  WiFi.begin(candidateConfig_.ssid, candidateConfig_.password);
  ++reconnectCount_;
  stateStartedAtMs_ = millis();
  mode_ = Mode::CONNECTING;
  deviceState.setProvisioning(ProvisioningState::CONNECTING_WIFI);
  deviceState.updateNetwork(WifiState::CONNECTING, -127, "--",
                            reconnectCount_);
  if (candidateUsesSetupCode_) serialProgress("wifi_connecting");
  Serial.printf("[wifi] connection attempt %lu ssid=%s\n",
                static_cast<unsigned long>(reconnectCount_),
                candidateConfig_.ssid);
}

void ProvisioningManager::scheduleReconnect(const char* reason) {
  readyForTelemetry_ = false;
  WiFi.disconnect(false, false);
  deviceState.updateNetwork(WifiState::DISCONNECTED, -127, "--",
                            reconnectCount_);
  ++consecutiveConnectionFailures_;
  if (candidateRequiresVerification_ ||
      consecutiveConnectionFailures_ >= 3) {
    startPortal(reason);
    return;
  }
  copyText(portalMessage_, sizeof(portalMessage_), reason);
  deviceState.setProvisioning(ProvisioningState::CONNECTION_ERROR, nullptr,
                              nullptr, portalMessage_);
  nextActionAtMs_ = millis() + reconnectBackoffMs_ +
                    (esp_random() % std::max<uint32_t>(
                                        1, reconnectBackoffMs_ / 4));
  reconnectBackoffMs_ =
      std::min(reconnectBackoffMs_ * 2,
               FirmwareConfig::WIFI_MAX_BACKOFF_MS);
  mode_ = Mode::RETRY_WAIT;
}

void ProvisioningManager::handleConnected() {
  const String ip = WiFi.localIP().toString();
  deviceState.updateNetwork(WifiState::CONNECTED, WiFi.RSSI(), ip.c_str(),
                            reconnectCount_);
  reconnectBackoffMs_ = FirmwareConfig::WIFI_INITIAL_BACKOFF_MS;
  consecutiveConnectionFailures_ = 0;
  if (candidateUsesSetupCode_) {
    serialProgress("wifi_connected");
    reportProvisioningProgress("wifi_connected");
  }
  if (candidateRequiresVerification_) {
    mode_ = Mode::VERIFYING;
    stateStartedAtMs_ = millis();
    deviceState.setProvisioning(ProvisioningState::VERIFYING_SERVER);
    return;
  }
  if (xSemaphoreTake(configMutex_, pdMS_TO_TICKS(100)) == pdTRUE) {
    activeConfig_ = candidateConfig_;
    hasActiveConfig_ = true;
    xSemaphoreGive(configMutex_);
  }
  readyForTelemetry_ = true;
  mode_ = Mode::ONLINE;
  deviceState.setProvisioning(ProvisioningState::CONFIGURED);
}

bool ProvisioningManager::verifyCandidate(uint32_t& deviceId,
                                          char* deviceName,
                                          size_t deviceNameSize,
                                          int& responseCode) {
  String base(candidateConfig_.serverUrl);
  const int endpoint = base.indexOf("/api/device/readings");
  if (endpoint >= 0) base.remove(endpoint);
  const String url = base + "/api/device/config";
  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  if (!HttpTransport::begin(
          http, plain, secure, url, FirmwareConfig::HTTP_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    responseCode = TRANSPORT_POLICY_REJECTED;
    return false;
  }
  http.addHeader("X-Device-API-Key", candidateConfig_.apiKey);
  responseCode = http.GET();
  if (responseCode != 200) {
    http.end();
    return false;
  }
  const String body = http.getString();
  http.end();
  return jsonUnsigned(body, "device_id", deviceId) &&
         jsonString(body, "device_name", deviceName, deviceNameSize);
}

bool ProvisioningManager::exchangeSetupCode(
    uint32_t& deviceId, char* deviceName, size_t deviceNameSize,
    int& responseCode) {
  if (!ProvisioningPolicy::validSetupCode(candidateSetupCode_) ||
      candidateProvisioningUrl_[0] == '\0') {
    responseCode = -3;
    return false;
  }
  serialProgress("exchanging_code");
  reportProvisioningProgress("exchanging_code");

  char hardwareId[32];
  hardwareIdentifier(hardwareId, sizeof(hardwareId));
  String body = "{\"setup_code\":\"";
  body += candidateSetupCode_;
  body += "\",\"hardware_id\":\"";
  body += hardwareId;
  body += "\",\"firmware_version\":\"";
  body += FirmwareConfig::VERSION;
  body += "\",\"protocol_version\":1}";

  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  const String url(candidateProvisioningUrl_);
  if (!HttpTransport::begin(
          http, plain, secure, url, FirmwareConfig::HTTP_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    responseCode = TRANSPORT_POLICY_REJECTED;
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  responseCode = http.POST(body);
  Serial.printf("[setup] credential exchange response=%d\n", responseCode);
  if (responseCode != 200) {
    http.end();
    return false;
  }
  const String response = http.getString();
  http.end();

  char apiKey[sizeof(candidateConfig_.apiKey)];
  char returnedTelemetryUrl[sizeof(candidateConfig_.serverUrl)];
  char normalizedTelemetryUrl[sizeof(candidateConfig_.serverUrl)];
  if (!jsonUnsigned(response, "device_id", deviceId) ||
      !jsonString(response, "device_name", deviceName, deviceNameSize) ||
      !jsonString(response, "device_api_key", apiKey, sizeof(apiKey)) ||
      !jsonString(response, "telemetry_url", returnedTelemetryUrl,
                  sizeof(returnedTelemetryUrl)) ||
      !ProvisioningPolicy::validDeviceApiKey(apiKey) ||
      !ProvisioningPolicy::normalizeTelemetryUrl(
          returnedTelemetryUrl, normalizedTelemetryUrl,
          sizeof(normalizedTelemetryUrl))) {
    responseCode = INVALID_PROVISIONING_RESPONSE;
    Serial.println("[setup] credential exchange response was invalid");
    return false;
  }
  copyText(candidateConfig_.apiKey, sizeof(candidateConfig_.apiKey), apiKey);
  copyText(candidateConfig_.serverUrl, sizeof(candidateConfig_.serverUrl),
           normalizedTelemetryUrl);
  return true;
}

bool ProvisioningManager::reportProvisioningProgress(
    const char* status, const char* failureCode) {
  if (candidateProvisioningUrl_[0] == '\0' || status == nullptr) return false;
  String url(candidateProvisioningUrl_);
  const int suffix = url.lastIndexOf("/exchange");
  if (suffix < 0) return false;
  url.remove(suffix);
  url += "/progress";

  char hardwareId[32];
  hardwareIdentifier(hardwareId, sizeof(hardwareId));
  String body = "{\"status\":\"";
  body += status;
  body += "\",\"hardware_id\":\"";
  body += hardwareId;
  body += "\",\"firmware_version\":\"";
  body += FirmwareConfig::VERSION;
  body += "\"";
  if (candidateSetupCode_[0] != '\0' &&
      candidateConfig_.apiKey[0] == '\0') {
    body += ",\"setup_code\":\"";
    body += candidateSetupCode_;
    body += "\"";
  }
  if (failureCode != nullptr && failureCode[0] != '\0') {
    body += ",\"failure_code\":\"";
    body += failureCode;
    body += "\"";
  }
  body += "}";

  HTTPClient http;
  WiFiClient plain;
  NetworkClientSecure secure;
  if (!HttpTransport::begin(
          http, plain, secure, url, FirmwareConfig::HTTP_TIMEOUT_MS,
          FirmwareConfig::SERVER_ROOT_CA_PEM,
          FirmwareConfig::ALLOW_INSECURE_LOCAL_API)) {
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  if (candidateConfig_.apiKey[0] != '\0') {
    http.addHeader("X-Device-API-Key", candidateConfig_.apiKey);
  }
  const int responseCode = http.POST(body);
  http.end();
  return responseCode >= 200 && responseCode < 300;
}

void ProvisioningManager::serialProgress(const char* status,
                                         const char* detail) {
  Serial.print("{\"type\":\"progress\",\"protocol_version\":1,\"status\":\"");
  Serial.print(status == nullptr ? "failed" : status);
  Serial.print("\"");
  if (detail != nullptr && detail[0] != '\0') {
    Serial.print(",\"detail\":\"");
    Serial.print(detail);
    Serial.print("\"");
  }
  Serial.println("}");
}

void ProvisioningManager::activateCandidate(uint32_t deviceId,
                                            const char* deviceName) {
  candidateConfig_.deviceId = deviceId;
  candidateConfig_.flags |= FLAG_VERIFIED;
  const uint32_t previousDeviceId =
      hasActiveConfig_ ? activeConfig_.deviceId : 0;
  if (!saveConfig(candidateConfig_)) {
    startPortal("Could not save credentials");
    return;
  }
  if (previousDeviceId != 0 && previousDeviceId != deviceId &&
      identityChangedCallback_ != nullptr) {
    identityChangedCallback_();
  }
  if (xSemaphoreTake(configMutex_, pdMS_TO_TICKS(100)) == pdTRUE) {
    activeConfig_ = candidateConfig_;
    hasActiveConfig_ = true;
    xSemaphoreGive(configMutex_);
  }
  candidateRequiresVerification_ = false;
  candidateUsesSetupCode_ = false;
  candidateSetupCode_[0] = '\0';
  stopPortal();
  readyForTelemetry_ = true;
  mode_ = Mode::ONLINE;
  deviceState.setDeviceName(deviceName);
  deviceState.setProvisioning(ProvisioningState::CONFIGURED);
  copyText(portalMessage_, sizeof(portalMessage_), "Setup complete");
  Serial.printf("[setup] verified device_id=%lu; credentials saved\n",
                static_cast<unsigned long>(deviceId));
  serialProgress("authenticated");
}

void ProvisioningManager::updateConnectedState() {
  const String ip = WiFi.localIP().toString();
  deviceState.updateNetwork(WifiState::CONNECTED, WiFi.RSSI(), ip.c_str(),
                            reconnectCount_);
}

void ProvisioningManager::tick() {
  handleSerialProvisioning();
  bool reconfigure = false;
  bool factoryReset = false;
  bool cancel = false;
  portENTER_CRITICAL(&requestMux_);
  reconfigure = reconfigurationRequested_;
  factoryReset = factoryResetRequested_;
  cancel = cancelRequested_;
  reconfigurationRequested_ = false;
  factoryResetRequested_ = false;
  cancelRequested_ = false;
  portEXIT_CRITICAL(&requestMux_);

  if (factoryReset) {
    readyForTelemetry_ = false;
    clearStoredConfig();
    if (identityChangedCallback_ != nullptr) identityChangedCallback_();
    if (xSemaphoreTake(configMutex_, pdMS_TO_TICKS(100)) == pdTRUE) {
      activeConfig_ = StoredConfig{};
      hasActiveConfig_ = false;
      xSemaphoreGive(configMutex_);
    }
    candidateUsesSetupCode_ = false;
    candidateSetupCode_[0] = '\0';
    verificationFailures_ = 0;
    startPortal("Factory reset complete");
    Serial.println("[setup] factory reset cleared credentials and queue");
    return;
  }
  if (reconfigure) {
    startPortal("Enter replacement credentials");
    return;
  }
  if (cancel && hasActiveConfig_ && mode_ == Mode::PORTAL) {
    startConnection(activeConfig_, false);
    return;
  }

  const uint32_t nowMs = millis();
  if (mode_ == Mode::PORTAL) {
    dnsServer_.processNextRequest();
    webServer_.handleClient();
    const uint32_t retryDelayMs =
        hasActiveConfig_
            ? FirmwareConfig::CONFIGURED_PORTAL_RETRY_MS
            : FirmwareConfig::PROVISIONING_PORTAL_TIMEOUT_MS;
    if (hasActiveConfig_ &&
        elapsed(nowMs, stateStartedAtMs_, retryDelayMs)) {
      Serial.println("[wifi] recovery portal retrying saved network");
      startConnection(activeConfig_, false);
    }
    return;
  }
  if (mode_ == Mode::CONNECTING) {
    if (portalRunning_) {
      dnsServer_.processNextRequest();
      webServer_.handleClient();
    }
    if (WiFi.status() == WL_CONNECTED) {
      handleConnected();
    } else if (elapsed(nowMs, stateStartedAtMs_,
                       FirmwareConfig::WIFI_CONNECT_TIMEOUT_MS)) {
      scheduleReconnect("WiFi connection failed");
    }
    return;
  }
  if (mode_ == Mode::VERIFYING) {
    if (portalRunning_) {
      dnsServer_.processNextRequest();
      webServer_.handleClient();
    }
    uint32_t deviceId = 0;
    char deviceName[33] = "Smart Dorm";
    int responseCode = -1;
    const bool verified =
        candidateUsesSetupCode_
            ? exchangeSetupCode(deviceId, deviceName, sizeof(deviceName),
                                responseCode)
            : verifyCandidate(deviceId, deviceName, sizeof(deviceName),
                              responseCode);
    if (verified) {
      activateCandidate(deviceId, deviceName);
    } else {
      const bool canRetry =
          candidateUsesSetupCode_ &&
          retryableProvisioningResponse(responseCode) &&
          verificationFailures_ <
              FirmwareConfig::PROVISIONING_VERIFY_MAX_ATTEMPTS;
      if (canRetry) {
        ++verificationFailures_;
        const uint32_t retryBase =
            std::min<uint32_t>(
                FirmwareConfig::RETRY_INITIAL_BACKOFF_MS
                    << (verificationFailures_ - 1),
                FirmwareConfig::WIFI_MAX_BACKOFF_MS);
        nextActionAtMs_ =
            millis() + retryBase +
            (esp_random() % std::max<uint32_t>(1, retryBase / 4));
        snprintf(
            portalMessage_, sizeof(portalMessage_),
            "Server retry %u of %u",
            static_cast<unsigned>(verificationFailures_),
            static_cast<unsigned>(
                FirmwareConfig::PROVISIONING_VERIFY_MAX_ATTEMPTS));
        deviceState.setProvisioning(
            ProvisioningState::VERIFYING_SERVER, nullptr, nullptr,
            portalMessage_);
        serialProgress("retrying", "temporary_server_error");
        Serial.printf(
            "[setup] temporary exchange failure status=%d retry=%u/%u\n",
            responseCode, static_cast<unsigned>(verificationFailures_),
            static_cast<unsigned>(
                FirmwareConfig::PROVISIONING_VERIFY_MAX_ATTEMPTS));
        mode_ = Mode::RETRY_WAIT;
        return;
      }
      if (candidateUsesSetupCode_) {
        serialProgress("failed");
        reportProvisioningProgress(
            "failed",
            responseCode == 401 || responseCode == 403
                ? "invalid_setup_code"
                : responseCode == 409 ? "hardware_already_bound"
                                      : "exchange_failed");
      }
      startPortal(
          responseCode == 401 || responseCode == 403
              ? (candidateUsesSetupCode_ ? "Setup code rejected"
                                         : "Device key rejected")
              : responseCode == 409 ? "Monitor already assigned"
              : responseCode == TRANSPORT_POLICY_REJECTED
                  ? "Unsafe API transport"
                  : responseCode == INVALID_PROVISIONING_RESPONSE
                      ? "Invalid API response"
                      : "API verification failed");
      verificationFailures_ = 0;
    }
    return;
  }
  if (mode_ == Mode::ONLINE) {
    if (WiFi.status() == WL_CONNECTED) {
      updateConnectedState();
    } else {
      candidateConfig_ = activeConfig_;
      candidateRequiresVerification_ = false;
      scheduleReconnect("WiFi connection lost");
    }
    return;
  }
  if (mode_ == Mode::RETRY_WAIT &&
      static_cast<int32_t>(nowMs - nextActionAtMs_) >= 0) {
    if (candidateRequiresVerification_ && candidateConfig_.ssid[0] != '\0') {
      startConnection(candidateConfig_, true);
    } else if (hasActiveConfig_) {
      startConnection(activeConfig_, false);
    } else {
      startPortal(portalMessage_);
    }
  }
}

void ProvisioningManager::requestReconfiguration() {
  portENTER_CRITICAL(&requestMux_);
  reconfigurationRequested_ = true;
  portEXIT_CRITICAL(&requestMux_);
}

void ProvisioningManager::requestFactoryReset() {
  portENTER_CRITICAL(&requestMux_);
  factoryResetRequested_ = true;
  portEXIT_CRITICAL(&requestMux_);
}

void ProvisioningManager::requestCancel() {
  portENTER_CRITICAL(&requestMux_);
  cancelRequested_ = true;
  portEXIT_CRITICAL(&requestMux_);
}

bool ProvisioningManager::hasVerifiedIdentity() const {
  if (configMutex_ == nullptr ||
      xSemaphoreTake(configMutex_, pdMS_TO_TICKS(100)) != pdTRUE) {
    return false;
  }
  const bool verified =
      hasActiveConfig_ && (activeConfig_.flags & FLAG_VERIFIED) != 0;
  xSemaphoreGive(configMutex_);
  return verified;
}

bool ProvisioningManager::copyCredentials(char* serverUrl,
                                          size_t serverUrlSize,
                                          char* apiKey,
                                          size_t apiKeySize) const {
  if (!readyForTelemetry_ || serverUrl == nullptr || serverUrlSize == 0 ||
      apiKey == nullptr || apiKeySize == 0 ||
      xSemaphoreTake(configMutex_, pdMS_TO_TICKS(100)) != pdTRUE) {
    return false;
  }
  copyText(serverUrl, serverUrlSize, activeConfig_.serverUrl);
  copyText(apiKey, apiKeySize, activeConfig_.apiKey);
  xSemaphoreGive(configMutex_);
  return true;
}

String ProvisioningManager::jsonEscape(const String& value) {
  String escaped;
  escaped.reserve(value.length() + 8);
  for (size_t index = 0; index < value.length(); ++index) {
    const char byte = value[index];
    if (byte == '"' || byte == '\\') escaped += '\\';
    if (byte == '\r' || byte == '\n' || byte == '\t') {
      escaped += ' ';
    } else if (static_cast<unsigned char>(byte) >= 0x20) {
      escaped += byte;
    }
  }
  return escaped;
}

bool ProvisioningManager::jsonUnsigned(const String& json, const char* key,
                                       uint32_t& output) {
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
  return end != json.c_str() + position && output > 0;
}

bool ProvisioningManager::jsonString(const String& json, const char* key,
                                     char* output, size_t outputSize) {
  if (output == nullptr || outputSize == 0) return false;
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
    if (written + 1 < outputSize) output[written++] = value;
    escaped = false;
  }
  output[0] = '\0';
  return false;
}

void ProvisioningManager::sendJson(int status, const String& body) {
  webServer_.sendHeader("Cache-Control", "no-store");
  webServer_.sendHeader("X-Content-Type-Options", "nosniff");
  webServer_.sendHeader("Content-Security-Policy",
                        "default-src 'self' 'unsafe-inline'");
  webServer_.send(status, "application/json", body);
}

void ProvisioningManager::handleRoot() {
  String html(FPSTR(PORTAL_HTML));
  html.replace("{{TOKEN}}", setupToken_);
  webServer_.sendHeader("Cache-Control", "no-store");
  webServer_.sendHeader("X-Content-Type-Options", "nosniff");
  webServer_.sendHeader("Content-Security-Policy",
                        "default-src 'self' 'unsafe-inline'");
  webServer_.send(200, "text/html; charset=utf-8", html);
}

void ProvisioningManager::handleNetworkScan() {
  const int count = WiFi.scanNetworks(false, true);
  String body = "{\"networks\":[";
  for (int index = 0; index < count; ++index) {
    if (index > 0) body += ',';
    body += "{\"ssid\":\"";
    body += jsonEscape(WiFi.SSID(index));
    body += "\",\"rssi\":";
    body += String(WiFi.RSSI(index));
    body += ",\"secure\":";
    body += WiFi.encryptionType(index) == WIFI_AUTH_OPEN ? "false" : "true";
    body += '}';
  }
  body += "]}";
  WiFi.scanDelete();
  sendJson(200, body);
}

bool ProvisioningManager::applyProvisioningRequest(
    const char* ssid, const char* password, const char* setupCode,
    const char* provisioningUrl, bool hidden, char* error,
    size_t errorSize) {
  if (!ProvisioningPolicy::validSsid(ssid)) {
    copyText(error, errorSize, "Wi-Fi name must be 1-32 bytes.");
    return false;
  }
  if (!ProvisioningPolicy::validWifiPassword(password)) {
    copyText(error, errorSize,
             "Use an empty password for open Wi-Fi or 8-63 bytes.");
    return false;
  }
  if (!ProvisioningPolicy::validSetupCode(setupCode)) {
    copyText(error, errorSize, "Enter the complete one-time setup code.");
    return false;
  }
  const char* requestedUrl =
      provisioningUrl != nullptr && provisioningUrl[0] != '\0'
          ? provisioningUrl
          : defaultProvisioningUrl_;
  char normalizedProvisioning[sizeof(candidateProvisioningUrl_)];
  if (!ProvisioningPolicy::normalizeProvisioningUrl(
          requestedUrl, normalizedProvisioning,
          sizeof(normalizedProvisioning))) {
    copyText(error, errorSize,
             "This firmware does not have a valid provisioning service URL.");
    return false;
  }
  const String normalizedUrl(normalizedProvisioning);
  if (normalizedUrl.startsWith("http://") &&
      (!FirmwareConfig::ALLOW_INSECURE_LOCAL_API ||
       !HttpTransport::isPrivateHttpUrl(normalizedUrl))) {
    copyText(error, errorSize,
             "Plain HTTP is allowed only for a private local service.");
    return false;
  }
  if (normalizedUrl.startsWith("https://") &&
      FirmwareConfig::SERVER_ROOT_CA_PEM[0] == '\0') {
    copyText(error, errorSize,
             "HTTPS requires the production server root certificate.");
    return false;
  }

  candidateConfig_ = StoredConfig{};
  copyText(candidateConfig_.ssid, sizeof(candidateConfig_.ssid), ssid);
  copyText(candidateConfig_.password, sizeof(candidateConfig_.password),
           password);
  if (hidden) candidateConfig_.flags |= FLAG_HIDDEN_SSID;
  copyText(candidateSetupCode_, sizeof(candidateSetupCode_), setupCode);
  copyText(candidateProvisioningUrl_, sizeof(candidateProvisioningUrl_),
           normalizedProvisioning);
  candidateRequiresVerification_ = true;
  candidateUsesSetupCode_ = true;
  verificationFailures_ = 0;
  sealConfig(candidateConfig_);
  copyText(error, errorSize, "");
  nextActionAtMs_ = millis() + FirmwareConfig::PROVISIONING_APPLY_DELAY_MS;
  mode_ = Mode::RETRY_WAIT;
  return true;
}

void ProvisioningManager::handleConfigure() {
  if (!webServer_.hasArg("token") ||
      webServer_.arg("token") != setupToken_) {
    sendJson(403, "{\"message\":\"Setup session expired.\"}");
    return;
  }
  const String ssid = webServer_.arg("ssid");
  const String password = webServer_.arg("password");
  const String setupCode = webServer_.arg("setup_code");
  char error[128];
  if (!applyProvisioningRequest(
          ssid.c_str(), password.c_str(), setupCode.c_str(),
          defaultProvisioningUrl_, webServer_.hasArg("hidden"), error,
          sizeof(error))) {
    sendJson(422, "{\"message\":\"" + jsonEscape(error) + "\"}");
    return;
  }
  sendJson(202,
           "{\"message\":\"Connecting. The setup network may disappear briefly.\"}");
}

void ProvisioningManager::handleSerialProvisioning() {
  while (Serial.available() > 0) {
    const char value = static_cast<char>(Serial.read());
    if (value == '\r') continue;
    if (value == '\n') {
      if (serialLineLength_ > 0) {
        serialLine_[serialLineLength_] = '\0';
        handleSerialMessage(String(serialLine_));
      }
      serialLineLength_ = 0;
      continue;
    }
    if (serialLineLength_ + 1 >= sizeof(serialLine_)) {
      serialLineLength_ = 0;
      serialProgress("failed", "message_too_large");
      continue;
    }
    serialLine_[serialLineLength_++] = value;
  }
}

void ProvisioningManager::handleSerialMessage(const String& line) {
  char type[24];
  if (!jsonString(line, "type", type, sizeof(type))) {
    serialProgress("failed", "malformed_message");
    return;
  }
  uint32_t protocolVersion = 0;
  if (!jsonUnsigned(line, "protocol_version", protocolVersion) ||
      protocolVersion != 1) {
    serialProgress("failed", "unsupported_protocol");
    return;
  }
  if (strcmp(type, "hello") == 0) {
    char hardwareId[32];
    hardwareIdentifier(hardwareId, sizeof(hardwareId));
    Serial.printf(
        "{\"type\":\"smart_dorm\",\"protocol_version\":1,"
        "\"hardware_id\":\"%s\",\"configured\":%s}\n",
        hardwareId, hasActiveConfig_ ? "true" : "false");
    return;
  }
  if (strcmp(type, "configure") != 0) {
    serialProgress("failed", "unknown_message");
    return;
  }

  char requestSsid[33];
  char requestPassword[64];
  char requestSetupCode[16];
  char requestProvisioningUrl[192];
  if (!jsonString(line, "wifi_ssid", requestSsid, sizeof(requestSsid)) ||
      !jsonString(line, "wifi_password", requestPassword,
                  sizeof(requestPassword)) ||
      !jsonString(line, "setup_code", requestSetupCode,
                  sizeof(requestSetupCode)) ||
      !jsonString(line, "provisioning_url", requestProvisioningUrl,
                  sizeof(requestProvisioningUrl))) {
    serialProgress("failed", "malformed_configuration");
    return;
  }
  char error[128];
  if (!applyProvisioningRequest(
          requestSsid, requestPassword, requestSetupCode,
          requestProvisioningUrl, false, error, sizeof(error))) {
    serialProgress("failed", "invalid_configuration");
    return;
  }
  serialProgress("credentials_received");
}

void ProvisioningManager::handleStatus() {
  String state = "starting";
  if (mode_ == Mode::PORTAL) state = "setup";
  if (mode_ == Mode::CONNECTING) state = "connecting";
  if (mode_ == Mode::VERIFYING) state = "verifying";
  if (mode_ == Mode::ONLINE) state = "configured";
  sendJson(200, "{\"state\":\"" + state + "\",\"message\":\"" +
                    jsonEscape(portalMessage_) + "\"}");
}

void ProvisioningManager::redirectToPortal() {
  webServer_.sendHeader("Location", "http://192.168.4.1/", true);
  webServer_.send(302, "text/plain", "");
}
