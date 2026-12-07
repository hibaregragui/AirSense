#pragma once
#include <Arduino.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>

class MqttLink {
public:
  MqttLink() : _mqtt(_net) {}
  void begin();
  void update(bool wifiUp);                // connects / keeps alive
  bool connected() { return _mqtt.connected(); }
  bool publish(const String &payload);
private:
  WiFiClientSecure _net;
  PubSubClient _mqtt;
  uint32_t _lastTry = 0;
};
