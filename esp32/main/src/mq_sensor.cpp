#include "mq_sensor.h"
#include "config.h"
#include <math.h>

MqSensor::MqSensor(uint8_t pin, float cleanRatio, float a, float b, float r0Override)
  : _pin(pin), _cleanRatio(cleanRatio), _a(a), _b(b), _r0(r0Override) {}

void MqSensor::begin() {
  pinMode(_pin, INPUT);
  analogSetPinAttenuation(_pin, ADC_11db);
}

float MqSensor::readRs() {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) { sum += analogReadMilliVolts(_pin); delayMicroseconds(200); }
  float vout = (sum / 16.0f) / 1000.0f * MQ_DIVIDER;      // back to the module's real voltage
  if (vout < 0.05f || vout > MQ_VCC - 0.05f) return NAN; // 0 V or rail = wiring problem / not ready
  return MQ_RL_KOHM * (MQ_VCC - vout) / vout;
}

bool MqSensor::calibrate(uint8_t samples) {
  if (_r0 > 0) return true;                // fixed value given in config.h
  float sum = 0; uint8_t ok = 0;
  for (uint8_t i = 0; i < samples; i++) {
    float rs = readRs();
    if (!isnan(rs)) { sum += rs; ok++; }
    delay(100);
  }
  if (ok == 0) return false;
  _r0 = (sum / ok) / _cleanRatio;
  return true;
}

float MqSensor::readPpm() {
  if (_r0 <= 0) return NAN;
  float rs = readRs();
  if (isnan(rs)) return NAN;
  float ppm = _a * powf(rs / _r0, _b);
  if (!isfinite(ppm)) return NAN;
  return constrain(ppm, 0.0f, 10000.0f);
}
