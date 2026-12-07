#include "alerts.h"
#include "config.h"

static const float WARN_[M_COUNT]  = { LIM_TEMP_WARN,  LIM_HUM_WARN,  LIM_CO_WARN,  LIM_CO2_WARN,  LIM_GAS_WARN };
static const float ALARM_[M_COUNT] = { LIM_TEMP_ALARM, LIM_HUM_ALARM, LIM_CO_ALARM, LIM_CO2_ALARM, LIM_GAS_ALARM };
static const char *LABELS_[M_COUNT] = { "Temp", "Hum", LABEL_CO, LABEL_CO2, LABEL_GAS };

static float valueOf(const Readings &r, Metric m) {
  switch (m) {
    case M_TEMP: return r.temperature;
    case M_HUM:  return r.humidity;
    case M_CO:   return r.co;
    case M_CO2:  return r.co2;
    default:     return r.gas;
  }
}

float metricLimit(Metric m) { return WARN_[m]; }
const char *metricLabel(Metric m) { return LABELS_[m]; }

AlertState evaluateAlerts(const Readings &r) {
  AlertState s;
  for (uint8_t i = 0; i < M_COUNT; i++) {
    float v = valueOf(r, (Metric)i);
    if (isnan(v)) continue;                // no value = no alert
    Level lv = v >= ALARM_[i] ? Level::ALARM : (v >= WARN_[i] ? Level::WARN : Level::GOOD);
    if (lv == Level::GOOD) continue;
    s.over[i] = true;
    if (lv > s.level) { s.level = lv; s.worst = i; }
  }
  return s;
}
