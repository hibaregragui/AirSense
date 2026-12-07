#pragma once
#include <Arduino.h>
#include "readings.h"

enum Metric : uint8_t { M_TEMP, M_HUM, M_CO, M_CO2, M_GAS, M_COUNT };
enum class Level : uint8_t { GOOD = 0, WARN = 1, ALARM = 2 };

struct AlertState {
  Level  level = Level::GOOD;
  bool   over[M_COUNT] = {false, false, false, false, false};
  int8_t worst = -1;                       // metric shown in the alert banner
};

AlertState  evaluateAlerts(const Readings &r);
float       metricLimit(Metric m);         // the "normal maximum" printed on screen
const char *metricLabel(Metric m);
