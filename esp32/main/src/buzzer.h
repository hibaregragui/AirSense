#pragma once
#include <Arduino.h>

enum class BuzzPattern : uint8_t { OFF, SLOW, FAST };

class Buzzer {
public:
  void begin();
  void beep(uint16_t ms);                 // blocking, for boot sounds
  void setPattern(BuzzPattern p);         // non-blocking alert pattern
  void update();                          // call every loop
private:
  BuzzPattern _p = BuzzPattern::OFF;
  bool _on = false;
  uint32_t _last = 0;
};
