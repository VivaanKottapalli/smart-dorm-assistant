#pragma once

#include <stddef.h>
#include <stdint.h>

namespace TelemetryPolicy {

enum class UploadDisposition : uint8_t {
  SUCCESS,
  RETRYABLE,
  CREDENTIALS_REVOKED,
  AUTHENTICATION_PAUSE,
  REJECTED,
};

UploadDisposition classifyHttpStatus(int32_t status);
uint32_t exponentialBackoffMs(uint16_t failures, uint32_t baseMs,
                              uint32_t maximumMs, uint32_t jitter);
size_t recordsToDrop(size_t count, size_t capacity);
bool sequenceBefore(uint64_t left, uint64_t right);
uint32_t crc32(const uint8_t* data, size_t length);
bool sealRecord(uint8_t* data, size_t recordSize, size_t crcOffset);
bool validateRecordEnvelope(const uint8_t* data, size_t recordSize,
                            size_t crcOffset, uint32_t expectedMagic,
                            uint16_t expectedStorageVersion);

}  // namespace TelemetryPolicy
