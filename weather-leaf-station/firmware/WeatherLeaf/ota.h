// อัปเดตเฟิร์มแวร์ทางอากาศ (OTA)
//
// เจ้าของเขียน devices/<id>/config/ota = {"v":"0.3.1","url":"https://.../WeatherLeaf-0.3.1.enc","n":1}
// เครื่องอ่านจาก config (ทุก 5 นาที) ถ้า v ไม่ตรงกับ FW_VERSION จะดาวน์โหลดไฟล์ .enc
//
// ไฟล์ .enc สร้างด้วย tools/ota-pack.js : "WLF1" + IV(16) + AES-256-CTR(เฟิร์มแวร์) + HMAC-SHA256(32)
// ใช้คีย์ OTA_KEY ใน secrets.h ทั้งเข้ารหัสและตรวจความแท้ ไฟล์จึงวางบนเว็บสาธารณะได้โดยไม่รั่วรหัสผ่านที่ฝังในเฟิร์มแวร์
// และเครื่องรับเฉพาะไฟล์ที่เจ้าของสร้างเอง
//
// ความปลอดภัยหลังอัปเดต: รุ่นใหม่อยู่ในสถานะ "รอยืนยัน" จนกว่าจะส่งขึ้นคลาวด์สำเร็จ
// ถ้ารีเซ็ต/ค้างก่อนยืนยัน หรือเกิน OTA_CONFIRM_DEADLINE_S bootloader จะย้อนกลับไปรุ่นเดิมเอง
#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

void otaBoot();                          // เรียกต้น setup(): ดูว่าเพิ่งอัปเดตหรือเพิ่งถูกย้อนกลับ
void otaOffer(JsonVariantConst ota);     // ป้อนค่า config/ota (null = ไม่มีข้อเสนอ)
bool otaDue(float vbat);                 // ถึงเวลาอัปเดตไหม (เช็กสัญญาณ แบต จำนวนครั้ง) vbat เป็น NAN ได้
bool otaRun();                           // ดาวน์โหลดและเขียนแฟลช (ใช้เวลาหลายสิบวินาที) true = พร้อมรีบูตเข้ารุ่นใหม่
void otaLoop(uint32_t nowS);             // เรียกทุกรอบ loop(): ยืนยันรุ่นใหม่ หรือย้อนกลับเมื่อหมดเวลา
const char* otaStatus();                 // ผลล่าสุด เช่น ok:0.3.0, failed:0.3.1:hmac, rolled_back:0.3.1 (ว่าง = ไม่เคยอัปเดต)
bool otaEnabled();                       // มี OTA_KEY ใน secrets.h หรือไม่
