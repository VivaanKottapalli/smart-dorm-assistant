#include "TimeKeeper.h"

#include <time.h>

#include "FirmwareConfig.h"

void TimeKeeper::begin() {
  configTime(0, 0, FirmwareConfig::NTP_SERVER_PRIMARY,
             FirmwareConfig::NTP_SERVER_SECONDARY);
  configured_ = true;
}

void TimeKeeper::tick(bool connected) {
  if (connected && !configured_) begin();
}

bool TimeKeeper::trusted() const {
  constexpr time_t earliestTrusted = 1577836800;  // 2020-01-01 UTC
  return configured_ && time(nullptr) >= earliestTrusted;
}

uint64_t TimeKeeper::epochSeconds() const {
  return trusted() ? static_cast<uint64_t>(time(nullptr)) : 0;
}

void TimeKeeper::iso8601(uint64_t epochSeconds, char* output,
                         size_t outputSize) const {
  const time_t raw = static_cast<time_t>(epochSeconds);
  struct tm utcTime {};
  gmtime_r(&raw, &utcTime);
  strftime(output, outputSize, "%Y-%m-%dT%H:%M:%SZ", &utcTime);
}
