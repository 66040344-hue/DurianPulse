"use client";
import { useEffect, useRef } from "react";
import { APP_NAME } from "@/lib/brand";
import { bangkokNow } from "@/lib/forecast";
import "./newyear.css";

/** วันสุดท้ายที่แสดงป้าย (เวลาไทย) */
const LAST_DAY = "2027-01-05";

/** พลุแต่ละลูก: ตำแหน่ง ขนาด สี และจังหวะ */
const FIREWORKS = [
  { left: "11%", top: "48%", size: 54, color: "#ffd84d", delay: "0s" },
  { left: "90%", top: "43%", size: 42, color: "#4df0c0", delay: ".9s" },
  { left: "71%", top: "8%", size: 32, color: "#ff8fa3", delay: "1.7s" },
  { left: "17%", top: "9%", size: 30, color: "#c8f560", delay: "2.3s" },
];

/** ป้ายสวัสดีปีใหม่ เปิดเมื่อเข้าหน้าเลือกสวน ปิดด้วยกากบาท และเลือกไม่ให้แสดงอีกได้ */
export default function NewYear({ uid }: { uid: string }) {
  const box = useRef<HTMLDialogElement>(null);
  const key = "ny2027-hide:" + uid;

  useEffect(() => {
    if (bangkokNow().slice(0, 10) > LAST_DAY) return;
    try { if (localStorage.getItem(key)) return; } catch {}
    if (!box.current?.open) box.current?.showModal();
  }, [key]);

  function remember(on: boolean) {
    try {
      if (on) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {}
  }

  const close = () => box.current?.close();

  return (
    // แตะพื้นหลังนอกป้ายก็ปิดได้ (ปุ่ม Esc ปิดได้อยู่แล้ว)
    <dialog ref={box} className="ny" aria-labelledby="ny-title" aria-describedby="ny-wish" onClick={(e) => { if (e.target === box.current) close(); }}>
      <div className="ny-card">
        <button type="button" className="ny-x" aria-label="ปิดป้ายอวยพร" onClick={close}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>

        <div className="ny-sky">
          {FIREWORKS.map((f) => (
            <span key={f.left} className="ny-fw" aria-hidden style={{ left: f.left, top: f.top, width: f.size, height: f.size, color: f.color, animationDelay: f.delay }} />
          ))}
          <h2 id="ny-title">
            <span className="ny-happy">Happy New Year</span>
            <span className="ny-year">2027</span>
          </h2>
          <img className="ny-farmer" src="/farmer.png" alt="" width={96} height={96} />
        </div>

        <div className="ny-body">
          <p className="ny-hello">สวัสดีปีใหม่ พุทธศักราช 2570</p>
          <p id="ny-wish">ขอให้สวนของคุณอุดมสมบูรณ์ ทุเรียนออกดอกดก ติดผลงาม ได้ราคาดี ฟ้าฝนเป็นใจ และขอให้คุณกับครอบครัวสุขภาพแข็งแรง มีความสุขตลอดปีครับ</p>
          <p className="ny-from">ด้วยความปรารถนาดีจาก {APP_NAME}</p>
        </div>

        <label className="ny-hide">
          <input type="checkbox" onChange={(e) => remember(e.target.checked)} />
          <span>ไม่ต้องแสดงอีก</span>
        </label>
      </div>
    </dialog>
  );
}
