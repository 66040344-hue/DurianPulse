/* ============================================================
   ชั้นข้อมูล: ตัวช่วยเวลา, รูปแบบข้อมูลจากเฟิร์มแวร์, Firebase, ข้อมูลจำลอง
   ============================================================ */
const OFF = 7 * 3600e3, STEP = 5 * 60e3, DAY = 864e5, HOUR = 3600e3;   // Asia/Bangkok = UTC+7
const MON = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
const pad = n => String(n).padStart(2, '0');
const bkk = ms => new Date(ms + OFF);
const hhmm = ms => { const d = bkk(ms); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
const dmon = ms => { const d = bkk(ms); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
const hourOf = ms => ((ms + OFF) % DAY) / HOUR;
const dayStart = ms => Math.floor((ms + OFF) / DAY) * DAY - OFF;
const isoBkk = ms => bkk(ms).toISOString().slice(0, 19) + '+07:00';
const isoDate = ms => bkk(ms).toISOString().slice(0, 10);                       // YYYY-MM-DD ตามเวลาไทย
const fromIsoDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00+07:00') : NaN;
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = id => document.getElementById(id);

/* ---------- ผังหัววัด (ต้องตรงกับ firmware/WeatherLeaf/config.h) ---------- */
const NTC = Array.from({ length: 9 }, (_, i) => 'c' + i);
const OTHER = ['t_air', 'rh', 'vpd', 't_soil', 'lux', 'vbat'];
const FIELD_KEYS = [...NTC, ...OTHER];
const LEAVES = [
  { top: 'c0', under: 'c1', air: 'c2' },
  { top: 'c3', under: 'c4' },
  { top: 'c5', under: 'c6' },
  { top: 'c7', under: 'c8' },
];
const DEVICE_DEFAULTS = { latest_s: 30, log_s: 600, heat_c: 45, offset: {} };

const numOrNull = v => (typeof v === 'number' && isFinite(v)) ? v : null;
/* ค่านอกช่วงถือว่าหัววัดผิดปกติ ไม่นำไปคำนวณหรือวาดกราฟ */
const leafOk = v => (v == null || v < 5 || v > 70) ? null : v;
const meanOf = a => { const x = a.filter(v => v != null); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null; };
const maxOf = a => { const x = a.filter(v => v != null); return x.length ? Math.max(...x) : null; };
/* ค่าชดเชยครบ 9 ช่อง (Firebase ไม่เก็บ object ว่าง จึงต้องใส่ทุกคีย์) */
const offsetsOf = o => Object.fromEntries(NTC.map(k => [k, numOrNull(o?.[k]) ?? 0]));
const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* รายการจาก /history/<epoch> -> ชุดข้อมูลแบบอาร์เรย์ ช่วงที่ขาดจะแทรกค่าว่างให้เส้นกราฟขาด */
function toSeries(records, logS) {
  const S = { n: 0, t: [], heat: [], count: [], avg: {}, max: {} };
  FIELD_KEYS.forEach(k => { S.avg[k] = []; S.max[k] = []; });
  const keys = Object.keys(records).map(Number).filter(k => k > 0).sort((a, b) => a - b);
  const push = (t, r) => {
    S.t.push(t);
    S.heat.push(r ? numOrNull(r.heat_min) : null);
    S.count.push(r ? numOrNull(r.n) : null);
    FIELD_KEYS.forEach(k => {
      let a = r ? numOrNull(r[k]) : null;
      let m = r && r.max ? numOrNull(r.max[k]) : null;
      if (k[0] === 'c') { a = leafOk(a); m = leafOk(m); }
      S.avg[k].push(a);
      S.max[k].push(m ?? a);
    });
    S.n++;
  };
  let prev = null;
  for (const k of keys) {
    const t = k * 1000;
    if (prev != null && t - prev > logS * 1600) push(prev + logS * 1000, null);
    push(t, records[k]);
    prev = t;
  }
  return S;
}

/* ============================================================
   Firebase (REST) — ไม่ต้องใช้ SDK
   ============================================================ */
const Firebase = (() => {
  const cfg = () => window.WL_CONFIG || {};
  const KEY = 'wl.auth';
  let idToken = '', expires = 0;

  async function call(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { const j = await res.json(); msg = j.error?.message || j.error || msg; } catch { /* ไม่ใช่ JSON */ }
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return res.json();
  }
  const configured = () => !!(cfg().apiKey && cfg().databaseURL);
  const refreshToken = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  const signedIn = () => !!refreshToken();
  function signOut() { idToken = ''; expires = 0; localStorage.removeItem(KEY); }

  async function signIn(email, password) {
    const j = await call(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${cfg().apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    idToken = j.idToken; expires = Date.now() + (j.expiresIn - 300) * 1000;
    localStorage.setItem(KEY, j.refreshToken);   // ไม่เก็บรหัสผ่าน
  }
  async function token() {
    if (idToken && Date.now() < expires) return idToken;
    try {
      const j = await call(`https://securetoken.googleapis.com/v1/token?key=${cfg().apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken() }),
      });
      idToken = j.id_token; expires = Date.now() + (j.expires_in - 300) * 1000;
      localStorage.setItem(KEY, j.refresh_token);
      return idToken;
    } catch (e) {
      if (e.status === 400) signOut();   // โทเคนใช้ไม่ได้แล้ว ต้องเข้าสู่ระบบใหม่
      throw e;
    }
  }
  async function url(path, params) {
    const q = new URLSearchParams({ ...params, auth: await token() });
    return `${cfg().databaseURL}/devices/${cfg().deviceId}${path ? '/' + path : ''}.json?${q}`;
  }
  const get = async (path, params = {}) => call(await url(path, params));
  const send = async (method, path, body) => call(await url(path, {}), { method, body: body === undefined ? undefined : JSON.stringify(body) });

  return {
    configured, signedIn, signIn, signOut, get,
    patch: (path, body) => send('PATCH', path, body),
    put: (path, body) => send('PUT', path, body),
    del: path => send('DELETE', path),
  };
})();

/* ---------- ช่วงเวลาที่โหลดแล้ว: [[เริ่ม, จบ], ...] (ms) เรียงและไม่ซ้อนกัน ---------- */
function spanMissing(spans, a, b) {
  const out = [];
  let cur = a;
  for (const [s, e] of spans) {
    if (e < cur) continue;
    if (s > b) break;
    if (s > cur) out.push([cur, s]);
    cur = Math.max(cur, e);
    if (cur >= b) break;
  }
  if (cur < b) out.push([cur, b]);
  return out;
}
function spanAdd(spans, a, b) {
  const out = [];
  [...spans, [a, b]].sort((x, y) => x[0] - y[0]).forEach(sp => {
    const last = out[out.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]); else out.push([...sp]);
  });
  return out;
}
function spanKeep(spans, keep) {
  let out = [];
  spans.forEach(([s, e]) => keep.forEach(([a, b]) => { const x = Math.max(s, a), y = Math.min(e, b); if (y > x) out = spanAdd(out, x, y); }));
  return out;
}
const inSpan = (k, a, b) => k * 1000 >= a && k * 1000 <= b;
const pickRecords = (records, a, b) => Object.fromEntries(Object.entries(records).filter(([k]) => inSpan(k, a, b)));

/* ============================================================
   แหล่งข้อมูลจริง (Firebase)
   /history   แคชไว้ในหน้าเว็บ ดึงเฉพาะช่วงที่ยังไม่มี
   /notes     บันทึกอาการ {ts, text, created}
   /cal_log   ประวัติการเปลี่ยนค่าชดเชย NTC คีย์ = epoch วินาที
   ============================================================ */
const LiveSource = (() => {
  const MAX_RECORDS = 15000;   // ราว 100 วัน เกินนี้ทิ้งช่วงที่ไม่ได้ดูอยู่
  let records = {}, spans = [];
  const history = (a, b) => Firebase.get('history', { orderBy: '"$key"', startAt: `"${Math.floor(a / 1000)}"`, endAt: `"${Math.ceil(b / 1000)}"` });
  const entries = obj => Object.entries(obj || {});

  return {
    latest: () => Firebase.get('latest'),
    config: () => Firebase.get('config'),
    async firstMs() {
      const j = await Firebase.get('history', { orderBy: '"$key"', limitToFirst: 1 });
      const k = Object.keys(j || {}).map(Number).find(x => x > 0);
      return k ? k * 1000 : null;
    },
    async records(a, b) {
      for (const [s, e] of spanMissing(spans, a, b)) {
        Object.assign(records, await history(s, e) || {});
        // หลังเน็ตหลุด เครื่องส่งรายการที่ค้างตามมาทีหลัง เรียงจากเก่าไปใหม่ ต่อจากรายการใหม่สุดที่มีอยู่
        // จึงนับว่าโหลดครบแค่ถึง 1 ชม. ก่อนรายการใหม่สุด ส่วนที่เหลือดึงซ้ำรอบหน้า
        let newest = 0;
        for (const k in records) if (+k > newest) newest = +k;
        const end = Math.min(e, newest * 1000 - HOUR);
        if (end > s) spans = spanAdd(spans, s, end);
      }
      if (Object.keys(records).length > MAX_RECORDS) {
        const keep = [[a, b], [dayStart(Date.now()) - DAY, Date.now() + HOUR]];
        records = Object.fromEntries(Object.entries(records).filter(([k]) => keep.some(([x, y]) => inSpan(k, x, y))));
        spans = spanKeep(spans, keep);
      }
      return pickRecords(records, a, b);
    },
    async notes() {
      return entries(await Firebase.get('notes'))
        .map(([id, n]) => ({ id, t: (numOrNull(n?.ts) ?? 0) * 1000, text: String(n?.text ?? '') }))
        .filter(n => n.t > 0);
    },
    saveNote: (id, n) => Firebase.put(`notes/${id}`, n),
    deleteNote: id => Firebase.del(`notes/${id}`),
    async calLog() {
      return entries(await Firebase.get('cal_log')).map(([k, e]) => ({ ...e, ts: Number(k) })).filter(e => e.ts > 0);
    },
    /* เขียน config และ cal_log พร้อมกันในครั้งเดียว ถ้า rules ยังไม่เปิด cal_log จะบันทึกเฉพาะ config แล้วคืนคำเตือน */
    async saveConfig(body, cal) {
      if (!cal) { await Firebase.patch('config', body); return ''; }
      const multi = Object.fromEntries(Object.entries(body).map(([k, v]) => ['config/' + k, v]));
      multi['cal_log/' + cal.ts] = cal;
      try { await Firebase.patch('', multi); return ''; }
      catch (e) {
        if (e.status !== 401 && e.status !== 403) throw e;
        await Firebase.patch('config', body);
        return 'nolog';
      }
    },
  };
})();

/* ============================================================
   ข้อมูลจำลอง — รูปแบบเดียวกับที่เฟิร์มแวร์ส่งทุกประการ
   ============================================================ */
function hash(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const vpdOf = (ta, rh) => 0.6108 * Math.exp(17.27 * ta / (ta + 237.3)) * (1 - rh / 100);
const r2 = x => Math.round(x * 100) / 100;

function demoReading(t) {
  const i = Math.floor(t / 600e3), h = hourOf(t), dn = Math.floor((t + OFF) / DAY);
  const nz = k => hash(i, k) + hash(i, k + 31) - 1;
  const rain = hash(dn, 1) < 0.18;
  const tmax = 32.5 + 4.5 * hash(dn, 3) - (rain ? 3.5 : 0), tmin = 24 + 2 * hash(dn, 4);
  const ta = tmin + (tmax - tmin) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (h - 14.5) / 24)) + nz(1) * 0.25;
  const sun = (h > 6.3 && h < 17.9) ? Math.sin(Math.PI * (h - 6.3) / 11.6) : 0;
  const lux = Math.round(Math.pow(sun, 1.2) * 95000 * (rain ? 0.3 : 0.62 + 0.38 * hash(dn, 2)) * (0.86 + 0.28 * hash(i, 7)));
  const rh = Math.min(99, Math.max(35, 98 - (ta - 24) * 4 + (rain ? 12 : 0) + nz(2) * 2));
  const s = Math.min(1.5, lux / 60000);
  const r = { t_air: r2(ta), rh: r2(rh), vpd: r2(vpdOf(ta, rh)), lux,
    t_soil: r2(26 + 1.8 * Math.cos(2 * Math.PI * (h - 16) / 24) + nz(3) * 0.05),
    vbat: r2(12.35 + 1.1 * sun + nz(4) * 0.05 - (h < 6 ? 0.1 : 0)) };
  LEAVES.forEach((lf, li) => {
    const exposure = [1.15, 0.9, 1, 0.75][li];
    const under = ta + 3.5 * s * exposure - 1.2 * Math.min(1, s * 3) - 0.3 + nz(10 + li) * 0.2;
    r[lf.under] = r2(under);
    r[lf.top] = r2(under + 4.2 * s * exposure + nz(20 + li) * 0.25);
    if (lf.air) r[lf.air] = r2(ta + 0.6 * s + nz(30) * 0.2);
  });
  return r;
}

/* แหล่งข้อมูลจำลอง: สร้างประวัติตามช่วงที่ขอ ส่วนบันทึกและค่าตั้งเก็บในเบราว์เซอร์ */
const DemoSource = (() => {
  const START = dayStart(Date.now()) - 60 * DAY;   // จำลองว่าติดตั้งเครื่องเมื่อ 60 วันก่อน
  const K = { notes: 'wl.demoNotes', cal: 'wl.demoCalLog', config: 'wl.demoConfig' };
  let staleMin = 0, seeded = false;
  const end = () => Date.now() - staleMin * 60e3;
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  /* ตัวอย่างบันทึกและการสอบเทียบ ให้เห็นหมุดบนกราฟตั้งแต่เปิดครั้งแรก */
  function seed() {
    if (seeded) return;
    seeded = true;
    const d = dayStart(Date.now());
    if (localStorage.getItem(K.notes) == null) save(K.notes, [
      { id: 'demo1', t: d - 3 * DAY + 13 * HOUR + 20 * 60e3, text: 'ใบ 1 ขอบใบเริ่มเหลือง ด้านที่โดนแดดบ่าย (ตัวอย่าง)' },
      { id: 'demo2', t: d - DAY + 7 * HOUR, text: 'รดน้ำ 40 นาที (ตัวอย่าง)' },
    ]);
    if (localStorage.getItem(K.cal) == null) {
      const ts = Math.floor((d - 12 * DAY + 9 * HOUR) / 1000);
      const offset = { c0: -0.42, c1: 0.31, c2: -0.12, c3: 0.08, c4: -0.27, c5: 0.45, c6: -0.05, c7: -0.19, c8: 0.22 };
      const cal = { ts, manual: false, water: 29.8, n: 10, spread: 0.94, thermo: false };
      save(K.cal, [{ ...cal, offset, prev: offsetsOf({}) }]);
      const c = load(K.config, {});
      if (!c.offset_ts) save(K.config, { ...c, offset, offset_ts: ts, cal });
    }
  }

  function records(a, b) {
    const L = DEVICE_DEFAULTS.log_s * 1000, e = end(), out = {};
    const downA = dayStart(e) - 2 * DAY + 13 * HOUR, downB = downA + 3 * HOUR;   // จำลองเครื่องดับ 3 ชม. เมื่อ 2 วันก่อน
    let day = -1, heat = 0;
    // เริ่มนับนาทีร้อนจากต้นวัน แม้ช่วงที่ขอจะเริ่มกลางวัน
    for (let t = Math.ceil(Math.max(dayStart(a), START) / L) * L; t <= Math.min(b, e); t += L) {
      const d = dayStart(t);
      if (d !== day) { day = d; heat = 0; }
      if (t >= downA && t < downB) continue;
      const r = demoReading(t);
      if (LEAVES.some(lf => r[lf.top] >= DEVICE_DEFAULTS.heat_c)) heat += 10;
      if (t < a) continue;
      const max = {};
      FIELD_KEYS.forEach(k => { if (k !== 'rh' && k !== 'vbat') max[k] = r2(r[k] + (k === 'lux' ? r[k] * 0.08 : k === 'vpd' ? 0.08 : 0.6)); });
      if (t > e - 2 * HOUR) { delete r.c6; delete max.c6; }   // จำลองสายใต้ใบ 3 หลุด
      out[t / 1000] = { ts: t / 1000, ...r, max, heat_min: heat, n: 60 };
    }
    return out;
  }

  function latest() {
    const e = end(), today = Object.values(records(dayStart(e), e)), last = today[today.length - 1];
    const l = { ts: Math.floor(e / 1000), ...demoReading(e), heat_min: last ? last.heat_min : 0,
      rssi: -64, uptime_s: 273600, queued_bytes: 0, fw: 'demo',
      reset: 'power_on', boots: 3, heap: 168000, heap_min: 121000, wifi_drops: 1, ok_age_s: 30, cloud_fails: 2, cloud_err: -1 };
    delete l.c6;
    return l;
  }

  return {
    stale(min) { staleMin = min; },
    latest: async () => latest(),
    config: async () => { seed(); return load(K.config, {}); },
    firstMs: async () => START,
    records: async (a, b) => records(a, b),
    notes: async () => { seed(); return load(K.notes, []); },
    async saveNote(id, n) { save(K.notes, [...load(K.notes, []).filter(x => x.id !== id), { id, t: n.ts * 1000, text: n.text }]); },
    async deleteNote(id) { save(K.notes, load(K.notes, []).filter(x => x.id !== id)); },
    calLog: async () => { seed(); return load(K.cal, []); },
    async saveConfig(body, cal) {
      save(K.config, { ...load(K.config, {}), ...body });
      if (cal) save(K.cal, [...load(K.cal, []).filter(x => x.ts !== cal.ts), cal]);
      return '';
    },
  };
})();
