// แอดมินตั้งรหัสผ่านใหม่ให้ผู้ใช้ (สวนที่เพิ่มไว้ยังอยู่ครบ)
// วิธีใช้: npm run reset-password -- ชื่อผู้ใช้
import { createInterface } from "node:readline/promises";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const DOMAIN = "durian.invalid"; // ต้องตรงกับ lib/client.ts
const username = (process.argv[2] ?? "").trim().toLowerCase();
const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: key } = process.env;

function fail(message) { console.error(message); process.exit(1); }
if (!username) fail("ระบุชื่อผู้ใช้ เช่น  npm run reset-password -- somchai");
if (!projectId || !clientEmail || !key) fail("ไม่พบค่า Firebase ใน .env.local");

const auth = getAuth(initializeApp({ credential: cert({ projectId, clientEmail, privateKey: key.replace(/\\n/g, "\n") }) }));
try {
  const user = await auth.getUserByEmail(`${username}@${DOMAIN}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const password = await rl.question(`รหัสผ่านใหม่ของ ${username} (อย่างน้อย 6 ตัว): `);
  rl.close();
  if (password.length < 6) fail("รหัสผ่านสั้นเกินไป");
  await auth.updateUser(user.uid, { password });
  await auth.revokeRefreshTokens(user.uid); // ให้เครื่องที่ Login ค้างไว้ต้องเข้าใหม่
  console.log("ตั้งรหัสผ่านใหม่แล้ว");
} catch (e) {
  fail(e.code === "auth/user-not-found" ? "ไม่พบผู้ใช้นี้" : e.message);
}
