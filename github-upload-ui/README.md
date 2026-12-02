# DurianPulse

เว็บแอปดึงข้อมูลสถานีอากาศจาก smart-farm-iot.com (หรือนำเข้าไฟล์ .xlsx / .csv ที่ export มา)
แสดงกราฟ วิเคราะห์ตามระยะต้นทุเรียน (ภาคตะวันออก) และส่งออกรายงาน A4 เป็น PDF / PNG

ผู้ใช้สมัครและ Login ด้วยชื่อผู้ใช้กับรหัสผ่าน แล้วเพิ่มสวน (1 สวน = 1 สถานี) ด้วยบัญชี Smart Farm IoT ครั้งเดียว
รายการสวนเก็บไว้กับบัญชีผู้ใช้ จึงเห็นเหมือนกันทุกเครื่อง

## ตั้งค่า Firebase (ทำครั้งเดียว)
1. สร้างโปรเจกต์ที่ [Firebase Console](https://console.firebase.google.com/)
2. Authentication → Sign-in method → เปิด **Email/Password**
3. Firestore Database → Create database → ภูมิภาค `asia-southeast1`
4. Firestore → Rules → วางเนื้อหาจากไฟล์ `firestore.rules` แล้วกด Publish
5. Project settings → General → เพิ่ม Web app และ Service accounts → Generate new private key
6. คัดลอก `.env.example` เป็น `.env.local` แล้วใส่ค่าให้ครบ

## Deploy บน Vercel

ก่อน Deploy ให้ใส่ตัวแปรทั้งหมดตาม `.env.example` ที่ Project Settings → Environment Variables
(ค่าที่ขึ้นต้นด้วย `NEXT_PUBLIC_` ถูกฝังตอน build ถ้าแก้ต้อง Deploy ใหม่)

**วิธีที่ 1: ผ่าน GitHub (แนะนำ)**
1. สร้าง repository ใหม่บน GitHub แล้วอัปโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้
2. ไปที่ vercel.com → Add New → Project → Import repository นั้น
3. Framework จะตรวจเจอเป็น Next.js เอง ใส่ Environment Variables แล้วกด Deploy

**วิธีที่ 2: Vercel CLI**
```bash
npm i -g vercel
cd durian-weather-dashboard
vercel        # ครั้งแรกจะถามชื่อโปรเจกต์
vercel --prod
```

## รันในเครื่อง
```bash
npm install
npm run dev      # เปิด http://localhost:3000
```

## โครงสร้าง
| ไฟล์ | หน้าที่ |
|---|---|
| `app/api/sfi/route.ts` | ตรวจบัญชี Smart Farm ตอนเพิ่มสวน และดึงข้อมูลอากาศกับ tensiometer ของสวนที่เพิ่มไว้ |
| `app/api/farms/` | เพิ่ม ลบ แสดงรายการสวน และอัปเดตรหัสผ่าน Smart Farm |
| `lib/server/` | ตรวจการ Login (Firebase Admin), เข้ารหัสรหัสผ่าน (AES-256-GCM), เรียก smart-farm-iot |
| `lib/client.ts` | Login / สมัครสมาชิก และเรียก API จากเบราว์เซอร์ |
| `components/AuthForm.tsx`, `components/Farms.tsx` | หน้า Login และหน้าจัดการสวน |
| `lib/parse.ts` | อ่านข้อมูลจาก API / .xlsx / .csv, ลบเวลาซ้ำ, คำนวณ VPD ใบ (Tleaf = Tair − 1.5°C) |
| `lib/analyze.ts` | สรุปรายวัน รายชั่วโมง รายสัปดาห์, ETo (FAO-56), วันแล้งสะสม |
| `lib/rules.ts` | เกณฑ์และคำแนะนำตามระยะต้นทุเรียน (เพิ่มภาคอื่นได้ที่ `REGIONS`) |
| `components/Report.tsx` | รายงาน 4 หน้า ใช้ทั้งบนเว็บและตอน export |
| `lib/export.ts` | ส่งออก PDF (jsPDF) และ PNG (html-to-image, หลายหน้าเป็น .zip) |
| `app/api/forecast/route.ts` | ตัวกลางเรียกพยากรณ์จาก Open-Meteo (ปัดพิกัดเหลือ 2 ตำแหน่ง) |
| `lib/forecast.ts` | ปรับพยากรณ์ด้วยข้อมูลสถานี และทดสอบความแม่นยำย้อนหลัง (เกณฑ์ผ่านอยู่ที่ `LIMITS`) |
| `lib/advice.ts` | คำแนะนำพรุ่งนี้และ 7 วัน |
| `components/Forecast.tsx` | แท็บ "การพยากรณ์" |

พยากรณ์อากาศ: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) แบบฟรีใช้ได้เฉพาะงานที่ไม่ใช่เชิงพาณิชย์

## หมายเหตุ
- ดึงข้อมูลเป็นช่วงละ 10 วันอัตโนมัติ เลือกช่วงยาวได้ (ข้อมูลทุก 10 นาที ~4,300 แถว/เดือน)
- รหัสผ่านของเว็บจัดการโดย Firebase Authentication ส่วนรหัสผ่าน Smart Farm เก็บแบบเข้ารหัสใน Firestore และไม่ส่งกลับไปที่เบราว์เซอร์
- Firebase ต้องใช้อีเมล ระบบจึงแปลงชื่อผู้ใช้เป็น `ชื่อผู้ใช้@durian.invalid` ภายใน
- ผู้ใช้ลืมรหัสผ่าน: แอดมินรัน `npm run reset-password -- ชื่อผู้ใช้`
- ข้อมูลสถานี (พิกัด จำนวน tensiometer) บันทึกตอนเพิ่มสวน ถ้ามีการเปลี่ยนที่ Smart Farm ให้เพิ่มสถานีเดิมซ้ำเพื่ออัปเดต
- ตัวแปร `SFI_BASE_URL` (ไม่บังคับ) ใช้เปลี่ยนที่อยู่ API ของ smart-farm-iot
