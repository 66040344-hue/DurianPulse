/** นับวันแล้ง (ฝน <1 มม.) ย้อนหลังก่อนช่วงที่เลือกดู เพื่อให้ตัวเลขไม่ถูกตัดตามช่วงวันที่ */
export type Prior = {
  days: number;
  /** วันแรกของช่วงแล้งที่นับได้ */
  from?: string;
  /** true = ยังไม่พบวันฝนก่อนหน้า ตัวเลขจึงเป็น "อย่างน้อย" */
  open: boolean;
};

export const DRY_LOOKBACK = 180;

const prevDay = (s: string) => new Date(Date.parse(s + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);

/**
 * นับต่อจาก acc โดยไล่จากวัน end ถอยไปถึง start
 * done = รู้คำตอบแล้ว (พบวันฝน หรือข้อมูลขาด) ไม่ต้องดึงย้อนไปอีก
 */
export function countBack(days: { date: string; rain: number | null; coverage: number }[], start: string, end: string, acc: Prior): Prior & { done: boolean } {
  const byDate = new Map(days.map((d) => [d.date, d]));
  let { days: n, from } = acc;
  for (let date = end; date >= start; date = prevDay(date)) {
    const d = byDate.get(date);
    if (d?.rain != null && d.rain >= 1) return { days: n, from, open: false, done: true };
    // ไม่มีข้อมูล หรือข้อมูลไม่ถึงครึ่งวัน ไม่รู้ว่าฝนตกหรือไม่
    if (!d || d.rain === null || d.coverage < 0.5) return { days: n, from, open: true, done: true };
    n++; from = date;
  }
  return { days: n, from, open: true, done: false };
}
