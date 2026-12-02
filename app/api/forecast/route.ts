import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const FORECAST = "https://api.open-meteo.com/v1/forecast";
const PREVIOUS = "https://previous-runs-api.open-meteo.com/v1/forecast";
const VARS = ["temperature_2m", "relative_humidity_2m", "precipitation", "precipitation_probability", "wind_speed_10m", "shortwave_radiation", "et0_fao_evapotranspiration"];
/** ตัวแปรที่ใช้เทียบกับค่าจริง (พยากรณ์ที่ออกไว้ล่วงหน้า 1 วัน) */
const PREV_VARS = ["temperature_2m", "relative_humidity_2m", "precipitation", "wind_speed_10m", "shortwave_radiation"];

type Hourly = Record<string, (number | null)[]> & { time: string[] };

async function get(base: string, params: Record<string, string>): Promise<Hourly> {
  const r = await fetch(base + "?" + new URLSearchParams(params).toString(), { next: { revalidate: 1800 }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Open-Meteo ตอบกลับ ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j?.hourly?.time)) throw new Error("รูปแบบข้อมูลพยากรณ์ไม่ถูกต้อง");
  return j.hourly;
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const lat = Number(q.get("lat") || NaN), lon = Number(q.get("lon") || NaN);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return NextResponse.json({ error: "พิกัดไม่ถูกต้อง" }, { status: 400 });
  // ปัดพิกัดเหลือ 2 ตำแหน่ง (ราว 1 กม.) ก่อนส่งออกไปภายนอก
  const common = { latitude: lat.toFixed(2), longitude: lon.toFixed(2), timezone: "Asia/Bangkok", wind_speed_unit: "ms" };
  try {
    const [forecast, previous] = await Promise.all([
      get(FORECAST, { ...common, hourly: VARS.join(","), past_days: "15", forecast_days: "8" }),
      // ถ้าส่วนนี้ล่ม ยังแสดงพยากรณ์ได้ เพียงแต่ไม่ได้ปรับตามสวน
      get(PREVIOUS, { ...common, hourly: PREV_VARS.map((v) => v + "_previous_day1").join(","), past_days: "15", forecast_days: "1" }).catch(() => null),
    ]);
    const rows = (h: Hourly, suffix: string) =>
      h.time.map((t, i) => {
        const v = (k: string) => h[k + suffix]?.[i] ?? null;
        return {
          t: t.replace("T", " "), temp: v("temperature_2m"), rh: v("relative_humidity_2m"), rain: v("precipitation"),
          prob: v("precipitation_probability"), wind: v("wind_speed_10m"), solar: v("shortwave_radiation"), eto: v("et0_fao_evapotranspiration"),
        };
      });
    return NextResponse.json({ forecast: rows(forecast, ""), previous: previous ? rows(previous, "_previous_day1") : [] }, { headers: { "Cache-Control": "private, max-age=600" } });
  } catch (e) {
    return NextResponse.json({ error: "ดึงข้อมูลพยากรณ์ไม่สำเร็จ: " + (e instanceof Error ? e.message : String(e)) }, { status: 502 });
  }
}
