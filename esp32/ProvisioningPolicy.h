#pragma once

#include <stddef.h>

namespace ProvisioningPolicy {

inline constexpr size_t MAX_SSID_BYTES = 32;
inline constexpr size_t MAX_WIFI_PASSWORD_BYTES = 63;
inline constexpr size_t MAX_API_KEY_BYTES = 96;
inline constexpr size_t MAX_SERVER_URL_BYTES = 191;

bool isPlaceholder(const char* value);
bool validSsid(const char* value);
bool validWifiPassword(const char* value);
bool validDeviceApiKey(const char* value);
bool validSetupCode(const char* value);
bool isPrivateHttpUrl(const char* value);
bool normalizeTelemetryUrl(const char* input, char* output,
                           size_t outputSize);
bool normalizeProvisioningUrl(const char* input, char* output,
                              size_t outputSize);
bool telemetryApiOrigin(const char* input, char* output, size_t outputSize);
void redactApiKey(const char* value, char* output, size_t outputSize);

}  // namespace ProvisioningPolicy
