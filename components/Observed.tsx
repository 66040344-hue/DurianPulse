"use client";
import { useEffect, useState } from "react";
import type { Observed } from "@/lib/types";

/** บันทึกวันที่เห็นตาดอก / ดอกบานจริงในสวน ใช้คำนวณระยะต้นแทนการประมาณ */
export default function ObservedForm({ value, today, onSave }: { value?: Observed; today: string; onSave: (o: Observed) => Promise<void> }) {
  const [bud, setBud] = useState(value?.bud ?? "");
  const [bloom, setBloom] = useState(value?.bloom ?? "");
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "err"; text?: string }>({ kind: "idle" });

  useEffect(() => { setBud(value?.bud ?? ""); setBloom(value?.bloom ?? ""); }, [value?.bud, value?.bloom]);

  async function save() {
    if (bud && bloom && bloom < bud) return setState({ kind: "err", text: "วันดอกบานต้องไม่ก่อนวันเห็นตาดอก" });
    if (bud > today || bloom > today) return setState({ kind: "err", text: "เลือกได้ถึงวันนี้เท่านั้น" });
    setState({ kind: "busy" });
    try {
      await onSave({ bud: bud || undefined, bloom: bloom || undefined });
      setState({ kind: "ok", text: "บันทึกแล้ว" });
    } catch (e) { setState({ kind: "err", text: (e as Error).message }); }
  }

  const changed = bud !== (value?.bud ?? "") || bloom !== (value?.bloom ?? "");
  return (
    <fieldset className="observed">
      <legend>บันทึกจากต้นจริง</legend>
      <label>วันที่เห็นตาดอก<input type="date" value={bud} max={today} onChange={(e) => { setBud(e.target.value); setState({ kind: "idle" }); }} /></label>
      <label>วันที่ดอกบาน<input type="date" value={bloom} max={today} onChange={(e) => { setBloom(e.target.value); setState({ kind: "idle" }); }} /></label>
      <button type="button" disabled={!changed || state.kind === "busy"} onClick={save}>{state.kind === "busy" ? "กำลังบันทึก…" : "บันทึกวันที่"}</button>
      {state.text && <p className={state.kind === "err" ? "err" : "busy"} role="status">{state.text}</p>}
    </fieldset>
  );
}
