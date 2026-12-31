import { isAdmin } from "@/lib/server/firebase";
import { handle } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ให้หน้าเว็บรู้ว่าจะแสดงลิงก์แอดมินไหม (ไม่ใช่แอดมินก็ตอบ false ไม่ใช่ error) */
export async function GET(req: Request) {
  return handle(async () => ({ admin: (await isAdmin(req)).admin }));
}
