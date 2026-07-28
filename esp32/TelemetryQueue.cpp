#include "TelemetryQueue.h"

#include <LittleFS.h>
#include <esp_random.h>

#include <algorithm>
#include <cstddef>

#include "TelemetryPolicy.h"

bool TelemetryQueue::begin() {
  // Always establish a boot-unique fallback identity first. If persistent
  // storage is unavailable, live readings still receive IDs that cannot be
  // mistaken for records from a previous boot.
  do {
    instanceId_ = esp_random();
  } while (instanceId_ == 0);
  do {
    bootId_ = esp_random();
  } while (bootId_ == 0);

  if (!LittleFS.begin(false)) {
    if (!LittleFS.begin(true)) return false;
  }
  if (!preferences_.begin("smart-dorm", false)) return false;

  const uint32_t storedInstanceId = preferences_.getUInt("instance", 0);
  if (storedInstanceId != 0) {
    instanceId_ = storedInstanceId;
  } else {
    preferences_.putUInt("instance", instanceId_);
  }
  droppedCount_ = preferences_.getULong64("dropped", 0);
  if (!reserveSequenceBlock() || !recoverFiles()) return false;

  size_t corruptCount = 0;
  const std::vector<TelemetryRecord> records = loadValid(&corruptCount);
  if (corruptCount > 0) {
    if (!compact(records)) return false;
    recordDrops(corruptCount);
  }
  ready_ = true;
  return true;
}

bool TelemetryQueue::reserveSequenceBlock() {
  const uint64_t floor = preferences_.getULong64("seq_floor", 1);
  nextSequence_ = floor;
  sequenceLimit_ = floor + SEQUENCE_RESERVATION;
  return preferences_.putULong64("seq_floor", sequenceLimit_) > 0;
}

TelemetryRecord TelemetryQueue::createRecord(
    float temperatureF, float humidityPercent, float light, float noise,
    int32_t wifiRssi, uint32_t uptimeMs, uint64_t epochSeconds,
    bool timeTrusted) {
  if (nextSequence_ >= sequenceLimit_) reserveSequenceBlock();
  TelemetryRecord record;
  record.deviceInstanceId = instanceId_;
  record.bootId = bootId_;
  record.sequence = nextSequence_++;
  record.capturedEpochSeconds = timeTrusted ? epochSeconds : 0;
  record.capturedUptimeMs = uptimeMs;
  record.flags = timeTrusted ? TELEMETRY_FLAG_TIME_TRUSTED : 0;
  record.temperatureF = temperatureF;
  record.humidityPercent = humidityPercent;
  record.light = light;
  record.noise = noise;
  record.wifiRssi = wifiRssi;
  seal(record);
  return record;
}

bool TelemetryQueue::enqueue(TelemetryRecord record) {
  if (!ready_) return false;
  std::vector<TelemetryRecord> records = loadValid();
  if (records.size() >= MAX_RECORDS) {
    // A rewrite first removes invalid/truncated records. Only then do we apply
    // the documented oldest-first eviction policy.
    if (!compact(records)) return false;
    const size_t dropCount =
        TelemetryPolicy::recordsToDrop(records.size(), MAX_RECORDS);
    records.erase(records.begin(), records.begin() + dropCount);
    if (!compact(records)) return false;
    recordDrops(dropCount);
  }
  seal(record);
  return append(record);
}

bool TelemetryQueue::peek(TelemetryRecord& record) {
  const std::vector<TelemetryRecord> records = loadValid();
  if (records.empty()) return false;
  record = records.front();
  return true;
}

bool TelemetryQueue::acknowledge(uint64_t sequence) {
  std::vector<TelemetryRecord> records = loadValid();
  if (records.empty() || records.front().sequence != sequence) return false;
  records.erase(records.begin());
  return compact(records);
}

bool TelemetryQueue::discard(uint64_t sequence) {
  if (!acknowledge(sequence)) return false;
  recordDrops(1);
  return true;
}

bool TelemetryQueue::incrementRetry(uint64_t sequence) {
  std::vector<TelemetryRecord> records = loadValid();
  if (records.empty() || records.front().sequence != sequence) return false;
  if (records.front().retryCount < UINT16_MAX) ++records.front().retryCount;
  seal(records.front());
  return compact(records);
}

size_t TelemetryQueue::size() { return ready_ ? loadValid().size() : 0; }

uint32_t TelemetryQueue::oldestAgeSeconds(uint32_t nowUptimeMs,
                                          uint64_t nowEpochSeconds,
                                          bool timeTrusted) {
  TelemetryRecord record;
  if (!peek(record)) return 0;
  if (timeTrusted && (record.flags & TELEMETRY_FLAG_TIME_TRUSTED) != 0 &&
      nowEpochSeconds >= record.capturedEpochSeconds) {
    const uint64_t age = nowEpochSeconds - record.capturedEpochSeconds;
    return age > UINT32_MAX ? UINT32_MAX : static_cast<uint32_t>(age);
  }
  if (record.bootId == bootId_) {
    return (nowUptimeMs - record.capturedUptimeMs) / 1000UL;
  }
  // A power-off interval cannot be reconstructed without wall-clock time.
  // Sequence still preserves ordering; zero communicates that age is unknown.
  return 0;
}

bool TelemetryQueue::oldestTrustedTimestamp(uint64_t& epochSeconds) {
  TelemetryRecord record;
  if (!peek(record) ||
      (record.flags & TELEMETRY_FLAG_TIME_TRUSTED) == 0) {
    return false;
  }
  epochSeconds = record.capturedEpochSeconds;
  return true;
}

void TelemetryQueue::eventId(const TelemetryRecord& record, char* output,
                             size_t outputSize) const {
  snprintf(output, outputSize, "%08lx-%llu",
           static_cast<unsigned long>(record.deviceInstanceId),
           static_cast<unsigned long long>(record.sequence));
}

bool TelemetryQueue::recoverFiles() {
  if (LittleFS.exists(QUEUE_PATH)) {
    if (LittleFS.exists(TEMP_PATH)) LittleFS.remove(TEMP_PATH);
    if (LittleFS.exists(BACKUP_PATH)) LittleFS.remove(BACKUP_PATH);
    return true;
  }
  if (LittleFS.exists(TEMP_PATH)) {
    if (LittleFS.rename(TEMP_PATH, QUEUE_PATH)) {
      if (LittleFS.exists(BACKUP_PATH)) LittleFS.remove(BACKUP_PATH);
      return true;
    }
  }
  if (LittleFS.exists(BACKUP_PATH)) {
    return LittleFS.rename(BACKUP_PATH, QUEUE_PATH);
  }
  File file = LittleFS.open(QUEUE_PATH, FILE_WRITE);
  if (!file) return false;
  file.close();
  return true;
}

std::vector<TelemetryRecord> TelemetryQueue::loadValid(size_t* corruptCount) {
  std::vector<TelemetryRecord> records;
  size_t invalid = 0;
  File file = LittleFS.open(QUEUE_PATH, FILE_READ);
  if (!file) {
    if (corruptCount) *corruptCount = 0;
    return records;
  }
  while (file.available()) {
    TelemetryRecord record;
    const size_t bytes = file.readBytes(
        reinterpret_cast<char*>(&record), sizeof(record));
    if (bytes != sizeof(record) || !valid(record)) {
      ++invalid;
      if (bytes != sizeof(record)) break;
      continue;
    }
    records.push_back(record);
  }
  file.close();
  std::stable_sort(
      records.begin(), records.end(),
      [](const TelemetryRecord& left, const TelemetryRecord& right) {
        return TelemetryPolicy::sequenceBefore(left.sequence, right.sequence);
      });
  if (corruptCount) *corruptCount = invalid;
  return records;
}

bool TelemetryQueue::compact(const std::vector<TelemetryRecord>& records) {
  if (LittleFS.exists(TEMP_PATH)) LittleFS.remove(TEMP_PATH);
  File temp = LittleFS.open(TEMP_PATH, FILE_WRITE);
  if (!temp) return false;
  for (const TelemetryRecord& record : records) {
    if (temp.write(reinterpret_cast<const uint8_t*>(&record), sizeof(record)) !=
        sizeof(record)) {
      temp.close();
      LittleFS.remove(TEMP_PATH);
      return false;
    }
  }
  temp.flush();
  temp.close();

  if (LittleFS.exists(BACKUP_PATH)) LittleFS.remove(BACKUP_PATH);
  if (LittleFS.exists(QUEUE_PATH) &&
      !LittleFS.rename(QUEUE_PATH, BACKUP_PATH)) {
    LittleFS.remove(TEMP_PATH);
    return false;
  }
  if (!LittleFS.rename(TEMP_PATH, QUEUE_PATH)) {
    if (LittleFS.exists(BACKUP_PATH)) {
      LittleFS.rename(BACKUP_PATH, QUEUE_PATH);
    }
    return false;
  }
  if (LittleFS.exists(BACKUP_PATH)) LittleFS.remove(BACKUP_PATH);
  return true;
}

bool TelemetryQueue::append(const TelemetryRecord& record) {
  File file = LittleFS.open(QUEUE_PATH, FILE_APPEND);
  if (!file) return false;
  const bool written =
      file.write(reinterpret_cast<const uint8_t*>(&record), sizeof(record)) ==
      sizeof(record);
  file.flush();
  file.close();
  return written;
}

bool TelemetryQueue::valid(const TelemetryRecord& record) const {
  return TelemetryPolicy::validateRecordEnvelope(
      reinterpret_cast<const uint8_t*>(&record),
      sizeof(record), offsetof(TelemetryRecord, crc),
      TELEMETRY_RECORD_MAGIC, TELEMETRY_STORAGE_VERSION);
}

void TelemetryQueue::seal(TelemetryRecord& record) const {
  record.magic = TELEMETRY_RECORD_MAGIC;
  record.storageVersion = TELEMETRY_STORAGE_VERSION;
  TelemetryPolicy::sealRecord(
      reinterpret_cast<uint8_t*>(&record),
      sizeof(record), offsetof(TelemetryRecord, crc));
}

void TelemetryQueue::recordDrops(uint64_t count) {
  droppedCount_ += count;
  preferences_.putULong64("dropped", droppedCount_);
}
