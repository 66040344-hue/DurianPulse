#!/usr/bin/env node
/* ตรวจความพร้อมของโปรเจกต์ก่อนไปสวน (เฉพาะสิ่งที่ตรวจจากไฟล์ได้)
 *   node tools/preflight.js
 * ไม่พิมพ์รหัสผ่านหรือคีย์ใด ๆ  คืนค่า exit code 1 ถ้ามีข้อ FAIL
 * ส่วนที่ต้องใช้มือและตาตรวจ (ฮาร์ดแวร์, หน้างาน) อยู่ใน CHECKLIST_FIELD.html
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const P = (...a) => path.join(ROOT, ...a);
const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);

const results = [];
const add = (level, id, text, hint = '') => results.push({ level, id, text, hint });
const pass = (id, t) => add('PASS', id, t);
const warn = (id, t, h) => add('WARN', id, t, h);
const fail = (id, t, h) => add('FAIL', id, t, h);

const def = (text, name) => {
  const m = text && text.match(new RegExp('^[ \\t]*#define[ \\t]+' + name + '[ \\t]+"([^"]*)"', 'm'));
  return m ? m[1] : null;
};
const jsVal = (text, key) => {
  const m = text && text.match(new RegExp(key + '\\s*:\\s*[\'"]([^\'"]*)[\'"]'));
  return m ? m[1] : null;
};

/* ---------- secrets.h ---------- */
const secrets = read(P('firmware', 'WeatherLeaf', 'secrets.h'));
const config = read(P('firmware', 'WeatherLeaf', 'config.h'));
if (!secrets) {
  fail('secrets', 'ไม่พบ firmware/WeatherLeaf/secrets.h');
} else {
  const need = ['FIREBASE_API_KEY', 'FIREBASE_DB_URL', 'FIREBASE_EMAIL', 'FIREBASE_PASSWORD'];
  const empty = need.filter(n => !(def(secrets, n) || '').trim());
  if (empty.length) fail('secrets', 'secrets.h ยังไม่ได้ใส่: ' + empty.join(', '), 'Firebase Console > Project settings และ Authentication');
  else pass('secrets', 'secrets.h ใส่ค่า Firebase ครบ 4 ค่า');

  const url = def(secrets, 'FIREBASE_DB_URL') || '';
  if (url && (!/^https:\/\/.+\.firebasedatabase\.app$/.test(url) && !/^https:\/\/.+\.firebaseio\.com$/.test(url)))
    warn('dburl', 'FIREBASE_DB_URL รูปแบบไม่ปกติ (ต้องเป็น https://...firebasedatabase.app ไม่มี / ท้าย)', url.replace(/^(https:\/\/[^.]{0,4}).*/, '$1...'));

  const ap = def(secrets, 'SETUP_AP_PASSWORD') || '';
  if (ap.length < 8) fail('ap', 'SETUP_AP_PASSWORD สั้นกว่า 8 ตัว (หน้าตั้งค่า Wi-Fi จะเปิดไม่ได้)');
  else pass('ap', 'รหัสหน้าตั้งค่า Wi-Fi (SETUP_AP_PASSWORD) ยาวพอ');

  const ota = def(secrets, 'OTA_KEY') || '';
  if (ota.length < 16) fail('otakey', 'ยังไม่มี OTA_KEY ใน secrets.h', 'รัน: node tools/ota-pack.js init  แล้วอัปโหลดเฟิร์มแวร์ผ่านสาย');
  else pass('otakey', 'มี OTA_KEY (' + ota.length + ' ตัวอักษร) อย่าลืมจดสำรอง');
}

/* ---------- gitignore ---------- */
const ign = read(P('.gitignore')) || '';
if (/secrets\.h/.test(ign)) pass('gitignore', '.gitignore กัน secrets.h แล้ว');
else fail('gitignore', '.gitignore ไม่กัน secrets.h รหัสผ่านอาจหลุดขึ้น GitHub');

/* ---------- config.h ---------- */
if (config) {
  const ver = def(config, 'FW_VERSION') || '?';
  pass('fw', 'FW_VERSION = ' + ver + ' (ต้องตรงกับที่คอมไพล์และจดไว้ว่าลงเครื่องรุ่นไหน)');
  const stall = (config.match(/STALL_REBOOT_S\s*=\s*([^;]+);/) || [])[1];
  if (stall && /^\s*2\s*\*\s*3600\s*$/.test(stall)) pass('stall', 'STALL_REBOOT_S = 2 ชม. (ไม่ใช่ค่าทดสอบ)');
  else fail('stall', 'STALL_REBOOT_S = ' + (stall || '?').trim() + ' ไม่ใช่ 2 * 3600 ลืมคืนค่าหลังทดสอบหรือเปล่า');
  const dev = def(config, 'DEVICE_ID');
  if (!dev) fail('device', 'ไม่พบ DEVICE_ID ใน config.h');
  else pass('device', 'DEVICE_ID = ' + dev);

  const cfgDash = read(P('dashboard', 'config.js'));
  const cfgUp = read(P('upload', 'public', 'weatherleaf', 'config.js'));
  for (const [name, txt] of [['dashboard/config.js', cfgDash], ['upload/.../config.js', cfgUp]]) {
    if (!txt) { warn('devid-' + name, 'ไม่พบ ' + name); continue; }
    const id = jsVal(txt, 'deviceId');
    if (id === dev) pass('devid-' + name, name + ' deviceId ตรงกับ DEVICE_ID');
    else fail('devid-' + name, name + ' deviceId = "' + id + '" ไม่ตรงกับ DEVICE_ID "' + dev + '" Dashboard จะอ่านผิดที่');
  }

  // ค่าที่ต้องวัดจริง: ถ้ายังเป็นค่าตั้งต้น เตือนให้ยืนยัน
  const rf = (config.match(/R_FIXED\s*=\s*([\d.]+)f/) || [])[1];
  const sup = (config.match(/NTC_SUPPLY_MV\s*=\s*([\d.]+)f/) || [])[1];
  if (rf === '4700.0' && sup === '3300.0')
    warn('calib', 'R_FIXED=4700 และ NTC_SUPPLY_MV=3300 ยังเป็นค่าตั้งต้น', 'วัดตัวต้านทานและแรงดันขา 32 ด้วยมัลติมิเตอร์ ถ้าวัดแล้วได้ค่านี้พอดีก็ไม่ต้องแก้');
  else pass('calib', 'R_FIXED / NTC_SUPPLY_MV ถูกปรับจากค่าตั้งต้นแล้ว (' + rf + ' Ω, ' + sup + ' mV)');

  // Dashboard config <-> secrets
  if (cfgDash && secrets) {
    const a = jsVal(cfgDash, 'apiKey'), u = jsVal(cfgDash, 'databaseURL');
    if (!a || !u) warn('dashcfg', 'dashboard/config.js ยังไม่ใส่ apiKey/databaseURL (จะแสดงข้อมูลจำลอง)');
    else if (a !== def(secrets, 'FIREBASE_API_KEY') || u !== def(secrets, 'FIREBASE_DB_URL'))
      fail('dashcfg', 'apiKey/databaseURL ใน dashboard/config.js ไม่ตรงกับ secrets.h');
    else pass('dashcfg', 'dashboard/config.js ตรงกับ secrets.h (apiKey, databaseURL)');
  }
  if (cfgUp) {
    const a = jsVal(cfgUp, 'apiKey'), u = jsVal(cfgUp, 'databaseURL');
    if (!a || !u) warn('upcfg', 'upload/public/weatherleaf/config.js ยังว่าง ถ้าจะใช้โฟลเดอร์นี้ขึ้นเว็บ ต้องใส่ apiKey และ databaseURL');
    else pass('upcfg', 'upload/.../config.js ใส่ apiKey/databaseURL แล้ว');
  }
}

/* ---------- database rules ---------- */
const rules = read(P('firmware', 'database.rules.json'));
if (!rules) fail('rules', 'ไม่พบ firmware/database.rules.json');
else {
  const n = (rules.match(/DEVICE_UID|OWNER_UID/g) || []).length;
  if (n) fail('rules', 'database.rules.json ยังมี DEVICE_UID/OWNER_UID เหลือ ' + n + ' จุด', 'แทนด้วย User UID จริงจาก Authentication แล้ว Publish (ถ้า firebase deploy ทั้งโปรเจกต์ไฟล์นี้จะเขียนทับกฎจริง)');
  else pass('rules', 'database.rules.json ไม่มี placeholder เหลือ (ยังต้องยืนยันใน Console ว่า Publish แล้ว)');
}

/* ---------- dashboard vs upload ---------- */
const dDir = P('dashboard'), uDir = P('upload', 'public', 'weatherleaf');
if (fs.existsSync(dDir) && fs.existsSync(uDir)) {
  const h = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const diff = fs.readdirSync(dDir).filter(f => fs.statSync(path.join(dDir, f)).isFile() && f !== 'config.js')
    .filter(f => !fs.existsSync(path.join(uDir, f)) || h(path.join(dDir, f)) !== h(path.join(uDir, f)));
  if (diff.length) warn('sync', 'upload/ ไม่ตรงกับ dashboard/: ' + diff.join(', '), 'คัดลอกไฟล์เหล่านี้ไปทับ ถ้าจะใช้ upload/ ขึ้นเว็บ');
  else pass('sync', 'upload/ ตรงกับ dashboard/ (ยกเว้น config.js)');
}
const fb = read(P('firebase.json'));
if (fb && /"public"\s*:\s*"dashboard"/.test(fb)) pass('hosting', 'firebase.json ชี้ Hosting ไปที่ dashboard/');
else warn('hosting', 'firebase.json ไม่ได้ชี้ Hosting ไปที่ dashboard/');

/* ---------- ไฟล์อัปเดต OTA ที่ค้างอยู่ใน dashboard/fw ---------- */
const fwDir = P('dashboard', 'fw');
if (fs.existsSync(fwDir)) {
  const files = fs.readdirSync(fwDir).filter(f => f.endsWith('.enc'));
  if (files.length) pass('fwdir', 'มีไฟล์อัปเดต OTA ใน dashboard/fw: ' + files.join(', '));
}

/* ---------- แสดงผล ---------- */
const color = { PASS: '\x1b[32m', WARN: '\x1b[33m', FAIL: '\x1b[31m' };
const rst = '\x1b[0m';
const useColor = process.stdout.isTTY;
for (const r of results) {
  const tag = useColor ? color[r.level] + r.level + rst : r.level;
  console.log(`[${tag}] ${r.text}`);
  if (r.hint && r.level !== 'PASS') console.log('       -> ' + r.hint);
}
const c = l => results.filter(r => r.level === l).length;
console.log(`\nสรุป: ผ่าน ${c('PASS')}  เตือน ${c('WARN')}  ไม่ผ่าน ${c('FAIL')}`);
console.log('หมายเหตุ: นี่ตรวจได้แค่ไฟล์ในเครื่อง ยังต้องเช็คฮาร์ดแวร์และหน้างานในเช็คลิสต์ (CHECKLIST_FIELD.html)');
process.exit(c('FAIL') ? 1 : 0);
