import "server-only";
import { NextResponse } from "next/server";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** ครอบ route handler: แปลง error เป็น JSON { error, code } */
export async function handle(fn: () => Promise<unknown>) {
  try {
    return NextResponse.json(await fn(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    // รายละเอียดอยู่ใน log ของเซิร์ฟเวอร์เท่านั้น ไม่ส่งให้เบราว์เซอร์
    console.error(e);
    return NextResponse.json({ error: "ทำรายการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" }, { status: 502 });
  }
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") throw new HttpError(400, "รูปแบบคำขอไม่ถูกต้อง");
  return b as Record<string, unknown>;
}
