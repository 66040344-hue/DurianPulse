import "server-only";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { HttpError } from "./http";

function app() {
  if (getApps().length) return getApps()[0];
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  // ใน env จะเก็บการขึ้นบรรทัดใหม่เป็นตัวอักษร \n
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) throw new HttpError(500, "เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Firebase (ดู .env.example)");
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}

/** ตรวจ ID token ของผู้ใช้ที่ Login อยู่ แล้วคืนค่า token ที่ถอดแล้ว */
async function verified(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  const auth = getAuth(app());
  if (token) {
    // true = ตรวจด้วยว่าบัญชีถูกระงับ ถูกลบ หรือถูกตั้งรหัสใหม่แล้วหรือยัง
    try { return await auth.verifyIdToken(token, true); } catch (e) {
      if (!String((e as { code?: string }).code).startsWith("auth/")) throw e;
    }
  }
  throw new HttpError(401, "กรุณาเข้าสู่ระบบใหม่");
}

export async function requireUser(req: Request): Promise<string> {
  return (await verified(req)).uid;
}

/** รายชื่อแอดมินมาจาก ADMIN_USERNAMES ใน env (คั่นด้วยจุลภาค) ไม่เก็บในฐานข้อมูล ผู้ใช้จึงยกสิทธิ์ให้ตัวเองไม่ได้ */
const admins = () => new Set((process.env.ADMIN_USERNAMES ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
const ADMIN_DOMAIN = "@durian.invalid"; // ต้องตรงกับ lib/client.ts
export async function isAdmin(req: Request): Promise<{ uid: string; admin: boolean }> {
  const t = await verified(req);
  const email = (t.email ?? "").toLowerCase();
  return { uid: t.uid, admin: email.endsWith(ADMIN_DOMAIN) && admins().has(email.slice(0, -ADMIN_DOMAIN.length)) };
}
export async function requireAdmin(req: Request): Promise<string> {
  const { uid, admin } = await isAdmin(req);
  if (!admin) throw new HttpError(403, "ไม่มีสิทธิ์เข้าถึงหน้านี้");
  return uid;
}

export const authAdmin = () => getAuth(app());

/** สวนของผู้ใช้แต่ละคน: users/{uid}/farms/{farmId} */
export const farmsOf = (uid: string) => getFirestore(app()).collection("users").doc(uid).collection("farms");
export const db = () => getFirestore(app());
