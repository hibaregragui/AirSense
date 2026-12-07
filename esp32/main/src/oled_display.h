#pragma once
#include <Arduino.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "readings.h"
#include "alerts.h"

struct UiState {
  bool wifi;
  int  rssi;
  bool mqtt;
  bool fan;
};

class OledDisplay {
public:
  OledDisplay() : _d(OLED_WIDTH_, OLED_HEIGHT_, &Wire, -1) {}
  bool begin();
  void showBoot();                                        // animated logo + title
  void bootMessage(const char *msg);                      // typed line at the bottom
  void showWarmup(uint32_t elapsedMs, uint32_t totalMs, const UiState &ui);
  void showMessage(const char *line1, const char *line2 = "");
  void showReadings(const Readings &r, const AlertState &a, const UiState &ui);
private:
  static const int OLED_WIDTH_ = 128, OLED_HEIGHT_ = 64;
  void drawLogo(int cx, int cy, int r);
  void drawWifi(bool ok, int rssi);
  void header(const UiState &ui);
  void row(int y, const char *label, float v, int dec, const char *unit, bool over, float limit);
  Adafruit_SSD1306 _d;
};
