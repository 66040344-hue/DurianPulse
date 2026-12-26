#include "sensors.h"
#include "settings.h"
#include <Wire.h>
#include <Adafruit_SHT31.h>
#include <BH1750.h>
#include <OneWire.h>
#include <DallasTemperature.h>

static Adafruit_SHT31 sht;
static BH1750 lightMeter(0x23);
static OneWire oneWire(PIN_DS18B20);
static DallasTemperature soil(&oneWire);
static bool shtOk = false;
static bool luxOk = false;

const char* fieldName(int i) {
  static const char* names[FIELD_COUNT] = {
    "c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8",
    "t_air", "rh", "vpd", "t_soil", "lux", "vbat"
  };
  return names[i];
}

static void luxBegin() {
  luxOk = lightMeter.begin(BH1750::CONTINUOUS_HIGH_RES_MODE);
  // ค่าปกติของ BH1750 ตันที่ราว 54,000 lux แดดจัดเกินนั้น จึงลดความไวลง (อ่านได้ถึงราว 120,000)
  if (luxOk) lightMeter.setMTreg(31);
}

void sensorsBegin() {
  pinMode(PIN_MUX_S0, OUTPUT);
  pinMode(PIN_MUX_S1, OUTPUT);
  pinMode(PIN_MUX_S2, OUTPUT);
  pinMode(PIN_MUX_S3, OUTPUT);
  pinMode(PIN_NTC_PWR, OUTPUT);
  digitalWrite(PIN_NTC_PWR, LOW);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_NTC_ADC, ADC_11db);
  analogSetPinAttenuation(PIN_VBAT, ADC_11db);

  shtOk = sht.begin(0x44);
  luxBegin();
  soil.begin();

  Serial.printf("[sensor] SHT31=%s BH1750=%s DS18B20=%d ตัว\n",
                shtOk ? "ok" : "ไม่พบ", luxOk ? "ok" : "ไม่พบ", soil.getDeviceCount());
}

static float readMilliVolts(int pin, int samples) {
  analogReadMilliVolts(pin);   // ทิ้งค่าแรกหลังสลับช่อง
  uint32_t sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += analogReadMilliVolts(pin);
    delayMicroseconds(100);
  }
  return (float)sum / samples;
}

static float readNtc(int ch) {
  digitalWrite(PIN_MUX_S0, ch & 1);
  digitalWrite(PIN_MUX_S1, (ch >> 1) & 1);
  digitalWrite(PIN_MUX_S2, (ch >> 2) & 1);
  digitalWrite(PIN_MUX_S3, (ch >> 3) & 1);
  digitalWrite(PIN_NTC_PWR, HIGH);
  delay(5);
  float mv = readMilliVolts(PIN_NTC_ADC, 64);
  digitalWrite(PIN_NTC_PWR, LOW);

  // สายขาดจะอ่านได้ใกล้ 0, ลัดวงจรจะใกล้ไฟเลี้ยง
  if (mv < 200 || mv > 3000) {
    Serial.printf("  c%d %6.0f mV  สายหลุด/ลัดวงจร\n", ch, mv);
    return NAN;
  }

  float r = R_FIXED * (NTC_SUPPLY_MV - mv) / mv - MUX_R_ON;
  if (r <= 0) return NAN;
  float t = 1.0f / (1.0f / 298.15f + log(r / NTC_R0) / NTC_BETA) - 273.15f;
  t += settings.offset[ch];
  // ค่าสูงสุดที่สูตรให้ได้ก่อนถึงเกณฑ์สายลัดวงจรคือราว 120°C หัวที่ชื้นหรือรั่วจะอ่านร้อนเกินจริง
  // ยังพิมพ์ค่าไว้ใน Serial เพื่อใช้ตรวจตอนทดสอบ (เช่นแช่น้ำแข็ง) แต่ไม่ส่งต่อ
  if (t < NTC_MIN_C || t > NTC_MAX_C) {
    Serial.printf("  c%d %6.0f mV  %.2f C  นอกช่วง %.0f-%.0f C ไม่ใช้ค่านี้\n", ch, mv, t, NTC_MIN_C, NTC_MAX_C);
    return NAN;
  }
  Serial.printf("  c%d %6.0f mV  %.2f C\n", ch, mv, t);
  return t;
}

Reading sensorsRead() {
  Reading rd;
  for (int i = 0; i < FIELD_COUNT; i++) rd.v[i] = NAN;

  for (int ch = 0; ch < NTC_COUNT; ch++) rd.v[ch] = readNtc(ch);

  float t = NAN, h = NAN;
  if (!shtOk) shtOk = sht.begin(0x44);   // ลองต่อใหม่ถ้าเคยหลุด
  if (shtOk) shtOk = sht.readBoth(&t, &h);
  if (shtOk && !isnan(t) && !isnan(h)) {
    rd.v[F_T_AIR] = t;
    rd.v[F_RH] = h;
    rd.v[F_VPD] = 0.6108f * exp(17.27f * t / (t + 237.3f)) * (1.0f - h / 100.0f);
  }

  if (!luxOk) luxBegin();
  if (luxOk) {
    float lux = lightMeter.readLightLevel();
    if (lux >= 0) rd.v[F_LUX] = lux;
    else luxOk = false;
  }

  soil.requestTemperatures();
  float ts = soil.getTempCByIndex(0);
  // -127 = ไม่พบเซนเซอร์, 85 = ค่าเริ่มต้นเมื่อยังไม่ได้วัด
  if (ts > -50 && ts != 85.0f) rd.v[F_T_SOIL] = ts;
  else soil.begin();

  float vbat = readMilliVolts(PIN_VBAT, 16) * VBAT_RATIO / 1000.0f;
  if (vbat > 5.0f) rd.v[F_VBAT] = vbat;   // ยังไม่ต่อวงจรวัดแบตจะได้ค่าต่ำ ให้ถือว่าไม่มีข้อมูล

  return rd;
}
