import "server-only";
import type { Station } from "@/lib/types";
import { HttpError } from "./http";

const BASE = process.env.SFI_BASE_URL || "http://www.smart-farm-iot.com/export_weather/php/";

async function get(path: string, params: Record<string, string>) {
  const url = BASE + path + "?" + new URLSearchParams(params).toString();
  try {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(50000) });
    if (!r.ok) throw new HttpError(502, `smart-farm-iot ตอบกลับ ${r.status}`);
    return await r.text();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    // ไม่บันทึก url เพราะมีชื่อบัญชีของผู้ใช้
    console.error("smart-farm-iot:", e);
    throw new HttpError(502, "เชื่อมต่อ smart-farm-iot ไม่ได้ กรุณาลองใหม่อีกครั้ง");
  }
}

/** ตรวจรหัสผ่านฝั่งเซิร์ฟเวอร์ (ไม่ส่งรหัสจริงกลับไปที่เบราว์เซอร์) */
export async function checkPassword(username: string, password: string): Promise<boolean> {
  const pass = (await get("CheckPass.php", { Username: username })).trim();
  return !!pass && pass !== "NoRow" && pass === password;
}

/** ตรวจบัญชีที่ผู้ใช้กรอกเข้ามา */
export async function requireSfiLogin(username: string, password: string) {
  if (!username || !password) throw new HttpError(400, "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน Smart Farm");
  // ใช้ 400 เพราะ 401 สงวนไว้สำหรับการ Login ของเว็บนี้
  if (!(await checkPassword(username, password))) throw new HttpError(400, "ชื่อผู้ใช้หรือรหัสผ่าน Smart Farm ไม่ถูกต้อง");
}

export async function listStations(username: string): Promise<Station[]> {
  const raw = JSON.parse(await get("SelectStationData.php", { Username: username }));
  return (Array.isArray(raw) ? raw : []).map((s: Record<string, unknown>) => {
    const eq = Array.isArray(s.Equipment) ? (s.Equipment as Record<string, string>[]) : [];
    const ten = eq.find((e) => e.Equipment === "Tensiometer");
    const st: Station = { name: String(s.Stationname ?? ""), province: String(s.Province ?? ""), amphoe: String(s.Amphoe ?? ""), tambon: String(s.Tambon ?? ""), tensioQty: ten ? Number(ten.Qty) || 0 : 0 };
    // ไม่ใส่ค่า undefined เพราะ Firestore ไม่รับ
    const lat = Number(s.Lat), lon = Number(s.Lon);
    if (lat) st.lat = lat;
    if (lon) st.lon = lon;
    return st;
  });
}

export async function readData(username: string, station: string, start: string, end: string, soil: boolean) {
  const q = { Username: username, Stationname: station, StartDate: start, EndDate: end };
  const [w, t] = await Promise.all([get("SelectWeather.php", q), soil ? get("SelectTensio.php", q) : Promise.resolve("[]")]);
  const wj = JSON.parse(w || "[]") as Record<string, string>[];
  const tj = JSON.parse(t || "[]") as Record<string, string>[];
  // ส่งแบบย่อเพื่อลดขนาด
  const weather = wj.map((r) => [r.DateTime, r.Temp, r.Humid, r.Pressure, r.Wind, r.Solar, r.Rain, r.DailyRain]);
  const tensio = tj.map((r) => [r.DateTime, r.SubID, r.Tensio1, r.Tensio2, r.Qty, r.Lite]);
  return { weather, tensio };
}
