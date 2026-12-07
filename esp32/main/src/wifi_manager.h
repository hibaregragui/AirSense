#pragma once
#include <Arduino.h>

class WifiManager {
public:
  void begin();
  void update();                           // call every loop: reconnects if needed
  bool connected() const;
  int  rssi() const;
private:
  uint32_t _lastTry = 0;
  bool _timeSet = false;
};
