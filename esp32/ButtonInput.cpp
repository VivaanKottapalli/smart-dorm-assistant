#include "ButtonInput.h"

#include "FirmwareConfig.h"

QueueHandle_t buttonEventQueue = nullptr;

namespace {
struct ButtonTracker {
  int8_t pin;
  ButtonEventType shortEvent;
  bool rawPressed = false;
  bool stablePressed = false;
  bool longSent = false;
  bool factorySent = false;
  uint32_t rawChangedAtMs = 0;
  uint32_t pressedAtMs = 0;
};

bool isPressed(int8_t pin) {
  const int value = digitalRead(pin);
  return FirmwareConfig::BUTTON_ACTIVE_LOW ? value == LOW : value == HIGH;
}

void publish(ButtonEventType type, uint32_t nowMs) {
  if (buttonEventQueue == nullptr) return;
  const ButtonEvent event{type, nowMs};
  xQueueSend(buttonEventQueue, &event, 0);
}

void pollButton(ButtonTracker& button, uint32_t nowMs, bool actionButton) {
  if (button.pin < 0) return;
  const bool raw = isPressed(button.pin);
  if (raw != button.rawPressed) {
    button.rawPressed = raw;
    button.rawChangedAtMs = nowMs;
  }
  if (raw != button.stablePressed &&
      nowMs - button.rawChangedAtMs >= FirmwareConfig::BUTTON_DEBOUNCE_MS) {
    button.stablePressed = raw;
    if (raw) {
      button.pressedAtMs = nowMs;
      button.longSent = false;
      button.factorySent = false;
    } else if (!button.longSent) {
      publish(button.shortEvent, nowMs);
    }
  }

  if (!button.stablePressed || !actionButton) return;
  const uint32_t heldMs = nowMs - button.pressedAtMs;
  if (!button.factorySent &&
      heldMs >= FirmwareConfig::FACTORY_RESET_PRESS_MS) {
    publish(ButtonEventType::FACTORY_RESET_HOLD, nowMs);
    button.factorySent = true;
    button.longSent = true;
  } else if (!button.longSent && heldMs >= FirmwareConfig::LONG_PRESS_MS) {
    publish(ButtonEventType::LONG_PRESS, nowMs);
    button.longSent = true;
  }
}
}  // namespace

void buttonTask(void*) {
  const bool oneButton =
      FirmwareConfig::ACTION_BUTTON_PIN >= 0 &&
      FirmwareConfig::NEXT_BUTTON_PIN < 0 &&
      FirmwareConfig::PREVIOUS_BUTTON_PIN < 0;

  ButtonTracker action{
      FirmwareConfig::ACTION_BUTTON_PIN,
      oneButton ? ButtonEventType::NEXT : ButtonEventType::ACTION};
  ButtonTracker next{FirmwareConfig::NEXT_BUTTON_PIN, ButtonEventType::NEXT};
  ButtonTracker previous{FirmwareConfig::PREVIOUS_BUTTON_PIN,
                         ButtonEventType::PREVIOUS};
  ButtonTracker* trackers[] = {&action, &next, &previous};
  for (ButtonTracker* tracker : trackers) {
    if (tracker->pin >= 0) {
      pinMode(tracker->pin,
              FirmwareConfig::BUTTON_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
    }
  }

  TickType_t lastWake = xTaskGetTickCount();
  while (true) {
    const uint32_t nowMs = millis();
    pollButton(action, nowMs, true);
    pollButton(next, nowMs, false);
    pollButton(previous, nowMs, false);
    vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(10));
  }
}
