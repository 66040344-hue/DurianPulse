"use client";
import { useState } from "react";
import { login, register } from "@/lib/client";

export default function AuthForm() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const isNew = mode === "register";

  function pick(m: typeof mode) { setMode(m); setPass(""); setAgain(""); setErr(""); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isNew && pass.length < 6) return setErr("รหัสผ่านต้องมีอย่างน้อย 6 ตัว");
    if (isNew && pass !== again) return setErr("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
    setErr(""); setBusy(true);
    // สำเร็จแล้วหน้าหลักจะเปลี่ยนเองจากสถานะการ Login
    try { await (isNew ? register : login)(user, pass); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <section className="panel">
      <div className="seg" role="group" aria-label="เข้าสู่ระบบหรือสมัครสมาชิก">
        <button type="button" className={!isNew ? "on" : ""} aria-pressed={!isNew} disabled={busy} onClick={() => pick("login")}>เข้าสู่ระบบ</button>
        <button type="button" className={isNew ? "on" : ""} aria-pressed={isNew} disabled={busy} onClick={() => pick("register")}>สมัครสมาชิก</button>
      </div>
      <form className="form" onSubmit={submit}>
        <label>ชื่อผู้ใช้<input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
          {isNew && <span className="hint">3–30 ตัว ใช้ a-z, 0-9, จุด, ขีด หรือขีดล่าง</span>}
        </label>
        <label>รหัสผ่าน<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete={isNew ? "new-password" : "current-password"} required />
          {isNew && <span className="hint">อย่างน้อย 6 ตัว</span>}
        </label>
        {isNew && <label>ยืนยันรหัสผ่าน<input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required /></label>}
        <button type="submit" className="btn primary big" disabled={!user || !pass || busy}>{busy ? "กำลังดำเนินการ…" : isNew ? "สมัครสมาชิก" : "เข้าสู่ระบบ"}</button>
      </form>
      {!isNew && <p className="hint gap">ลืมรหัสผ่าน กรุณาติดต่อแอดมิน</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
