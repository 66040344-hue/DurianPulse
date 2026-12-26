#include "settings.h"
#include <Preferences.h>

Settings settings;

void settingsLoad() {
  Preferences p;
  p.begin("settings", false);
  if (p.getBytesLength("blob") == sizeof(Settings)) {
    p.getBytes("blob", &settings, sizeof(Settings));
  }
  p.end();
}

void settingsApply(JsonVariantConst cfg) {
  if (cfg.isNull()) return;
  Settings next = settings;

  // รับเฉพาะค่าที่อยู่ในช่วงสมเหตุสมผล กันพิมพ์ผิดใน Firebase
  uint32_t latest = cfg["latest_s"] | next.latestS;
  uint32_t log    = cfg["log_s"] | next.logS;
  float    heat   = cfg["heat_c"] | next.heatC;
  if (latest >= 10 && latest <= 3600) next.latestS = latest;
  if (log >= 60 && log <= 3600)       next.logS = log;
  if (heat >= 30 && heat <= 60)       next.heatC = heat;

  for (int i = 0; i < NTC_COUNT; i++) {
    char key[4];
    snprintf(key, sizeof(key), "c%d", i);
    float v = cfg["offset"][key] | next.offset[i];
    if (v >= -5 && v <= 5) next.offset[i] = v;
  }

  if (memcmp(&next, &settings, sizeof(Settings)) != 0) {
    settings = next;
    Preferences p;
    p.begin("settings", false);
    p.putBytes("blob", &settings, sizeof(Settings));
    p.end();
    Serial.println("[config] อัปเดตค่าจาก Firebase");
  }
}
