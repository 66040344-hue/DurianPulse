"use client";
import { getApps, initializeApp } from "firebase/app";
import { createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
export const configured = Object.values(config).every(Boolean);

export const auth = () => getAuth(getApps()[0] ?? initializeApp(config));

/**
 * Firebase ต้องใช้อีเมล จึงแปลง username เป็นอีเมลภายใน
 * โดเมน .invalid ไม่มีอยู่จริงแน่นอน จึงไม่มีใครรับอีเมลรีเซ็ตรหัสของผู้ใช้ได้
 * (ถ้าเปลี่ยนค่านี้ ต้องเปลี่ยนใน scripts/reset-password.mjs ด้วย และบัญชีเดิมจะเข้าไม่ได้)
 */
const DOMAIN = "durian.invalid";
export const USERNAME = /^[a-z0-9._-]{3,30}$/;
export const cleanUsername = (s: string) => s.trim().toLowerCase();
export const usernameOf = (u: User) => u.email?.split("@")[0] ?? "";
const email = (username: string) => {
  const u = cleanUsername(username);
  if (!USERNAME.test(u) || u.startsWith(".") || u.endsWith(".") || u.includes("..")) throw new Error("ชื่อผู้ใช้ต้องยาว 3–30 ตัว ใช้ได้เฉพาะ a-z, 0-9, จุด, ขีด และขีดล่าง (จุดห้ามอยู่หน้า ท้าย หรือติดกัน)");
  return `${u}@${DOMAIN}`;
};

const AUTH_ERRORS: Record<string, string> = {
  "auth/email-already-in-use": "ชื่อผู้ใช้นี้มีคนใช้แล้ว",
  "auth/invalid-credential": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/user-not-found": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/wrong-password": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/user-disabled": "บัญชีนี้ถูกระงับ กรุณาติดต่อแอดมิน",
  "auth/weak-password": "รหัสผ่านสั้นเกินไป ต้องมีอย่างน้อย 6 ตัว",
  "auth/password-does-not-meet-requirements": "รหัสผ่านไม่ตรงตามเงื่อนไขที่กำหนด",
  "auth/too-many-requests": "ลองผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
  "auth/network-request-failed": "เชื่อมต่ออินเทอร์เน็ตไม่ได้",
  "auth/operation-not-allowed": "ยังไม่ได้เปิด Email/Password ใน Firebase Authentication",
};

async function friendly(p: () => Promise<unknown>) {
  try { await p(); } catch (e) {
    const code = (e as { code?: string }).code;
    throw new Error((code && AUTH_ERRORS[code]) || (e as Error).message);
  }
}
export const login = (username: string, password: string) => friendly(() => signInWithEmailAndPassword(auth(), email(username), password));
export const register = (username: string, password: string) => friendly(() => createUserWithEmailAndPassword(auth(), email(username), password));
export const logout = () => signOut(auth());

export class ApiError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

/** เรียก API ของเว็บ พร้อมแนบ ID token ของผู้ใช้ */
export async function api<T = any>(url: string, method: "GET" | "POST" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> {
  const token = await auth().currentUser?.getIdToken();
  const r = await fetch(url, {
    method, cache: "no-store",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({ error: `เซิร์ฟเวอร์ตอบกลับ ${r.status}` }));
  if (!r.ok || j.error) throw new ApiError(j.error || `เกิดข้อผิดพลาด ${r.status}`, j.code);
  return j as T;
}
