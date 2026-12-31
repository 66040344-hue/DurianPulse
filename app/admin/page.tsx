"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { APP_NAME } from "@/lib/brand";
import { api, auth, configured, usernameOf } from "@/lib/client";

type Row = { uid: string; username: string; disabled: boolean; created: string; lastSignIn: string; farms: number; self: boolean };
const fmt = (s: string) => (s ? new Date(s).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "—");

/** หน้าผู้ดูแลระบบ: ผู้ที่จะเข้าได้ต้องอยู่ใน ADMIN_USERNAMES (เซิร์ฟเวอร์ตรวจทุกคำขอ) */
export default function AdminPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    if (!configured) return;
    return onAuthStateChanged(auth(), setUser);
  }, []);

  return (
    <>
      <header className="top compact">
        <div className="wrap">
          <div className="who"><span>{APP_NAME}</span><h1>จัดการผู้ใช้</h1></div>
          <div className="actions"><a className="btn ghost" href="/">กลับหน้าหลัก</a></div>
        </div>
      </header>
      <main className="app">
        {!configured ? <p className="err" role="alert">ยังไม่ได้ตั้งค่า Firebase</p>
          : user === undefined ? <p className="busy" role="status">กำลังตรวจสอบการเข้าสู่ระบบ…</p>
          : user === null ? <section className="panel"><p>กรุณาเข้าสู่ระบบก่อน</p><a className="btn primary" href="/">ไปหน้าเข้าสู่ระบบ</a></section>
          : <Users me={user} />}
      </main>
    </>
  );
}

function Users({ me }: { me: User }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try { setRows((await api<{ users: Row[] }>("/api/admin/users")).users); setErr(""); }
    catch (e) { setErr((e as Error).message); setRows([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (r: Row, label: string, fn: () => Promise<unknown>) => {
    setBusy(r.uid); setNote(""); setErr("");
    try { await fn(); setNote(`${label} ${r.username} แล้ว`); await load(); }
    catch (e) { setErr((e as Error).message); }
    setBusy("");
  };
  const url = (r: Row) => `/api/admin/users/${encodeURIComponent(r.uid)}`;
  const toggle = (r: Row) => act(r, r.disabled ? "เปิดใช้งานบัญชี" : "ระงับบัญชี", () => api(url(r), "PATCH", { disabled: !r.disabled }));
  const reset = (r: Row) => {
    const password = window.prompt(`รหัสผ่านใหม่ของ ${r.username} (อย่างน้อย 6 ตัว)`);
    if (password) act(r, "ตั้งรหัสผ่านใหม่ให้", () => api(url(r), "PATCH", { password }));
  };
  const remove = (r: Row) => {
    if (window.confirm(`ลบบัญชี ${r.username} และสวนทั้ง ${r.farms} แห่งอย่างถาวร? ย้อนกลับไม่ได้`)) act(r, "ลบบัญชี", () => api(url(r), "DELETE"));
  };

  const shown = useMemo(() => (rows ?? []).filter((r) => r.username.includes(q.trim().toLowerCase())), [rows, q]);
  const forbidden = err.includes("ไม่มีสิทธิ์");

  if (forbidden) return <section className="panel"><p className="err" role="alert">บัญชี {usernameOf(me)} ไม่มีสิทธิ์เข้าหน้านี้</p></section>;
  return (
    <section className="panel" style={{ maxWidth: "none" }}>
      <label><span>ค้นหาชื่อผู้ใช้</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="เช่น somchai" /></label>
      {rows && <p className="hint" style={{ marginTop: 8 }}>ผู้ใช้ทั้งหมด {rows.length} คน · สวนรวม {rows.reduce((n, r) => n + r.farms, 0)} แห่ง</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {note && <p className="busy" role="status">{note}</p>}
      {rows === null ? <p className="busy" role="status">กำลังโหลดรายชื่อ…</p> : (
        <div style={{ overflowX: "auto", marginTop: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead><tr style={{ textAlign: "left", borderBottom: "1px solid var(--line-strong)" }}>
              <th>ชื่อผู้ใช้</th><th>สถานะ</th><th>สวน</th><th>สมัครเมื่อ</th><th>เข้าล่าสุด</th><th></th>
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.uid} style={{ borderBottom: "1px solid var(--line)" }}>
                  <td style={{ padding: "8px 8px 8px 0" }}><b>{r.username}</b>{r.self && " (คุณ)"}</td>
                  <td style={{ color: r.disabled ? "var(--bad)" : "var(--ok)" }}>{r.disabled ? "ถูกระงับ" : "ใช้งานอยู่"}</td>
                  <td>{r.farms}</td>
                  <td>{fmt(r.created)}</td>
                  <td>{fmt(r.lastSignIn)}</td>
                  <td>
                    {!r.self && (
                      <div className="chips">
                        <button type="button" disabled={busy === r.uid} onClick={() => toggle(r)}>{r.disabled ? "เปิดใช้งาน" : "ระงับ"}</button>
                        <button type="button" disabled={busy === r.uid} onClick={() => reset(r)}>ตั้งรหัสใหม่</button>
                        <button type="button" disabled={busy === r.uid} onClick={() => remove(r)} style={{ color: "var(--bad)" }}>ลบ</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={6} style={{ padding: 16, color: "var(--muted)" }}>ไม่พบผู้ใช้</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
