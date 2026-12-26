#include "timekeeper.h"
#include <RTClib.h>
#include <esp_sntp.h>
#include <esp_timer.h>
#include <sys/time.h>
#include <time.h>

static RTC_DS3231 rtc;
static bool hasRtc = false;
static volatile bool ntpSynced = false;

static void onNtpSync(struct timeval*) { ntpSynced = true; }

void timeBegin() {
  hasRtc = rtc.begin();
  if (hasRtc && !rtc.lostPower()) {
    struct timeval tv = {};
    tv.tv_sec = rtc.now().unixtime();
    settimeofday(&tv, nullptr);
  }
  Serial.printf("[time] DS3231=%s\n", hasRtc ? "ok" : "ไม่พบ (ใช้เวลาจากอินเทอร์เน็ต)");
  sntp_set_time_sync_notification_cb(onNtpSync);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
}

void timeLoop() {
  if (ntpSynced) {
    ntpSynced = false;
    if (hasRtc) rtc.adjust(DateTime((uint32_t)time(nullptr)));
  }
}

bool timeValid() { return time(nullptr) > 1700000000; }

uint32_t timeNow() { return (uint32_t)time(nullptr); }

uint32_t uptimeS() { return (uint32_t)(esp_timer_get_time() / 1000000LL); }
