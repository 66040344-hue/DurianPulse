// Firebase Realtime Database ผ่าน REST API (ไม่ต้องใช้ไลบรารี Firebase)
#pragma once
#include <Arduino.h>

enum CloudResult { CLOUD_OK, CLOUD_RETRY, CLOUD_REJECTED };

bool cloudConfigured();
bool cloudReady();                                        // พร้อมส่ง (ตั้งค่าแล้วและไม่อยู่ช่วงพัก)
CloudResult cloudPut(const String& path, const String& json);
CloudResult cloudGet(const String& path, String& out);

// ---- สถานะสำหรับตรวจสุขภาพเครื่อง ----
uint32_t cloudSecondsSinceOk();   // วินาทีนับจากส่งสำเร็จครั้งล่าสุด (ถ้ายังไม่เคย นับจากเปิดเครื่อง)
uint32_t cloudOkCount();          // จำนวนครั้งที่สำเร็จตั้งแต่เปิดเครื่อง
uint32_t cloudFailCount();        // จำนวนครั้งที่ล้มเหลวตั้งแต่เปิดเครื่อง
int      cloudLastError();        // รหัส HTTP ล่าสุดที่ล้มเหลว (ลบ = ต่อไม่ติด) 0 = ยังไม่เคย
bool     cloudConfigFault();      // ล้มเหลวแบบที่รีบูตก็ไม่หาย (รหัสผ่านผิด, rules ไม่ให้เขียน, ข้อมูลถูกปฏิเสธ)
void     cloudResetBackoff();     // เรียกเมื่อ Wi-Fi กลับมา เพื่อลองส่งทันที
