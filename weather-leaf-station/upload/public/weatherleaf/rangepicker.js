/* ============================================================
   เลือกช่วงวันที่จากปฏิทิน (หน้าย้อนหลัง)
   แตะวันเริ่มต้น แล้วแตะวันสุดท้าย ช่วงยาวกี่วันก็ได้ (ไม่เกิน maxDays) แล้วแปลงเป็น (จำนวนวัน, วันสุดท้าย) ที่หน้าใช้อยู่เดิม
   วันที่ทั้งหมดเป็น "เวลา 00:00 ตามเวลาไทยของวันนั้น" (epoch ms) เหมือน dayStart() ใน data.js
   คีย์บอร์ด: ลูกศร = ขยับวัน, PageUp/PageDown = ขยับเดือน, Enter/Space = เลือก, Esc = ปิด
   ============================================================ */
const RangePicker = (() => {
  const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  let cfg, trigger, dlg, back, grid, title, hint, prevB, nextB;
  let anchor = null, hover = null, focus = null, view = null;   // view = วันที่ 1 ของเดือนที่แสดง

  const monthStart = ms => { const d = bkk(ms); return fromIsoDate(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`); };
  const addMonths = (ms, n) => {
    const d = bkk(ms), m = d.getUTCMonth() + n;
    return fromIsoDate(`${d.getUTCFullYear() + Math.floor(m / 12)}-${pad(((m % 12) + 12) % 12 + 1)}-01`);
  };
  const days = (lo, hi) => Math.round((hi - lo) / DAY) + 1;
  const be = ms => bkk(ms).getUTCFullYear() + 543;
  const rangeText = (lo, hi) => lo === hi ? `${dmon(lo)} ${be(lo)}` : `${dmon(lo)}${be(lo) !== be(hi) ? ' ' + be(lo) : ''} – ${dmon(hi)} ${be(hi)}`;
  const off = (day, lim) => day > lim.max || (lim.min != null && day < lim.min) || (anchor != null && days(Math.min(day, anchor), Math.max(day, anchor)) > lim.maxDays);

  /* ช่วงที่ไฮไลต์: ระหว่างเลือก = จากวันเริ่มต้นถึงวันที่ชี้อยู่ ไม่งั้นคือช่วงที่ใช้อยู่ในหน้า */
  function selection() {
    if (anchor != null) { const b = hover ?? anchor; return { lo: Math.min(anchor, b), hi: Math.max(anchor, b), picking: true }; }
    return { ...cfg.current(), picking: false };
  }

  function render() {
    const lim = cfg.limits(), d = bkk(view), dim = days(view, addMonths(view, 1) - DAY), lead = d.getUTCDay();
    title.textContent = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
    prevB.disabled = lim.min != null && view <= monthStart(lim.min);
    nextB.disabled = addMonths(view, 1) > lim.max;
    let h = '<span></span>'.repeat(lead);
    for (let n = 1; n <= dim; n++) h += `<button type="button" class="rp-day" data-d="${view + (n - 1) * DAY}" tabindex="-1" aria-label="${n} ${MONTHS[d.getUTCMonth()]} ${be(view)}">${n}</button>`;
    grid.innerHTML = h;
    paint();
  }

  /* เปลี่ยนเฉพาะคลาส/สถานะของปุ่มที่มีอยู่ ไม่สร้างใหม่ เพื่อไม่ให้โฟกัสหลุดตอนชี้เมาส์ */
  function paint() {
    const lim = cfg.limits(), sel = selection(), btns = [...grid.querySelectorAll('.rp-day')];
    let tab = false;
    btns.forEach(b => {
      const day = +b.dataset.d, disabled = off(day, lim);
      b.disabled = disabled;
      b.classList.toggle('in', day >= sel.lo && day <= sel.hi);
      b.classList.toggle('lo', day === sel.lo);
      b.classList.toggle('hi', day === sel.hi);
      b.classList.toggle('today', day === lim.max);
      b.setAttribute('aria-pressed', day === sel.lo || day === sel.hi);
      b.tabIndex = !disabled && day === focus ? 0 : -1;
      if (b.tabIndex === 0) tab = true;
    });
    if (!tab) { const f = btns.find(b => !b.disabled); if (f) f.tabIndex = 0; }   // เดือนที่ไม่มีวันโฟกัสอยู่ ให้ Tab เข้าได้ที่วันแรกที่เลือกได้
    hint.textContent = sel.picking
      ? `${rangeText(sel.lo, sel.hi)} · ${days(sel.lo, sel.hi)} วัน แตะวันสุดท้ายของช่วง`
      : `แตะวันเริ่มต้น แล้วแตะวันสุดท้าย (ยาวได้ไม่เกิน ${lim.maxDays} วัน)`;
  }

  function show(day) {   // แสดงเดือนของ day และโฟกัสที่วันนั้น
    const lim = cfg.limits();
    day = Math.min(Math.max(day, lim.min ?? -Infinity), lim.max);
    focus = day;
    if (view == null || monthStart(day) !== view) { view = monthStart(day); render(); } else paint();
    const b = grid.querySelector(`[data-d="${day}"]`);
    if (b && !b.disabled) b.focus();
  }

  function apply(lo, hi) {
    close();   // คืนโฟกัสให้ปุ่มป้ายช่วง ผู้ใช้คีย์บอร์ดไม่หลุดตำแหน่ง
    cfg.onApply(lo, hi);
  }

  function open() {
    const lim = cfg.limits(), cur = cfg.current();
    anchor = hover = null;
    focus = Math.min(cur.hi, lim.max);
    view = monthStart(focus);
    render();
    dlg.hidden = back.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    show(focus);
  }
  function close(refocus = true) {
    if (dlg.hidden) return;
    dlg.hidden = back.hidden = true;
    anchor = hover = null;
    trigger.setAttribute('aria-expanded', 'false');
    if (refocus) trigger.focus();
  }

  function quick(kind) {
    const lim = cfg.limits(), t = lim.max;
    let lo, hi;
    if (kind === 'this') { lo = monthStart(t); hi = t; }
    else { hi = monthStart(t) - DAY; lo = monthStart(hi); }
    if (lim.min != null) { if (hi < lim.min) return; lo = Math.max(lo, lim.min); }
    apply(lo, hi);
  }

  function key(e) {
    if (dlg.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {   // โฟกัสวนอยู่ในกล่อง
      const f = [...dlg.querySelectorAll('button:not(:disabled):not([tabindex="-1"])')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (!e.target.classList?.contains('rp-day')) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    let next = null;
    if (step) next = focus + step * DAY;
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const m = addMonths(monthStart(focus), e.key === 'PageUp' ? -1 : 1), dim = days(m, addMonths(m, 1) - DAY);
      next = m + (Math.min(bkk(focus).getUTCDate(), dim) - 1) * DAY;
    }
    if (next == null) return;
    e.preventDefault();
    const lim = cfg.limits();
    if (next > lim.max || (lim.min != null && next < lim.min)) return;
    if (anchor != null) hover = next;
    show(next);
  }

  function init(c) {
    cfg = c;
    trigger = $('hPick'); dlg = $('rp'); back = $('rpBack'); grid = $('rpGrid'); title = $('rpTitle'); hint = $('rpHint');
    prevB = $('rpPrev'); nextB = $('rpNext');
    trigger.addEventListener('click', () => dlg.hidden ? open() : close());
    back.addEventListener('click', () => close());
    $('rpClose').addEventListener('click', () => close());
    prevB.addEventListener('click', () => { view = addMonths(view, -1); render(); });
    nextB.addEventListener('click', () => { view = addMonths(view, 1); render(); });
    dlg.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => quick(b.dataset.q)));
    grid.addEventListener('click', e => {
      const b = e.target.closest('.rp-day');
      if (!b || b.disabled) return;
      const day = +b.dataset.d;
      if (anchor == null) { anchor = day; hover = null; focus = day; paint(); b.focus(); }
      else apply(Math.min(anchor, day), Math.max(anchor, day));
    });
    grid.addEventListener('mouseover', e => {
      const b = e.target.closest('.rp-day');
      if (!b || b.disabled || anchor == null || hover === +b.dataset.d) return;
      hover = +b.dataset.d; paint();
    });
    document.addEventListener('keydown', key);
  }

  return { init, close, isOpen: () => !!dlg && !dlg.hidden };
})();
