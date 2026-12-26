// ค่าตั้งของเครื่อง: ขา, วงจร NTC, รอบเวลา
#pragma once
#include <Arduino.h>

#define FW_VERSION "0.3.0"
#define DEVICE_ID  "Station01"

// ---------- ขา ----------
constexpr int PIN_SDA     = 21;
constexpr int PIN_SCL     = 22;
constexpr int PIN_MUX_S0  = 25;
constexpr int PIN_MUX_S1  = 26;
constexpr int PIN_MUX_S2  = 27;
constexpr int PIN_MUX_S3  = 14;
constexpr int PIN_NTC_ADC = 34;   // ขา SIG ของ MUX (ADC1 ใช้ร่วมกับ Wi-Fi ได้)
constexpr int PIN_NTC_PWR = 32;   // ไฟเลี้ยง NTC เปิดเฉพาะตอนอ่าน
constexpr int PIN_DS18B20 = 4;
constexpr int PIN_VBAT    = 35;
constexpr int PIN_BUTTON  = 0;    // ปุ่ม BOOT กดค้าง 3 วินาที = ตั้งค่า Wi-Fi ใหม่

// ---------- NTC ----------
// ช่อง MUX: C0,C1,C2 = ใบ1 (บน, ใต้, อากาศเหนือใบ)
//           C3,C4 = ใบ2   C5,C6 = ใบ3   C7,C8 = ใบ4 (บน, ใต้)
constexpr int NTC_COUNT = 9;
constexpr int TOP_CHANNELS[] = {0, 3, 5, 7};   // หัวที่อยู่บนผิวใบ ใช้นับเวลาใบร้อน

constexpr float NTC_R0      = 10000.0f;  // ค่าความต้านทานที่ 25°C
constexpr float NTC_BETA    = 3950.0f;   // ดูจากสเปกของ NTC ที่ใช้
constexpr float R_FIXED     = 4700.0f;   // วัดค่าจริงด้วยมัลติมิเตอร์แล้วใส่
constexpr float MUX_R_ON    = 70.0f;     // ความต้านทานภายใน CD74HC4067 โดยประมาณ
constexpr float NTC_SUPPLY_MV = 3300.0f; // วัดแรงดันที่ขา 32 ตอนจ่ายไฟ (หรือขา 3V3)
// ค่านอกช่วงนี้ถือว่าหัววัดผิดปกติ (ชื้น/รั่ว/สายเสีย) ไม่นำไปรายงานหรือนับใบร้อน ตรงกับกติกาของ Dashboard
constexpr float NTC_MIN_C   = 5.0f;
constexpr float NTC_MAX_C   = 70.0f;

// ---------- แบตเตอรี่ ----------
constexpr float VBAT_RATIO = (100.0f + 18.0f) / 18.0f;  // ตัวแบ่งแรงดัน 100k / 18k

// ---------- รอบเวลา (ค่าเริ่มต้น แก้จาก Firebase ได้) ----------
constexpr uint32_t SAMPLE_S         = 10;
constexpr uint32_t DEFAULT_LATEST_S = 30;
constexpr uint32_t DEFAULT_LOG_S    = 600;
constexpr float    DEFAULT_HEAT_C   = 45.0f;
constexpr uint32_t CONFIG_FETCH_S   = 300;

constexpr long TZ_OFFSET_S = 7 * 3600;   // เวลาไทย

// ---------- Wi-Fi: เปิดหน้าตั้งค่าเองเมื่อหลุดนาน (เปลี่ยนเราเตอร์/รหัสโดยไม่ต้องเปิดกล่อง) ----------
constexpr uint32_t WIFI_PORTAL_AFTER_S = 15 * 60;   // หลุดต่อเนื่องเกินนี้จึงเปิด
constexpr uint32_t WIFI_PORTAL_EVERY_S = 30 * 60;   // เปิดซ้ำได้ไม่ถี่กว่านี้
constexpr uint32_t WIFI_PORTAL_OPEN_S  = 180;       // เปิดค้างนานเท่านี้

// ---------- กู้ตัวเอง ----------
// Wi-Fi ต่ออยู่แต่ส่งขึ้นคลาวด์ไม่สำเร็จนานเกินนี้ ให้รีบูต (ครั้งต่อไปรอนานขึ้นเป็น 2 เท่า สูงสุด 8 เท่า)
constexpr uint32_t STALL_REBOOT_S = 2 * 3600;
// พื้นที่ว่างก้อนใหญ่สุดของ heap ต่ำกว่านี้ต่อเนื่อง 5 นาที ให้รีบูต (TLS ต้องการก้อนใหญ่)
constexpr uint32_t HEAP_MIN_BLOCK = 30000;

// ---------- อัปเดตเฟิร์มแวร์ทางอากาศ (OTA) ----------
constexpr float    OTA_MIN_VBAT           = 12.0f;  // แบตต่ำกว่านี้ไม่อัปเดต (ดาวน์โหลดกินไฟสูงกว่าปกติ)
constexpr int      OTA_MIN_RSSI           = -80;    // สัญญาณอ่อนกว่านี้ไม่อัปเดต (ดาวน์โหลดขาดกลางคัน)
constexpr uint32_t OTA_MAX_ATTEMPTS       = 3;      // พยายามกี่ครั้งต่อข้อเสนอเดียวกัน (เปลี่ยน v, n หรือ url เพื่อเริ่มนับใหม่)
constexpr uint32_t OTA_RETRY_GAP_S        = 600;    // เว้นระหว่างความพยายามที่ล้มเหลว
constexpr uint32_t OTA_TIMEOUT_S          = 600;    // ดาวน์โหลดทั้งไฟล์ต้องเสร็จในเวลานี้
constexpr uint32_t OTA_CONFIRM_MIN_S      = 120;    // รุ่นใหม่ต้องรันอย่างน้อยเท่านี้ และส่งขึ้นคลาวด์สำเร็จ จึงยืนยัน
constexpr uint32_t OTA_CONFIRM_DEADLINE_S = 1200;   // ถ้าเกินเวลานี้ยังไม่ยืนยัน ย้อนกลับไปรุ่นเดิม
