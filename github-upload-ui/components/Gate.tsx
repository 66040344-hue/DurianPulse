"use client";
import { useRef } from "react";
import { APP_NAME } from "@/lib/brand";
import FarmScene from "./FarmScene";
import "./gate.css";

/** โครงหน้าก่อน Login */
export default function Gate({ children }: { children: React.ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  return (
    <main className="gate">
      <FarmScene anchor={stage} />
      <div className="gate-in">
        <section className="gate-hero">
          <header>
            <p className="gate-kicker">SMART ORCHARD INTELLIGENCE</p>
            <h1>{APP_NAME}</h1>
            <p className="gate-tag">อ่านชีพจรสวนทุเรียนจากอากาศ ดิน และน้ำ</p>
          </header>
          <div ref={stage} className="gate-stage" />
        </section>
        <div className="gate-side">{children}</div>
      </div>
    </main>
  );
}
