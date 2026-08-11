#include "DisplayUi.h"

#include <Wire.h>
#include <cmath>
#include <cstdio>
#include <cstring>

#include "FirmwareConfig.h"

namespace {
constexpr ScreenId ROTATION_SCREENS[] = {
    ScreenId::HOME, ScreenId::ENVIRONMENT, ScreenId::SCORE,
    ScreenId::DEVICE, ScreenId::ALERTS};
constexpr size_t ROTATION_SCREEN_COUNT =
    sizeof(ROTATION_SCREENS) / sizeof(ROTATION_SCREENS[0]);

constexpr uint16_t SENSOR_ALERT_MASK =
    ALERT_HIGH_TEMPERATURE | ALERT_HIGH_HUMIDITY |
    ALERT_EXCESSIVE_NOISE | ALERT_LOW_LIGHT;

bool elapsed(uint32_t nowMs, uint32_t sinceMs, uint32_t intervalMs) {
  return static_cast<uint32_t>(nowMs - sinceMs) >= intervalMs;
}
}  // namespace

DisplayUi::DisplayUi(Adafruit_SSD1306& display) : display_(display) {}

bool DisplayUi::begin() {
  if (i2cMutex == nullptr ||
      xSemaphoreTake(i2cMutex, pdMS_TO_TICKS(250)) != pdTRUE) {
    return false;
  }
  displayAvailable_ =
      display_.begin(SSD1306_SWITCHCAPVCC, FirmwareConfig::OLED_I2C_ADDRESS);
  xSemaphoreGive(i2cMutex);
  if (!displayAvailable_) return false;

  display_.cp437(true);
  display_.setTextWrap(false);
  display_.setTextColor(SSD1306_WHITE);
  bootStartedAtMs_ = millis();
  screenChangedAtMs_ = bootStartedAtMs_;
  lastInteractionAtMs_ = bootStartedAtMs_;
  dirty_ = true;
  return true;
}

UiAction DisplayUi::handleButton(const ButtonEvent& event,
                                 const DeviceSnapshot& snapshot) {
  const uint32_t nowMs = event.timestampMs;
  lastInteractionAtMs_ = nowMs;
  manualPauseUntilMs_ = nowMs + FirmwareConfig::MANUAL_ROTATION_PAUSE_MS;

  if (event.type == ButtonEventType::FACTORY_RESET_HOLD) {
    previousScreen_ = screen_;
    setScreen(ScreenId::SETUP, nowMs, true);
    return UiAction::FACTORY_RESET;
  }

  if (event.type == ButtonEventType::LONG_PRESS) {
    if (snapshot.provisioningState != ProvisioningState::CONFIGURED) {
      setScreen(ScreenId::SETUP, nowMs, true);
      return UiAction::CANCEL_RECONFIGURATION;
    }
    if (screen_ == ScreenId::ACTION_MENU) {
      if (menuSelection_ == 0) {
        setScreen(ScreenId::HOME, nowMs, true);
      } else if (menuSelection_ == 1) {
        setScreen(ScreenId::SETUP, nowMs, true);
        return UiAction::START_RECONFIGURATION;
      } else {
        setScreen(previousScreen_, nowMs, true);
      }
    } else {
      previousScreen_ = screen_;
      menuSelection_ = 0;
      setScreen(ScreenId::ACTION_MENU, nowMs, true);
    }
    return UiAction::NONE;
  }

  if (screen_ == ScreenId::ACTION_MENU) {
    if (event.type == ButtonEventType::PREVIOUS) {
      menuSelection_ = (menuSelection_ + 2) % 3;
    } else {
      menuSelection_ = (menuSelection_ + 1) % 3;
    }
    dirty_ = true;
    return UiAction::NONE;
  }

  if (event.type == ButtonEventType::PREVIOUS) {
    advanceScreen(-1, snapshot, nowMs);
  } else if (event.type == ButtonEventType::NEXT) {
    advanceScreen(1, snapshot, nowMs);
  } else if (event.type == ButtonEventType::ACTION) {
    if (screen_ == ScreenId::ALERTS && snapshot.activeAlerts == ALERT_NONE) {
      setScreen(ScreenId::HOME, nowMs, true);
    } else {
      advanceScreen(1, snapshot, nowMs);
    }
  }
  return UiAction::NONE;
}

void DisplayUi::tick(const DeviceSnapshot& snapshot, uint32_t nowMs) {
  if (!displayAvailable_) return;

  if (snapshot.provisioningState != ProvisioningState::CONFIGURED) {
    provisioningConfiguredAtMs_ = 0;
    if (screen_ != ScreenId::BOOT && screen_ != ScreenId::SETUP) {
      previousScreen_ = screen_;
      setScreen(ScreenId::SETUP, nowMs, false);
    }
  } else if (screen_ == ScreenId::SETUP) {
    if (provisioningConfiguredAtMs_ == 0) {
      provisioningConfiguredAtMs_ = nowMs;
    } else if (elapsed(nowMs, provisioningConfiguredAtMs_, 1800)) {
      provisioningConfiguredAtMs_ = 0;
      setScreen(ScreenId::HOME, nowMs, false);
    }
  }

  if (screen_ == ScreenId::BOOT &&
      elapsed(nowMs, bootStartedAtMs_, FirmwareConfig::BOOT_ANIMATION_MS)) {
    setScreen(ScreenId::HOME, nowMs, false);
  }

  const bool otaActive =
      snapshot.otaState == OtaState::DOWNLOADING ||
      snapshot.otaState == OtaState::VERIFYING ||
      snapshot.otaState == OtaState::INSTALLING ||
      snapshot.otaState == OtaState::REBOOTING;
  if (otaActive && screen_ != ScreenId::BOOT && screen_ != ScreenId::OTA) {
    previousScreen_ = screen_;
    setScreen(ScreenId::OTA, nowMs, false);
  }

  const uint16_t newHighPriorityAlerts =
      snapshot.activeAlerts & ~previousAlerts_;
  if (newHighPriorityAlerts != 0 && screen_ != ScreenId::BOOT &&
      screen_ != ScreenId::SETUP && screen_ != ScreenId::ACTION_MENU &&
      elapsed(nowMs, lastAlertInterruptAtMs_,
              FirmwareConfig::ALERT_INTERRUPT_MS)) {
    previousScreen_ = screen_;
    alertInterruptUntilMs_ = nowMs + FirmwareConfig::ALERT_INTERRUPT_MS;
    lastAlertInterruptAtMs_ = nowMs;
    setScreen(ScreenId::ALERTS, nowMs, false);
  }
  previousAlerts_ = snapshot.activeAlerts;

  if (alertInterruptUntilMs_ != 0 &&
      static_cast<int32_t>(nowMs - alertInterruptUntilMs_) >= 0) {
    alertInterruptUntilMs_ = 0;
    setScreen(previousScreen_, nowMs, false);
  }

  if (!isRotationLocked(snapshot) && screen_ != ScreenId::BOOT) {
    if (lastInteractionAtMs_ != 0 &&
        elapsed(nowMs, lastInteractionAtMs_,
                FirmwareConfig::RETURN_HOME_IDLE_MS) &&
        screen_ != ScreenId::HOME) {
      lastInteractionAtMs_ = 0;
      setScreen(ScreenId::HOME, nowMs, false);
    } else if (static_cast<int32_t>(nowMs - manualPauseUntilMs_) >= 0 &&
               elapsed(nowMs, screenChangedAtMs_,
                       FirmwareConfig::AUTO_ROTATE_INTERVAL_MS)) {
      advanceScreen(1, snapshot, nowMs);
    }
  }

  if (dirty_ || needsDynamicRefresh(snapshot) ||
      elapsed(nowMs, lastRenderedAtMs_, 1000)) {
    render(snapshot, nowMs);
  }
}

void DisplayUi::setScreen(ScreenId next, uint32_t nowMs, bool manual) {
  if (screen_ == next && !manual) return;
  screen_ = next;
  screenChangedAtMs_ = nowMs;
  if (manual) {
    lastInteractionAtMs_ = nowMs;
    manualPauseUntilMs_ = nowMs + FirmwareConfig::MANUAL_ROTATION_PAUSE_MS;
  }
  dirty_ = true;
}

void DisplayUi::advanceScreen(int8_t direction,
                              const DeviceSnapshot& snapshot,
                              uint32_t nowMs) {
  size_t index = 0;
  for (size_t i = 0; i < ROTATION_SCREEN_COUNT; ++i) {
    if (ROTATION_SCREENS[i] == screen_) {
      index = i;
      break;
    }
  }
  for (size_t attempts = 0; attempts < ROTATION_SCREEN_COUNT; ++attempts) {
    index = (index + ROTATION_SCREEN_COUNT + direction) % ROTATION_SCREEN_COUNT;
    const ScreenId candidate = ROTATION_SCREENS[index];
    if (candidate != ScreenId::ALERTS ||
        snapshot.activeAlerts != ALERT_NONE) {
      setScreen(candidate, nowMs, true);
      return;
    }
  }
  setScreen(ScreenId::HOME, nowMs, true);
}

bool DisplayUi::isRotationLocked(const DeviceSnapshot& snapshot) const {
  return screen_ == ScreenId::BOOT || screen_ == ScreenId::SETUP ||
         screen_ == ScreenId::ACTION_MENU || screen_ == ScreenId::OTA ||
         alertInterruptUntilMs_ != 0 ||
         snapshot.provisioningState != ProvisioningState::CONFIGURED;
}

bool DisplayUi::needsDynamicRefresh(const DeviceSnapshot&) const {
  return screen_ == ScreenId::BOOT || screen_ == ScreenId::DEVICE ||
         screen_ == ScreenId::SETUP || screen_ == ScreenId::OTA ||
         alertInterruptUntilMs_ != 0;
}

void DisplayUi::render(const DeviceSnapshot& snapshot, uint32_t nowMs) {
  display_.clearDisplay();
  display_.setTextColor(SSD1306_WHITE);
  display_.setTextSize(1);
  display_.setTextWrap(false);

  switch (screen_) {
    case ScreenId::BOOT:
      renderBoot(snapshot, nowMs);
      break;
    case ScreenId::HOME:
      renderHome(snapshot, nowMs);
      break;
    case ScreenId::ENVIRONMENT:
      renderEnvironment(snapshot, nowMs);
      break;
    case ScreenId::SCORE:
      renderScore(snapshot, nowMs);
      break;
    case ScreenId::DEVICE:
      renderDevice(snapshot, nowMs);
      break;
    case ScreenId::ALERTS:
      renderAlerts(snapshot, nowMs);
      break;
    case ScreenId::SETUP:
      renderSetup(snapshot, nowMs);
      break;
    case ScreenId::ACTION_MENU:
      renderActionMenu(snapshot, nowMs);
      break;
    case ScreenId::OTA:
      renderOta(snapshot, nowMs);
      break;
  }

  const uint32_t transitionAge = nowMs - screenChangedAtMs_;
  if (transitionAge < FirmwareConfig::TRANSITION_MS &&
      screen_ != ScreenId::BOOT) {
    const int16_t reveal =
        map(transitionAge, 0, FirmwareConfig::TRANSITION_MS, 0,
            FirmwareConfig::OLED_WIDTH);
    display_.fillRect(reveal, 0, FirmwareConfig::OLED_WIDTH - reveal,
                      FirmwareConfig::OLED_HEIGHT, SSD1306_BLACK);
  }

  if (xSemaphoreTake(i2cMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    display_.display();
    xSemaphoreGive(i2cMutex);
  }
  dirty_ = false;
  lastRenderedAtMs_ = nowMs;
}

void DisplayUi::renderBoot(const DeviceSnapshot&, uint32_t nowMs) {
  const uint32_t age = nowMs - bootStartedAtMs_;
  const uint8_t progress =
      min<uint32_t>(100, age * 100 / FirmwareConfig::BOOT_ANIMATION_MS);
  display_.drawRoundRect(8, 8, 112, 38, 5, SSD1306_WHITE);
  display_.setTextSize(2);
  display_.setCursor(16, 15);
  display_.print(F("SMART"));
  display_.setCursor(46, 31);
  display_.print(F("DORM"));
  display_.setTextSize(1);
  display_.setCursor(4, 50);
  display_.print(F("v"));
  display_.print(FirmwareConfig::VERSION);
  drawProgressBar(78, 52, 46, 7, progress);
  const uint8_t dots = (age / 350) % 4;
  for (uint8_t i = 0; i < dots; ++i) display_.fillCircle(68 + i * 4, 56, 1, SSD1306_WHITE);
}

void DisplayUi::renderHome(const DeviceSnapshot& snapshot, uint32_t) {
  drawHeader("HOME", snapshot);
  display_.setTextSize(3);
  display_.setCursor(0, 15);
  if (snapshot.temperatureValid) {
    const float value = FirmwareConfig::USE_FAHRENHEIT
                            ? snapshot.temperatureC * 9.0F / 5.0F + 32.0F
                            : snapshot.temperatureC;
    display_.print(value, 1);
  } else {
    display_.print(F("--"));
  }
  display_.setTextSize(1);
  display_.drawCircle(92, 17, 2, SSD1306_WHITE);
  display_.setCursor(96, 15);
  display_.print(FirmwareConfig::USE_FAHRENHEIT ? F("F") : F("C"));

  display_.setCursor(98, 29);
  if (snapshot.humidityValid) {
    display_.print(snapshot.humidityPercent, 0);
    display_.print(F("%"));
  } else {
    display_.print(F("--%"));
  }

  display_.drawLine(0, 43, 127, 43, SSD1306_WHITE);
  display_.setCursor(0, 48);
  display_.print(F("SCORE"));
  display_.setTextSize(2);
  display_.setCursor(38, 46);
  if (snapshot.temperatureValid || snapshot.humidityValid) {
    display_.print(snapshot.environmentScore);
  } else {
    display_.print(F("--"));
  }
  display_.setTextSize(1);
  display_.setCursor(78, 49);
  display_.print(scoreLabel(snapshot.environmentScore));
  if (snapshot.activeAlerts != ALERT_NONE) {
    display_.fillTriangle(120, 47, 126, 59, 114, 59, SSD1306_WHITE);
    display_.setTextColor(SSD1306_BLACK);
    display_.setCursor(118, 50);
    display_.print(F("!"));
    display_.setTextColor(SSD1306_WHITE);
  }
}

void DisplayUi::renderEnvironment(const DeviceSnapshot& snapshot, uint32_t) {
  drawHeader("ENVIRONMENT", snapshot);
  display_.drawLine(64, 13, 64, 63, SSD1306_WHITE);
  display_.drawLine(0, 38, 127, 38, SSD1306_WHITE);

  display_.setCursor(2, 16);
  display_.print(F("TEMP"));
  const float temperature = FirmwareConfig::USE_FAHRENHEIT
                                ? snapshot.temperatureC * 9.0F / 5.0F + 32.0F
                                : snapshot.temperatureC;
  printReading(2, 26, temperature, snapshot.temperatureValid, 1,
               FirmwareConfig::USE_FAHRENHEIT ? "F" : "C");

  display_.setCursor(68, 16);
  display_.print(F("HUM"));
  printReading(68, 26, snapshot.humidityPercent, snapshot.humidityValid, 0, "%");

  display_.setCursor(2, 42);
  display_.print(F("LIGHT"));
  printReading(2, 52, snapshot.lightLux, snapshot.lightValid, 0, "lx");

  display_.setCursor(68, 42);
  display_.print(F("NOISE"));
  printReading(68, 52, snapshot.noiseDb, snapshot.noiseValid, 0, "dB");
}

void DisplayUi::renderScore(const DeviceSnapshot& snapshot, uint32_t) {
  drawHeader("ENV SCORE", snapshot);
  display_.setTextSize(3);
  display_.setCursor(2, 17);
  if (snapshot.temperatureValid || snapshot.humidityValid) {
    display_.print(snapshot.environmentScore);
  } else {
    display_.print(F("--"));
  }
  display_.setTextSize(1);
  display_.setCursor(58, 19);
  display_.print(scoreLabel(snapshot.environmentScore));
  drawProgressBar(58, 30, 66, 9, snapshot.environmentScore);
  display_.setCursor(2, 46);
  display_.print(F("LIMITING"));
  display_.setCursor(2, 56);
  printTruncated(2, 56, snapshot.limitingFactor, 20);
}

void DisplayUi::renderDevice(const DeviceSnapshot& snapshot, uint32_t nowMs) {
  drawHeader("DEVICE", snapshot);
  (void)nowMs;

  display_.setCursor(0, 15);
  display_.print(snapshot.wifiState == WifiState::CONNECTED ? F("WiFi ONLINE")
                                                            : F("WiFi OFFLINE"));
  display_.setCursor(83, 15);
  const uint8_t bars = signalBars(snapshot.wifiRssi);
  for (uint8_t i = 0; i < 4; ++i) {
    const uint8_t height = 2 + i * 2;
    display_.drawRect(104 + i * 5, 22 - height, 3, height, SSD1306_WHITE);
    if (i < bars) display_.fillRect(104 + i * 5, 22 - height, 3, height, SSD1306_WHITE);
  }
  display_.setCursor(0, 27);
  display_.print(F("QUEUE "));
  display_.print(snapshot.bufferedReadingCount);
  display_.print(F(" / "));
  display_.print(snapshot.oldestBufferedAgeSeconds);
  display_.print(F("s"));
  display_.setCursor(0, 37);
  display_.print(F("DROP "));
  display_.print(static_cast<unsigned long>(snapshot.droppedReadingCount));
  display_.setCursor(0, 47);
  display_.print(F("RETRY "));
  printTruncated(36, 47, snapshot.retryState, 15);
  display_.setCursor(0, 57);
  display_.print(F("FW "));
  printTruncated(18, 57, FirmwareConfig::VERSION, 17);
}

void DisplayUi::renderAlerts(const DeviceSnapshot& snapshot, uint32_t nowMs) {
  (void)nowMs;
  display_.fillRect(0, 0, 128, 13, SSD1306_WHITE);
  display_.setTextColor(SSD1306_BLACK);
  display_.setCursor(3, 3);
  display_.print(F("! ALERTS"));
  display_.setTextColor(SSD1306_WHITE);

  if (snapshot.activeAlerts == ALERT_NONE) {
    display_.drawCircle(20, 38, 10, SSD1306_WHITE);
    display_.drawLine(15, 38, 19, 42, SSD1306_WHITE);
    display_.drawLine(19, 42, 26, 33, SSD1306_WHITE);
    display_.setCursor(38, 34);
    display_.print(F("No active alerts"));
    return;
  }

  const uint16_t flags[] = {ALERT_REMOTE, ALERT_HIGH_TEMPERATURE,
                            ALERT_HIGH_HUMIDITY,
                            ALERT_EXCESSIVE_NOISE, ALERT_LOW_LIGHT,
                            ALERT_DEVICE_OFFLINE, ALERT_UPLOAD_FAILURE};
  uint8_t row = 0;
  for (uint16_t flag : flags) {
    if ((snapshot.activeAlerts & flag) == 0 || row >= 4) continue;
    display_.setCursor(2, 17 + row * 11);
    display_.print(row == 0 ? F("! ") : F("- "));
    if (flag == ALERT_REMOTE) {
      printTruncated(14, 17 + row * 11, snapshot.remoteAlertMessage, 18);
    } else {
      display_.print(alertText(flag));
    }
    ++row;
  }
}

void DisplayUi::renderOta(const DeviceSnapshot& snapshot, uint32_t) {
  display_.fillRect(0, 0, 128, 13, SSD1306_WHITE);
  display_.setTextColor(SSD1306_BLACK);
  display_.setCursor(3, 3);
  display_.print(F("FIRMWARE UPDATE"));
  display_.setTextColor(SSD1306_WHITE);
  display_.setCursor(0, 18);
  display_.print(F("TARGET "));
  printTruncated(42, 18, snapshot.otaVersion, 13);
  display_.setCursor(0, 30);
  printTruncated(0, 30, snapshot.otaMessage, 21);
  drawProgressBar(0, 44, 128, 10, snapshot.otaProgress);
  display_.setCursor(0, 57);
  switch (snapshot.otaState) {
    case OtaState::DOWNLOADING:
      display_.print(F("Downloading "));
      break;
    case OtaState::VERIFYING:
      display_.print(F("Verifying SHA "));
      break;
    case OtaState::INSTALLING:
      display_.print(F("Installing "));
      break;
    case OtaState::REBOOTING:
      display_.print(F("Rebooting "));
      break;
    case OtaState::FAILED:
      display_.print(F("Stopped safely "));
      break;
    default:
      display_.print(F("Preparing "));
      break;
  }
  display_.print(snapshot.otaProgress);
  display_.print(F("%"));
}

void DisplayUi::renderSetup(const DeviceSnapshot& snapshot, uint32_t nowMs) {
  display_.setCursor(0, 0);
  display_.print(F("SETUP"));
  const uint8_t dots = (nowMs / 400) % 4;
  for (uint8_t i = 0; i < dots; ++i) display_.print(F("."));
  display_.drawLine(0, 11, 127, 11, SSD1306_WHITE);

  switch (snapshot.provisioningState) {
    case ProvisioningState::UNCONFIGURED:
      display_.setCursor(0, 18);
      display_.print(F("Starting setup"));
      break;
    case ProvisioningState::SETUP_AP_ACTIVE:
      display_.setCursor(0, 15);
      display_.print(F("Connect to:"));
      printTruncated(0, 26, snapshot.setupSsid, 21);
      display_.setCursor(0, 38);
      display_.print(F("Pass: "));
      display_.print(snapshot.setupPassword);
      display_.setCursor(0, 51);
      display_.print(F("192.168.4.1"));
      break;
    case ProvisioningState::CONNECTING_WIFI:
      display_.setCursor(0, 25);
      display_.print(F("Connecting to WiFi"));
      break;
    case ProvisioningState::VERIFYING_SERVER:
      display_.setCursor(0, 25);
      display_.print(F("Verifying device"));
      break;
    case ProvisioningState::CONFIGURED:
      display_.setCursor(0, 22);
      display_.print(F("Setup complete"));
      display_.setCursor(0, 40);
      display_.print(F("Hold to return"));
      break;
    case ProvisioningState::CONNECTION_ERROR:
      display_.setCursor(0, 18);
      display_.print(F("Setup failed"));
      printTruncated(0, 33, snapshot.setupMessage, 21);
      display_.setCursor(0, 49);
      display_.print(F("Retrying safely"));
      break;
  }
}

void DisplayUi::renderActionMenu(const DeviceSnapshot&, uint32_t) {
  display_.setCursor(0, 0);
  display_.print(F("QUICK ACTIONS"));
  display_.drawLine(0, 11, 127, 11, SSD1306_WHITE);
  const char* items[] = {"Home", "Setup info", "Back"};
  for (uint8_t i = 0; i < 3; ++i) {
    const int16_t y = 17 + i * 15;
    if (i == menuSelection_) {
      display_.fillRect(0, y - 2, 128, 13, SSD1306_WHITE);
      display_.setTextColor(SSD1306_BLACK);
    }
    display_.setCursor(4, y);
    display_.print(i == menuSelection_ ? F("> ") : F("  "));
    display_.print(items[i]);
    display_.setTextColor(SSD1306_WHITE);
  }
}

void DisplayUi::drawHeader(const char* title,
                           const DeviceSnapshot& snapshot) {
  display_.setCursor(0, 2);
  display_.print(title);
  drawWifiGlyph(111, 1, snapshot.wifiRssi,
                snapshot.wifiState == WifiState::CONNECTED);
  display_.drawLine(0, 11, 127, 11, SSD1306_WHITE);
}

void DisplayUi::drawWifiGlyph(int16_t x, int16_t y, int32_t rssi,
                              bool online) {
  if (!online) {
    display_.drawLine(x, y + 1, x + 12, y + 9, SSD1306_WHITE);
    display_.drawLine(x + 12, y + 1, x, y + 9, SSD1306_WHITE);
    return;
  }
  const uint8_t bars = signalBars(rssi);
  for (uint8_t i = 0; i < 4; ++i) {
    const uint8_t height = 2 + i * 2;
    if (i < bars) {
      display_.fillRect(x + i * 4, y + 9 - height, 2, height, SSD1306_WHITE);
    } else {
      display_.drawRect(x + i * 4, y + 9 - height, 2, height, SSD1306_WHITE);
    }
  }
}

void DisplayUi::drawProgressBar(int16_t x, int16_t y, int16_t width,
                                int16_t height, uint8_t value) {
  display_.drawRoundRect(x, y, width, height, 2, SSD1306_WHITE);
  const int16_t inner = max<int16_t>(0, (width - 4) * min<uint8_t>(100, value) / 100);
  if (inner > 0) display_.fillRect(x + 2, y + 2, inner, height - 4, SSD1306_WHITE);
}

void DisplayUi::printReading(int16_t x, int16_t y, float value, bool valid,
                             uint8_t decimals, const char* unit,
                             uint8_t textSize) {
  display_.setTextSize(textSize);
  display_.setCursor(x, y);
  if (valid && std::isfinite(value)) {
    display_.print(value, decimals);
  } else {
    display_.print(F("--"));
  }
  display_.print(unit);
  display_.setTextSize(1);
}

void DisplayUi::printTruncated(int16_t x, int16_t y, const char* value,
                               uint8_t maxCharacters) {
  char buffer[34];
  const size_t length = strnlen(value, sizeof(buffer) - 1);
  const size_t copyLength = min<size_t>(length, maxCharacters);
  memcpy(buffer, value, copyLength);
  buffer[copyLength] = '\0';
  if (length > maxCharacters && maxCharacters >= 3) {
    buffer[maxCharacters - 3] = '.';
    buffer[maxCharacters - 2] = '.';
    buffer[maxCharacters - 1] = '.';
    buffer[maxCharacters] = '\0';
  }
  display_.setCursor(x, y);
  display_.print(buffer);
}

void DisplayUi::formatDuration(uint32_t seconds, char* output,
                               size_t outputSize) const {
  const uint32_t days = seconds / 86400UL;
  const uint8_t hours = (seconds / 3600UL) % 24;
  const uint8_t minutes = (seconds / 60UL) % 60;
  if (days > 0) {
    snprintf(output, outputSize, "%lud %uh", static_cast<unsigned long>(days),
             hours);
  } else if (hours > 0) {
    snprintf(output, outputSize, "%uh %um", hours, minutes);
  } else {
    snprintf(output, outputSize, "%um %us", minutes,
             static_cast<unsigned>(seconds % 60));
  }
}

void DisplayUi::formatAge(uint32_t eventMs, uint32_t nowMs, char* output,
                          size_t outputSize) const {
  if (eventMs == 0) {
    snprintf(output, outputSize, "never");
    return;
  }
  const uint32_t seconds = (nowMs - eventMs) / 1000UL;
  if (seconds < 60) {
    snprintf(output, outputSize, "%lus ago", static_cast<unsigned long>(seconds));
  } else if (seconds < 3600) {
    snprintf(output, outputSize, "%lum ago",
             static_cast<unsigned long>(seconds / 60));
  } else {
    snprintf(output, outputSize, "%luh ago",
             static_cast<unsigned long>(seconds / 3600));
  }
}

const char* DisplayUi::scoreLabel(uint8_t score) const {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 55) return "Fair";
  return "Poor";
}

const char* DisplayUi::alertText(uint16_t alert) const {
  switch (alert) {
    case ALERT_HIGH_TEMPERATURE:
      return "High temperature";
    case ALERT_HIGH_HUMIDITY:
      return "High humidity";
    case ALERT_EXCESSIVE_NOISE:
      return "Excessive noise";
    case ALERT_LOW_LIGHT:
      return "Low light";
    case ALERT_DEVICE_OFFLINE:
      return "Device offline";
    case ALERT_UPLOAD_FAILURE:
      return "Upload failure";
    case ALERT_REMOTE:
      return "Smart Dorm alert";
    default:
      return "Unknown warning";
  }
}

uint8_t DisplayUi::signalBars(int32_t rssi) const {
  if (rssi >= -55) return 4;
  if (rssi >= -67) return 3;
  if (rssi >= -75) return 2;
  if (rssi >= -85) return 1;
  return 0;
}
