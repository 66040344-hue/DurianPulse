"use client";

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
export default function LoadingView(p: Loading) {
  const analyzing = p.phase === "analyze";
  // ขั้นอ่านข้อมูลกินแถบ 90% ที่เหลือเป็นขั้นวิเคราะห์
  const percent = analyzing ? 95 : Math.round((p.done / Math.max(1, p.total)) * 90);
  const steps = [
    { name: p.readLabel, state: analyzing ? "done" : "now", detail: analyzing ? "เสร็จแล้ว" : p.detail },
    { name: "วิเคราะห์ข้อมูลและสร้างกราฟ", state: analyzing ? "now" : "wait", detail: analyzing ? "สรุปรายวัน ประเมินตามระยะต้น" : "รอข้อมูลครบก่อน" },
  ];

  return (
    <div className="loading">
      <section className="progress" role="status">
        <div className="progress-head">
          <h2>กำลังเตรียมข้อมูลสวน</h2>
          <strong>{percent}%</strong>
        </div>
        <div className="meter" role="progressbar" aria-label="ความคืบหน้า" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{ width: `${Math.max(4, percent)}%` }} />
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

      <div className="skeleton" aria-hidden>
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
      </div>
    </div>
  );
}
