import type { Prior } from "./dry";
import type { Dataset, Day, Rec } from "./types";

export const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
export const thDate = (d: string, year = false) => {
  const [y, m, dd] = d.split("-").map(Number);
  return `${dd} ${TH_MONTH[m - 1]}${year ? " " + (y + 543) : ""}`;
};
export const thRange = (a: string, b: string) => {
  const [ya, ma] = a.split("-").map(Number), [yb, mb] = b.split("-").map(Number);
  if (ya === yb && ma === mb) return `${+a.slice(8)}–${+b.slice(8)} ${TH_MONTH[ma - 1]} ${ya + 543}`;
  return `${thDate(a, ya !== yb)} – ${thDate(b, true)}`;
};
export const r1 = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const vals = (rs: Rec[], k: keyof Rec) => rs.map((r) => r[k]).filter((v): v is number => typeof v === "number");
const minv = (a: number[]) => (a.length ? Math.min(...a) : null);
const maxv = (a: number[]) => (a.length ? Math.max(...a) : null);

const toMin = (ts: string) => {
  const [d, t] = ts.split(" ");
  const [y, m, dd] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return Date.UTC(y, m - 1, dd, h, mi) / 60000;
};

export function intervalMinutes(recs: Rec[]): number {
  const diffs: number[] = [];
  for (let i = 1; i < Math.min(recs.length, 2000); i++) {
    const d = toMin(recs[i].ts) - toMin(recs[i - 1].ts);
    if (d > 0) diffs.push(d);
  }
  diffs.sort((a, b) => a - b);
  return diffs.length ? diffs[Math.floor(diffs.length / 2)] : 10;
}

// ---------- ETo FAO-56 Penman-Monteith รายวัน ----------
const e0 = (t: number) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3));
export function etoPM(p: { tmax: number; tmin: number; rhmax: number; rhmin: number; u2: number; rs: number; lat: number; doy: number; pKpa: number }) {
  const T = (p.tmax + p.tmin) / 2;
  const delta = (4098 * e0(T)) / (T + 237.3) ** 2;
  const gamma = 0.000665 * p.pKpa;
  const esv = (e0(p.tmax) + e0(p.tmin)) / 2;
  const ea = (e0(p.tmin) * (Math.min(100, p.rhmax) / 100) + e0(p.tmax) * (p.rhmin / 100)) / 2;
  const J = p.doy, phi = (p.lat * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * J) / 365);
  const dec = 0.409 * Math.sin((2 * Math.PI * J) / 365 - 1.39);
  const ws = Math.acos(-Math.tan(phi) * Math.tan(dec));
  const Ra = ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.sin(ws));
  const Rso = 0.75 * Ra;
  const Rns = 0.77 * p.rs;
  const ratio = Math.min(1, p.rs / Rso);
  const Rnl = 4.903e-9 * (((p.tmax + 273.16) ** 4 + (p.tmin + 273.16) ** 4) / 2) * (0.34 - 0.14 * Math.sqrt(Math.max(ea, 0))) * (1.35 * ratio - 0.35);
  const Rn = Rns - Rnl;
  const et = (0.408 * delta * Rn + gamma * (900 / (T + 273)) * p.u2 * (esv - ea)) / (delta + gamma * (1 + 0.34 * p.u2));
  return Math.max(0, et);
}
const doyOf = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(y, 0, 0)) / 86400000);
};

export type Analysis = ReturnType<typeof analyze>;

/** prior = ช่วงแล้งที่ต่อเนื่องมาก่อนวันแรกของชุดข้อมูล (ไม่ส่งมา = ไม่รู้) */
export function analyze(ds: Dataset, prior?: Prior) {
  const recs = ds.recs;
  const step = intervalMinutes(recs);
  const perDay = 1440 / step;
  const rhAll = vals(recs, "rh");
  const rhCap = maxv(rhAll) ?? 100;
  const wetThr = rhCap >= 95 ? 90 : 85;
  const lat = ds.station.lat ?? 12.6;
  const notes = [...ds.notes];
  if (rhCap < 95) notes.push(`ความชื้นสูงสุดที่วัดได้คือ ${r1(rhCap)}% (เซนเซอร์อาจอ่านค่าได้ไม่ถึง 100%) จึงใช้ RH ≥ ${wetThr}% แทน 90% เป็นเกณฑ์ "ใบเปียก/ชื้นจัด"`);

  const byDate = new Map<string, Rec[]>();
  for (const r of recs) (byDate.get(r.date) ?? byDate.set(r.date, []).get(r.date)!).push(r);
  const dates = [...byDate.keys()].sort();

  let streak = prior?.days ?? 0;
  let open = prior?.open ?? true; // ยังไม่พบวันฝนที่เป็นจุดเริ่มของช่วงแล้ง
  const openDates = new Set<string>();
  const days: Day[] = dates.map((date, i) => {
    const rs = byDate.get(date)!;
    const valid = rs.filter((r) => r.temp !== null);
    const T = vals(valid, "temp"), H = vals(valid, "rh"), V = vals(valid, "vpd");
    const night = valid.filter((r) => r.hour >= 18 || r.hour < 6), dayR = valid.filter((r) => r.hour >= 6 && r.hour < 18);
    const dr = vals(rs, "dailyRain");
    const rain = dr.length ? maxv(dr) : vals(rs, "rain").length ? vals(rs, "rain").reduce((s, x) => s + x, 0) : null;
    const sol = vals(rs, "solar");
    const coverage = Math.min(1, valid.length / perDay);
    const rs_ = sol.length && coverage > 0.8 ? (sol.reduce((s, x) => s + x, 0) * step * 60) / 1e6 / Math.min(1, sol.length / perDay) : null;
    const W = vals(rs, "wind");
    const tmin = minv(T), tmax = maxv(T), rhmin = minv(H), rhmax = maxv(H);
    const fileEto = maxv(vals(rs, "dailyEto"));
    const P = mean(vals(rs, "pressure"));
    let eto: number | null = null;
    if (fileEto !== null && fileEto > 0 && coverage > 0.8) eto = fileEto;
    else if (tmin !== null && tmax !== null && rhmin !== null && rhmax !== null && rs_ !== null && coverage > 0.8)
      eto = etoPM({ tmax, tmin, rhmax, rhmin, u2: mean(W) ?? 1, rs: rs_, lat, doy: doyOf(date), pKpa: P ? P / 10 : 101.3 });
    // วันที่ข้อมูลขาดหรือไม่ถึงครึ่งวัน ไม่รู้ว่าฝนตกไหม จึงไม่นับข้าม (วันล่าสุดยังไม่จบ นับได้)
    if (i > 0 && Date.parse(date) - Date.parse(dates[i - 1]) > 864e5) { streak = 0; open = true; }
    if (rain !== null && rain >= 1) { streak = 0; open = false; }
    else if (i < dates.length - 1 && (rain === null || coverage < 0.5)) { streak = 0; open = true; }
    else if (rain !== null) streak++;
    if (open) openDates.add(date);
    const t1 = vals(rs, "t1"), t2 = vals(rs, "t2"), wat = vals(rs, "water");
    return {
      date, n: rs.length, coverage,
      tmin: r1(tmin), tmax: r1(tmax), tavg: r1(mean(T)), tnight: r1(mean(vals(night, "temp"))), tday: r1(mean(vals(dayR, "temp"))),
      dtr: tmin !== null && tmax !== null ? r1(tmax - tmin) : null,
      rhmin: r1(rhmin), rhmax: r1(rhmax), rhavg: r1(mean(H)), rhnight: r1(mean(vals(night, "rh"))),
      vpdmin: r1(minv(V), 2), vpdmax: r1(maxv(V), 2), vpdavg: r1(mean(V), 2),
      vpdHours16: r1((V.filter((v) => v > 1.6).length * step) / 60)!, wetHours: r1((H.filter((v) => v >= wetThr).length * step) / 60)!,
      rain: r1(rain), solarMax: r1(maxv(sol), 0), rs: r1(rs_), windAvg: r1(mean(W)), windMax: r1(maxv(W)), eto: r1(eto),
      t1: r1(mean(t1)), t2: r1(mean(t2)), t1min: r1(minv(t1)), t2min: r1(minv(t2)),
      water: wat.length ? r1(wat.reduce((s, x) => s + x, 0), 0) : null,
      dry: rain === null ? null : streak,
    };
  });
  const gaps = days.filter((d) => d.coverage < 0.9);
  if (gaps.length) notes.push(`มีวันที่ข้อมูลไม่ครบ (<90%): ${gaps.map((d) => thDate(d.date) + ` (${Math.round(d.coverage * 100)}%)`).join(", ")}`);

  // ตารางรายชั่วโมง (วัน × ชั่วโมง)
  const hourly = dates.map((date) => {
    const rs = byDate.get(date)!.filter((r) => r.temp !== null);
    return Array.from({ length: 24 }, (_, h) => {
      const hr = rs.filter((r) => r.hour === h);
      return { vpd: r1(mean(vals(hr, "vpd")), 2), rh: r1(mean(vals(hr, "rh"))), temp: r1(mean(vals(hr, "temp"))) };
    });
  });

  // รายสัปดาห์ (ทีละ 7 วันจากวันแรก)
  const weeks: { label: string; from: string; to: string; days: number; rain: number | null; tmin: number | null; tmax: number | null; dtr: number | null; rhnight: number | null; rhmin: number | null; vpdmax: number | null; vpdHours16: number | null; wetHours: number | null; eto: number | null; water: number | null; t1: number | null; t2: number | null }[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const w = days.slice(i, i + 7);
    const avg = (k: keyof Day, d = 1) => r1(mean(w.map((x) => x[k]).filter((v): v is number => typeof v === "number")), d);
    const sum = (k: keyof Day, d = 1) => { const a = w.map((x) => x[k]).filter((v): v is number => typeof v === "number"); return a.length ? r1(a.reduce((s, x) => s + x, 0), d) : null; };
    weeks.push({
      label: w.length === 1 ? thDate(w[0].date) : thRange(w[0].date, w[w.length - 1].date).replace(/ \d{4}$/, ""), from: w[0].date, to: w[w.length - 1].date, days: w.length,
      rain: sum("rain"), tmin: avg("tmin"), tmax: avg("tmax"), dtr: avg("dtr"), rhnight: avg("rhnight"), rhmin: avg("rhmin"),
      vpdmax: avg("vpdmax", 2), vpdHours16: avg("vpdHours16"), wetHours: avg("wetHours"), eto: sum("eto"), water: sum("water", 0), t1: avg("t1"), t2: avg("t2"),
    });
  }

  // สรุป
  const pick = (k: keyof Day, f: "max" | "min") => {
    const c = days.filter((d) => typeof d[k] === "number");
    if (!c.length) return null;
    const best = c.reduce((a, b) => ((f === "max" ? (b[k] as number) > (a[k] as number) : (b[k] as number) < (a[k] as number)) ? b : a));
    return { v: best[k] as number, dates: c.filter((d) => d[k] === best[k]).map((d) => d.date) };
  };
  const rainDays = days.filter((d) => d.rain !== null);
  const lastRain = [...rainDays].reverse()[0];
  let longest = { len: 0, end: "" };
  for (const d of rainDays) if ((d.dry ?? 0) > longest.len) longest = { len: d.dry!, end: d.date };
  const lastWith = (k: keyof Day) => [...days].reverse().find((d) => typeof d[k] === "number");
  const summary = {
    from: dates[0], to: dates[dates.length - 1], nDays: days.length, step,
    tmax: pick("tmax", "max"), tmin: pick("tmin", "min"), vpdmax: pick("vpdmax", "max"), rhmin: pick("rhmin", "min"), dtrmax: pick("dtr", "max"),
    rainTotal: rainDays.length ? r1(rainDays.reduce((s, d) => s + d.rain!, 0)) : null,
    rainDays: rainDays.filter((d) => d.rain! >= 1).length,
    heavyRainDays: rainDays.filter((d) => d.rain! >= 10).length,
    dryNow: lastRain?.dry ?? 0,
    dryNowFrom: lastRain ? days[days.indexOf(lastRain) - (lastRain.dry ?? 0) + 1]?.date ?? (lastRain.dry ? prior?.from : undefined) : undefined,
    // ไม่พบวันฝนก่อนช่วงแล้งนี้ จึงบอกได้แค่ว่าแล้ง "อย่างน้อย" เท่านี้
    dryAtLeast: !!lastRain?.dry && openDates.has(lastRain.date),
    longestDry: longest,
    daysT35: days.filter((d) => (d.tmax ?? 0) >= 35).length,
    daysT36: days.filter((d) => (d.tmax ?? 0) >= 36).length,
    daysVpd25: days.filter((d) => (d.vpdmax ?? 0) > 2.5).length,
    daysVpd16: days.filter((d) => (d.vpdmax ?? 0) > 1.6).length,
    vpdHours16Avg: r1(mean(days.map((d) => d.vpdHours16))),
    wetNights: days.filter((d) => d.wetHours >= 8).length,
    dtrAvg: r1(mean(days.map((d) => d.dtr).filter((v): v is number => v !== null))),
    coolNights: days.filter((d) => d.tmin !== null && d.tmin <= 22).length,
    etoTotal: r1(days.reduce((s, d) => s + (d.eto ?? 0), 0)),
    waterTotal: days.some((d) => d.water !== null) ? r1(days.reduce((s, d) => s + (d.water ?? 0), 0), 0) : null,
    waterDays: days.filter((d) => (d.water ?? 0) > 0).map((d) => d.date),
    hasSoil: days.some((d) => d.t1 !== null),
    t1Last: lastWith("t1")?.t1 ?? null, t2Last: lastWith("t2")?.t2 ?? null,
    wetThr, rhCap: r1(rhCap),
  };
  return { ds, days, hourly, weeks, summary, notes, step };
}

export function dailyCsv(a: Analysis) {
  const cols: (keyof Day)[] = ["date", "tmin", "tmax", "tavg", "tnight", "tday", "dtr", "rhmin", "rhmax", "rhavg", "rhnight", "vpdmin", "vpdmax", "vpdavg", "vpdHours16", "wetHours", "rain", "dry", "solarMax", "rs", "windAvg", "windMax", "eto", "t1", "t2", "t1min", "t2min", "water", "coverage"];
  return [cols.join(","), ...a.days.map((d) => cols.map((c) => (c === "coverage" ? Math.round(d.coverage * 100) : d[c] ?? "")).join(","))].join("\n");
}
