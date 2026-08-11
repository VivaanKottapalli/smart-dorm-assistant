#include "TelemetryPolicy.h"

#include <algorithm>
#include <cstring>

namespace TelemetryPolicy {

UploadDisposition classifyHttpStatus(int32_t status) {
  if (status >= 200 && status < 300) return UploadDisposition::SUCCESS;
  // A 401 means the stored API key no longer identifies a device. This is the
  // response produced after a device is deleted or its key is rotated, so the
  // monitor must discard that identity and return to provisioning. A 403 means
  // the known device is disabled and should retain its credentials while it
  // waits for an owner to re-enable it.
  if (status == 401) return UploadDisposition::CREDENTIALS_REVOKED;
  if (status == 403) {
    return UploadDisposition::AUTHENTICATION_PAUSE;
  }
  if (status == 408 || status == 425 || status == 429 || status >= 500 ||
      status <= 0) {
    return UploadDisposition::RETRYABLE;
  }
  return UploadDisposition::REJECTED;
}

uint32_t exponentialBackoffMs(uint16_t failures, uint32_t baseMs,
                              uint32_t maximumMs, uint32_t jitter) {
  uint32_t result = baseMs;
  const uint16_t shifts = std::min<uint16_t>(failures, 15);
  for (uint16_t i = 0; i < shifts && result < maximumMs; ++i) {
    if (result > maximumMs / 2) {
      result = maximumMs;
      break;
    }
    result *= 2;
  }
  result = std::min(result, maximumMs);
  if (jitter > maximumMs - result) return maximumMs;
  return result + jitter;
}

size_t recordsToDrop(size_t count, size_t capacity) {
  return count >= capacity ? count - capacity + 1 : 0;
}

bool sequenceBefore(uint64_t left, uint64_t right) { return left < right; }

uint32_t crc32(const uint8_t* data, size_t length) {
  uint32_t crc = 0xFFFFFFFFUL;
  for (size_t i = 0; i < length; ++i) {
    crc ^= data[i];
    for (uint8_t bit = 0; bit < 8; ++bit) {
      const uint32_t mask = 0U - (crc & 1U);
      crc = (crc >> 1U) ^ (0xEDB88320UL & mask);
    }
  }
  return ~crc;
}

bool sealRecord(uint8_t* data, size_t recordSize, size_t crcOffset) {
  if (data == nullptr || crcOffset + sizeof(uint32_t) != recordSize) {
    return false;
  }
  const uint32_t checksum = crc32(data, crcOffset);
  memcpy(data + crcOffset, &checksum, sizeof(checksum));
  return true;
}

bool validateRecordEnvelope(const uint8_t* data, size_t recordSize,
                            size_t crcOffset, uint32_t expectedMagic,
                            uint16_t expectedStorageVersion) {
  if (data == nullptr || recordSize < sizeof(uint32_t) + sizeof(uint16_t) ||
      crcOffset + sizeof(uint32_t) != recordSize) {
    return false;
  }
  uint32_t magic = 0;
  uint16_t storageVersion = 0;
  uint32_t storedChecksum = 0;
  memcpy(&magic, data, sizeof(magic));
  memcpy(&storageVersion, data + sizeof(magic), sizeof(storageVersion));
  memcpy(&storedChecksum, data + crcOffset, sizeof(storedChecksum));
  return magic == expectedMagic &&
         storageVersion == expectedStorageVersion &&
         storedChecksum == crc32(data, crcOffset);
}

}  // namespace TelemetryPolicy
