import { authAdmin, db, requireAdmin } from "@/lib/server/firebase";
import { handle } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const SUFFIX = "@durian.invalid";

/** รายชื่อผู้ใช้ทั้งหมด พร้อมจำนวนสวน (ไม่ส่งรหัสผ่านหรือข้อมูลลับใดๆ ออกไป) */
export async function GET(req: Request) {
  return handle(async () => {
    const me = await requireAdmin(req);
    const users: { uid: string; username: string; disabled: boolean; created: string; lastSignIn: string; farms: number; self: boolean }[] = [];
    let token: string | undefined;
    do {
      const page = await authAdmin().listUsers(1000, token);
      for (const u of page.users) {
        users.push({
          uid: u.uid,
          username: (u.email ?? "").replace(SUFFIX, "") || u.uid,
          disabled: u.disabled,
          created: u.metadata.creationTime,
          lastSignIn: u.metadata.lastSignInTime,
          farms: 0,
          self: u.uid === me,
        });
      }
      token = page.pageToken;
    } while (token);

    // นับสวนต่อผู้ใช้จาก users/{uid}/farms/* โดยไม่ดึงเนื้อหา (ไม่แตะรหัสผ่านที่เข้ารหัส)
    const snap = await db().collectionGroup("farms").select().get();
    const count = new Map<string, number>();
    for (const d of snap.docs) {
      const uid = d.ref.parent.parent?.id;
      if (uid) count.set(uid, (count.get(uid) ?? 0) + 1);
    }
    for (const u of users) u.farms = count.get(u.uid) ?? 0;
    users.sort((a, b) => a.username.localeCompare(b.username));
    return { users };
  });
}
