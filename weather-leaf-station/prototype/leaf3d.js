/* ============================================================
   Leaf3D — จำลอง 3 มิติ: ตำแหน่งเทอร์มิสเตอร์บนใบจริงของแต่ละ Node
   - ไม่พึ่งไลบรารี วาดด้วย canvas 2D + การฉายภาพเปอร์สเปกทีฟเอง
   - 1 Node = 1 ต้น (ทดสอบ/อ้างอิง) มี 2 ใบ ใบละ 3 หัววัด (ตามผังช่องใน DASHBOARD_SPEC §2)
       บนใบ · ใต้ใบ · อากาศข้างใบ
   - ค่าอ่านจาก state.D.c[ch] ชุดเดียวกับตารางผังช่อง (ค่าขาด = หลุด, นอกช่วง = ผิดปกติ)
   ============================================================ */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const D2R = Math.PI / 180;
const OFF = 7 * 3600e3;
const MON = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
const pad = n => String(n).padStart(2, '0');
const hhmm = ms => { const d = new Date(ms + OFF); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
const dmon = ms => { const d = new Date(ms + OFF); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };

/* ---------- ผัง Node (ตรงกับสเปก §2) ---------- */
const NODES = [
  { name: 'ต้นทดสอบ',  ch: [[0, 1, 2],  [3, 4, 5]]  },
  { name: 'ต้นอ้างอิง', ch: [[6, 7, 8],  [9, 10, 11]] },
];
const KIND = ['บนใบ', 'ใต้ใบ', 'อากาศข้างใบ'];
const KIND_S = ['บน', 'ใต้', 'อากาศ'];

/* ---------- เวกเตอร์ ---------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* ---------- สี ---------- */
const GREEN = [48, 124, 64], COPPER = [200, 166, 98];
const STOP_COL = [[59, 130, 246], [20, 184, 166], [234, 179, 8], [245, 158, 11], [239, 68, 68], [153, 27, 27]];
const mixC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, k = 1) => `rgb(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))})`;
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
function stops(st) { return [st.leafWatch - 14, st.leafWatch - 8, st.leafWatch - 3, st.leafWatch, st.leafRisk, st.leafSevere]; }
function ramp(t, st) {
  const s = stops(st);
  if (t <= s[0]) return STOP_COL[0];
  for (let i = 1; i < s.length; i++) if (t <= s[i]) return mixC(STOP_COL[i - 1], STOP_COL[i], (t - s[i - 1]) / ((s[i] - s[i - 1]) || 1));
  return STOP_COL[s.length - 1];
}

/* ============================================================
   เรขาคณิต (สร้างครั้งเดียว) — ใบทุเรียนรูปหอก ปลายแหลม ห้อยเอียงจากกิ่ง
   พิกัดโลก: x ตามกิ่ง, y ขึ้น, z ออกจากกิ่ง
   ============================================================ */
const LEAF_CFG = [
  { B: [-0.45, 0.13, 0.04], yaw: -52 * D2R, pitch: 20 * D2R, L: 1.2 },
  { B: [ 0.75, 0.08, 0.03], yaw: -44 * D2R, pitch: 26 * D2R, L: 1.15 },
];
const BRANCH_PTS = [[-1.6, 0.40, -0.2], [-1.05, 0.28, -0.1], LEAF_CFG[0].B, LEAF_CFG[1].B, [1.5, 0.03, 0.0]];
const NODE_C = [-1.05, 0.40, -0.10], NODE_H = [0.11, 0.07, 0.08];
const N_U = 18, N_V = 8;
const PU = 0.52, PV = 0.30;            // ตำแหน่งหัววัดบนใบ/ใต้ใบ (u ตามความยาว, v ข้ามความกว้าง)
const BEAD = 0.035;                    // ระยะหัวจากผิวใบ

const halfW = u => 0.17 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.75))), 0.9);
function localPt(cfg, u, v) {
  const w = halfW(u), z = v * w;
  return [0.12 + u * cfg.L, 0.38 * Math.abs(z) - 0.06 * u * u * cfg.L, z];
}
function toWorld(cfg, p) {
  const cp = Math.cos(cfg.pitch), sp = Math.sin(cfg.pitch), cy = Math.cos(cfg.yaw), sy = Math.sin(cfg.yaw);
  const x1 = p[0] * cp + p[1] * sp, y1 = -p[0] * sp + p[1] * cp;
  return [cfg.B[0] + x1 * cy + p[2] * sy, cfg.B[1] + y1, cfg.B[2] - x1 * sy + p[2] * cy];
}
const leafW = (cfg, u, v) => toWorld(cfg, localPt(cfg, u, v));
function leafNormal(cfg, u, v) {
  const e = 0.02;
  const pu = sub(leafW(cfg, u + e, v), leafW(cfg, u - e, v)), pv = sub(leafW(cfg, u, v + e), leafW(cfg, u, v - e));
  return nrm(cross(pv, pu));
}

function catmull(pts, per = 8) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map(k => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const SCENE = (() => {
  const leaves = LEAF_CFG.map((cfg, li) => {
    const P = [];
    for (let i = 0; i <= N_U; i++) { const row = []; for (let j = 0; j <= N_V; j++) row.push(leafW(cfg, i / N_U, -1 + 2 * j / N_V)); P.push(row); }
    const S = leafW(cfg, PU, PV), n = leafNormal(cfg, PU, PV);
    const quads = [];
    for (let i = 0; i < N_U; i++) for (let j = 0; j < N_V; j++) {
      const A = P[i][j], B = P[i + 1][j], C = P[i + 1][j + 1], Dd = P[i][j + 1];
      const c = mul(add(add(A, B), add(C, Dd)), 0.25);
      const nq = nrm(cross(sub(Dd, A), sub(B, A)));
      quads.push({ i, j, c, n: nq, w: Math.exp(-Math.pow(Math.hypot(...sub(c, S)) / 0.21, 2)) });
    }
    const air = toWorld(cfg, [0.12 + PU * cfg.L, -0.10, -(halfW(PU) + 0.20)]);
    const base = cfg.B, root = toWorld(cfg, [0.12, 0, 0]);
    return {
      cfg, P, quads, S, n, root, base, tip: leafW(cfg, 0.97, 0),
      probes: [
        { kind: 0, side: 1,  pos: add(S, mul(n, BEAD)), n },
        { kind: 1, side: -1, pos: sub(S, mul(n, BEAD)), n },
        { kind: 2, side: 0,  pos: air, n },
      ],
    };
  });
  const branch = catmull(BRANCH_PTS, 8);
  return { leaves, branch };
})();

/* ============================================================
   สถานะ
   ============================================================ */
const App = {
  D: null, st: null, node: 0, off: 0, hover: -1, spin: false,
  view: { az: 38 * D2R, el: 46 * D2R, zoom: 1 },
  vals: null, scr: [], tween: 0, raf: 0, last: 0,
};
const PRESET = {
  iso:    { az: 38, el: 46 },
  top:    { az: 0,  el: 84 },
  bottom: { az: 25, el: -62 },
  side:   { az: 50, el: 3 },
};
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const D = 5, TGT = [0.1, 0.0, 0.3];

/* ---------- อ่านค่าหัววัด (กติกาเดียวกับตารางผังช่อง) ---------- */
function sample(ch, idx) {
  const arr = App.D.c[ch];
  for (let k = 0; k <= 3; k++) {
    const i = idx - k; if (i < 0) break;
    const v = arr[i];
    if (v != null) return { v, status: (v < 5 || v > 70) ? 'abn' : 'ok', age: k * 5 };
  }
  return { v: null, status: 'lost', age: null };
}
function idxNow() { return Math.max(0, App.D.n - 1 + App.off); }
function computeVals() {
  const idx = idxNow(), nd = NODES[App.node];
  App.vals = nd.ch.map(row => row.map(ch => sample(ch, idx)));
}
const fv = v => v.toFixed(1);

/* ============================================================
   UI: อ่านค่า/สรุป
   ============================================================ */
function chipHtml(cls, text) { return `<span class="chip ${cls}"><i></i>${text}</span>`; }
function renderReadout() {
  const nd = NODES[App.node], st = App.st;
  let hot = null, html = '';
  nd.ch.forEach((row, li) => {
    const V = App.vals[li];
    const rows = row.map((ch, k) => {
      const x = V[k], pi = li * 3 + k;
      if (x.status === 'ok' && (hot == null || x.v > hot.v)) hot = { v: x.v, li, k, ch };
      const col = x.status === 'ok' ? rgb(ramp(x.v, st)) : 'var(--muted)';
      const val = x.status === 'ok' ? `<b>${fv(x.v)}</b> °C` : x.status === 'abn' ? `<b>${fv(x.v)}</b> °C` : '<b>—</b>';
      const chip = x.status === 'lost' ? chipHtml('bad', 'หลุด') : x.status === 'abn' ? chipHtml('warn', 'ผิดปกติ') : '';
      return `<div class="v3-row${App.hover === pi ? ' hl' : ''}" data-p="${pi}"><span class="sw${k === 2 ? ' sq' : ''}" style="background:${col}"></span>` +
             `<span class="nm">${KIND[k]}<small>c${ch}</small></span><span class="vl">${val}</span>${chip}</div>`;
    }).join('');
    const up = V[0], lo = V[1], air = V[2];
    const d1 = up.status === 'ok' && lo.status === 'ok' ? up.v - lo.v : null;
    const d2 = up.status === 'ok' && air.status === 'ok' ? up.v - air.v : null;
    const sg = x => (x > 0 ? '+' : '') + x.toFixed(1);
    html += `<div class="v3-leaf"><h3>ใบ ${li + 1}</h3>${rows}` +
      `<div class="v3-d"><span>บน − ใต้ <b>${d1 == null ? '—' : sg(d1) + ' °C'}</b></span><span>บน − อากาศ <b>${d2 == null ? '—' : sg(d2) + ' °C'}</b></span></div></div>`;
  });
  $('v3read').innerHTML = html;

  const t = App.D.t[idxNow()];
  $('t3d').textContent = hot
    ? `Node ${nd.name}: จุดที่ร้อนที่สุดคือใบ ${hot.li + 1} ${KIND[hot.k]} (c${hot.ch}) ${fv(hot.v)}°C`
    : `Node ${nd.name}: ไม่มีค่าที่อ่านได้ ณ เวลานี้`;
  $('s3d').textContent = `ค่า ณ ${dmon(t)} ${hhmm(t)} น.${App.off === 0 ? ' (ล่าสุด)' : ''} · สีรอบหัววัดบนใบเป็นภาพประกอบ ไม่ใช่การวัดทั้งใบ`;
  $('v3tOut').textContent = App.off === 0 ? 'ล่าสุด' : `${dmon(t)} ${hhmm(t)}`;
  $('v3t').setAttribute('aria-valuetext', $('v3tOut').textContent);
  $('cv3d').setAttribute('aria-label',
    `แบบจำลอง 3 มิติ Node ${nd.name}: ` + nd.ch.map((row, li) => `ใบ ${li + 1} ` + row.map((_, k) => {
      const x = App.vals[li][k]; return `${KIND[k]} ${x.status === 'lost' ? 'หลุด' : fv(x.v) + ' องศา' + (x.status === 'abn' ? ' ผิดปกติ' : '')}`;
    }).join(' ')).join(' · '));
}
function renderGauge() {
  const st = App.st, s = stops(st), lo = s[0], hi = s[5], g = [];
  for (let i = 0; i <= 10; i++) g.push(`${rgb(ramp(lo + (hi - lo) * i / 10, st))} ${i * 10}%`);
  $('l3d').innerHTML = `<span class="gauge"><span>≤${lo}°C</span><i style="background:linear-gradient(90deg,${g.join(',')})"></i><span>≥${hi}°C</span></span>` +
    `<span><em class="sqm"></em>อากาศ</span><span><em class="dsh"></em>อยู่อีกด้านของใบ</span>`;
}

/* ============================================================
   วาด
   ============================================================ */
function css() {
  const s = getComputedStyle(document.documentElement), g = n => s.getPropertyValue(n).trim();
  return { surface: g('--surface'), text: g('--text'), muted: g('--muted'), line: g('--line'), accent: g('--accent'), font: getComputedStyle(document.body).fontFamily };
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function draw() {
  App.raf = 0;
  if (!App.D || !App.vals) return;
  const cv = $('cv3d'), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const C = css(), st = App.st, narrow = W < 560;

  /* ----- กล้อง ----- */
  const { az, el, zoom } = App.view;
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const sc = Math.min(W / (W < 560 ? 4.1 : 3.3), H / 1.9) * zoom, f = sc * D, cx = W / 2, cy = H / 2 + H * 0.02;
  const rotN = n => { const x1 = n[0] * ca + n[2] * sa, z1 = -n[0] * sa + n[2] * ca; return [x1, n[1] * ce - z1 * se, n[1] * se + z1 * ce]; };
  const proj = p => {
    const x = p[0] - TGT[0], y = p[1] - TGT[1], z = p[2] - TGT[2];
    const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
    const y2 = y * ce - z1 * se, z2 = y * se + z1 * ce, d = D - z2, k = f / d;
    return { x: cx + x1 * k, y: cy - y2 * k, d, k };
  };
  const LIGHT = nrm([-0.35, 1, 0.55]);
  const items = [];

  /* ----- กิ่ง ----- */
  const br = SCENE.branch.map(proj);
  for (let i = 0; i < br.length - 1; i++) {
    const a = br[i], b = br[i + 1], t = i / br.length;
    items.push({ z: (a.d + b.d) / 2, f() {
      ctx.strokeStyle = '#6f5237'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, (0.075 - 0.03 * t) * a.k);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,230,190,.18)'; ctx.lineWidth = Math.max(1, (0.025) * a.k);
      ctx.beginPath(); ctx.moveTo(a.x, a.y - a.k * 0.015); ctx.lineTo(b.x, b.y - b.k * 0.015); ctx.stroke();
    } });
  }

  /* ----- ใบ ----- */
  SCENE.leaves.forEach((lf, li) => {
    const pp = lf.P.map(row => row.map(proj));
    const rb = proj(lf.base), rt = proj(lf.root);
    items.push({ z: (rb.d + rt.d) / 2, f() {
      ctx.strokeStyle = '#6f5237'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, 0.035 * rb.k);
      ctx.beginPath(); ctx.moveTo(rb.x, rb.y); ctx.lineTo(rt.x, rt.y); ctx.stroke();
    } });
    const [pu, pl] = [App.vals[li][0], App.vals[li][1]];
    lf.quads.forEach(q => {
      const A = pp[q.i][q.j], B = pp[q.i + 1][q.j], Cc = pp[q.i + 1][q.j + 1], Dd = pp[q.i][q.j + 1];
      const z = (A.d + B.d + Cc.d + Dd.d) / 4, top = rotN(q.n)[2] > 0;
      const probe = top ? pu : pl;
      let col = top ? GREEN : COPPER;
      if (probe.status === 'ok') col = mixC(col, ramp(probe.v, st), 0.08 + 0.8 * q.w);
      const lit = top ? 0.64 + 0.36 * clamp(dot(q.n, LIGHT), 0, 1) : 0.58 + 0.22 * clamp(dot(mul(q.n, -1), LIGHT), 0, 1) + 0.1;
      const fill = rgb(col, lit);
      items.push({ z, f() {
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(Cc.x, Cc.y); ctx.lineTo(Dd.x, Dd.y); ctx.closePath();
        ctx.fillStyle = fill; ctx.strokeStyle = fill; ctx.lineWidth = 0.8; ctx.fill(); ctx.stroke();
        const seg = (p, r, style, w) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(r.x, r.y); ctx.stroke(); };
        const mid = top ? 'rgba(14,52,26,.6)' : 'rgba(255,244,214,.6)';
        if (q.j === N_V / 2 - 1) seg(Dd, Cc, mid, 1.5);
        if (q.j === N_V / 2) seg(A, B, mid, 1.5);
        if (q.i % 3 === 1) seg(A, Dd, top ? 'rgba(10,40,20,.16)' : 'rgba(110,80,30,.25)', 0.9);
      } });
    });
  });

  /* ----- กล่อง Node ----- */
  {
    const hx = NODE_H[0], hy = NODE_H[1], hz = NODE_H[2], cc = NODE_C;
    const V = []; for (let b = 0; b < 8; b++) V.push(proj([cc[0] + (b & 1 ? hx : -hx), cc[1] + (b & 2 ? hy : -hy), cc[2] + (b & 4 ? hz : -hz)]));
    const F = [[[1, 3, 7, 5], [1, 0, 0]], [[0, 4, 6, 2], [-1, 0, 0]], [[2, 6, 7, 3], [0, 1, 0]], [[0, 1, 5, 4], [0, -1, 0]], [[4, 5, 7, 6], [0, 0, 1]], [[0, 2, 3, 1], [0, 0, -1]]];
    const cd = proj(cc).d;
    F.forEach(([ix, n]) => {
      if (rotN(n)[2] <= 0) return;
      const lit = 0.55 + 0.45 * clamp(dot(n, LIGHT), 0, 1), col = rgb([70, 84, 104], lit * 1.15);
      items.push({ z: cd - 0.02, f() { ctx.beginPath(); ix.forEach((k, m) => m ? ctx.lineTo(V[k].x, V[k].y) : ctx.moveTo(V[k].x, V[k].y)); ctx.closePath(); ctx.fillStyle = col; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.fill(); ctx.stroke(); } });
    });
  }

  /* ----- สายหัววัด → Node ----- */
  const nodeTop = [NODE_C[0] + 0.09, NODE_C[1] - 0.02, NODE_C[2] + 0.05];
  SCENE.leaves.forEach((lf, li) => lf.probes.forEach((pr, k) => {
    const a = nodeTop, b = pr.pos, m = mul(add(a, b), 0.5); m[1] -= 0.16 + 0.04 * k;
    let prev = proj(a);
    for (let s = 1; s <= 12; s++) {
      const t = s / 12, u = 1 - t;
      const q = [0, 1, 2].map(i => u * u * a[i] + 2 * u * t * m[i] + t * t * b[i]);
      const cur = proj(q), p0 = prev; prev = cur;
      items.push({ z: (p0.d + cur.d) / 2 - 0.04, f() {
        ctx.strokeStyle = k === 2 ? 'rgba(150,160,175,.8)' : 'rgba(60,70,85,.75)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(cur.x, cur.y); ctx.stroke();
      } });
    }
  }));

  items.sort((a, b) => b.z - a.z);
  items.forEach(it => it.f());

  /* ----- หัววัด ----- */
  const scr = [];
  SCENE.leaves.forEach((lf, li) => lf.probes.forEach((pr, k) => {
    const p = proj(pr.pos), x = App.vals[li][k];
    const vis = pr.side === 0 ? true : rotN(pr.n)[2] * pr.side > 0;
    scr.push({ x: p.x, y: p.y, k: p.k, li, kind: k, vis, val: x, r: clamp(0.05 * p.k, 5.5, 13) });
  }));
  const colOf = x => x.status === 'ok' ? ramp(x.v, st) : [150, 158, 172];
  const bead = (s, ghost) => {
    const c = colOf(s.val), hv = App.hover === s.li * 3 + s.kind;
    if (hv) { ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 6, 0, 7); ctx.fillStyle = rgba(c, 0.25); ctx.fill(); }
    ctx.save();
    if (ghost) { ctx.globalAlpha = 0.9; }
    ctx.beginPath();
    if (s.kind === 2) rr(ctx, s.x - s.r - 1, s.y - s.r - 1, 2 * s.r + 2, 2 * s.r + 2, 3); else ctx.arc(s.x, s.y, ghost ? s.r + 3 : s.r, 0, 7);
    if (ghost) {
      ctx.fillStyle = rgba(c, 0.28); ctx.fill(); ctx.setLineDash([3, 3]); ctx.lineWidth = 2; ctx.strokeStyle = rgb(c, 0.85); ctx.stroke();
    } else {
      const g = ctx.createRadialGradient(s.x - s.r * 0.35, s.y - s.r * 0.4, 1, s.x, s.y, s.r * 1.1);
      g.addColorStop(0, rgb(mixC(c, [255, 255, 255], 0.55))); g.addColorStop(1, rgb(c, 0.92));
      ctx.fillStyle = g; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
    }
    ctx.restore();
    if (s.val.status !== 'ok') {          // ไม่ใช้สีอย่างเดียว: หลุด = ×, ผิดปกติ = !
      ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(s.r * 1.3)}px ${C.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.val.status === 'lost' ? '×' : '!', s.x, s.y + 0.5);
    }
  };
  scr.filter(s => !s.vis).forEach(s => bead(s, true));
  scr.filter(s => s.vis).forEach(s => bead(s, false));

  /* ----- ป้ายชื่อใบ / Node ----- */
  ctx.font = `600 12px ${C.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tag = (txt, x, y, color) => { ctx.lineWidth = 4; ctx.strokeStyle = C.surface; ctx.lineJoin = 'round'; ctx.strokeText(txt, x, y); ctx.fillStyle = color; ctx.fillText(txt, x, y); };
  SCENE.leaves.forEach((lf, li) => { const p = proj(lf.tip); tag(`ใบ ${li + 1}`, p.x, p.y + 12, C.muted); });
  { const p = proj(NODE_C); tag(`Node · ${NODES[App.node].name}`, p.x, p.y - 22, C.text); }

  /* ----- ป้ายค่า ณ จุด ----- */
  const labels = scr.map((s, idx) => {
    const x = s.val;
    const l1 = `c${NODES[App.node].ch[s.li][s.kind]} ${KIND[s.kind]}`;
    const l2 = x.status === 'lost' ? 'หลุด' : x.status === 'abn' ? `ผิดปกติ ${fv(x.v)}` : `${fv(x.v)}°C`;
    ctx.font = `500 12px ${C.font}`; const w1 = ctx.measureText(l1).width;
    ctx.font = `700 14px ${C.font}`; const w2 = ctx.measureText(l2).width;
    const short = `${KIND_S[s.kind]} ${x.status === 'lost' ? 'หลุด' : x.status === 'abn' ? '! ' + fv(x.v) : fv(x.v) + '°'}`;
    ctx.font = `700 13px ${C.font}`; const ws = ctx.measureText(short).width;
    const w = narrow ? ws + 14 : Math.max(w1, w2) + 20, h = narrow ? 24 : 40;
    const right = s.li === 1, lx = right ? s.x + 20 : s.x - 20 - w;
    const ly = s.kind === 0 ? s.y - h - 14 : s.kind === 1 ? s.y + 14 : s.y - h / 2;
    return { s, idx, l1, l2, short, w, h, x: lx, y: ly };
  });
  // กันป้ายซ้อน: ดันแนวตั้งซ้ำ ๆ
  for (let pass = 0; pass < 6; pass++) {
    labels.sort((a, b) => a.y - b.y);
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i], b = labels[j];
      if (a.x < b.x + b.w + 4 && b.x < a.x + a.w + 4 && a.y < b.y + b.h + 4 && b.y < a.y + a.h + 4) b.y = a.y + a.h + 4;
    }
  }
  labels.forEach(L => { L.x = clamp(L.x, 4, W - L.w - 4); L.y = clamp(L.y, 4, H - L.h - 4); });
  labels.forEach(L => {
    const s = L.s, hv = App.hover === s.li * 3 + s.kind, c = colOf(s.val);
    const ex = s.x < L.x ? L.x : s.x > L.x + L.w ? L.x + L.w : s.x, ey = s.y < L.y ? L.y : s.y > L.y + L.h ? L.y + L.h : s.y;
    ctx.save(); ctx.setLineDash(s.vis ? [] : [3, 3]); ctx.strokeStyle = hv ? C.text : C.muted; ctx.globalAlpha = hv ? 1 : 0.7; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(ex, ey); ctx.stroke(); ctx.restore();
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
    rr(ctx, L.x, L.y, L.w, L.h, 9); ctx.fillStyle = C.surface; ctx.fill(); ctx.restore();
    rr(ctx, L.x, L.y, L.w, L.h, 9); ctx.lineWidth = hv ? 2 : 1; ctx.strokeStyle = hv ? C.accent : C.line; ctx.stroke();
    ctx.beginPath(); ctx.fillStyle = rgb(c); ctx.arc(L.x + 9, L.y + L.h / 2, 3.5, 0, 7); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    if (narrow) { ctx.font = `700 13px ${C.font}`; ctx.fillStyle = C.text; ctx.fillText(L.short, L.x + 17, L.y + L.h / 2 + 0.5); }
    else {
      ctx.font = `500 12px ${C.font}`; ctx.fillStyle = C.muted; ctx.fillText(L.l1, L.x + 17, L.y + 12);
      ctx.font = `700 14px ${C.font}`; ctx.fillStyle = C.text; ctx.fillText(L.l2, L.x + 17, L.y + 28);
    }
  });
  App.scr = scr;
}

function request() { if (!App.raf) App.raf = requestAnimationFrame(draw); }

/* ============================================================
   โต้ตอบ
   ============================================================ */
function setHover(i) {
  if (App.hover === i) return;
  App.hover = i;
  document.querySelectorAll('#v3read .v3-row').forEach(r => r.classList.toggle('hl', +r.dataset.p === i));
  request();
}
function goView(name) {
  const to = PRESET[name]; if (!to) return;
  const from = { az: App.view.az, el: App.view.el };
  let daz = to.az * D2R - from.az; daz = Math.atan2(Math.sin(daz), Math.cos(daz));   // ทางสั้นสุด
  const del = to.el * D2R - from.el;
  cancelAnimationFrame(App.tween);
  document.querySelectorAll('#viewSeg button').forEach(b => b.setAttribute('aria-selected', b.dataset.v === name));
  if (reduceMotion) { App.view.az = from.az + daz; App.view.el = from.el + del; request(); return; }
  const t0 = performance.now(), dur = 450;
  const step = now => {
    const t = clamp((now - t0) / dur, 0, 1), e = t * t * (3 - 2 * t);
    App.view.az = from.az + daz * e; App.view.el = from.el + del * e; draw();
    if (t < 1) App.tween = requestAnimationFrame(step);
  };
  App.tween = requestAnimationFrame(step);
}
function clearPresetSel() { document.querySelectorAll('#viewSeg button').forEach(b => b.setAttribute('aria-selected', 'false')); }
function spinLoop(now) {
  if (!App.spin) return;
  const dt = Math.min(0.05, (now - (App.last || now)) / 1000); App.last = now;
  App.view.az += dt * 0.35; draw();
  requestAnimationFrame(spinLoop);
}

function init() {
  const cv = $('cv3d');
  $('nodeSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-n]'); if (!b) return;
    App.node = +b.dataset.n;
    $('nodeSeg').querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', x === b));
    refreshAll();
  });
  $('viewSeg').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) goView(b.dataset.v); });
  $('v3zin').onclick = () => { App.view.zoom = clamp(App.view.zoom * 1.25, 0.6, 3); request(); };
  $('v3zout').onclick = () => { App.view.zoom = clamp(App.view.zoom / 1.25, 0.6, 3); request(); };
  $('v3spin').addEventListener('change', e => { App.spin = e.target.checked; App.last = 0; if (App.spin) { clearPresetSel(); requestAnimationFrame(spinLoop); } });
  $('v3t').addEventListener('input', e => { App.off = +e.target.value; refreshAll(); });
  $('v3now').onclick = () => { $('v3t').value = 0; App.off = 0; refreshAll(); };
  $('v3read').addEventListener('pointerover', e => { const r = e.target.closest('.v3-row'); if (r) setHover(+r.dataset.p); });
  $('v3read').addEventListener('pointerleave', () => setHover(-1));

  let drag = null;
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, az: App.view.az, el: App.view.el, touch: e.pointerType === 'touch' }; cv.setPointerCapture(e.pointerId); cancelAnimationFrame(App.tween); cv.classList.add('grab'); });
  cv.addEventListener('pointermove', e => {
    if (drag) {
      App.view.az = drag.az + (e.clientX - drag.x) * 0.009;
      if (!drag.touch) App.view.el = clamp(drag.el + (e.clientY - drag.y) * 0.008, -85 * D2R, 88 * D2R);
      clearPresetSel(); request(); return;
    }
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = -1, bd = 18;
    App.scr.forEach((s, i) => { const d = Math.hypot(s.x - mx, s.y - my); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  });
  const end = () => { drag = null; cv.classList.remove('grab'); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { if (!drag) setHover(-1); });
  cv.addEventListener('dblclick', () => { App.view.zoom = 1; goView('iso'); });
  cv.addEventListener('keydown', e => {
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return;
    e.preventDefault(); App.view.az += k[0] * 8 * D2R; App.view.el = clamp(App.view.el + k[1] * 8 * D2R, -85 * D2R, 88 * D2R); clearPresetSel(); request();
  });
  new ResizeObserver(request).observe($('v3stage'));
  const hv = /view=(\w+)/.exec(location.hash); if (hv && PRESET[hv[1]]) { App.view.az = PRESET[hv[1]].az * D2R; App.view.el = PRESET[hv[1]].el * D2R; document.querySelectorAll('#viewSeg button').forEach(b => b.setAttribute('aria-selected', b.dataset.v === hv[1])); }
}

function refreshAll() { if (!App.D) return; computeVals(); renderReadout(); renderGauge(); request(); }

window.Leaf3D = {
  update(D_, settings) {
    const first = !App.D; App.D = D_; App.st = settings;
    $('v3t').min = -Math.min(288, D_.n - 1);
    if (first) init();
    refreshAll();
  },
  redraw() { request(); },
};
})();
