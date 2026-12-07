// AirSense - ESP32-S3 firmware
// DHT22 + MQ6/MQ7/MQ135 -> OLED + buzzer + fan -> MQTT over TLS
#include <Arduino.h>
#include <Wire.h>
#include "./src/config.h"
#include "./src/readings.h"
#include "./src/alerts.h"
#include "./src/dht_sensor.h"
#include "./src/mq_sensor.h"
#include "./src/buzzer.h"
#include "./src/fan.h"
#include "./src/oled_display.h"
#include "./src/wifi_manager.h"
#include "./src/mqtt_link.h"

DhtSensor   dht(PIN_DHT);
MqSensor    mq6  (PIN_MQ6,   MQ6_CLEAN_RATIO,   MQ6_A,   MQ6_B,   MQ6_R0);
MqSensor    mq7  (PIN_MQ7,   MQ7_CLEAN_RATIO,   MQ7_A,   MQ7_B,   MQ7_R0);
MqSensor    mq135(PIN_MQ135, MQ135_CLEAN_RATIO, MQ135_A, MQ135_B, MQ135_R0);
Buzzer      buzzer;
Fan         fan;
OledDisplay oled;
WifiManager wifi;
MqttLink    mqtt;

static Readings   latest;
static AlertState alerts;

static UiState ui() { return { wifi.connected(), wifi.rssi(), mqtt.connected(), fan.isOn() }; }

static void addNum(String &s, const char *key, float v, int dec) {
  s += '"'; s += key; s += "\":";
  if (isnan(v)) s += "null"; else s += String(v, dec);
  s += ',';
}

// Field names match what scriptDBMonitor.js expects:
// temperature, humidite, CO2 (MQ135), CO (MQ7), qualiteAir (MQ6), ventilateur
static String buildJson(const Readings &r) {
  String s = "{";
  addNum(s, "temperature", r.temperature, 1);
  addNum(s, "humidite",    r.humidity,    1);
  addNum(s, "CO2",         r.co2,         0);
  addNum(s, "CO",          r.co,          1);
  addNum(s, "qualiteAir",  r.gas,         0);
  s += "\"ventilateur\":\""; s += fan.isOn() ? "ON" : "OFF"; s += "\"}";
  return s;
}

static void sample() {
  dht.read(latest.temperature, latest.humidity);
  latest.gas = mq6.readPpm();
  latest.co  = mq7.readPpm();
  latest.co2 = mq135.readPpm();

  alerts = evaluateAlerts(latest);
  buzzer.setPattern(alerts.level == Level::ALARM ? BuzzPattern::FAST :
                    alerts.level == Level::WARN  ? BuzzPattern::SLOW : BuzzPattern::OFF);

  String json = buildJson(latest);
  bool sent = mqtt.publish(json);
  Serial.printf("%s %s\n", sent ? "[sent]" : "[not sent]", json.c_str());
}

void setup() {
  Serial.begin(115200);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);

  buzzer.begin();
  fan.begin();
  if (!oled.begin()) Serial.println("OLED not found (check wiring / address)");

  oled.showBoot();
  buzzer.beep(80);
  oled.bootMessage("Booting...");

  oled.bootMessage("Init sensors...");
  dht.begin();
  mq6.begin(); mq7.begin(); mq135.begin();

  oled.bootMessage("Starting Wi-Fi...");
  wifi.begin();
  mqtt.begin();

  // MQ warm-up with animation (Wi-Fi keeps connecting in the background)
  uint32_t t0 = millis();
  while (millis() - t0 < WARMUP_MS) {
    wifi.update();
    oled.showWarmup(millis() - t0, WARMUP_MS, ui());
    delay(60);
  }

  oled.showMessage("Calibrating gas", "sensors (clean air)");
  mq6.calibrate(); mq7.calibrate(); mq135.calibrate();
  Serial.printf("R0 (kOhm): MQ6=%.2f MQ7=%.2f MQ135=%.2f\n", mq6.r0(), mq7.r0(), mq135.r0());

  buzzer.beep(80); delay(80); buzzer.beep(80);
  sample();
}

void loop() {
  static uint32_t lastSample = millis(), lastDraw = 0;
  uint32_t now = millis();

  wifi.update();
  mqtt.update(wifi.connected());
  buzzer.update();

  if (now - lastSample >= SAMPLE_PERIOD_MS) { lastSample = now; sample(); }
  fan.request(alerts.level != Level::GOOD);

  if (now - lastDraw >= DISPLAY_PERIOD_MS) {
    lastDraw = now;
    oled.showReadings(latest, alerts, ui());
  }
}
