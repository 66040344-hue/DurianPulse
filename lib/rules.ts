import type { Analysis } from "./analyze";
import { thDate, r1 } from "./analyze";
import type { Day } from "./types";

export type Level = "ok" | "mid" | "warn" | "bad" | "na";
export type StageId = "flush" | "induce" | "flower" | "fruitset" | "fruit";

export const STAGES: { id: StageId; name: string; short: string }[] = [
  { id: "flush", name: "แตกใบอ่อน / สะสมอาหาร", short: "แตกใบอ่อน" },
  { id: "induce", name: "เตรียมออกดอก / คุมน้ำ (ชักนำตาดอก)", short: "ชักนำตาดอก" },
  { id: "flower", name: "ตาดอก – ดอกบาน – ผสมเกสร", short: "ดอก" },
  { id: "fruitset", name: "ติดผล – ผลอ่อน (0–8 สัปดาห์)", short: "ผลอ่อน" },
  { id: "fruit", name: "ผลโต – ก่อนเก็บเกี่ยว", short: "ผลโต" },
];

export const REGIONS = [{ id: "east", name: "ภาคตะวันออก" }];

/** จำนวนวันแล้งต่อเนื่อง (โดยประมาณ) ที่ช่วยกระตุ้นการสร้างตาดอก */
export const DRY_TARGET = 18;

type Crit = { key: keyof Day; label: string; short: string; fmt?: (v: number) => string; level: (v: number) => Level; rule: string };

/** เกณฑ์ตารางสีรายวัน ปรับตามระยะต้น */
export function criteria(stage: StageId, wetThr: number, hasSoil: boolean): Crit[] {
  const c: Crit[] = [
    { key: "tmax", label: "Tmax °C", short: "Tmax", level: (v) => (v >= 36 ? "bad" : v >= 35 ? "warn" : "ok"), rule: "<35 เขียว · 35–35.9 เหลือง · ≥36 แดง" },
  ];
  if (stage === "induce")
    c.push(
      { key: "tmin", label: "Tmin °C", short: "Tmin", level: (v) => (v <= 22 ? "ok" : v <= 23.5 ? "mid" : "warn"), rule: "≤22 เขียว (คืนเย็นช่วยการออกดอก) · ≤23.5 เทา · สูงกว่า เหลือง" },
      { key: "dtr", label: "ต่างกัน °C", short: "ΔT", level: (v) => (v >= 12 ? "ok" : v >= 10 ? "mid" : "warn"), rule: "Tmax−Tmin ≥12 เขียว · 10–11.9 เทา · <10 เหลือง" },
    );
  if (stage === "flower")
    c.push({ key: "tmin", label: "Tmin °C", short: "Tmin", level: (v) => (v < 15 ? "bad" : v < 18 ? "warn" : "ok"), rule: "≥18 เขียว · 15–17.9 เหลือง · <15 แดง (ผสมไม่ติด)" });
  c.push({ key: "wetHours", label: `ชม. RH≥${wetThr}%`, short: "ชื้นจัด", fmt: (v) => String(Math.round(v)), level: (v) => (v >= 12 ? "bad" : v >= 8 ? "warn" : "ok"), rule: `ชั่วโมงที่ RH ≥ ${wetThr}% (ใบเปียกนาน เสี่ยงโรค): <8 เขียว · 8–11 เหลือง · ≥12 แดง` });
  const rhmin: Record<StageId, (v: number) => Level> = {
    induce: (v) => (v < 45 ? "warn" : "ok"),
    flower: (v) => (v < 50 ? "bad" : v < 60 ? "warn" : "ok"),
    fruitset: (v) => (v < 45 ? "bad" : v < 55 ? "warn" : "ok"),
    fruit: (v) => (v < 45 ? "warn" : "ok"),
    flush: (v) => (v < 45 ? "warn" : "ok"),
  };
  const rhRule: Record<StageId, string> = {
    induce: "<45 เหลือง", flower: "<60 เหลือง · <50 แดง (เกสรแห้ง)", fruitset: "<55 เหลือง · <45 แดง", fruit: "<45 เหลือง", flush: "<45 เหลือง",
  };
  c.push({ key: "rhmin", label: "RH ต่ำสุด %", short: "RHmin", level: rhmin[stage], rule: `RH ต่ำสุด ${rhRule[stage]}` });
  const strict = stage !== "induce";
  c.push(
    { key: "vpdmax", label: "VPD สูงสุด", short: "VPD", fmt: (v) => v.toFixed(2).replace(/0$/, ""), level: (v) => (v > 2.5 ? (strict ? "bad" : "warn") : v > 1.6 ? (strict ? "warn" : "ok") : "ok"), rule: strict ? "VPD สูงสุด ≤1.6 เขียว · ถึง 2.5 เหลือง · >2.5 แดง" : "VPD สูงสุด ≤2.5 เขียว · >2.5 เหลือง (ช่วงคุมน้ำอากาศแห้งเป็นเรื่องปกติ)" },
    { key: "vpdHours16", label: "ชม. VPD>1.6", short: "ชม.VPD", fmt: (v) => String(Math.round(v)), level: (v) => (v >= 6 ? (strict ? "bad" : "warn") : v >= 3 ? (strict ? "warn" : "ok") : "ok"), rule: strict ? "ชม. VPD>1.6: <3 เขียว · 3–5 เหลือง · ≥6 แดง" : "ชม. VPD>1.6: ≥6 เหลือง" },
  );
  const rain: Record<StageId, (v: number) => Level> = {
    induce: (v) => (v < 1 ? "ok" : v < 10 ? "warn" : "bad"),
    flower: (v) => (v >= 10 ? "bad" : v >= 1 ? "warn" : "ok"),
    fruitset: (v) => (v >= 30 ? "warn" : "ok"),
    fruit: (v) => (v >= 30 ? "bad" : v >= 15 ? "warn" : "ok"),
    flush: (v) => (v >= 50 ? "warn" : "ok"),
  };
  const rainRule: Record<StageId, string> = {
    induce: "ฝน <1 เขียว (วันแล้ง) · 1–9.9 เหลือง · ≥10 แดง",
    flower: "ฝน 0 เขียว · 1–9.9 เหลือง · ≥10 แดง (ชะเกสร)",
    fruitset: "ฝน ≥30 เหลือง",
    fruit: "ฝน ≥15 เหลือง · ≥30 แดง (ความชื้นดินผันผวน)",
    flush: "ฝน ≥50 เหลือง (น้ำขัง)",
  };
  c.push({ key: "rain", label: "ฝน มม.", short: "ฝน", level: rain[stage], rule: rainRule[stage] });
  if (hasSoil) {
    const soil = stage === "induce"
      ? (v: number) => (v > -10 ? "warn" : v > -30 ? "mid" : "ok")
      : (v: number) => (v > -5 ? "warn" : v >= -40 ? "ok" : v >= -60 ? "warn" : "bad");
    c.push({ key: "t1", label: "ดิน หัว 1 kPa", short: "ดิน1", fmt: (v) => String(Math.round(v)), level: soil as (v: number) => Level, rule: stage === "induce" ? "แรงดึงน้ำดิน (เฉลี่ย): ต่ำกว่า −30 เขียว (ดินแห้งลงตามแผนคุมน้ำ) · −10 ถึง −30 เทา · สูงกว่า −10 เหลือง (ดินยังชื้น)" : "แรงดึงน้ำดิน: −5 ถึง −40 เขียว · −40 ถึง −60 เหลือง · ต่ำกว่า −60 แดง (ดินแห้ง) · สูงกว่า −5 เหลือง (ดินแฉะ)" });
    c.push({ key: "t2", label: "ดิน หัว 2 kPa", short: "ดิน2", fmt: (v) => String(Math.round(v)), level: soil as (v: number) => Level, rule: "หัวที่ 2 ใช้เกณฑ์เดียวกัน" });
  }
  return c;
}

export type Insight = { level: "ok" | "warn" | "bad" | "info"; tag: string; title: string; body: string; actions: string[] };

const ds = (dates: string[], max = 6) => (dates.length > max ? dates.slice(0, max).map((d) => thDate(d)).join(", ") + ` และอีก ${dates.length - max} วัน` : dates.map((d) => thDate(d)).join(", "));

export function insights(a: Analysis, stage: StageId): Insight[] {
  const s = a.summary, days = a.days, out: Insight[] = [];
  const last7 = days.slice(-7);
  const rainy7 = last7.filter((d) => (d.rain ?? 0) >= 1);
  const vpd25 = days.filter((d) => (d.vpdmax ?? 0) > 2.5).map((d) => d.date);
  const hot = days.filter((d) => (d.tmax ?? 0) >= 35).map((d) => d.date);
  const wet = days.filter((d) => d.wetHours >= 8).map((d) => d.date);
  let maxWin = 0, winEnd = "";
  for (let i = 0; i < days.length; i++) {
    const w = days.slice(Math.max(0, i - 6), i + 1).reduce((t, d) => t + (d.rain ?? 0), 0);
    if (w > maxWin) { maxWin = w; winEnd = days[i].date; }
  }

  // ---- ตามระยะต้น ----
  if (stage === "induce") {
    const need = DRY_TARGET;
    const lvl = s.dryNow >= 14 ? "ok" : s.dryNow >= 7 ? "warn" : "bad";
    out.push({
      level: lvl, tag: "ชักนำตาดอก", title: s.dryNow >= 14 ? "แล้งต่อเนื่องนานพอที่จะเริ่มเห็นผล" : s.dryNow >= 7 ? "สภาพเริ่มเอื้อ แต่แล้งยังไม่นานพอ" : "ยังมีฝนรบกวนการคุมน้ำ",
      body: `ฝน <1 มม./วันต่อเนื่อง ${s.dryAtLeast ? "อย่างน้อย " : ""}${s.dryNow} วัน${s.dryNowFrom ? ` (ตั้งแต่ ${thDate(s.dryNowFrom)})` : ""} · คืนที่ Tmin ≤22°C ${s.coolNights} คืน · Tmax−Tmin เฉลี่ย ${s.dtrAvg}°C · งานวิจัยรายงานว่าแล้ง (ฝน <1 มม./วัน) ต่อเนื่องราว ${need} วันช่วยกระตุ้นการสร้างตาดอก`,
      actions: [
        "ถ้าใบชุดสุดท้ายแก่เต็มที่แล้ว คุมน้ำต่อจนเห็นตาดอก (ตาปู) ชัด แล้วค่อยกลับมาให้น้ำทีละน้อย",
        rainy7.length ? `7 วันล่าสุดมีฝน ${rainy7.length} วัน (${ds(rainy7.map((d) => d.date))}) — ระวังต้นแตกใบอ่อนแทนดอก` : "7 วันล่าสุดไม่มีฝน ≥1 มม.",
        s.waterDays.length ? `มีการให้น้ำ ${s.waterDays.length} วัน (${ds(s.waterDays)}) รวม ${s.waterTotal} ลิตร — ตรวจว่าเป็นไปตามแผนคุมน้ำ` : "ไม่พบการให้น้ำจากระบบในช่วงนี้",
      ],
    });
  }
  if (stage === "flower") {
    out.push({
      level: vpd25.length ? "bad" : s.daysVpd16 ? "warn" : "ok", tag: "ดอก", title: vpd25.length ? "อากาศแห้งจัดช่วงบ่าย เสี่ยงดอก/เกสรแห้งร่วง" : "ความแห้งของอากาศอยู่ในเกณฑ์รับได้",
      body: `VPD >2.5 kPa ${vpd25.length} วัน · RH ต่ำสุด ${s.rhmin?.v ?? "–"}% · Tmax ≥35°C ${s.daysT35} วัน (การผสมเกสรที่ 30°C ติดผลดีกว่า 35°C)`,
      actions: ["ให้น้ำน้อยแต่สม่ำเสมอ หรือพ่นหมอกเพิ่มความชื้นช่วงบ่าย", "ผสมเกสรช่วงค่ำที่อากาศเย็นลง", s.heavyRainDays ? `มีวันฝน ≥10 มม. ${s.heavyRainDays} วัน — ฝนช่วงดอกบานชะเกสร ควรเลื่อนการผสมหลังฝนหยุด` : "ไม่มีฝนหนักช่วงนี้"],
    });
  }
  if (stage === "fruitset") {
    out.push({
      level: vpd25.length >= 3 ? "bad" : vpd25.length ? "warn" : "ok", tag: "ผลอ่อน", title: vpd25.length ? "ความเครียดจากอากาศแห้ง เสี่ยงผลอ่อนร่วง" : "อากาศไม่สร้างความเครียดรุนแรง",
      body: `VPD >2.5 kPa ${vpd25.length} วัน · ชั่วโมง VPD >1.6 เฉลี่ย ${s.vpdHours16Avg} ชม./วัน · ฝน ≥10 มม. ${s.heavyRainDays} วัน`,
      actions: ["รักษาความชื้นดินให้สม่ำเสมอ หลีกเลี่ยงการปล่อยให้แห้งแล้วให้น้ำมากทันที", "สังเกตการร่วงของผลหลังวันที่ร้อนแห้งจัด"],
    });
  }
  if (stage === "fruit") {
    out.push({
      level: maxWin >= 50 ? "bad" : maxWin >= 25 ? "warn" : "ok", tag: "ผลโต", title: maxWin >= 25 ? "ฝนสะสมสูง ความชื้นดินผันผวน" : "ฝนไม่มากจนกระทบคุณภาพเนื้อ",
      body: `ฝนสูงสุดใน 7 วัน ${r1(maxWin)} มม. (ถึง ${winEnd ? thDate(winEnd) : "–"}) · ความชื้นดินขึ้นลงแรงช่วงผลแก่สัมพันธ์กับปัญหาเนื้อ เช่น ไส้ซึม`,
      actions: ["รักษาระดับน้ำให้คงที่ ไม่ให้แห้งจัดสลับเปียกจัด", "เตรียมระบายน้ำในแปลงถ้ามีฝนต่อเนื่อง"],
    });
  }
  if (stage === "flush") {
    out.push({
      level: s.daysVpd25 >= 5 ? "warn" : "ok", tag: "ใบอ่อน", title: s.daysVpd25 >= 5 ? "ใบอ่อนเสี่ยงขาดน้ำในวันร้อนแห้ง" : "สภาพเหมาะกับการแตกใบ",
      body: `VPD >2.5 kPa ${s.daysVpd25} วัน · ฝนรวม ${s.rainTotal ?? "–"} มม. · ใบอ่อนเป็นช่วงที่เพลี้ยไก่แจ้และโรคใบติด/ใบไหม้เข้าทำลายง่าย`,
      actions: ["ให้น้ำและปุ๋ยให้ใบชุดใหม่สมบูรณ์", "ตรวจยอดอ่อนหาเพลี้ยไก่แจ้ทุก 3–4 วัน"],
    });
  }

  // ---- ทุกระยะ ----
  if (s.daysVpd16 > 0 && stage !== "flower" && stage !== "fruitset")
    out.push({
      level: s.daysVpd25 >= 5 ? "bad" : "warn", tag: "อากาศแห้ง", title: "บ่ายร้อนแห้ง ต้นคายน้ำสูง",
      body: `VPD สูงสุดเกิน 1.6 kPa ${s.daysVpd16} วัน, เกิน 2.5 kPa ${s.daysVpd25} วัน (สูงสุด ${s.vpdmax?.v ?? "–"} kPa วันที่ ${s.vpdmax ? ds(s.vpdmax.dates, 2) : "–"}) · เฉลี่ย ${s.vpdHours16Avg} ชม./วันที่ VPD >1.6`,
      actions: stage === "induce" ? ["ต้นเล็กและต้นที่ไม่ได้คุมน้ำ ให้น้ำพอและคลุมโคน"] : ["ให้น้ำก่อนช่วงบ่ายในวันที่คาดว่าร้อนแห้ง", "คลุมโคนลดการระเหยจากหน้าดิน"],
    });
  if (hot.length)
    out.push({
      level: "warn", tag: "แมลง", title: "ร้อนแห้ง เอื้อไรแดงและเพลี้ยไฟ",
      body: `Tmax ≥35°C ${hot.length} วัน (${ds(hot)})`,
      actions: ["ส่องใต้ใบสัปดาห์ละครั้ง ดูใบด่างซีด/ฝุ่นสีเทา", stage === "induce" || stage === "flower" ? "ช่วงแทงตาดอก/ดอก ระวังเพลี้ยไฟทำลายตาดอก" : "ระวังเพลี้ยไก่แจ้เมื่อแตกยอด"],
    });
  if (maxWin >= 50 || wet.length >= 5)
    out.push({
      level: maxWin >= 80 ? "bad" : "warn", tag: "โรค", title: "เสี่ยงไฟทอปธอรา / โรคใบ",
      body: `ฝนสะสมสูงสุดใน 7 วัน ${r1(maxWin)} มม. (ถึง ${thDate(winEnd)}) · คืนที่ชื้นจัด (RH ≥${s.wetThr}% ≥8 ชม.) ${wet.length} วัน`,
      actions: ["ตรวจโคนต้น: แผลน้ำเยิ้ม เปลือกช้ำ ใบเหลืองร่วง — อาการรากเน่าโคนเน่ามักโผล่เมื่อต้นเริ่มขาดน้ำ", "ตัดแต่งให้ทรงพุ่มโปร่ง ลดความชื้นสะสม"],
    });
  if (s.hasSoil) {
    const t1 = s.t1Last, t2 = s.t2Last;
    const dry = (t1 ?? 0) < -40 || (t2 ?? 0) < -40;
    out.push({
      level: stage === "induce" ? "info" : dry ? "warn" : "ok", tag: "ความชื้นดิน", title: dry ? "ดินเริ่มแห้ง (แรงดึงน้ำต่ำกว่า −40 kPa)" : "ความชื้นดินยังอยู่ในช่วงชื้น",
      body: `แรงดึงน้ำดินเฉลี่ยวันล่าสุด หัว 1 = ${t1 ?? "–"} kPa, หัว 2 = ${t2 ?? "–"} kPa · ยิ่งติดลบมาก ดินยิ่งแห้ง (0 ถึง −10 ดินแฉะ, −10 ถึง −30 ชื้นดี, ต่ำกว่า −40 เริ่มแห้ง — ค่าทั่วไป ขึ้นกับชนิดดิน)`,
      actions: stage === "induce" ? ["ใช้ค่าแรงดึงน้ำยืนยันว่าดินแห้งลงจริงระหว่างคุมน้ำ"] : ["ให้น้ำเมื่อแรงดึงลดต่ำกว่าเกณฑ์ที่สวนใช้", "ดูกราฟหลังให้น้ำ: ค่าควรกลับขึ้นใกล้ −10 ถ้าน้ำซึมถึงรากพอ"],
    });
  }
  return out;
}

/** ประโยคสรุปบนหัวรายงาน */
export function headline(a: Analysis): string {
  const s = a.summary, parts: string[] = [];
  parts.push(`ฝนรวม ${s.rainTotal ?? "–"} มม. (${s.rainDays} วันที่ฝน ≥1 มม.)`);
  if (s.dryNow >= 3) parts.push(`แล้งต่อเนื่อง ${s.dryAtLeast ? "อย่างน้อย " : ""}${s.dryNow} วันถึง ${thDate(s.to)}`);
  if (s.daysT35) parts.push(`ร้อน ≥35°C ${s.daysT35} วัน`);
  if (s.daysVpd25) parts.push(`VPD >2.5 kPa ${s.daysVpd25} วัน`);
  return parts.join(" · ");
}
