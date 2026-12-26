#!/usr/bin/env node
/* เครื่องมือสร้างไฟล์อัปเดตเฟิร์มแวร์ทางอากาศ (OTA) ของ Weather Leaf
 *
 *   node tools/ota-pack.js init
 *       สร้าง OTA_KEY สุ่มใส่ firmware/WeatherLeaf/secrets.h (ถ้ายังไม่มี) ไม่พิมพ์คีย์ออกหน้าจอ
 *
 *   node tools/ota-pack.js pack <WeatherLeaf.ino.bin> <เวอร์ชัน> [--url-base https://โดเมน/fw] [--out โฟลเดอร์]
 *       เข้ารหัส + เซ็น (AES-256-CTR + HMAC-SHA256) ได้ไฟล์ WeatherLeaf-<เวอร์ชัน>.enc
 *       แล้วพิมพ์ JSON ที่ต้องวางที่ devices/<DEVICE_ID>/config/ota
 *
 * ไฟล์ .bin ต้องเป็นไฟล์ "เฉพาะโปรแกรม" (WeatherLeaf.ino.bin) ไม่ใช่ .merged.bin / .bootloader.bin
 * ได้จาก Arduino IDE: Sketch > Export Compiled Binary (อยู่ในโฟลเดอร์ build/ ข้างสเก็ตช์)
 *
 * รูปแบบไฟล์ .enc (ต้องตรงกับ firmware/WeatherLeaf/ota.cpp):
 *   "WLF1" | IV 16 ไบต์ | AES-256-CTR(เฟิร์มแวร์) | HMAC-SHA256 ของทั้งหมดก่อนหน้า 32 ไบต์
 *   คีย์เข้ารหัส = SHA256("enc:" + OTA_KEY)   คีย์ลายเซ็น = SHA256("mac:" + OTA_KEY)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const FW_DIR = path.join(ROOT, 'firmware', 'WeatherLeaf');
const SECRETS = path.join(FW_DIR, 'secrets.h');

const die = msg => { console.error('ผิดพลาด: ' + msg); process.exit(1); };
const sha256 = s => crypto.createHash('sha256').update(s).digest();

function readDefine(file, name) {
  if (!fs.existsSync(file)) return null;
  const m = fs.readFileSync(file, 'utf8').match(new RegExp('^[ \\t]*#define[ \\t]+' + name + '[ \\t]+"([^"]*)"', 'm'));
  return m ? m[1] : null;
}

function init() {
  if (!fs.existsSync(SECRETS)) die('ไม่พบ ' + SECRETS);
  let text = fs.readFileSync(SECRETS, 'utf8');
  const cur = readDefine(SECRETS, 'OTA_KEY');
  if (cur && cur.length >= 16) {
    console.log('มี OTA_KEY ใน secrets.h อยู่แล้ว (ความยาว ' + cur.length + ') ไม่เปลี่ยนแปลง');
    console.log('คำเตือน: ห้ามเปลี่ยนคีย์หลังติดตั้งเครื่องในสวน เครื่องที่ใช้คีย์เดิมจะรับอัปเดตไม่ได้ ต้องเสียบสายอัปโหลดใหม่');
    return;
  }
  const key = crypto.randomBytes(32).toString('base64');
  const line = '#define OTA_KEY "' + key + '"   // คีย์เข้ารหัส+เซ็นไฟล์อัปเดต OTA ห้ามเปลี่ยนหลังติดตั้งเครื่อง จดสำรองไว้';
  if (/^[ \t]*#define[ \t]+OTA_KEY\b.*$/m.test(text)) text = text.replace(/^[ \t]*#define[ \t]+OTA_KEY\b.*$/m, line);
  else text = text.replace(/\s*$/, '\n') + '\n' + line + '\n';
  fs.writeFileSync(SECRETS, text);
  console.log('สร้าง OTA_KEY ใหม่ใส่ใน firmware/WeatherLeaf/secrets.h แล้ว (ไม่แสดงคีย์ที่นี่)');
  console.log('ขั้นต่อไป: อัปโหลดเฟิร์มแวร์ผ่านสาย USB ให้เครื่องรู้จักคีย์นี้ และจดสำรองคีย์ไว้ที่ปลอดภัย');
}

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) opt[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  return { pos, opt };
}

function maxAppSize() {
  const csv = path.join(FW_DIR, 'partitions.csv');
  if (fs.existsSync(csv)) {
    const m = fs.readFileSync(csv, 'utf8').match(/^\s*app0\s*,[^,]*,[^,]*,\s*\S+\s*,\s*(0x[0-9a-fA-F]+|\d+)/m);
    if (m) return Number(m[1]);
  }
  return 0x1A0000;
}

function pack(binPath, version, opt) {
  if (!binPath || !version) die('ใช้: node tools/ota-pack.js pack <WeatherLeaf.ino.bin> <เวอร์ชัน>');
  if (!/^[0-9A-Za-z._-]+$/.test(version)) die('เวอร์ชันใช้ได้เฉพาะตัวอักษร ตัวเลข . _ -');
  if (!fs.existsSync(binPath)) die('ไม่พบไฟล์ ' + binPath);
  const key = readDefine(SECRETS, 'OTA_KEY');
  if (!key || key.length < 16) die('ยังไม่มี OTA_KEY ใน secrets.h รัน: node tools/ota-pack.js init');

  const bin = fs.readFileSync(binPath);
  if (/\.(merged|bootloader|partitions)\.bin$/i.test(binPath)) die('ต้องใช้ไฟล์ WeatherLeaf.ino.bin (เฉพาะโปรแกรม) ไม่ใช่ ' + path.basename(binPath));
  if (bin[0] !== 0xE9) die('ไฟล์นี้ไม่ใช่อิมเมจของ ESP32 (ไบต์แรกต้องเป็น 0xE9)');
  if (bin.readUInt32LE(32) !== 0xABCD5432) die('ไม่ใช่ไฟล์โปรแกรมของ Arduino (ไม่พบ app descriptor) อาจเป็นไฟล์รวมบูตโหลดเดอร์ ให้ใช้ WeatherLeaf.ino.bin');
  const max = maxAppSize();
  if (bin.length > max) die('ไฟล์ใหญ่ ' + bin.length + ' ไบต์ เกินพื้นที่โปรแกรม ' + max + ' ไบต์');
  // กันตั้งเวอร์ชันผิด: ถ้าเวอร์ชันในไฟล์ไม่ตรงกับที่ระบุ เครื่องจะอัปเดตซ้ำวนไปจนครบจำนวนครั้ง
  if (bin.indexOf('Weather Leaf ' + version + ' ') < 0) {
    die('ในไฟล์ .bin ไม่มีข้อความ "Weather Leaf ' + version + '" แปลว่า FW_VERSION ใน config.h ไม่ตรงกับเวอร์ชันที่ระบุ ' +
        'ให้แก้ให้ตรงแล้วคอมไพล์ใหม่');
  }

  const aesKey = sha256('enc:' + key), macKey = sha256('mac:' + key);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-ctr', aesKey, iv);
  const head = Buffer.concat([Buffer.from('WLF1', 'ascii'), iv]);
  const body = Buffer.concat([cipher.update(bin), cipher.final()]);
  const tag = crypto.createHmac('sha256', macKey).update(head).update(body).digest();
  const out = Buffer.concat([head, body, tag]);

  // ตรวจย้อนกลับ: ถอดรหัสไฟล์ที่เพิ่งสร้างแล้วต้องได้ไฟล์เดิมทุกไบต์
  const chk = out.subarray(0, out.length - 32);
  const tag2 = crypto.createHmac('sha256', macKey).update(chk).digest();
  if (!crypto.timingSafeEqual(tag2, out.subarray(out.length - 32))) die('ตรวจ HMAC ย้อนกลับไม่ผ่าน');
  const dec = crypto.createDecipheriv('aes-256-ctr', aesKey, out.subarray(4, 20));
  const back = Buffer.concat([dec.update(out.subarray(20, out.length - 32)), dec.final()]);
  if (!back.equals(bin)) die('ถอดรหัสย้อนกลับแล้วไม่ตรงกับไฟล์เดิม');

  const outDir = path.resolve(opt.out || path.join(ROOT, 'dashboard', 'fw'));
  fs.mkdirSync(outDir, { recursive: true });
  const name = 'WeatherLeaf-' + version + '.enc';
  fs.writeFileSync(path.join(outDir, name), out);

  const deviceId = readDefine(path.join(FW_DIR, 'config.h'), 'DEVICE_ID') || 'Station01';
  const base = (opt['url-base'] || '').replace(/\/+$/, '');
  const url = base ? base + '/' + name : 'https://<โดเมนของคุณ>/fw/' + name;
  const offer = { v: version, url, n: 1 };

  console.log('สร้างไฟล์อัปเดตแล้ว: ' + path.join(outDir, name));
  console.log('  เฟิร์มแวร์ ' + bin.length + ' ไบต์ -> ไฟล์ .enc ' + out.length + ' ไบต์ (ตรวจถอดรหัสย้อนกลับผ่าน)');
  console.log('  sha256 ของเฟิร์มแวร์: ' + crypto.createHash('sha256').update(bin).digest('hex').slice(0, 16) + '...');
  console.log('');
  console.log('ขั้นต่อไป');
  console.log('  1) นำไฟล์ .enc ขึ้นเว็บ (https เท่านั้น และ URL ต้องเปิดไฟล์ได้ตรง ๆ ไม่มีการเปลี่ยนเส้นทาง)');
  console.log('     ถ้าใช้ Firebase Hosting: firebase deploy --only hosting  (ไฟล์อยู่ใน dashboard/fw/)');
  if (!base) console.log('     ยังไม่ได้ระบุ --url-base ให้แทน <โดเมนของคุณ> ด้วยโดเมนจริง เช่น https://<project-id>.web.app');
  console.log('  2) ตรวจว่าเปิด URL แล้วดาวน์โหลดได้: ขนาดต้องเท่ากับ ' + out.length + ' ไบต์');
  console.log('  3) Firebase Console > Realtime Database > วางที่ devices/' + deviceId + '/config/ota :');
  console.log('');
  console.log('     ' + JSON.stringify(offer));
  console.log('');
  console.log('  เครื่องจะเริ่มอัปเดตภายใน 5 นาที ดูผลที่หน้าอุปกรณ์ (เฟิร์มแวร์ และ ผลอัปเดตล่าสุด)');
  console.log('  ถ้าต้องให้เครื่องลองใหม่ด้วยรุ่นเดิม (เช่นแก้ URL) ให้เพิ่มค่า n');
}

const cmd = process.argv[2];
const { pos, opt } = parseArgs(process.argv.slice(3));
if (cmd === 'init') init();
else if (cmd === 'pack') pack(pos[0], pos[1], opt);
else {
  console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n\/\*/, '').trim());
  process.exit(cmd ? 1 : 0);
}
