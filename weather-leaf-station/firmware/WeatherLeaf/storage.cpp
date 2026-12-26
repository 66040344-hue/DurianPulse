#include "storage.h"
#include <LittleFS.h>

// เก็บเป็นไฟล์ย่อย ไฟล์ละไม่เกิน SEGMENT_MAX ไบต์ ชื่อเป็นเลขลำดับ
// ตำแหน่งที่ส่งถึงจำไว้ใน RAM ถ้ารีบูตจะส่งไฟล์นั้นซ้ำ ซึ่งไม่เสียหาย
// เพราะ Firebase ใช้เวลาเป็นคีย์ เขียนซ้ำก็ทับรายการเดิม
static const size_t SEGMENT_MAX = 8192;
static const char* DIR_PATH = "/q";

static bool ready = false;
static uint32_t firstSeg = 0, lastSeg = 0;   // 0 = คิวว่าง
static size_t readPos = 0, nextPos = 0;

static String segPath(uint32_t n) {
  char buf[24];
  snprintf(buf, sizeof(buf), "%s/%08lu", DIR_PATH, (unsigned long)n);
  return String(buf);
}

static void scan() {
  firstSeg = lastSeg = 0;
  File dir = LittleFS.open(DIR_PATH);
  if (!dir) return;
  for (File f = dir.openNextFile(); f; f = dir.openNextFile()) {
    uint32_t n = strtoul(f.name(), nullptr, 10);
    if (n == 0) continue;
    if (firstSeg == 0 || n < firstSeg) firstSeg = n;
    if (n > lastSeg) lastSeg = n;
  }
}

static void dropFirst() {
  LittleFS.remove(segPath(firstSeg));
  readPos = nextPos = 0;
  scan();
}

void queueBegin() {
  ready = LittleFS.begin(true);   // ครั้งแรกจะฟอร์แมตให้
  if (!ready) {
    Serial.println("[queue] เปิด LittleFS ไม่ได้");
    return;
  }
  LittleFS.mkdir(DIR_PATH);
  scan();
  Serial.printf("[queue] ค้างส่ง %lu ไบต์\n", (unsigned long)queueBytes());
}

bool queuePush(const String& json) {
  if (!ready) return false;

  // พื้นที่ใกล้เต็ม ทิ้งข้อมูลเก่าสุด
  while (firstSeg != 0 && LittleFS.totalBytes() - LittleFS.usedBytes() < 3 * SEGMENT_MAX) {
    uint32_t before = firstSeg;
    dropFirst();
    if (firstSeg == before) break;
  }

  if (lastSeg == 0) {
    lastSeg = firstSeg = 1;
    readPos = nextPos = 0;
  } else {
    File f = LittleFS.open(segPath(lastSeg), "r");
    if (f && f.size() >= SEGMENT_MAX) lastSeg++;
  }

  File f = LittleFS.open(segPath(lastSeg), "a");
  if (!f) return false;
  // ขึ้นบรรทัดใหม่ทั้งหน้าและหลัง กันบรรทัดที่เขียนค้างตอนไฟดับมาติดกับรายการนี้
  size_t n = f.print('\n') + f.print(json) + f.print('\n');
  return n == json.length() + 2;
}

bool queuePeek(String& json) {
  while (ready && firstSeg != 0) {
    File f = LittleFS.open(segPath(firstSeg), "r");
    if (!f) {
      dropFirst();
      continue;
    }
    f.seek(readPos);
    while (f.available()) {
      json = f.readStringUntil('\n');
      nextPos = f.position();
      if (json.length() > 0) return true;
      readPos = nextPos;
    }
    f.close();
    dropFirst();   // ส่งครบทั้งไฟล์แล้ว
  }
  return false;
}

void queuePop() { readPos = nextPos; }

uint32_t queueBytes() {
  if (!ready) return 0;
  uint32_t total = 0;
  for (uint32_t n = firstSeg; n != 0 && n <= lastSeg; n++) {
    File f = LittleFS.open(segPath(n), "r");
    if (f) total += f.size();
  }
  return total > readPos ? total - readPos : 0;
}
