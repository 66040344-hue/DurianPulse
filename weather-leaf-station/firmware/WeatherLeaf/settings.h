// ค่าที่แก้จาก Firebase (/devices/<id>/config) ได้ และจำไว้ในเครื่อง
#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include "config.h"

struct Settings {
  uint32_t latestS = DEFAULT_LATEST_S;
  uint32_t logS    = DEFAULT_LOG_S;
  float    heatC   = DEFAULT_HEAT_C;
  float    offset[NTC_COUNT] = {0};   // ค่าชดเชย NTC (°C) บวกเข้ากับค่าที่อ่านได้
};

extern Settings settings;

void settingsLoad();
void settingsApply(JsonVariantConst cfg);
