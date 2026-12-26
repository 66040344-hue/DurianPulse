#include "ota.h"
#include "config.h"
#include "secrets.h"
#include "cloud.h"
#include "timekeeper.h"
#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <Update.h>
#include <esp_ota_ops.h>
#include <esp_task_wdt.h>
#include <mbedtls/aes.h>
#include <mbedtls/md.h>
#include <mbedtls/sha256.h>

#ifndef OTA_KEY
#define OTA_KEY ""   // secrets.h เก่าที่ยังไม่มี OTA_KEY ยังคอมไพล์ได้ แต่ OTA ปิดอยู่
#endif

// ชุดใบรับรองที่มากับ ESP32 core (ชุดเดียวกับ cloud.cpp)
extern const uint8_t rootca_start[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t rootca_end[] asm("_binary_x509_crt_bundle_end");

// ให้รุ่นที่เพิ่งอัปเดตอยู่ในสถานะ "รอยืนยัน" (ค่าเริ่มต้นของ Arduino core ประกาศว่าใช้ได้ตั้งแต่บูต ทำให้ย้อนกลับไม่ได้)
// ต้องเป็น extern "C" เพราะฟังก์ชันเดิมของ core เขียนด้วยภาษา C
extern "C" bool verifyRollbackLater() { return true; }

static const size_t OTA_HEAD = 20;   // "WLF1" + IV 16 ไบต์
static const size_t OTA_TAG  = 32;   // HMAC-SHA256

static String offerV, offerUrl, offerKey;   // ข้อเสนอล่าสุดจาก config/ota
static uint8_t attempts = 0;                // ครั้งที่ลองไปแล้วกับข้อเสนอนี้ (เก็บใน NVS)
static bool pending = false;                // รุ่นที่รันอยู่ยังรอการยืนยัน
static String res;                          // ผลล่าสุด ส่งไปกับ latest
static uint32_t nextTryAt = 0;              // uptime ที่ลองได้อีกครั้ง
static char reason[24] = "";

static void setReason(const char* r) { snprintf(reason, sizeof(reason), "%s", r); }

static void setRes(const String& s) {
  res = s;
  Preferences p;
  p.begin("ota", false);
  p.putString("res", res);
  p.end();
}

bool otaEnabled() { return strlen(OTA_KEY) >= 16; }
const char* otaStatus() { return res.c_str(); }

static bool runningIsPending() {
  const esp_partition_t* run = esp_ota_get_running_partition();
  esp_ota_img_states_t st;
  return run && esp_ota_get_state_partition(run, &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
}

void otaBoot() {
  pending = runningIsPending();
  Preferences p;
  p.begin("ota", false);
  res = p.getString("res", "");
  if (p.getUChar("pend", 0)) {
    if (!pending) {
      // เครื่องเคยสั่งบูตเข้ารุ่นใหม่ แต่ตอนนี้รันรุ่นนี้และไม่ได้รอยืนยัน = bootloader ย้อนกลับมาแล้ว
      res = "rolled_back:" + p.getString("pv", "?");
      p.putString("res", res);
      p.putUChar("pend", 0);
      Preferences s;   // ให้ latest.reset บอกว่าเป็นการย้อนกลับ
      s.begin("sys", false);
      s.putString("why", "ota_rollback");
      s.end();
    }
  }
  p.end();
  if (pending) Serial.println("[ota] รันรุ่นใหม่ รอยืนยัน (ต้องส่งขึ้นคลาวด์สำเร็จ)");
  if (res.length()) Serial.printf("[ota] ผลล่าสุด: %s\n", res.c_str());
  if (!otaEnabled()) Serial.println("[ota] ปิดอยู่ (ไม่มี OTA_KEY ใน secrets.h)");
}

void otaOffer(JsonVariantConst ota) {
  String v = ota["v"] | "";
  String url = ota["url"] | "";
  uint32_t n = ota["n"] | 0u;
  String key = v + "|" + n + "|" + url;
  if (key == offerKey) return;
  offerV = v;
  offerUrl = url;
  offerKey = key;

  Preferences p;
  p.begin("ota", true);
  attempts = (p.getString("tk", "") == key) ? p.getUChar("tn", 0) : 0;
  p.end();
  if (v.length()) Serial.printf("[ota] มีข้อเสนออัปเดตเป็น %s (ลองไปแล้ว %u ครั้ง)\n", v.c_str(), attempts);
}

static void skip(const char* why) {
  static uint32_t lastPrint = 0;
  if (lastPrint == 0 || uptimeS() - lastPrint >= 600) {
    lastPrint = uptimeS();
    Serial.printf("[ota] ยังไม่อัปเดตเป็น %s: %s\n", offerV.c_str(), why);
  }
}

bool otaDue(float vbat) {
  if (!otaEnabled() || offerV.length() == 0 || offerUrl.length() == 0) return false;
  if (offerV == FW_VERSION) return false;     // ถึงรุ่นที่ขอแล้ว
  if (pending) return false;                  // รุ่นปัจจุบันยังไม่ยืนยัน ห้ามเขียนทับรุ่นสำรอง
  if (!offerUrl.startsWith("https://")) { skip("url ต้องขึ้นต้นด้วย https://"); return false; }
  if (attempts >= OTA_MAX_ATTEMPTS) { skip("ลองครบจำนวนครั้งแล้ว (เปลี่ยน n ใน config/ota เพื่อลองใหม่)"); return false; }
  uint32_t now = uptimeS();
  if (now < 180 || now < nextTryAt) return false;
  if (!timeValid()) { skip("ยังไม่รู้เวลา"); return false; }
  if (WiFi.RSSI() < OTA_MIN_RSSI) { skip("สัญญาณ Wi-Fi อ่อน"); return false; }
  if (!isnan(vbat) && vbat < OTA_MIN_VBAT) { skip("แบตเตอรี่ต่ำ"); return false; }
  return true;
}

// ---------- ดาวน์โหลด ถอดรหัส ตรวจ HMAC แล้วเขียนแฟลช ----------
static void deriveKeys(uint8_t* aesKey, uint8_t* macKey) {
  String k = String("enc:") + OTA_KEY;
  mbedtls_sha256((const uint8_t*)k.c_str(), k.length(), aesKey, 0);
  k = String("mac:") + OTA_KEY;
  mbedtls_sha256((const uint8_t*)k.c_str(), k.length(), macKey, 0);
}

// อ่านให้ครบ n ไบต์ ไม่เกินเวลาที่กำหนด และไม่เงียบเกิน 20 วินาที
static bool readExact(Client* s, uint8_t* buf, size_t n, uint32_t deadlineMs) {
  size_t got = 0;
  uint32_t lastData = millis();
  while (got < n) {
    esp_task_wdt_reset();
    if ((int32_t)(millis() - deadlineMs) > 0) { setReason("timeout"); return false; }
    int avail = s->available();
    if (avail > 0) {
      int r = s->read(buf + got, min<size_t>((size_t)avail, n - got));
      if (r > 0) { got += r; lastData = millis(); }
    } else {
      if (!s->connected()) { setReason("closed"); return false; }
      if (millis() - lastData > 20000) { setReason("stall"); return false; }
      delay(2);
    }
  }
  return true;
}

static bool download() {
  uint8_t aesKey[32], macKey[32];
  deriveKeys(aesKey, macKey);

  mbedtls_md_context_t md;
  mbedtls_aes_context aes;
  mbedtls_md_init(&md);
  mbedtls_aes_init(&aes);

  // ตั้งใบรับรองใหม่ทุกครั้ง (ดูเหตุผลใน cloud.cpp) และไม่ตามการเปลี่ยนเส้นทาง: url ต้องเป็นปลายทางจริง
  NetworkClientSecure client;
  client.setCACertBundle(rootca_start, rootca_end - rootca_start);
  client.setHandshakeTimeout(15);
  HTTPClient http;
  http.setTimeout(15000);

  bool ok = false, started = false;
  do {
    if (!http.begin(client, offerUrl)) { setReason("begin"); break; }
    int code = http.GET();
    if (code != 200) { snprintf(reason, sizeof(reason), "http%d", code); break; }

    int total = http.getSize();
    if (total <= (int)(OTA_HEAD + OTA_TAG)) { setReason("nolen"); break; }
    size_t plain = (size_t)total - OTA_HEAD - OTA_TAG;
    const esp_partition_t* target = esp_ota_get_next_update_partition(nullptr);
    if (!target || plain > target->size) { setReason("toobig"); break; }

    Client* s = http.getStreamPtr();
    uint32_t deadline = millis() + OTA_TIMEOUT_S * 1000UL;

    uint8_t head[OTA_HEAD];
    if (!readExact(s, head, OTA_HEAD, deadline)) break;
    if (memcmp(head, "WLF1", 4) != 0) { setReason("magic"); break; }

    if (mbedtls_md_setup(&md, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1) != 0 ||
        mbedtls_md_hmac_starts(&md, macKey, sizeof(macKey)) != 0 ||
        mbedtls_md_hmac_update(&md, head, OTA_HEAD) != 0 ||
        mbedtls_aes_setkey_enc(&aes, aesKey, 256) != 0) {
      setReason("crypto");
      break;
    }
    uint8_t counter[16], block[16];
    memcpy(counter, head + 4, 16);
    size_t counterOff = 0;

    if (!Update.begin(plain)) { setReason("upd_begin"); break; }
    started = true;

    static uint8_t in[1024], out[1024];
    size_t left = plain;
    int lastPct = -1;
    while (left > 0) {
      size_t n = min<size_t>(left, sizeof(in));
      if (!readExact(s, in, n, deadline)) break;
      mbedtls_md_hmac_update(&md, in, n);
      mbedtls_aes_crypt_ctr(&aes, n, &counterOff, counter, block, in, out);
      if (Update.write(out, n) != n) { setReason("flash"); break; }
      left -= n;
      int pct = (int)((plain - left) * 100 / plain);
      if (pct / 10 != lastPct / 10) Serial.printf("[ota] %d%%\n", pct);
      lastPct = pct;
    }
    if (left > 0) break;   // เหตุผลถูกตั้งไว้แล้ว

    uint8_t tag[OTA_TAG], calc[OTA_TAG];
    if (!readExact(s, tag, OTA_TAG, deadline)) break;
    mbedtls_md_hmac_finish(&md, calc);
    uint8_t diff = 0;
    for (size_t i = 0; i < OTA_TAG; i++) diff |= tag[i] ^ calc[i];
    if (diff != 0) { setReason("hmac"); break; }   // ไฟล์เสียหรือไม่ใช่ไฟล์ของเรา ยังไม่เปลี่ยนรุ่นที่จะบูต

    if (!Update.end()) { setReason("upd_end"); break; }   // ตรวจโครงสร้างอิมเมจและตั้งเป็นรุ่นที่จะบูต
    started = false;
    ok = true;
  } while (false);

  if (started) Update.abort();
  http.end();
  mbedtls_md_free(&md);
  mbedtls_aes_free(&aes);
  memset(aesKey, 0, sizeof(aesKey));
  memset(macKey, 0, sizeof(macKey));
  return ok;
}

bool otaRun() {
  Serial.printf("[ota] เริ่มดาวน์โหลด %s\n", offerV.c_str());

  // นับความพยายามก่อนเริ่ม เผื่อไฟดับหรือเครื่องค้างกลางทางจะได้ไม่วนซ้ำไม่รู้จบ
  attempts++;
  Preferences p;
  p.begin("ota", false);
  p.putString("tk", offerKey);
  p.putUChar("tn", attempts);
  p.end();

  setReason("");
  bool ok = download();
  if (!ok) {
    nextTryAt = uptimeS() + OTA_RETRY_GAP_S;
    setRes("failed:" + offerV + ":" + reason);
    Serial.printf("[ota] ล้มเหลว (%s) ครั้งที่ %u/%u\n", reason, attempts, (unsigned)OTA_MAX_ATTEMPTS);
    return false;
  }

  p.begin("ota", false);
  p.putUChar("pend", 1);
  p.putString("pv", offerV);
  p.end();
  setRes("pending:" + offerV);
  Serial.println("[ota] เขียนสำเร็จ จะรีบูตเข้ารุ่นใหม่");
  return true;
}

void otaLoop(uint32_t nowS) {
  if (!pending) return;
  if (nowS >= OTA_CONFIRM_MIN_S && cloudOkCount() > 0) {
    esp_ota_mark_app_valid_cancel_rollback();
    pending = false;
    Preferences p;
    p.begin("ota", false);
    p.putUChar("pend", 0);
    p.end();
    setRes(String("ok:") + FW_VERSION);
    Serial.println("[ota] ยืนยันรุ่นใหม่แล้ว");
  } else if (nowS > OTA_CONFIRM_DEADLINE_S) {
    Serial.println("[ota] รุ่นใหม่ส่งขึ้นคลาวด์ไม่ได้ ย้อนกลับไปรุ่นเดิม");
    esp_ota_mark_app_invalid_rollback_and_reboot();
  }
}
