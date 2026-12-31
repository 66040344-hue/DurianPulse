"use client";
import { useRef, useState } from "react";
import { LEVEL_TEXT } from "./Report";
import { thDate, thRange, type Analysis } from "@/lib/analyze";
import { DRY_TARGET, insights, STAGES, type StageId } from "@/lib/rules";
import type { Dataset, Observed } from "@/lib/types";
import ObservedForm from "./Observed";

/** ข้อมูลล่าสุดเก่าเกินกี่ชั่วโมงจึงไม่ถือว่าสถานีออนไลน์ (เกณฑ์เดียวกับหน้าการพยากรณ์) */
const LIVE_HOURS = 3;

type Props = {
  a: Analysis;
  title: string;
  stage: StageId;
  /** ค่าที่เลือกอยู่: "auto" หรือระยะที่เลือกเอง */
  choice: StageId | "auto";
  /** ระยะที่ระบบคำนวณได้ ไม่มีเมื่อคำนวณอัตโนมัติไม่ได้ */
  autoStage?: StageId;
  stageNote: string;
  observed?: Observed;
  onObserved?: (o: Observed) => Promise<void>;
  /** มีเมื่อข้อมูลมาจากสวนที่เพิ่มไว้ จึงเลือกช่วงวันที่และดึงข้อมูลใหม่ได้ */
  canFetch: boolean;
  start: string;
  end: string;
  today: string;
  presets: { name: string; start: string }[];
  busy: boolean;
  loading: boolean;
  sets: Dataset[];
  cur: number;
  onRange: (start: string, end: string) => void;
  onRefresh: () => void;
  onStage: (s: StageId | "auto") => void;
  onSet: (i: number) => void;
  onExport: (kind: "pdf" | "png", only?: number) => void;
  onCsv: () => void;
  onLeave: () => void;
};

/** ส่วนหัวของหน้าผลวิเคราะห์บนมือถือ: สถานะสวน ช่วงข้อมูล ระยะต้น และเมนู */
export default function MobileTop(p: Props) {
  const menu = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState({ start: p.start, end: p.end, stage: p.choice, cur: p.cur });
  const [bad, setBad] = useState(false);

  const s = p.a.summary;
  const main = insights(p.a, p.stage)[0];
  const showDry = p.stage === "induce";
  const dryLeft = Math.max(0, DRY_TARGET - s.dryNow);
  const stageShort = STAGES.find((x) => x.id === p.stage)!.short;

  const latest = p.a.ds.recs.reduce((m, r) => (r.ts > m ? r.ts : m), "");
  const age = (Date.now() - Date.parse(latest.replace(" ", "T") + ":00+07:00")) / 36e5;
  const live = p.canFetch && age <= LIVE_HOURS;
  const stamp = latest ? `${thDate(latest.slice(0, 10))} ${latest.slice(11)} น.` : "";

  const preset = p.presets.find((x) => p.start === x.start && p.end === p.today);
  const locked = p.busy || p.loading;

  function openSheet() {
    setDraft({ start: p.start, end: p.end, stage: p.choice, cur: p.cur });
    setBad(false);
    sheet.current?.showModal();
  }

  function apply() {
    const moved = p.canFetch && (draft.start !== p.start || draft.end !== p.end);
    if (moved && (!draft.start || !draft.end || draft.start > draft.end || draft.end > p.today)) return setBad(true);
    sheet.current?.close();
    if (draft.stage !== p.choice) p.onStage(draft.stage);
    if (draft.cur !== p.cur) p.onSet(draft.cur);
    if (moved) p.onRange(draft.start, draft.end);
  }

  /** ปิดเมนูก่อนทำคำสั่ง */
  const run = (f: () => void) => () => { menu.current?.close(); f(); };
  /** แตะพื้นหลังนอกแผงเพื่อปิด */
  const backdrop = (e: React.MouseEvent<HTMLDialogElement>) => { if (e.target === e.currentTarget) e.currentTarget.close(); };

  return (
    <>
      <header className="m-top">
        <div className="m-title">
          <div>
            <h1>{p.title}</h1>
            <span>{thRange(s.from, s.to)}</span>
          </div>
          <button type="button" className="m-more" aria-label="เมนู ส่งออกและเปลี่ยนสวน" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>⋯</button>
        </div>

        {showDry ? (
          <div className="m-dry">
            <h2>แล้งต่อเนื่อง {s.dryAtLeast && "อย่างน้อย "}<strong>{s.dryNow}</strong> จาก {DRY_TARGET} วัน</h2>
            {/* key: ได้ข้อมูลใหม่แล้วให้หนามถมใหม่อีกรอบ */}
            <div className="m-thorns" key={latest} role="img" aria-label={`แล้งต่อเนื่อง ${s.dryNow} วัน จากประมาณ ${DRY_TARGET} วัน`}>
              {Array.from({ length: DRY_TARGET }, (_, i) => (
                <span key={i}>{i < s.dryNow && <i style={{ animationDelay: `${i * 60}ms` }} />}</span>
              ))}
            </div>
            <p><b>{LEVEL_TEXT[main.level]}</b> {dryLeft ? `อีกราว ${dryLeft} วันจะครบช่วง หากไม่มีฝนตั้งแต่ 1 มม. ขึ้นไป` : "ครบช่วงโดยประมาณแล้ว"}</p>
          </div>
        ) : (
          main && <div className="m-dry"><h2>{main.title}</h2><p><b>{LEVEL_TEXT[main.level]}</b></p></div>
        )}

        <button type="button" className={live ? "m-station live" : "m-station"} disabled={!p.canFetch || locked} onClick={p.onRefresh}>
          <span className="dot" aria-hidden />
          <span role="status">{p.loading ? "กำลังรับข้อมูลจากสถานี" : live ? `สถานีออนไลน์ ข้อมูลเมื่อ ${latest.slice(11)} น.` : `ข้อมูลถึง ${stamp}`}</span>
          {p.canFetch && <b>รีเฟรช</b>}
        </button>
      </header>

      {p.canFetch && (
        <div className="m-bar">
          {p.loading && <div className="m-scan" aria-hidden><i /></div>}
          <div className="m-chips" role="group" aria-label="ช่วงข้อมูล">
            {p.presets.map((x) => (
              <button type="button" key={x.name} className={preset === x ? "on" : ""} aria-pressed={preset === x} disabled={locked} onClick={() => p.onRange(x.start, p.today)}>{x.name}</button>
            ))}
            <button type="button" className={preset ? "" : "on"} aria-haspopup="dialog" disabled={locked} onClick={openSheet}>{preset ? "กำหนดเอง" : `${thDate(p.start)} – ${thDate(p.end)}`}</button>
          </div>
        </div>
      )}
      <button type="button" className="m-stage" aria-haspopup="dialog" disabled={p.loading} onClick={openSheet}>
        <span>ระยะต้น <b>{stageShort}</b>{p.choice === "auto" && <small> (อัตโนมัติ)</small>}</span><u>เปลี่ยน</u>
      </button>

      <dialog ref={sheet} className="m-sheet" aria-label="ตั้งค่าการดู" onClick={backdrop}>
        <div>
          <h2>ตั้งค่าการดู</h2>
          {p.canFetch && (
            <div className="m-dates">
              <label>ตั้งแต่<input type="date" value={draft.start} max={draft.end} onChange={(e) => { setDraft({ ...draft, start: e.target.value }); setBad(false); }} /></label>
              <label>ถึง<input type="date" value={draft.end} min={draft.start} max={p.today} onChange={(e) => { setDraft({ ...draft, end: e.target.value }); setBad(false); }} /></label>
            </div>
          )}
          {bad && <p className="err" role="alert">กรุณาเลือกวันเริ่มและวันสิ้นสุดให้ถูกต้อง</p>}
          <label>ระยะต้นตอนนี้
            <select value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value as StageId | "auto" })}>
              {p.autoStage && <option value="auto">อัตโนมัติ: {STAGES.find((x) => x.id === p.autoStage)!.short}</option>}
              {STAGES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <p className="m-note">{p.stageNote}</p>
          {p.onObserved && (
            <ObservedForm value={p.observed} today={p.today} onSave={async (o) => { await p.onObserved!(o); setDraft((d) => ({ ...d, stage: "auto" })); }} />
          )}
          {p.sets.length > 1 && (
            <label>ชุดข้อมูล
              <select value={draft.cur} onChange={(e) => setDraft({ ...draft, cur: +e.target.value })}>{p.sets.map((d, i) => <option key={i} value={i}>{d.station.name}</option>)}</select>
            </label>
          )}
          <button type="button" className="m-apply" onClick={apply}>ดูช่วงนี้</button>
        </div>
      </dialog>

      <dialog ref={menu} className="m-drawer" aria-label="เมนู" onClick={backdrop}>
        <div>
          <div className="m-drawer-head">
            <h2>เมนู</h2>
            <button type="button" aria-label="ปิดเมนู" onClick={() => menu.current?.close()}>✕</button>
          </div>
          <button type="button" className="m-pdf" disabled={locked} onClick={run(() => p.onExport("pdf"))}><b>ส่งออกรายงาน PDF</b><small>แนะนำ, 4 หน้า A4</small></button>
          <button type="button" className="m-zip" disabled={locked} onClick={run(() => p.onExport("png"))}>รูปทุกหน้า (.zip)</button>
          <button type="button" className="m-csv" disabled={p.loading} onClick={run(p.onCsv)}>ข้อมูลรายวัน (CSV)</button>
          <span className="m-label">รูปทีละหน้า</span>
          <div className="m-pages">{[1, 2, 3, 4].map((n) => <button type="button" key={n} disabled={locked} onClick={run(() => p.onExport("png", n))}>หน้า {n}</button>)}</div>
          <button type="button" className="m-leave" aria-haspopup="dialog" disabled={locked} onClick={run(p.onLeave)}>เปลี่ยนสวน</button>
        </div>
      </dialog>
    </>
  );
}
