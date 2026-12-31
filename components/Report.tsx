"use client";
import { useState, type ReactNode } from "react";
import { APP_NAME } from "@/lib/brand";
import type { Analysis } from "@/lib/analyze";
import { thDate, thRange } from "@/lib/analyze";
import { criteria, DRY_TARGET, headline, insights, STAGES, type Insight, type StageId } from "@/lib/rules";
import { C, CritHeat, DayChart, HourHeat, Legend, LV } from "./charts";
import { usePhone } from "./usePhone";
import type { Day } from "@/lib/types";

const f = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "–" : v.toLocaleString("th-TH", { maximumFractionDigits: d, minimumFractionDigits: 0 }));
const vpdColor = (v: number) => (v > 1.6 ? C.bad : v > 1.25 ? C.warn : v >= 0.45 ? C.ok : C.grey);
const vpdHeat = (v: number) => (v > 2.5 ? "#b8322a" : v > 1.6 ? "#e0685d" : v > 1.25 ? "#f0b347" : v >= 0.45 ? "#8cc79c" : "#f3eedb");
const rhHeat = (thr: number) => (v: number) => (v >= thr ? "#1f3b63" : v >= 80 ? "#3f6aa8" : v >= 70 ? "#86a9d6" : v >= 60 ? "#c4d6ec" : "#eef3f9");

export const LEVEL_TEXT: Record<Insight["level"], string> = { ok: "อยู่ในเกณฑ์ดี", warn: "เฝ้าระวัง", bad: "เสี่ยง", info: "ข้อมูล" };
/** short และ icon ใช้กับแถบแท็บบนมือถือ */
const TABS = [
  { id: "summary", name: "สรุป", short: "สรุป", icon: "M3 11 12 4l9 7M5 10v10h14V10" },
  { id: "forecast", name: "การพยากรณ์", short: "พยากรณ์", icon: "M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5 4.25 4.25 0 0 1 17 18Z" },
  { id: "weather", name: "อากาศ", short: "อากาศ", icon: "M14 14.5V5a2 2 0 0 0-4 0v9.5a4 4 0 1 0 4 0Z" },
  { id: "soil", name: "ดินและน้ำ", short: "ดินและน้ำ", icon: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z" },
  { id: "criteria", name: "เกณฑ์", short: "เกณฑ์", icon: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" },
] as const;
const METRICS = [{ id: "temp", name: "อุณหภูมิ" }, { id: "rh", name: "ความชื้น" }, { id: "vpd", name: "VPD" }] as const;
/** จำนวนข้อ "สิ่งที่ควรทำ" ที่แสดงก่อนกดดูเพิ่มบนมือถือ */
const TODO_TOP = 2;
type TabId = (typeof TABS)[number]["id"];

type Zone = "ok" | "warn" | "orange" | "bad" | "info" | "none";
type Gauge =
  | { kind: "fill"; ratio: number; from: string; to: string; hint?: string }
  | { kind: "zones"; min: number; max: number; marks: number[]; zones: [number, Zone][]; ticks: number[]; hint?: string };

const ZONE_COLOR: Record<Zone, string> = { ok: "#4c9a62", warn: "#f2b705", orange: "#e8833a", bad: "#c0392b", info: "#5b8ccf", none: "#cfd6c9" };

/** เกจครึ่งวงกลม: แถบสีตามโซนของข้อมูล + เข็มชี้ค่า (ตัวเลขยังแสดงเป็นข้อความด้านล่าง) */
function GaugeDial({ g }: { g: Gauge }) {
  const cx = 100, cy = 100, r = 76, rt = 93, rn = 62;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const pt = (p: number, rad: number) => { const th = Math.PI * (1 - p); return [cx + rad * Math.cos(th), cy - rad * Math.sin(th)] as const; };
  const arc = (p0: number, p1: number) => {
    const [x0, y0] = pt(p0, r), [x1, y1] = pt(p1, r);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const gap = 0.006;
  let segs: { d: string; color: string }[] = [];
  let needles: number[] = [];
  let ticks: { p: number; label: string }[] = [];
  let ends: [string, string];
  if (g.kind === "fill") {
    const p = clamp(g.ratio);
    segs = [{ d: arc(0, 1), color: ZONE_COLOR.none }, ...(p > 0.01 ? [{ d: arc(0, p), color: ZONE_COLOR.ok }] : [])];
    needles = [p]; ends = [g.from, g.to];
  } else {
    const pos = (v: number) => clamp((v - g.min) / (g.max - g.min));
    let prev = g.min;
    segs = g.zones.map(([to, z]) => { const a = pos(prev), b = pos(to); prev = to; return { d: arc(a + (a > 0 ? gap : 0), b - (b < 1 ? gap : 0)), color: ZONE_COLOR[z] }; });
    needles = g.marks.map(pos);
    ticks = g.ticks.map((t) => ({ p: pos(t), label: String(t) }));
    ends = [String(g.min), String(g.max)];
  }
  return (
    <svg className="dial" viewBox="0 0 200 122" aria-hidden focusable="false">
      <title>{g.hint}</title>
      {segs.map((s, i) => <path key={i} d={s.d} fill="none" stroke={s.color} strokeWidth={15} />)}
      {ticks.map((t) => { const [x, y] = pt(t.p, rt); return <text key={t.label} x={x} y={y} className="dial-tick" textAnchor="middle" dominantBaseline="middle">{t.label}</text>; })}
      {needles.map((p, i) => { const [x, y] = pt(p, rn); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} className={i ? "dial-needle two" : "dial-needle"} strokeLinecap="round" style={{ "--sweep": `${-p * 180}deg` } as React.CSSProperties} />; })}
      <circle cx={cx} cy={cy} r={6} className="dial-hub" />
      <text x={cx - r} y={116} className="dial-end" textAnchor="middle">{ends[0]}</text>
      <text x={cx + r} y={116} className="dial-end" textAnchor="middle">{ends[1]}</text>
    </svg>
  );
}

function Sec({ id, n, title, sub, children }: { id: string; n?: string; title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="sec" id={id}>
      <h3>{n && <span className="n">{n}</span>}{title}</h3>
      {sub && <p className="sub">{sub}</p>}
      {children}
    </section>
  );
}

function Page({ children, no, total }: { children: ReactNode; no: number; total: number }) {
  return (
    <div className="page" data-page={no}>
      {children}
      <div className="pfoot">หน้า {no}/{total} · สร้างจาก {APP_NAME}</div>
    </div>
  );
}

function InsightCard({ x, fold }: { x: Insight; fold?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`card ${x.level}`}>
      <div className="tags"><span className="badge">{LEVEL_TEXT[x.level]}</span><span className="tag">{x.tag}</span></div>
      <h4>{fold ? <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}><span>{x.title}</span><span aria-hidden>{open ? "▴" : "▾"}</span></button> : x.title}</h4>
      {(!fold || open) && (
        <>
          <p>{x.body}</p>
          <ul>{x.actions.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
    </div>
  );
}

export default function Report({ a, stage, width, print = false, forecast }: { a: Analysis; stage: StageId; width: number; print?: boolean; forecast?: ReactNode }) {
  const [tab, setTab] = useState<TabId>("summary");
  /** จำนวนวันล่าสุดที่แสดงในกราฟบนเว็บ (null = เลือกตามความกว้างจอ, 0 = ทั้งหมด) */
  const [span, setSpan] = useState<number | null>(null);
  // การจัดวางเฉพาะมือถือ ไม่ใช้กับหน้า A4 สำหรับ export
  const phone = usePhone() && !print;
  const [metric, setMetric] = useState<(typeof METRICS)[number]["id"]>("temp");
  const [picked, setPicked] = useState<number | null>(null);
  const [allTodo, setAllTodo] = useState(false);

  const s = a.summary, allDays = a.days, st = a.ds.station;
  // 34 = padding + เส้นขอบของกล่องกราฟบนเว็บ
  const W = Math.max(250, print ? width : width - 34);
  const shown = print ? 0 : span ?? (width < 640 && allDays.length > 31 ? 30 : 0);
  const days = shown ? allDays.slice(-shown) : allDays;
  const hourly = shown ? a.hourly.slice(-shown) : a.hourly;

  const tip = !print;
  const stageName = STAGES.find((x) => x.id === stage)!.name;
  const stageShort = STAGES.find((x) => x.id === stage)!.short;
  const crits = criteria(stage, s.wetThr, s.hasSoil);
  const ins = insights(a, stage);
  const place = [st.tambon && `ต.${st.tambon}`, st.amphoe && `อ.${st.amphoe}`, st.province && `จ.${st.province}`].filter(Boolean).join(" ");
  const total = 4;
  const side = W >= 640;
  const hw = side ? (W - 16) / 2 : W;
  const hasWater = allDays.some((d) => (d.water ?? 0) > 0);

  const kpis: { label: string; value: string; unit: string; note: string; alert?: boolean; gauge?: Gauge }[] = [
    { label: "ฝนรวม", value: f(s.rainTotal), unit: "มม.", note: `ฝน ≥1 มม. ${s.rainDays} วัน · ≥10 มม. ${s.heavyRainDays} วัน`,
      gauge: allDays.length ? { kind: "fill", ratio: s.rainDays / allDays.length, from: "0", to: `${allDays.length} วัน`, hint: "สัดส่วนวันที่ฝน ≥1 มม." } : undefined },
    { label: "แล้งต่อเนื่องล่าสุด", value: String(s.dryNow), unit: "วัน", note: s.dryAtLeast ? `อย่างน้อยเท่านี้ (ยังไม่พบวันฝนก่อนหน้า)` : s.dryNowFrom && s.dryNow ? `ตั้งแต่ ${thDate(s.dryNowFrom)} · นานสุด ${s.longestDry.len} วัน` : `ช่วงแล้งนานสุด ${s.longestDry.len} วัน`,
      gauge: { kind: "fill", ratio: s.dryNow / Math.max(1, s.dryNow, s.longestDry.len), from: "0", to: `${Math.max(s.dryNow, s.longestDry.len)} วัน`, hint: "เทียบกับช่วงแล้งนานสุดในช่วงนี้" } },
    { label: "อุณหภูมิสูงสุด", value: f(s.tmax?.v), unit: "°C", note: `${s.tmax ? thDate(s.tmax.dates[0]) : ""} · ≥35°C ${s.daysT35} วัน`, alert: (s.tmax?.v ?? 0) >= 36,
      gauge: s.tmax ? { kind: "zones", min: 20, max: 42, marks: [s.tmax.v], zones: [[35, "ok"], [36, "warn"], [42, "bad"]], ticks: [35] } : undefined },
    { label: "อุณหภูมิต่ำสุด", value: f(s.tmin?.v), unit: "°C", note: `${s.tmin ? s.tmin.dates.slice(0, 2).map((d) => thDate(d)).join(", ") : ""} · ≤22°C ${s.coolNights} คืน`,
      gauge: s.tmin ? { kind: "zones", min: 10, max: 30, marks: [s.tmin.v], zones: [[22, "info"], [30, "none"]], ticks: [22] } : undefined },
    { label: "VPD สูงสุด", value: f(s.vpdmax?.v, 2), unit: "kPa", note: `${s.vpdmax ? thDate(s.vpdmax.dates[0]) : ""} · >2.5 kPa ${s.daysVpd25} วัน`, alert: (s.vpdmax?.v ?? 0) > 2.5,
      gauge: s.vpdmax ? { kind: "zones", min: 0, max: 4, marks: [s.vpdmax.v], zones: [[0.45, "none"], [1.25, "ok"], [1.6, "warn"], [2.5, "orange"], [4, "bad"]], ticks: [0.45, 1.25, 1.6, 2.5] } : undefined },
    s.hasSoil
      ? { label: "แรงดึงน้ำดินล่าสุด", value: `${f(s.t1Last, 0)} / ${f(s.t2Last, 0)}`, unit: "kPa", note: `หัว 1 / หัว 2 · ให้น้ำรวม ${f(s.waterTotal, 0)} ลิตร`,
        gauge: { kind: "zones", min: 0, max: 60, marks: [s.t1Last, s.t2Last].filter((v): v is number => v != null).map(Math.abs), zones: [[10, "info"], [30, "ok"], [40, "warn"], [60, "bad"]], ticks: [10, 30, 40], hint: "ดูจากขนาดของแรงดึง (แฉะ → แห้ง)" } }
      : { label: "ETo รวม", value: f(s.etoTotal), unit: "มม.", note: `กลางวัน–กลางคืนต่างกันเฉลี่ย ${f(s.dtrAvg)}°C` },
  ];

  // ค่าที่เลือกดูคำอธิบายบนมือถือ: เริ่มที่ค่าแรกที่เกินเกณฑ์
  const sel = picked ?? Math.max(0, kpis.findIndex((k) => k.alert));

  const kpiGrid = (
    <div className={phone ? "kpis gauges" : "kpis"}>
      {kpis.map((k, i) => (
        <div className={`kpi${k.alert ? " alert" : ""}${!print && k.gauge ? " g" : ""}${phone && sel === i ? " sel" : ""}`} key={k.label}
          {...(phone ? { role: "button", tabIndex: 0, "aria-pressed": sel === i, onClick: () => setPicked(i), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPicked(i); } } } : {})}>
          <div className="kl">{k.label}</div>
          {!print && k.gauge && <GaugeDial g={k.gauge} />}
          <div className={k.value.length > 6 ? "kv long" : "kv"}>{k.value}<small> {k.unit}</small></div>
          
          <div className="kn">{k.note}</div>
        </div>
      ))}
    </div>
  );

  /* ---------- กราฟและตาราง (ใช้ร่วมกันทั้งบนเว็บและ A4) ---------- */
  const rainChart = (n?: string) => (
    <Sec id="c-rain" n={n} title="ฝนรายวันและวันแล้งสะสม" sub="แท่ง = ฝนรวมของวัน · เส้นเขียว = จำนวนวันติดต่อกันที่ฝน <1 มม.">
      <DayChart days={days} width={W} height={print ? 128 : 200} y={[0, Math.max(10, Math.ceil(((Math.max(...days.map((d) => d.rain ?? 0)) || 1) * 1.18) / 5) * 5)]}
        yR={[0, Math.max(7, Math.ceil(Math.max(...days.map((d) => d.dry ?? 0)) * 1.15))]} yLabel="มม." yRLabel="วันแล้ง"
        series={[
          { kind: "bar", key: "rain", color: (d) => ((d.rain ?? 0) >= 10 ? C.blue : "#7ea3d6"), labels: (d) => ((d.rain ?? 0) >= 1 && days.length <= 35 ? f(d.rain) : null) },
          { kind: "line", key: "dry", color: C.ok, axis: "right" },
        ]}
        interactive={tip} tip={(d) => [["ฝน", f(d.rain) + " มม."], ["วันแล้งสะสม", f(d.dry, 0) + " วัน"], ["ให้น้ำ", f(d.water, 0) + " ลิตร"]]} />
    </Sec>
  );

  const tempChart = (n?: string) => (
    <Sec id="c-temp" n={n} title="อุณหภูมิ (°C)" sub={`กลางวัน = 06–18 น. · กลางคืน = 18–06 น. · Tmax−Tmin เฉลี่ย ${f(s.dtrAvg)}°C`}>
      <Legend items={[{ c: C.orange, t: "ต่ำสุด–สูงสุด", o: 0.3 }, { c: C.bad, t: "เฉลี่ยกลางวัน", line: true }, { c: C.purple, t: "เฉลี่ยกลางคืน", line: true }]} />
      <DayChart days={days} width={W} height={print ? 128 : 200} y={[Math.floor(Math.min(...days.map((d) => d.tmin ?? 99)) - 1), Math.ceil(Math.max(...days.map((d) => d.tmax ?? 0)) + 1)]} yLabel="°C"
        series={[{ kind: "range", lo: "tmin", hi: "tmax", color: C.orange, opacity: 0.28 }, { kind: "line", key: "tday", color: C.bad }, { kind: "line", key: "tnight", color: C.purple }]}
        refs={[{ y: 35, label: "35°C", color: C.bad }]} interactive={tip}
        tip={(d) => [["สูงสุด", f(d.tmax) + " °C"], ["เฉลี่ยกลางวัน", f(d.tday) + " °C"], ["เฉลี่ยกลางคืน", f(d.tnight) + " °C"], ["ต่ำสุด", f(d.tmin) + " °C"]]} />
    </Sec>
  );

  const rhChart = (n?: string) => (
    <Sec id="c-rh" n={n} title="ความชื้นสัมพัทธ์ (%)" sub={`เส้นประ = เกณฑ์ชื้นจัด ${s.wetThr}% · แถบ = ต่ำสุด–สูงสุดของวัน`}>
      <Legend items={[{ c: C.teal, t: "ต่ำสุด–สูงสุด", o: 0.25 }, { c: C.purple, t: "เฉลี่ยกลางคืน", line: true }, { c: C.teal, t: "ต่ำสุด", line: true }]} />
      <DayChart days={days} width={W} height={print ? 115 : 190} y={[Math.max(0, Math.floor(Math.min(...days.map((d) => d.rhmin ?? 100)) / 10) * 10 - 5), 100]} yLabel="%"
        series={[{ kind: "range", lo: "rhmin", hi: "rhmax", color: C.teal, opacity: 0.22 }, { kind: "line", key: "rhnight", color: C.purple }, { kind: "line", key: "rhmin", color: C.teal, dash: "3 2" }]}
        refs={[{ y: s.wetThr, label: `${s.wetThr}%`, color: C.warn }]} interactive={tip}
        tip={(d) => [["สูงสุด", f(d.rhmax) + "%"], ["เฉลี่ยกลางคืน", f(d.rhnight) + "%"], ["ต่ำสุด", f(d.rhmin) + "%"], [`ชม. RH≥${s.wetThr}%`, f(d.wetHours) + " ชม."]]} />
    </Sec>
  );

  const vpdChart = (n?: string) => (
    <Sec id="c-vpd" n={n} title="VPD ใบ ต่ำสุด–สูงสุดของวัน (kPa)" sub="สีตามค่าสูงสุด · เทา <0.45 · เขียว 0.45–1.25 · เหลือง 1.25–1.6 · แดง >1.6 · เส้นดำ = ชั่วโมงที่ VPD >1.6 (แกนขวา)">
      <DayChart days={days} width={W} height={print ? 120 : 200} y={[0, Math.max(2, Math.ceil((s.vpdmax?.v ?? 2) * 2 + 0.3) / 2)]} yR={[0, 12]} yLabel="kPa" yRLabel="ชม."
        zones={[[0, 0.45, C.grey], [0.45, 1.25, C.ok], [1.25, 1.6, C.warn], [1.6, 9, C.bad]]}
        series={[{ kind: "range", lo: "vpdmin", hi: "vpdmax", color: (d) => vpdColor(d.vpdmax ?? 0) }, { kind: "line", key: "vpdHours16", color: C.fg, axis: "right", width: 1.2 }]}
        refs={[{ y: 1.6, label: "1.6", color: C.bad }, { y: 2.5, label: "2.5", color: C.bad }]} interactive={tip}
        tip={(d) => [["VPD ต่ำสุด", f(d.vpdmin, 2)], ["VPD สูงสุด", f(d.vpdmax, 2)], ["ชม. VPD >1.6", f(d.vpdHours16) + " ชม."], ["RH ต่ำสุด", f(d.rhmin) + "%"]]} />
    </Sec>
  );

  const heatVpd = (n1?: string) => (
      <Sec id="h-vpd" n={n1} title="VPD ใบ รายชั่วโมง" sub="แถว = วัน · คอลัมน์ = ชั่วโมง">
        <HourHeat dates={days.map((d) => d.date)} values={hourly.map((r) => r.map((c) => c.vpd))} width={hw} color={vpdHeat} fmt={(v) => v.toFixed(2)} unit="kPa" interactive={tip} />
        <Legend items={[{ c: "#f3eedb", t: "<0.45" }, { c: "#8cc79c", t: "0.45–1.25" }, { c: "#f0b347", t: "1.25–1.6" }, { c: "#e0685d", t: "1.6–2.5" }, { c: "#b8322a", t: ">2.5" }]} />
      </Sec>
  );

  const heatRh = (n2?: string) => (
      <Sec id="h-rh" n={n2} title="ความชื้น รายชั่วโมง" sub={`สีเข้มสุด = RH ≥${s.wetThr}% (ชื้นจัด)`}>
        <HourHeat dates={days.map((d) => d.date)} values={hourly.map((r) => r.map((c) => c.rh))} width={hw} color={rhHeat(s.wetThr)} fmt={(v) => v.toFixed(0)} unit="%" interactive={tip} />
        <Legend items={[{ c: "#eef3f9", t: "<60" }, { c: "#c4d6ec", t: "60–70" }, { c: "#86a9d6", t: "70–80" }, { c: "#3f6aa8", t: `80–${s.wetThr}` }, { c: "#1f3b63", t: `≥${s.wetThr}` }]} />
      </Sec>
  );

  const heats = (n1?: string, n2?: string) => (
    <div className={side ? "two" : "one"}>
      {heatVpd(n1)}
      {heatRh(n2)}
    </div>
  );

  const soilChart = (n?: string) => s.hasSoil && (
    <Sec id="c-soil" n={n} title="แรงดึงน้ำในดิน (kPa) และการให้น้ำ" sub="ยิ่งติดลบมาก ดินยิ่งแห้ง · 0 ถึง −10 แฉะ · −10 ถึง −30 ชื้นดี · ต่ำกว่า −40 เริ่มแห้ง (ค่าทั่วไป ขึ้นกับชนิดดิน)">
      <Legend items={[{ c: C.brown, t: "หัว 1 (เฉลี่ยรายวัน)", line: true }, { c: C.orange, t: "หัว 2 (เฉลี่ยรายวัน)", line: true }, ...(hasWater ? [{ c: C.blue, t: "ให้น้ำ (ลิตร, แกนขวา)", o: 0.5 }] : [])]} />
      <DayChart days={days} width={W} height={print ? 165 : 220} y={[Math.min(-10, Math.floor(Math.min(...days.map((d) => Math.min(d.t1 ?? 0, d.t2 ?? 0))) / 10) * 10 - 10), 0]}
        yR={hasWater ? [0, Math.max(50, Math.ceil(Math.max(...days.map((d) => d.water ?? 0)) * 1.2 / 50) * 50)] : undefined} yLabel="kPa" yRLabel={hasWater ? "ลิตร" : undefined}
        zones={[[-10, 0, C.blue], [-30, -10, C.ok], [-40, -30, C.warn], [-200, -40, C.bad]]}
        series={[...(hasWater ? [{ kind: "bar" as const, key: "water" as const, color: C.blue, opacity: 0.35, axis: "right" as const }] : []), { kind: "line", key: "t1", color: C.brown }, { kind: "line", key: "t2", color: C.orange }]}
        refs={[{ y: -30, label: "−30", color: C.muted }]} interactive={tip}
        tip={(d) => [["หัว 1 เฉลี่ย / ต่ำสุด", `${f(d.t1)} / ${f(d.t1min)}`], ["หัว 2 เฉลี่ย / ต่ำสุด", `${f(d.t2)} / ${f(d.t2min)}`], ["ให้น้ำ", f(d.water, 0) + " ลิตร"], ["ฝน", f(d.rain) + " มม."]]} />
    </Sec>
  );

  const etoChart = (n?: string) => (
    <Sec id="c-eto" n={n} title="รังสีแสงอาทิตย์และการคายระเหยน้ำ (ETo)" sub={`แท่ง = รังสีรวม MJ/m²/วัน · เส้น = ETo มม./วัน (รวม ${f(s.etoTotal)} มม.) · ETo = ปริมาณน้ำที่พืชอ้างอิงใช้ต่อวัน`}>
      <DayChart days={days} width={W} height={print ? 130 : 190} y={[0, Math.max(20, Math.ceil(Math.max(...days.map((d) => d.rs ?? 0)) / 5) * 5)]} yR={[0, Math.max(5, Math.ceil(Math.max(...days.map((d) => d.eto ?? 0))))]} yLabel="MJ/m²" yRLabel="มม."
        series={[{ kind: "bar", key: "rs", color: C.sun, opacity: 0.85 }, { kind: "line", key: "eto", color: C.blue, axis: "right" }]} interactive={tip}
        tip={(d: Day) => [["รังสีรวม", f(d.rs) + " MJ/m²"], ["แสงสูงสุด", f(d.solarMax, 0) + " W/m²"], ["ETo", f(d.eto) + " มม."], ["ลมเฉลี่ย", f(d.windAvg) + " m/s"]]} />
    </Sec>
  );

  const weekCols: { head: string; get: (w: Analysis["weeks"][number]) => string }[] = [
    { head: "ฝน มม.", get: (w) => f(w.rain) },
    { head: "Tmin", get: (w) => f(w.tmin) },
    { head: "Tmax", get: (w) => f(w.tmax) },
    { head: "ΔT", get: (w) => f(w.dtr) },
    { head: "RH คืน", get: (w) => f(w.rhnight) },
    { head: "RH ต่ำ", get: (w) => f(w.rhmin) },
    { head: "VPD max", get: (w) => f(w.vpdmax, 2) },
    { head: "ชม.VPD>1.6", get: (w) => f(w.vpdHours16) },
    { head: "ETo", get: (w) => f(w.eto) },
    ...(hasWater ? [{ head: "น้ำ ลิตร", get: (w: Analysis["weeks"][number]) => f(w.water, 0) }] : []),
    ...(s.hasSoil ? [{ head: "ดิน 1/2", get: (w: Analysis["weeks"][number]) => `${f(w.t1, 0)} / ${f(w.t2, 0)}` }] : []),
  ];

  const weekTable = (n?: string) => (
    <Sec id="t-week" n={n} title="ค่าเฉลี่ยรายสัปดาห์" sub="ฝน ETo และน้ำเป็นผลรวม · ค่าอื่นเป็นค่าเฉลี่ยรายวัน">
      {print || W >= 640 ? (
        <div className="tw">
          <table className="tbl">
            <thead><tr><th>ช่วง</th>{weekCols.map((c) => <th key={c.head}>{c.head}</th>)}</tr></thead>
            <tbody>
              {a.weeks.map((w) => <tr key={w.from}><td>{w.label}</td>{weekCols.map((c) => <td key={c.head}>{c.get(w)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="weeks">
          {[...a.weeks].reverse().map((w) => (
            <div className="week" key={w.from}>
              <h4>{w.label}</h4>
              <dl>{weekCols.map((c) => <div key={c.head}><dt>{c.head}</dt><dd>{c.get(w)}</dd></div>)}</dl>
            </div>
          ))}
        </div>
      )}
    </Sec>
  );

  const critTable = (n?: string) => (
    <Sec id="t-crit" n={n} title={`ตารางสีรายวันตามเกณฑ์ระยะ “${stageShort}”`}>
      <Legend items={[{ c: LV.ok, t: "เอื้อ/ปลอดภัย" }, { c: LV.mid, t: "กลาง ๆ" }, { c: LV.warn, t: "เฝ้าระวัง" }, { c: LV.bad, t: "เสี่ยง" }, { c: LV.na, t: "ไม่มีข้อมูล" }]} />
      <CritHeat days={days} crits={crits} width={W} interactive={tip} />
      <ul className="rules">{crits.map((c) => <li key={String(c.key)}><b>{c.label}:</b> {c.rule}</li>)}</ul>
    </Sec>
  );

  const notes = (
    <div className="notes">
      <b>ข้อมูลและข้อจำกัด</b>
      <ul>
        <li>แหล่งข้อมูล: {a.ds.source} · บันทึกทุก {a.step} นาที · {s.nDays} วัน</li>
        <li>VPD คำนวณแบบ VPD ใบ (อุณหภูมิใบ = อุณหภูมิอากาศ − 1.5°C) แบบเดียวกับ smart-farm-iot · ETo ใช้ค่าจากไฟล์ถ้ามี ไม่เช่นนั้นคำนวณแบบ FAO-56 Penman-Monteith</li>
        {a.notes.map((n) => <li key={n}>{n}</li>)}
        <li>คำแนะนำเป็นแนวทางจากข้อมูลอากาศ ควรใช้ร่วมกับการสังเกตต้นจริงในสวน</li>
        <li>อ้างอิง: Eguchi et al. (PMC11785592) เรื่องแล้งต่อเนื่องกับการออกดอก · กรมวิชาการเกษตร ศูนย์วิจัยพืชสวนจันทบุรี เรื่องอุณหภูมิกับการติดผล</li>
      </ul>
    </div>
  );

  /* ---------- รายงาน A4 4 หน้า สำหรับ export ---------- */
  if (print) {
    const header = (title: string) => (
      <header className="rhead">
        <h2>{title}</h2>
        <p className="meta">สถานี {st.name}{place ? ` · ${place}` : ""} · {thRange(s.from, s.to)} · ระยะต้น: {stageName}</p>
      </header>
    );
    return (
      <div className="report print">
        <Page no={1} total={total}>
          {header("รายงานสภาพอากาศสวนทุเรียน")}
          <p className="lead">{headline(a)}</p>
          {kpiGrid}
          {rainChart("1")}
          {tempChart("2")}
          {rhChart("3")}
          {vpdChart("4")}
        </Page>
        <Page no={2} total={total}>
          {header("รายชั่วโมง ความชื้นดิน และการคายน้ำ")}
          {heats("5", "6")}
          {soilChart("7")}
          {etoChart(s.hasSoil ? "8" : "7")}
        </Page>
        <Page no={3} total={total}>
          {header("เปรียบเทียบรายสัปดาห์และตารางเกณฑ์ทุเรียน")}
          {weekTable("A")}
          {critTable("B")}
        </Page>
        <Page no={4} total={total}>
          {header("ความหมายต่อสวนทุเรียนและสิ่งที่ควรทำ")}
          <div className="ins">{ins.map((x, i) => <InsightCard x={x} key={i} />)}</div>
          {notes}
        </Page>
      </div>
    );
  }

  /* ---------- หน้าเว็บ ---------- */
  const [main, ...others] = ins;
  const showDry = stage === "induce";
  const dryLeft = Math.max(0, DRY_TARGET - s.dryNow);

  const rangeChips = allDays.length > 14 && (
    <div className="chips seg-sm" role="group" aria-label="ช่วงวันที่แสดงในกราฟ">
      <span>กราฟแสดง</span>
      {[14, 30, 0].filter((n) => n === 0 || n < allDays.length).map((n) => (
        <button key={n} type="button" className={shown === n ? "on" : ""} aria-pressed={shown === n} onClick={() => setSpan(n)}>
          {n ? `${n} วันล่าสุด` : "ทั้งหมด"}
        </button>
      ))}
    </div>
  );

  return (
    <div className="report web" style={{ width }}>
      <nav className="rtabs" aria-label="หมวดข้อมูล">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={tab === t.id ? "on" : ""} aria-current={tab === t.id ? "page" : undefined}
            onClick={() => { setTab(t.id); window.scrollTo({ top: 0 }); }}>
            {phone ? (
              <>
                <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={t.icon} /></svg>
                <span>{t.short}</span>
              </>
            ) : t.name}
          </button>
        ))}
      </nav>

      {tab === "summary" && (
        <>
          {/* สถานะหลัก + สิ่งที่ควรทำ รวมเป็นการ์ดเดียว */}
          {main && (
            <section className={`status ${main.level}`} aria-label="สรุปสถานะสวน">
              <div className="status-main">
                <span className="badge">{LEVEL_TEXT[main.level]} · ระยะ{main.tag}</span>
                <h2>{main.title}</h2>
                {/* บนมือถือ จำนวนวันแล้งแสดงอยู่ในส่วนหัวแล้ว */}
                {showDry && !phone && (
                  <div className="dry">
                    <div className="dry-n">{s.dryAtLeast && <span>อย่างน้อย</span>}<strong>{s.dryNow}</strong><span>จากประมาณ <b>{DRY_TARGET} วัน</b> ที่แล้งต่อเนื่อง</span></div>
                    <div className="meter" role="progressbar" aria-label="วันแล้งต่อเนื่อง" aria-valuemin={0} aria-valuemax={DRY_TARGET} aria-valuenow={Math.min(DRY_TARGET, s.dryNow)}>
                      <i style={{ width: `${Math.min(100, (s.dryNow / DRY_TARGET) * 100)}%` }} />
                    </div>
                    <p>{dryLeft ? `อีกราว ${dryLeft} วันจะครบช่วงนี้ หากไม่มีฝนตั้งแต่ 1 มม. ขึ้นไป` : "ครบช่วงโดยประมาณแล้ว"}</p>
                  </div>
                )}
                <p>{main.body}</p>
              </div>
              <div className="status-todo todo">
                <h3>สิ่งที่ควรทำ</h3>
                <ol>{(phone && !allTodo ? main.actions.slice(0, TODO_TOP) : main.actions).map((t) => <li key={t}>{t}</li>)}</ol>
                {phone && main.actions.length > TODO_TOP && (
                  <button type="button" className="more" aria-expanded={allTodo} onClick={() => setAllTodo(!allTodo)}>{allTodo ? "แสดงน้อยลง" : `ดูอีก ${main.actions.length - TODO_TOP} ข้อ`}</button>
                )}
              </div>
            </section>
          )}

          <section className="block">
            <div className="shead">
              <h3 className="bt">ตัวเลขสำคัญ</h3>
              <p className="bsub">{headline(a)}</p>
            </div>
            {kpiGrid}
            {phone && <p className="kdetail" role="status"><b>{kpis[sel].label}</b> {kpis[sel].note}{kpis[sel].gauge?.hint ? ` · ${kpis[sel].gauge.hint}` : ""}</p>}
          </section>

          <section className="block">
            <div className="shead row">
              <h3 className="bt">ฝนและช่วงแล้ง</h3>
              {rangeChips}
            </div>
            <div className="box stack">{rainChart()}</div>
          </section>

          {others.length > 0 && (
            <section className="block">
              <div className="shead"><h3 className="bt">เรื่องอื่นที่ควรติดตาม</h3></div>
              <div className="ins">{others.map((x, i) => <InsightCard x={x} fold={phone} key={x.title} />)}</div>
            </section>
          )}
        </>
      )}

      {tab === "forecast" && forecast}

      {tab === "weather" && (
        <section className="block">
          <div className="shead row">
            <h3 className="bt">อุณหภูมิ ความชื้น และ VPD</h3>
            {rangeChips}
          </div>
          {phone ? (
            <>
              <div className="m-seg" role="group" aria-label="เลือกค่าที่จะดู">
                {METRICS.map((m) => <button type="button" key={m.id} className={metric === m.id ? "on" : ""} aria-pressed={metric === m.id} onClick={() => setMetric(m.id)}>{m.name}</button>)}
              </div>
              <div className="box stack m-fade" key={metric}>
                {metric === "temp" ? tempChart() : metric === "rh" ? <>{rhChart()}{heatRh()}</> : <>{vpdChart()}{heatVpd()}</>}
              </div>
            </>
          ) : (
            <div className="box stack">{tempChart()}{rhChart()}{vpdChart()}{heats()}</div>
          )}
        </section>
      )}

      {tab === "soil" && (
        <section className="block">
          <div className="shead row">
            <h3 className="bt">ดิน น้ำ และการคายระเหย</h3>
            {rangeChips}
          </div>
          <div className="box stack">
            {s.hasSoil ? soilChart() : <p className="none">ชุดข้อมูลนี้ไม่มีค่าความชื้นดินจาก Tensiometer</p>}
            {rainChart()}
            {etoChart()}
          </div>
        </section>
      )}

      {tab === "criteria" && (
        <section className="block">
          <div className="shead row">
            <h3 className="bt">เกณฑ์ระยะ “{stageShort}” และค่ารายสัปดาห์</h3>
            {rangeChips}
          </div>
          <div className="box stack">{critTable()}{weekTable()}</div>
          {notes}
        </section>
      )}
    </div>
  );
}
