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
    return `${cfg().databaseURL}/devices/${cfg().deviceId}/${path}.json?${q}`;
  }
  const get = async (path, params = {}) => call(await url(path, params));
  const patch = async (path, body) => call(await url(path, {}), { method: 'PATCH', body: JSON.stringify(body) });

  return { configured, signedIn, signIn, signOut, get, patch };
})();

/* แหล่งข้อมูลจริง: เก็บแคชประวัติ แล้วดึงเฉพาะส่วนใหม่ */
const LiveSource = (() => {
  let records = {}, loadedFrom = Infinity;
  const history = fromMs => Firebase.get('history', { orderBy: '"$key"', startAt: `"${Math.floor(fromMs / 1000)}"` });
  return {
    latest: () => Firebase.get('latest'),
    config: () => Firebase.get('config'),
    async records(fromMs) {
      const keys = Object.keys(records).map(Number);
      // ถอยหลัง 1 ชม. เผื่อรายการที่ส่งย้อนหลังหลังเน็ตหลุด (เฟิร์มแวร์ส่งเรียงจากเก่าไปใหม่)
      const since = fromMs < loadedFrom || !keys.length ? fromMs : Math.max(...keys) * 1000 - HOUR;
      Object.assign(records, await history(since) || {});
      loadedFrom = Math.min(loadedFrom, fromMs);
      return Object.fromEntries(Object.entries(records).filter(([k]) => k * 1000 >= fromMs));
    },
    saveConfig: body => Firebase.patch('config', body),
    reset() { records = {}; loadedFrom = Infinity; },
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

function demoData(nowMs, staleMin) {
  const logMs = DEVICE_DEFAULTS.log_s * 1000;
  const end = nowMs - staleMin * 60e3;
  const records = {};
  let day = -1, heat = 0;
  const heatCount = r => LEAVES.some(lf => r[lf.top] >= DEVICE_DEFAULTS.heat_c);
  for (let t = Math.ceil((dayStart(end) - 30 * DAY) / logMs) * logMs; t <= end; t += logMs) {
    const d = dayStart(t);
    if (d !== day) { day = d; heat = 0; }
    // จำลองเครื่องดับ 3 ชม. เมื่อ 2 วันก่อน
    if (t >= dayStart(end) - 2 * DAY + 13 * HOUR && t < dayStart(end) - 2 * DAY + 16 * HOUR) continue;
    const r = demoReading(t);
    if (heatCount(r)) heat += 10;
    const max = {};
    FIELD_KEYS.forEach(k => { if (k !== 'rh' && k !== 'vbat') max[k] = r2(r[k] + (k === 'lux' ? r[k] * 0.08 : k === 'vpd' ? 0.08 : 0.6)); });
    if (t > end - 2 * HOUR) { delete r.c6; delete max.c6; }   // จำลองสายใต้ใบ 3 หลุด
    records[t / 1000] = { ts: t / 1000, ...r, max, heat_min: heat, n: 60 };
  }
  const latest = { ts: Math.floor(end / 1000), ...demoReading(end), heat_min: dayStart(end) === day ? heat : 0,
    rssi: -64, uptime_s: 273600, queued_bytes: 0, fw: 'demo' };
  delete latest.c6;
  return { latest, records };
}
