/* ============================================================
   สถานะ, การโหลดข้อมูล, ฟอร์ม, CSV และเมนู
   ============================================================ */
const DEFAULTS = { leafWatch: 42, leafSevere: 47, vbatWarn: 12.0, vbatCrit: 11.6, luxMin: 40000, staleWarn: 2, staleCrit: 10 };
const LOCAL_FIELDS = [
  ['อุณหภูมิผิวใบ', [['leafWatch', 'เฝ้าระวัง', '°C', 0.5], ['leafSevere', 'รุนแรง', '°C', 0.5]]],
  ['แบตเตอรี่ 12V', [['vbatWarn', 'เตือน', 'V', 0.1], ['vbatCrit', 'วิกฤต', 'V', 0.1]]],
  ['ข้อมูลและกลางวัน', [['staleWarn', 'ข้อมูลช้า', 'นาที', 1], ['staleCrit', 'อุปกรณ์หลุด', 'นาที', 1], ['luxMin', 'แสงขั้นต่ำช่วงกลางวัน', 'lux', 1000]]],
];

const DEMO = !Firebase.configured() || new URLSearchParams(location.search).has('demo');
const Source = DEMO ? DemoSource : LiveSource;
const RANGES = [1, 3, 7, 30], TABS = ['heat', 'delta', 'env'];   // RANGES = ปุ่มลัดความยาวช่วง ช่วงอื่นมาจากปฏิทิน
const MAX_RANGE = 90;   // วัน: ช่วงที่เลือกเองยาวสุด (90 วัน ≈ 13,000 รายการ ยังอยู่ใต้เพดานแคช MAX_RECORDS ใน data.js)
const LEGACY_NOTES = 'leafdash.notes';   // รุ่นก่อนเก็บบันทึกในเบราว์เซอร์ ใช้เฉพาะตอนย้ายขึ้นคลาวด์
const NOLOG_TEXT = ' แต่ยังเก็บประวัติค่าชดเชยไม่ได้ ต้องอัปเดต database rules ส่วน cal_log';

function loadJSON(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { alert('บันทึกไม่ได้ (พื้นที่เต็ม?)'); } }

const state = {
  range: 1, end: null, tab: 'heat', mode: 'cards', surface: 'top', stat: 'avg', staleMin: 0,
  settings: loadJSON('wl.settings', {}), notes: [], calLog: [], firstMs: null,
  theme: localStorage.getItem('wl.theme') || 'light',
  latest: null, config: { ...DEVICE_DEFAULTS }, records: {}, S: toSeries({}, 600),
  H: toSeries({}, 600), hist: { key: '', loading: false, ready: false, error: '' },   // หน้าย้อนหลัง
  loaded: false, error: '',
};
/* เกณฑ์ "เสี่ยงไหม้" ใช้ค่าเดียวกับที่เครื่องใช้นับนาทีสะสม (config.heat_c) */
const cfg = () => ({ ...DEFAULTS, ...state.settings, leafRisk: state.config.heat_c });

function renderAll() {
  renderHeader(); renderStation(); renderAlerts(); renderLeafCards(); renderEnv(); renderDevice(); renderCharts();
  if (window.Leaf3D) Leaf3D.update(leaf3dData(), cfg());
}

/* ============================================================
   โหลดข้อมูล
   ============================================================ */
let busy = false, again = false, lastFull = 0;
/* หน้า "ตอนนี้" ใช้แค่เมื่อวานถึงตอนนี้ (กราฟวันนี้ และ 3 มิติย้อน 24 ชม.) */
const recentSpan = () => ({ x0: dayStart(Date.now()) - DAY, x1: Date.now() + HOUR });

async function refresh(full) {
  if (busy) { again = again || full; return; }
  busy = true;
  try {
    if (!DEMO && !Firebase.signedIn()) { showLogin(); return; }
    state.latest = await Source.latest();
    Calib.onLatest(state.latest);
    const doFull = full || Date.now() - lastFull > 60e3;
    if (doFull) {
      const [config, notes, calLog] = await Promise.all([Source.config(), Source.notes(), Source.calLog()]);
      state.config = { ...DEVICE_DEFAULTS, ...(config || {}) };
      state.notes = notes;
      state.calLog = calLog;
      if (state.firstMs == null) state.firstMs = await Source.firstMs();
      const r = recentSpan();
      state.records = await Source.records(r.x0, r.x1);
      lastFull = Date.now();
    }
    state.S = toSeries(state.records, state.config.log_s);
    state.error = ''; state.loaded = true;
    fillDeviceForm();
    renderAll();
    if (doFull) {
      renderNotes();
      if (curView === 'history') loadHistory();
    }
  } catch (e) {
    state.error = e.message;
    if (!DEMO && !Firebase.signedIn()) showLogin();
    else if (state.loaded) renderHeader();
    else renderAll();
  } finally {
    busy = false;
    if (again) { again = false; refresh(true); }
  }
}

/* ข้อมูลหน้าย้อนหลัง: โหลดช่วงที่เลือกรวมช่วงของกราฟรายวัน ช่วงใหม่แสดงสถานะกำลังโหลด
   ช่วงเดิมดึงเฉพาะส่วนใหม่เงียบ ๆ ผลที่มาช้ากว่าการเปลี่ยนช่วงครั้งล่าสุดจะถูกทิ้ง */
let histSeq = 0;
async function loadHistory() {
  if (!DEMO && !Firebase.signedIn()) return;
  const sp = dailySpan(), key = `${sp.x0}:${sp.x1}`;
  if (key === state.hist.key && state.hist.loading) return;
  const seq = ++histSeq;
  if (key !== state.hist.key) {
    state.hist = { key, loading: true, ready: false, error: '' };
    if (curView === 'history') renderHistory();
  }
  try {
    const recs = await Source.records(sp.x0, Math.min(sp.x1, Date.now() + HOUR));
    if (seq !== histSeq) return;
    state.H = toSeries(recs, state.config.log_s);
    state.hist = { key, loading: false, ready: true, error: '' };
  } catch (e) {
    if (seq !== histSeq) return;
    state.hist = { ...state.hist, loading: false, error: e.message };
  }
  if (curView === 'history') renderHistory();
}

/* ช่วงอยู่ใน URL (#history?r=7&d=2026-12-20&t=delta) แชร์ลิงก์และกดย้อนกลับได้ */
const histHash = () => `#history?r=${state.range}${state.end != null ? '&d=' + isoDate(state.end) : ''}${state.tab !== 'heat' ? '&t=' + state.tab : ''}`;
function applyHistParams(q) {
  const r = Number(q.get('r')), d = fromIsoDate(q.get('d') || ''), t = q.get('t');
  if (Number.isInteger(r) && r >= 1 && r <= MAX_RANGE) state.range = r;
  state.end = isFinite(d) && d < dayStart(Date.now()) ? d : null;
  state.tab = TABS.includes(t) ? t : 'heat';
}
function setWindow(range, end) {
  const first = state.firstMs != null ? dayStart(state.firstMs) : -Infinity;
  state.range = range;
  state.end = end == null || end >= dayStart(Date.now()) ? null : Math.max(end, first);
  history.replaceState(null, '', histHash());
  renderHistory();
  loadHistory();
}

function showLogin() {
  $('login').hidden = false;
  document.querySelector('.app').hidden = true;
}

/* ============================================================
   ตั้งค่าและค่าของอุปกรณ์
   ============================================================ */
function buildSettings() {
  const st = cfg();
  $('setFields').innerHTML = LOCAL_FIELDS.map(([group, fields]) => `<fieldset><legend>${group}</legend>${fields.map(([k, label, unit, step]) =>
    `<label class="fld"><span>${label} (${unit})</span><input type="number" step="${step}" data-k="${k}" value="${st[k]}"></label>`).join('')}</fieldset>`).join('');
}

/* ช่วงค่าต้องตรงกับที่เฟิร์มแวร์ยอมรับ (settings.cpp) */
const DEVICE_FIELDS = [
  ['heat_c', 'เกณฑ์ใบเสี่ยงไหม้ (°C)', 30, 60, 0.5],
  ['latest_s', 'ส่งค่าเรียลไทม์ทุก (วินาที)', 10, 3600, 1],
  ['log_s', 'บันทึกประวัติทุก (วินาที)', 60, 3600, 1],
];
let formDirty = false;
function fillDeviceForm() {
  if (formDirty || $('devForm').contains(document.activeElement)) return;
  const c = state.config;
  const input = (name, label, value, min, max, step) =>
    `<label class="fld"><span>${label}</span><input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="${step}" required></label>`;
  $('devFields').innerHTML = DEVICE_FIELDS.map(([k, label, min, max, step]) => input(k, label, c[k], min, max, step)).join('') +
    `<details class="offsets-box"><summary>ค่าชดเชย NTC (แก้ด้วยมือ)</summary><div class="offsets">` +
    NTC.map(k => input(k, k, c.offset?.[k] ?? 0, -5, 5, 0.01)).join('') + '</div></details>';
}

/* cal = รายการสำหรับ cal_log เมื่อค่าชดเชยเปลี่ยน คืน 'nolog' ถ้าเก็บประวัติไม่ได้ */
async function saveDeviceConfig(body, cal) {
  const warn = await Source.saveConfig(body, cal);
  state.config = { ...state.config, ...body };
  if (cal && !warn) state.calLog = [...state.calLog.filter(e => e.ts !== cal.ts), cal];
  formDirty = false;
  fillDeviceForm();
  state.S = toSeries(state.records, state.config.log_s);
  renderAll();
  renderNotes();
  return warn;
}

async function saveDeviceForm(e) {
  e.preventDefault();
  const f = new FormData($('devForm')), body = {}, offset = {};
  DEVICE_FIELDS.forEach(([k]) => { body[k] = Number(f.get(k)); });
  NTC.forEach(k => { offset[k] = Number(f.get(k)); });
  let cal = null;
  if (NTC.some(k => offset[k] !== (state.config.offset?.[k] ?? 0))) {
    const now = Math.floor(Date.now() / 1000);
    Object.assign(body, { offset, offset_ts: now, cal: { ts: now, manual: true } });
    cal = { ts: now, manual: true, offset, prev: offsetsOf(state.config.offset) };
  }
  const msg = $('devMsg');
  msg.textContent = 'กำลังบันทึก…';
  try {
    const warn = await saveDeviceConfig(body, cal);
    msg.textContent = (DEMO ? 'บันทึกในโหมดจำลองแล้ว (ไม่ได้ส่งไปที่อุปกรณ์)' : 'บันทึกแล้ว อุปกรณ์จะอ่านค่าภายใน 5 นาที') + (warn ? NOLOG_TEXT : '');
  } catch (err) {
    msg.textContent = 'บันทึกไม่ได้: ' + err.message + ' (ตรวจ database rules)';
  }
}

/* ============================================================
   CSV: มีหัวกำกับที่มาของข้อมูล (บรรทัดขึ้นต้นด้วย #)
   ============================================================ */
function buildCsv() {
  const S = state.H, w = histWindow(), cov = coverage(w, S), c = state.config;
  const maxKeys = FIELD_KEYS.filter(k => k !== 'rh' && k !== 'vbat');
  // ค่าชดเชยที่มีผลในช่วงนี้ = การเปลี่ยนครั้งล่าสุดก่อนช่วง + ทุกครั้งในช่วง
  const ev = calEvents(), before = ev.filter(e => e.t < w.x0).pop(), within = ev.filter(e => e.t >= w.x0 && e.t < w.x1);
  const offs = o => NTC.map(k => `${k}=${o?.[k] ?? 0}`).join(' ');
  const evLine = e => `# offset_change ${isoBkk(e.t)} ${e.manual ? 'manual edit' : `calibration water ${e.water} C n=${e.n}`}: ${offs(e.offset)}` +
    (e.fromConfig ? ' (only the latest change is known; earlier changes were not logged)' : '');
  const lines = [
    `# Weather Leaf for Durian${DEMO ? ' -- SIMULATED DATA / ข้อมูลจำลอง' : ''}`,
    `# station: ${window.WL_CONFIG?.deviceId || 'Station01'}; firmware: ${state.latest?.fw || '-'}`,
    `# exported: ${isoBkk(Date.now())}; log interval: ${c.log_s} s; sampling: 10 s`,
    `# window: ${isoBkk(w.x0)} to ${isoBkk(Math.min(w.x1, Date.now()))}`,
    `# coverage: ${cov.got}/${cov.expected} records`,
    `# ntc values already include the offset in effect at that time; the device applies a change within ~5 min`,
    ...(before || within.length ? [before, ...within].filter(Boolean).map(evLine) : ['# offset_change: none logged']),
    `# ntc offsets current: ${offs(c.offset)}`,
    `# channels: c0 leaf1 top, c1 leaf1 under, c2 above leaf1, c3/c4 leaf2 top/under, c5/c6 leaf3, c7/c8 leaf4`,
    `# units: temperature C, rh %, vpd kPa, lux lx, vbat V; value = mean of interval, max_* = maximum; empty = no data`,
    ['datetime', ...FIELD_KEYS, ...maxKeys.map(k => 'max_' + k), 'heat_min', 'n'].join(','),
  ];
  indexesIn(w, S).forEach(i => {
    if (S.count[i] == null) return;
    lines.push([isoBkk(S.t[i]), ...FIELD_KEYS.map(k => S.avg[k][i]), ...maxKeys.map(k => S.max[k][i]), S.heat[i], S.count[i]].map(v => v ?? '').join(','));
  });
  return lines.join('\n');
}
function downloadCsv() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + buildCsv()], { type: 'text/csv' }));
  const w = histWindow(), a0 = isoDate(w.x0), a1 = isoDate(w.x1 - DAY);
  a.download = `weather-leaf-${a0 === a1 ? a0 : a0 + '_' + a1}${DEMO ? '-demo' : ''}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ============================================================
   บันทึกอาการ: เก็บบน Firebase เห็นได้ทุกเครื่อง (โหมดจำลองเก็บในเบราว์เซอร์)
   รายการรวมการเปลี่ยนค่าชดเชยจาก cal_log ด้วย (ลบไม่ได้)
   ============================================================ */
function renderNotes() {
  if (!state.loaded) { $('notes').innerHTML = '<li class="muted">กำลังโหลด…</li>'; return; }
  const items = [
    ...state.notes.map(n => ({ ...n, kind: 'note' })),
    ...calEvents().map(e => ({ t: e.t, kind: 'cal', ...calText(e) })),
  ].sort((a, b) => b.t - a.t);
  $('notes').innerHTML = items.length ? items.map(n => {
    const when = `<a class="t" href="${dayHref(n.t)}" title="ดูกราฟของวันนั้น">${dateText(n.t)} ${hhmm(n.t)}</a>`;
    return n.kind === 'cal'
      ? `<li class="cal"><div>${when}<b>${esc(n.what)}</b>${n.changed.length ? `<small>${esc(n.changed.join(', '))}</small>` : ''}</div></li>`
      : `<li><div>${when}${esc(n.text)}</div><button data-del="${esc(n.id)}" aria-label="ลบบันทึก">✕</button></li>`;
  }).join('') : '<li class="muted">ยังไม่มีบันทึก เพิ่มจากแบบฟอร์มเมื่อเห็นอาการบนใบ</li>';
  const legacy = DEMO ? [] : loadJSON(LEGACY_NOTES, []);
  $('noteMigrate').hidden = !legacy.length;
  if (legacy.length) $('migrateText').textContent = `พบบันทึกเก่า ${legacy.length} รายการที่เก็บไว้ในเบราว์เซอร์นี้ ยังไม่อยู่บนคลาวด์ (อัปโหลดเฉพาะข้อความ ไม่รวมรูป)`;
}
async function addNote(t, text) {
  const id = newId();
  await Source.saveNote(id, { ts: Math.floor(t / 1000), text, created: Math.floor(Date.now() / 1000) });
  state.notes = [...state.notes, { id, t, text }];
  renderNotes(); renderCharts();
}
/* ย้ายบันทึกรุ่นเก่าขึ้นคลาวด์ คีย์คงที่ ลองซ้ำได้โดยไม่เกิดรายการซ้ำ เก็บสำเนาเดิมไว้ในเบราว์เซอร์ */
async function migrateNotes() {
  const legacy = loadJSON(LEGACY_NOTES, []), btn = $('btnMigrate');
  btn.disabled = true;
  $('migrateText').textContent = 'กำลังอัปโหลด…';
  try {
    for (const n of legacy) {
      const text = String(n?.text ?? '').trim();
      if (!text || !isFinite(n.t)) continue;
      await Source.saveNote('L' + n.id, { ts: Math.floor(n.t / 1000), text, created: Math.floor(Date.now() / 1000) });
    }
    localStorage.setItem(LEGACY_NOTES + '.migrated', localStorage.getItem(LEGACY_NOTES));
    localStorage.removeItem(LEGACY_NOTES);
    state.notes = await Source.notes();
  } catch (err) {
    alert(`อัปโหลดไม่ครบ: ${err.message}\nกดใหม่ได้ รายการที่ขึ้นแล้วจะไม่ซ้ำ`);
  }
  btn.disabled = false;
  renderNotes(); renderCharts();
}
const toLocalInput = ms => bkk(ms).toISOString().slice(0, 16);
const fromLocalInput = v => Date.parse(v + ':00+07:00');

/* ============================================================
   เมนูและปุ่ม
   ============================================================ */
const VIEWS = {
  now:      ['ตอนนี้', 'ใบทั้ง 4 และสภาพแวดล้อม'],
  history:  ['ย้อนหลัง', 'วิเคราะห์ข้อมูลตามช่วงเวลา'],
  notes:    ['บันทึก', 'อาการที่พบในสวน'],
  device:   ['อุปกรณ์', 'หัววัด การสอบเทียบ และวิธีวัด'],
  settings: ['ตั้งค่า', 'เกณฑ์ที่ใช้บนหน้าจอ'],
};
let curView = 'now';
function route() {
  RangePicker.close(false);   // ปฏิทินที่เปิดค้างอยู่ปิดเมื่อเปลี่ยนหน้า/ลิงก์
  const [id, q] = location.hash.slice(1).split('?');
  curView = VIEWS[id] ? id : 'now';
  if (curView === 'history') {
    if (q) applyHistParams(new URLSearchParams(q));
    history.replaceState(null, '', histHash());
  }
  if (curView === 'notes' && !$('nText').value) $('nDate').value = toLocalInput(Date.now());
  document.body.dataset.view = curView;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.dataset.view !== curView; });
  document.querySelectorAll('#nav a, #btnGear').forEach(a => {
    const on = a.dataset.v === curView || (a.id === 'btnGear' && curView === 'settings');
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  $('pageT').textContent = VIEWS[curView][0];
  $('pageS').textContent = VIEWS[curView][1];
  document.title = `${VIEWS[curView][0]} · Weather Leaf`;
  window.scrollTo(0, 0);
  if (state.loaded) { renderCharts(); if (window.Leaf3D) Leaf3D.redraw(); }
  if (curView === 'history') { renderHistory(); loadHistory(); }
}
function setTheme(t) { state.theme = t; document.documentElement.dataset.theme = t; localStorage.setItem('wl.theme', t); }
function setMode(m) {
  state.mode = m;
  $('leafCards').hidden = m !== 'cards';
  $('p3d').hidden = m !== '3d';
  if (m === '3d' && window.Leaf3D) Leaf3D.redraw();
}
function setTab(t) {
  state.tab = t;
  history.replaceState(null, '', histHash());
  renderHistory();
}

function segment(id, attr, onPick) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest(`button[data-${attr}]`); if (!b) return;
    $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', x === b));
    onPick(b.dataset[attr]);
  });
}

function init() {
  setTheme(state.theme);
  $('demoBar').hidden = !DEMO;
  if (DEMO) $('notesSub').textContent = 'โหมดจำลอง: เก็บในเบราว์เซอร์นี้ รวมการเปลี่ยนค่าชดเชย NTC กดวันที่เพื่อดูกราฟวันนั้น';
  $('demoTools').hidden = !DEMO;
  $('liveTools').hidden = DEMO;
  $('nDate').value = toLocalInput(Date.now());
  segment('modeSeg', 'm', setMode);
  segment('rangeSeg', 'r', v => setWindow(+v, state.end));
  const endDay = () => state.end ?? dayStart(Date.now());
  $('hPrev').onclick = () => setWindow(state.range, endDay() - state.range * DAY);
  $('hNext').onclick = () => setWindow(state.range, endDay() + state.range * DAY);
  $('hLatest').onclick = () => setWindow(state.range, null);
  RangePicker.init({
    limits: () => ({ min: state.firstMs != null ? dayStart(state.firstMs) : null, max: dayStart(Date.now()), maxDays: MAX_RANGE }),
    current: () => { const w = histWindow(); return { lo: w.x0, hi: w.x1 - DAY }; },
    onApply: (lo, hi) => setWindow(Math.round((hi - lo) / DAY) + 1, hi),
  });
  segment('tabSeg', 't', setTab);
  segment('surfaceSeg', 's', v => { state.surface = v; renderCharts(); });
  segment('statSeg', 'm', v => { state.stat = v; renderCharts(); });
  $('btnTheme').onclick = () => { setTheme(state.theme === 'dark' ? 'light' : 'dark'); renderCharts(); if (window.Leaf3D) Leaf3D.redraw(); };
  $('btnCsv').onclick = downloadCsv;
  $('btnLogout').onclick = () => { Firebase.signOut(); location.reload(); };
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('loginMsg').textContent = 'กำลังเข้าสู่ระบบ…';
    try {
      await Firebase.signIn($('email').value.trim(), $('password').value);
      location.reload();
    } catch (err) { $('loginMsg').textContent = 'เข้าสู่ระบบไม่ได้: ' + err.message; }
  });
  buildSettings();
  fillDeviceForm();
  renderMethods();
  Calib.init();
  Weather.init();
  $('setFields').addEventListener('input', e => {
    const k = e.target.dataset.k, v = parseFloat(e.target.value);
    if (!k || !isFinite(v)) return;
    state.settings[k] = v; saveJSON('wl.settings', state.settings); renderAll();
  });
  $('btnReset').onclick = () => { state.settings = {}; saveJSON('wl.settings', {}); buildSettings(); renderAll(); };
  $('devForm').addEventListener('input', () => { formDirty = true; });
  $('devForm').addEventListener('submit', saveDeviceForm);
  $('staleSel').onchange = e => { state.staleMin = +e.target.value; DemoSource.stale(state.staleMin); refresh(true); };
  $('noteForm').addEventListener('submit', async e => {
    e.preventDefault();
    const text = $('nText').value.trim(), t = fromLocalInput($('nDate').value), btn = $('nSave');
    if (!text || !isFinite(t)) return;
    btn.disabled = true;
    $('nMsg').textContent = 'กำลังบันทึก…';
    try {
      await addNote(t, text);
      $('nText').value = '';
      $('nDate').value = toLocalInput(Date.now());
      $('nMsg').textContent = DEMO ? 'บันทึกในโหมดจำลองแล้ว' : 'บันทึกแล้ว';
    } catch (err) {
      // สัญญาณในสวนหลุดบ่อย เก็บข้อความไว้ในช่องให้กดใหม่
      $('nMsg').textContent = `บันทึกไม่ได้: ${err.message} ข้อความยังอยู่ในช่อง ลองใหม่เมื่อมีสัญญาณ` + (err.status === 401 ? ' (ตรวจ database rules ส่วน notes)' : '');
    } finally {
      btn.disabled = false;
    }
  });
  $('notes').addEventListener('click', async e => {
    const btn = e.target.closest('button[data-del]'); if (!btn) return;
    if (!confirm('ลบบันทึกนี้? เครื่องอื่นจะไม่เห็นบันทึกนี้อีก')) return;
    btn.disabled = true;
    try {
      await Source.deleteNote(btn.dataset.del);
      state.notes = state.notes.filter(n => n.id !== btn.dataset.del);
      renderNotes(); renderCharts();
    } catch (err) {
      btn.disabled = false;
      alert('ลบไม่ได้: ' + err.message);
    }
  });
  $('btnMigrate').onclick = migrateNotes;
  window.addEventListener('hashchange', route);
  route();
  renderSkeleton();
  renderNotes();
  let raf, width = 0;
  new ResizeObserver(([entry]) => {
    if (Math.abs(entry.contentRect.width - width) < 1) return;
    width = entry.contentRect.width;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => state.loaded && renderCharts());
  }).observe(document.querySelector('main'));
  setInterval(() => state.loaded && renderHeader(), 15e3);
  /* ระหว่างสอบเทียบดึงต่อแม้สลับแท็บ เพื่อไม่ให้ขาดรอบ */
  setInterval(() => { if (!document.hidden || Calib.running()) refresh(false); }, DEMO ? 60e3 : 10e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
  refresh(true);
}
init();
