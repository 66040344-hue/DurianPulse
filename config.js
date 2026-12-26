/* ใส่ค่าโปรเจกต์ Firebase ของคุณ ถ้าเว้นว่าง หน้าเว็บจะแสดงข้อมูลจำลอง
   สองค่านี้ไม่ใช่รหัสลับ (ความปลอดภัยอยู่ที่ database.rules.json)
   ห้ามใส่อีเมลหรือรหัสผ่านในไฟล์นี้ ให้กรอกในหน้าเข้าสู่ระบบ */
window.WL_CONFIG = {
  apiKey: 'AIzaSyDhuFM0dEeWmGxB3t_oWlJCohJs7z0QYQQ',       // เหมือน FIREBASE_API_KEY ใน secrets.h
  databaseURL: 'https://agritech-station-default-rtdb.asia-southeast1.firebasedatabase.app',  // เหมือน FIREBASE_DB_URL (ไม่มี / ท้าย)
  deviceId: 'Station01',
};