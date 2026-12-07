#include "oled_display.h"
#include "config.h"
#include <Wire.h>

bool OledDisplay::begin() {
  if (!_d.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) return false;
  _d.setTextColor(SSD1306_WHITE);
  _d.clearDisplay();
  _d.display();
  return true;
}

void OledDisplay::drawLogo(int cx, int cy, int r) {
  _d.drawCircle(cx, cy, r, SSD1306_WHITE);
  if (r < 8) return;
  int x = cx - r / 2;                                      // three "wind" lines inside the circle
  _d.drawFastHLine(x,     cy - r / 3, r,     SSD1306_WHITE);
  _d.drawFastHLine(x + 2, cy,         r,     SSD1306_WHITE);
  _d.drawFastHLine(x,     cy + r / 3, r - 2, SSD1306_WHITE);
  _d.fillCircle(x + r + 1, cy - r / 3, 1, SSD1306_WHITE);
}

void OledDisplay::showBoot() {
  _d.setTextColor(SSD1306_WHITE);
  for (int r = 3; r <= 15; r += 2) {                       // logo grows
    _d.clearDisplay();
    drawLogo(64, 17, r);
    _d.display();
    delay(40);
  }
  _d.setTextSize(2);
  _d.setCursor(16, 36);
  _d.print("AirSense");
  _d.setTextSize(1);
  _d.display();
}

void OledDisplay::bootMessage(const char *msg) {
  _d.setTextColor(SSD1306_WHITE);
  _d.fillRect(0, 56, 128, 8, SSD1306_BLACK);
  int x = (128 - 6 * (int)strlen(msg)) / 2;
  _d.setCursor(x < 0 ? 0 : x, 56);
  for (size_t i = 0; i < strlen(msg); i++) { _d.print(msg[i]); _d.display(); delay(25); }
  delay(300);
}

void OledDisplay::showMessage(const char *line1, const char *line2) {
  _d.clearDisplay();
  _d.setTextColor(SSD1306_WHITE);
  _d.setTextSize(1);
  _d.setCursor(0, 20); _d.print(line1);
  _d.setCursor(0, 32); _d.print(line2);
  _d.display();
}

void OledDisplay::drawWifi(bool ok, int rssi) {
  const int x0 = 112;                                      // top-right corner, like a phone
  if (ok) {
    int bars = rssi > -55 ? 4 : rssi > -65 ? 3 : rssi > -75 ? 2 : 1;
    for (int i = 0; i < 4; i++) {
      int h = 2 + i * 2;
      if (i < bars) _d.fillRect(x0 + i * 4, 8 - h, 3, h, SSD1306_WHITE);
      else          _d.drawFastHLine(x0 + i * 4, 7, 3, SSD1306_WHITE);
    }
  } else {
    for (int i = 0; i < 4; i++) _d.drawPixel(x0 + i * 4 + 1, 7, SSD1306_WHITE);
    _d.drawLine(x0 + 4, 1, x0 + 10, 7, SSD1306_WHITE);     // small cross = no Wi-Fi
    _d.drawLine(x0 + 4, 7, x0 + 10, 1, SSD1306_WHITE);
  }
}

void OledDisplay::header(const UiState &ui) {
  _d.setTextSize(1);
  _d.setCursor(0, 0);
  _d.print("AirSense");
  drawWifi(ui.wifi, ui.rssi);
}

void OledDisplay::showWarmup(uint32_t elapsedMs, uint32_t totalMs, const UiState &ui) {
  static const char spin[] = "|/-\\";
  if (elapsedMs > totalMs) elapsedMs = totalMs;
  int pct = totalMs ? (int)(elapsedMs * 100UL / totalMs) : 100;
  int secLeft = (int)((totalMs - elapsedMs + 999) / 1000);

  _d.clearDisplay();
  _d.setTextColor(SSD1306_WHITE);
  header(ui);
  _d.setCursor(10, 16); _d.print("Heating gas sensors");
  _d.drawRect(8, 28, 112, 10, SSD1306_WHITE);
  _d.fillRect(10, 30, (108 * pct) / 100, 6, SSD1306_WHITE);
  // moving highlight on the bar
  int sh = 10 + (int)((millis() / 30) % 108);
  if (sh < 10 + (108 * pct) / 100) _d.drawFastVLine(sh, 30, 6, SSD1306_BLACK);
  _d.setCursor(8, 44);  _d.printf("%d%%  %ds left", pct, secLeft);
  _d.setCursor(8, 55);  _d.print("Please wait ");
  _d.print(spin[(millis() / 120) % 4]);
  _d.display();
}

void OledDisplay::row(int y, const char *label, float v, int dec, const char *unit, bool over, float limit) {
  char val[10];
  if (isnan(v)) strcpy(val, "-"); else snprintf(val, sizeof val, "%.*f", dec, v);
  char line[28];
  if (over) snprintf(line, sizeof line, "%-4s%6s%-3s >%.0f", label, val, unit, limit);   // show the limit
  else      snprintf(line, sizeof line, "%-4s%6s%s", label, val, unit);
  _d.setCursor(0, y);
  _d.print(line);
}

void OledDisplay::showReadings(const Readings &r, const AlertState &a, const UiState &ui) {
  _d.clearDisplay();
  _d.setTextColor(SSD1306_WHITE);
  header(ui);
  row(10, metricLabel(M_TEMP), r.temperature, 1, "C",   a.over[M_TEMP], metricLimit(M_TEMP));
  row(19, metricLabel(M_HUM),  r.humidity,    0, "%",   a.over[M_HUM],  metricLimit(M_HUM));
  row(28, metricLabel(M_CO),   r.co,          0, "ppm", a.over[M_CO],   metricLimit(M_CO));
  row(37, metricLabel(M_CO2),  r.co2,         0, "ppm", a.over[M_CO2],  metricLimit(M_CO2));
  row(46, metricLabel(M_GAS),  r.gas,         0, "ppm", a.over[M_GAS],  metricLimit(M_GAS));

  if (a.worst >= 0) {                                      // alert banner, blinking
    char msg[24];
    snprintf(msg, sizeof msg, "ALERT! %s > %.0f", metricLabel((Metric)a.worst), metricLimit((Metric)a.worst));
    bool inv = (millis() / 500) % 2;
    if (inv) { _d.fillRect(0, 55, 128, 9, SSD1306_WHITE); _d.setTextColor(SSD1306_BLACK); }
    _d.setCursor(2, 56);
    _d.print(msg);
    _d.setTextColor(SSD1306_WHITE);
  } else {
    _d.setCursor(0, 56);
    _d.printf("Fan %s  MQTT %s", ui.fan ? "ON" : "OFF", ui.mqtt ? "OK" : "--");
  }
  _d.display();
}
