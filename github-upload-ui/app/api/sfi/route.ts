import { decrypt } from "@/lib/server/crypto";
import { farmsOf, requireUser } from "@/lib/server/firebase";
import { handle, HttpError, readBody } from "@/lib/server/http";
import { checkPassword, listStations, readData, requireSfiLogin } from "@/lib/server/sfi";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * จำผลตรวจรหัสผ่าน Smart Farm ไว้ชั่วครู่ (ต่อผู้ใช้ + สวน + รหัสที่เข้ารหัสไว้)
 * การดึงข้อมูลหนึ่งครั้งแบ่งเป็นหลายชุด ไม่ต้องตรวจซ้ำทุกชุด
 * ถ้าเปลี่ยนรหัสที่ Smart Farm จะมีผลกับเว็บนี้ภายใน PASS_TTL
 */
const PASS_TTL = 5 * 60 * 1000;
const passOk = new Map<string, number>();

const isDate =(s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function POST(req: Request) {
  return handle(async () => {
    const uid = await requireUser(req);
    const body = await readBody(req);

    // ขั้นตอนเพิ่มสวน: ตรวจบัญชี Smart Farm แล้วคืนรายชื่อสถานี
    if (body.action === "stations") {
      const username = String(body.username ?? "").trim();
      await requireSfiLogin(username, String(body.password ?? ""));
      return { stations: await listStations(username) };
    }

    // ดึงข้อมูลของสวนที่เพิ่มไว้แล้ว: อ่านได้เฉพาะสวนของผู้ใช้คนนี้
    if (body.action === "data") {
      const id = String(body.farmId ?? "");
      if (!/^[a-f0-9]{32}$/.test(id) || !isDate(body.start) || !isDate(body.end)) throw new HttpError(400, "ข้อมูลสวนหรือวันที่ไม่ถูกต้อง");
      const farm = (await farmsOf(uid).doc(id).get()).data();
      if (!farm) throw new HttpError(404, "ไม่พบสวนนี้ในบัญชีของคุณ");
      const key = `${uid}\n${id}\n${farm.secret}`;
      const checked = passOk.get(key);
      if (!checked || Date.now() - checked > PASS_TTL) {
        passOk.delete(key);
        const password = decrypt(farm.secret, `${uid}\n${farm.sfiUser}`);
        // ตรวจกับ Smart Farm เพื่อให้การเปลี่ยนรหัสที่นั่นมีผลกับเว็บนี้ด้วย
        if (password === null || !(await checkPassword(farm.sfiUser, password))) throw new HttpError(409, "รหัสผ่าน Smart Farm ของสวนนี้ใช้ไม่ได้แล้ว กรุณากรอกรหัสใหม่", "SFI_PASSWORD");
        if (passOk.size > 500) passOk.clear();
        passOk.set(key, Date.now());
      }
      return readData(farm.sfiUser, farm.station.name, body.start, body.end, (farm.station.tensioQty ?? 0) > 0);
    }

    throw new HttpError(400, "action ไม่ถูกต้อง");
  });
}
