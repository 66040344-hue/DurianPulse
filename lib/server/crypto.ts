import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { HttpError } from "./http";

/** เข้ารหัสรหัสผ่าน Smart Farm ก่อนเก็บลงฐานข้อมูล (AES-256-GCM) */
function key() {
  const k = Buffer.from(process.env.SFI_SECRET_KEY ?? "", "base64");
  if (k.length !== 32) throw new HttpError(500, "เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า SFI_SECRET_KEY (ดู .env.example)");
  return k;
}

/** context ผูกข้อความเข้ารหัสไว้กับเจ้าของ: คัดลอกไปใส่ผู้ใช้หรือบัญชีอื่นจะถอดไม่ได้ */
export function encrypt(text: string, context: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

/** คืนค่า null เมื่อถอดรหัสไม่ได้ (เช่น เปลี่ยน SFI_SECRET_KEY) */
export function decrypt(secret: string, context: string): string | null {
  const k = key();
  try {
    const [iv, tag, data] = secret.split(".").map((s) => Buffer.from(s, "base64"));
    const d = createDecipheriv("aes-256-gcm", k, iv, { authTagLength: 16 });
    d.setAAD(Buffer.from(context));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch { return null; }
}
