// เวลา: ใช้ DS3231 ถ้ามี และปรับให้ตรงด้วยเวลาจากอินเทอร์เน็ต (เก็บเป็น UTC)
#pragma once
#include <Arduino.h>

void timeBegin();
void timeLoop();
bool timeValid();
uint32_t timeNow();                  // epoch วินาที
uint32_t uptimeS();                  // วินาทีตั้งแต่เปิดเครื่อง (ไม่วนรอบ)
