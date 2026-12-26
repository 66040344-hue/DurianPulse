// Weather Leaf for Durian — วัดอุณหภูมิใบ 4 ใบ/ต้น
// อ่านทุก 10 วินาที, ส่งค่าเรียลไทม์ทุก 30 วินาที, บันทึกประวัติทุก 10 นาที
#include <WiFi.h>
#include <WiFiManager.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_task_wdt.h>
#include <esp_system.h>

#include "config.h"
#include "secrets.h"
#include "settings.h"
#include "sensors.h"
#include "timekeeper.h"
#include "storage.h"
#include "cloud.h"
#include "ota.h"

static const String BASE = String("/devices/") + DEVICE_ID;

static WiFiManager wm;
static uint32_t bootId;

// ตัวสะสมค่าสำหรับบันทึกประวัติ
static float aggSum[FIELD_COUNT];
static float aggMax[FIELD_COUNT];
static uint16_t aggN[FIELD_COUNT];
static uint16_t aggSamples = 0;
static uint32_t aggBucket = 0;

static Reading last;
static bool haveReading = false;

// เวลาสะสมที่ผิวบนใบร้อนเกินเกณฑ์ (ของวันนี้)
static float heatSec = 0;
static uint32_t heatDay = 0;

// ---------- สถานะเครื่อง (ส่งไปกับ latest ไว้ตามดูเมื่อเครื่องอยู่ในสวน) ----------
static String resetInfo;          // เหตุที่บูตครั้งนี้ เช่น power_on, brownout, task_wdt, sw/cloud_stall
static uint32_t bootCount = 0;    // จำนวนครั้งที่บูตตลอดอายุเครื่อง
static uint32_t wifiDrops = 0;    // Wi-Fi หลุดกี่ครั้งตั้งแต่บูต
static uint32_t stallReboots = 0; // รีบูตเพราะส่งไม่ออกติดกันกี่ครั้ง (เคลียร์เมื่อส่งสำเร็จ)

static const char* resetName(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON:  return "power_on";
    case ESP_RST_EXT:      return "ext";
    case ESP_RST_SW:       return "sw";
    case ESP_RST_PANIC:    return "panic";
    case ESP_RST_INT_WDT:  return "int_wdt";
    case ESP_RST_TASK_WDT: return "task_wdt";
    case ESP_RST_WDT:      return "wdt";
    case ESP_RST_DEEPSLEEP: return "deepsleep";
    case ESP_RST_BROWNOUT: return "brownout";
    default:               return "unknown";
  }
}

static void sysLoad() {
  Preferences p;
  p.begin("sys", false);
  bootCount = p.getUInt("boots", 0) + 1;
  p.putUInt("boots", bootCount);
  stallReboots = p.getUInt("stall", 0);
  String why = p.getString("why", "");
  if (why.length()) p.remove("why");
  p.end();

  resetInfo = resetName(esp_reset_reason());
  if (why.length()) resetInfo += "/" + why;   // รีบูตที่โปรแกรมสั่งเอง บอกสาเหตุด้วย
  Serial.printf("[sys] บูตครั้งที่ %lu เหตุ: %s\n", (unsigned long)bootCount, resetInfo.c_str());
}

// ---------- ใบร้อนสะสม ----------
static uint32_t localDay() { return timeValid() ? (timeNow() + TZ_OFFSET_S) / 86400 : 0; }

static void heatLoad() {
  Preferences p;
  p.begin("heat", false);
  heatDay = p.getUInt("day", 0);
  heatSec = p.getFloat("sec", 0);
  p.end();
}

static void heatSave() {
  Preferences p;
  p.begin("heat", false);
  p.putUInt("day", heatDay);
  p.putFloat("sec", heatSec);
  p.end();
}

static void heatUpdate(const Reading& r, float seconds) {
  uint32_t day = localDay();
  if (day != 0 && day != heatDay) {
    // heatDay == 0 คือเพิ่งรู้เวลาครั้งแรก เก็บค่าที่นับมาแล้วไว้
    if (heatDay != 0) heatSec = 0;
    heatDay = day;
    heatSave();
  }
  for (int ch : TOP_CHANNELS) {
    if (!isnan(r.v[ch]) && r.v[ch] >= settings.heatC) {
      heatSec += seconds;
      break;
    }
  }
}

// ---------- สร้าง JSON ----------
static float round2(float x) { return roundf(x * 100.0f) / 100.0f; }

static String latestJson() {
  JsonDocument doc;
  if (timeValid()) doc["ts"] = timeNow();
  for (int i = 0; i < FIELD_COUNT; i++) {
    if (!isnan(last.v[i])) doc[fieldName(i)] = round2(last.v[i]);
  }
  doc["heat_min"] = round2(heatSec / 60.0f);
  doc["rssi"] = WiFi.RSSI();
  doc["uptime_s"] = uptimeS();
  doc["queued_bytes"] = queueBytes();
  doc["fw"] = FW_VERSION;
  doc["reset"] = resetInfo;
  doc["boots"] = bootCount;
  doc["heap"] = ESP.getFreeHeap();
  doc["heap_min"] = ESP.getMinFreeHeap();
  doc["wifi_drops"] = wifiDrops;
  doc["ok_age_s"] = cloudSecondsSinceOk();   // หลังเน็ตกลับมา จะบอกว่าเงียบไปนานเท่าไร
  doc["cloud_fails"] = cloudFailCount();
  if (cloudLastError() != 0) doc["cloud_err"] = cloudLastError();
  if (otaStatus()[0] != '\0') doc["ota"] = otaStatus();   // ผลอัปเดตล่าสุด เช่น ok:0.3.0
  String out;
  serializeJson(doc, out);
  return out;
}

static void aggReset() {
  for (int i = 0; i < FIELD_COUNT; i++) {
    aggSum[i] = 0;
    aggMax[i] = -INFINITY;
    aggN[i] = 0;
  }
  aggSamples = 0;
}

static void aggAdd(const Reading& r) {
  for (int i = 0; i < FIELD_COUNT; i++) {
    if (isnan(r.v[i])) continue;
    aggSum[i] += r.v[i];
    aggN[i]++;
    if (r.v[i] > aggMax[i]) aggMax[i] = r.v[i];
  }
  aggSamples++;
}

// ปิดรอบ: ค่าเฉลี่ย + ค่าสูงสุด แล้วใส่คิว
static void aggFlush() {
  if (aggSamples == 0) return;
  JsonDocument doc;
  if (timeValid()) {
    doc["ts"] = timeNow();
  } else {
    // ยังไม่รู้เวลา เก็บเวลานับจากเปิดเครื่องไว้ แล้วคำนวณย้อนหลังตอนส่ง
    doc["ts"] = 0;
    doc["boot"] = bootId;
    doc["up"] = uptimeS();
  }
  for (int i = 0; i < FIELD_COUNT; i++) {
    if (aggN[i] == 0) continue;
    doc[fieldName(i)] = round2(aggSum[i] / aggN[i]);
    if (i != F_RH && i != F_VBAT) doc["max"][fieldName(i)] = round2(aggMax[i]);
  }
  doc["heat_min"] = round2(heatSec / 60.0f);
  doc["n"] = aggSamples;

  String out;
  serializeJson(doc, out);
  if (!queuePush(out)) Serial.println("[queue] บันทึกไม่สำเร็จ");
  else Serial.println("[queue] เก็บประวัติ 1 รายการ");
  heatSave();
  aggReset();
}

// ส่งประวัติที่ค้างทีละรายการ
static void uploadQueue() {
  String line;
  if (!queuePeek(line)) return;

  JsonDocument doc;
  if (deserializeJson(doc, line)) {   // บรรทัดเสียจากไฟดับ
    queuePop();
    return;
  }
  uint32_t ts = doc["ts"] | 0u;
  if (ts == 0) {
    if ((doc["boot"] | 0u) != bootId) {   // รีบูตไปแล้ว หาเวลาจริงไม่ได้
      Serial.println("[queue] ทิ้งรายการที่ไม่ทราบเวลา");
      queuePop();
      return;
    }
    if (!timeValid()) return;
    ts = timeNow() - (uptimeS() - (doc["up"] | 0u));
    doc["ts"] = ts;
  }
  doc.remove("boot");
  doc.remove("up");

  String out;
  serializeJson(doc, out);
  CloudResult res = cloudPut(BASE + "/history/" + String(ts), out);
  if (res != CLOUD_RETRY) queuePop();
}

// ---------- กู้ตัวเอง ----------
// เก็บข้อมูลที่ค้างใน RAM ลงคิวก่อนแล้วรีบูต และจดเหตุไว้ให้บูตรอบหน้าส่งขึ้น latest
static void safeReboot(const char* why, bool stall) {
  Serial.printf("[sys] รีบูตเอง: %s\n", why);
  aggFlush();
  heatSave();
  Preferences p;
  p.begin("sys", false);
  p.putString("why", why);
  if (stall) p.putUInt("stall", stallReboots + 1);
  p.end();
  delay(200);
  ESP.restart();
}

static void watchHealth(uint32_t now) {
  // ส่งสำเร็จแล้วหลังบูต แปลว่าปัญหาเดิมหายแล้ว เคลียร์ตัวนับการรีบูตเพราะส่งไม่ออก
  if (stallReboots > 0 && cloudOkCount() > 0) {
    stallReboots = 0;
    Preferences p;
    p.begin("sys", false);
    p.putUInt("stall", 0);
    p.end();
  }

  // Wi-Fi ต่ออยู่นาน แต่ไม่มีการส่งสำเร็จเลย: รีบูตเพื่อล้าง TLS/lwIP ที่อาจค้าง
  // ไม่ทำเมื่อรหัส/rules ผิด (รีบูตไม่ช่วย) และไม่ทำเมื่อยังไม่รู้เวลา (รีบูตจะทิ้งรายการที่ไม่ทราบเวลา)
  // ถ้ารีบูตแล้วยังส่งไม่ได้ รอบถัดไปรอนานขึ้น 2 เท่า (สูงสุด 8 เท่า) กันรีบูตรัวตอนอินเทอร์เน็ตดับยาว
  static uint32_t wifiUpAt = 0;
  static bool wifiWasUp = false;
  bool up = WiFi.status() == WL_CONNECTED;
  if (up && !wifiWasUp) wifiUpAt = now;
  wifiWasUp = up;
  if (up && cloudConfigured() && !cloudConfigFault() && timeValid()) {
    uint32_t limit = STALL_REBOOT_S << min<uint32_t>(stallReboots, 3);
    uint32_t quiet = min<uint32_t>(now - wifiUpAt, cloudSecondsSinceOk());
    if (quiet >= limit) safeReboot("cloud_stall", true);
  }

  // heap แตกกระจายจนหาก้อนใหญ่ไม่ได้นาน 5 นาที (เช็กนาทีละครั้ง ไม่เช็กตอนเปิดหน้าตั้งค่า)
  static uint32_t lastHeapCheck = 0;
  static uint8_t lowHeap = 0;
  if (now - lastHeapCheck >= 60) {
    lastHeapCheck = now;
    if (!wm.getConfigPortalActive() && ESP.getMaxAllocHeap() < HEAP_MIN_BLOCK) {
      if (++lowHeap >= 5) safeReboot("low_heap", false);
    } else {
      lowHeap = 0;
    }
  }
}

// ---------- Wi-Fi ----------
static String apName() { return String("WeatherLeaf-") + DEVICE_ID; }

static void wifiBegin() {
  WiFi.mode(WIFI_STA);
  wm.setConfigPortalBlocking(false);   // วัดต่อได้ระหว่างรอตั้งค่า
  wm.setConnectTimeout(20);
  // ถ้าเคยตั้งค่าแล้ว ปิดหน้าตั้งค่าเองใน 3 นาที (เผื่อไฟมาก่อนเราเตอร์)
  wm.setConfigPortalTimeout(wm.getWiFiIsSaved() ? 180 : 0);
  wm.autoConnect(apName().c_str(), SETUP_AP_PASSWORD);
}

static void openPortal(const char* why) {
  Serial.printf("[wifi] เปิดหน้าตั้งค่า (%s)\n", why);
  wm.setConfigPortalTimeout(WIFI_PORTAL_OPEN_S);
  wm.startConfigPortal(apName().c_str(), SETUP_AP_PASSWORD);
}

static void wifiLoop() {
  wm.process();

  uint32_t now = uptimeS();
  bool up = WiFi.status() == WL_CONNECTED;

  // จดการหลุด/กลับมา: กลับมาแล้วให้ลองส่งทันที ไม่ต้องรอช่วงพักของรอบที่ล้มเหลว
  static bool wasUp = false, downTimer = false;
  static uint32_t downSince = 0, lastPortal = 0;
  if (up) {
    if (!wasUp) cloudResetBackoff();
    downTimer = false;
  } else {
    if (wasUp) wifiDrops++;
    if (!downTimer) {
      downTimer = true;
      downSince = now;
    }
  }
  wasUp = up;

  static uint32_t pressedAt = 0;
  if (digitalRead(PIN_BUTTON) == LOW) {
    if (pressedAt == 0) pressedAt = millis();
    if (millis() - pressedAt > 3000 && !wm.getConfigPortalActive()) openPortal("กดปุ่ม");
  } else {
    pressedAt = 0;
  }

  // หลุดนานเกินกำหนด: เปิดหน้าตั้งค่าเป็นช่วงสั้น ๆ ให้เปลี่ยน Wi-Fi จากมือถือได้โดยไม่ต้องเปิดกล่อง
  if (!up && downTimer && now - downSince >= WIFI_PORTAL_AFTER_S && !wm.getConfigPortalActive() &&
      (lastPortal == 0 || now - lastPortal >= WIFI_PORTAL_EVERY_S)) {
    lastPortal = now;
    openPortal("หลุดนาน");
  }

  static uint32_t lastRetry = 0;
  if (WiFi.status() != WL_CONNECTED && !wm.getConfigPortalActive() && uptimeS() - lastRetry >= 60) {
    lastRetry = uptimeS();
    Serial.println("[wifi] เชื่อมต่อใหม่");
    WiFi.mode(WIFI_STA);
    WiFi.begin();   // ใช้ชื่อและรหัสที่บันทึกไว้
  }
}

// ---------- หลัก ----------
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n== Weather Leaf " FW_VERSION " ==");
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  bootId = esp_random() | 1;

  otaBoot();   // ก่อน sysLoad: ถ้าเพิ่งถูกย้อนกลับ จะจดเหตุไว้ให้ sysLoad อ่าน
  Wire.begin(PIN_SDA, PIN_SCL);
  settingsLoad();
  heatLoad();
  sysLoad();
  queueBegin();
  sensorsBegin();
  wifiBegin();
  timeBegin();
  aggReset();
  if (!cloudConfigured()) Serial.println("[cloud] ยังไม่ได้ใส่ค่าใน secrets.h");

  // ถ้าโปรแกรมค้างเกิน 2 นาที ให้รีบูตเอง
  esp_task_wdt_config_t wdt = {};
  wdt.timeout_ms = 120000;
  wdt.trigger_panic = true;
  esp_task_wdt_reconfigure(&wdt);
  esp_task_wdt_add(NULL);
}

void loop() {
  esp_task_wdt_reset();
  wifiLoop();
  timeLoop();

  uint32_t now = uptimeS();
  watchHealth(now);
  otaLoop(now);

  static uint32_t lastSample = 0;
  if (!haveReading || now - lastSample >= SAMPLE_S) {
    float elapsed = haveReading ? min<uint32_t>(now - lastSample, 3 * SAMPLE_S) : 0;
    lastSample = now;

    // ปิดรอบก่อนอ่านค่าใหม่ ถ้าข้ามช่วง 10 นาทีแล้ว (ตรงนาที :00 :10 :20 เมื่อรู้เวลา)
    uint32_t bucket = (timeValid() ? timeNow() : now) / settings.logS;
    if (haveReading && bucket != aggBucket) aggFlush();
    aggBucket = bucket;

    last = sensorsRead();
    haveReading = true;
    heatUpdate(last, elapsed);
    aggAdd(last);
    Serial.printf("t_air=%.1f rh=%.0f vpd=%.2f soil=%.1f lux=%.0f vbat=%.2f\n",
                  last.v[F_T_AIR], last.v[F_RH], last.v[F_VPD],
                  last.v[F_T_SOIL], last.v[F_LUX], last.v[F_VBAT]);
  }

  if (WiFi.status() != WL_CONNECTED || !cloudReady()) {
    delay(20);
    return;
  }

  static uint32_t lastLatest = 0, lastConfig = 0, lastUpload = 0;
  static bool sentLatest = false, gotConfig = false;

  if (haveReading && (!sentLatest || now - lastLatest >= settings.latestS)) {
    lastLatest = now;
    sentLatest = true;
    cloudPut(BASE + "/latest", latestJson());
  } else if (!gotConfig || now - lastConfig >= CONFIG_FETCH_S) {
    lastConfig = now;
    gotConfig = true;
    String body;
    if (cloudGet(BASE + "/config", body) == CLOUD_OK) {
      JsonDocument doc;
      if (!deserializeJson(doc, body)) {
        settingsApply(doc.as<JsonVariantConst>());
        otaOffer(doc["ota"]);   // ไม่มีคีย์ ota = ไม่มีข้อเสนอ
      }
    }
  } else if (!wm.getConfigPortalActive() && otaDue(last.v[F_VBAT])) {
    // เก็บรอบที่ค้างใน RAM ลงคิวก่อน เพราะรีบูตเข้ารุ่นใหม่จะทำให้ส่วนนี้หาย
    aggFlush();
    heatSave();
    if (otaRun()) safeReboot("ota", false);
  } else if (now - lastUpload >= 2) {
    lastUpload = now;
    uploadQueue();
  }
  delay(20);
}
