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

/** ตรวจ ID token ของผู้ใช้ที่ Login อยู่ แล้วคืนค่า uid */
export async function requireUser(req: Request): Promise<string> {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  const auth = getAuth(app());
  if (token) {
    // true = ตรวจด้วยว่าบัญชีถูกระงับ ถูกลบ หรือถูกตั้งรหัสใหม่แล้วหรือยัง
    try { return (await auth.verifyIdToken(token, true)).uid; } catch (e) {
      if (!String((e as { code?: string }).code).startsWith("auth/")) throw e;
    }
  }
  throw new HttpError(401, "กรุณาเข้าสู่ระบบใหม่");
}

/** สวนของผู้ใช้แต่ละคน: users/{uid}/farms/{farmId} */
export const farmsOf = (uid: string) => getFirestore(app()).collection("users").doc(uid).collection("farms");
export const db = () => getFirestore(app());
