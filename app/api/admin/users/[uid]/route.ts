import { authAdmin, db, farmsOf, requireAdmin } from "@/lib/server/firebase";
import { handle, HttpError, readBody } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ uid: string }> };

/** ตรวจว่าเป็นแอดมิน และไม่ใช่การแก้ไขบัญชีของตัวเอง (กันล็อกตัวเองออก) */
async function target(req: Request, { params }: Ctx) {
  const me = await requireAdmin(req);
  const { uid } = await params;
  if (!/^[A-Za-z0-9]{1,128}$/.test(uid)) throw new HttpError(400, "รหัสผู้ใช้ไม่ถูกต้อง");
  if (uid === me) throw new HttpError(400, "ไม่สามารถทำรายการนี้กับบัญชีของตัวเองได้");
  return uid;
}

/** { disabled: boolean } ระงับ/เปิดบัญชี  หรือ  { password: string } ตั้งรหัสผ่านใหม่ */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const uid = await target(req, ctx);
    const body = await readBody(req);
    const auth = authAdmin();
    try {
      if (typeof body.disabled === "boolean") {
        await auth.updateUser(uid, { disabled: body.disabled });
      } else if (typeof body.password === "string") {
        if (body.password.length < 6) throw new HttpError(400, "รหัสผ่านสั้นเกินไป ต้องมีอย่างน้อย 6 ตัว");
        await auth.updateUser(uid, { password: body.password });
      } else throw new HttpError(400, "รูปแบบคำขอไม่ถูกต้อง");
    } catch (e) {
      if ((e as { code?: string }).code === "auth/user-not-found") throw new HttpError(404, "ไม่พบผู้ใช้นี้");
      throw e;
    }
    await auth.revokeRefreshTokens(uid); // ให้เครื่องที่ Login ค้างไว้ต้องเข้าใหม่
    return { ok: true };
  });
}

/** ลบบัญชีและสวนทั้งหมดของผู้ใช้ (ข้อมูลที่ Smart Farm ไม่ถูกลบ) */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const uid = await target(req, ctx);
    const farms = await farmsOf(uid).get();
    const batch = db().batch();
    farms.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    try { await authAdmin().deleteUser(uid); } catch (e) {
      if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    }
    return { ok: true };
  });
}
