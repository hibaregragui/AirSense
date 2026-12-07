#include "fan.h"
#include "config.h"

void Fan::write(bool on) { digitalWrite(PIN_FAN, (on == (bool)FAN_ACTIVE_HIGH) ? HIGH : LOW); }

void Fan::begin() { pinMode(PIN_FAN, OUTPUT); write(false); _on = false; }

void Fan::request(bool wantOn) {
  uint32_t now = millis();
  if (wantOn && !_on)       { _on = true; _since = now; write(true); }
  else if (!wantOn && _on && now - _since >= FAN_MIN_ON_MS) { _on = false; write(false); }
}
