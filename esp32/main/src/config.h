#pragma once
// ===================== EVERYTHING YOU MAY WANT TO CHANGE IS HERE =====================
#include <Arduino.h>

// ---------- PINS (ESP32-S3) ----------
// MQ analog outputs MUST be on ADC1 pins (GPIO1..GPIO10): ADC2 does not work while Wi-Fi is on.
#define PIN_I2C_SDA   45
#define PIN_I2C_SCL   48
#define PIN_DHT       39
#define PIN_MQ6       6     // gas (LPG / butane / propane)
#define PIN_MQ7       5     // carbon monoxide (CO)
#define PIN_MQ135     4     // air quality (CO2 estimate)
#define PIN_BUZZER    42
#define PIN_FAN       17     // goes to the transistor base (through a resistor)

// ---------- OLED ----------
#define OLED_WIDTH    128
#define OLED_HEIGHT   64
#define OLED_ADDR     0x3C

// ---------- WI-FI ----------
#define WIFI_SSID     "LB_ADSL_DYCH"
#define WIFI_PASSWORD "123456789"

// ---------- MQTT (TLS) ----------
#define MQTT_HOST     "192.168.1.9"
#define MQTT_PORT     8883
#define MQTT_USER     "amin"
#define MQTT_PASS     "12345"
#define MQTT_TOPIC    "capteur/donnees"   // one of the two topics scriptDBMonitor.js subscribes to
#define MQTT_VERIFY_CERT 1                // 0 = skip certificate check (debug only)

// ---------- TIMING ----------
#define SAMPLE_PERIOD_MS   5000UL    // read + publish every 5 s
#define DISPLAY_PERIOD_MS  250UL     // screen refresh (alert blinking)
#define WARMUP_MS          60000UL   // MQ heating time. Put your own value here.

// ---------- MQ MODULES (electrical) ----------
#define MQ_VCC        5.0f   // supply of the modules
#define MQ_DIVIDER    2.0f   // (R1+R2)/R2 of the divider between module AO and the ESP pin (2 x 10k => 2.0)
#define MQ_RL_KOHM    10.0f  // load resistor on the module board (usually 10k, check yours)

// ppm = a * (Rs/R0)^b   (datasheet curves, approximate)
// "clean ratio" = Rs/R0 expected in clean air. R0 is measured automatically after the warm-up.
#define MQ6_CLEAN_RATIO    10.0f
#define MQ6_A              2127.2f
#define MQ6_B             -2.526f
#define MQ7_CLEAN_RATIO    27.5f
#define MQ7_A              99.042f
#define MQ7_B             -1.518f
#define MQ135_CLEAN_RATIO  0.64f     // chosen so that clean air reads about 400 ppm CO2
#define MQ135_A            116.602f
#define MQ135_B           -2.769f
// 0 = auto-calibrate in clean air at boot. Put a measured value (kOhm) to skip it.
#define MQ6_R0   0.0f
#define MQ7_R0   0.0f
#define MQ135_R0 0.0f

// ---------- LIMITS (warn = shown on screen as the limit, alarm = faster beeping) ----------
#define LIM_TEMP_WARN   30.0f
#define LIM_TEMP_ALARM  35.0f
#define LIM_HUM_WARN    70.0f
#define LIM_HUM_ALARM   85.0f
#define LIM_CO_WARN     50.0f
#define LIM_CO_ALARM    100.0f
#define LIM_CO2_WARN    1000.0f
#define LIM_CO2_ALARM   1500.0f
#define LIM_GAS_WARN    400.0f
#define LIM_GAS_ALARM   800.0f

// ---------- SCREEN LABELS ----------
#define LABEL_CO   "CO"
#define LABEL_CO2  "CO2"
#define LABEL_GAS  "Gaz"      // MQ6 (LPG). Change to "Air" if you prefer

// ---------- BUZZER / FAN ----------
#define BUZZER_ENABLED    1
#define BUZZER_PASSIVE    1      // 1 = passive buzzer/speaker (we make the note), 0 = active buzzer
#define BUZZER_FREQ       2000   // Hz
#define BUZZER_LEDC_CH    0      // only used with Arduino-ESP32 core 2.x
#define FAN_ACTIVE_HIGH   1      // 1 = HIGH turns the transistor (and fan) on
#define FAN_MIN_ON_MS     15000UL // once started, the fan runs at least this long
