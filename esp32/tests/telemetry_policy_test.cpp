#include "../TelemetryPolicy.h"

#include <assert.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#pragma pack(push, 1)
struct TestRecord {
  uint32_t magic;
  uint16_t version;
  uint64_t sequence;
  float temperature;
  uint32_t crc;
};
#pragma pack(pop)

int main() {
  using TelemetryPolicy::UploadDisposition;
  assert(TelemetryPolicy::classifyHttpStatus(201) == UploadDisposition::SUCCESS);
  assert(TelemetryPolicy::classifyHttpStatus(401) ==
         UploadDisposition::CREDENTIALS_REVOKED);
  assert(TelemetryPolicy::classifyHttpStatus(403) ==
         UploadDisposition::AUTHENTICATION_PAUSE);
  assert(TelemetryPolicy::classifyHttpStatus(503) ==
         UploadDisposition::RETRYABLE);
  assert(TelemetryPolicy::classifyHttpStatus(-1) ==
         UploadDisposition::RETRYABLE);
  assert(TelemetryPolicy::classifyHttpStatus(422) ==
         UploadDisposition::REJECTED);

  assert(TelemetryPolicy::exponentialBackoffMs(0, 1000, 30000, 10) == 1010);
  assert(TelemetryPolicy::exponentialBackoffMs(4, 1000, 30000, 0) == 16000);
  assert(TelemetryPolicy::exponentialBackoffMs(10, 1000, 30000, 1000) == 30000);

  assert(TelemetryPolicy::recordsToDrop(3, 4) == 0);
  assert(TelemetryPolicy::recordsToDrop(4, 4) == 1);
  assert(TelemetryPolicy::recordsToDrop(6, 4) == 3);
  assert(TelemetryPolicy::sequenceBefore(41, 42));

  const uint8_t text[] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
  assert(TelemetryPolicy::crc32(text, sizeof(text)) == 0xCBF43926UL);

  TestRecord record = {0x53445131UL, 1, 42, 72.5F, 0};
  assert(TelemetryPolicy::sealRecord(
      reinterpret_cast<uint8_t*>(&record), sizeof(record),
      offsetof(TestRecord, crc)));
  uint8_t serialized[sizeof(record)];
  memcpy(serialized, &record, sizeof(record));
  assert(TelemetryPolicy::validateRecordEnvelope(
      serialized, sizeof(serialized), offsetof(TestRecord, crc),
      0x53445131UL, 1));

  serialized[offsetof(TestRecord, temperature)] ^= 0x01;
  assert(!TelemetryPolicy::validateRecordEnvelope(
      serialized, sizeof(serialized), offsetof(TestRecord, crc),
      0x53445131UL, 1));
  memcpy(serialized, &record, sizeof(record));
  assert(!TelemetryPolicy::validateRecordEnvelope(
      serialized, sizeof(serialized) - 1, offsetof(TestRecord, crc),
      0x53445131UL, 1));
  assert(!TelemetryPolicy::validateRecordEnvelope(
      serialized, sizeof(serialized), offsetof(TestRecord, crc),
      0x53445131UL, 2));
  return 0;
}
