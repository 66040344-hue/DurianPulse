// อ่านเซนเซอร์ทั้งหมด ค่าที่อ่านไม่ได้เป็น NAN (ไม่ใช่ 0)
#pragma once
#include <Arduino.h>
#include "config.h"

// ลำดับค่าใน Reading.v : 0-8 คือ NTC แล้วตามด้วยค่าด้านล่าง
enum Field { F_T_AIR = NTC_COUNT, F_RH, F_VPD, F_T_SOIL, F_LUX, F_VBAT, FIELD_COUNT };

struct Reading {
  float v[FIELD_COUNT];
};

const char* fieldName(int i);   // ชื่อคอลัมน์ที่ใช้ใน Firebase
void sensorsBegin();
Reading sensorsRead();
