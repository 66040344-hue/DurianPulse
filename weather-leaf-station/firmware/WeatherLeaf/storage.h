// คิวข้อมูลประวัติใน flash: เขียนทุกรายการก่อน แล้วค่อยส่ง ส่งสำเร็จจึงลบ
#pragma once
#include <Arduino.h>

void queueBegin();
bool queuePush(const String& json);   // json บรรทัดเดียว
bool queuePeek(String& json);         // รายการเก่าสุดที่ยังไม่ส่ง
void queuePop();                      // ลบรายการที่ peek ล่าสุด
uint32_t queueBytes();
