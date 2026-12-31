import { createHash } from "node:crypto";
import { encrypt } from "@/lib/server/crypto";
import { db, farmsOf, requireUser } from "@/lib/server/firebase";
import { handle, HttpError, readBody } from "@/lib/server/http";
import { listStations, requireSfiLogin } from "@/lib/server/sfi";
import type { Farm } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** สถานีเดิมของบัญชีเดิมได้รหัสเดิม จึงไม่เกิดสวนซ้ำ */
const farmId = (sfiUser: string, station: string) => createHash("sha256").update(`${sfiUser}\n${station}`).digest("hex").slice(0, 32);

/** รายการสวนของฉัน (ไม่ส่งรหัสผ่านกลับไป) */
export async function GET(req: Request) {
  return handle(async () => {
    const uid = await requireUser(req);
    const snap = await farmsOf(uid).get();
    const farms: Farm[] = snap.docs.map((d) => {
      const x = d.data();
      return { id: d.id, name: x.name, sfiUser: x.sfiUser, station: x.station, observed: x.observed };
    });
    farms.sort((a, b) => a.name.localeCompare(b.name, "th"));
    return { farms };
  });
}

/** เพิ่มสวน: { username, password, farms: [{ station, name }] } */
export async function POST(req: Request) {
  return handle(async () => {
    const uid = await requireUser(req);
    const body = await readBody(req);
    const sfiUser = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const picked = Array.isArray(body.farms) ? (body.farms as { station?: unknown; name?: unknown }[]) : [];
    if (!picked.length || picked.length > 100) throw new HttpError(400, "กรุณาเลือกสถานีที่ต้องการเพิ่ม");
    await requireSfiLogin(sfiUser, password);

    // ใช้ข้อมูลสถานีจาก Smart Farm โดยตรง ไม่เชื่อค่าที่เบราว์เซอร์ส่งมา
    const stations = await listStations(sfiUser);
    const secret = encrypt(password, `${uid}\n${sfiUser}`);
    const batch = db().batch();
    const added: string[] = [];
    for (const p of picked) {
      const station = stations.find((s) => s.name === p?.station);
      if (!station) throw new HttpError(400, "ไม่พบสถานีที่เลือกในบัญชีนี้");
      const id = farmId(sfiUser, station.name);
      const name = String(p.name ?? "").trim().slice(0, 80) || station.name;
      // เขียนเฉพาะฟิลด์เหล่านี้ เพื่อให้การเพิ่มสถานีซ้ำไม่ลบวันที่สังเกตที่บันทึกไว้
      batch.set(farmsOf(uid).doc(id), { name, sfiUser, secret, station, updatedAt: new Date().toISOString() }, { mergeFields: ["name", "sfiUser", "secret", "station", "updatedAt"] });
      added.push(id);
    }
    await batch.commit();
    return { added };
  });
}
