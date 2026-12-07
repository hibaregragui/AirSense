#include "buzzer.h"
#include "config.h"

#if BUZZER_PASSIVE
  #if ESP_ARDUINO_VERSION_MAJOR >= 3
    static void attach_()      { ledcAttach(PIN_BUZZER, BUZZER_FREQ, 8); }
    static void tone_(uint32_t f) { ledcWriteTone(PIN_BUZZER, f); }
  #else
    static void attach_()      { ledcSetup(BUZZER_LEDC_CH, BUZZER_FREQ, 8); ledcAttachPin(PIN_BUZZER, BUZZER_LEDC_CH); }
    static void tone_(uint32_t f) { ledcWriteTone(BUZZER_LEDC_CH, f); }
  #endif
#else
  static void attach_()      { pinMode(PIN_BUZZER, OUTPUT); digitalWrite(PIN_BUZZER, LOW); }
  static void tone_(uint32_t f) { digitalWrite(PIN_BUZZER, f ? HIGH : LOW); }
#endif

void Buzzer::begin() { attach_(); tone_(0); }

void Buzzer::beep(uint16_t ms) {
#if BUZZER_ENABLED
  tone_(BUZZER_FREQ); delay(ms); tone_(0);
#endif
}

void Buzzer::setPattern(BuzzPattern p) {
  if (p == _p) return;
  _p = p; _on = false; tone_(0);
  _last = millis() - 10000;               // first beep right away
}

void Buzzer::update() {
#if BUZZER_ENABLED
  if (_p == BuzzPattern::OFF) return;
  uint32_t onMs  = (_p == BuzzPattern::FAST) ? 100 : 200;
  uint32_t offMs = (_p == BuzzPattern::FAST) ? 100 : 800;
  uint32_t now = millis();
  if (_on && now - _last >= onMs)        { _on = false; tone_(0);           _last = now; }
  else if (!_on && now - _last >= offMs) { _on = true;  tone_(BUZZER_FREQ); _last = now; }
#endif
}
