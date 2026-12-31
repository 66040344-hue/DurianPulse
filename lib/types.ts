export type Rec = {
  ts: string; // "YYYY-MM-DD HH:mm" (เวลาท้องถิ่น)
  date: string; // "YYYY-MM-DD"
  hour: number;
  temp: number | null;
  rh: number | null;
  vpd: number | null; // VPD ใบ (Tleaf = Tair − 1.5 °C) แบบเดียวกับ smart-farm-iot
  pressure: number | null;
  wind: number | null; // m/s
  solar: number | null; // W/m²
  rain: number | null; // มม. ในช่วงบันทึกนั้น
  dailyRain: number | null; // มม. สะสมของวัน
  dailyEto: number | null; // มม./วัน (ถ้าไฟล์มีมา)
  t1: number | null; // tensiometer หัวที่ 1 (kPa)
  t2: number | null; // tensiometer หัวที่ 2 (kPa)
  water: number | null; // ลิตรที่ให้น้ำในช่วงนั้น
};

export type Station = {
  name: string;
  province?: string;
  amphoe?: string;
  tambon?: string;
  lat?: number;
  lon?: number;
  tensioQty?: number;
};

/** วันที่เจ้าของสวนสังเกตเห็นจริง (YYYY-MM-DD) */
export type Observed = { bud?: string; bloom?: string };

/** สวนที่ผู้ใช้เพิ่มไว้ (1 สวน = 1 สถานี) */
export type Farm = {
  id: string;
  name: string;
  sfiUser: string;
  station: Station;
  observed?: Observed;
};

export type Dataset = {
  farmId?: string; // มีค่าเมื่อข้อมูลมาจากสวนที่เพิ่มไว้ หรือชื่อสถานีตรงกับสวน
  station: Station;
  source: string; // คำอธิบายแหล่งข้อมูล
  recs: Rec[];
  notes: string[]; // ข้อสังเกตคุณภาพข้อมูลจากการอ่าน
};

export type Day = {
  date: string;
  n: number;
  coverage: number; // 0..1
  tmin: number | null;
  tmax: number | null;
  tavg: number | null;
  tnight: number | null; // 18:00–06:00
  tday: number | null; // 06:00–18:00
  dtr: number | null;
  rhmin: number | null;
  rhmax: number | null;
  rhavg: number | null;
  rhnight: number | null;
  vpdmin: number | null;
  vpdmax: number | null;
  vpdavg: number | null;
  vpdHours16: number; // ชั่วโมงที่ VPD > 1.6
  wetHours: number; // ชั่วโมงที่ RH ≥ เกณฑ์ใบเปียก
  rain: number | null;
  solarMax: number | null;
  rs: number | null; // MJ/m²/วัน
  windAvg: number | null;
  windMax: number | null;
  eto: number | null;
  t1: number | null;
  t2: number | null;
  t1min: number | null;
  t2min: number | null;
  water: number | null;
  dry: number | null; // จำนวนวันแล้งสะสม (ฝน < 1 มม.)
};
