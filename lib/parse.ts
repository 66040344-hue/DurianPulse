import type { Dataset, Rec, Station } from "./types";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (s === "" || s.toLowerCase() === "nan" || s.toLowerCase() === "null") return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

// สูตรเดียวกับ smart-farm-iot: VPD ใบ = es(T−1.5) − es(T)·RH/100  (kPa)
const es = (t: number) => (610.7 * Math.pow(10, (7.5 * t) / (237.3 + t))) / 1000;
export const leafVpd = (t: number | null, rh: number | null) =>
  t === null || rh === null ? null : Math.max(0, Math.round((es(t - 1.5) - es(t) * (rh / 100)) * 1000) / 1000);

const pad = (n: number) => String(n).padStart(2, "0");

function toDateStr(v: unknown): string | null {
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number") {
    // Excel serial date
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  if (typeof v !== "string") return null;
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // d/m/yyyy
  if (m) {
    let y = +m[3];
    if (y > 2400) y -= 543;
    return `${y}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  return null;
}

function toTimeStr(v: unknown): string | null {
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === "number" && v < 1) {
    const mins = Math.round(v * 1440);
    return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
  }
  if (typeof v !== "string") return null;
  const m = v.trim().match(/(\d{1,2}):(\d{2})/);
  return m ? `${pad(+m[1])}:${m[2]}` : null;
}

function makeRec(date: string, time: string, f: Partial<Record<keyof Rec, number | null>>): Rec {
  const temp = f.temp ?? null;
  const rh = f.rh ?? null;
  return {
    ts: `${date} ${time}`,
    date,
    hour: +time.slice(0, 2),
    temp,
    rh,
    vpd: f.vpd ?? leafVpd(temp, rh),
    pressure: f.pressure ?? null,
    wind: f.wind ?? null,
    solar: f.solar ?? null,
    rain: f.rain ?? null,
    dailyRain: f.dailyRain ?? null,
    dailyEto: f.dailyEto ?? null,
    t1: f.t1 ?? null,
    t2: f.t2 ?? null,
    water: f.water ?? null,
  };
}

/** ทำความสะอาด: ลบเวลาซ้ำ, เรียงเวลา, ค่า 0 ทั้งอุณหภูมิและความชื้น = ไม่มีข้อมูล */
export function clean(recs: Rec[]): { recs: Rec[]; notes: string[] } {
  const notes: string[] = [];
  const map = new Map<string, Rec>();
  let dup = 0;
  for (const r of recs) {
    if (map.has(r.ts)) dup++;
    map.set(r.ts, r);
  }
  let zero = 0;
  const out = [...map.values()].sort((a, b) => (a.ts < b.ts ? -1 : 1));
  for (const r of out) {
    if (r.temp === 0 && (r.rh === 0 || r.rh === null)) {
      r.temp = null; r.rh = null; r.vpd = null; zero++;
    }
    if (r.pressure === 0) r.pressure = null;
  }
  if (dup) notes.push(`ตัดข้อมูลเวลาซ้ำ ${dup} แถว`);
  if (zero) notes.push(`พบค่าอุณหภูมิ/ความชื้นเป็น 0 จำนวน ${zero} แถว ถือว่าไม่มีข้อมูล`);
  return { recs: out, notes };
}

// ---------- จาก API ของ smart-farm-iot (ผ่าน /api/sfi) ----------
// weather: [DateTime, Temp, Humid, Pressure, Wind, Solar, Rain, DailyRain]
// tensio: [DateTime, SubID, Tensio1, Tensio2, Qty, Lite]
export function fromSfi(station: Station, weather: (string | null)[][], tensio: (string | null)[][]): Dataset {
  const t = new Map<string, { t1: number | null; t2: number | null; water: number | null }>();
  for (const r of tensio) {
    if (r[1] !== "0" && r[1] !== null && r[1] !== undefined && String(r[1]) !== "0") continue; // ใช้ชุดแรก
    const q = num(r[4]) ?? 0, l = num(r[5]) ?? 0;
    t.set(String(r[0]), { t1: num(r[2]), t2: num(r[3]), water: q * l });
  }
  const recs: Rec[] = [];
  for (const r of weather) {
    const dt = String(r[0] ?? "");
    const date = toDateStr(dt), time = toTimeStr(dt.slice(10));
    if (!date || !time) continue;
    const ten = t.get(dt);
    recs.push(makeRec(date, time, {
      temp: num(r[1]), rh: num(r[2]), pressure: num(r[3]), wind: num(r[4]), solar: num(r[5]),
      rain: num(r[6]), dailyRain: num(r[7]), t1: ten?.t1 ?? null, t2: ten?.t2 ?? null, water: ten?.water ?? null,
    }));
  }
  const c = clean(recs);
  return { station, source: "ดึงจาก Smart Farm IoT", recs: c.recs, notes: c.notes };
}

// ---------- จากไฟล์ ----------
const ALIASES: Record<string, (keyof Rec | "date" | "time" | "datetime" | "name")> = {
  date: "date", time: "time", datetime: "datetime", name: "name", stationname: "name",
  temp: "temp", temperature: "temp", humid: "rh", humidity: "rh", rh: "rh", vpd: "vpd",
  pressure: "pressure", wind: "wind", windspeed: "wind", solar: "solar", solarradiation: "solar",
  rain: "rain", dailyrain: "dailyRain", dailyeto: "dailyEto",
  tensiometer1_1: "t1", tensiometer1_2: "t2", tensio1: "t1", tensio2: "t2", watering1: "water",
};

export function fromTable(rows: unknown[][], fileName: string, sheetName?: string): Dataset | null {
  const hi = rows.findIndex((r) => r.some((c) => typeof c === "string" && /^(temp|humid)/i.test(c.trim())));
  if (hi < 0) return null;
  const head = rows[hi].map((c) => String(c ?? "").trim().toLowerCase().replace(/[\s()°%]/g, ""));
  const col: Partial<Record<string, number>> = {};
  head.forEach((h, i) => { const k = ALIASES[h]; if (k && col[k] === undefined) col[k] = i; });
  if (col.temp === undefined || (col.date === undefined && col.datetime === undefined)) return null;
  const hasTime = col.time !== undefined || col.datetime !== undefined;
  if (!hasTime) return null; // ไฟล์สรุปรายวันไม่ใช้
  let name = sheetName || fileName;
  const recs: Rec[] = [];
  const g = (r: unknown[], k: string) => (col[k] === undefined ? null : num(r[col[k]!]));
  for (const r of rows.slice(hi + 1)) {
    let date: string | null, time: string | null;
    if (col.datetime !== undefined) {
      const v = r[col.datetime];
      date = toDateStr(v);
      time = toTimeStr(v instanceof Date ? v : String(v ?? "").slice(10));
    } else {
      date = toDateStr(r[col.date!]);
      time = toTimeStr(r[col.time!]);
    }
    if (!date || !time) continue;
    if (col.name !== undefined && r[col.name]) name = String(r[col.name]);
    const temp = g(r, "temp"), rh = g(r, "rh");
    recs.push(makeRec(date, time, {
      temp, rh, vpd: leafVpd(temp, rh), pressure: g(r, "pressure"), wind: g(r, "wind"), solar: g(r, "solar"),
      rain: g(r, "rain"), dailyRain: g(r, "dailyRain"), dailyEto: g(r, "dailyEto"),
      t1: g(r, "t1"), t2: g(r, "t2"), water: g(r, "water"),
    }));
  }
  if (!recs.length) return null;
  const c = clean(recs);
  return { station: { name }, source: `ไฟล์ ${fileName}`, recs: c.recs, notes: c.notes };
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const delim = (text.split("\n")[0].match(/;/g)?.length ?? 0) > (text.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export async function fromFile(file: File): Promise<Dataset[]> {
  const out: Dataset[] = [];
  if (/\.(csv|txt)$/i.test(file.name)) {
    const ds = fromTable(parseCsv(await file.text()), file.name);
    if (ds) out.push(ds);
  } else {
    const readExcel = (await import("read-excel-file/browser")).default;
    const sheets = (await readExcel(file)) as { sheet: string; data: unknown[][] }[];
    for (const s of sheets) {
      const ds = fromTable(s.data, file.name, s.sheet);
      if (ds) out.push(ds);
    }
  }
  return out;
}

/** รวมหลายไฟล์ของสถานีเดียวกัน */
export function merge(a: Dataset, b: Dataset): Dataset {
  const c = clean([...a.recs, ...b.recs]);
  return { farmId: a.farmId, station: a.station, source:`${a.source} + ${b.source}`, recs: c.recs, notes: [...new Set([...a.notes, ...b.notes, ...c.notes])] };
}
