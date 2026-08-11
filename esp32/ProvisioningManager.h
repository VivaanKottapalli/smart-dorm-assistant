#pragma once

#include <DNSServer.h>
#include <Preferences.h>
#include <WebServer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

#include "DeviceState.h"

class ProvisioningManager {
 public:
  using IdentityChangedCallback = void (*)();

  bool begin(const char* fallbackSsid, const char* fallbackPassword,
             const char* fallbackServerUrl, const char* fallbackApiKey,
             IdentityChangedCallback identityChangedCallback);
  void tick();

  void requestReconfiguration();
  void requestFactoryReset();
  void requestCancel();

  bool readyForTelemetry() const { return readyForTelemetry_; }
  bool hasVerifiedIdentity() const;
  bool copyCredentials(char* serverUrl, size_t serverUrlSize, char* apiKey,
                       size_t apiKeySize) const;

 private:
#pragma pack(push, 1)
  struct StoredConfig {
    uint32_t magic = 0;
    uint16_t storageVersion = 0;
    uint16_t recordSize = 0;
    uint32_t revision = 0;
    uint32_t deviceId = 0;
    uint8_t flags = 0;
    char ssid[33] = "";
    char password[64] = "";
    char serverUrl[192] = "";
    char apiKey[97] = "";
    uint32_t crc = 0;
  };
#pragma pack(pop)

  enum class Mode : uint8_t {
    STARTING,
    PORTAL,
    CONNECTING,
    VERIFYING,
    ONLINE,
    RETRY_WAIT,
  };

  static constexpr uint32_t CONFIG_MAGIC = 0x53444346UL;  // "SDCF"
  static constexpr uint16_t CONFIG_STORAGE_VERSION = 1;
  static constexpr uint8_t FLAG_HIDDEN_SSID = 1U << 0;
  static constexpr uint8_t FLAG_VERIFIED = 1U << 1;

  bool loadStoredConfig(StoredConfig& config);
  bool loadSlot(const char* key, StoredConfig& config);
  bool validConfig(const StoredConfig& config) const;
  void sealConfig(StoredConfig& config) const;
  bool saveConfig(StoredConfig config);
  void clearStoredConfig();
  bool makeFallbackConfig(const char* ssid, const char* password,
                          const char* serverUrl, const char* apiKey,
                          StoredConfig& output);

  void buildAccessPointIdentity();
  void configurePortalRoutes();
  void startPortal(const char* message);
  void stopPortal();
  void startConnection(const StoredConfig& config, bool requiresVerification);
  void scheduleReconnect(const char* reason);
  void handleConnected();
  bool verifyCandidate(uint32_t& deviceId, char* deviceName,
                       size_t deviceNameSize, int& responseCode);
  bool exchangeSetupCode(uint32_t& deviceId, char* deviceName,
                         size_t deviceNameSize, int& responseCode);
  bool reportProvisioningProgress(const char* status,
                                  const char* failureCode = nullptr);
  void activateCandidate(uint32_t deviceId, const char* deviceName);
  void updateConnectedState();
  bool applyProvisioningRequest(const char* ssid, const char* password,
                                const char* setupCode,
                                const char* provisioningUrl, bool hidden,
                                char* error, size_t errorSize);
  void deriveDefaultProvisioningUrl(const char* fallbackServerUrl);
  void handleSerialProvisioning();
  void handleSerialMessage(const String& line);
  void serialProgress(const char* status, const char* detail = nullptr);
  void hardwareIdentifier(char* output, size_t outputSize) const;

  void handleRoot();
  void handleNetworkScan();
  void handleConfigure();
  void handleStatus();
  void redirectToPortal();
  void sendJson(int status, const String& body);

  static void copyText(char* destination, size_t destinationSize,
                       const char* source);
  static String jsonEscape(const String& value);
  static bool jsonUnsigned(const String& json, const char* key,
                           uint32_t& output);
  static bool jsonString(const String& json, const char* key, char* output,
                         size_t outputSize);

  Preferences preferences_;
  DNSServer dnsServer_;
  WebServer webServer_{80};
  mutable SemaphoreHandle_t configMutex_ = nullptr;
  IdentityChangedCallback identityChangedCallback_ = nullptr;

  StoredConfig activeConfig_;
  StoredConfig candidateConfig_;
  bool hasActiveConfig_ = false;
  bool candidateRequiresVerification_ = false;
  bool candidateUsesSetupCode_ = false;
  bool portalRunning_ = false;
  volatile bool readyForTelemetry_ = false;

  Mode mode_ = Mode::STARTING;
  uint32_t stateStartedAtMs_ = 0;
  uint32_t nextActionAtMs_ = 0;
  uint32_t reconnectBackoffMs_ = 0;
  uint32_t reconnectCount_ = 0;
  uint8_t consecutiveConnectionFailures_ = 0;
  uint8_t verificationFailures_ = 0;

  portMUX_TYPE requestMux_ = portMUX_INITIALIZER_UNLOCKED;
  volatile bool reconfigurationRequested_ = false;
  volatile bool factoryResetRequested_ = false;
  volatile bool cancelRequested_ = false;

  char accessPointSsid_[33] = "";
  char accessPointPassword_[16] = "";
  char setupToken_[17] = "";
  char candidateSetupCode_[16] = "";
  char candidateProvisioningUrl_[192] = "";
  char defaultProvisioningUrl_[192] = "";
  char serialLine_[768] = "";
  size_t serialLineLength_ = 0;
  char portalMessage_[48] = "Ready for setup";
};

extern ProvisioningManager provisioningManager;
