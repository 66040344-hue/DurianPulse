/** คำแนะนำจากค่าคาดการณ์ แยกตามเรื่อง ทุกข้อแสดงเหตุผลและเกณฑ์ที่ใช้ */
import { thDate } from "./analyze";
import { LIMITS, shiftDate, type FcDay, type FcHour, type Forecast } from "./forecast";
import { DRY_TARGET, type Insight, type StageId } from "./rules";

export type Advice = {
  topic: "ให้น้ำ" | "ฝน" | "โรคและแมลง" | "การออกดอก";
  level: Insight["level"]; title: string; why: string; actions: string[];
  /** เกณฑ์ที่ยังไม่ได้รับการตรวจสอบ */
  unverified?: boolean;
};

const one = (v: number | null, d = 1) => (v === null ? "–" : v.toLocaleString("th-TH", { maximumFractionDigits: d }));
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** รวมชั่วโมงที่ติดกันเป็นช่วงเวลา */
export function windows(hours: FcHour[], test: (h: FcHour) => boolean): string[] {
  const out: [number, number][] = [];
  for (const h of hours) {
    if (!test(h)) continue;
    const last = out[out.length - 1];
    if (last && last[1] === h.hour) last[1] = h.hour + 1;
    else out.push([h.hour, h.hour + 1]);
  }
  return out.map(([a, b]) => `${hh(a)}–${hh(b)}`);
}

/** ความเชื่อมั่นของค่าที่ใช้ออกคำแนะนำ: ถ้าทดสอบแล้วไม่ผ่าน จะไม่ออกคำแนะนำจากค่านั้น */
export function trust(f: Forecast) {
  const state = (s: Forecast["temp"]["score"]) => (s ? (s.pass ? "pass" : "fail") : "untested");
  const temp = state(f.temp.score), rh = state(f.rh.score);
  return { temp, rh, tempOk: temp !== "fail", rhOk: rh !== "fail", vpdOk: temp !== "fail" && rh !== "fail" };
}

/** เกณฑ์ฝน: "น่าจะตก" ใช้ทั้งปริมาณและโอกาส */
export const rainLikely = (d: FcDay) => d.rain >= 1 && (d.prob === null || d.prob >= 40);

export function dayLevel(f: Forecast, d: FcDay, stage: StageId): { level: "ok" | "warn" | "bad"; flags: string[] } {
  const t = trust(f), flags: string[] = [];
  let level: "ok" | "warn" | "bad" = "ok";
  const raise = (l: "warn" | "bad", text: string) => { flags.push(text); if (level !== "bad") level = l; };
  if (d.rain >= 30) raise("bad", "ฝนหนัก");
  else if (rainLikely(d)) {
    if (stage === "induce" || (stage === "flower" && d.rain >= 10)) raise("warn", "ฝนรบกวน"); else flags.push("มีฝน");
  }
  if (t.vpdOk && (d.vpdmax ?? 0) > 2.5) raise(stage === "induce" ? "warn" : "bad", "แห้งจัด");
  if (t.tempOk && (d.tmax ?? 0) >= 35) raise("warn", "ร้อน");
  if (t.rhOk && d.wetHours >= 8) raise(d.wetHours >= 12 ? "bad" : "warn", "ชื้นจัด");
  return { level, flags };
}

/** แนวโน้มวันแล้งต่อเนื่องตามพยากรณ์ เริ่มจากวันนี้ */
export function dryOutlook(f: Forecast) {
  let n = f.dry.now, reach: string | null = null, broken: string | null = null;
  const series = f.days.map((d) => {
    const rain = d.date === f.today ? Math.max(d.rain, f.dry.todayRain) : d.rain;
    if (rain >= 1) { n = 0; broken ??= d.date; } else n++;
    if (!reach && n >= DRY_TARGET) reach = d.date;
    return { date: d.date, n };
  });
  /** ถ้าไม่มีฝนเลยจะครบวันไหน */
  const ifDry = shiftDate(f.today, Math.max(0, DRY_TARGET - f.dry.now - 1));
  return { series, reach: reach as string | null, broken: broken as string | null, ifDry };
}

export function tomorrowAdvice(f: Forecast, stage: StageId): Advice[] {
  const date = shiftDate(f.today, 1);
  const d = f.days.find((x) => x.date === date);
  if (!d) return [];
  const t = trust(f);
  const hs = f.hours.filter((h) => h.t.startsWith(date));
  const day = hs.filter((h) => h.hour >= 6 && h.hour < 19);
  const dryHours = windows(day, (h) => (h.vpd ?? 0) > 1.6);
  const dryStart = day.find((h) => (h.vpd ?? 0) > 1.6)?.hour;
  const rainHours = windows(hs, (h) => h.rain >= 0.2 || (h.prob ?? 0) >= 60);
  const soil = f.soil ? ` · แรงดึงน้ำดินล่าสุด ${one(f.soil.t1, 0)} / ${one(f.soil.t2, 0)} kPa (${thDate(f.soil.date)})` : "";
  const rainWhy = `ฝนคาดการณ์ ${one(d.rain)} มม. โอกาสสูงสุด ${one(d.prob, 0)}%`;
  const out: Advice[] = [];

  /* ให้น้ำ */
  const water = (level: Advice["level"], title: string, why: string, actions: string[]) => out.push({ topic: "ให้น้ำ", level, title, why: why + soil, actions });
  if (d.rain >= 10 && (d.prob ?? 100) >= 60)
    water("info", "เลื่อนการให้น้ำ รอดูฝน", `${rainWhy} (เกณฑ์: ≥10 มม. และโอกาส ≥60%)`, ["ตรวจความชื้นดินหลังฝน ก่อนตัดสินใจให้น้ำรอบถัดไป", "ถ้าฝนไม่ตกตามคาด ให้กลับมาให้น้ำตามแผน"]);
  else if (stage === "induce")
    water(rainLikely(d) ? "warn" : "ok", "คุมน้ำตามแผนต่อ", `ระยะชักนำตาดอก · ${rainWhy}`, ["ดูแลต้นเล็กและต้นที่ไม่ได้คุมน้ำให้ได้น้ำพอ", "ถ้าใบเหี่ยวมากตอนเช้า ให้น้ำเล็กน้อยและสังเกตต้นต่อ"]);
  else if (!t.vpdOk)
    water("info", "ยังไม่แนะนำจากค่าคาดการณ์", "อุณหภูมิหรือความชื้นทดสอบไม่ผ่านเกณฑ์ความแม่นยำ", ["ตัดสินใจจากค่าแรงดึงน้ำดินและการสังเกตในสวน"]);
  else if ((d.vpdmax ?? 0) > 1.6 && d.rain < 5)
    water((d.vpdmax ?? 0) > 2.5 ? "warn" : "ok", dryStart !== undefined ? `ควรให้น้ำก่อน ${hh(dryStart)}` : "ควรให้น้ำช่วงเช้า", `VPD สูงสุด ${one(d.vpdmax, 2)} kPa ช่วง ${dryHours.join(", ") || "–"} (เกณฑ์ >1.6) · ETo ${one(d.eto)} มม.`, ["ให้น้ำก่อนช่วงอากาศแห้ง", "คลุมโคนลดการระเหยจากหน้าดิน"]);
  else
    water("ok", "ให้น้ำตามแผนปกติ", `VPD สูงสุด ${one(d.vpdmax, 2)} kPa · ETo ${one(d.eto)} มม. · ${rainWhy}`, ["ใช้ค่าแรงดึงน้ำดินประกอบการตัดสินใจ"]);

  /* ฝน */
  const rt = f.rainTest;
  const skill = rt.n ? ` · 7 วันก่อนพยากรณ์มีฝน/ไม่มีฝนถูก ${rt.hit} จาก ${rt.n} วัน` : " · ยังไม่มีสถิติความแม่นยำของฝน";
  out.push({
    topic: "ฝน", level: d.rain >= 30 ? "bad" : rainLikely(d) ? "warn" : "ok",
    title: d.rain >= 30 ? "มีแนวโน้มฝนหนัก" : rainLikely(d) ? "มีแนวโน้มฝนตก" : (d.prob ?? 0) >= 40 ? "อาจมีฝนเล็กน้อย" : "ฝนมีแนวโน้มน้อย",
    why: rainWhy + skill,
    actions: [rainHours.length ? `ช่วงที่มีแนวโน้มตก: ${rainHours.join(", ")}` : "ไม่พบช่วงเวลาที่มีแนวโน้มฝนชัดเจน", ...(d.rain >= 30 ? ["เตรียมระบายน้ำในแปลง"] : [])],
  });

  /* โรคและแมลง + ช่วงพ่นสาร */
  const spray = windows(day, (h) => h.rain < 0.2 && (h.prob ?? 0) < 40 && (h.wind ?? 99) <= 3 && (h.temp ?? 99) <= 32 && (h.rh ?? 0) >= 50);
  const wet = t.rhOk && d.wetHours >= 8, hot = t.tempOk && (d.tmax ?? 0) >= 35;
  out.push({
    topic: "โรคและแมลง", level: wet && d.wetHours >= 12 ? "bad" : wet || hot ? "warn" : t.tempOk && t.rhOk ? "ok" : "info",
    title: wet && hot ? "ชื้นจัดและร้อน เฝ้าระวังทั้งโรคและแมลง" : wet ? "ชื้นจัดนาน เฝ้าระวังโรค" : hot ? "ร้อน เฝ้าระวังไรแดงและเพลี้ยไฟ" : t.tempOk && t.rhOk ? "ไม่พบสภาพเสี่ยงเด่นชัด" : "ประเมินความเสี่ยงได้บางส่วน",
    why: [t.rhOk ? `ชั่วโมง RH ≥${f.wetThr}% ${d.wetHours} ชม. (เกณฑ์ ≥8)` : "ความชื้นทดสอบไม่ผ่าน จึงไม่ประเมินโรค", t.tempOk ? `Tmax ${one(d.tmax)}°C (เกณฑ์ ≥35)` : "อุณหภูมิทดสอบไม่ผ่าน จึงไม่ประเมินแมลง"].join(" · "),
    actions: [
      ...(wet ? ["ตรวจโคนต้นและใบ หลีกเลี่ยงการให้น้ำช่วงเย็น"] : []),
      ...(hot ? ["ส่องใต้ใบและยอดอ่อนหาไรแดง เพลี้ยไฟ"] : []),
      t.vpdOk ? (spray.length ? `ช่วงที่น่าพ่นสาร: ${spray.join(", ")}` : "ไม่มีช่วงที่เข้าเกณฑ์พ่นสารในเวลากลางวัน") : "ยังไม่แนะนำช่วงพ่นสาร เพราะค่าคาดการณ์ทดสอบไม่ผ่าน",
      "เกณฑ์พ่นสาร: ฝนน้อย (<40%) ลม ≤3 m/s อุณหภูมิ ≤32°C ความชื้น ≥50% — รอตรวจสอบ",
    ],
    unverified: true,
  });

  /* การออกดอก ตามระยะต้น */
  const dry = dryOutlook(f);
  if (stage === "induce") {
    const resets = d.rain >= 1;
    const cool = t.tempOk && d.tmin !== null && d.tmin <= 22;
    const n = dry.series.find((x) => x.date === date)?.n ?? 0;
    out.push({
      topic: "การออกดอก", level: resets ? "warn" : "ok",
      title: resets ? "ฝนอาจทำให้เริ่มนับวันแล้งใหม่" : f.dry.known ? `แล้งต่อเนื่องจะเป็นราว ${n}${f.dry.open ? "+" : ""} วัน` : "พรุ่งนี้ไม่คาดว่ามีฝนรบกวน",
      why: `ฝน ${one(d.rain)} มม. (เกณฑ์วันแล้ง <1 มม.) · Tmin ${one(d.tmin)}°C ${!t.tempOk ? "(ทดสอบไม่ผ่าน)" : cool ? "คืนเย็นช่วยการออกดอก" : "ยังไม่เย็นถึง ≤22°C"}`,
      actions: [resets ? "ติดตามฝนจริง และดูว่าต้นแตกใบอ่อนหรือไม่" : "คุมน้ำต่อ และสังเกตตาดอก (ตาปู)"],
    });
  } else if (stage === "flower") {
    const risk = d.rain >= 10 || (t.vpdOk && (d.vpdmax ?? 0) > 2.5);
    out.push({
      topic: "การออกดอก", level: risk ? "warn" : t.vpdOk ? "ok" : "info",
      title: d.rain >= 10 ? "ฝนอาจชะเกสร" : t.vpdOk && (d.vpdmax ?? 0) > 2.5 ? "อากาศแห้งจัด เสี่ยงดอกร่วง" : "สภาพช่วงดอกไม่เสี่ยงเด่นชัด",
      why: `ฝน ${one(d.rain)} มม. · VPD สูงสุด ${one(d.vpdmax, 2)} kPa · Tmin ${one(d.tmin)}°C`,
      actions: [d.rain >= 10 ? "เลื่อนการช่วยผสมเกสรไปหลังฝนหยุด" : "ช่วยผสมเกสรช่วงค่ำที่อากาศเย็นลง"],
    });
  }
  return out;
}

export function weekAdvice(f: Forecast, stage: StageId): Advice[] {
  const days = f.days.filter((d) => d.date > f.today);
  if (!days.length) return [];
  const t = trust(f);
  const list = (ds: FcDay[]) => (ds.length ? ds.map((d) => thDate(d.date)).join(", ") : "ไม่มี");
  const rain = days.reduce((s, d) => s + d.rain, 0), eto = days.reduce((s, d) => s + d.eto, 0), bal = rain - eto;
  const rainy = days.filter(rainLikely), heavy = days.filter((d) => d.rain >= 20);
  const wet = days.filter((d) => d.wetHours >= 8), hot = days.filter((d) => (d.tmax ?? 0) >= 35), dryAir = days.filter((d) => (d.vpdmax ?? 0) > 2.5);
  const out: Advice[] = [];
  out.push({
    topic: "ให้น้ำ", level: stage !== "induce" && bal < -15 ? "warn" : "ok",
    title: bal < 0 ? `คาดว่าฝนน้อยกว่าการคายน้ำ ${one(-bal, 0)} มม.` : `คาดว่าฝนมากกว่าการคายน้ำ ${one(bal, 0)} มม.`,
    why: `7 วัน: ฝน ${one(rain)} มม. · ETo ${one(eto)} มม. (พืชอ้างอิง ยังไม่ใช่ค่าของทุเรียน)${t.vpdOk ? ` · วันที่ VPD >2.5: ${dryAir.length} วัน` : ""}`,
    actions: [stage === "induce" ? "ระยะคุมน้ำ: ใช้ดูแนวโน้มความแห้ง ไม่ใช่ปริมาณที่ต้องให้" : bal < 0 ? "วางแผนรอบให้น้ำให้สม่ำเสมอ และตรวจแรงดึงน้ำดิน" : "ระวังการให้น้ำเกินในวันที่ฝนตก"],
  });
  out.push({
    topic: "ฝน", level: heavy.length ? "warn" : "ok",
    title: heavy.length ? `เฝ้าระวังฝน ${heavy.length} วัน` : rainy.length ? `มีแนวโน้มฝน ${rainy.length} วัน` : "ฝนมีแนวโน้มน้อยตลอดสัปดาห์",
    why: `วันที่มีแนวโน้มฝน: ${list(rainy)} · ยิ่งไกลความแม่นยำยิ่งลดลง`,
    actions: [heavy.length ? `ฝน ≥20 มม.: ${list(heavy)} — ตรวจทางระบายน้ำ` : "ติดตามพยากรณ์ซ้ำทุกวัน"],
  });
  const risky = (t.rhOk && wet.length >= 3) || (t.tempOk && hot.length >= 3);
  out.push({
    topic: "โรคและแมลง", level: risky ? "warn" : t.tempOk && t.rhOk ? "ok" : "info",
    title: risky ? "มีสภาพเสี่ยงสะสมหลายวัน" : t.tempOk && t.rhOk ? "ความเสี่ยงสะสมไม่เด่นชัด" : "ประเมินความเสี่ยงได้บางส่วน",
    why: [t.rhOk ? `ชื้นจัด ≥8 ชม.: ${list(wet)}` : "ความชื้นทดสอบไม่ผ่าน", t.tempOk ? `ร้อน ≥35°C: ${list(hot)}` : "อุณหภูมิทดสอบไม่ผ่าน"].join(" · "),
    actions: [risky ? "เพิ่มความถี่ตรวจสวนในวันดังกล่าว" : "ตรวจสวนตามรอบปกติ"],
  });
  if (stage === "induce") {
    const d = dryOutlook(f);
    out.push({
      topic: "การออกดอก", level: d.broken ? "warn" : d.reach ? "ok" : "info",
      title: d.reach ? `คาดว่าแล้งครบราว ${DRY_TARGET} วัน วันที่ ${thDate(d.reach)}` : d.broken ? "พยากรณ์มีฝนรบกวนการนับวันแล้ง" : `ยังไม่ครบ ${DRY_TARGET} วันภายในสัปดาห์นี้`,
      why: !f.dry.known ? "ไม่มีข้อมูลฝนของเมื่อวานจากสถานี จึงนับจากพยากรณ์เท่านั้น" : `แล้งถึงเมื่อวาน ${f.dry.now}${f.dry.open ? "+" : ""} วัน${d.broken ? ` · คาดว่ามีฝนวันที่ ${thDate(d.broken)}` : ""}`,
      actions: [d.broken ? "ติดตามฝนจริงก่อนปรับแผน" : `ถ้าไม่มีฝนเลย จะครบราววันที่ ${thDate(d.ifDry)}`],
    });
  } else if (stage === "flower") {
    const bad = days.filter((x) => x.rain >= 10);
    out.push({
      topic: "การออกดอก", level: bad.length || (t.vpdOk && dryAir.length) ? "warn" : "ok",
      title: bad.length ? "มีวันที่ฝนอาจชะเกสร" : t.vpdOk && dryAir.length ? "มีวันอากาศแห้งจัดช่วงดอก" : "ไม่พบวันเสี่ยงเด่นชัดช่วงดอก",
      why: `ฝน ≥10 มม.: ${list(bad)}${t.vpdOk ? ` · VPD >2.5: ${list(dryAir)}` : ""}`,
      actions: ["เลือกวันช่วยผสมเกสรที่ฝนน้อยและอากาศไม่แห้งจัด"],
    });
  }
  return out;
}

export const limitText = `อุณหภูมิคลาดเฉลี่ยไม่เกิน ${LIMITS.temp}°C ความชื้นไม่เกิน ${LIMITS.rh}% และต้องดีกว่าการเดาว่า "เหมือนเมื่อวาน"`;
