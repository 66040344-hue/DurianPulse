"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import AuthForm from "@/components/AuthForm";
import Gate from "@/components/Gate";
import { AddFarm, FarmList, Reconnect } from "@/components/Farms";
import { APP_NAME } from "@/lib/brand";
import { api, ApiError, auth, configured, logout, usernameOf } from "@/lib/client";
import Report from "@/components/Report";
import MobileTop from "@/components/MobileTop";
import { usePhone } from "@/components/usePhone";
import LoadingView, { type Loading } from "@/components/LoadingView";
import ForecastPanel, { useForecast } from "@/components/Forecast";
import { bangkokNow, shiftDate, TEST_DAYS, TRAIN_DAYS } from "@/lib/forecast";
import { analyze, dailyCsv, thRange } from "@/lib/analyze";
import { fromFile, fromSfi, merge } from "@/lib/parse";
import { STAGES, type StageId } from "@/lib/rules";
import { estimateStage, historyStart, observedStage, regionOf, type RainDay } from "@/lib/season";
import { countBack, DRY_LOOKBACK, type Prior } from "@/lib/dry";
import ObservedForm from "@/components/Observed";
import NewYear from "@/components/NewYear";
import type { Dataset, Farm, Observed } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); };

type Rows = { weather: (string | null)[][]; tensio: (string | null)[][] };
const fetchRows = (farmId: string, start: string, end: string) => api<Rows>("/api/sfi", "POST", { action: "data", farmId, start, end });

/* ---------- ดึงข้อมูลแบบเบา: แบ่งเป็นบล็อก 10 วันตามปฏิทินคงที่ + จำไว้ + ดึงพร้อมกัน ---------- */
const BLOCK = 10;
const EPOCH = Date.UTC(2000, 0, 1);
const dayNo = (s: string) => Math.floor((Date.parse(s + "T00:00:00Z") - EPOCH) / 864e5);
const fromNo = (n: number) => new Date(EPOCH + n * 864e5).toISOString().slice(0, 10);
const LIVE_TTL = 5 * 60 * 1000; // บล็อกที่มีวันนี้อยู่ ข้อมูลยังเพิ่มได้ จึงจำไว้แค่ 5 นาที
const PARALLEL = 3;
const blockCache = new Map<string, { at: number; p: Promise<Rows> }>();

/** บล็อกเดียวกันใช้ซ้ำได้ทั้งตอนเปลี่ยนช่วงวันที่และตอนดึงข้อมูลล่าสุดให้การพยากรณ์ */
function blockRows(farmId: string, b: number, cap: string): Promise<Rows> {
  const s = fromNo(b * BLOCK), full = fromNo(b * BLOCK + BLOCK - 1);
  const e = full > cap ? cap : full;
  const key = `${farmId}|${s}|${e}`;
  const live = full >= cap;
  const hit = blockCache.get(key);
  if (hit && (!live || Date.now() - hit.at < LIVE_TTL)) return hit.p;
  const p = fetchRows(farmId, s, e);
  blockCache.set(key, { at: Date.now(), p });
  p.catch(() => blockCache.delete(key)); // ล้มเหลวแล้วไม่จำ เพื่อให้ลองใหม่ได้
  return p;
}

/** ดึงแถวข้อมูลของช่วง [start, end] (อาจเกินช่วงเล็กน้อยตามขอบบล็อก ให้กรองหลังแปลง) */
async function rowsFor(farmId: string, start: string, end: string, onProgress?: (done: number, total: number, next: string) => void): Promise<Rows> {
  const today = iso(new Date());
  const cap = end > today ? end : today;
  const first = Math.floor(dayNo(start) / BLOCK), last = Math.floor(dayNo(end) / BLOCK);
  const ids = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const out: Rows[] = new Array(ids.length);
  let next = 0, done = 0;
  const label = (b: number) => thRange(fromNo(Math.max(b * BLOCK, dayNo(start))), fromNo(Math.min(b * BLOCK + BLOCK - 1, dayNo(end))));
  onProgress?.(0, ids.length, label(ids[0]));
  const worker = async () => {
    while (next < ids.length) {
      const i = next++;
      out[i] = await blockRows(farmId, ids[i], cap);
      done++;
      onProgress?.(done, ids.length, done < ids.length ? label(ids[Math.min(next, ids.length - 1)]) : "");
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, ids.length) }, worker));
  return { weather: out.flatMap((r) => r.weather), tensio: out.flatMap((r) => r.tensio) };
}

/** ลืมบล็อกที่ยังมีข้อมูลเพิ่มได้ (มีวันนี้อยู่) เพื่อให้ปุ่มรีเฟรชดึงใหม่จริง */
function dropLive(farmId: string) {
  const today = iso(new Date());
  for (const key of blockCache.keys()) {
    const [id, , e] = key.split("|");
    if (id === farmId && e >= today) blockCache.delete(key);
  }
}

/** ตัดข้อมูลให้อยู่ในช่วงที่ขอ */
const clip = (d: Dataset, start: string, end: string): Dataset => ({ ...d, recs: d.recs.filter((r) => r.date >= start && r.date <= end) });

/** นับวันแล้งก่อนวันที่ before จากข้อมูลจริงของสถานี ดึงย้อนทีละ 30 วันจนพบวันฝน */
async function priorDry(f: Farm, before: string): Promise<Prior> {
  let acc: Prior = { days: 0, open: true };
  for (let back = 0; back < DRY_LOOKBACK; back += 30) {
    const end = addDays(before, -back - 1), start = addDays(end, -29);
    const { weather, tensio } = await rowsFor(f.id, start, end);
    const got = weather.length ? clip(fromSfi(f.station, weather, tensio), start, end) : null;
    const days = got?.recs.length ? analyze(got).days : [];
    const { done, ...next } = countBack(days, start, end, acc);
    if (done) return next;
    acc = next;
  }
  return acc;
}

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
  const [admin, setAdmin] = useState(false);
  const phone = usePhone();
  useEffect(() => { api<{ admin: boolean }>("/api/admin/me").then((r) => setAdmin(r.admin)).catch(() => {}); }, []);
  const [tab, setTab] = useState<"farm" | "file">("farm");
  const [farms, setFarms] = useState<Farm[] | null>(null); // null = ยังโหลดไม่เสร็จ
  const [farmId, setFarmId] = useState("");
  const [adding, setAdding] = useState(false);
  const [reconnect, setReconnect] = useState("");
  const [picking, setPicking] = useState(false); // true = เลือกสวนแล้ว กำลังเลือกช่วงข้อมูลก่อนโหลด
  const [confirm, setConfirm] = useState<"leave" | "delete">("leave");
  // ช่วงเริ่มต้นที่เลือกไว้ให้: 30 วันล่าสุด (ผู้ใช้เปลี่ยนได้ก่อนโหลด และหลังโหลดแล้ว)
  const [start, setStart] = useState(addDays(today, -29));
  const [end, setEnd] = useState(today);
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState<Loading | null>(null);
  const [err, setErr] = useState("");
  const [sets, setSets] = useState<Dataset[]>([]);
  const [cur, setCur] = useState(0);
  // ค่าที่เลือกเองล่าสุด ใช้เมื่อจังหวัดของสถานียังคำนวณระยะอัตโนมัติไม่ได้
  const [manual, setManual] = useState<StageId>("induce");
  // ระยะต้นของสวนที่เปิดอยู่: "auto" = คำนวณจากภูมิภาคและข้อมูลสถานี
  const [choice, setChoice] = useState<StageId | "auto">("auto");
  const [history, setHistory] = useState<{ farmId: string; days: RainDay[] | null } | null>(null);
  const [exporting, setExporting] = useState<null | { kind: "pdf" | "png"; only?: number }>(null);
  const [w, setW] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const printRoot = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const confirmBox = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try { const s = localStorage.getItem("stage"); if (STAGES.some((x) => x.id === s)) setManual(s as StageId); localStorage.removeItem("sfi-user"); } catch {}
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
  const base = useMemo(() => (ds && ds.recs.length ? analyze(ds) : null), [ds]);
  // ช่วงที่ดูแล้งตั้งแต่วันแรก: นับต่อย้อนหลังจากข้อมูลจริงของสถานี
  const [prior, setPrior] = useState<{ key: string; v: Prior } | null>(null);
  const viewFrom = base?.summary.from;
  const priorFarm = farms?.find((f) => f.id === ds?.farmId);
  const firstRain = base?.days.find((d) => d.rain !== null)?.rain;
  const priorKey = priorFarm && firstRain != null && firstRain < 1 ? `${priorFarm.id}|${viewFrom}` : "";
  useEffect(() => {
    if (!priorKey || !priorFarm || !viewFrom) return;
    let stale = false;
    priorDry(priorFarm, viewFrom).then((v) => { if (!stale) setPrior({ key: priorKey, v }); }).catch(() => {});
    return () => { stale = true; };
  }, [priorKey]);
  const a = useMemo(() => (base && ds && prior && prior.key === priorKey ? analyze(ds, prior.v) : base), [base, prior, priorKey]);
  const hasData = !!a;

  /** ข้อมูลสถานีล่าสุดสำหรับการพยากรณ์ ไม่ขึ้นกับช่วงวันที่ที่เลือกดู */
  async function loadRecent(d: Dataset): Promise<Dataset | null> {
    const f = farms?.find((x) => x.id === d.farmId);
    // ข้อมูลจากไฟล์ที่ไม่ตรงกับสวนใด: ใช้เท่าที่มีในไฟล์
    if (!f) return d;
    const to = bangkokNow().slice(0, 10);
    let from = shiftDate(to, -(TRAIN_DAYS + TEST_DAYS));
    // ยืดย้อนไปถึงวันฝนล่าสุด เพื่อให้พยากรณ์นับวันแล้งต่อจากตัวเลขจริง
    // ถ้านับย้อนไม่สำเร็จ ยังพยากรณ์ได้ตามปกติ (ตัวเลขแล้งจะแสดงเป็น "อย่างน้อย")
    const before: Prior = await priorDry(f, from).catch(() => ({ days: 0, open: true }));
    if (before.from) from = shiftDate(before.from, -1);
    // บล็อกที่ดึงไว้แล้วตอนเปิดดูข้อมูลจะถูกใช้ซ้ำ ไม่ต้องดึงใหม่
    const { weather, tensio } = await rowsFor(f.id, from, to);
    const recent = weather.length ? clip(fromSfi(f.station, weather, tensio), from, to) : null;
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

  /* ---------- ระยะต้น ---------- */
  const place = ds?.farmId ?? ds?.station.name ?? "";
  const region = ds ? regionOf(ds.station.province) : null;
  const rainFarm = farms?.find((f) => f.id === ds?.farmId)?.id;

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("stage:" + place); } catch {}
    setChoice(STAGES.some((x) => x.id === saved) ? (saved as StageId) : "auto");
  }, [place]);

  // ดึงฝนย้อนหลังของฤดูนี้จากสถานีอยู่เบื้องหลัง เพื่อหาช่วงแล้งที่ชักนำดอก
  useEffect(() => {
    const from = rainFarm && region ? historyStart(today, region) : null;
    const f = farms?.find((x) => x.id === rainFarm);
    if (!from || !f) return;
    let stale = false;
    rowsFor(f.id, from, today).then(({ weather, tensio }) => {
      const days = weather.length ? analyze(clip(fromSfi(f.station, weather, tensio), from, today)).days : [];
      if (!stale) setHistory({ farmId: f.id, days });
    }).catch(() => { if (!stale) setHistory({ farmId: f.id, days: null }); });
    return () => { stale = true; };
  }, [rainFarm, region, today]);

  const rain = history && history.farmId === rainFarm ? history.days : undefined;
  const shownObserved = farms?.find((f) => f.id === ds?.farmId)?.observed;
  // ลำดับความเชื่อถือ: วันที่สังเกตจริง > ช่วงแล้งที่สถานีวัด > ปฏิทินภาค
  const estimate = useMemo(() => observedStage(today, shownObserved) ?? (region ? estimateStage(today, region, rain ?? undefined) : null), [shownObserved, region, today, rain]);
  const observedUsed = estimate?.from === "observed";
  const stage: StageId = estimate ? (choice === "auto" ? estimate.stage : choice) : (choice === "auto" ? manual : choice);
  const checking = !observedUsed && !!(rainFarm && region && historyStart(today, region) && rain === undefined);
  const stageNote = !estimate ? "ยังคำนวณอัตโนมัติไม่ได้สำหรับจังหวัดของสถานีนี้ กรุณาเลือกเอง"
    : choice !== "auto" ? "เลือกเอง"
    : [
      `${observedUsed ? "คำนวณจาก" : "ประมาณอัตโนมัติจาก"}${estimate.basis}`,
      observedUsed ? "" : checking ? "กำลังตรวจข้อมูลฝนของสถานี" : rain === null ? "ดึงข้อมูลฝนของสถานีไม่สำเร็จ" : "",
      region === "east" ? "" : "เกณฑ์และคำแนะนำยังอ้างอิงภาคตะวันออก",
      observedUsed ? "" : "บันทึกวันเห็นตาดอกหรือดอกบานเพื่อให้ตรงกับต้นจริง",
    ].filter(Boolean).join(" · ");

  /** เก็บวันที่สังเกตไว้กับสวนในบัญชี แล้วกลับไปใช้โหมดอัตโนมัติ */
  async function saveObserved(farmId: string, observed: Observed) {
    const r = await api<{ observed: Observed }>(`/api/farms/${farmId}`, "PATCH", { observed });
    setFarms((list) => list?.map((f) => (f.id === farmId ? { ...f, observed: r.observed } : f)) ?? list);
    pickStage("auto");
  }

  function pickStage(s: StageId | "auto") {
    setChoice(s);
    try {
      if (s === "auto") return localStorage.removeItem("stage:" + place);
      setManual(s);
      localStorage.setItem("stage", s);
      localStorage.setItem("stage:" + place, s);
    } catch {}
  }

  function show(list: Dataset[]) {
    setSets(list); setCur(0);
    window.scrollTo({ top: 0 });
  }

  /** กลับหน้าเลือกสวน: ล้างผลวิเคราะห์ที่แสดงอยู่ */
  function leave() {
    confirmBox.current?.close();
    setSets([]); setCur(0); setW(0);
    setPicking(false); setErr("");
    window.scrollTo({ top: 0 });
  }

  /** แจ้งว่าเริ่มวิเคราะห์ แล้วรอให้หน้าจอวาดข้อความก่อนเริ่มคำนวณ */
  async function startAnalyze(info: Loading) {
    setLoading({ ...info, phase: "analyze" });
    await new Promise((r) => setTimeout(r, 120));
  }

  async function pull(target: Farm | undefined = farm, from = start, to = end) {
    if (!target) return;
    const farm = target;
    const st = farm.station;
    if (!from || !to) return setErr("กรุณาเลือกวันที่ให้ครบ");
    if (from > to) return setErr("วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด");
    setErr("");
    const soil = (st.tensioQty ?? 0) > 0;
    const info: Loading = {
      title: farm.name, subtitle: thRange(from, to), phase: "read", done: 0, total: 1,
      readLabel: soil ? "ดึงข้อมูลอากาศและความชื้นดิน" : "ดึงข้อมูลอากาศ", detail: "",
    };
    window.scrollTo({ top: 0 });
    try {
      const { weather, tensio } = await rowsFor(farm.id, from, to, (done, total, next) =>
        setLoading({ ...info, done, total, detail: done < total ? `ช่วง ${next} · เสร็จแล้ว ${done} จาก ${total} ชุด` : `ครบ ${total} ชุด` }));
      const ds = weather.length ? clip(fromSfi(st, weather, tensio), from, to) : null;
      if (!ds?.recs.length) throw new Error("ไม่พบข้อมูลในช่วงวันที่นี้");
      await startAnalyze({ ...info, done: 1, total: 1 });
      // ตั้งช่วงวันที่เมื่อโหลดสำเร็จ ถ้าล้มเหลว ปุ่มช่วงวันจะยังตรงกับข้อมูลที่แสดงอยู่
      setStart(from); setEnd(to);
      show([{ ...ds, farmId: farm.id }]);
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
        // โหลดตัวส่งออก (html-to-image, jsPDF, JSZip) เฉพาะตอนกดส่งออก
        const { exportPdf, exportPng } = await import("@/lib/export");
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
      {/* อยู่ที่นี่ตลอด จึงเด้งครั้งเดียวตอนเข้าหน้าเลือกสวน ไม่เด้งซ้ำเมื่อกดกลับมาเปลี่ยนสวน */}
      <NewYear uid={user.uid} />

      {a && phone ? (
        <MobileTop a={a} title={shownFarm?.name ?? a.ds.station.name} stage={stage} canFetch={!!shownFarm}
          choice={estimate ? choice : stage} autoStage={estimate?.stage} stageNote={stageNote}
          observed={shownFarm?.observed} onObserved={shownFarm ? (o) => saveObserved(shownFarm.id, o) : undefined}
          start={start} end={end} today={today} presets={presets} busy={!!busy} loading={!!loading} sets={sets} cur={cur}
          onRange={(from, to) => shownFarm && pull(shownFarm, from, to)}
          onRefresh={() => { if (shownFarm) { dropLive(shownFarm.id); pull(shownFarm); } }}
          onStage={pickStage} onSet={setCur} onExport={doExport} onCsv={csv} onLeave={() => ask("leave")} />
      ) : (
      <header className={a || loading ? "top compact" : "top"}>
        <div className="wrap">
          {loading && !a ? (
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
                <button type="button" className="btn ghost" aria-haspopup="dialog" disabled={!!busy || !!loading} onClick={() => ask("leave")}>เปลี่ยนสวน</button>
                <details className={loading ? "menu off" : "menu"} ref={menu}>
                  <summary className="btn light">ส่งออก</summary>
                  <div>
                    <button type="button" onClick={() => doExport("pdf")} disabled={!!busy}>รายงาน PDF</button>
                    <button type="button" onClick={() => doExport("png")} disabled={!!busy}>รูปทุกหน้า (.zip)</button>
                    {[1, 2, 3, 4].map((n) => <button type="button" key={n} onClick={() => doExport("png", n)} disabled={!!busy}>รูปหน้า {n}</button>)}
                    <button type="button" onClick={csv}>ข้อมูลรายวัน (CSV)</button>
                  </div>
                </details>
              </div>
              {/* แถบตั้งค่าการดู: ช่วงวันที่ + ระยะต้น อยู่ในส่วนหัวเพื่อไม่ต้องมีกรอบแยก */}
              <form className="ctx" aria-busy={!!loading} onSubmit={(e) => { e.preventDefault(); if (shownFarm && !loading) pull(shownFarm); }}>
                <fieldset disabled={!!loading}>
                {shownFarm && (
                  <>
                    <div className="ctx-seg" role="group" aria-label="ช่วงวันที่แบบลัด">
                      {presets.map((p) => {
                        const on = start === p.start && end === today;
                        return <button type="button" key={p.name} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setStart(p.start); setEnd(today); }}>{p.name}</button>;
                      })}
                    </div>
                    <label className="date"><span>ตั้งแต่</span><input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} /></label>
                    <label className="date"><span>ถึง</span><input type="date" value={end} min={start} max={today} onChange={(e) => setEnd(e.target.value)} /></label>
                    <button type="submit" className="btn light" disabled={!!busy || (start === a.summary.from && end === a.summary.to)}>ดูช่วงนี้</button>
                  </>
                )}
                <label className="stage"><span>ระยะต้นตอนนี้</span>
                  <select value={estimate ? choice : stage} title={stageNote} onChange={(e) => pickStage(e.target.value as StageId | "auto")}>
                    {estimate && <option value="auto">อัตโนมัติ: {STAGES.find((x) => x.id === estimate.stage)!.short}</option>}
                    {STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                {sets.length > 1 && (
                  <label className="stage"><span>ชุดข้อมูล</span><select value={cur} onChange={(e) => setCur(+e.target.value)}>{sets.map((d, i) => <option key={i} value={i}>{d.station.name}</option>)}</select></label>
                )}
                </fieldset>
                <p className="stage-note">{stageNote}</p>
              </form>
              {shownFarm && (
                <details className="obs">
                  <summary>บันทึกวันเห็นตาดอก / ดอกบาน</summary>
                  <ObservedForm key={shownFarm.id} value={shownFarm.observed} today={today} onSave={(o) => saveObserved(shownFarm.id, o)} />
                </details>
              )}
            </>
          ) : (
            <Intro>
              <div className="account">
                <span>ผู้ใช้ <b>{usernameOf(user)}</b></span>
                {admin && <a className="btn ghost" href="/admin">จัดการผู้ใช้</a>}
                <button type="button" className="btn ghost" onClick={() => logout()}>ออกจากระบบ</button>
              </div>
            </Intro>
          )}
        </div>
      </header>
      )}

      <main className={a && phone ? "app m-app" : "app"}>
        {a && !loading && messages}

        {loading && !a && <LoadingView {...loading} />}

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
                  {farm && picking ? (
                    <>
                      <div className="picked">
                        <div><b>{farm.name}</b><small>{farm.station.name}</small></div>
                        <button type="button" className="link" disabled={!!busy} onClick={() => { setPicking(false); setReconnect(""); setErr(""); }}>เปลี่ยนสวน</button>
                      </div>
                      {reconnect === farm.id ? (
                        <Reconnect key={farm.id} farm={farm} onDone={() => { setReconnect(""); pull(); }} />
                      ) : (
                        <form className="form step" onSubmit={(e) => { e.preventDefault(); pull(); }}>
                          <div className="chips wide" role="group" aria-label="ช่วงวันที่แบบลัด">
                            {presets.map((p) => {
                              const on = start === p.start && end === today;
                              return <button type="button" key={p.name} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setStart(p.start); setEnd(today); }}>{p.name}</button>;
                            })}
                          </div>
                          <label>ตั้งแต่<input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} /></label>
                          <label>ถึง<input type="date" value={end} min={start} max={today} onChange={(e) => setEnd(e.target.value)} /></label>
                          <button type="submit" className="btn primary big" disabled={!!busy}>โหลดข้อมูล</button>
                        </form>
                      )}
                    </>
                  ) : (
                    <>
                      <FarmList farms={farms} selected={farmId} disabled={!!busy} onSelect={pickFarm} />
                      <button type="button" className="btn add" disabled={!!busy} onClick={() => { setErr(""); setAdding(true); }}>+ เพิ่มสวน</button>
                      {farm && (
                        <div className="form step">
                          <button type="button" className="btn primary big" disabled={!!busy} onClick={() => { setErr(""); setPicking(true); }}>ดูข้อมูลสวน</button>
                        </div>
                      )}
                      {farm && <button type="button" className="link block-link" aria-haspopup="dialog" disabled={!!busy} onClick={() => ask("delete")}>ลบสวน “{farm.name}”</button>}
                    </>
                  )}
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
          <div ref={box} className={loading ? "webwrap refreshing" : "webwrap"} aria-busy={!!loading}>
            {/* เปลี่ยนช่วงข้อมูล: ส่วนหัวและแท็บอยู่ที่เดิม แสดงความคืบหน้าเฉพาะส่วนเนื้อหา */}
            {loading && <div className="refresh-layer"><LoadingView {...loading} compact /></div>}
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
