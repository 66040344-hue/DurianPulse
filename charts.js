/* กราฟ SVG เขียนเอง (ยกมาจากต้นแบบ v1) ใช้ตัวช่วยจาก data.js */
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
    if (sr.dots) segs.forEach(sg => sg.forEach(p => { body += `<circle class="pt" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4.5" style="fill:${sr.color}"/>`; }));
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
