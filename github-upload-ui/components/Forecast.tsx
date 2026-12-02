"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { thDate } from "@/lib/analyze";
import { dayLevel, limitText, tomorrowAdvice, trust, weekAdvice, type Advice } from "@/lib/advice";
import { bangkokNow, buildForecast, shiftDate, type FcRaw, type Forecast as Model, type Score } from "@/lib/forecast";
import type { StageId } from "@/lib/rules";
import type { Dataset } from "@/lib/types";
import { C } from "./charts";

type Coords = { lat: number; lon: number };
type State = {
  ds: Dataset | undefined;
  status: "idle" | "loading" | "ready" | "error";
  step: string; error: string; stationError: string;
  data: { raw: FcRaw; recent: Dataset | null; now: string } | null;
};
const IDLE: State = { ds: undefined, status: "idle", step: "", error: "", stationError: "", data: null };

/** เก็บผลพยากรณ์ไว้ระดับหน้าหลัก เพื่อไม่ต้องดึงใหม่เมื่อสลับแท็บ */
export function useForecast(ds: Dataset | undefined, loadRecent: (ds: Dataset) => Promise<Dataset | null>) {
  const [state, setState] = useState<State>(IDLE);
  const [manual, setManual] = useState<Coords | null>(null);
  const ticket = useRef(0);
  const name = ds?.station.name;

  useEffect(() => {
    setManual(null);
    if (!name) { ticket.current++; setState(IDLE); return; }
    try { const s = localStorage.getItem("coords:" + name); if (s) setManual(JSON.parse(s)); } catch {}
  }, [name]);

  const own = ds?.station.lat !== undefined && ds?.station.lon !== undefined ? { lat: ds.station.lat, lon: ds.station.lon } : null;
  const coords = own ?? manual;
  const lat = coords?.lat, lon = coords?.lon;
  const loader = useRef(loadRecent);
  loader.current = loadRecent;

  const load = useCallback(async () => {
    if (!ds || lat === undefined || lon === undefined) return;
    const id = ++ticket.current;
    const base = { ds, error: "", stationError: "" };
    setState((s) => ({ ...base, status: "loading", step: "ดึงข้อมูลสถานี 14 วันล่าสุด", data: s.ds === ds ? s.data : null }));
    let recent: Dataset | null = null, stationError = "";
    try { recent = await loader.current(ds); } catch (e) { stationError = (e as Error).message; }
    if (id !== ticket.current) return;
    setState((s) => ({ ...s, stationError, step: "ดึงพยากรณ์อากาศจาก Open-Meteo" }));
    try {
      const r = await fetch(`/api/forecast?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`);
      const j = await r.json().catch(() => ({ error: `เซิร์ฟเวอร์ตอบกลับ ${r.status}` }));
      if (!r.ok || j.error) throw new Error(j.error || `เกิดข้อผิดพลาด ${r.status}`);
      if (id !== ticket.current) return;
      setState({ ...base, stationError, status: "ready", step: "", data: { raw: j, recent, now: bangkokNow() } });
    } catch (e) {
      if (id !== ticket.current) return;
      setState((s) => ({ ...s, status: "error", step: "", error: (e as Error).message }));
    }
  }, [ds, lat, lon]);

  const saveCoords = (c: Coords | null) => {
    ticket.current++;
    setManual(c); setState(IDLE);
    try { if (c) localStorage.setItem("coords:" + name, JSON.stringify(c)); else localStorage.removeItem("coords:" + name); } catch {}
  };

  const current = state.ds === ds ? state : IDLE;
  return { ...current, coords, manual: !own, load, saveCoords };
}

const f1 = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "–" : v.toLocaleString("th-TH", { maximumFractionDigits: d }));
const WEEKDAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const dayName = (d: string) => `${WEEKDAY[new Date(d + "T00:00:00Z").getUTCDay()]} ${thDate(d)}`;
const LEVEL = { ok: "เอื้อ/ปกติ", warn: "เฝ้าระวัง", bad: "เสี่ยง", info: "ข้อมูล" } as const;

function Card({ x }: { x: Advice }) {
  return (
    <div className={`card ${x.level}`}>
      <div className="tags"><span className="badge">{LEVEL[x.level]}</span><span className="tag">{x.topic}</span>{x.unverified && <span className="tag">· เกณฑ์รอตรวจสอบ</span>}</div>
      <h4>{x.title}</h4>
      <ul>{x.actions.map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="why"><b>เหตุผล:</b> {x.why}</p>
    </div>
  );
}

/** อุณหภูมิสูงสุด/ต่ำสุดรายวัน: เส้นทึบ = ค่าจริง · เส้นประ = คาดการณ์ · แถบ = ความคลาดเคลื่อนเฉลี่ย */
function TrendChart({ m, width }: { m: Model; width: number }) {
  const dates = Array.from({ length: 15 }, (_, i) => shiftDate(m.today, i - 7));
  const act = dates.map((d) => m.actual.find((x) => x.date === d));
  const fc = dates.map((d) => m.days.find((x) => x.date === d));
  const all = [...act, ...fc].flatMap((x) => [x?.tmin, x?.tmax]).filter((v): v is number => typeof v === "number");
  if (!all.length) return null;
  const W = width, Hh = 220, l = 34, rt = 10, top = 22, bottom = 26;
  const lo = Math.floor(Math.min(...all) - 2), hi = Math.ceil(Math.max(...all) + 2);
  const step = (W - l - rt) / dates.length;
  const X = (i: number) => l + step * i + step / 2;
  const Y = (v: number) => top + (Hh - top - bottom) * (1 - (v - lo) / (hi - lo));
  const err = m.temp.score?.mae ?? null;
  const path = (vals: (number | null | undefined)[]) => {
    let d = "", pen = false;
    vals.forEach((v, i) => { if (v === null || v === undefined) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const every = step < 24 ? 3 : step < 40 ? 2 : 1;
  return (
    <svg width={W} height={Hh} style={{ display: "block", fontFamily: "'Anuphan', sans-serif" }} role="img" aria-label="อุณหภูมิจริง 7 วันก่อนหน้า และคาดการณ์ 7 วันข้างหน้า">
      <rect x={l + step * 7} y={top} width={step * 8} height={Hh - top - bottom} fill="#f3f4ee" />
      <text x={l + step * 7 + 4} y={14} fontSize={12} fill={C.muted}>คาดการณ์ →</text>
      {Array.from({ length: 5 }, (_, i) => Math.round(lo + ((hi - lo) * i) / 4)).map((v) => (
        <g key={v}><line x1={l} x2={W - rt} y1={Y(v)} y2={Y(v)} stroke={C.grid} /><text x={l - 6} y={Y(v) + 4} fontSize={12} textAnchor="end" fill={C.muted}>{v}</text></g>
      ))}
      {([["tmax", C.bad], ["tmin", C.blue]] as const).map(([k, color]) => (
        <g key={k}>
          {err !== null && fc.map((d, i) => d && d.date > m.today && d[k] !== null && (
            <rect key={i} x={X(i) - step * 0.3} width={step * 0.6} y={Y(d[k]! + err)} height={Math.max(1, Y(d[k]! - err) - Y(d[k]! + err))} fill={color} opacity={0.15} />
          ))}
          <path d={path(act.map((d) => d?.[k]))} fill="none" stroke={color} strokeWidth={2.4} />
          <path d={path(fc.map((d) => d?.[k]))} fill="none" stroke={color} strokeWidth={2.4} strokeDasharray="5 4" />
          {act.map((d, i) => d && d[k] !== null && <circle key={i} cx={X(i)} cy={Y(d[k]!)} r={2.6} fill={color} />)}
        </g>
      ))}
      {dates.map((d, i) => (i - 7) % every === 0 && (
        <text key={d} x={X(i)} y={Hh - 8} fontSize={12} textAnchor="middle" fontWeight={i === 7 ? 700 : 400} fill={i === 7 ? C.fg : C.muted}>{+d.slice(8)}</text>
      ))}
    </svg>
  );
}

function Accuracy({ m, hasStation }: { m: Model; hasStation: boolean }) {
  const t = trust(m);
  const row = (name: string, unit: string, s: Score | null, state: string) => (
    <tr>
      <td>{name}</td>
      <td className={`res ${state}`}>{state === "pass" ? "ผ่าน" : state === "fail" ? "ไม่ผ่าน" : "ยังทดสอบไม่ได้"}</td>
      <td>{s ? `±${f1(s.mae)} ${unit}` : "–"}</td>
      <td>{s ? `±${f1(s.raw)}` : "–"}</td>
      <td>{s?.persist !== null && s ? `±${f1(s.persist)}` : "–"}</td>
    </tr>
  );
  const rt = m.rainTest;
  return (
    <section className="box">
      <div className="sec">
        <h3>ความแม่นยำที่ทดสอบได้</h3>
        <p className="sub">ทดสอบย้อนหลัง 7 วัน โดยทำนายล่วงหน้า 1 วันด้วยข้อมูลก่อนวันนั้นเท่านั้น · เกณฑ์ผ่าน: {limitText}</p>
        <div className="tw">
          <table className="tbl">
            <thead><tr><th>ค่า</th><th>ผล</th><th>คลาดเฉลี่ย</th><th>พยากรณ์ดิบ</th><th>เหมือนเมื่อวาน</th></tr></thead>
            <tbody>
              {row("อุณหภูมิ", "°C", m.temp.score, t.temp)}
              {row("ความชื้น", "%", m.rh.score, t.rh)}
            </tbody>
          </table>
        </div>
        <ul className="rules">
          <li><b>ฝน:</b> {rt.n ? `ทายมีฝน/ไม่มีฝนถูก ${rt.hit} จาก ${rt.n} วัน · ฝนตกแต่ไม่ได้ทาย ${rt.missed} วัน · ทายว่าตกแต่ไม่ตก ${rt.falseAlarm} วัน` : "ยังไม่มีข้อมูลพอสำหรับทดสอบ"}</li>
          <li><b>การปรับแก้:</b> {m.calibrated ? `ใช้ส่วนต่างระหว่างสถานีกับพยากรณ์ 7 วันล่าสุด (อุณหภูมิ ${m.temp.applied ? "ปรับแล้ว" : "ใช้ค่าดิบ"} · ความชื้น ${m.rh.applied ? "ปรับแล้ว" : "ใช้ค่าดิบ"})` : !hasStation ? "ไม่มีข้อมูลสถานี จึงใช้พยากรณ์ดิบ" : "ข้อมูลสถานีล่าสุดไม่พอ จึงใช้พยากรณ์ดิบ"}{m.windRatio !== null ? ` · ลมคูณ ${f1(m.windRatio, 2)} ตามค่าที่วัดในสวน` : " · ลมยังไม่ได้ปรับ"}</li>
          <li>ผลทดสอบเป็นของการทำนายล่วงหน้า 1 วัน วันที่ไกลกว่านั้นมักคลาดเคลื่อนมากกว่านี้</li>
        </ul>
      </div>
    </section>
  );
}

function CoordsForm({ onSave }: { onSave: (c: Coords) => void }) {
  const [lat, setLat] = useState(""), [lon, setLon] = useState("");
  const ok = lat !== "" && lon !== "" && Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180;
  return (
    <form className="box form" onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ lat: +lat, lon: +lon }); }}>
      <p className="wide">ข้อมูลชุดนี้ไม่มีพิกัดสวน กรอกพิกัดเพื่อดูพยากรณ์</p>
      <label className="half">ละติจูด<input inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="เช่น 12.24" /></label>
      <label className="half">ลองจิจูด<input inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} placeholder="เช่น 102.52" /></label>
      <button type="submit" className="btn primary big" disabled={!ok}>ดูพยากรณ์</button>
    </form>
  );
}

export default function ForecastPanel({ fc, stage, width }: { fc: ReturnType<typeof useForecast>; stage: StageId; width: number }) {
  const [view, setView] = useState<"tomorrow" | "week">("tomorrow");
  const { status, load, coords } = fc;
  useEffect(() => { if (status === "idle" && coords) load(); }, [status, coords, load]);
  const m = useMemo(() => (fc.data ? buildForecast(fc.data.raw, fc.data.recent, fc.data.now) : null), [fc.data]);

  if (!coords) return <CoordsForm onSave={fc.saveCoords} />;

  if (status === "error" && !m)
    return (
      <div className="box">
        <p className="err" role="alert">{fc.error}</p>
        <p className="bsub gap">ข้อมูลจริงในแท็บอื่นยังใช้งานได้ตามปกติ</p>
        <button type="button" className="btn primary" onClick={load}>ลองอีกครั้ง</button>
      </div>
    );

  if (!m)
    return (
      <div className="loading">
        <section className="progress" role="status">
          <div className="progress-head"><h2>กำลังเตรียมการพยากรณ์</h2></div>
          <ol><li className="now"><span className="mark" aria-hidden /><div><b>{fc.step || "กำลังเริ่ม"}</b><small>แล้วจะปรับแก้และทดสอบความแม่นยำ</small></div></li></ol>
        </section>
        <div className="skeleton" aria-hidden>
          {[0, 1, 2].map((i) => <div className="sk" key={i}><i className="bone" style={{ width: "35%", height: 20 }} /><i className="bone" style={{ width: "80%", height: 26 }} /><i className="bone" style={{ width: "100%", height: 14 }} /></div>)}
        </div>
      </div>
    );

  const tomorrow = shiftDate(m.today, 1);
  const d = m.days.find((x) => x.date === tomorrow);
  const t = trust(m);
  const low = !t.tempOk || !t.rhOk;
  const advice = view === "tomorrow" ? tomorrowAdvice(m, stage) : weekAdvice(m, stage);
  const busy = status === "loading";
  const hasStation = !!fc.data?.recent?.recs.length;

  return (
    <>
      <div className="seg two-way" role="group" aria-label="ช่วงเวลาพยากรณ์">
        <button type="button" className={view === "tomorrow" ? "on" : ""} aria-pressed={view === "tomorrow"} onClick={() => setView("tomorrow")}>พรุ่งนี้</button>
        <button type="button" className={view === "week" ? "on" : ""} aria-pressed={view === "week"} onClick={() => setView("week")}>7 วัน</button>
      </div>

      <div className="fresh">
        <span>
          ดึงเมื่อ {thDate(m.today)} {m.now.slice(11)} น.<br />
          {m.lastObs ? `ข้อมูลสถานีล่าสุด ${thDate(m.lastObs.slice(0, 10))} ${m.lastObs.slice(11)} น.` : "ไม่มีข้อมูลสถานี"}
        </span>
        <button type="button" className="btn" onClick={load} disabled={busy}>{busy ? "กำลังอัปเดต…" : "รีเฟรช"}</button>
      </div>

      {status === "error" && <p className="err" role="alert">{fc.error} · กำลังแสดงผลชุดเดิม</p>}
      {fc.stationError && <p className="err" role="alert">ดึงข้อมูลสถานีไม่สำเร็จ: {fc.stationError}</p>}
      {!m.calibrated ? (
        <p className="notice"><b>ยังไม่ได้ปรับตามสวน</b> ค่าที่เห็นเป็นพยากรณ์ของพื้นที่โดยรอบ {m.stale ? "เพราะไม่มีข้อมูลสถานีที่ใหม่พอ" : "เพราะข้อมูลสำหรับเทียบยังไม่พอ"}</p>
      ) : low ? (
        <p className="notice"><b>ความเชื่อมั่นต่ำ</b> {[!t.tempOk && "อุณหภูมิ", !t.rhOk && "ความชื้น"].filter(Boolean).join("และ")}ทดสอบไม่ผ่านเกณฑ์ จึงไม่ออกคำแนะนำจากค่านั้น</p>
      ) : !m.tested ? (
        <p className="notice"><b>ปรับตามสวนแล้ว แต่ยังทดสอบความแม่นยำไม่ได้</b> เพราะข้อมูลย้อนหลังยังไม่พอ</p>
      ) : (
        <p className="notice good"><b>ปรับตามสวนแล้ว</b> และผ่านเกณฑ์ความแม่นยำจากการทดสอบย้อนหลัง</p>
      )}
      {m.ageHours !== null && m.ageHours > 3 && !m.stale && <p className="notice">สถานีไม่ส่งข้อมูลมาราว {Math.round(m.ageHours)} ชั่วโมง ควรตรวจอุปกรณ์</p>}

      {view === "tomorrow" && d && (
        <section className="block">
          <h3 className="bt">พรุ่งนี้ {dayName(tomorrow)}</h3>
          <div className="kpis">
            {[
              ["อุณหภูมิ ต่ำ–สูง", `${f1(d.tmin, 0)}–${f1(d.tmax, 0)}`, "°C"],
              ["ฝน", f1(d.rain), "มม."],
              ["โอกาสฝนสูงสุด", f1(d.prob, 0), "%"],
              ["ความชื้นต่ำสุด", f1(d.rhmin, 0), "%"],
              ["VPD สูงสุด", f1(d.vpdmax, 2), "kPa"],
              ["ETo", f1(d.eto), "มม."],
            ].map(([l, v, u]) => <div className="kpi" key={l}><div className="kl">{l}</div><div className="kv">{v}<small> {u}</small></div></div>)}
          </div>
        </section>
      )}

      {view === "week" && (
        <section className="block">
          <h3 className="bt">7 วันข้างหน้า</h3>
          <div className="fdays">
            {m.days.filter((x) => x.date > m.today).map((x) => {
              const s = dayLevel(m, x, stage);
              return (
                <div className={`fday ${s.level}`} key={x.date}>
                  <div className="fd-top"><b>{dayName(x.date)}</b><span className="badge">{LEVEL[s.level]}</span></div>
                  <div className="fd-main"><strong>{f1(x.tmin, 0)}–{f1(x.tmax, 0)}<small>°C</small></strong><span>ฝน {f1(x.rain)} มม. · {f1(x.prob, 0)}%</span></div>
                  <small>VPD สูงสุด {f1(x.vpdmax, 2)} · ชื้นจัด {x.wetHours} ชม.</small>
                  {s.flags.length > 0 && <div className="flags">{s.flags.map((g) => <span key={g}>{g}</span>)}</div>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="block">
        <h3 className="bt">{view === "tomorrow" ? "ควรทำอะไรพรุ่งนี้" : "แนวโน้มและสิ่งที่ควรเตรียม"}</h3>
        <div className="ins">{advice.map((x) => <Card x={x} key={x.topic} />)}</div>
      </section>

      {view === "tomorrow" ? (
        <section className="box">
          <div className="sec">
            <h3>รายชั่วโมงของพรุ่งนี้</h3>
            <p className="sub">ค่าคาดการณ์ทุก 2 ชั่วโมง · สีที่ VPD: เหลือง &gt;1.6 · แดง &gt;2.5 kPa</p>
            <div className="tw">
              <table className="tbl">
                <thead><tr><th>เวลา</th><th>°C</th><th>RH %</th><th>VPD</th><th>ฝน มม.</th><th>โอกาส %</th></tr></thead>
                <tbody>
                  {m.hours.filter((h) => h.t.startsWith(tomorrow) && h.hour % 2 === 0).map((h) => {
                    // ฝนรวมของ 2 ชั่วโมงในแถว
                    const pair = m.hours.filter((x) => x.t.startsWith(tomorrow) && (x.hour === h.hour || x.hour === h.hour + 1));
                    return (
                      <tr key={h.t}>
                        <td>{h.t.slice(11)}</td><td>{f1(h.temp)}</td><td>{f1(h.rh, 0)}</td>
                        <td className={(h.vpd ?? 0) > 2.5 ? "hi" : (h.vpd ?? 0) > 1.6 ? "mid" : ""}>{f1(h.vpd, 2)}</td>
                        <td>{f1(pair.reduce((s, x) => s + x.rain, 0))}</td><td>{pair.some((x) => x.prob !== null) ? f1(Math.max(...pair.map((x) => x.prob ?? 0)), 0) : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : (
        <section className="box">
          <div className="sec">
            <h3>อุณหภูมิ: ค่าจริงเทียบคาดการณ์</h3>
            <p className="sub">แดง = สูงสุด · น้ำเงิน = ต่ำสุด · เส้นทึบ = วัดจริง · เส้นประ = คาดการณ์ · แถบจาง = ความคลาดเคลื่อนเฉลี่ยจากการทดสอบ</p>
            <TrendChart m={m} width={Math.max(250, width - 34)} />
          </div>
        </section>
      )}

      <Accuracy m={m} hasStation={hasStation} />
      <p className="credit">
        พยากรณ์อากาศ: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a> (CC BY 4.0) · ส่งเฉพาะพิกัดที่ปัดแล้ว {coords.lat.toFixed(2)}, {coords.lon.toFixed(2)}
        {fc.manual && <> · <button type="button" onClick={() => fc.saveCoords(null)}>แก้พิกัด</button></>}
      </p>
    </>
  );
}
