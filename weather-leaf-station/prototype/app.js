(() => {
'use strict';

/* ============================================================
   ค่าคงที่และตัวช่วยเวลา (Asia/Bangkok = UTC+7)
   ============================================================ */
const OFF = 7 * 3600e3, STEP = 5 * 60e3, DAY = 864e5, HOUR = 3600e3;
const MON = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
const pad = n => String(n).padStart(2, '0');
const bkk = ms => new Date(ms + OFF);
const hhmm = ms => { const d = bkk(ms); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
const dmon = ms => { const d = bkk(ms); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
const hourOf = ms => ((ms + OFF) % DAY) / HOUR;
const dayStart = ms => Math.floor((ms + OFF) / DAY) * DAY - OFF;
const isoBkk = ms => bkk(ms).toISOString().slice(0, 19) + '+07:00';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const DEFAULTS = {
  siWarn: 0.3, siCrit: 0.5,
  leafWatch: 42, leafRisk: 45, leafSevere: 47,
  soilWarn: 35, soilCrit: 25,
  dTupper: 10, dUL: 1.5,
};
const FIELDS = [
  ['ความเครียดน้ำ (SI)', [
    ['siWarn', 'SI เริ่มเตือน', '', 0.01],
    ['siCrit', 'SI วิกฤต', '', 0.01],
    ['dTupper', 'dT_upper (ใบแห้งร้อนกว่าอากาศ)', '°C', 0.1, 'จากช่วงเก็บค่าฐาน (ทาวาสลีนสองด้าน)'],
  ]],
  ['อุณหภูมิผิวใบ', [
    ['leafWatch', 'เฝ้าระวัง', '°C', 0.5],
    ['leafRisk', 'เสี่ยงไหม้', '°C', 0.5],
    ['leafSevere', 'รุนแรง', '°C', 0.5],
    ['dUL', 'ส่วนต่างบนใบ − ใต้ใบ', '°C', 0.1, 'ต้องตรวจสอบกับใบจริง'],
  ]],
  ['ความชื้นดิน', [
    ['soilWarn', 'เส้นเตือน', '%', 1],
    ['soilCrit', 'เส้นวิกฤต', '%', 1],
  ]],
];

/* ============================================================
   ชั้นข้อมูล (DataSource) — สลับเป็น Google Sheets / ThingSpeak /
   ฐานข้อมูลภายหลังได้ โดยคืนรูปแบบเดียวกัน (ดู generateMock)
   ============================================================ */
function hash(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const vpdOf = (ta, rh) => 0.6108 * Math.exp(17.27 * ta / (ta + 237.3)) * (1 - rh / 100);
const r1 = x => Math.round(x * 10) / 10;

function generateMock(nowMs, staleMin) {
  const end = Math.floor((nowMs - staleMin * 60e3) / STEP) * STEP;
  const start = dayStart(end) - 30 * DAY;
  const n = Math.round((end - start) / STEP) + 1;
  const D = { n, t: new Array(n), t_air: [], rh: [], vpd: [], t_soil: [], soil: [], lux: [],
              c: Array.from({ length: 12 }, () => new Array(n)) };
  const endDn = Math.floor((end + OFF) / DAY);
  const cache = {};
  const dp = dn => cache[dn] || (cache[dn] = {
    rain: hash(dn, 1) < 0.18,
    cloud: 0.62 + 0.38 * hash(dn, 2),
    tmax: 32.5 + 4.5 * hash(dn, 3),
    tmin: 24 + 2 * hash(dn, 4),
    odd: hash(dn, 5) < 0.1,
    irrig: dn % 7 === 3,
  });
  let soil = 45;
  for (let i = 0; i < n; i++) {
    const t = start + i * STEP, h = hourOf(t), dn = Math.floor((t + OFF) / DAY), p = dp(dn);
    const nz = k => (hash(i, k) + hash(i, k + 31) - 1);            // -1..1
    const ta = p.tmin + (p.tmax - (p.rain ? 3.5 : 0) - p.tmin) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (h - 14.5) / 24)) + nz(1) * 0.25;
    const sun = (h > 6.3 && h < 17.9) ? Math.sin(Math.PI * (h - 6.3) / 11.6) : 0;
    const cl = p.rain ? 0.3 * (0.7 + 0.6 * hash(i, 7)) : p.cloud * (0.86 + 0.28 * hash(i, 7));
    const lux = Math.round(Math.pow(sun, 1.2) * 95000 * cl);
    const rh = Math.min(99.5, Math.max(35, 98 - (ta - 24) * 4 + (p.rain ? 12 : 0) + nz(2) * 2));
    // ดิน: แห้งลงเรื่อย ๆ, รดน้ำทุก 7 วัน, ฝนช่วงบ่าย
    soil -= 2.3 / 288;
    if (p.irrig && h >= 6 && h < 7) soil += 2;
    if (p.rain && h >= 14 && h < 17) soil += 0.45;
    soil = Math.min(60, Math.max(5, soil));
    const tsoil = 26 + 1.8 * Math.cos(2 * Math.PI * (h - 16) / 24) + nz(3) * 0.05;
    // ใบ
    const s = Math.min(1.6, lux / 60000);
    const k = Math.min(1, s * 3);
    const refU = ta + 6 * s - 1.5 * k - 0.3 * (1 - k);
    const siTrue = Math.min(0.9, Math.max(0, 0.06 + Math.max(0, 42 - soil) * 0.022 + (p.odd ? 0.3 : 0)));
    const denom = DEFAULTS.dTupper + ta - refU;
    const testU = refU + siTrue * denom * Math.min(1, s * 2.5);
    const up = u => u + DEFAULTS.dUL + 0.4 * s;
    const v = [
      up(testU + 0.15) + nz(10) * 0.2, testU + 0.15 + nz(11) * 0.15, ta + 0.4 * s + nz(12) * 0.2,
      up(testU - 0.15) + nz(13) * 0.2, testU - 0.15 + nz(14) * 0.15, ta + 0.4 * s + nz(15) * 0.2,
      up(refU + 0.1) + nz(16) * 0.2,   refU + 0.1 + nz(17) * 0.15,   ta + 0.4 * s + nz(18) * 0.2,
      up(refU - 0.1) + nz(19) * 0.2,   refU - 0.1 + nz(20) * 0.15,   ta + 0.4 * s + nz(21) * 0.2,
    ].map(r1);
    // ความผิดปกติจำลอง
    for (let c = 0; c < 12; c++) if (hash(i, 50 + c) < 0.004) v[c] = null;     // หลุดชั่วคราว
    if (dn === endDn - 2 && h >= 14 && h < 18) v[10] = null;                    // c10 หลุดเป็นช่วง
    if (i >= n - 9) v[7] = null;                                                // c7 หลุดตอนนี้
    if (i >= n - 36) v[4] = 99.9;                                               // c4 ค่าค้างผิดปกติ
    D.t[i] = t; D.t_air.push(r1(ta)); D.rh.push(r1(rh)); D.vpd.push(Math.round(vpdOf(ta, rh) * 100) / 100);
    D.t_soil.push(r1(tsoil)); D.soil.push(r1(soil + nz(4) * 0.1)); D.lux.push(lux);
    for (let c = 0; c < 12; c++) D.c[c][i] = v[c];
  }
  return D;
}

const DataSource = {
  async load({ staleMin }) { return generateMock(Date.now(), staleMin); },
};

/* ============================================================
   คำนวณค่าอนุพันธ์ (SI, ผิวใบ, heat_min) — ขึ้นกับการตั้งค่า
   ============================================================ */
const clean = v => (v == null || v < 5 || v > 70) ? null : v;
const mean2 = (a, b) => { a = clean(a); b = clean(b); return a != null && b != null ? (a + b) / 2 : (a != null ? a : b); };

function derive(D, S) {
  const n = D.n, V = { upT: new Array(n), upR: new Array(n), hot: new Array(n), si: new Array(n), heat: new Array(n) };
  let prevDay = -1, acc = 0;
  for (let i = 0; i < n; i++) {
    const tt = mean2(D.c[1][i], D.c[4][i]), tr = mean2(D.c[7][i], D.c[10][i]);
    const upT = tt == null ? null : tt + S.dUL, upR = tr == null ? null : tr + S.dUL;
    V.upT[i] = upT; V.upR[i] = upR;
    V.hot[i] = upT == null ? upR : upR == null ? upT : Math.max(upT, upR);
    const h = hourOf(D.t[i]), ta = D.t_air[i];
    let si = null;
    if (h >= 11 && h < 14 && D.lux[i] >= 40000 && D.rh[i] <= 95 && tt != null && tr != null && ta != null) {
      const den = (ta + S.dTupper) - tr;
      if (den > 0.5) si = (tt - tr) / den;
    }
    V.si[i] = si;
    const dn = Math.floor((D.t[i] + OFF) / DAY);
    if (dn !== prevDay) { acc = 0; prevDay = dn; }
    if (V.hot[i] != null && V.hot[i] >= S.leafRisk) acc += 5;
    V.heat[i] = acc;
  }
  return V;
}

/* ============================================================
   สถานะ
   ============================================================ */
const state = {
  range: 1, settings: loadJSON('leafdash.settings', {}), notes: loadJSON('leafdash.notes', []),
  theme: localStorage.getItem('leafdash.theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  staleMin: 0, D: null, V: null,
};
function loadJSON(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { alert('บันทึกไม่ได้ (พื้นที่เต็ม?)'); } }
const S = () => ({ ...DEFAULTS, ...state.settings });

/* ============================================================
   ตัวช่วยข้อมูล
   ============================================================ */
const $ = id => document.getElementById(id);
const lastIdx = (arr, from, maxBack) => {
  for (let i = from, k = 0; i >= 0 && k <= maxBack; i--, k++) if (arr[i] != null) return i;
  return -1;
};
const fmt = (v, d = 1) => v == null ? '—' : Number(v).toFixed(d);

function trendOf(arr, i, eps, d, unit = '') {
  const j = i - 12;
  if (i < 0 || j < 0 || arr[i] == null || arr[j] == null) return { a: '→', t: 'ยังไม่มีข้อมูลเทียบ' };
  const df = arr[i] - arr[j];
  const a = df > eps ? '↗' : df < -eps ? '↘' : '→';
  return { a, t: `${df > 0 ? '+' : ''}${df.toFixed(d)}${unit} ใน 1 ชม.` };
}
function rangeIdx() {
  const { D } = state, n = D.n, endT = D.t[n - 1], days = state.range;
  let x0, x1;
  if (days === 1) { x0 = dayStart(endT); x1 = x0 + DAY; }
  else { x1 = endT; x0 = endT - days * DAY; }
  let a = Math.max(0, n - 1 - Math.ceil((endT - x0) / STEP));
  if (days === 1) a = Math.max(0, n - 1 - Math.round((endT - dayStart(endT)) / STEP));
  return { a, b: n - 1, x0, x1 };
}
function bucketize(r, arrays, maxPts = 480) {
  const len = r.b - r.a + 1, step = Math.max(1, Math.ceil(len / maxPts));
  const out = { t: [] };
  for (const k in arrays) out[k] = [];
  for (let s = r.a; s <= r.b; s += step) {
    out.t.push(state.D.t[s]);
    const e = Math.min(r.b, s + step - 1);
    for (const k in arrays) {
      let sum = 0, c = 0;
      for (let i = s; i <= e; i++) { const v = arrays[k][i]; if (v != null) { sum += v; c++; } }
      out[k].push(c ? sum / c : null);
    }
  }
  return out;
}

/* ============================================================
   กราฟ SVG (เขียนเอง ไม่พึ่งไลบรารี)
   ============================================================ */
function niceTicks(min, max, n = 4) {
  const span = max - min || 1, raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p, out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}
function xTicks(x0, x1, iw) {
  const span = x1 - x0, want = Math.max(2, Math.floor(iw / 70));
  const cand = [1, 2, 3, 6, 12, 24, 48, 96, 168].map(h => h * HOUR);
  const step = cand.find(c => span / c <= want) || cand[cand.length - 1];
  const out = [];
  for (let t = Math.ceil((x0 + OFF) / step) * step - OFF; t <= x1 + 1; t += step) {
    out.push({ t, label: step < DAY ? (hourOf(t) === 0 ? dmon(t) : hhmm(t)) : dmon(t) });
  }
  return out;
}
const padDomain = (lo, hi, minSpan = 1) => {
  if (!isFinite(lo) || !isFinite(hi)) return { min: 0, max: 1 };
  if (hi - lo < minSpan) { const m = (hi + lo) / 2; lo = m - minSpan / 2; hi = m + minSpan / 2; }
  const p = (hi - lo) * 0.08; return { min: lo - p, max: hi + p };
};
const extent = (...arrs) => {
  let lo = Infinity, hi = -Infinity;
  arrs.forEach(a => a.forEach(v => { if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; } }));
  return [lo, hi];
};

function drawChart(host, o) {
  if (!host.clientWidth) return;               // อยู่ในหน้าที่ซ่อนอยู่ — วาดตอนเปิดหน้านั้น
  const W =Math.max(280, host.clientWidth), H = o.height;
  const hasR = !!o.axes.r;
  const m = { l: 50, r: hasR ? 50 : 16, t: 22, b: 28 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const X = t => m.l + (t - o.x0) / (o.x1 - o.x0) * iw;
  const mkY = ax => v => m.t + ih - (v - ax.min) / (ax.max - ax.min) * ih;
  const YL = mkY(o.axes.l), YR = hasR ? mkY(o.axes.r) : null;
  const id = host.id;
  let s = `<defs><clipPath id="cp-${id}"><rect x="${m.l}" y="${m.t - 4}" width="${iw}" height="${ih + 8}"/></clipPath></defs>`;

  (o.bands || []).forEach(b => {
    const a = Math.max(X(b[0]), m.l), z = Math.min(X(b[1]), m.l + iw);
    if (z > a) s += `<rect class="band" x="${a.toFixed(1)}" y="${m.t}" width="${(z - a).toFixed(1)}" height="${ih}"/>`;
  });
  niceTicks(o.axes.l.min, o.axes.l.max).forEach(v => {
    const y = YL(v).toFixed(1);
    s += `<line class="grid-l" x1="${m.l}" x2="${m.l + iw}" y1="${y}" y2="${y}"/><text class="tick" x="${m.l - 7}" y="${(+y + 4).toFixed(1)}" text-anchor="end">${o.axes.l.tick ? o.axes.l.tick(v) : v}</text>`;
  });
  s += `<text class="unit" x="${m.l - 7}" y="12" text-anchor="end">${o.axes.l.unit}</text>`;
  if (hasR) {
    niceTicks(o.axes.r.min, o.axes.r.max).forEach(v => {
      s += `<text class="tick" x="${m.l + iw + 7}" y="${(YR(v) + 4).toFixed(1)}">${o.axes.r.tick ? o.axes.r.tick(v) : v}</text>`;
    });
    s += `<text class="unit" x="${m.l + iw + 7}" y="12">${o.axes.r.unit}</text>`;
  }
  xTicks(o.x0, o.x1, iw).forEach(tk => {
    const x = X(tk.t);
    if (x < m.l - 1 || x > m.l + iw + 1) return;
    s += `<text class="tick" x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle">${tk.label}</text>`;
  });
  (o.lines || []).forEach(l => {
    const y = YL(l.y);
    if (y < m.t || y > m.t + ih) return;
    s += `<line class="th" x1="${m.l}" x2="${m.l + iw}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" style="stroke:${l.color}"/>` +
         `<text class="thl" x="${m.l + 6}" y="${(y - 5).toFixed(1)}" style="fill:${l.color}">${l.label}</text>`;
  });

  // เส้นข้อมูล
  const T = o.times;
  let body = '';
  o.series.forEach(sr => {
    const Y = sr.axis === 'r' ? YR : YL, segs = [];
    let cur = null;
    for (let i = 0; i < T.length; i++) {
      const v = sr.v[i];
      if (v == null) { cur = null; continue; }
      if (!cur) { cur = []; segs.push(cur); }
      cur.push([X(T[i]), Y(v)]);
    }
    const base = m.t + ih;
    if (sr.area) {
      segs.forEach(sg => { if (sg.length > 1) body += `<path class="ar" style="fill:${sr.color}" d="M${sg[0][0].toFixed(1)} ${base}${sg.map(p => 'L' + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('')}L${sg[sg.length - 1][0].toFixed(1)} ${base}Z"/>`; });
    }
    const d = segs.map(sg => 'M' + sg.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + (sg.length === 1 ? 'l.01 0' : '')).join('');
    body += `<path class="ln" style="stroke:${sr.color};stroke-width:${sr.w || 2};${sr.dash ? 'stroke-dasharray:' + sr.dash : ''}" d="${d}"/>`;
  });
  s += `<g clip-path="url(#cp-${id})">${body}</g>`;

  (o.markers || []).forEach(mk => {
    if (mk.t < o.x0 || mk.t > o.x1) return;
    const x = X(mk.t).toFixed(1);
    s += `<g class="mk"><line x1="${x}" x2="${x}" y1="${m.t + 6}" y2="${m.t + ih}"/><path d="M${x - 6} ${m.t - 8}h12l-6 12z"/><title>${esc(mk.text)}</title></g>`;
  });
  s += `<line class="xh" id="xh-${id}" y1="${m.t}" y2="${m.t + ih}" style="display:none"/>`;
  o.series.forEach((sr, k) => { s += `<circle class="pt" id="pt-${id}-${k}" r="4.5" style="fill:${sr.color};display:none"/>`; });
  s += `<rect id="ov-${id}" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/>`;

  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.aria || '')}">${s}</svg><div class="tip" id="tip-${id}" hidden></div>`;

  // hover / touch
  const ov = $(`ov-${id}`), tip = $(`tip-${id}`), xh = $(`xh-${id}`);
  const hide = () => { tip.hidden = true; xh.style.display = 'none'; o.series.forEach((_, k) => $(`pt-${id}-${k}`).style.display = 'none'); };
  ov.addEventListener('pointerleave', hide);
  ov.addEventListener('pointermove', e => {
    const x = e.clientX - ov.getBoundingClientRect().left + m.l;
    const t = o.x0 + (x - m.l) / iw * (o.x1 - o.x0);
    let lo = 0, hi = T.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (T[mid] < t) lo = mid + 1; else hi = mid; }
    let i = lo; if (i > 0 && Math.abs(T[i - 1] - t) < Math.abs(T[i] - t)) i--;
    if (!T.length || Math.abs(T[i] - t) > (o.x1 - o.x0) / iw * 24 + STEP * 6) return hide();
    const cx = X(T[i]);
    xh.setAttribute('x1', cx); xh.setAttribute('x2', cx); xh.style.display = '';
    let rows = '';
    o.series.forEach((sr, k) => {
      const pt = $(`pt-${id}-${k}`), v = sr.v[i];
      if (v == null) { pt.style.display = 'none'; rows += `<div><span><i style="background:${sr.color}"></i>${sr.name}</span><span class="muted">ไม่มีข้อมูล</span></div>`; return; }
      pt.setAttribute('cx', cx); pt.setAttribute('cy', (sr.axis === 'r' ? YR : YL)(v)); pt.style.display = '';
      rows += `<div><span><i style="background:${sr.color}"></i>${sr.name}</span><b>${sr.fmt(v)}</b></div>`;
    });
    tip.innerHTML = `<b>${dmon(T[i])} ${hhmm(T[i])}</b>${rows}`;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = (cx + 14 + tw > W ? cx - 14 - tw : cx + 14) + 'px';
  });
}

/* ============================================================
   วาดหน้าจอ
   ============================================================ */
function ageMin() { return (Date.now() - state.D.t[state.D.n - 1]) / 60000; }

function renderHeader() {
  const a = ageMin(), last = state.D.t[state.D.n - 1];
  const cls = a <= 10 ? 'ok' : a <= 30 ? 'warn' : 'bad';
  $('devDot').className = 'dot ' + cls;
  $('devText').textContent = cls === 'ok' ? 'อุปกรณ์ปกติ' : cls === 'warn' ? 'ข้อมูลช้ากว่าปกติ' : 'อุปกรณ์หลุด';
  const ago = a < 1 ? 'เมื่อสักครู่' : a < 90 ? `${Math.round(a)} นาทีที่แล้ว` : `${Math.round(a / 60)} ชม. ที่แล้ว`;
  $('devSub').textContent = `ข้อมูลล่าสุด ${hhmm(last)} น. · ${ago}`;
  $('banner').hidden = a <= 30;
  $('bannerAge').textContent = Math.round(a);
  $('cards').classList.toggle('stale', a > 30);
}

function chip(cls, text) { return `<span class="chip ${cls}"><i></i>${text}</span>`; }
function card(label, val, unit, chipHtml, trend, note, hint) {
  const lv = (chipHtml.match(/chip (\w+)/) || [])[1] || 'mute';
  return `<article class="card" data-s="${lv}"><div class="card-h"><span class="card-l">${label}</span>${chipHtml}</div>
    <div class="card-v"><b>${val}</b><small>${unit}</small></div>
    <div class="card-f"><span class="trend"><span aria-hidden="true">${trend.a}</span> ${trend.t}</span><span>${note}</span></div>
    ${hint ? `<div class="hint">${hint}</div>` : ''}</article>`;
}

function renderCards() {
  const { D, V } = state, st = S(), n = D.n, li = n - 1;
  const todayT = dayStart(D.t[li]);

  // 1) SI
  let j = -1;
  for (let i = li; i >= Math.max(0, li - 288 * 30); i--) if (V.si[i] != null) { j = i; break; }
  let siV = null;
  if (j >= 0) { let sum = 0, c = 0; for (let k = j; k > j - 3 && k >= 0; k--) if (V.si[k] != null) { sum += V.si[k]; c++; } siV = sum / c; }
  const siNow = V.si[li] != null;
  const siChip = siV == null ? chip('mute', 'ไม่คำนวณ') : siV < st.siWarn ? chip('ok', 'ปกติ') : siV <= st.siCrit ? chip('warn', 'ปานกลาง') : chip('bad', 'เครียด');
  const soilIdx = lastIdx(D.soil, li, 6), soilV = soilIdx >= 0 ? D.soil[soilIdx] : null;
  const siNote = siV == null ? 'ยังไม่มีช่วงที่คำนวณได้' :
    siNow ? 'กำลังคำนวณ (11:00–14:00)' : `ตอนนี้ไม่คำนวณ · ค่าล่าสุด ${dayStart(D.t[j]) === todayT ? 'วันนี้' : dmon(D.t[j])} ${hhmm(D.t[j])}`;
  const siHint = siV != null && siV >= st.siWarn && soilV != null && soilV >= st.soilWarn ? 'SI สูงแต่ดินยังชื้น — ตรวจราก โรค หรือน้ำขัง' : '';
  const c1 = card('ความเครียดน้ำ (SI)', siV == null ? '—' : siV.toFixed(2), '', siChip, trendOf(V.si, j, 0.03, 2), siNote, siHint);

  // 2) ผิวใบ
  const hi = lastIdx(V.hot, li, 6), hv = hi >= 0 ? V.hot[hi] : null;
  const hChip = hv == null ? chip('mute', 'ไม่มีข้อมูล') : hv >= st.leafSevere ? chip('bad', 'รุนแรง') : hv >= st.leafRisk ? chip('bad', 'เสี่ยงไหม้') : hv >= st.leafWatch ? chip('warn', 'เฝ้าระวัง') : chip('ok', 'ปกติ');
  const hm = V.heat[li];
  const c2 = card('ผิวใบสูงสุดตอนนี้', fmt(hv), '°C', hChip, trendOf(V.hot, hi, 0.5, 1, '°'), `วันนี้เกิน ${st.leafRisk}°C สะสม <b>${hm}</b> นาที`);

  // 3) ดิน
  const sChip = soilV == null ? chip('mute', 'ไม่มีข้อมูล') : soilV < st.soilCrit ? chip('bad', 'แห้ง') : soilV < st.soilWarn ? chip('warn', 'ใกล้แห้ง') : chip('ok', 'ปกติ');
  const ti = lastIdx(D.t_soil, li, 6);
  const c3 = card('ความชื้นดิน', fmt(soilV, 0), '%', sChip, trendOf(D.soil, soilIdx, 1, 0, '%'), `อุณหภูมิดิน ${fmt(ti >= 0 ? D.t_soil[ti] : null)}°C`);

  // 4) VPD
  const vi = lastIdx(D.vpd, li, 6), ai = lastIdx(D.t_air, li, 6), ri = lastIdx(D.rh, li, 6);
  const c4 = card('VPD', fmt(vi >= 0 ? D.vpd[vi] : null, 2), 'kPa', chip('mute', 'ไม่มีเกณฑ์'), trendOf(D.vpd, vi, 0.1, 2),
    `อากาศ ${fmt(ai >= 0 ? D.t_air[ai] : null)}°C · RH ${fmt(ri >= 0 ? D.rh[ri] : null, 0)}%`);

  state.snap = { siV, hv, hm, soilV, age: ageMin(), probeBad: 0 };
  $('cards').innerHTML = c1 + c2 + c3 + c4;
}

const legendItem = (color, name, kind = '') => `<span style="color:${color}"><em class="${kind}"></em><span style="color:var(--muted)">${name}</span></span>`;

function renderCharts() {
  const { D, V } = state, st = S(), r = rangeIdx();
  const B = bucketize(r, { upT: V.upT, upR: V.upR, air: D.t_air, si: V.si, soil: D.soil, tsoil: D.t_soil, rh: D.rh, vpd: D.vpd, lux: D.lux });
  const days = state.range, label = days === 1 ? 'วันนี้' : `${days} วันล่าสุด`;
  const accent = 'var(--accent)', ref = 'var(--ref)', air = 'var(--air)', ink = 'var(--ink2)';
  const f1 = v => v.toFixed(1) + '°C';

  // สรุปหัวกราฟหลัก
  let dsum = 0, dc = 0;
  for (let i = r.a; i <= r.b; i++) if (V.upT[i] != null && V.upR[i] != null && D.lux[i] > 20000) { dsum += V.upT[i] - V.upR[i]; dc++; }
  const diff = dc ? dsum / dc : null;
  $('tMain').textContent = diff == null ? 'อุณหภูมิใบเทียบอากาศ' :
    Math.abs(diff) < 0.3 ? 'ใบต้นทดสอบร้อนใกล้เคียงต้นอ้างอิงช่วงแดดจัด' :
    `ใบต้นทดสอบ${diff > 0 ? 'ร้อน' : 'เย็น'}กว่าต้นอ้างอิงเฉลี่ย ${Math.abs(diff).toFixed(1)}°C ช่วงแดดจัด`;
  const peak = Math.max(...V.hot.slice(r.a, r.b + 1).filter(v => v != null));
  $('sMain').textContent = `${label} · ผิวใบสูงสุด ${isFinite(peak) ? peak.toFixed(1) + '°C' : '—'} (ประเมินจากใต้ใบ + ${st.dUL}°C)`;
  $('lMain').innerHTML = legendItem(accent, 'ใบต้นทดสอบ') + legendItem(ref, 'ใบต้นอ้างอิง') + legendItem(air, 'อากาศ') + (state.notes.length ? '<span style="color:#c2410c">▼ <span style="color:var(--muted)">บันทึกอาการ</span></span>' : '');
  const [lo, hi] = extent(B.upT, B.upR, B.air);
  const mainAx = { min: Math.floor(Math.min(lo, st.leafWatch) - 1), max: Math.ceil(Math.max(hi, st.leafSevere) + 1.5), unit: '°C' };
  drawChart($('chMain'), {
    height: 320, x0: r.x0, x1: r.x1, times: B.t, aria: 'กราฟอุณหภูมิใบต้นทดสอบ ต้นอ้างอิง และอากาศ',
    axes: { l: mainAx },
    lines: [
      { y: st.leafWatch, label: `${st.leafWatch}°C เฝ้าระวัง`, color: 'var(--th1)' },
      { y: st.leafRisk, label: `${st.leafRisk}°C เสี่ยงไหม้`, color: 'var(--th2)' },
      { y: st.leafSevere, label: `${st.leafSevere}°C รุนแรง`, color: 'var(--th3)' },
    ],
    series: [
      { name: 'อากาศ', color: air, v: B.air, fmt: f1, w: 1.8 },
      { name: 'ใบต้นอ้างอิง', color: ref, v: B.upR, fmt: f1 },
      { name: 'ใบต้นทดสอบ', color: accent, v: B.upT, fmt: f1, w: 2.4 },
    ],
    markers: state.notes.map(nt => ({ t: nt.t, text: `${dmon(nt.t)} ${hhmm(nt.t)} — ${nt.text}` })),
  });

  // SI
  const siVals = []; for (let i = r.a; i <= r.b; i++) if (V.si[i] != null) siVals.push(V.si[i]);
  const siMax = siVals.length ? Math.max(...siVals) : null;
  $('tSi').textContent = siVals.length ? `SI สูงสุดในช่วงนี้ ${siMax.toFixed(2)}${siMax > st.siCrit ? ' — เกินเส้นวิกฤต' : siMax >= st.siWarn ? ' — เกินเส้นเตือน' : ' — ต่ำกว่าเส้นเตือน'}` : 'SI ยังไม่มีช่วงที่คำนวณได้';
  $('sSi').textContent = 'คำนวณเฉพาะ 11:00–14:00, lux ≥ 40,000, RH ≤ 95% (แถบสีฟ้า = ช่วงคำนวณ)';
  $('lSi').innerHTML = legendItem(accent, 'SI ต้นทดสอบ');
  const bands = []; for (let d = dayStart(r.x0); d < r.x1; d += DAY) bands.push([d + 11 * HOUR, d + 14 * HOUR]);
  const siX0 = days === 1 ? r.x0 + 9 * HOUR : r.x0, siX1 = days === 1 ? r.x0 + 16 * HOUR : r.x1;
  drawChart($('chSi'), {
    height: 230, x0: siX0, x1: siX1, times: B.t, aria: 'กราฟ SI', bands,
    axes: { l: { min: 0, max: Math.max(0.8, Math.ceil(((siMax || 0) + 0.1) * 10) / 10), unit: 'SI', tick: v => v.toFixed(1) } },
    lines: [{ y: st.siWarn, label: `${st.siWarn} เตือน`, color: 'var(--th1)' }, { y: st.siCrit, label: `${st.siCrit} วิกฤต`, color: 'var(--th2)' }],
    series: [{ name: 'SI', color: accent, v: B.si, fmt: v => v.toFixed(2), w: 2.2 }],
  });

  // ดิน
  const si = lastIdx(D.soil, D.n - 1, 6);
  const sv = si >= 0 ? D.soil[si] : null;
  $('tSoil').textContent = sv == null ? 'ความชื้นดิน' : `ดินชื้น ${sv.toFixed(0)}% — ${sv < st.soilCrit ? 'ต่ำกว่าเส้นวิกฤต' : sv < st.soilWarn ? 'ต่ำกว่าเส้นเตือน' : 'อยู่ในเกณฑ์ปกติ'}`;
  $('sSoil').textContent = label;
  $('lSoil').innerHTML = legendItem(ink, 'ความชื้นดิน (ซ้าย)') + legendItem(air, 'อุณหภูมิดิน (ขวา)', 'dash');
  const [tl, th] = extent(B.tsoil);
  drawChart($('chSoil'), {
    height: 230, x0: r.x0, x1: r.x1, times: B.t, aria: 'กราฟความชื้นดินและอุณหภูมิดิน',
    axes: { l: { min: 0, max: 70, unit: '%' }, r: { ...padDomain(tl, th, 4), unit: '°C', tick: v => v.toFixed(0) } },
    lines: [{ y: st.soilWarn, label: `${st.soilWarn}% เตือน`, color: 'var(--th1)' }, { y: st.soilCrit, label: `${st.soilCrit}% วิกฤต`, color: 'var(--th2)' }],
    series: [
      { name: 'อุณหภูมิดิน', color: air, v: B.tsoil, fmt: f1, axis: 'r', dash: '5 4', w: 1.8 },
      { name: 'ความชื้นดิน', color: ink, v: B.soil, fmt: v => v.toFixed(1) + '%', area: true, w: 2.2 },
    ],
  });

  // RH + VPD
  const vmax = Math.max(...B.vpd.filter(v => v != null));
  $('tAir').textContent = isFinite(vmax) ? `VPD สูงสุด ${vmax.toFixed(2)} kPa ในช่วงนี้` : 'ความชื้นอากาศและ VPD';
  $('sAir').textContent = label;
  $('lAir').innerHTML = legendItem(ink, 'RH (ซ้าย)') + legendItem(air, 'VPD (ขวา)', 'dash');
  drawChart($('chAir'), {
    height: 230, x0: r.x0, x1: r.x1, times: B.t, aria: 'กราฟความชื้นอากาศและ VPD',
    axes: { l: { min: 20, max: 100, unit: '%' }, r: { min: 0, max: Math.max(3, Math.ceil(vmax + 0.3)), unit: 'kPa', tick: v => v.toFixed(0) } },
    series: [
      { name: 'VPD', color: air, v: B.vpd, fmt: v => v.toFixed(2) + ' kPa', axis: 'r', dash: '5 4', w: 1.8 },
      { name: 'RH', color: ink, v: B.rh, fmt: v => v.toFixed(0) + '%' },
    ],
  });

  // lux
  const lmax = Math.max(...B.lux.filter(v => v != null));
  $('tLux').textContent = isFinite(lmax) ? `แสงสูงสุด ${Math.round(lmax).toLocaleString('th-TH')} lux` : 'แสง';
  $('sLux').textContent = `${label} · เส้นประ = เกณฑ์คำนวณ SI (40,000)`;
  $('lLux').innerHTML = legendItem(ink, 'ความเข้มแสง');
  drawChart($('chLux'), {
    height: 230, x0: r.x0, x1: r.x1, times: B.t, aria: 'กราฟความเข้มแสง',
    axes: { l: { min: 0, max: Math.max(100000, Math.ceil(lmax / 20000) * 20000), unit: 'lux', tick: v => v / 1000 + 'k' } },
    lines: [{ y: 40000, label: '40k', color: 'var(--muted)' }],
    series: [{ name: 'แสง', color: ink, v: B.lux, fmt: v => Math.round(v).toLocaleString('th-TH') + ' lux', area: true, w: 1.8 }],
  });
}

const PTS = ['บนใบ', 'ใต้ใบ', 'อากาศข้างใบ'];
function renderTable() {
  const { D } = state, n = D.n, li = n - 1;
  let rows = '', bad = 0;
  const nodeBad = [0, 0];
  for (let c = 0; c < 12; c++) {
    const g = Math.floor(c / 3), test = g < 2, leaf = (g % 2) + 1;
    const arr = D.c[c];
    let seen = -1; for (let i = li; i >= Math.max(0, li - 288); i--) if (arr[i] != null) { seen = i; break; }
    const gap = seen < 0 ? 999 : (li - seen) * 5;
    const raw = seen >= 0 ? arr[seen] : null, abn = raw != null && (raw < 5 || raw > 70);
    let ch, val;
    if (gap > 15 || abn) nodeBad[c < 6 ? 0 : 1]++;
    if (gap > 15) { ch = chip('bad', 'หลุด'); bad++; val = `<span class="muted">เมื่อ ${gap} นาทีก่อน</span>`; }
    else if (abn) { ch = chip('warn', 'ผิดปกติ'); bad++; val = `${raw.toFixed(1)} <span class="muted">(นอกช่วง)</span>`; }
    else { ch = chip('ok', 'ปกติ'); val = raw.toFixed(1) + ' °C'; }
    rows += `<tr class="${c % 3 === 0 && c ? 'grp' : ''}"><td><b>c${c}</b></td><td><span class="who ${test ? 't' : ''}"></span>${test ? 'ทดสอบ' : 'อ้างอิง'} · ใบ ${leaf}</td><td>${PTS[c % 3]}</td><td class="num">${val}</td><td>${ch}</td></tr>`;
  }
  $('tbl').innerHTML = `<thead><tr><th>ช่อง</th><th>ต้น / ใบ</th><th>จุดวัด</th><th style="text-align:right">ค่าล่าสุด</th><th>สถานะ</th></tr></thead><tbody>${rows}</tbody>`;
  $('sTable').textContent = bad ? `พบ ${bad} ช่องที่ควรตรวจสาย/หัววัด` : 'ทุกช่องปกติ';
  $('tProbe').textContent = bad ? `ควรตรวจ ${bad} จาก 12 หัววัด` : 'หัววัดทั้ง 12 ช่องปกติ';
  if (state.snap) state.snap.probeBad = bad;
  $('nodeHealth').innerHTML = ['ต้นทดสอบ', 'ต้นอ้างอิง'].map((nm, k) => {
    const ok = 6 - nodeBad[k], cls = ok === 6 ? 'ok' : ok >= 4 ? 'warn' : 'bad';
    return `<a class="nd" href="#probes" style="text-decoration:none;color:inherit"><i class="dot ${cls}"></i><span>${nm}</span><b>${ok}/6</b></a>`;
  }).join('');
}

/* คำตัดสินสถานะ: สรุปประโยคเดียวว่าตอนนี้ต้นเป็นอย่างไร พร้อมเหตุผลที่กดไปดูได้ */
const V_ICON = [
  '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  '<path d="M12 8v5m0 3.5v.01M12 3 2.5 19.5h19L12 3Z"/>',
  '<path d="M12 7v6m0 3.5v.01M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3L8.3 3Z"/>',
];
function renderVerdict() {
  const sn = state.snap, st = S(); if (!sn) return;
  const why = [];
  const add = (lv, text, go) => why.push({ lv, text, go });
  if (sn.age > 30) add(2, `อุปกรณ์ไม่ส่งข้อมูล ${Math.round(sn.age)} นาที`, 'probes');
  else if (sn.age > 10) add(1, 'ข้อมูลช้ากว่าปกติ', 'probes');
  if (sn.hv != null) {
    if (sn.hv >= st.leafSevere) add(2, `ผิวใบ ${sn.hv.toFixed(1)}°C เกินเกณฑ์รุนแรง ${st.leafSevere}°C`, 'overview');
    else if (sn.hv >= st.leafRisk) add(2, `ผิวใบ ${sn.hv.toFixed(1)}°C เสี่ยงไหม้`, 'overview');
    else if (sn.hv >= st.leafWatch) add(1, `ผิวใบ ${sn.hv.toFixed(1)}°C เข้าเกณฑ์เฝ้าระวัง`, 'overview');
  }
  if (sn.hm > 0) add(1, `วันนี้ใบเกิน ${st.leafRisk}°C สะสม ${sn.hm} นาที`, 'trends');
  if (sn.siV != null) {
    if (sn.siV > st.siCrit) add(2, `ต้นทดสอบเครียดน้ำ (SI ${sn.siV.toFixed(2)})`, 'trends');
    else if (sn.siV >= st.siWarn) add(1, `ต้นทดสอบเริ่มเครียดน้ำ (SI ${sn.siV.toFixed(2)})`, 'trends');
    if (sn.siV >= st.siWarn && sn.soilV != null && sn.soilV >= st.soilWarn) add(1, 'SI สูงแต่ดินยังชื้น ตรวจราก โรค หรือน้ำขัง', 'notes');
  }
  if (sn.soilV != null) {
    if (sn.soilV < st.soilCrit) add(2, `ดินแห้งมาก (${sn.soilV.toFixed(0)}%) ควรให้น้ำ`, 'trends');
    else if (sn.soilV < st.soilWarn) add(1, `ดินเริ่มแห้ง (${sn.soilV.toFixed(0)}%)`, 'trends');
  }
  if (sn.probeBad) add(1, `หัววัด ${sn.probeBad} ช่องควรตรวจสาย`, 'probes');
  const lv = why.reduce((m, w) => Math.max(m, w.lv), 0);
  const head = ['ทุกอย่างปกติ', 'ควรเฝ้าระวัง', 'ต้องดูแลทันที'][lv];
  const sub = lv === 0
    ? `ใบไม่ร้อนเกินเกณฑ์ ดินชื้น ${sn.soilV != null ? sn.soilV.toFixed(0) + '%' : '—'}${sn.siV == null ? ' · SI คำนวณเฉพาะ 11:00–14:00' : ''}`
    : `พบ ${why.length} เรื่อง กดเพื่อดูรายละเอียด`;
  const el = $('verdict');
  el.dataset.lv = lv;
  el.innerHTML = `<span class="v-ico"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${V_ICON[lv]}</svg></span>` +
    `<div><div class="v-h" role="status">${head}</div><div class="v-sub">${sub}</div></div>` +
    (why.length ? `<div class="v-why">${why.map(w => `<a href="#${w.go}" class="l${w.lv}"><i></i>${esc(w.text)}</a>`).join('')}</div>` : '');
}

/* สเกลความร้อนใบ: ใบทดสอบ/อ้างอิง/อากาศ เทียบเกณฑ์บนแกนเดียว */
function renderTherm() {
  const { D, V } = state, st = S(), li = D.n - 1;
  const lo = st.leafWatch - 12, hi = st.leafSevere + 3;
  const pos = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
  const pw = pos(st.leafWatch), pr = pos(st.leafRisk), ps = pos(st.leafSevere);
  const zone = `linear-gradient(90deg,var(--mute-bg) 0 ${pw}%,var(--warn-bg) ${pw}% ${pr}%,color-mix(in srgb,var(--bad-dot) 38%,var(--surface)) ${pr}% ${ps}%,var(--bad-dot) ${ps}% 100%)`;
  const rows = [['ใบต้นทดสอบ', V.upT, 't'], ['ใบต้นอ้างอิง', V.upR, 'r'], ['อากาศ', D.t_air, 'a']].map(([nm, arr, k]) => {
    const i = lastIdx(arr, li, 6), v = i >= 0 ? arr[i] : null;
    return `<div class="th-row"><span class="th-n">${nm}</span><div class="th-track" style="background:${zone}"><i class="th-dot ${k}${v == null ? ' none' : ''}" style="left:${v == null ? 0 : pos(v)}%"></i></div><span class="th-v">${v == null ? '—' : v.toFixed(1)}<small>°C</small></span></div>`;
  }).join('');
  const tick = [lo, st.leafWatch, st.leafRisk, st.leafSevere].map(v => `<span style="left:${pos(v)}%">${v}</span>`).join('');
  $('therm').innerHTML = `<div class="th-scale"><span></span><div class="th-ax">${tick}</div><span></span></div>${rows}` +
    `<div class="th-key"><span><i style="background:var(--warn-bg);box-shadow:inset 0 0 0 1px var(--line)"></i>เฝ้าระวัง ${st.leafWatch}°C</span>` +
    `<span><i style="background:color-mix(in srgb,var(--bad-dot) 38%,var(--surface))"></i>เสี่ยงไหม้ ${st.leafRisk}°C</span><span><i style="background:var(--bad-dot)"></i>รุนแรง ${st.leafSevere}°C</span></div>`;
}

function renderNotes() {
  const list = [...state.notes].sort((a, b) => b.t - a.t);
  $('notes').innerHTML = list.length ? list.map(nt => `<li>${nt.img ? `<img src="${nt.img}" alt="รูปใบ">` : ''}
    <div><div class="t">${dmon(nt.t)} ${hhmm(nt.t)}</div>${esc(nt.text)}</div>
    <button data-del="${nt.id}" aria-label="ลบบันทึก">✕</button></li>`).join('') : '<li class="muted">ยังไม่มีบันทึก</li>';
}

function renderAll() { renderHeader(); renderCards(); renderCharts(); renderTable(); renderVerdict(); renderTherm(); renderNotes(); renderPageSub(); if (window.Leaf3D) Leaf3D.update(state.D, S()); }
function recompute() { state.V = derive(state.D, S()); renderAll(); }

async function refresh() {
  state.D = await DataSource.load({ staleMin: state.staleMin });
  state.V = derive(state.D, S());
  renderAll();
}

/* ============================================================
   ตั้งค่า, CSV, บันทึกอาการ, ธีม
   ============================================================ */
function buildSettings() {
  const st = S();
  $('setFields').innerHTML = FIELDS.map(([grp, fs]) => `<fieldset><legend>${grp}</legend>${fs.map(([k, lab, unit, step, hint]) =>
    `<label class="fld"><span>${lab}${unit ? ` (${unit})` : ''}${hint ? `<small>${hint}</small>` : ''}</span><input type="number" step="${step}" data-k="${k}" value="${st[k]}"></label>`).join('')}</fieldset>`).join('');
}
function downloadCsv() {
  const { D, V } = state, r = rangeIdx();
  const head = ['datetime', 't_air', 'rh', 'vpd', ...Array.from({ length: 12 }, (_, i) => 'c' + i), 't_soil', 'soil_pct', 'lux', 'si', 'heat_min'];
  const q = v => v == null ? '' : (typeof v === 'number' ? +v.toFixed(3) : v);
  const lines = [head.join(',')];
  for (let i = r.a; i <= r.b; i++) {
    lines.push([isoBkk(D.t[i]), D.t_air[i], D.rh[i], D.vpd[i], ...D.c.map(c => c[i]), D.t_soil[i], D.soil[i], D.lux[i], V.si[i], V.heat[i]].map(q).join(','));
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = `leaf-data-${state.range}d.csv`; a.click(); URL.revokeObjectURL(a.href);
}
function resizeImage(file) {
  return new Promise(res => {
    const img = new Image(), fr = new FileReader();
    fr.onload = () => { img.onload = () => {
      const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.7)); }; img.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
const toLocalInput = ms => { const d = bkk(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const fromLocalInput = v => Date.parse(v + ':00+07:00');

/* ---------- เมนู: แยกหน้าด้วย #hash ---------- */
const VIEWS = {
  overview: ['ภาพรวม', 'สถานะสวนตอนนี้'],
  trends:   ['แนวโน้ม', 'ความเครียดน้ำ ดิน อากาศ และแสง'],
  leaf:     ['ใบ 3 มิติ', 'ตำแหน่งหัววัดและค่าบนใบจริง'],
  probes:   ['หัววัด', 'ตรวจสายและหัววัดทุกช่อง'],
  notes:    ['บันทึกอาการ', 'จดสิ่งที่เห็นในสวน'],
  settings: ['ตั้งค่า', 'เกณฑ์ พารามิเตอร์ และข้อมูล'],
};
let curView = 'overview';
function route() {
  const id = location.hash.slice(1).split('?')[0];
  curView = VIEWS[id] ? id : 'overview';
  document.body.dataset.view = curView;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.dataset.view !== curView; });
  document.querySelectorAll('#nav a').forEach(a => { if (a.dataset.v === curView) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('pageT').textContent = VIEWS[curView][0];
  document.title = `${VIEWS[curView][0]} · Leaf Monitor`;
  renderPageSub();
  window.scrollTo(0, 0);
  if (state.D) { renderCharts(); if (window.Leaf3D) Leaf3D.redraw(); }
}
function renderPageSub() {
  const last = state.D ? state.D.t[state.D.n - 1] : null;
  $('pageS').textContent = VIEWS[curView][1] + (last && (curView === 'overview') ? ` · ข้อมูลล่าสุด ${dmon(last)} ${hhmm(last)} น.` : '');
  $('csvRange').textContent = state.range === 1 ? 'วันนี้' : `${state.range} วันล่าสุด`;
}

function setTheme(t) { state.theme = t; document.documentElement.dataset.theme = t; localStorage.setItem('leafdash.theme', t); }

function init() {
  setTheme(state.theme);
  $('nDate').value = toLocalInput(Date.now());
  $('rangeSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-r]'); if (!b) return;
    state.range = +b.dataset.r;
    $('rangeSeg').querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', x === b));
    renderCharts(); renderPageSub();
  });
  $('btnTheme').onclick = () => { setTheme(state.theme === 'dark' ? 'light' : 'dark'); renderCharts(); if (window.Leaf3D) Leaf3D.redraw(); };
  $('btnCsv').onclick = downloadCsv;
  buildSettings();
  window.addEventListener('hashchange', route);
  route();
  $('setFields').addEventListener('input', e => {
    const k = e.target.dataset.k, v = parseFloat(e.target.value);
    if (!k || !isFinite(v)) return;
    state.settings[k] = v; saveJSON('leafdash.settings', state.settings); recompute();
  });
  $('btnReset').onclick = () => { state.settings = {}; saveJSON('leafdash.settings', {}); buildSettings(); recompute(); };
  $('staleSel').onchange = e => { state.staleMin = +e.target.value; refresh(); };
  $('noteForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = $('nImg').files[0];
    state.notes.push({ id: Date.now(), t: fromLocalInput($('nDate').value), text: $('nText').value.trim(), img: f ? await resizeImage(f) : null });
    saveJSON('leafdash.notes', state.notes);
    $('nText').value = ''; $('nImg').value = '';
    renderNotes(); renderCharts();
  });
  $('notes').addEventListener('click', e => {
    const id = e.target.dataset.del; if (!id) return;
    state.notes = state.notes.filter(x => String(x.id) !== id);
    saveJSON('leafdash.notes', state.notes); renderNotes(); renderCharts();
  });
  let raf; new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => state.D && renderCharts()); }).observe(document.querySelector('main'));
  setInterval(() => state.D && renderHeader(), 30e3);   // อัปเดตอายุข้อมูล
  setInterval(refresh, 5 * 60e3);                         // รีเฟรชอัตโนมัติทุก 5 นาที
  refresh();
}

if (typeof document === 'undefined') { module.exports = { generateMock, derive, DEFAULTS }; return; }
init();
})();
