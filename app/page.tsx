"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import AuthForm from "@/components/AuthForm";
import Gate from "@/components/Gate";
import { AddFarm, FarmList, Reconnect } from "@/components/Farms";
import { APP_NAME } from "@/lib/brand";
import { api, ApiError, auth, configured, logout, usernameOf } from "@/lib/client";
import Report from "@/components/Report";
import LoadingView, { type Loading } from "@/components/LoadingView";
import ForecastPanel, { useForecast } from "@/components/Forecast";
import { bangkokNow, shiftDate, TEST_DAYS, TRAIN_DAYS } from "@/lib/forecast";
import { analyze, dailyCsv, thRange } from "@/lib/analyze";
import { fromFile, fromSfi, merge } from "@/lib/parse";
import { STAGES, type StageId } from "@/lib/rules";
import type { Dataset, Farm } from "@/lib/types";
import { exportPdf, exportPng } from "@/lib/export";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); };

type Rows = { weather: (string | null)[][]; tensio: (string | null)[][] };
const fetchRows = (farmId: string, start: string, end: string) => api<Rows>("/api/sfi", "POST", { action: "data", farmId, start, end });

function Intro({ children }: { children?: React.ReactNode }) {
  return (
    <div className="intro">
      <span>{APP_NAME}</span>
      <h1>วันนี้สวนของคุณเป็นอย่างไร</h1>
      <p>ดูผลวิเคราะห์อากาศ ความชื้นดิน และคำแนะนำสำหรับสวนทุเรียน</p>
      {children}
    </div>
  );
}

/** ต้อง Login ก่อนจึงจะใช้งานได้ */
export default function Home() {
  // undefined = กำลังตรวจสอบ, null = ยังไม่ได้ Login
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    if (!configured) return;
    return onAuthStateChanged(auth(), setUser);
  }, []);

  // key ตามผู้ใช้ เพื่อล้างข้อมูลทั้งหมดเมื่อเปลี่ยนบัญชี
  if (user) return <Dashboard key={user.uid} user={user} />;
  return (
    <Gate>
      {!configured ? (
        <section className="panel"><p className="err" role="alert">ยังไม่ได้ตั้งค่า Firebase กรุณาใส่ค่าใน .env.local ตามไฟล์ .env.example แล้วเริ่มเซิร์ฟเวอร์ใหม่</p></section>
      ) : user === null ? (
        <AuthForm />
      ) : (
        <section className="panel"><p className="busy" role="status">กำลังตรวจสอบการเข้าสู่ระบบ…</p></section>
      )}
    </Gate>
  );
}

function Dashboard({ user }: { user: User }) {
  const today = iso(new Date());
  const [tab, setTab] = useState<"farm" | "file">("farm");
  const [farms, setFarms] = useState<Farm[] | null>(null); // null = ยังโหลดไม่เสร็จ
  const [farmId, setFarmId] = useState("");
  const [adding, setAdding] = useState(false);
  const [reconnect, setReconnect] = useState("");
  const [confirm, setConfirm] = useState<"leave" | "delete">("leave");
  const [start, setStart] = useState(today.slice(0, 8) + "01");
  const [end, setEnd] = useState(today);
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState<Loading | null>(null);
  const [err, setErr] = useState("");
  const [sets, setSets] = useState<Dataset[]>([]);
  const [cur, setCur] = useState(0);
  const [stage, setStage] = useState<StageId>("induce");
  const [exporting, setExporting] = useState<null | { kind: "pdf" | "png"; only?: number }>(null);
  const [w, setW] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const printRoot = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const confirmBox = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try { const s = localStorage.getItem("stage"); if (STAGES.some((x) => x.id === s)) setStage(s as StageId); localStorage.removeItem("sfi-user"); } catch {}
    loadFarms();
  }, []);

  const farm = farms?.find((f) => f.id === farmId);

  function pickFarm(id: string) {
    setFarmId(id); setReconnect(""); setErr("");
    try { localStorage.setItem("farm:" + user.uid, id); } catch {}
  }

  /** โหลดรายการสวน แล้วเลือกสวนที่ระบุ หรือสวนที่ใช้ล่าสุด */
  async function loadFarms(prefer?: string) {
    setErr("");
    try {
      const j = await api<{ farms: Farm[] }>("/api/farms");
      let last = prefer;
      try { last ??= localStorage.getItem("farm:" + user.uid) ?? undefined; } catch {}
      setFarms(j.farms);
      setFarmId(j.farms.find((f) => f.id === last)?.id ?? j.farms[0]?.id ?? "");
    } catch (e) { setErr((e as Error).message); }
  }

  async function added(ids: string[]) {
    await loadFarms(ids[0]);
    if (ids[0]) try { localStorage.setItem("farm:" + user.uid, ids[0]); } catch {}
    setAdding(false); setReconnect("");
  }

  async function removeFarm() {
    confirmBox.current?.close();
    if (!farm) return;
    setErr(""); setBusy("กำลังลบสวน…");
    try { await api(`/api/farms/${farm.id}`, "DELETE"); setReconnect(""); await loadFarms(); }
    catch (e) { setErr((e as Error).message); }
    setBusy("");
  }

  function ask(kind: "leave" | "delete") {
    setConfirm(kind);
    confirmBox.current?.showModal();
  }

  const ds = sets[cur];
  const a = useMemo(() => (ds && ds.recs.length ? analyze(ds) : null), [ds]);
  const hasData = !!a;

  /** ข้อมูลสถานีล่าสุดสำหรับการพยากรณ์ ไม่ขึ้นกับช่วงวันที่ที่เลือกดู */
  async function loadRecent(d: Dataset): Promise<Dataset | null> {
    const f = farms?.find((x) => x.id === d.farmId);
    // ข้อมูลจากไฟล์ที่ไม่ตรงกับสวนใด: ใช้เท่าที่มีในไฟล์
    if (!f) return d;
    const to = bangkokNow().slice(0, 10);
    const weather: (string | null)[][] = [], tensio: (string | null)[][] = [];
    for (let s = shiftDate(to, -(TRAIN_DAYS + TEST_DAYS)); s <= to; s = shiftDate(s, 10)) {
      const e = shiftDate(s, 9);
      const j = await fetchRows(f.id, s, e > to ? to : e);
      weather.push(...j.weather); tensio.push(...j.tensio);
    }
    const recent = weather.length ? fromSfi(f.station, weather, tensio) : null;
    // รวมกับข้อมูลที่โหลดไว้ เพื่อให้นับวันแล้งย้อนหลังได้ยาวขึ้น
    return recent ? merge(d, recent) : d;
  }
  const forecast = useForecast(a ? ds : undefined, loadRecent);

  useEffect(() => {
    if (!box.current) return;
    // ไม่รับค่า 0 ที่อาจเกิดชั่วขณะ เพราะจะทำให้รายงานถูกสร้างใหม่และเด้งกลับแท็บแรก
    const ro = new ResizeObserver(([e]) => { const next = Math.floor(e.contentRect.width); if (next > 0) setW(next); });
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [hasData]);

  // ปิดเมนูส่งออกเมื่อแตะที่อื่น
  useEffect(() => {
    const close = (e: PointerEvent) => { if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false; };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  function pickStage(s: StageId) {
    setStage(s);
    try { localStorage.setItem("stage", s); } catch {}
  }

  function show(list: Dataset[]) {
    setSets(list); setCur(0);
    window.scrollTo({ top: 0 });
  }

  /** กลับหน้าเลือกสวน: ล้างผลวิเคราะห์ที่แสดงอยู่ */
  function leave() {
    confirmBox.current?.close();
    setSets([]); setCur(0); setW(0);
    setErr("");
    window.scrollTo({ top: 0 });
  }

  /** แจ้งว่าเริ่มวิเคราะห์ แล้วรอให้หน้าจอวาดข้อความก่อนเริ่มคำนวณ */
  async function startAnalyze(info: Loading) {
    setLoading({ ...info, phase: "analyze" });
    await new Promise((r) => setTimeout(r, 120));
  }

  async function pull() {
    if (!farm) return;
    const st = farm.station;
    if (!start || !end) return setErr("กรุณาเลือกวันที่ให้ครบ");
    if (start > end) return setErr("วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด");
    setErr("");
    const weather: (string | null)[][] = [], tensio: (string | null)[][] = [];
    const chunks: [string, string][] = [];
    for (let s = start; s <= end; s = addDays(s, 10)) { const e = addDays(s, 9); chunks.push([s, e > end ? end : e]); }
    const soil = (st.tensioQty ?? 0) > 0;
    const info: Loading = {
      title: farm.name, subtitle: thRange(start, end), phase: "read", done: 0, total: chunks.length,
      readLabel: soil ? "ดึงข้อมูลอากาศและความชื้นดิน" : "ดึงข้อมูลอากาศ", detail: "",
    };
    window.scrollTo({ top: 0 });
    try {
      for (let i = 0; i < chunks.length; i++) {
        setLoading({ ...info, done: i, detail: `ช่วง ${thRange(chunks[i][0], chunks[i][1])} (ชุดที่ ${i + 1} จาก ${chunks.length})` });
        const j = await fetchRows(farm.id, chunks[i][0], chunks[i][1]);
        weather.push(...j.weather); tensio.push(...j.tensio);
      }
      if (!weather.length) throw new Error("ไม่พบข้อมูลในช่วงวันที่นี้");
      await startAnalyze({ ...info, done: chunks.length });
      show([{ ...fromSfi(st, weather, tensio), farmId: farm.id }]);
    } catch (e) {
      if (e instanceof ApiError && e.code === "SFI_PASSWORD") setReconnect(farm.id);
      else setErr((e as Error).message);
    }
    setLoading(null);
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const picked = Array.from(files);
    const info: Loading = {
      title: "ข้อมูลจากไฟล์", subtitle: `${picked.length} ไฟล์`, phase: "read", done: 0, total: picked.length,
      readLabel: "อ่านไฟล์ที่นำเข้า", detail: "",
    };
    setErr("");
    window.scrollTo({ top: 0 });
    try {
      const all: Dataset[] = [];
      for (let i = 0; i < picked.length; i++) {
        setLoading({ ...info, done: i, detail: `${picked[i].name} (ไฟล์ที่ ${i + 1} จาก ${picked.length})` });
        await new Promise((r) => setTimeout(r, 50));
        all.push(...(await fromFile(picked[i])));
      }
      if (!all.length) throw new Error("ไม่พบตารางข้อมูลรายเวลาในไฟล์ (ต้องมีคอลัมน์ Date, Time, Temp, Humid)");
      const byName = new Map<string, Dataset>();
      for (const d of all) byName.set(d.station.name, byName.has(d.station.name) ? merge(byName.get(d.station.name)!, d) : d);
      await startAnalyze({ ...info, done: picked.length });
      // ถ้าชื่อสถานีตรงกับสวนที่เพิ่มไว้ ให้เติมพิกัดและใช้ข้อมูลล่าสุดของสวนนั้นได้
      show([...byName.values()].map((d) => { const f = farms?.find((x) => x.station.name === d.station.name); return f ? { ...d, farmId: f.id, station: { ...f.station } } : d; }));
    } catch (e) { setErr((e as Error).message); }
    setLoading(null);
  }

  function doExport(kind: "pdf" | "png", only?: number) {
    if (!a) return;
    if (menu.current) menu.current.open = false;
    setErr(""); setExporting({ kind, only }); setBusy("กำลังสร้างไฟล์…");
  }
  useEffect(() => {
    if (!exporting || !a) return;
    const run = async () => {
      await new Promise((r) => setTimeout(r, 300));
      const pages = Array.from(printRoot.current?.querySelectorAll<HTMLElement>(".page") ?? []);
      const name = `weather-report_${a.ds.station.name.replace(/[^\w-]+/g, "_")}_${a.summary.from}_${a.summary.to}`;
      try {
        if (exporting.kind === "pdf") await exportPdf(pages, name);
        else await exportPng(pages, name, exporting.only);
      } catch (e) { setErr("ส่งออกไม่สำเร็จ: " + (e as Error).message); }
      setExporting(null); setBusy("");
    };
    run();
  }, [exporting, a]);

  function csv() {
    if (!a) return;
    if (menu.current) menu.current.open = false;
    const blob = new Blob(["﻿" + dailyCsv(a)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a"); el.href = url; el.download = `daily_${a.ds.station.name}_${a.summary.from}_${a.summary.to}.csv`; el.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  /** ปุ่มลัดช่วงวันที่ */
  const presets: { name: string; start: string }[] = [
    { name: "7 วัน", start: addDays(today, -6) },
    { name: "30 วัน", start: addDays(today, -29) },
    { name: "เดือนนี้", start: today.slice(0, 8) + "01" },
  ];

  const shownFarm = farms?.find((f) => f.id === ds?.farmId);
  const messages = (
    <>
      {busy && <p className="busy" role="status">{busy}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </>
  );

  return (
    <>
      <header className={a || loading ? "top compact" : "top"}>
        <div className="wrap">
          {loading ? (
            <div className="who">
              <span>{APP_NAME}</span>
              <h1>{loading.title}</h1>
              <span>{loading.subtitle}</span>
            </div>
          ) : a ? (
            <>
              <div className="who">
                <span>{APP_NAME}</span>
                <h1>{shownFarm?.name ?? a.ds.station.name}</h1>
                <span>{shownFarm && shownFarm.name !== a.ds.station.name ? `สถานี ${a.ds.station.name} · ` : ""}{thRange(a.summary.from, a.summary.to)}</span>
              </div>
              <div className="actions">
                <button type="button" className="btn ghost" aria-haspopup="dialog" disabled={!!busy} onClick={() => ask("leave")}>เปลี่ยนสวน</button>
                <details className="menu" ref={menu}>
                  <summary className="btn light">ส่งออก</summary>
                  <div>
                    <button type="button" onClick={() => doExport("pdf")} disabled={!!busy}>รายงาน PDF</button>
                    <button type="button" onClick={() => doExport("png")} disabled={!!busy}>รูปทุกหน้า (.zip)</button>
                    {[1, 2, 3, 4].map((n) => <button type="button" key={n} onClick={() => doExport("png", n)} disabled={!!busy}>รูปหน้า {n}</button>)}
                    <button type="button" onClick={csv}>ข้อมูลรายวัน (CSV)</button>
                  </div>
                </details>
              </div>
            </>
          ) : (
            <Intro>
              <div className="account">
                <span>ผู้ใช้ <b>{usernameOf(user)}</b></span>
                <button type="button" className="btn ghost" onClick={() => logout()}>ออกจากระบบ</button>
              </div>
            </Intro>
          )}
        </div>
      </header>

      <main className="app">
        {a && (
          <div className="toolbar">
            <label>ระยะต้นตอนนี้
              <select value={stage} onChange={(e) => pickStage(e.target.value as StageId)}>{STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </label>
            {sets.length > 1 && (
              <label>ชุดข้อมูล<select value={cur} onChange={(e) => setCur(+e.target.value)}>{sets.map((d, i) => <option key={i} value={i}>{d.station.name}</option>)}</select></label>
            )}
          </div>
        )}
        {a && messages}

        {loading && <LoadingView {...loading} />}

        {!a && !loading && (
          <section className="panel">
            <div className="seg" role="group" aria-label="แหล่งข้อมูล">
              <button type="button" className={tab === "farm" ? "on" : ""} aria-pressed={tab === "farm"} onClick={() => setTab("farm")}>สวนของฉัน</button>
              <button type="button" className={tab === "file" ? "on" : ""} aria-pressed={tab === "file"} onClick={() => setTab("file")}>นำเข้าไฟล์</button>
            </div>

            {tab === "farm" ? (
              !farms ? (
                err ? <button type="button" className="btn primary big" onClick={() => loadFarms()}>ลองโหลดรายการสวนอีกครั้ง</button>
                  : <p className="busy" role="status">กำลังโหลดรายการสวน…</p>
              ) : adding || !farms.length ? (
                <AddFarm farms={farms} onAdded={added} onCancel={farms.length ? () => setAdding(false) : undefined} />
              ) : (
                <>
                  <FarmList farms={farms} selected={farmId} disabled={!!busy} onSelect={pickFarm} />
                  <button type="button" className="btn add" disabled={!!busy} onClick={() => { setErr(""); setAdding(true); }}>+ เพิ่มสวน</button>
                  {farm && reconnect === farm.id && <Reconnect key={farm.id} farm={farm} onDone={() => { setReconnect(""); pull(); }} />}
                  {farm && reconnect !== farm.id && (
                    <form className="form step" onSubmit={(e) => { e.preventDefault(); pull(); }}>
                      <div className="chips wide" role="group" aria-label="ช่วงวันที่แบบลัด">
                        {presets.map((p) => {
                          const on = start === p.start && end === today;
                          return <button type="button" key={p.name} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setStart(p.start); setEnd(today); }}>{p.name}</button>;
                        })}
                      </div>
                      <label>ตั้งแต่<input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} /></label>
                      <label>ถึง<input type="date" value={end} min={start} max={today} onChange={(e) => setEnd(e.target.value)} /></label>
                      <button type="submit" className="btn primary big" disabled={!!busy}>ดูข้อมูลสวน</button>
                    </form>
                  )}
                  {farm && <button type="button" className="link block-link" aria-haspopup="dialog" disabled={!!busy} onClick={() => ask("delete")}>ลบสวน “{farm.name}”</button>}
                </>
              )
            ) : (
              <div className="form">
                <label className="wide drop">เลือกไฟล์ .xlsx หรือ .csv ที่ export จาก smart-farm-iot
                  <span>เลือกได้หลายไฟล์ ระบบจะรวมตามชื่อสถานี</span>
                  <input type="file" accept=".xlsx,.csv" multiple onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
                </label>
              </div>
            )}
            {messages}
          </section>
        )}

        {a && (
          <div ref={box} className="webwrap">
            {w > 0 && <Report key={a.ds.station.name + a.summary.from + a.summary.to} a={a} stage={stage} width={w} forecast={<ForecastPanel fc={forecast} stage={stage} width={w} />} />}
          </div>
        )}
      </main>

      <dialog ref={confirmBox} className="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-text">
        <h2 id="confirm-title">{confirm === "leave" ? "กลับไปหน้าเลือกสวน?" : `ลบสวน “${farm?.name ?? ""}”?`}</h2>
        {confirm === "leave" ? (
          <p id="confirm-text"><b>ผลวิเคราะห์และกราฟที่แสดงอยู่จะหายไป</b> หากต้องการเก็บไว้ ให้กดยกเลิกแล้วส่งออกรายงานก่อน</p>
        ) : (
          <p id="confirm-text"><b>สวนนี้จะหายจากบัญชีของคุณ</b> ข้อมูลที่ Smart Farm IoT ไม่ถูกลบ หากต้องการดูอีกครั้งต้องเพิ่มสวนใหม่</p>
        )}
        <div>
          <button type="button" className="btn" autoFocus onClick={() => confirmBox.current?.close()}>ยกเลิก</button>
          <button type="button" className="btn danger" onClick={confirm === "leave" ? leave : removeFarm}>{confirm === "leave" ? "เปลี่ยนสวน" : "ลบสวน"}</button>
        </div>
      </dialog>

      {exporting && a && (
        <div ref={printRoot} className="print-root" aria-hidden>
          <Report a={a} stage={stage} width={726} print />
        </div>
      )}
    </>
  );
}
