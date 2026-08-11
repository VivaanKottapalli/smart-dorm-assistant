#pragma once

#include <Adafruit_SSD1306.h>

#include "ButtonInput.h"
#include "DeviceState.h"

enum class ScreenId : uint8_t {
  BOOT,
  HOME,
  ENVIRONMENT,
  SCORE,
  DEVICE,
  ALERTS,
  SETUP,
  ACTION_MENU,
  OTA,
};

enum class UiAction : uint8_t {
  NONE,
  START_RECONFIGURATION,
  CANCEL_RECONFIGURATION,
  FACTORY_RESET,
};

class DisplayUi {
 public:
  explicit DisplayUi(Adafruit_SSD1306& display);

  bool begin();
  void tick(const DeviceSnapshot& snapshot, uint32_t nowMs);
  UiAction handleButton(const ButtonEvent& event,
                        const DeviceSnapshot& snapshot);

 private:
  using Renderer = void (DisplayUi::*)(const DeviceSnapshot&, uint32_t);

  void setScreen(ScreenId next, uint32_t nowMs, bool manual);
  void advanceScreen(int8_t direction, const DeviceSnapshot& snapshot,
                     uint32_t nowMs);
  bool isRotationLocked(const DeviceSnapshot& snapshot) const;
  bool needsDynamicRefresh(const DeviceSnapshot& snapshot) const;
  void render(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderBoot(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderHome(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderEnvironment(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderScore(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderDevice(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderAlerts(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderSetup(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderActionMenu(const DeviceSnapshot& snapshot, uint32_t nowMs);
  void renderOta(const DeviceSnapshot& snapshot, uint32_t nowMs);

  void drawHeader(const char* title, const DeviceSnapshot& snapshot);
  void drawWifiGlyph(int16_t x, int16_t y, int32_t rssi, bool online);
  void drawProgressBar(int16_t x, int16_t y, int16_t width, int16_t height,
                       uint8_t value);
  void printReading(int16_t x, int16_t y, float value, bool valid,
                    uint8_t decimals, const char* unit, uint8_t textSize = 1);
  void printTruncated(int16_t x, int16_t y, const char* value,
                      uint8_t maxCharacters);
  void formatDuration(uint32_t seconds, char* output, size_t outputSize) const;
  void formatAge(uint32_t eventMs, uint32_t nowMs, char* output,
                 size_t outputSize) const;
  const char* scoreLabel(uint8_t score) const;
  const char* alertText(uint16_t alert) const;
  uint8_t signalBars(int32_t rssi) const;

  Adafruit_SSD1306& display_;
  ScreenId screen_ = ScreenId::BOOT;
  ScreenId previousScreen_ = ScreenId::HOME;
  uint32_t bootStartedAtMs_ = 0;
  uint32_t screenChangedAtMs_ = 0;
  uint32_t lastInteractionAtMs_ = 0;
  uint32_t manualPauseUntilMs_ = 0;
  uint32_t alertInterruptUntilMs_ = 0;
  uint32_t lastAlertInterruptAtMs_ = 0;
  uint32_t provisioningConfiguredAtMs_ = 0;
  uint32_t lastRenderedAtMs_ = 0;
  uint16_t previousAlerts_ = ALERT_NONE;
  uint8_t menuSelection_ = 0;
  bool dirty_ = true;
  bool displayAvailable_ = false;
};
