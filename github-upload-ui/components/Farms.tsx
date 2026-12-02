"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import type { Farm, Station } from "@/lib/types";

const place = (s: Station) => [s.name, s.province].filter(Boolean).join(" · ");

/** รายการสวนที่เพิ่มไว้ แตะเพื่อเลือก */
export function FarmList({ farms, selected, disabled, onSelect }: { farms: Farm[]; selected: string; disabled: boolean; onSelect: (id: string) => void }) {
  return (
    <div className="farms" role="group" aria-label="สวนของฉัน">
      {farms.map((f) => (
        <button type="button" key={f.id} className={f.id === selected ? "on" : ""} aria-pressed={f.id === selected} disabled={disabled} onClick={() => onSelect(f.id)}>
          <b>{f.name}</b>
          <span>{place(f.station)}</span>
        </button>
      ))}
    </div>
  );
}

/** เพิ่มสวน: กรอกบัญชี Smart Farm → เลือกสถานีและตั้งชื่อ → บันทึก */
export function AddFarm({ farms, onAdded, onCancel }: { farms: Farm[]; onAdded: (ids: string[]) => Promise<void>; onCancel?: () => void }) {
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [stations, setStations] = useState<Station[] | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({}); // ชื่อสถานี → ชื่อสวน
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const saved = (s: Station) => farms.find((f) => f.sfiUser === user.trim() && f.station.name === s.name);
  const count = Object.keys(picked).length;

  async function check() {
    setErr(""); setBusy("กำลังตรวจสอบบัญชี Smart Farm…");
    try {
      const j = await api<{ stations: Station[] }>("/api/sfi", "POST", { action: "stations", username: user.trim(), password: pass });
      if (!j.stations.length) throw new Error("บัญชีนี้ไม่มีสถานี");
      setStations(j.stations);
      // มีสถานีเดียวและยังไม่เคยเพิ่ม ให้เลือกไว้เลย
      setPicked(j.stations.length === 1 && !saved(j.stations[0]) ? { [j.stations[0].name]: j.stations[0].name } : {});
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  async function save() {
    setErr(""); setBusy("กำลังบันทึกสวน…");
    try {
      const j = await api<{ added: string[] }>("/api/farms", "POST", { username: user.trim(), password: pass, farms: Object.entries(picked).map(([station, name]) => ({ station, name })) });
      await onAdded(j.added);
    } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  function toggle(s: Station, on: boolean) {
    setPicked((p) => {
      const next = { ...p };
      if (on) next[s.name] = saved(s)?.name ?? s.name; else delete next[s.name];
      return next;
    });
  }

  return (
    <>
      <div className="subhead">
        <h2>เพิ่มสวน</h2>
        {onCancel && <button type="button" className="link" disabled={!!busy} onClick={onCancel}>ยกเลิก</button>}
      </div>
      <form className="form" onSubmit={(e) => { e.preventDefault(); check(); }}>
        {/* ช่องนี้เป็นบัญชีของ Smart Farm จึงไม่ให้เบราว์เซอร์เติมรหัสของเว็บนี้ให้ */}
        <label>ชื่อผู้ใช้ Smart Farm IoT<input value={user} name="sfi-username" autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => { setUser(e.target.value); setStations(null); }} /></label>
        <label>รหัสผ่าน Smart Farm IoT<input type="password" value={pass} name="sfi-password" autoComplete="new-password" onChange={(e) => { setPass(e.target.value); setStations(null); }} /></label>
        {!stations && <button type="submit" className="btn primary big" disabled={!user || !pass || !!busy}>ตรวจสอบบัญชี</button>}
      </form>
      {stations && (
        <form className="form step" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <fieldset className="pick wide">
            <legend>เลือกสถานีที่ต้องการเพิ่ม</legend>
            {stations.map((s) => {
              const on = s.name in picked;
              return (
                <div key={s.name}>
                  <label className="check">
                    <input type="checkbox" checked={on} onChange={(e) => toggle(s, e.target.checked)} />
                    <span><b>{s.name}</b><small>{[s.tambon, s.amphoe, s.province].filter(Boolean).join(" ")}{saved(s) ? " · เพิ่มไว้แล้ว" : ""}</small></span>
                  </label>
                  {on && <label>ชื่อสวน<input value={picked[s.name]} maxLength={80} placeholder={s.name} onChange={(e) => setPicked((p) => ({ ...p, [s.name]: e.target.value }))} /></label>}
                </div>
              );
            })}
          </fieldset>
          <button type="submit" className="btn primary big" disabled={!count || !!busy}>{count > 1 ? `บันทึก ${count} สวน` : "บันทึกสวน"}</button>
        </form>
      )}
      {busy && <p className="busy" role="status">{busy}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </>
  );
}

/** กรอกรหัสผ่าน Smart Farm ใหม่ เมื่อรหัสเดิมใช้ไม่ได้ */
export function Reconnect({ farm, onDone }: { farm: Farm; onDone: () => void }) {
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try { await api(`/api/farms/${farm.id}`, "PATCH", { password: pass }); onDone(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <form className="form step" onSubmit={submit}>
      <p className="notice wide">รหัสผ่าน Smart Farm ของบัญชี <b>{farm.sfiUser}</b> ใช้ไม่ได้แล้ว กรุณากรอกรหัสใหม่</p>
      <label className="wide">รหัสผ่าน Smart Farm IoT ใหม่<input type="password" value={pass} autoComplete="new-password" onChange={(e) => setPass(e.target.value)} /></label>
      <button type="submit" className="btn primary big" disabled={!pass || busy}>บันทึกรหัสใหม่</button>
      {err && <p className="err wide" role="alert">{err}</p>}
    </form>
  );
}
