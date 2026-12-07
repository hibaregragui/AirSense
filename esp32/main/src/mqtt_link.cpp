#include "mqtt_link.h"
#include "config.h"
#include "certs.h"
#include <WiFi.h>

void MqttLink::begin() {
#if MQTT_VERIFY_CERT
  _net.setCACert(CA_CERT);
#else
  _net.setInsecure();
#endif
  _net.setTimeout(5);
  _mqtt.setServer(MQTT_HOST, MQTT_PORT);
  _mqtt.setBufferSize(512);
  _mqtt.setSocketTimeout(5);
}

void MqttLink::update(bool wifiUp) {
  if (!wifiUp) return;
  if (_mqtt.connected()) { _mqtt.loop(); return; }
  uint32_t now = millis();
  if (_lastTry && now - _lastTry < 5000) return;     // try every 5 s
  _lastTry = now;
  String id = "airsense-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  Serial.print("MQTT: connecting... ");
  if (_mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASS)) Serial.println("OK");
  else Serial.printf("failed (state %d)\n", _mqtt.state());
}

bool MqttLink::publish(const String &payload) {
  if (!_mqtt.connected()) return false;
  return _mqtt.publish(MQTT_TOPIC, payload.c_str(),1,false);
}
