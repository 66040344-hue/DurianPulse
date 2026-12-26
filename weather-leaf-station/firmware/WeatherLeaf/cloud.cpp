#include "cloud.h"
#include "secrets.h"
#include "timekeeper.h"
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>

// ชุดใบรับรองที่มากับ ESP32 core ใช้ตรวจว่าปลายทางเป็น Google จริง
extern const uint8_t rootca_start[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t rootca_end[] asm("_binary_x509_crt_bundle_end");

static String idToken;
static uint32_t tokenUntil = 0;   // uptime วินาที
static uint32_t pauseUntil = 0;

// ---------- สถานะและช่วงพักเมื่อล้มเหลว ----------
static uint32_t lastOkAt = 0, okCount = 0, failCount = 0, failStreak = 0;
static int lastErr = 0;
static bool configFault = false;

static void markOk() {
  lastOkAt = uptimeS();
  okCount++;
  failStreak = 0;
  configFault = false;
}

// พักแบบทวีคูณ 20, 40, 80 วินาที... ต่อไม่ติดสูงสุด 2 นาที (ให้กลับมาเร็ว)
// ส่วนรหัสผ่านผิดหรือ rules ไม่อนุญาต สูงสุด 15 นาที ไม่ต้องรัวเข้าสู่ระบบทุก 20 วินาที
static void markFail(int code, bool fault) {
  failCount++;
  failStreak++;
  lastErr = code;
  configFault = fault;
  uint32_t wait = 20u << min<uint32_t>(failStreak - 1, 6);
  uint32_t cap = fault ? 900 : 120;
  pauseUntil = uptimeS() + (wait > cap ? cap : wait);
}

uint32_t cloudSecondsSinceOk() { return uptimeS() - lastOkAt; }
uint32_t cloudOkCount() { return okCount; }
uint32_t cloudFailCount() { return failCount; }
int cloudLastError() { return lastErr; }
bool cloudConfigFault() { return configFault; }

void cloudResetBackoff() {
  if (configFault) return;   // ปัญหาที่ตั้งค่า ลองถี่ขึ้นก็ไม่ช่วย
  failStreak = 0;
  pauseUntil = 0;
}

static void secure(NetworkClientSecure& c) {
  c.setCACertBundle(rootca_start, rootca_end - rootca_start);
  c.setHandshakeTimeout(10);
}

bool cloudConfigured() {
  return strlen(FIREBASE_API_KEY) > 0 && strlen(FIREBASE_DB_URL) > 0 && strlen(FIREBASE_EMAIL) > 0;
}

bool cloudReady() { return cloudConfigured() && uptimeS() >= pauseUntil; }

static bool signIn() {
  if (idToken.length() > 0 && uptimeS() < tokenUntil) return true;

  NetworkClientSecure client;
  secure(client);
  HTTPClient http;
  http.setTimeout(10000);
  String url = String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + FIREBASE_API_KEY;
  if (!http.begin(client, url)) {
    markFail(-2, false);
    return false;
  }
  http.addHeader("Content-Type", "application/json");

  JsonDocument req;
  req["email"] = FIREBASE_EMAIL;
  req["password"] = FIREBASE_PASSWORD;
  req["returnSecureToken"] = true;
  String body;
  serializeJson(req, body);

  int code = http.POST(body);
  bool ok = false;
  if (code == 200) {
    JsonDocument res;
    if (!deserializeJson(res, http.getString())) {
      idToken = res["idToken"].as<String>();
      tokenUntil = uptimeS() + 3000;   // โทเคนอายุ 1 ชม. ขอใหม่ก่อนหมด
      ok = idToken.length() > 0;
    }
    if (!ok) markFail(-3, false);
  } else {
    Serial.printf("[cloud] เข้าสู่ระบบไม่ได้ HTTP %d\n", code);
    // 4xx = อีเมล/รหัสผ่าน/API key ผิด รีบูตก็ไม่หาย ส่วนต่อไม่ติด (ลบ) หรือ 5xx เป็นปัญหาชั่วคราว
    markFail(code, code >= 400 && code < 500);
  }
  http.end();
  return ok;
}

static CloudResult request(const char* method, const String& path, const String& body, String* out) {
  if (!signIn()) return CLOUD_RETRY;   // signIn() จดความล้มเหลวและตั้งช่วงพักเองแล้ว

  // ต้องสร้างและตั้งใบรับรองใหม่ทุกคำขอ: stop() ของ ESP32 core ล้างการตั้งใบรับรองทิ้ง
  // ถ้าใช้ตัวเดิมซ้ำ จะส่งได้ครั้งแรกครั้งเดียว ครั้งต่อไปได้ HTTP -1
  NetworkClientSecure client;
  secure(client);
  HTTPClient http;
  http.setTimeout(10000);
  String url = String(FIREBASE_DB_URL) + path + ".json?auth=" + idToken;
  if (out == nullptr) url += "&print=silent";
  if (!http.begin(client, url)) {
    markFail(-2, false);
    return CLOUD_RETRY;
  }
  http.addHeader("Content-Type", "application/json");

  int code = http.sendRequest(method, body);
  CloudResult result = CLOUD_RETRY;
  if (code >= 200 && code < 300) {
    if (out) *out = http.getString();
    result = CLOUD_OK;
    markOk();
  } else {
    Serial.printf("[cloud] %s %s -> HTTP %d\n", method, path.c_str(), code);
    if (code == 400) {
      // ข้อมูลเสีย ส่งซ้ำไปก็ไม่ผ่าน เซิร์ฟเวอร์ตอบอยู่ จึงไม่ต้องพัก แต่จดไว้ว่ามีความผิดพลาด
      result = CLOUD_REJECTED;
      failCount++;
      lastErr = code;
      configFault = true;
    } else if (code == 401 || code == 403) {
      // โทเคนหมดอายุหรือ rules ไม่อนุญาต ขอโทเคนใหม่ ถ้ายังไม่ผ่านซ้ำ ๆ จะพักนานขึ้นเรื่อย ๆ
      idToken = "";
      markFail(code, true);
    } else {
      markFail(code, false);
    }
  }
  http.end();
  return result;
}

CloudResult cloudPut(const String& path, const String& json) {
  return request("PUT", path, json, nullptr);
}

CloudResult cloudGet(const String& path, String& out) {
  return request("GET", path, "", &out);
}
