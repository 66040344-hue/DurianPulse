"use client";

import { useEffect, useRef, useState } from "react";

export type Loading = {
  title: string;
  subtitle: string;
  phase: "read" | "analyze";
  /** จำนวนชุดข้อมูลที่อ่านเสร็จแล้ว จากทั้งหมด total */
  done: number;
  total: number;
  readLabel: string;
  detail: string;
};

const Bone = ({ w = "100%", h = 14 }: { w?: string; h?: number }) => <i className="bone" style={{ width: w, height: h }} />;

/** หน้ารอโหลด: บอกขั้นตอนที่กำลังทำ และแสดงโครงหน้าสรุปแบบ skeleton */
export default function LoadingView(p: Loading & { compact?: boolean }) {
  const analyzing = p.phase === "analyze";
  // ขั้นอ่านข้อมูลกินแถบ 90% ที่เหลือเป็นขั้นวิเคราะห์
  const real = analyzing ? 95 : Math.round((p.done / Math.max(1, p.total)) * 90);
  // ตัวเลขหลอก: ค่อยๆ วิ่งเข้าหาเพดาน (ชะลอลงเรื่อยๆ ไม่ถึง) เพื่อให้แถบไม่ค้างที่ 0%
  const cap = analyzing ? 99 : 90;
  const [fake, setFake] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      setFake((f) => f + Math.max(0.05, (cap - f) * 0.035));
    }, 150);
    return () => clearInterval(t);
  }, [cap]);
  // ไม่ถอยหลัง และไม่ต่ำกว่าความคืบหน้าจริง
  const shown = Math.min(cap, Math.max(real, fake));
  const maxRef = useRef(0);
  maxRef.current = Math.max(maxRef.current, shown);
  const percent = Math.floor(maxRef.current);
  const steps = [
    { name: p.readLabel, state: analyzing ? "done" : "now", detail: analyzing ? "เสร็จแล้ว" : p.detail },
    { name: "วิเคราะห์ข้อมูลและสร้างกราฟ", state: analyzing ? "now" : "wait", detail: analyzing ? "สรุปรายวัน ประเมินตามระยะต้น" : "รอข้อมูลครบก่อน" },
  ];

  return (
    <div className="loading">
      <section className="progress" role="status">
        <div className="progress-head">
          <h2>{p.compact ? `กำลังโหลด ${p.subtitle}` : "กำลังเตรียมข้อมูลสวน"}</h2>
          <strong>{percent}%</strong>
        </div>
        <div className="runner">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="farmer" src="/farmer.png" alt="" width={44} height={44} aria-hidden
            style={{ left: `${Math.max(4, percent)}%`, transform: `translateX(-${Math.max(4, percent)}%)` }} />
          <div className="meter" role="progressbar" aria-label="ความคืบหน้า" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <i style={{ width: `${Math.max(4, percent)}%` }} />
          </div>
        </div>
        <ol>
          {steps.map((s) => (
            <li key={s.name} className={s.state}>
              <span className="mark" aria-hidden>{s.state === "done" ? "✓" : ""}</span>
              <div><b>{s.name}</b><small>{s.detail}</small></div>
            </li>
          ))}
        </ol>
      </section>

      {!p.compact && <div className="skeleton" aria-hidden>
        <div className="overview">
          <div className="sk"><Bone w="40%" h={22} /><Bone w="85%" h={30} /><Bone w="30%" h={52} /><Bone h={12} /><Bone /><Bone w="70%" /></div>
          <div className="sk"><Bone w="45%" h={24} /><Bone /><Bone w="80%" /><Bone /><Bone w="60%" /></div>
        </div>
        <div className="kpis">
          {Array.from({ length: 6 }, (_, i) => <div className="sk" key={i}><Bone w="60%" /><Bone w="50%" h={32} /><Bone w="80%" h={12} /></div>)}
        </div>
        <div className="sk">
          <Bone w="50%" h={22} />
          <div className="bars">{[35, 60, 25, 80, 45, 70, 30, 55, 90, 40, 65, 50].map((h, i) => <Bone key={i} h={h * 1.6} />)}</div>
        </div>
      </div>}
    </div>
  );
}
