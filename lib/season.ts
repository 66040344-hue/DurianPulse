/**
 * ประมาณระยะต้นทุเรียนจากภูมิภาคของสถานี และช่วงแล้งที่สถานีวัดได้
 *
 * เป็นการประมาณ ไม่ใช่การสังเกตต้นจริง จึงต้องให้ผู้ใช้แก้เองได้เสมอ
 * - ปฏิทินรายเดือนอนุมานย้อนจากฤดูเก็บเกี่ยวของแต่ละภาค (ตะวันออก เม.ย.–มิ.ย. · ใต้ มิ.ย.–ก.ย. · ศรีสะเกษ มิ.ย.–ส.ค.)
 * - ดอกบานราว 50 วันหลังฝนสุดท้าย (งานศึกษาภาคตะวันออก) · ตาดอกปรากฏราว 30 วันหลังเริ่มชักนำ
 * - ดอกบานถึงเก็บเกี่ยว 90–135 วัน
 */
import { DRY_TARGET, type StageId } from "./rules";
import type { Observed } from "./types";

export type RegionId = "east" | "south" | "sisaket";
/** วันเดียวของข้อมูลสถานี */
export type RainDay = { date: string; rain: number | null; coverage: number };
export type Estimate = { stage: StageId; from: "observed" | "station" | "calendar"; basis: string };

type Region = { name: string; provinces: string[]; months: StageId[] };

/** months: ระยะของเดือน ม.ค. ถึง ธ.ค. */
const REGION: Record<RegionId, Region> = {
  east: {
    name: "ภาคตะวันออก",
    provinces: ["จันทบุรี", "ระยอง", "ตราด", "ชลบุรี", "ฉะเชิงเทรา", "ปราจีนบุรี", "สระแก้ว", "chanthaburi", "rayong", "trat", "chonburi", "chachoengsao", "prachinburi", "sakaeo"],
    months: ["flower", "fruitset", "fruitset", "fruit", "fruit", "fruit", "flush", "flush", "flush", "flush", "induce", "induce"],
  },
  south: {
    name: "ภาคใต้",
    provinces: ["กระบี่", "ชุมพร", "ตรัง", "นครศรีธรรมราช", "นราธิวาส", "ปัตตานี", "พังงา", "พัทลุง", "ภูเก็ต", "ยะลา", "ระนอง", "สงขลา", "สตูล", "สุราษฎร์ธานี",
      "krabi", "chumphon", "trang", "nakhonsithammarat", "narathiwat", "pattani", "phangnga", "phatthalung", "phuket", "yala", "ranong", "songkhla", "satun", "suratthani"],
    months: ["induce", "induce", "flower", "fruitset", "fruitset", "fruit", "fruit", "fruit", "fruit", "flush", "flush", "flush"],
  },
  sisaket: {
    name: "ศรีสะเกษ",
    provinces: ["ศรีสะเกษ", "sisaket", "srisaket"],
    months: ["induce", "flower", "fruitset", "fruitset", "fruit", "fruit", "fruit", "fruit", "flush", "flush", "flush", "induce"],
  },
};

export const regionName = (id: RegionId) => REGION[id].name;

/** หาภูมิภาคจากชื่อจังหวัดของสถานี คืน null เมื่อยังไม่มีข้อมูลอ้างอิง */
export function regionOf(province: string | undefined): RegionId | null {
  const p = (province ?? "").replace(/^(จังหวัด|จ\.)/, "").replace(/[\s.\-]/g, "").toLowerCase();
  if (!p) return null;
  return (Object.keys(REGION) as RegionId[]).find((id) => REGION[id].provinces.includes(p)) ?? null;
}

const BLOOM_AFTER_RAIN = 50; // ดอกบานราวกี่วันหลังฝนสุดท้าย
const BUDS_AFTER_RAIN = 30; // ก่อนนี้ยังถือว่าอยู่ระยะชักนำ เพื่อไม่ให้แนะนำให้น้ำก่อนเห็นตาดอก
const FRUITSET_END = 56; // ผลอ่อน 0–8 สัปดาห์หลังดอกบาน
const HARVEST_END = 135;

const DAY = 864e5;
const at = (s: string) => Date.parse(s + "T00:00:00Z");
const add = (s: string, n: number) => new Date(at(s) + n * DAY).toISOString().slice(0, 10);
const diff = (a: string, b: string) => Math.round((at(a) - at(b)) / DAY);
const monthOf = (s: string) => +s.slice(5, 7) - 1;

/**
 * วันที่ต้องเริ่มดึงข้อมูลสถานี: 30 วันก่อนฤดูชักนำดอกรอบล่าสุด
 * คืน null เมื่อรอบนั้นจบไปแล้ว (ใช้ปฏิทินอย่างเดียว ไม่ต้องดึงข้อมูลเพิ่ม)
 */
export function historyStart(today: string, region: RegionId): string | null {
  const months = REGION[region].months;
  if (months[monthOf(today)] === "flush") return null;
  let [y, m] = [+today.slice(0, 4), monthOf(today)];
  // ย้อนไปจนถึงเดือนแรกของฤดูชักนำดอก
  for (let i = 0; i < 12 && !(months[m] === "induce" && months[(m + 11) % 12] !== "induce"); i++) {
    if (--m < 0) { m = 11; y--; }
  }
  return add(`${y}-${String(m + 1).padStart(2, "0")}-01`, -30);
}

/** ช่วงแล้ง (ฝน <1 มม.) ที่ยาวถึงเกณฑ์ครั้งล่าสุด ซึ่งครบเกณฑ์ในฤดูชักนำหรือฤดูดอก คืนวันฝนสุดท้ายก่อนช่วงนั้น */
function lastTrigger(days: RainDay[], today: string, region: RegionId): { lastRain: string; length: number } | null {
  // สถานีที่ไม่เคยวัดฝนได้เลย อาจเป็นเพราะเครื่องวัดเสีย จึงไม่นำมาใช้
  if (!days.some((d) => (d.rain ?? 0) >= 1)) return null;
  const months = REGION[region].months;
  let found: { lastRain: string; length: number } | null = null;
  let start = "", prev = "", length = 0;
  for (const d of days) {
    if (d.date > today) break;
    // วันที่ไม่มีข้อมูล ถือว่าไม่รู้ว่าฝนตกหรือไม่ จึงตัดช่วงแล้ง
    const dry = d.rain !== null && d.rain < 1 && d.coverage >= 0.5 && (!prev || diff(d.date, prev) === 1 || !length);
    prev = d.date;
    if (!dry) { length = 0; continue; }
    if (!length) start = d.date;
    length++;
    if (length >= DRY_TARGET) {
      const reached = months[monthOf(add(start, DRY_TARGET - 1))];
      if (reached === "induce" || reached === "flower") found = { lastRain: add(start, -1), length };
    }
  }
  return found;
}

const TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const short = (s: string) => `${+s.slice(8)} ${TH[monthOf(s)]}`;

const BUD_VALID = 70; // ตาดอกที่บันทึกไว้นานเกินนี้โดยไม่บันทึกวันดอกบาน ถือว่าเก่าแล้ว

/** ระยะจากวันที่สังเกตเห็นจริงในสวน คืน null เมื่อไม่ได้บันทึก หรือรอบนั้นจบไปแล้ว */
export function observedStage(today: string, o: Observed | undefined): Estimate | null {
  if (o?.bloom && o.bloom <= today) {
    const after = diff(today, o.bloom);
    if (after < HARVEST_END) {
      const stage: StageId = after < 7 ? "flower" : after < FRUITSET_END ? "fruitset" : "fruit";
      return { stage, from: "observed", basis: `วันดอกบานที่บันทึก ${short(o.bloom)} (ผ่านมา ${after} วัน)` };
    }
  }
  if (o?.bud && o.bud <= today && !(o.bloom && o.bloom >= o.bud)) {
    const after = diff(today, o.bud);
    if (after <= BUD_VALID) return { stage: "flower", from: "observed", basis: `วันที่เห็นตาดอกซึ่งบันทึกไว้ ${short(o.bud)} (ผ่านมา ${after} วัน)` };
  }
  return null;
}

export function estimateStage(today: string, region: RegionId, days?: RainDay[]): Estimate {
  const r = REGION[region];
  const calendar: Estimate = { stage: r.months[monthOf(today)], from: "calendar", basis: `ปฏิทิน${r.name} เดือน ${TH[monthOf(today)]}` };
  const t = days && historyStart(today, region) ? lastTrigger(days, today, region) : null;
  if (!t) return calendar;

  const since = diff(today, t.lastRain);
  const after = since - BLOOM_AFTER_RAIN; // วันหลังดอกบานโดยประมาณ
  const stage: StageId = since < BUDS_AFTER_RAIN ? "induce" : after < 7 ? "flower" : after < FRUITSET_END ? "fruitset" : after < HARVEST_END ? "fruit" : "flush";
  return { stage, from: "station", basis: `สถานีวัดช่วงแล้ง ${t.length} วัน หลังฝนวันที่ ${short(t.lastRain)} (${r.name})` };
}
