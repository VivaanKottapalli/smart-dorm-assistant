#include "ProvisioningPolicy.h"

#include <ctype.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>

namespace ProvisioningPolicy {
namespace {
bool hasControlCharacter(const char* value) {
  if (value == nullptr) return true;
  for (const unsigned char* cursor =
           reinterpret_cast<const unsigned char*>(value);
       *cursor != '\0'; ++cursor) {
    if (*cursor < 0x20 || *cursor == 0x7F) return true;
  }
  return false;
}

bool safeUrlCharacter(char value) {
  const unsigned char byte = static_cast<unsigned char>(value);
  return byte > 0x20 && byte != 0x7F && value != '"' && value != '\'' &&
         value != '\\';
}

bool recognizedTelemetryPath(const char* value) {
  return strcmp(value, "/api/device/readings") == 0 ||
         strcmp(value, "/devices/readings") == 0 ||
         strcmp(value, "/sensor-data") == 0 || strcmp(value, "/ingest") == 0;
}

bool asciiEqualsIgnoreCase(const char* left, size_t leftLength,
                           const char* right) {
  if (strlen(right) != leftLength) return false;
  for (size_t index = 0; index < leftLength; ++index) {
    if (tolower(static_cast<unsigned char>(left[index])) !=
        tolower(static_cast<unsigned char>(right[index]))) {
      return false;
    }
  }
  return true;
}

bool validPort(const char* value, size_t length) {
  if (length == 0 || length > 5) return false;
  unsigned long port = 0;
  for (size_t index = 0; index < length; ++index) {
    const unsigned char byte = static_cast<unsigned char>(value[index]);
    if (!isdigit(byte)) return false;
    port = port * 10 + static_cast<unsigned long>(value[index] - '0');
  }
  return port > 0 && port <= 65535;
}

bool privateIpv4(const char* value, size_t length) {
  uint16_t octets[4] = {};
  size_t octetIndex = 0;
  size_t cursor = 0;
  while (cursor < length && octetIndex < 4) {
    const size_t start = cursor;
    unsigned valuePart = 0;
    while (cursor < length && value[cursor] != '.') {
      const unsigned char byte = static_cast<unsigned char>(value[cursor]);
      if (!isdigit(byte)) return false;
      valuePart = valuePart * 10 + static_cast<unsigned>(value[cursor] - '0');
      if (valuePart > 255) return false;
      ++cursor;
    }
    const size_t digits = cursor - start;
    if (digits == 0 || digits > 3 ||
        (digits > 1 && value[start] == '0')) {
      return false;
    }
    octets[octetIndex++] = static_cast<uint16_t>(valuePart);
    if (cursor < length) ++cursor;
  }
  if (cursor != length || octetIndex != 4) return false;
  return octets[0] == 10 || octets[0] == 127 ||
         (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
         (octets[0] == 192 && octets[1] == 168);
}
}  // namespace

bool isPlaceholder(const char* value) {
  if (value == nullptr || value[0] == '\0') return true;
  return strstr(value, "YOUR_") != nullptr ||
         strstr(value, "COPY_THE_ONE_TIME") != nullptr ||
         strstr(value, "REPLACE_ME") != nullptr;
}

bool validSsid(const char* value) {
  if (value == nullptr || hasControlCharacter(value)) return false;
  const size_t length = strlen(value);
  return length > 0 && length <= MAX_SSID_BYTES;
}

bool validWifiPassword(const char* value) {
  if (value == nullptr || hasControlCharacter(value)) return false;
  const size_t length = strlen(value);
  // Empty supports intentionally open networks. WPA2/WPA3 passphrases are
  // otherwise 8-63 bytes.
  return length == 0 || (length >= 8 && length <= MAX_WIFI_PASSWORD_BYTES);
}

bool validDeviceApiKey(const char* value) {
  if (value == nullptr) return false;
  const size_t length = strlen(value);
  const bool modern = strncmp(value, "sda_", 4) == 0;
  const size_t minimumLength = modern ? 16 : 32;
  if (length < minimumLength || length > MAX_API_KEY_BYTES) return false;
  const size_t firstTokenCharacter = modern ? 4 : 0;
  for (size_t index = firstTokenCharacter; index < length; ++index) {
    const unsigned char byte = static_cast<unsigned char>(value[index]);
    if (!isalnum(byte) && value[index] != '-' && value[index] != '_') {
      return false;
    }
  }
  return true;
}

bool validSetupCode(const char* value) {
  if (value == nullptr) return false;
  size_t symbols = 0;
  for (size_t index = 0; value[index] != '\0'; ++index) {
    const char current = value[index];
    if (current == '-' && index == 5) continue;
    const unsigned char byte = static_cast<unsigned char>(current);
    const char upper = static_cast<char>(toupper(byte));
    const bool letter = upper >= 'A' && upper <= 'Z' &&
                        upper != 'I' && upper != 'O';
    const bool digit = upper >= '2' && upper <= '9';
    if (!letter && !digit) return false;
    ++symbols;
  }
  return symbols == 10;
}

bool isPrivateHttpUrl(const char* value) {
  if (value == nullptr || strncmp(value, "http://", 7) != 0) return false;
  const char* authority = value + 7;
  const char* path = strchr(authority, '/');
  const char* authorityEnd =
      path == nullptr ? value + strlen(value) : path;
  if (authority == authorityEnd ||
      memchr(authority, '@', authorityEnd - authority) != nullptr) {
    return false;
  }

  if (*authority == '[') {
    const char* closing = static_cast<const char*>(
        memchr(authority, ']', authorityEnd - authority));
    if (closing == nullptr ||
        !asciiEqualsIgnoreCase(authority, closing - authority + 1, "[::1]")) {
      return false;
    }
    if (closing + 1 == authorityEnd) return true;
    return closing + 1 < authorityEnd && closing[1] == ':' &&
           validPort(closing + 2, authorityEnd - (closing + 2));
  }

  const char* separator = static_cast<const char*>(
      memchr(authority, ':', authorityEnd - authority));
  const char* hostEnd = separator == nullptr ? authorityEnd : separator;
  if (separator != nullptr &&
      (!validPort(separator + 1, authorityEnd - (separator + 1)) ||
       memchr(separator + 1, ':', authorityEnd - (separator + 1)) !=
           nullptr)) {
    return false;
  }
  const size_t hostLength = hostEnd - authority;
  return asciiEqualsIgnoreCase(authority, hostLength, "localhost") ||
         privateIpv4(authority, hostLength);
}

bool normalizeTelemetryUrl(const char* input, char* output,
                           size_t outputSize) {
  if (input == nullptr || output == nullptr || outputSize == 0) return false;
  while (isspace(static_cast<unsigned char>(*input))) ++input;
  size_t inputLength = strlen(input);
  while (inputLength > 0 &&
         isspace(static_cast<unsigned char>(input[inputLength - 1]))) {
    --inputLength;
  }
  if (inputLength == 0 || inputLength > MAX_SERVER_URL_BYTES) return false;

  char value[MAX_SERVER_URL_BYTES + 1];
  memcpy(value, input, inputLength);
  value[inputLength] = '\0';
  for (size_t index = 0; index < inputLength; ++index) {
    if (!safeUrlCharacter(value[index]) || value[index] == '?' ||
        value[index] == '#') {
      return false;
    }
  }

  const char* host = nullptr;
  if (strncmp(value, "https://", 8) == 0) {
    host = value + 8;
  } else if (strncmp(value, "http://", 7) == 0) {
    host = value + 7;
  } else {
    return false;
  }
  if (*host == '\0' || *host == '/' || strchr(host, '@') != nullptr) {
    return false;
  }

  char* path = strchr(const_cast<char*>(host), '/');
  if (path == nullptr) {
    path = value + strlen(value);
  } else {
    while (strlen(path) > 1 && path[strlen(path) - 1] == '/') {
      path[strlen(path) - 1] = '\0';
    }
    if (strcmp(path, "/") != 0 && !recognizedTelemetryPath(path)) {
      return false;
    }
    *path = '\0';
  }

  const int written =
      snprintf(output, outputSize, "%s/api/device/readings", value);
  return written > 0 && static_cast<size_t>(written) < outputSize;
}

bool normalizeProvisioningUrl(const char* input, char* output,
                              size_t outputSize) {
  if (input == nullptr || output == nullptr || outputSize == 0) return false;
  char candidate[MAX_SERVER_URL_BYTES + 1];
  const size_t length = strlen(input);
  if (length == 0 || length > MAX_SERVER_URL_BYTES) return false;
  memcpy(candidate, input, length + 1);
  while (strlen(candidate) > 1 &&
         candidate[strlen(candidate) - 1] == '/') {
    candidate[strlen(candidate) - 1] = '\0';
  }

  constexpr char endpoint[] = "/device-provisioning/exchange";
  char origin[MAX_SERVER_URL_BYTES + 1];
  const char* endpointPosition = strstr(candidate, endpoint);
  if (endpointPosition != nullptr &&
      endpointPosition[strlen(endpoint)] == '\0') {
    const size_t originLength =
        static_cast<size_t>(endpointPosition - candidate);
    if (originLength == 0 || originLength >= sizeof(origin)) return false;
    memcpy(origin, candidate, originLength);
    origin[originLength] = '\0';
  } else {
    char normalizedTelemetry[MAX_SERVER_URL_BYTES + 1];
    if (!normalizeTelemetryUrl(candidate, normalizedTelemetry,
                               sizeof(normalizedTelemetry)) ||
        !telemetryApiOrigin(normalizedTelemetry, origin, sizeof(origin))) {
      return false;
    }
  }

  char validationUrl[MAX_SERVER_URL_BYTES + 1];
  const int validationWritten =
      snprintf(validationUrl, sizeof(validationUrl),
               "%s/api/device/readings", origin);
  if (validationWritten <= 0 ||
      static_cast<size_t>(validationWritten) >= sizeof(validationUrl)) {
    return false;
  }
  char normalizedValidation[MAX_SERVER_URL_BYTES + 1];
  if (!normalizeTelemetryUrl(validationUrl, normalizedValidation,
                             sizeof(normalizedValidation))) {
    return false;
  }
  const int written =
      snprintf(output, outputSize, "%s%s", origin, endpoint);
  return written > 0 && static_cast<size_t>(written) < outputSize;
}

bool telemetryApiOrigin(const char* input, char* output, size_t outputSize) {
  if (output == nullptr || outputSize == 0) return false;
  char normalized[MAX_SERVER_URL_BYTES + 1];
  if (!normalizeTelemetryUrl(input, normalized, sizeof(normalized))) {
    output[0] = '\0';
    return false;
  }
  const char* endpoint = strstr(normalized, "/api/device/readings");
  if (endpoint == nullptr) {
    output[0] = '\0';
    return false;
  }
  const size_t originLength = static_cast<size_t>(endpoint - normalized);
  if (originLength == 0 || originLength >= outputSize) {
    output[0] = '\0';
    return false;
  }
  memcpy(output, normalized, originLength);
  output[originLength] = '\0';
  return true;
}

void redactApiKey(const char* value, char* output, size_t outputSize) {
  if (output == nullptr || outputSize == 0) return;
  if (value == nullptr || strlen(value) < 8) {
    snprintf(output, outputSize, "[redacted]");
    return;
  }
  snprintf(output, outputSize, "%.8s...[redacted]", value);
}

}  // namespace ProvisioningPolicy
