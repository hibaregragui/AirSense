#include "dht_sensor.h"

void DhtSensor::begin() { _dht.begin(); }

void DhtSensor::read(float &temperature, float &humidity) {
  temperature = _dht.readTemperature();   // already NAN on failure
  humidity    = _dht.readHumidity();
}
