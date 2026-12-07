#pragma once
#include <Arduino.h>

// One class for all MQ modules (MQ6, MQ7, MQ135): only the constants change.
class MqSensor {
public:
  MqSensor(uint8_t pin, float cleanRatio, float a, float b, float r0Override);
  void  begin();
  bool  calibrate(uint8_t samples = 30);   // call in CLEAN air after the warm-up
  float readPpm();                         // NAN if the module gives garbage
  float r0() const { return _r0; }
private:
  float readRs();                          // kOhm, NAN if invalid
  uint8_t _pin;
  float _cleanRatio, _a, _b, _r0;
};
