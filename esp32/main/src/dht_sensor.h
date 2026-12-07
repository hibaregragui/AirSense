#pragma once
#include <Arduino.h>
#include <DHT.h>

class DhtSensor {
public:
  explicit DhtSensor(uint8_t pin) : _dht(pin, DHT22) {}
  void begin();
  void read(float &temperature, float &humidity);   // NAN when the read fails
private:
  DHT _dht;
};
