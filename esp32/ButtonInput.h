#pragma once

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

enum class ButtonEventType : uint8_t {
  NEXT,
  PREVIOUS,
  ACTION,
  LONG_PRESS,
  FACTORY_RESET_HOLD,
};

struct ButtonEvent {
  ButtonEventType type;
  uint32_t timestampMs;
};

extern QueueHandle_t buttonEventQueue;

void buttonTask(void* parameter);
