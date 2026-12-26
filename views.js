/* ============================================================
   การวาดหน้าจอ: ตอนนี้, ย้อนหลัง, อุปกรณ์ (ใช้ state จาก app.js)
   ============================================================ */
const fmt = (v, d = 1) => v == null ? '—' : Number(v).toFixed(d);
const signed = (v, d = 1) => v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(d);
const f1 = v => v.toFixed(1) + '°C';
const chip = (cls, text) => `<span class="chip ${cls}"><i></i>${text}</span>`;
const legendItem = (color, name, kind = '') => `<span><em class="${kind}" style="border-color:${color}"></em>${name}</span>`;
const NTC_PLACE = { top: 'บนใบ', under: 'ใต้ใบ', air: 'อากาศเหนือใบ' };

/* ---------- ค่าปัจจุบันและค่าอนุพันธ์ ---------- */
function nowValue(k) {
  const v = state.latest ? numOrNull(state.latest[k]) : null;
  return k[0] === 'c' ? leafOk(v) : v;
}
function ageMin() { return state.latest?.ts ? Math.max(0, (Date.now() - state.latest.ts * 1000) / 60000) : null; }
function agoText(a) {
  return a == null ? '' : a < 1 ? 'เมื่อสักครู่' : a < 90 ? `${Math.round(a)} นาทีที่แล้ว` : a < 2880 ? `${Math.round(a / 60)} ชม. ที่แล้ว` : `${Math.round(a / 1440)} วันที่แล้ว`;
}
function staleLimits() {
  const warn = Math.max(cfg().staleWarn, 3 * state.config.latest_s / 60);
  return { warn, crit: Math.max(cfg().staleCrit, warn * 2) };
}
function leafLevel(v) {
  const st = cfg();
  if (v == null) return ['mute', 'ไม่มีข้อมูล'];
  if (v >= st.leafSevere) return ['bad', 'รุนแรง'];
  if (v >= st.leafRisk) return ['bad', 'เสี่ยงไหม้'];
  if (v >= st.leafWatch) return ['warn', 'เฝ้าระวัง'];
  return ['ok', 'ปกติ'];
}
const underMinusAir = get => {
  const u = meanOf(LEAVES.map(lf => get(lf.under))), ta = get('t_air');
  return u == null || ta == null ? null : u - ta;
};
function heatToday() {
  const l = state.latest;
  if (!l?.ts || dayStart(l.ts * 1000) !== dayStart(Date.now())) return null;
  return numOrNull(l.heat_min);
}
function channelInfo(key) {
  for (let i = 0; i < LEAVES.length; i++)
    for (const place of ['top', 'under', 'air']) if (LEAVES[i][place] === key) return { leaf: i + 1, place: NTC_PLACE[place] };
  return null;
}
const brokenChannels = () => state.latest ? NTC.filter(k => nowValue(k) == null) : [];

/* S = ชุดข้อมูลจาก toSeries: state.S (หน้าตอนนี้: เมื่อวานถึงตอนนี้) หรือ state.H (ช่วงที่เลือกในหน้าย้อนหลัง) */
function indexesIn(r, S = state.S) {
  const out = [];
  for (let i = 0; i < S.n; i++) if (S.t[i] >= r.x0 && S.t[i] <= r.x1) out.push(i);
  return out;
}
/* ความครบถ้วนของข้อมูล = รอบที่ได้รับ / รอบที่ควรมีจนถึงตอนนี้ ไม่นับช่วงก่อนเริ่มบันทึก */
function coverage(r, S = state.S) {
  const x0 = Math.max(r.x0, state.firstMs ?? r.x0);
  const expected = Math.floor((Math.min(Date.now(), r.x1) - x0) / (state.config.log_s * 1000));
  const got = indexesIn(r, S).filter(i => S.count[i] != null).length;
  return { got, expected: Math.max(expected, got), pct: expected > 0 ? Math.min(100, got / expected * 100) : null };
}
/* ช่วงที่ไม่มีข้อมูล {a, b, miss, open}: a, b = รายการสุดท้ายก่อนขาดและรายการแรกหลังขาด
   miss = จำนวนรอบที่หายไป, open = ขาดต่อเนื่องถึงตอนนี้ */
function gapsIn(r, S = state.S) {
  const L = state.config.log_s * 1000, from = Math.max(r.x0, state.firstMs ?? r.x0), to = Math.min(r.x1, Date.now());
  if (to - from < 1.6 * L) return [];
  const T = indexesIn(r, S).filter(i => S.count[i] != null).map(i => S.t[i]);
  if (!T.length) return state.firstMs == null ? [] : [{ a: from, b: to, miss: Math.floor((to - from) / L), open: to < r.x1 }];
  const out = [];
  if (T[0] - from > 1.6 * L) out.push({ a: from, b: T[0], miss: Math.floor((T[0] - from) / L) });
  for (let k = 1; k < T.length; k++) if (T[k] - T[k - 1] > 1.6 * L) out.push({ a: T[k - 1], b: T[k], miss: Math.round((T[k] - T[k - 1]) / L) - 1 });
  const last = T[T.length - 1];
  if (to - last > 2.5 * L) out.push({ a: last, b: to, miss: Math.floor((to - last) / L), open: to < r.x1 });
  return out;
}
const gapBands = gaps => gaps.map(g => [g.a, g.b]);
const todayRange = () => ({ x0: dayStart(Date.now()), x1: dayStart(Date.now()) + DAY });
/* ช่วงที่เลือกในหน้าย้อนหลัง: state.range วัน จบที่วัน state.end (null = วันนี้) */
function histWindow() {
  const x1 = (state.end ?? dayStart(Date.now())) + DAY;
  return { x0: x1 - state.range * DAY, x1 };
}
/* กราฟรายวันดูอย่างน้อย 7 วัน จบที่วันเดียวกับช่วงที่เลือก */
function dailySpan(w = histWindow()) { return { x0: Math.min(w.x0, w.x1 - 7 * DAY), x1: w.x1 }; }
const logMin = () => Math.round(state.config.log_s / 60);
const yearBE = ms => bkk(ms).getUTCFullYear() + 543;
const dateText = (ms, withYear) => dmon(ms) + (withYear || yearBE(ms) !== yearBE(Date.now()) ? ' ' + yearBE(ms) : '');
/* ชื่อช่วง: สั้น = "วันนี้", "20 ธ.ค.", "18–24 ธ.ค." ยาว = มีปีเสมอ */
function windowLabel(w = histWindow(), long = false) {
  const a = w.x0, b = w.x1 - DAY, today = dayStart(Date.now());
  if (a === b) {
    const rel = a === today ? 'วันนี้' : a === today - DAY ? 'เมื่อวาน' : '';
    return long ? `${rel ? rel + ' ' : ''}${dateText(a, true)}` : rel || dateText(a);
  }
  const A = bkk(a), B = bkk(b), sameMonth = A.getUTCMonth() === B.getUTCMonth() && A.getUTCFullYear() === B.getUTCFullYear();
  return `${sameMonth ? A.getUTCDate() : dateText(a, long && A.getUTCFullYear() !== B.getUTCFullYear())}–${dateText(b, long)}`;
}
function durText(ms) {
  const m = Math.round(ms / 60e3);
  if (m < 60) return `${m} นาที`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} ชม.${m % 60 ? ` ${m % 60} นาที` : ''}`;
  const h = Math.round(m / 60);
  return `${Math.floor(h / 24)} วัน${h % 24 ? ` ${h % 24} ชม.` : ''}`;
}
/* ลิงก์ไปกราฟ 1 วันของวันนั้น (ใช้ได้ทุกหน้า ปุ่มย้อนกลับของเบราว์เซอร์พากลับมา) */
const dayHref = ms => `#history?r=1&d=${isoDate(dayStart(ms))}${state.tab !== 'heat' ? '&t=' + state.tab : ''}`;
const drill = ms => { location.hash = dayHref(ms); };

/* ประวัติการเปลี่ยนค่าชดเชย จาก cal_log และค่าล่าสุดใน config (ก่อนมี cal_log) */
function calEvents() {
  const list = state.calLog.map(e => ({ ...e, t: e.ts * 1000 }));
  const c = state.config;
  if (c.offset_ts && !list.some(e => Math.abs(e.ts - c.offset_ts) < 5))
    list.push({ ts: c.offset_ts, t: c.offset_ts * 1000, offset: offsetsOf(c.offset), manual: !!c.cal?.manual, water: c.cal?.water, n: c.cal?.n, fromConfig: true });
  return list.sort((a, b) => a.t - b.t);
}
function calText(e) {
  const what = e.manual ? 'แก้ค่าชดเชย NTC ด้วยมือ' : `สอบเทียบ NTC ที่น้ำ ${fmt(e.water)}°C${e.n ? ` (${e.n} รอบ)` : ''}`;
  const changed = e.prev ? NTC.filter(k => (e.offset?.[k] ?? 0) !== (e.prev[k] ?? 0))
    .map(k => `${k} ${signed(e.prev[k] ?? 0, 2)} → ${signed(e.offset?.[k] ?? 0, 2)}`) : [];
  return { what, changed };
}
const chartMarkers = () => [
  ...state.notes.map(n => ({ t: n.t, text: n.text, kind: 'note' })),
  ...calEvents().map(e => ({ t: e.t, text: calText(e).what, kind: 'cal' })),
];
function markLegend(r, gaps) {
  const inR = t => t >= r.x0 && t <= r.x1;
  return (state.notes.some(n => inR(n.t)) ? '<span><b class="mk-n">▼</b> บันทึก</span>' : '') +
    (calEvents().some(e => inR(e.t)) ? '<span><b class="mk-c">◆</b> เปลี่ยนค่าชดเชย</span>' : '') +
    (gaps.length ? '<span><em class="gap"></em> ข้อมูลขาด</span>' : '');
}

function calibrationText() {
  const c = state.config.cal;
  if (!c?.ts) return { ok: false, short: 'ยังไม่สอบเทียบ', long: 'ยังไม่เคยสอบเทียบ ค่าระหว่างหัวอาจเหลื่อมกัน' };
  const when = `${dmon(c.ts * 1000)} ${hhmm(c.ts * 1000)}`;
  if (c.manual) return { ok: false, short: `แก้ด้วยมือ ${dmon(c.ts * 1000)}`, long: `ค่าชดเชยถูกแก้ด้วยมือเมื่อ ${when}` };
  return { ok: true, short: dmon(c.ts * 1000), long: `สอบเทียบล่าสุด ${when} ที่น้ำ ${fmt(c.water)}°C (${c.n} รอบ) ก่อนปรับ หัวต่างกันสูงสุด ${fmt(c.spread, 2)}°C` };
}

/* ============================================================
   ส่วนหัว (ทุกหน้า)
   ============================================================ */
function renderHeader() {
  const a = ageMin(), lim = staleLimits();
  const cls = a == null ? 'warn' : a <= lim.warn ? 'ok' : a <= lim.crit ? 'warn' : 'bad';
  $('devDot').className = 'dot ' + cls;
  $('devText').textContent = !state.latest ? 'ยังไม่มีข้อมูล' : a == null ? 'อุปกรณ์ไม่รู้เวลา' : cls === 'ok' ? 'ออนไลน์' : cls === 'warn' ? 'ข้อมูลช้า' : 'อุปกรณ์หลุด';
  $('devSub').textContent = state.latest?.ts ? `${hhmm(state.latest.ts * 1000)} น. ${agoText(a)}` : '—';
  const lost = cls === 'bad';
  $('banner').hidden = !(lost || state.error);
  $('bannerText').textContent = state.error ? `อ่านข้อมูลจาก Firebase ไม่ได้: ${state.error}` : lost ? `อุปกรณ์ไม่ส่งข้อมูล ล่าสุด ${agoText(a)} ค่าที่เห็นเป็นค่าเก่า` : '';
  $('leafCards').classList.toggle('stale', lost);
  $('env').classList.toggle('stale', lost);
  renderVerdict();
}

/* ============================================================
   สรุปบนสุดของหน้า "ตอนนี้": ตอบ 3 คำถามในสเปกข้อ 1 ภายในบรรทัดเดียว
   ใช้เกณฑ์และค่าชุดเดียวกับการ์ดใบและแถบเตือน ไม่มีเกณฑ์ใหม่ ข้อความ "ปกติ" จะขึ้นก็ต่อเมื่อวัดได้ครบทั้ง 4 ใบ
   ============================================================ */
const VERDICT_ICON = {
  ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>',
  warn: '<path d="M12 4 2.8 20h18.4L12 4Z"/><path d="M12 10v4.5M12 17.4v.1"/>',
  bad: '<path d="M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7L8.5 3Z"/><path d="M12 7.5v5.5M12 16.4v.1"/>',
  mute: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
};
const LEVEL_RANK = { mute: 0, ok: 1, warn: 2, bad: 3 };
function renderVerdict() {
  const st = cfg(), a = ageMin(), lim = staleLimits();
  const dev = a == null ? ['warn', 'ไม่รู้เวลา'] : a <= lim.warn ? ['ok', 'ออนไลน์'] : a <= lim.crit ? ['warn', 'ข้อมูลช้า'] : ['bad', 'อุปกรณ์หลุด'];
  const hot = LEAVES.map((lf, i) => ({ n: i + 1, v: nowValue(lf.top) })).filter(x => x.v != null).sort((x, y) => y.v - x.v);
  let lv, head, sub = '';
  if (!state.latest) {
    lv = state.error ? 'bad' : 'mute';
    head = state.error ? 'อ่านข้อมูลไม่ได้' : state.loaded ? 'ยังไม่มีข้อมูลจากอุปกรณ์' : 'กำลังโหลดข้อมูล';
    sub = state.error ? 'ตรวจอินเทอร์เน็ต บัญชีผู้ดู และ database rules' : '';
  } else if (dev[0] === 'bad') {
    lv = 'bad'; head = 'อุปกรณ์ไม่ส่งข้อมูล'; sub = `ล่าสุด ${agoText(a)} ค่าที่เห็นเป็นค่าเก่า`;
  } else if (!hot.length) {
    lv = 'mute'; head = 'ไม่มีค่าผิวบนใบ'; sub = 'หัววัดบนใบอ่านไม่ได้ ดูที่หน้าอุปกรณ์';
  } else {
    const top = hot[0], [cls, word] = leafLevel(top.v), over = hot.filter(x => x.v >= st.leafWatch).length;
    if (cls === 'ok') {
      const full = hot.length === LEAVES.length;
      lv = full ? 'ok' : 'warn';
      head = full ? 'ทุกใบปกติ' : `ใบที่วัดได้ ${hot.length} จาก ${LEAVES.length} ใบปกติ`;
      // ลบจากค่าที่ปัดแล้ว ตัวเลขบนจอจะรวมกันได้พอดี
      sub = `ต่ำกว่าเกณฑ์เฝ้าระวัง ${st.leafWatch}°C อีก ${(st.leafWatch - Number(top.v.toFixed(1))).toFixed(1)}°C` + (full ? '' : ' · มีหัววัดไม่มีค่า');
    } else {
      lv = cls; head = `ใบ ${top.n} ${word}` + (over > 1 ? ` และอีก ${over - 1} ใบ` : '');
      const thr = top.v >= st.leafSevere ? st.leafSevere : top.v >= st.leafRisk ? st.leafRisk : st.leafWatch;
      sub = `ผิวบนถึงเกณฑ์ ${thr}°C แล้ว`;
    }
    if (dev[0] === 'warn' && LEVEL_RANK[lv] < LEVEL_RANK.warn) lv = 'warn';
    if (dev[0] === 'warn') sub += ` · ${dev[1]}`;
  }
  const heat = heatToday(), dT = underMinusAir(nowValue);
  const fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const facts = !state.latest ? '' :
    fact('ผิวบนร้อนสุด', hot.length ? `ใบ ${hot[0].n} · ${hot[0].v.toFixed(1)}°C` : '—') +
    fact('ใต้ใบ − อากาศ', dT == null ? '—' : `${signed(dT)}°C`) +
    fact(`ใบเกิน ${st.leafRisk}°C วันนี้`, heat == null ? '—' : `${Math.round(heat)} นาที`) +
    fact('ข้อมูลล่าสุด', `${dev[1]} · ${state.latest.ts ? agoText(a) : '—'}`);
  const el = $('verdict');
  el.dataset.s = lv;
  el.classList.toggle('stale', dev[0] === 'bad');
  const put = (id, html, prop = 'textContent') => { const n = $(id); if (n[prop] !== html) n[prop] = html; };
  const icon = `<svg class="ico" viewBox="0 0 24 24">${VERDICT_ICON[lv]}</svg>`;
  put('vIco', icon, 'innerHTML');
  put('vHead', head);
  put('vSub', sub);
  $('vSub').hidden = !sub;
  put('vFacts', facts, 'innerHTML');
}

/* ============================================================
   หน้า "ตอนนี้"
   ============================================================ */
function renderStation() {
  const cov = coverage(todayRange()), cal = calibrationText();
  const item = (k, v, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><dt>${k}</dt><dd>${v}</dd></div>`;
  $('station').innerHTML =
    item('สถานี', esc(window.WL_CONFIG?.deviceId || 'Station01')) +
    item('รอบบันทึก', `${logMin()} นาที`) +
    item('ข้อมูลวันนี้', cov.pct == null ? '—' : `${cov.pct.toFixed(0)}% <small>${cov.got}/${cov.expected} รอบ</small>`) +
    item('สอบเทียบ NTC', cal.short, cal.ok ? '' : 'flag');
}

/* เหตุที่เครื่องบูตครั้งล่าสุด (ค่า reset จากเฟิร์มแวร์ เช่น brownout, sw/cloud_stall) */
const RESET_ABNORMAL = /^(brownout|panic|int_wdt|task_wdt|wdt|sw\/(cloud_stall|low_heap)|[a-z_]+\/ota_rollback)/;
const RESET_TEXT = {
  power_on: 'เสียบไฟใหม่', ext: 'กดปุ่มรีเซ็ต', sw: 'สั่งรีบูต', deepsleep: 'ตื่นจากหลับ',
  brownout: 'ไฟตก (แรงดันไม่พอ)', panic: 'โปรแกรมหยุดทำงานผิดพลาด',
  int_wdt: 'โปรแกรมค้าง (watchdog)', task_wdt: 'โปรแกรมค้าง (watchdog)', wdt: 'โปรแกรมค้าง (watchdog)',
  'sw/cloud_stall': 'รีบูตเองเพราะส่งข้อมูลขึ้นคลาวด์ไม่ได้นาน',
  'sw/low_heap': 'รีบูตเองเพราะหน่วยความจำแตกกระจาย',
  'sw/ota': 'รีบูตเพื่อเข้าเฟิร์มแวร์รุ่นใหม่ (OTA)',
};
function resetText(r) {
  if (/\/ota_rollback$/.test(r)) return 'ย้อนกลับเฟิร์มแวร์รุ่นเดิม เพราะรุ่นใหม่ไม่ผ่านการยืนยัน';
  return RESET_TEXT[r] || String(r);
}

/* ผลอัปเดตเฟิร์มแวร์ล่าสุดจากเครื่อง: ok:รุ่น | pending:รุ่น | rolled_back:รุ่น | failed:รุ่น:สาเหตุ */
const OTA_WHY = { hmac: 'ไฟล์เสียหรือไม่ใช่ไฟล์ของเรา', magic: 'ไม่ใช่ไฟล์ .enc', http404: 'ไม่พบไฟล์ที่ URL', nolen: 'เซิร์ฟเวอร์ไม่บอกขนาดไฟล์',
  toobig: 'ไฟล์ใหญ่เกินพื้นที่', timeout: 'ดาวน์โหลดไม่ทันเวลา', stall: 'ดาวน์โหลดค้าง', closed: 'การเชื่อมต่อขาดกลางคัน', flash: 'เขียนแฟลชไม่ได้', upd_end: 'อิมเมจไม่ถูกต้อง' };
function otaText(s) {
  const [st, v, why] = String(s).split(':');
  if (st === 'ok') return `อัปเดตเป็น ${esc(v)} สำเร็จ`;
  if (st === 'pending') return `ติดตั้ง ${esc(v)} แล้ว รอยืนยัน`;
  if (st === 'rolled_back') return `ย้อนกลับ: ${esc(v)} ใช้งานไม่ได้`;
  if (st === 'failed') return `อัปเดตเป็น ${esc(v)} ไม่สำเร็จ (${esc(OTA_WHY[why] || why || '—')})`;
  return esc(s);
}

function renderAlerts() {
  const st = cfg(), list = [], add = (lv, text, go) => list.push({ lv, text, go });
  const a = ageMin(), lim = staleLimits(), heat = heatToday(), vbat = nowValue('vbat');
  if (!state.latest) {
    add(state.error ? 2 : 1, state.error ? 'อ่านข้อมูลไม่ได้ ตรวจอินเทอร์เน็ต บัญชีผู้ดู และ database rules'
      : state.loaded ? 'ยังไม่มีข้อมูลจากอุปกรณ์ เมื่อ ESP32 ส่งค่าแรก หน้านี้จะแสดงเอง' : 'กำลังโหลดข้อมูล', 'device');
  } else {
    if (a != null && a > lim.warn) add(a > lim.crit ? 2 : 1, `ข้อมูลล่าสุด ${agoText(a)}`, 'device');
    LEAVES.forEach((lf, i) => {
      const v = nowValue(lf.top);
      if (v != null && v >= st.leafWatch) add(v >= st.leafRisk ? 2 : 1, `ใบ ${i + 1} ผิวบน ${v.toFixed(1)}°C ${leafLevel(v)[1]}`, 'history');
    });
    if (heat > 0) add(1, `วันนี้ใบเกิน ${st.leafRisk}°C สะสม ${Math.round(heat)} นาที`, 'history');
    if (vbat != null && vbat < st.vbatWarn) add(vbat < st.vbatCrit ? 2 : 1, `แบตเตอรี่ต่ำ ${vbat.toFixed(2)} V`, 'device');
    const broken = brokenChannels();
    if (broken.length) add(1, `หัววัด ${broken.join(', ')} ไม่มีค่า`, 'device');
    if (state.latest.queued_bytes > 0) add(1, 'อุปกรณ์มีข้อมูลค้างส่ง', 'device');
    // รีบูตผิดปกติ: เตือนเฉพาะชั่วโมงแรกหลังบูต (reset คงค่าเดิมจนกว่าจะบูตใหม่ จึงต้องจำกัดเวลา)
    const rs = state.latest.reset, upS = state.latest.uptime_s;
    if (rs && upS != null && upS < 3600 && RESET_ABNORMAL.test(rs)) add(1, `เครื่องเพิ่งรีบูตผิดปกติ: ${resetText(rs)}`, 'device');
  }
  list.sort((x, y) => y.lv - x.lv);
  $('alerts').innerHTML = list.map(w => `<a href="#${w.go}" class="l${w.lv}"><b>${w.lv === 2 ? 'ด่วน' : 'เตือน'}</b>${esc(w.text)}</a>`).join('');
}

/* เส้นย่อของผิวบนใบวันนี้ ช่วงข้อมูลขาดเว้นว่าง */
function sparkline(key, color) {
  const r = todayRange(), idx = indexesIn(r), S = state.S, W = 160, H = 34;
  const vals = idx.map(i => S.avg[key][i]).filter(v => v != null);
  if (vals.length < 2) return '<p class="spark-empty">ยังไม่มีกราฟของวันนี้</p>';
  const risk = cfg().leafRisk, showRisk = Math.max(...vals) >= risk - NEAR_C;
  const lo = Math.min(...vals) - 1, hi = Math.max(...vals, showRisk ? risk : -Infinity) + 1;
  const x = t => ((t - r.x0) / DAY * W).toFixed(1), y = v => (H - (v - lo) / (hi - lo) * H).toFixed(1);
  let d = '', pen = false;
  idx.forEach(i => {
    const v = S.avg[key][i];
    if (v == null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(S.t[i])} ${y(v)}`; pen = true;
  });
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">` +
    (showRisk ? `<line x1="0" x2="${W}" y1="${y(risk)}" y2="${y(risk)}"/>` : '') + `<path d="${d}" style="stroke:${color}"/></svg>`;
}
function todayMax(key) {
  const S = state.S;
  let best = null;
  indexesIn(todayRange()).forEach(i => { const v = S.max[key][i]; if (v != null && (!best || v > best.v)) best = { v, t: S.t[i] }; });
  const now = nowValue(key);
  if (now != null && state.latest?.ts && dayStart(state.latest.ts * 1000) === dayStart(Date.now()) && (!best || now > best.v)) best = { v: now, t: state.latest.ts * 1000 };
  return best;
}

/* ใบทุเรียนสองหน้า: ครึ่งบนสีเขียว = ผิวบน, ครึ่งล่างสีทองแดง = ใต้ใบ */
const LEAF_UPPER = 'M14 70 C46 16 144 4 226 62 L232 70 Z';
const LEAF_LOWER = 'M14 70 L232 70 L226 76 C150 134 48 124 14 70 Z';
function leafSvg(top, under, level) {
  const veins = [48, 82, 118, 154, 188].map(x => `M${x} 70l20-17M${x} 70l20 17`).join('');
  return `<svg class="specimen ${level}" viewBox="0 0 240 140" role="img" aria-label="ผิวบน ${fmt(top)} องศา ใต้ใบ ${fmt(under)} องศา">` +
    `<path class="stalk" d="M2 74q6-5 14-4"/><path class="up${top == null ? ' none' : ''}" d="${LEAF_UPPER}"/><path class="down${under == null ? ' none' : ''}" d="${LEAF_LOWER}"/>` +
    `<path class="vein" d="${veins}"/><path class="rib" d="M14 70H232"/>` +
    `<text class="up-t" x="112" y="55">${fmt(top)}<tspan>${top == null ? '' : '°'}</tspan></text><text class="down-t" x="112" y="102">${fmt(under)}<tspan>${under == null ? '' : '°'}</tspan></text></svg>`;
}
/* โครงเปล่าของหน้า "ตอนนี้" ระหว่างรอข้อมูลชุดแรก (renderAll เขียนทับเมื่อข้อมูลมา) */
function renderSkeleton() {
  $('leafCards').innerHTML = LEAVES.map(() => `<article class="leaf sk" aria-hidden="true"><div class="skel sk-t"></div><div class="skel sk-leaf"></div><div class="skel sk-r"></div><div class="skel sk-r"></div><div class="skel sk-s"></div></article>`).join('');
  $('leafCards').setAttribute('aria-busy', 'true');
  $('chNow').innerHTML = '<div class="skel sk-chart" aria-hidden="true"></div>';
}
function renderLeafCards() {
  $('leafCards').removeAttribute('aria-busy');
  $('leafCards').innerHTML = LEAVES.map((lf, i) => {
    const top = nowValue(lf.top), under = nowValue(lf.under), max = todayMax(lf.top);
    const [lv, text] = leafLevel(top);
    const air = lf.air ? nowValue(lf.air) : null;
    return `<article class="leaf" data-s="${lv}">
      <header><h3><span class="who s${i + 1}"></span>ใบ ${i + 1}</h3>${chip(lv, text)}</header>
      ${leafSvg(top, under, lv)}
      <dl>
        <div><dt>บน − ใต้</dt><dd>${top != null && under != null ? signed(top - under) + '°' : '—'}</dd></div>
        <div><dt>สูงสุดวันนี้</dt><dd>${max ? `${max.v.toFixed(1)}° <small>${hhmm(max.t)}</small>` : '—'}</dd></div>
        <div><dt>${lf.air ? 'อากาศเหนือใบ' : 'ช่องวัด'}</dt><dd>${lf.air ? fmt(air) + (air == null ? '' : '°') : `<small>${lf.top}, ${lf.under}</small>`}</dd></div>
      </dl>
      ${sparkline(lf.top, `var(--s${i + 1})`)}
    </article>`;
  }).join('');
}

function renderEnv() {
  const heat = heatToday(), lux = nowValue('lux'), st = cfg();
  const item = (key, art, label, value, unit, note) =>
    `<dl class="k-${key}"><dt>${label}</dt><dd class="v">${value}<small>${unit}</small></dd><dd class="src">${note}</dd><dd class="art">${art}</dd></dl>`;
  const tag = (cls, body) => `<div class="tag ${cls}">${body}</div>`;
  const words = (...a) => a.filter(Boolean).join(', ');
  const ta = nowValue('t_air'), rh = nowValue('rh'), vpd = nowValue('vpd'), soil = nowValue('t_soil'), vbat = nowValue('vbat');
  const dT = underMinusAir(nowValue);
  $('env').innerHTML =
    tag('t-air', item('ta', Gauge.air(ta), 'อากาศ', fmt(ta), '°C', 'SHT31') +
      item('rh', Gauge.humidity(rh), 'ความชื้น', fmt(rh, 0), '%', 'SHT31') +
      item('vpd', Gauge.vpd(vpd), 'VPD', fmt(vpd, 2), 'kPa', 'คำนวณ')) +
    tag('t-leaf', item('dt', Gauge.delta(dT), 'ใต้ใบ − อากาศ', signed(dT), '°C', Gauge.deltaWord(dT) || 'เก็บค่าฐาน') +
      item('heat', Gauge.heat(heat), `ใบเกิน ${st.leafRisk}°C`, fmt(heat, 0), 'นาที', 'สะสมวันนี้')) +
    tag('t-lux', item('lux', Gauge.light(lux), 'แสง', lux == null ? '—' : (lux / 1000).toFixed(1), 'klux', words(Gauge.lightWord(lux), 'BH1750'))) +
    tag('t-bat', item('bat', Gauge.battery(vbat, st.vbatWarn, st.vbatCrit), 'แบตเตอรี่', fmt(vbat, 2), 'V', words(Gauge.batteryWord(vbat, st.vbatWarn, st.vbatCrit), '12V 9Ah'))) +
    tag('t-soil', item('soil', Gauge.soil(soil), 'ดิน', fmt(soil), '°C', 'DS18B20'));
}

/* ============================================================
   กราฟ
   ============================================================ */
/* ย่อจุดสำหรับช่วงยาว โดยคงช่องว่างของข้อมูล: แถวว่างที่ toSeries แทรกไว้ตัดกลุ่มเสมอ เส้นจึงขาดตรงนั้น */
function bucketize(arrays, r, useMax, S, maxPts = 480) {
  const idx = indexesIn(r, S), step = Math.max(1, Math.ceil(idx.length / maxPts)), out = { t: [] };
  for (const k in arrays) out[k] = [];
  const emit = (t, part) => {
    out.t.push(t);
    for (const k in arrays) out[k].push(part ? (useMax ? maxOf : meanOf)(part.map(i => arrays[k][i])) : null);
  };
  let part = [];
  for (const i of idx) {
    if (S.count[i] == null) {
      if (part.length) emit(S.t[part[0]], part);
      emit(S.t[i], null);
      part = [];
      continue;
    }
    part.push(i);
    if (part.length === step) { emit(S.t[part[0]], part); part = []; }
  }
  if (part.length) emit(S.t[part[0]], part);
  return out;
}

/* เกณฑ์ผิวใบแสดงบนกราฟเฉพาะเมื่อค่าเข้าใกล้ไม่เกินเท่านี้ (°C) แกนจึงพอดีกับข้อมูล ไม่ถูกบีบไว้ครึ่งล่าง */
const NEAR_C = 3;
/* เมื่อยังห่างเกณฑ์ บอกระยะเป็นตัวเลขแทนเส้น */
function headroomText(peak) {
  const w = cfg().leafWatch;
  return peak != null && peak < w - NEAR_C ? `ยังต่ำกว่าเกณฑ์เฝ้าระวัง ${w}°C อยู่ ${(w - peak).toFixed(1)}°C` : '';
}
const subWith = (text, extra) => esc(text) + (extra ? `<span class="hr">${esc(extra)}</span>` : '');

function leafChart(hostId, r, surface, stat, height, S, gaps) {
  const st = cfg(), useMax = stat === 'max', src = useMax ? S.max : S.avg;
  const arrays = Object.fromEntries(LEAVES.map((lf, i) => ['l' + i, src[lf[surface]]]));
  arrays.air = src.t_air;
  const B = bucketize(arrays, r, useMax, S);
  const [lo, hi] = extent(...Object.keys(arrays).map(k => B[k]));
  const zones = surface === 'top' && isFinite(hi) ? [
    { y: st.leafWatch, label: `เฝ้าระวัง ${st.leafWatch}°C`, cls: 'z1' },
    { y: st.leafRisk, label: `เสี่ยงไหม้ ${st.leafRisk}°C`, cls: 'z2' },
    { y: st.leafSevere, label: `รุนแรง ${st.leafSevere}°C`, cls: 'z3' },
  ].filter(z => z.y <= hi + NEAR_C) : [];
  drawChart($(hostId), {
    height, x0: r.x0, x1: r.x1, times: B.t, aria: `กราฟอุณหภูมิ${NTC_PLACE[surface]} 4 ใบเทียบอากาศ`, zones,
    axes: { l: { min: isFinite(lo) ? Math.floor(lo - 1) : 20, max: Math.ceil(Math.max(isFinite(hi) ? hi + 1.5 : 40, ...zones.map(z => z.y + 1))), unit: '°C' } },
    series: [{ name: 'อากาศ', color: 'var(--air)', v: B.air, fmt: f1, w: 1.8, dash: '5 4' },
      ...LEAVES.map((_, i) => ({ name: `ใบ ${i + 1}`, color: `var(--s${i + 1})`, v: B['l' + i], fmt: f1 }))],
    markers: chartMarkers(), gaps: gapBands(gaps),
  });
  return maxOf(LEAVES.map((_, i) => maxOf(B['l' + i])));
}
const leafLegend = (r, gaps) => LEAVES.map((_, i) => legendItem(`var(--s${i + 1})`, `ใบ ${i + 1}`)).join('') + legendItem('var(--air)', 'อากาศ', 'dash') + markLegend(r, gaps);

function renderNowChart() {
  const r = todayRange(), cov = coverage(r), gaps = gapsIn(r);
  $('lNow').innerHTML = leafLegend(r, gaps);
  const peak = leafChart('chNow', r, 'top', 'avg', 280, state.S, gaps);
  if (peak != null) $('tNow').textContent = `ผิวบนใบวันนี้ สูงสุดเฉลี่ย ${peak.toFixed(1)}°C`;
  $('sNow').innerHTML = subWith(`ค่าเฉลี่ยราย ${logMin()} นาที จาก ${cov.got} รอบ`, headroomText(peak));
}

/* กราฟในหน้าย้อนหลัง ใช้ state.H */
function simpleChart(id, r, series, axis, extra = {}) {
  const B = bucketize(Object.fromEntries(series.map((s, i) => ['k' + i, s.values])), r, false, state.H);
  const [lo, hi] = extent(...series.map((_, i) => B['k' + i]));
  const ax = axis.min != null && axis.max != null ? axis : { ...padDomain(lo, hi, axis.minSpan || 2), ...axis };
  if (axis.max == null && axis.min != null) ax.max = isFinite(hi) ? Math.max(hi * 1.1, axis.min + (axis.minSpan || 1)) : axis.min + (axis.minSpan || 1);
  drawChart($(id), {
    height: extra.height || 220, x0: r.x0, x1: r.x1, times: B.t, aria: extra.aria || id, axes: { l: ax },
    lines: extra.lines, bands: extra.bands, gaps: extra.gaps, markers: extra.markers,
    series: series.map((s, i) => ({ name: s.name, color: s.color, v: B['k' + i], fmt: s.fmt, area: s.area })),
  });
  return { lo, hi };
}

function deltaSeries(S) {
  return S.t.map((_, i) => underMinusAir(k => S.avg[k][i]));
}
function daily() {
  const S = state.H, sp = dailySpan(), dT = deltaSeries(S), days = new Map();
  for (let i = 0; i < S.n; i++) {
    if (S.count[i] == null || S.t[i] < sp.x0 || S.t[i] >= sp.x1) continue;
    const d = dayStart(S.t[i]), h = hourOf(S.t[i]);
    if (!days.has(d)) days.set(d, { d, mid: [], heat: null });
    const o = days.get(d);
    if (S.heat[i] != null) o.heat = Math.max(o.heat ?? 0, S.heat[i]);
    if (dT[i] != null && h >= 11 && h < 14 && S.avg.lux[i] >= cfg().luxMin && S.avg.rh[i] != null && S.avg.rh[i] <= 95) o.mid.push(dT[i]);
  }
  return [...days.values()].map(o => ({ d: o.d, heat: o.heat, mid: meanOf(o.mid), midN: o.mid.length }));
}
/* กราฟรายวัน: แถบสีคือช่วงที่เลือก กดจุดเพื่อเปิดกราฟของวันนั้น */
function dayChart(id, days, key, color, name, unit, fmtV) {
  const v = days.map(o => o[key]), [a, b] = extent(v);
  const axis = key === 'heat' ? { min: 0, max: isFinite(b) ? Math.max(30, b * 1.15) : 30, unit } : { ...padDomain(a, b, 2), unit, tick: x => x.toFixed(1) };
  const sp = dailySpan(), w = histWindow();
  drawChart($(id), {
    height: 220, x0: sp.x0, x1: sp.x1, dateOnly: true,
    times: days.map(o => o.d + 12 * HOUR), aria: name, axes: { l: axis }, series: [{ name, color, v, fmt: fmtV, dots: true }],
    bands: sp.x0 < w.x0 ? [[w.x0, w.x1]] : [],
    onPick: i => drill(days[i].d), hint: 'กดเพื่อดูกราฟของวันนั้น',
  });
}

function renderStats(r) {
  const S = state.H, idx = indexesIn(r, S);
  const rows = LEAVES.map((lf, i) => {
    const top = idx.map(k => S.avg[lf.top][k]), under = idx.map(k => S.avg[lf.under][k]);
    const both = idx.map(k => S.avg[lf.top][k] != null && S.avg[lf.under][k] != null ? S.avg[lf.top][k] - S.avg[lf.under][k] : null);
    let peak = null;
    idx.forEach(k => { const v = S.max[lf.top][k]; if (v != null && (!peak || v > peak.v)) peak = { v, t: S.t[k] }; });
    return `<tr><td><span class="who s${i + 1}"></span><b>ใบ ${i + 1}</b></td><td class="num">${fmt(meanOf(top), 2)}</td><td class="num">${fmt(peak?.v, 2)}</td>` +
      `<td>${!peak ? '—' : state.range > 1 ? `<a href="${dayHref(peak.t)}" title="ดูกราฟของวันนั้น">${dmon(peak.t)} ${hhmm(peak.t)}</a>` : `${dmon(peak.t)} ${hhmm(peak.t)}`}</td><td class="num">${fmt(meanOf(under), 2)}</td><td class="num">${signed(meanOf(both), 2)}</td>` +
      `<td class="num">${top.filter(v => v != null).length}</td></tr>`;
  }).join('');
  $('stats').innerHTML = `<thead><tr><th>ใบ</th><th class="r">บนใบเฉลี่ย °C</th><th class="r">บนใบสูงสุด °C</th><th>เวลาที่สูงสุด</th><th class="r">ใต้ใบเฉลี่ย °C</th><th class="r">บน−ใต้ เฉลี่ย</th><th class="r">n</th></tr></thead><tbody>${rows}</tbody>`;
  $('sStats').textContent = `คำนวณจากรอบบันทึกในช่วงที่เลือก n = จำนวนรอบที่หัวบนใบมีค่า`;
}

/* แถบเลือกช่วง: ปุ่มช่วง, วันที่, แท็บ ให้ตรงกับ state (เปลี่ยนจากลิงก์ได้ด้วย) */
function renderHistBar(w) {
  const first = state.firstMs != null ? dayStart(state.firstMs) : null;
  // ช่วงที่เลือกเองจากปฏิทิน (ไม่ตรงปุ่มลัด) บอกจำนวนวันต่อท้ายป้าย
  const label = windowLabel(w, true), custom = !RANGES.includes(state.range);
  $('hLabel').innerHTML = esc(label) + (custom ? ` <small>· ${state.range} วัน</small>` : '');
  $('hPick').setAttribute('aria-label', `เลือกช่วงวันที่จากปฏิทิน ตอนนี้ ${label}${custom ? ` ${state.range} วัน` : ''}`);
  $('hPrev').disabled = first != null && w.x0 <= first;
  $('hNext').disabled = state.end == null;
  $('hLatest').hidden = state.end == null;
  document.querySelectorAll('#rangeSeg button').forEach(b => b.setAttribute('aria-selected', +b.dataset.r === state.range));
  document.querySelectorAll('#tabSeg button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === state.tab));
  document.querySelectorAll('.tabpane').forEach(p => { p.hidden = p.dataset.pane !== state.tab; });
}

function renderGaps(gaps) {
  const L = state.config.log_s * 1000;
  $('gaps').hidden = !gaps.length;
  if (!gaps.length) return;
  const total = gaps.reduce((n, g) => n + g.miss, 0), MAXN = 30;
  $('gapSum').textContent = `ขาด ${gaps.length} ช่วง รวม ${durText(total * L)}`;
  const item = g => {
    const sameDay = dayStart(g.a) === dayStart(g.b);
    const when = `${dmon(g.a)} ${hhmm(g.a)} – ${g.open ? 'ตอนนี้' : `${sameDay ? '' : dmon(g.b) + ' '}${hhmm(g.b)}`}`;
    return `<li>${state.range > 1 ? `<a href="${dayHref(g.a)}">${when}</a>` : when}<span>ขาด ${g.miss.toLocaleString('th-TH')} รอบ (${durText(g.miss * L)})</span></li>`;
  };
  const list = [...gaps].reverse();
  $('gapList').innerHTML = list.slice(0, MAXN).map(item).join('') +
    (list.length > MAXN ? `<li class="muted">และอีก ${list.length - MAXN} ช่วงที่เก่ากว่า</li>` : '');
}

/* การ์ดแทนกราฟเมื่อไม่มีอะไรให้ดู (ไม่มีข้อมูลในช่วง หรือโหลดไม่ได้) พร้อมปุ่มทางออก 1 ปุ่ม */
function showHistEmpty(on, title = '', sub = '', btn = '', onClick = null) {
  $('histEmpty').hidden = !on;
  document.querySelector('.view[data-view=history]').classList.toggle('nodata', on);
  if (!on) return;
  $('emptyT').textContent = title;
  $('emptyS').textContent = sub;
  $('emptyGo').hidden = !btn;
  $('emptyGo').textContent = btn;
  $('emptyGo').onclick = onClick;
}
const goLatest = () => setWindow(state.range, null);

function renderHistory() {
  const w = histWindow(), h = state.hist, st = cfg();
  renderHistBar(w);
  // ระหว่างโหลดช่วงใหม่ คงกราฟเดิมไว้แบบจาง ไม่วาดด้วยข้อมูลที่ยังมาไม่ครบ (โหลดไม่ได้แล้วไม่ถือว่ากำลังโหลด จะได้ไม่เห็นโครงเปล่าวิบวับค้าง)
  const failed = !h.ready && !h.loading && !!h.error;
  document.querySelector('.view[data-view=history]').classList.toggle('loading', !failed && (!h.ready || h.loading));
  $('btnCsv').disabled = !h.ready || h.loading;
  if (!h.ready || h.loading) {
    $('gaps').hidden = true;
    if (failed) {
      $('coverage').textContent = '';
      showHistEmpty(true, 'โหลดข้อมูลไม่ได้', `ตรวจอินเทอร์เน็ตและบัญชีผู้ดู แล้วลองใหม่ (${h.error})`, 'ลองใหม่', () => { state.hist = { key: '', loading: false, ready: false, error: '' }; loadHistory(); });
    } else {
      showHistEmpty(false);
      $('coverage').textContent = `กำลังโหลดข้อมูล ${windowLabel(w)}…`;
    }
    return;
  }
  const S = state.H, cov = coverage(w, S), gaps = gapsIn(w, S), label = windowLabel(w);
  if (cov.got === 0) {
    const before = state.firstMs != null && w.x1 <= state.firstMs;
    $('coverage').textContent = '';
    $('gaps').hidden = true;
    showHistEmpty(true,
      before ? 'ช่วงนี้เป็นก่อนเริ่มบันทึกข้อมูล' : state.firstMs == null ? 'ยังไม่มีข้อมูลจากอุปกรณ์' : 'ไม่มีข้อมูลในช่วงนี้',
      before ? `เครื่องเริ่มบันทึก ${dateText(state.firstMs, true)}`
        : state.firstMs == null ? 'เมื่อ ESP32 ส่งค่าแรก ข้อมูลจะขึ้นที่นี่'
        : 'อุปกรณ์อาจปิดอยู่หรือไม่ได้ต่ออินเทอร์เน็ตในช่วงนี้ ลองเลือกช่วงอื่น' + (h.error ? ` (อัปเดตล่าสุดไม่ได้: ${h.error})` : ''),
      state.end != null ? 'ไปช่วงล่าสุด' : '', goLatest);
    return;
  }
  showHistEmpty(false);
  const ex = { gaps: gapBands(gaps), markers: chartMarkers() };
  $('coverage').innerHTML = (state.firstMs != null && w.x1 <= state.firstMs ? `ยังไม่มีข้อมูลในช่วงนี้ เริ่มบันทึก ${dateText(state.firstMs, true)}`
    : cov.pct == null ? 'ยังไม่มีข้อมูล'
    : `ข้อมูลครบ <b>${cov.pct.toFixed(1)}%</b> (${cov.got.toLocaleString('th-TH')} จาก ${cov.expected.toLocaleString('th-TH')} รอบ)`) +
    (h.error ? ` · อัปเดตล่าสุดไม่ได้: ${esc(h.error)}` : '');
  renderGaps(gaps);

  if (state.tab === 'heat') {
    $('lMain').innerHTML = leafLegend(w, gaps);
    const peak = leafChart('chMain', w, state.surface, state.stat, 320, S, gaps);
    const place = NTC_PLACE[state.surface];
    $('tMain').textContent = peak == null ? `อุณหภูมิ${place}เทียบอากาศ` : `${place}ร้อนสุด ${peak.toFixed(1)}°C ${label}`;
    $('sMain').innerHTML = subWith(`${state.stat === 'max' ? 'ค่าสูงสุด' : 'ค่าเฉลี่ย'}ของแต่ละรอบ ${logMin()} นาที อากาศจาก SHT31`, state.surface === 'top' ? headroomText(peak) : '');
    renderStats(w);
    const days = daily();
    $('tHeat').textContent = `ใบเกิน ${st.leafRisk}°C ${days.filter(o => o.heat > 0).length} จาก ${days.length} วัน`;
    dayChart('chHeat', days, 'heat', 'var(--th2)', 'นาทีสะสม', 'นาที', v => Math.round(v) + ' นาที');
  } else if (state.tab === 'delta') {
    const bands = []; for (let d = dayStart(w.x0); d < w.x1; d += DAY) bands.push([d + 11 * HOUR, d + 14 * HOUR]);
    $('lDelta').innerHTML = markLegend(w, gaps);
    const dr = simpleChart('chDelta', w, [{ name: 'ใต้ใบ − อากาศ', color: 'var(--ink2)', values: deltaSeries(S), fmt: v => signed(v) + '°C' }],
      { unit: '°C', minSpan: 4 }, { ...ex, height: 260, bands, lines: [{ y: 0, label: 'เท่าอากาศ', color: 'var(--muted)' }] });
    $('tDelta').textContent = isFinite(dr.hi) ? `ใต้ใบต่างจากอากาศ ${signed(dr.lo)} ถึง ${signed(dr.hi)}°C ${label}` : 'ใต้ใบเทียบอากาศ';
    const days = daily(), mids = days.filter(o => o.mid != null), last = mids[mids.length - 1];
    $('tMid').textContent = last ? `กลางวันล่าสุด (${dmon(last.d)}) ใต้ใบ ${signed(last.mid)}°C เทียบอากาศ` : 'ยังไม่มีช่วงกลางวันที่เข้าเงื่อนไข';
    $('sMid').textContent = `เฉลี่ย 11:00–14:00 เฉพาะรอบที่แสง ≥ ${st.luxMin.toLocaleString('th-TH')} lux และ RH ≤ 95% มี ${mids.length} วันที่เข้าเงื่อนไข กดจุดเพื่อดูวันนั้น`;
    dayChart('chMid', days, 'mid', 'var(--ink2)', 'ใต้ใบ − อากาศ (กลางวัน)', '°C', v => signed(v) + '°C');
  } else {
    $('lEnv').innerHTML = markLegend(w, gaps);
    $('lAir').innerHTML = legendItem('var(--ink2)', 'SHT31') + legendItem('var(--s1)', 'เหนือใบ 1 (c2)');
    simpleChart('chAir', w, [
      { name: 'อากาศ (SHT31)', color: 'var(--ink2)', values: S.avg.t_air, fmt: f1 },
      { name: 'เหนือใบ 1', color: 'var(--s1)', values: S.avg.c2, fmt: f1 }], { unit: '°C' }, ex);
    simpleChart('chRh', w, [{ name: 'RH', color: 'var(--ink2)', values: S.avg.rh, fmt: v => v.toFixed(0) + '%' }], { min: 20, max: 100, unit: '%' }, ex);
    simpleChart('chVpd', w, [{ name: 'VPD', color: 'var(--ink2)', values: S.avg.vpd, fmt: v => v.toFixed(2) + ' kPa' }], { min: 0, minSpan: 3, unit: 'kPa' }, ex);
    simpleChart('chLux', w, [{ name: 'แสง', color: 'var(--ink2)', values: S.avg.lux, fmt: v => Math.round(v).toLocaleString('th-TH') + ' lux', area: true }],
      { min: 0, minSpan: 100000, unit: 'lux', tick: v => v / 1000 + 'k' }, ex);
    simpleChart('chSoil', w, [{ name: 'อุณหภูมิดิน', color: 'var(--ink2)', values: S.avg.t_soil, fmt: f1 }], { unit: '°C', minSpan: 4 }, ex);
    simpleChart('chBat', w, [{ name: 'แบตเตอรี่', color: 'var(--ink2)', values: S.avg.vbat, fmt: v => v.toFixed(2) + ' V' }], { min: 11, max: 15, unit: 'V' },
      { ...ex, lines: [{ y: st.vbatWarn, label: `${st.vbatWarn} V`, color: 'var(--th1)' }, { y: st.vbatCrit, label: `${st.vbatCrit} V`, color: 'var(--th2)' }] });
  }
}

/* วาดเฉพาะกราฟของหน้าที่เปิดอยู่ */
function renderCharts() {
  if (curView === 'now') renderNowChart();
  else if (curView === 'history') renderHistory();
}

/* ============================================================
   หน้า "อุปกรณ์"
   ============================================================ */
const SENSOR_ROWS = [
  ['t_air', 'SHT31', 'อุณหภูมิอากาศ', 1, '°C'], ['rh', 'SHT31', 'ความชื้นอากาศ', 0, '%'], ['lux', 'BH1750', 'ความเข้มแสง', 0, 'lux'],
  ['t_soil', 'DS18B20', 'อุณหภูมิดิน', 1, '°C'], ['vbat', 'วงจรแบ่งแรงดัน', 'แบตเตอรี่', 2, 'V'],
];
const METHODS = [
  ['อุณหภูมิใบและเหนือใบ', 'NTC 10k ×9 ผ่าน CD74HC4067', 'ยังไม่ได้ประเมิน (ขึ้นกับการสอบเทียบ)'],
  ['อุณหภูมิและความชื้นอากาศ', 'SHT31', 'ประมาณ ±0.2°C และ ±2% RH ตามเอกสารผู้ผลิต'],
  ['อุณหภูมิดิน', 'DS18B20', 'ประมาณ ±0.5°C ตามเอกสารผู้ผลิต'],
  ['ความเข้มแสง', 'BH1750 (ลดความไวให้อ่านแดดจัดได้)', 'ประมาณ ±20% ยังไม่เทียบกับลักซ์มิเตอร์'],
  ['แรงดันแบตเตอรี่', 'ตัวแบ่งแรงดัน 100k/18k เข้า ADC', 'ยังไม่ได้เทียบกับมัลติมิเตอร์'],
];

function renderDevice() {
  const have = !!state.latest;
  const status = ok => !have ? chip('mute', 'รอข้อมูล') : ok ? chip('ok', 'ปกติ') : chip('bad', 'ไม่มีค่า');
  const row = (key, who, where, val, off, ok) => `<tr><td><b>${key}</b></td><td>${who}</td><td>${where}</td><td class="num">${val}</td><td class="num">${off}</td><td>${status(ok)}</td></tr>`;
  const ntcRows = NTC.map(k => {
    const info = channelInfo(k), v = nowValue(k), raw = have ? numOrNull(state.latest[k]) : null;
    const val = v != null ? v.toFixed(2) + ' °C' : raw != null ? `${raw.toFixed(1)} <span class="muted">(นอกช่วง)</span>` : '—';
    return row(k, `NTC ใบ ${info.leaf}`, info.place, val, signed(state.config.offset?.[k] ?? 0, 2), v != null);
  }).join('');
  const others = SENSOR_ROWS.map(([k, who, where, d, unit]) => {
    const v = nowValue(k);
    return row(k, who, where, v == null ? '—' : `${v.toFixed(d)} ${unit}`, '', v != null);
  }).join('');
  $('tbl').innerHTML = `<thead><tr><th>คีย์</th><th>เซนเซอร์</th><th>จุดวัด</th><th class="r">ค่าล่าสุด</th><th class="r">ชดเชย</th><th>สถานะ</th></tr></thead><tbody>${ntcRows}${others}</tbody>`;
  const broken = brokenChannels();
  $('tProbe').textContent = !have ? 'หัววัดและเซนเซอร์' : broken.length ? `ควรตรวจ ${broken.length} จาก 9 หัว NTC` : 'หัว NTC ทั้ง 9 ช่องมีค่า';
  $('sTable').textContent = state.latest?.ts ? `ค่า ณ ${dmon(state.latest.ts * 1000)} ${hhmm(state.latest.ts * 1000)} น.` : '';

  const l = state.latest || {};
  const up = l.uptime_s == null ? '—' : l.uptime_s < 86400 ? `${(l.uptime_s / 3600).toFixed(1)} ชม.` : `${(l.uptime_s / 86400).toFixed(1)} วัน`;
  const info = [
    ['สัญญาณ Wi-Fi', l.rssi == null ? '—' : `${l.rssi} dBm (${l.rssi >= -67 ? 'ดี' : l.rssi >= -75 ? 'พอใช้' : 'อ่อน'})`],
    ['เปิดทำงานต่อเนื่อง', up],
    ['ข้อมูลค้างส่ง', l.queued_bytes == null ? '—' : l.queued_bytes ? `${(l.queued_bytes / 1024).toFixed(1)} KB` : 'ไม่มี'],
    ['เฟิร์มแวร์', l.fw ? esc(l.fw) : '—'],
    ['ผลอัปเดตเฟิร์มแวร์ล่าสุด', l.ota ? otaText(l.ota) : '—'],
    ['เหตุที่บูตครั้งล่าสุด', l.reset ? esc(resetText(l.reset)) : '—'],
    ['จำนวนครั้งที่บูต', l.boots == null ? '—' : `${l.boots} ครั้ง`],
    ['Wi-Fi หลุดตั้งแต่บูต', l.wifi_drops == null ? '—' : `${l.wifi_drops} ครั้ง`],
    ['ส่งขึ้นคลาวด์พลาดตั้งแต่บูต', l.cloud_fails == null ? '—' : l.cloud_fails ? `${l.cloud_fails} ครั้ง${l.cloud_err != null ? ` (ล่าสุด HTTP ${l.cloud_err})` : ''}` : 'ไม่มี'],
    ['หน่วยความจำว่าง', l.heap == null ? '—' : `${Math.round(l.heap / 1024)} KB <small>(ต่ำสุด ${Math.round((l.heap_min ?? l.heap) / 1024)} KB)</small>`],
    ['ส่งค่าเรียลไทม์ทุก', `${state.config.latest_s} วินาที`],
  ];
  $('devInfo').innerHTML = info.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  $('calStatus').textContent = calibrationText().long;

  const vbat = nowValue('vbat'), st = cfg();
  const dot = (cls, name, val) => `<a class="nd" href="#device"><i class="dot ${cls}"></i><span>${name}</span><b>${val}</b></a>`;
  $('nodeHealth').innerHTML = dot(!have ? '' : broken.length ? 'warn' : 'ok', 'หัว NTC', have ? `${9 - broken.length}/9` : '—') +
    dot(vbat == null ? '' : vbat < st.vbatCrit ? 'bad' : vbat < st.vbatWarn ? 'warn' : 'ok', 'แบตเตอรี่', vbat == null ? '—' : vbat.toFixed(1) + ' V');
}

function renderMethods() {
  $('methods').innerHTML = `<thead><tr><th>ตัวแปร</th><th>เซนเซอร์</th><th>ความแม่นยำ</th></tr></thead><tbody>` +
    METHODS.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') + '</tbody>';
}

/* ---------- 3 มิติ: ประวัติ 24 ชม. ต่อด้วยค่าล่าสุด ---------- */
function leaf3dData() {
  const S = state.S, D = { n: 0, t: [], c: NTC.map(() => []) };
  const lastT = state.latest?.ts ? state.latest.ts * 1000 : Date.now();
  for (let i = 0; i < S.n; i++) {
    if (S.t[i] < lastT - DAY || S.t[i] >= lastT) continue;
    D.t.push(S.t[i]); NTC.forEach((k, c) => D.c[c].push(S.avg[k][i])); D.n++;
  }
  D.t.push(lastT); NTC.forEach((k, c) => D.c[c].push(state.latest ? numOrNull(state.latest[k]) : null)); D.n++;
  return D;
}
