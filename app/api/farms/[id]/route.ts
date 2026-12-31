import { encrypt } from "@/lib/server/crypto";
import { db, farmsOf, requireUser } from "@/lib/server/firebase";
import { handle, HttpError, readBody } from "@/lib/server/http";
import { requireSfiLogin } from "@/lib/server/sfi";
import type { Observed } from "@/lib/types";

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

/** ตรวจวันที่สังเกตที่ส่งมา: ต้องเป็นวันที่จริง ไม่เกินวันนี้ (เวลาไทย) และดอกบานไม่ก่อนตาดอก */
function cleanObserved(input: unknown): Observed {
  const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const out: Observed = {};
  for (const key of ["bud", "bloom"] as const) {
    const v = (input as Record<string, unknown> | null)?.[key];
    if (v === undefined || v === null || v === "") continue;
    const ok = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v && v <= today;
    if (!ok) throw new HttpError(400, "วันที่ไม่ถูกต้อง");
    out[key] = v as string;
  }
  if (out.bud && out.bloom && out.bloom < out.bud) throw new HttpError(400, "วันดอกบานต้องไม่ก่อนวันเห็นตาดอก");
  return out;
}

/** บันทึกวันที่สังเกตของสวน หรือกรอกรหัสผ่าน Smart Farm ใหม่ (มีผลกับทุกสวนที่ใช้บัญชีเดียวกัน) */
export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { uid, ref, farm } = await own(req, ctx);
    const body = await readBody(req);
    if (body.observed !== undefined) {
      const observed = cleanObserved(body.observed);
      await ref.update({ observed, updatedAt: new Date().toISOString() });
      return { observed };
    }
    const password = String(body.password ?? "");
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
