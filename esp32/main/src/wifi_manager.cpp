#include "wifi_manager.h"
#include "config.h"
#include <WiFi.h>

void WifiManager::begin() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  _lastTry = millis();
}

bool WifiManager::connected() const { return WiFi.status() == WL_CONNECTED; }
int  WifiManager::rssi() const { return connected() ? WiFi.RSSI() : -127; }

void WifiManager::update() {
  uint32_t now = millis();
  if (connected()) {
    if (!_timeSet) {                       // clock is needed to validate the TLS certificate dates
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      _timeSet = true;
      Serial.printf("Wi-Fi OK, IP %s\n", WiFi.localIP().toString().c_str());
    }
    return;
  }
  if (now - _lastTry > 10000) {            // retry every 10 s
    Serial.println("Wi-Fi: retrying...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    _lastTry = now;
  }
}
