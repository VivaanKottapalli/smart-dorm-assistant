#pragma once

#include <Arduino.h>
#include <Preferences.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

#include <vector>

constexpr uint32_t TELEMETRY_RECORD_MAGIC = 0x53445131UL;  // "SDQ1"
constexpr uint16_t TELEMETRY_STORAGE_VERSION = 1;

#pragma pack(push, 1)
struct TelemetryRecord {
  uint32_t magic = TELEMETRY_RECORD_MAGIC;
  uint16_t storageVersion = TELEMETRY_STORAGE_VERSION;
  uint16_t schemaVersion = 1;
  uint32_t deviceInstanceId = 0;
  uint32_t bootId = 0;
  uint64_t sequence = 0;
  uint64_t capturedEpochSeconds = 0;
  uint32_t capturedUptimeMs = 0;
  uint16_t retryCount = 0;
  uint16_t flags = 0;
  float temperatureF = 0.0F;
  float humidityPercent = 0.0F;
  float light = 0.0F;
  float noise = 0.0F;
  int32_t wifiRssi = -127;
  uint32_t crc = 0;
};
#pragma pack(pop)

inline constexpr uint16_t TELEMETRY_FLAG_TIME_TRUSTED = 1U << 0;

class TelemetryQueue {
 public:
  bool begin();
  TelemetryRecord createRecord(float temperatureF, float humidityPercent,
                               float light, float noise, int32_t wifiRssi,
                               uint32_t uptimeMs, uint64_t epochSeconds,
                               bool timeTrusted);
  bool enqueue(TelemetryRecord record);
  bool peek(TelemetryRecord& record);
  bool acknowledge(uint64_t sequence);
  bool discard(uint64_t sequence);
  void noteDrop();
  bool incrementRetry(uint64_t sequence);
  size_t size();
  uint64_t droppedCount() const;
  bool resetForNewDevice();
  uint32_t oldestAgeSeconds(uint32_t nowUptimeMs, uint64_t nowEpochSeconds,
                            bool timeTrusted);
  bool oldestTrustedTimestamp(uint64_t& epochSeconds);
  void eventId(const TelemetryRecord& record, char* output,
               size_t outputSize) const;

 private:
  static constexpr size_t MAX_RECORDS = 256;
  static constexpr uint64_t SEQUENCE_RESERVATION = 1024;
  static constexpr char QUEUE_PATH[] = "/telemetry.queue";
  static constexpr char TEMP_PATH[] = "/telemetry.tmp";
  static constexpr char BACKUP_PATH[] = "/telemetry.bak";

  bool recoverFiles();
  std::vector<TelemetryRecord> loadValid(size_t* corruptCount = nullptr);
  std::vector<TelemetryRecord> loadValidFrom(
      const char* path, size_t* corruptCount = nullptr,
      bool* complete = nullptr);
  bool compact(const std::vector<TelemetryRecord>& records);
  bool append(const TelemetryRecord& record);
  bool valid(const TelemetryRecord& record) const;
  void seal(TelemetryRecord& record) const;
  void recordDrops(uint64_t count);
  bool reserveSequenceBlock();

  Preferences preferences_;
  uint32_t instanceId_ = 0;
  uint32_t bootId_ = 0;
  uint64_t nextSequence_ = 1;
  uint64_t sequenceLimit_ = 1;
  uint64_t droppedCount_ = 0;
  bool ready_ = false;
  mutable SemaphoreHandle_t mutex_ = nullptr;
};
