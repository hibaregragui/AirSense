#pragma once
#include <Arduino.h>

class Fan {
public:
  void begin();
  void request(bool wantOn);   // call every loop; turning off waits FAN_MIN_ON_MS
  bool isOn() const { return _on; }
private:
  void write(bool on);
  bool _on = false;
  uint32_t _since = 0;
};
