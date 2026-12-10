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

function loadJSON(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { alert('บันทึกไม่ได้ (พื้นที่เต็ม?)'); } }

const state = {
  range: 1, tab: 'heat', mode: 'cards', surface: 'top', stat: 'avg', staleMin: 0,
  settings: loadJSON('wl.settings', {}), notes: loadJSON('leafdash.notes', []),
  theme: localStorage.getItem('wl.theme') || 'light',
  latest: null, config: { ...DEVICE_DEFAULTS }, records: {}, S: toSeries({}, 600),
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
const fromMs = () => dayStart(Date.now() - dailyDays() * DAY);

async function refresh(full) {
  if (busy) { again = again || full; return; }
  busy = true;
  try {
    if (DEMO) {
      const d = demoData(Date.now(), state.staleMin);
      state.latest = d.latest;
      state.records = Object.fromEntries(Object.entries(d.records).filter(([k]) => k * 1000 >= fromMs()));
      state.config = { ...DEVICE_DEFAULTS, ...loadJSON('wl.demoConfig', {}) };
    } else {
      if (!Firebase.signedIn()) { showLogin(); return; }
      state.latest = await LiveSource.latest();
      Calib.onLatest(state.latest);
      if (full || Date.now() - lastFull > 60e3) {
        state.config = { ...DEVICE_DEFAULTS, ...(await LiveSource.config() || {}) };
        state.records = await LiveSource.records(fromMs());
        lastFull = Date.now();
      }
    }
    state.S = toSeries(state.records, state.config.log_s);
    state.error = ''; state.loaded = true;
    fillDeviceForm();
    renderAll();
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

async function saveDeviceConfig(body) {
  if (DEMO) saveJSON('wl.demoConfig', { ...loadJSON('wl.demoConfig', {}), ...body });
  else await LiveSource.saveConfig(body);
  state.config = { ...state.config, ...body };
  formDirty = false;
  fillDeviceForm();
  state.S = toSeries(state.records, state.config.log_s);
  renderAll();
}

async function saveDeviceForm(e) {
  e.preventDefault();
  const f = new FormData($('devForm')), body = {}, offset = {};
  DEVICE_FIELDS.forEach(([k]) => { body[k] = Number(f.get(k)); });
  NTC.forEach(k => { offset[k] = Number(f.get(k)); });
  if (NTC.some(k => offset[k] !== (state.config.offset?.[k] ?? 0))) {
    const now = Math.floor(Date.now() / 1000);
    Object.assign(body, { offset, offset_ts: now, cal: { ts: now, manual: true } });
  }
  const msg = $('devMsg');
  msg.textContent = 'กำลังบันทึก…';
  try {
    await saveDeviceConfig(body);
    msg.textContent = DEMO ? 'บันทึกในโหมดจำลองแล้ว (ไม่ได้ส่งไปที่อุปกรณ์)' : 'บันทึกแล้ว อุปกรณ์จะอ่านค่าภายใน 5 นาที';
  } catch (err) {
    msg.textContent = 'บันทึกไม่ได้: ' + err.message + ' (ตรวจ database rules)';
  }
}

/* ============================================================
   CSV: มีหัวกำกับที่มาของข้อมูล (บรรทัดขึ้นต้นด้วย #)
   ============================================================ */
function buildCsv() {
  const S = state.S, r = xRange(), cov = coverage(r), c = state.config;
  const maxKeys = FIELD_KEYS.filter(k => k !== 'rh' && k !== 'vbat');
  const lines = [
    `# Weather Leaf for Durian${DEMO ? ' -- SIMULATED DATA / ข้อมูลจำลอง' : ''}`,
    `# station: ${window.WL_CONFIG?.deviceId || 'tree01'}; firmware: ${state.latest?.fw || '-'}`,
    `# exported: ${isoBkk(Date.now())}; log interval: ${c.log_s} s; sampling: 10 s`,
    `# coverage: ${cov.got}/${cov.expected} records`,
    `# ntc offsets applied (current): ${NTC.map(k => `${k}=${c.offset?.[k] ?? 0}`).join(' ')}`,
    `# ntc calibration: ${c.cal?.ts ? `${isoBkk(c.cal.ts * 1000)}${c.cal.manual ? ' (manual edit)' : `, water ${c.cal.water} C, n=${c.cal.n}`}` : 'none'}`,
    `# channels: c0 leaf1 top, c1 leaf1 under, c2 above leaf1, c3/c4 leaf2 top/under, c5/c6 leaf3, c7/c8 leaf4`,
    `# units: temperature C, rh %, vpd kPa, lux lx, vbat V; value = mean of interval, max_* = maximum; empty = no data`,
    ['datetime', ...FIELD_KEYS, ...maxKeys.map(k => 'max_' + k), 'heat_min', 'n'].join(','),
  ];
  indexesIn(r).forEach(i => {
    if (S.count[i] == null) return;
    lines.push([isoBkk(S.t[i]), ...FIELD_KEYS.map(k => S.avg[k][i]), ...maxKeys.map(k => S.max[k][i]), S.heat[i], S.count[i]].map(v => v ?? '').join(','));
  });
  return lines.join('\n');
}
function downloadCsv() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + buildCsv()], { type: 'text/csv' }));
  a.download = `weather-leaf-${state.range}d-${isoBkk(Date.now()).slice(0, 10)}${DEMO ? '-demo' : ''}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ============================================================
   บันทึกอาการ
   ============================================================ */
function renderNotes() {
  const list = [...state.notes].sort((a, b) => b.t - a.t);
  $('notes').innerHTML = list.length ? list.map(n => `<li>${n.img ? `<img src="${esc(n.img)}" alt="รูปใบ">` : ''}
    <div><div class="t">${dmon(n.t)} ${hhmm(n.t)}</div>${esc(n.text)}</div>
    <button data-del="${n.id}" aria-label="ลบบันทึก">✕</button></li>`).join('') : '<li class="muted">ยังไม่มีบันทึก เพิ่มจากแบบฟอร์มเมื่อเห็นอาการบนใบ</li>';
}
function addNote(t, text, img = null) {
  state.notes.push({ id: Date.now(), t, text, img });
  saveJSON('leafdash.notes', state.notes);
  renderNotes();
}
function resizeImage(file) {
  return new Promise(res => {
    const img = new Image(), fr = new FileReader();
    fr.onload = () => {
      img.onload = () => {
        const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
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
  const id = location.hash.slice(1).split('?')[0];
  curView = VIEWS[id] ? id : 'now';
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
  document.querySelectorAll('.tabpane').forEach(p => { p.hidden = p.dataset.pane !== t; });
  renderCharts();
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
  $('demoTools').hidden = !DEMO;
  $('liveTools').hidden = DEMO;
  $('nDate').value = toLocalInput(Date.now());
  segment('modeSeg', 'm', setMode);
  segment('rangeSeg', 'r', v => { state.range = +v; renderCharts(); refresh(true); });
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
  $('staleSel').onchange = e => { state.staleMin = +e.target.value; refresh(true); };
  $('noteForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = $('nImg').files[0];
    addNote(fromLocalInput($('nDate').value), $('nText').value.trim(), f ? await resizeImage(f) : null);
    $('nText').value = ''; $('nImg').value = '';
  });
  $('notes').addEventListener('click', e => {
    const id = e.target.dataset.del; if (!id) return;
    state.notes = state.notes.filter(x => String(x.id) !== id);
    saveJSON('leafdash.notes', state.notes); renderNotes();
  });
  window.addEventListener('hashchange', route);
  route();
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
