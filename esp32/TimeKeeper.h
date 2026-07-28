#pragma once

#include <Arduino.h>

class TimeKeeper {
 public:
  void begin();
  void tick(bool connected);
  bool trusted() const;
  uint64_t epochSeconds() const;
  void iso8601(uint64_t epochSeconds, char* output, size_t outputSize) const;

 private:
  bool configured_ = false;
};
