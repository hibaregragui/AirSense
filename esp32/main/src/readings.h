#pragma once
#include <math.h>
// NAN = no valid value (printed as "-" on screen, sent as null over MQTT)
struct Readings {
  float temperature = NAN;
  float humidity    = NAN;
  float co          = NAN;   // MQ7
  float co2         = NAN;   // MQ135
  float gas         = NAN;   // MQ6
};
