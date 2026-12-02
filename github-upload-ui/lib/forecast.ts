/**
 * พยากรณ์ล่วงหน้า ปรับแก้ด้วยข้อมูลสถานีจริง
 * 1) หาส่วนต่าง (ค่าจริง − พยากรณ์ที่ออกล่วงหน้า 1 วัน) แยกตามชั่วโมง จาก 7 วันก่อนหน้า
 * 2) ทดสอบย้อนหลังแบบเดินหน้า: ทำนายแต่ละวันโดยใช้เฉพาะข้อมูลก่อนวันนั้น
 * 3) นำส่วนต่างไปแก้พยากรณ์ข้างหน้า
 */
import { analyze } from "./analyze";
import { leafVpd } from "./parse";
import type { Dataset, Day } from "./types";

export type FcRow = { t: string; temp: number | null; rh: number | null; rain: number | null; prob: number | null; wind: number | null; solar: number | null; eto: number | null };
export type FcRaw = { forecast: FcRow[]; previous: FcRow[] };

export const TRAIN_DAYS = 7;
export const TEST_DAYS = 7;
/** เกณฑ์ความคลาดเคลื่อนเฉลี่ยที่ยอมรับ (ข้อเสนอเริ่มต้น ปรับได้) */
export const LIMITS = { temp: 1.5, rh: 8 };
/** จำนวนชั่วโมงขั้นต่ำสำหรับการปรับแก้และการทดสอบ */
const MIN_TRAIN = 72;
const MIN_TEST = 72;

type Key = "temp" | "rh";
type Obs = { temp: number | null; rh: number | null; wind: number | null; solar: number | null };

export type Score = {
  mae: number; raw: number; persist: number | null; n: number;
  /** ใช้ค่าที่ปรับแก้หรือพยากรณ์ดิบ */
  useCorrection: boolean;
  pass: boolean;
};

export type FcDay = {
  date: string; tmin: number | null; tmax: number | null; rhmin: number | null; vpdmax: number | null;
  vpdHours16: number; wetHours: number; rain: number; prob: number | null; eto: number; windMax: number | null;
};
export type FcHour = { t: string; hour: number; temp: number | null; rh: number | null; vpd: number | null; rain: number; prob: number | null; wind: number | null };

const H = 3600000;
const ms = (t: string) => Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +t.slice(11, 13) || 0, +t.slice(14, 16) || 0);
const key = (m: number) => new Date(m).toISOString().slice(0, 16).replace("T", " ");
export const shiftDate = (d: string, n: number) => key(ms(d) + n * 24 * H).slice(0, 10);

/** เวลาปัจจุบันของประเทศไทย รูปแบบ "YYYY-MM-DD HH:mm" */
export const bangkokNow = (now = Date.now()) => key(now + 7 * H);

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r = (v: number | null, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
const nums = (a: (number | null)[]) => a.filter((v): v is number => v !== null);

/** รวมค่าจริงเป็นรายชั่วโมง ให้ตรงกับเวลาของพยากรณ์ (แสงเป็นค่าเฉลี่ยของชั่วโมงก่อนหน้า) */
function hourlyObs(ds: Dataset): Map<string, Obs> {
  const inst = new Map<string, Dataset["recs"]>(), prev = new Map<string, number[]>();
  for (const rec of ds.recs) {
    const m = ms(rec.ts);
    const near = key(Math.round(m / H) * H), next = key(Math.ceil(m / H) * H);
    (inst.get(near) ?? inst.set(near, []).get(near)!).push(rec);
    if (rec.solar !== null) (prev.get(next) ?? prev.set(next, []).get(next)!).push(rec.solar);
  }
  const step = ds.recs.length > 1 ? Math.max(1, (ms(ds.recs[1].ts) - ms(ds.recs[0].ts)) / 60000) : 10;
  const need = Math.max(1, Math.floor(30 / step)); // ต้องมีข้อมูลอย่างน้อยครึ่งชั่วโมง
  const out = new Map<string, Obs>();
  for (const [t, rs] of inst) {
    const pick = (k: "temp" | "rh" | "wind") => { const a = nums(rs.map((x) => x[k])); return a.length >= need ? mean(a) : null; };
    const sol = prev.get(t);
    out.set(t, { temp: pick("temp"), rh: pick("rh"), wind: pick("wind"), solar: sol && sol.length >= need ? mean(sol) : null });
  }
  return out;
}

/** ส่วนต่างตามชั่วโมงของวัน (ค่ากลาง รวมชั่วโมงข้างเคียง) จากข้อมูลช่วง [from, to) */
function hourlyBias(k: Key, obs: Map<string, Obs>, prev: Map<string, FcRow>, from: string, to: string) {
  const byHour: number[][] = Array.from({ length: 24 }, () => []);
  let n = 0;
  for (const [t, o] of obs) {
    if (t < from || t >= to) continue;
    const f = prev.get(t)?.[k], v = o[k];
    if (f === null || f === undefined || v === null) continue;
    byHour[+t.slice(11, 13)].push(v - f); n++;
  }
  const all = median(byHour.flat()) ?? 0;
  const bias = byHour.map((_, h) => {
    const pool = [...byHour[(h + 23) % 24], ...byHour[h], ...byHour[(h + 1) % 24]];
    return pool.length >= 6 ? median(pool)! : all;
  });
  return { bias, n };
}

const clampRh = (v: number) => Math.max(0, Math.min(100, v));
const apply = (k: Key, v: number, bias: number) => (k === "rh" ? clampRh(v + bias) : v + bias);

function backtest(k: Key, obs: Map<string, Obs>, prev: Map<string, FcRow>, today: string): Score | null {
  const eC: number[] = [], eR: number[] = [], eP: number[] = [];
  for (let i = TEST_DAYS; i >= 1; i--) {
    const day = shiftDate(today, -i);
    const train = hourlyBias(k, obs, prev, shiftDate(day, -TRAIN_DAYS), day);
    if (train.n < MIN_TRAIN) continue;
    for (let h = 0; h < 24; h++) {
      const t = `${day} ${String(h).padStart(2, "0")}:00`;
      const v = obs.get(t)?.[k], f = prev.get(t)?.[k];
      if (v === null || v === undefined || f === null || f === undefined) continue;
      eC.push(Math.abs(apply(k, f, train.bias[h]) - v));
      eR.push(Math.abs(f - v));
      const y = obs.get(key(ms(t) - 24 * H))?.[k];
      if (y !== null && y !== undefined) eP.push(Math.abs(y - v));
    }
  }
  if (eC.length < MIN_TEST) return null;
  const corrected = mean(eC)!, raw = mean(eR)!, persist = mean(eP);
  const useCorrection = corrected <= raw;
  const mae = useCorrection ? corrected : raw;
  return { mae, raw, persist, n: eC.length, useCorrection, pass: mae <= LIMITS[k] && (persist === null || mae < persist) };
}

export function buildForecast(raw: FcRaw, station: Dataset | null, now: string) {
  const today = now.slice(0, 10);
  const prev = new Map(raw.previous.map((x) => [x.t, x]));
  const past = station ? { ...station, recs: station.recs.filter((x) => x.ts <= now) } : null;
  const obs = past?.recs.length ? hourlyObs(past) : new Map<string, Obs>();
  const stationDays: Day[] = past?.recs.length ? analyze(past).days : [];
  const lastObs = past?.recs.length ? past.recs[past.recs.length - 1].ts : null;
  const ageHours = lastObs ? (ms(now) - ms(lastObs)) / H : null;
  const stale = ageHours === null || ageHours > 48;

  /* ---------- ปรับแก้อุณหภูมิและความชื้น ---------- */
  const from = shiftDate(today, -TRAIN_DAYS);
  const fit = (k: Key) => {
    const b = hourlyBias(k, obs, prev, from, now);
    const score = stale ? null : backtest(k, obs, prev, today);
    const applied = !stale && b.n >= MIN_TRAIN && (score?.useCorrection ?? true);
    return { bias: applied ? b.bias : Array<number>(24).fill(0), applied, hours: b.n, score };
  };
  const temp = fit("temp"), rh = fit("rh");

  /** ลมในสวนต่างจากพยากรณ์ที่ความสูง 10 ม. มาก จึงปรับด้วยอัตราส่วน */
  let sumObs = 0, sumFc = 0, windHours = 0;
  for (const [t, o] of obs) {
    const f = prev.get(t)?.wind;
    if (t < from || o.wind === null || f === null || f === undefined) continue;
    sumObs += o.wind; sumFc += f; windHours++;
  }
  const windRatio = !stale && windHours >= MIN_TRAIN && sumFc > 0 ? Math.max(0.05, Math.min(2, sumObs / sumFc)) : null;

  const calibrated = temp.applied || rh.applied;
  const tested = !!(temp.score && rh.score);
  const wetThr = station && stationDays.length ? analyze(past!).summary.wetThr : 90;

  const hours: FcHour[] = raw.forecast.filter((x) => x.t.slice(0, 10) >= today).map((x) => {
    const h = +x.t.slice(11, 13);
    const t = x.temp === null ? null : apply("temp", x.temp, temp.bias[h]);
    const u = x.rh === null ? null : apply("rh", x.rh, rh.bias[h]);
    return { t: x.t, hour: h, temp: r(t), rh: r(u), vpd: r(leafVpd(t, u), 2), rain: x.rain ?? 0, prob: x.prob, wind: x.wind === null ? null : r(x.wind * (windRatio ?? 1)) };
  });

  const days: FcDay[] = [...new Set(hours.map((x) => x.t.slice(0, 10)))].map((date) => {
    const hs = hours.filter((x) => x.t.startsWith(date));
    const rows = raw.forecast.filter((x) => x.t.startsWith(date));
    const T = nums(hs.map((x) => x.temp)), U = nums(hs.map((x) => x.rh)), V = nums(hs.map((x) => x.vpd)), P = nums(hs.map((x) => x.prob)), W = nums(hs.map((x) => x.wind));
    return {
      date, tmin: T.length ? Math.min(...T) : null, tmax: T.length ? Math.max(...T) : null, rhmin: U.length ? Math.min(...U) : null,
      vpdmax: V.length ? Math.max(...V) : null, vpdHours16: V.filter((v) => v > 1.6).length, wetHours: U.filter((v) => v >= wetThr).length,
      rain: r(hs.reduce((s, x) => s + x.rain, 0))!, prob: P.length ? Math.max(...P) : null,
      eto: r(nums(rows.map((x) => x.eto)).reduce((s, x) => s + x, 0))!, windMax: W.length ? Math.max(...W) : null,
    };
  });

  /* ---------- ฝน: เทียบพยากรณ์ล่วงหน้า 1 วันกับค่าจริงรายวัน (ฝน ≥1 มม. = มีฝน) ---------- */
  const rainTest = { n: 0, hit: 0, missed: 0, falseAlarm: 0 };
  for (let i = TEST_DAYS; i >= 1; i--) {
    const date = shiftDate(today, -i);
    const day = stationDays.find((d) => d.date === date);
    const fc = raw.previous.filter((x) => x.t.startsWith(date) && x.rain !== null);
    if (!day || day.rain === null || day.coverage < 0.8 || fc.length < 24) continue;
    const real = day.rain >= 1, guess = fc.reduce((s, x) => s + x.rain!, 0) >= 1;
    rainTest.n++;
    if (real === guess) rainTest.hit++; else if (real) rainTest.missed++; else rainTest.falseAlarm++;
  }

  /* ---------- วันแล้งต่อเนื่องจนถึงเมื่อวาน ---------- */
  let dryNow = 0, dryOpen = false, expect = shiftDate(today, -1);
  const byDate = new Map(stationDays.map((d) => [d.date, d]));
  const todayRain = byDate.get(today)?.rain ?? 0;
  while (true) {
    const d = byDate.get(expect);
    if (!d || d.rain === null) { dryOpen = dryNow > 0; break; } // ข้อมูลหมดก่อนพบวันฝน = อย่างน้อยเท่านี้
    if (d.rain >= 1) break;
    dryNow++; expect = shiftDate(expect, -1);
  }
  const dryKnown = byDate.has(shiftDate(today, -1));

  /* ---------- ค่าจริงรายวันก่อนหน้า สำหรับกราฟ ---------- */
  const actual = stationDays.filter((d) => d.date >= shiftDate(today, -TRAIN_DAYS) && d.date < today);

  return {
    now, today, lastObs, ageHours, stale, calibrated, tested, wetThr,
    temp, rh, windRatio, hours, days, actual, rainTest,
    dry: { known: dryKnown, now: dryNow, open: dryOpen, todayRain },
    soil: stationDays.length ? [...stationDays].reverse().find((d) => d.t1 !== null) ?? null : null,
  };
}

export type Forecast = ReturnType<typeof buildForecast>;
