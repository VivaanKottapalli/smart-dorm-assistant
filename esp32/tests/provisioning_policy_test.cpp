#include "../ProvisioningPolicy.h"

#include <assert.h>
#include <string.h>

int main() {
  assert(ProvisioningPolicy::validSsid("Dorm WiFi"));
  assert(!ProvisioningPolicy::validSsid(""));
  assert(!ProvisioningPolicy::validSsid(
      "this-ssid-is-more-than-thirty-two-characters"));

  assert(ProvisioningPolicy::validWifiPassword(""));
  assert(ProvisioningPolicy::validWifiPassword("eight888"));
  assert(!ProvisioningPolicy::validWifiPassword("short"));

  assert(ProvisioningPolicy::validDeviceApiKey(
      "sda_abcdefghijklmnopqrstuvwxyz012345"));
  assert(ProvisioningPolicy::validDeviceApiKey(
      "legacyDeviceKey_0123456789abcdefghijklmnop"));
  assert(!ProvisioningPolicy::validDeviceApiKey("not-a-device-key"));
  assert(!ProvisioningPolicy::validDeviceApiKey("sda_invalid key"));
  assert(ProvisioningPolicy::validSetupCode("ABCDE-23456"));
  assert(ProvisioningPolicy::validSetupCode("abcde23456"));
  assert(!ProvisioningPolicy::validSetupCode("ABCDI-23456"));
  assert(!ProvisioningPolicy::validSetupCode("ABCDE-12345"));
  assert(ProvisioningPolicy::isPlaceholder("YOUR_WIFI_NAME"));

  assert(ProvisioningPolicy::isPrivateHttpUrl(
      "http://localhost:8010/api/device/readings"));
  assert(ProvisioningPolicy::isPrivateHttpUrl("http://127.0.0.1"));
  assert(ProvisioningPolicy::isPrivateHttpUrl("http://10.2.3.4:8010"));
  assert(ProvisioningPolicy::isPrivateHttpUrl("http://172.16.0.1"));
  assert(ProvisioningPolicy::isPrivateHttpUrl("http://172.31.255.254"));
  assert(ProvisioningPolicy::isPrivateHttpUrl("http://192.168.1.20"));
  assert(ProvisioningPolicy::isPrivateHttpUrl("http://[::1]:8010"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl("https://192.168.1.20"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl("http://10.example.com"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl("http://127.example.com"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl("http://172.32.0.1"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl("http://192.169.1.1"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl(
      "http://192.168.1.20:99999"));
  assert(!ProvisioningPolicy::isPrivateHttpUrl(
      "http://user@192.168.1.20"));

  char normalized[192];
  assert(ProvisioningPolicy::normalizeTelemetryUrl(
      "http://192.168.1.20:8010", normalized, sizeof(normalized)));
  assert(strcmp(normalized,
                "http://192.168.1.20:8010/api/device/readings") == 0);
  assert(ProvisioningPolicy::normalizeTelemetryUrl(
      "https://api.example.com/sensor-data/", normalized,
      sizeof(normalized)));
  assert(strcmp(normalized,
                "https://api.example.com/api/device/readings") == 0);
  char origin[192];
  assert(ProvisioningPolicy::telemetryApiOrigin(
      "http://192.168.1.20:8010/ingest", origin, sizeof(origin)));
  assert(strcmp(origin, "http://192.168.1.20:8010") == 0);
  assert(ProvisioningPolicy::normalizeProvisioningUrl(
      "http://192.168.1.20:8010/device-provisioning/exchange",
      normalized, sizeof(normalized)));
  assert(strcmp(normalized,
                "http://192.168.1.20:8010/device-provisioning/exchange") == 0);
  assert(!ProvisioningPolicy::normalizeProvisioningUrl(
      "http://192.168.1.20:8010/untrusted", normalized,
      sizeof(normalized)));
  assert(!ProvisioningPolicy::normalizeTelemetryUrl(
      "ftp://api.example.com", normalized, sizeof(normalized)));
  assert(!ProvisioningPolicy::normalizeTelemetryUrl(
      "https://user@example.com", normalized, sizeof(normalized)));
  assert(!ProvisioningPolicy::normalizeTelemetryUrl(
      "https://api.example.com/unexpected", normalized, sizeof(normalized)));

  char redacted[40];
  ProvisioningPolicy::redactApiKey(
      "sda_abcdefghijklmnopqrstuvwxyz012345", redacted, sizeof(redacted));
  assert(strstr(redacted, "sda_abcd") == redacted);
  assert(strstr(redacted, "mnopqrstuvwxyz") == nullptr);
  return 0;
}
