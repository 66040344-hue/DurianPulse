"use client";
import { useState } from "react";
import type { Day } from "@/lib/types";
import { TH_MONTH } from "@/lib/analyze";
import type { Level } from "@/lib/rules";

export const C = {
  fg: "#17251c", muted: "#526056", grid: "#e6e9e1", line: "#d5dacd",
  ok: "#3f8f5a", warn: "#d99a20", bad: "#c8463c", grey: "#b9b9b9",
  blue: "#3d6fb6", orange: "#d9682b", teal: "#2a8c8c", purple: "#7a5ab5", sun: "#e2b23c", brown: "#8a5a2b",
};
export const LV: Record<Level, string> = { ok: "#9fd0ab", mid: "#e6e6e6", warn: "#f3d58e", bad: "#ee9d93", na: "#f4f4f4" };

const FONT = "'Anuphan', sans-serif";

export type Series = {
  kind: "bar" | "range" | "line";
  key?: keyof Day; lo?: keyof Day; hi?: keyof Day;
  color: string | ((d: Day) => string);
  opacity?: number; axis?: "right"; width?: number; dash?: string; dots?: boolean; labels?: (d: Day) => string | null;
};

const numOf = (d: Day, k?: keyof Day) => (k && typeof d[k] === "number" ? (d[k] as number) : null);

/** ป้ายแกนวันที่ เลือกเฉพาะป้ายที่ไม่ซ้อนกัน: วันแรก วันสุดท้าย ต้นเดือน แล้วจึงวันอื่น */
function xTicks(days: Day[], w: number, fz: number) {
  const n = days.length, step = w / Math.max(1, n);
  const every = n <= 10 ? 1 : step > 26 ? 1 : step > 13 ? 2 : step > 7 ? 5 : 7;
  const out: string[] = days.map(() => "");
  const used: [number, number][] = [];
  const place = (i: number) => {
    if (i < 0 || i >= n || out[i]) return;
    const d = days[i].date, dd = +d.slice(8);
    const text = dd === 1 || i === 0 ? `${dd} ${TH_MONTH[+d.slice(5, 7) - 1]}` : String(dd);
    // สระและวรรณยุกต์ไทยไม่กินความกว้าง
    const half = (text.replace(/[ัิ-ฺ็-๎]/g, "").length * fz * 0.55 + fz * 0.5) / 2;
    const x = step * i + step / 2;
    if (used.some(([a, b]) => x - half < b && x + half > a)) return;
    used.push([x - half, x + half]);
    out[i] = text;
  };
  place(0);
  place(n - 1);
  days.forEach((d, i) => { if (+d.date.slice(8) === 1) place(i); });
  days.forEach((d, i) => { if (every === 1 || +d.date.slice(8) % every === 0) place(i); });
  return out;
}

export function DayChart(p: {
  days: Day[]; width: number; height: number; y: [number, number]; yR?: [number, number];
  series: Series[]; refs?: { y: number; label: string; color: string; axis?: "right" }[];
  zones?: [number, number, string][]; yLabel?: string; yRLabel?: string;
  tip?: (d: Day) => [string, string][]; interactive?: boolean; cap?: boolean;
}) {
  const [hi, setHi] = useState<number | null>(null);
  // ตัวอักษรบนเว็บใหญ่กว่าบน A4
  const fz = p.interactive ? 12 : 10;
  const m = { l: fz * 4, r: p.yR ? fz * 4.2 : 16, t: fz + 2, b: fz + 12 };
  const W = p.width, H = p.height, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const n = Math.max(1, p.days.length), step = iw / n, bw = Math.max(1, step * 0.66);
  const X = (i: number) => m.l + step * i + step / 2;
  const Y = (v: number, right?: boolean) => {
    const [a, b] = right && p.yR ? p.yR : p.y;
    const c = Math.max(a, Math.min(b, v));
    return m.t + ih - ((c - a) / (b - a)) * ih;
  };
  const ticks = (r: [number, number]) => {
    const span = r[1] - r[0], raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw));
    const st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw) ?? raw;
    const out: number[] = [];
    for (let v = Math.ceil(r[0] / st) * st; v <= r[1] + 1e-9; v += st) out.push(+v.toFixed(6));
    return out;
  };
  const xl = xTicks(p.days, iw, fz);
  const col = (s: Series, d: Day) => (typeof s.color === "function" ? s.color(d) : s.color);
  return (
    <div style={{ position: "relative", width: W }}>
      <svg width={W} height={H} style={{ display: "block", fontFamily: FONT }} role="img">
        {(p.zones ?? []).map(([a, b, c], i) => (
          <rect key={i} x={m.l} width={iw} y={Y(b)} height={Math.max(0, Y(a) - Y(b))} fill={c} opacity={0.1} />
        ))}
        {ticks(p.y).map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} stroke={C.grid} strokeWidth={0.8} />
            <text x={m.l - 5} y={Y(v) + 3.5} textAnchor="end" fontSize={fz} fill={C.muted}>{v}</text>
          </g>
        ))}
        {p.yR && ticks(p.yR).map((v) => (
          <text key={v} x={W - m.r + 5} y={Y(v, true) + 3.5} fontSize={fz} fill={C.muted}>{v}</text>
        ))}
        {p.yLabel && <text x={fz} y={m.t + ih / 2} fontSize={fz} fill={C.muted} transform={`rotate(-90 ${fz} ${m.t + ih / 2})`} textAnchor="middle">{p.yLabel}</text>}
        {p.yRLabel && <text x={W - 3} y={m.t + ih / 2} fontSize={fz} fill={C.muted} transform={`rotate(-90 ${W - 3} ${m.t + ih / 2})`} textAnchor="middle">{p.yRLabel}</text>}
        {xl.map((t, i) => t && <text key={i} x={X(i)} y={H - 6} fontSize={fz} fill={C.muted} textAnchor="middle">{t}</text>)}
        {hi !== null && <rect x={m.l + step * hi} y={m.t} width={step} height={ih} fill={C.fg} opacity={0.06} />}
        {p.series.map((s, si) => {
          const R = s.axis === "right";
          if (s.kind === "bar")
            return (
              <g key={si}>
                {p.days.map((d, i) => {
                  const v = numOf(d, s.key);
                  if (v === null || v <= 0) return null;
                  const lab = step >= fz * 1.8 ? s.labels?.(d) : null;
                  return (
                    <g key={i}>
                      <rect x={X(i) - bw / 2} width={bw} y={Y(v, R)} height={Math.max(1, Y(0, R) - Y(v, R))} rx={1.5} fill={col(s, d)} opacity={s.opacity ?? 0.9} />
                      {lab && <text x={X(i)} y={Y(v, R) - 3} fontSize={fz - 1} fontWeight={600} textAnchor="middle" fill={C.fg}>{lab}</text>}
                    </g>
                  );
                })}
              </g>
            );
          if (s.kind === "range")
            return (
              <g key={si}>
                {p.days.map((d, i) => {
                  const a = numOf(d, s.lo), b = numOf(d, s.hi);
                  if (a === null || b === null) return null;
                  return <rect key={i} x={X(i) - bw / 2} width={bw} y={Y(b, R)} height={Math.max(1.5, Y(a, R) - Y(b, R))} rx={1.5} fill={col(s, d)} opacity={s.opacity ?? 0.85} />;
                })}
              </g>
            );
          const pts = p.days.map((d, i) => [i, numOf(d, s.key)] as const);
          let path = "", pen = false;
          for (const [i, v] of pts) {
            if (v === null) { pen = false; continue; }
            path += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v, R).toFixed(1)}`;
            pen = true;
          }
          return (
            <g key={si}>
              <path d={path} fill="none" stroke={col(s, p.days[0])} strokeWidth={s.width ?? 1.8} strokeDasharray={s.dash} />
              {s.dots !== false && pts.map(([i, v]) => v !== null && <circle key={i} cx={X(i)} cy={Y(v, R)} r={n > 45 ? 1.4 : 2.2} fill={col(s, p.days[0])} />)}
            </g>
          );
        })}
        {(p.refs ?? []).map((r, i) => {
          const R = r.axis === "right";
          const [a, b] = R && p.yR ? p.yR : p.y;
          if (r.y < a || r.y > b) return null;
          return (
            <g key={i}>
              <line x1={m.l} x2={W - m.r} y1={Y(r.y, R)} y2={Y(r.y, R)} stroke={r.color} strokeDasharray="4 3" strokeWidth={1} />
              <text x={W - m.r - 2} y={Y(r.y, R) - 3} fontSize={fz} fontWeight={600} textAnchor="end" fill={r.color}>{r.label}</text>
            </g>
          );
        })}
        {p.interactive && (
          <rect x={m.l} y={m.t} width={iw} height={ih} fill="transparent" style={{ touchAction: "pan-y" }}
            onPointerMove={(e) => { const b = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setHi(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - b.left) / b.width) * n)))); }}
            onPointerDown={(e) => { const b = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setHi(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - b.left) / b.width) * n)))); }}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setHi(null); }} />
        )}
      </svg>
      {p.interactive && hi !== null && hi < p.days.length && p.tip && (
        <div className="tip" style={{ left: Math.max(0, Math.min(W - 200, X(hi) + 12)), top: m.t }}>
          <b>{+p.days[hi].date.slice(8)} {TH_MONTH[+p.days[hi].date.slice(5, 7) - 1]}</b>
          {p.tip(p.days[hi]).map(([k, v]) => <div key={k} className="tip-r"><span>{k}</span><b>{v}</b></div>)}
        </div>
      )}
    </div>
  );
}

/** ตารางสี วัน (แถว) × ชั่วโมง (คอลัมน์) */
export function HourHeat(p: {
  dates: string[]; values: (number | null)[][]; width: number; color: (v: number) => string; fmt: (v: number) => string; interactive?: boolean; unit: string;
}) {
  const [hi, setHi] = useState<[number, number] | null>(null);
  const fz = p.interactive ? 11 : 9;
  const lw = p.interactive ? 52 : 44, top = 4, bottom = fz + 9;
  const cw = (p.width - lw) / 24;
  const ch = Math.max(p.interactive ? 13 : 7, Math.min(p.interactive ? 20 : 16, 420 / Math.max(1, p.dates.length)));
  const H = top + ch * p.dates.length + bottom;
  const every = p.dates.length > 20 ? 3 : ch < fz ? 2 : 1;
  return (
    <div style={{ position: "relative", width: p.width }}>
      <svg width={p.width} height={H} style={{ display: "block", fontFamily: FONT }} role="img">
        {p.dates.map((d, i) => (
          <g key={d}>
            {(i % every === 0 || i === p.dates.length - 1) && (
              <text x={lw - 4} y={top + i * ch + ch / 2 + 3.5} fontSize={fz} textAnchor="end" fill={C.muted}>{+d.slice(8)} {TH_MONTH[+d.slice(5, 7) - 1]}</text>
            )}
            {p.values[i].map((v, h) => (
              <rect key={h} x={lw + h * cw + 0.4} y={top + i * ch + 0.4} width={cw - 0.8} height={ch - 0.8} fill={v === null ? LV.na : p.color(v)} />
            ))}
          </g>
        ))}
        {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
          <text key={h} x={lw + h * cw + cw / 2} y={H - 5} fontSize={fz} textAnchor="middle" fill={C.muted}>{String(h).padStart(2, "0")}</text>
        ))}
        {p.interactive && (
          <rect x={lw} y={top} width={p.width - lw} height={ch * p.dates.length} fill="transparent" style={{ touchAction: "pan-y" }}
            onPointerMove={(e) => { const b = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setHi([Math.max(0, Math.min(p.dates.length - 1, Math.floor((e.clientY - b.top) / ch))), Math.max(0, Math.min(23, Math.floor((e.clientX - b.left) / cw)))]); }}
            onPointerDown={(e) => { const b = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setHi([Math.max(0, Math.min(p.dates.length - 1, Math.floor((e.clientY - b.top) / ch))), Math.max(0, Math.min(23, Math.floor((e.clientX - b.left) / cw)))]); }}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setHi(null); }} />
        )}
      </svg>
      {p.interactive && hi && hi[0] < p.dates.length && (
        <div className="tip" style={{ left: Math.max(0, Math.min(p.width - 190, lw + hi[1] * cw + cw + 6)), top: Math.min(H - 50, top + hi[0] * ch) }}>
          <b>{+p.dates[hi[0]].slice(8)} {TH_MONTH[+p.dates[hi[0]].slice(5, 7) - 1]} · {String(hi[1]).padStart(2, "0")}:00</b>
          <div className="tip-r"><span>ค่าเฉลี่ย</span><b>{p.values[hi[0]][hi[1]] === null ? "ไม่มีข้อมูล" : p.fmt(p.values[hi[0]][hi[1]]!) + " " + p.unit}</b></div>
        </div>
      )}
    </div>
  );
}

/** ตารางสี ตัวชี้วัด (แถว) × วัน (คอลัมน์) */
export function CritHeat(p: { days: Day[]; crits: { key: keyof Day; label: string; short: string; fmt?: (v: number) => string; level: (v: number) => Level }[]; width: number; interactive?: boolean }) {
  const [hi, setHi] = useState<[number, number] | null>(null);
  const narrow = p.width < 520;
  const web = !!p.interactive;
  const lw = narrow ? (web ? 58 : 46) : (web ? 104 : 84), ch = narrow ? (web ? 28 : 18) : (web ? 30 : 22), top = 2, bottom = web ? 20 : 16;
  const n = Math.max(1, p.days.length), cw = (p.width - lw) / n;
  const H = top + ch * p.crits.length + bottom;
  const showVal = cw >= (web ? 20 : 22);
  const fs = web ? (cw >= 30 ? 12 : 10) : cw >= 30 ? 9 : 7.5;
  return (
    <div style={{ position: "relative", width: p.width }}>
      <svg width={p.width} height={H} style={{ display: "block", fontFamily: FONT }} role="img">
        {p.crits.map((c, i) => (
          <g key={String(c.key)}>
            <text x={lw - 4} y={top + i * ch + ch / 2 + 3.5} fontSize={web ? 12 : narrow ? 9 : 10} textAnchor="end" fill={C.fg}>{narrow ? c.short : c.label}</text>
            {p.days.map((d, j) => {
              const v = typeof d[c.key] === "number" ? (d[c.key] as number) : null;
              const lv: Level = v === null ? "na" : c.level(v);
              return (
                <g key={j}>
                  <rect x={lw + j * cw + 0.5} y={top + i * ch + 0.5} width={Math.max(1, cw - 1)} height={ch - 1} rx={1.5} fill={LV[lv]} />
                  {showVal && v !== null && (
                    <text x={lw + j * cw + cw / 2} y={top + i * ch + ch / 2 + 3} fontSize={fs} textAnchor="middle" fill={C.fg}>{c.fmt ? c.fmt(v) : String(v)}</text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
        {p.days.map((d, j) => {
          const dd = +d.date.slice(8);
          const ev = cw >= 18 ? 1 : cw >= (web ? 12 : 9) ? 2 : 5;
          return (j === 0 || dd % ev === 0) && <text key={j} x={lw + j * cw + cw / 2} y={H - 4} fontSize={web ? 11 : 8.5} textAnchor="middle" fill={C.muted}>{dd}</text>;
        })}
        {p.interactive && (
          <rect x={lw} y={top} width={p.width - lw} height={ch * p.crits.length} fill="transparent" style={{ touchAction: "pan-y" }}
            onPointerMove={(e) => { const b = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setHi([Math.max(0, Math.min(p.crits.length - 1, Math.floor((e.clientY - b.top) / ch))), Math.max(0, Math.min(n - 1, Math.floor((e.clientX - b.left) / cw)))]); }}
            onPointerDown={(e) => { const b = (e.currentTarget as SVGRectElement).getBoundingClientRect(); setHi([Math.max(0, Math.min(p.crits.length - 1, Math.floor((e.clientY - b.top) / ch))), Math.max(0, Math.min(n - 1, Math.floor((e.clientX - b.left) / cw)))]); }}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setHi(null); }} />
        )}
      </svg>
      {p.interactive && hi && hi[0] < p.crits.length && hi[1] < p.days.length && (() => {
        const c = p.crits[hi[0]], d = p.days[hi[1]], v = d[c.key];
        return (
          <div className="tip" style={{ left: Math.max(0, Math.min(p.width - 190, lw + hi[1] * cw + cw + 4)), top: Math.min(H - 50, top + hi[0] * ch + ch) }}>
            <b>{+d.date.slice(8)} {TH_MONTH[+d.date.slice(5, 7) - 1]} · {c.label}</b>
            <div className="tip-r"><span>ค่า</span><b>{typeof v === "number" ? (c.fmt ? c.fmt(v) : v) : "ไม่มีข้อมูล"}</b></div>
          </div>
        );
      })()}
    </div>
  );
}

export function Legend({ items }: { items: { c: string; t: string; line?: boolean; o?: number }[] }) {
  return (
    <div className="leg">
      {items.map((it) => (
        <span key={it.t}><i style={{ background: it.c, opacity: it.o ?? 1, height: it.line ? 3 : 10, width: it.line ? 14 : 10 }} />{it.t}</span>
      ))}
    </div>
  );
}
