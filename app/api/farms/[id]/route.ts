import { encrypt } from "@/lib/server/crypto";
import { db, farmsOf, requireUser } from "@/lib/server/firebase";
import { handle, HttpError, readBody } from "@/lib/server/http";
import { requireSfiLogin } from "@/lib/server/sfi";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function own(req: Request, { params }: Ctx) {
  const uid = await requireUser(req);
  const { id } = await params;
  if (!/^[a-f0-9]{32}$/.test(id)) throw new HttpError(400, "รหัสสวนไม่ถูกต้อง");
  const ref = farmsOf(uid).doc(id);
  const farm = (await ref.get()).data();
  if (!farm) throw new HttpError(404, "ไม่พบสวนนี้ในบัญชีของคุณ");
  return { uid, ref, farm };
}

/** กรอกรหัสผ่าน Smart Farm ใหม่ มีผลกับทุกสวนที่ใช้บัญชีเดียวกัน */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { uid, farm } = await own(req, ctx);
    const password = String((await readBody(req)).password ?? "");
    await requireSfiLogin(farm.sfiUser, password);
    const secret = encrypt(password, `${uid}\n${farm.sfiUser}`);
    const same = await farmsOf(uid).where("sfiUser", "==", farm.sfiUser).get();
    const batch = db().batch();
    same.docs.forEach((d) => batch.update(d.ref, { secret, updatedAt: new Date().toISOString() }));
    await batch.commit();
    return { updated: same.size };
  });
}

/** ลบสวนออกจากบัญชี (ข้อมูลที่ Smart Farm ไม่ถูกลบ) */
export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { ref } = await own(req, ctx);
    await ref.delete();
    return { ok: true };
  });
}
