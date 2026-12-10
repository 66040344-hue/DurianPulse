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

function indexesIn(r) {
  const S = state.S, out = [];
  for (let i = 0; i < S.n; i++) if (S.t[i] >= r.x0 && S.t[i] <= r.x1) out.push(i);
  return out;
}
/* ความครบถ้วนของข้อมูล = รอบที่ได้รับ / รอบที่ควรมีจนถึงตอนนี้ */
function coverage(r) {
  const expected = Math.floor((Math.min(Date.now(), r.x1) - r.x0) / (state.config.log_s * 1000));
  const got = indexesIn(r).filter(i => state.S.count[i] != null).length;
  return { got, expected: Math.max(expected, got), pct: expected > 0 ? Math.min(100, got / expected * 100) : null };
}
const todayRange = () => ({ x0: dayStart(Date.now()), x1: dayStart(Date.now()) + DAY });
function xRange() {
  return state.range === 1 ? todayRange() : { x0: Date.now() - state.range * DAY, x1: Date.now() };
}
const logMin = () => Math.round(state.config.log_s / 60);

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
}

/* ============================================================
   หน้า "ตอนนี้"
   ============================================================ */
function renderStation() {
  const cov = coverage(todayRange()), cal = calibrationText();
  const item = (k, v, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><dt>${k}</dt><dd>${v}</dd></div>`;
  $('station').innerHTML =
    item('สถานี', esc(window.WL_CONFIG?.deviceId || 'tree01')) +
    item('รอบบันทึก', `${logMin()} นาที`) +
    item('ข้อมูลวันนี้', cov.pct == null ? '—' : `${cov.pct.toFixed(0)}% <small>${cov.got}/${cov.expected} รอบ</small>`) +
    item('สอบเทียบ NTC', cal.short, cal.ok ? '' : 'flag');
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
  }
  list.sort((x, y) => y.lv - x.lv);
  $('alerts').innerHTML = list.map(w => `<a href="#${w.go}" class="l${w.lv}"><b>${w.lv === 2 ? 'ด่วน' : 'เตือน'}</b>${esc(w.text)}</a>`).join('');
}

/* เส้นย่อของผิวบนใบวันนี้ ช่วงข้อมูลขาดเว้นว่าง */
function sparkline(key, color) {
  const r = todayRange(), idx = indexesIn(r), S = state.S, W = 160, H = 34;
  const vals = idx.map(i => S.avg[key][i]).filter(v => v != null);
  if (vals.length < 2) return '<p class="spark-empty">ยังไม่มีกราฟของวันนี้</p>';
  const lo = Math.min(...vals) - 1, hi = Math.max(...vals, cfg().leafRisk) + 1;
  const x = t => ((t - r.x0) / DAY * W).toFixed(1), y = v => (H - (v - lo) / (hi - lo) * H).toFixed(1);
  let d = '', pen = false;
  idx.forEach(i => {
    const v = S.avg[key][i];
    if (v == null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(S.t[i])} ${y(v)}`; pen = true;
  });
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">` +
    `<line x1="0" x2="${W}" y1="${y(cfg().leafRisk)}" y2="${y(cfg().leafRisk)}"/><path d="${d}" style="stroke:${color}"/></svg>`;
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
function renderLeafCards() {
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
/* ย่อจุดสำหรับช่วงยาว โดยคงช่องว่างของข้อมูล */
function bucketize(arrays, r, useMax, maxPts = 480) {
  const idx = indexesIn(r), step = Math.max(1, Math.ceil(idx.length / maxPts)), out = { t: [] };
  for (const k in arrays) out[k] = [];
  for (let s = 0; s < idx.length; s += step) {
    const part = idx.slice(s, s + step);
    out.t.push(state.S.t[part[0]]);
    for (const k in arrays) out[k].push((useMax ? maxOf : meanOf)(part.map(i => arrays[k][i])));
  }
  return out;
}

function leafChart(hostId, r, surface, stat, height) {
  const S = state.S, st = cfg(), useMax = stat === 'max', src = useMax ? S.max : S.avg;
  const arrays = Object.fromEntries(LEAVES.map((lf, i) => ['l' + i, src[lf[surface]]]));
  arrays.air = src.t_air;
  const B = bucketize(arrays, r, useMax);
  const [lo, hi] = extent(...Object.keys(arrays).map(k => B[k]));
  const lines = surface === 'top' ? [
    { y: st.leafWatch, label: `${st.leafWatch}°C เฝ้าระวัง`, color: 'var(--th1)' },
    { y: st.leafRisk, label: `${st.leafRisk}°C เสี่ยงไหม้`, color: 'var(--th2)' },
    { y: st.leafSevere, label: `${st.leafSevere}°C รุนแรง`, color: 'var(--th3)' },
  ] : [];
  drawChart($(hostId), {
    height, x0: r.x0, x1: r.x1, times: B.t, aria: `กราฟอุณหภูมิ${NTC_PLACE[surface]} 4 ใบเทียบอากาศ`, lines,
    axes: { l: { min: isFinite(lo) ? Math.floor(lo - 1) : 20, max: Math.ceil(Math.max(isFinite(hi) ? hi + 1.5 : 40, surface === 'top' ? st.leafSevere + 1.5 : 0)), unit: '°C' } },
    series: [{ name: 'อากาศ', color: 'var(--air)', v: B.air, fmt: f1, w: 1.8, dash: '5 4' },
      ...LEAVES.map((_, i) => ({ name: `ใบ ${i + 1}`, color: `var(--s${i + 1})`, v: B['l' + i], fmt: f1 }))],
    markers: state.notes.map(n => ({ t: n.t, text: `${dmon(n.t)} ${hhmm(n.t)} — ${n.text}` })),
  });
  return maxOf(LEAVES.map((_, i) => maxOf(B['l' + i])));
}
const leafLegend = () => LEAVES.map((_, i) => legendItem(`var(--s${i + 1})`, `ใบ ${i + 1}`)).join('') + legendItem('var(--air)', 'อากาศ', 'dash') +
  (state.notes.length ? '<span><b style="color:#c2410c">▼</b> บันทึก</span>' : '');

function renderNowChart() {
  const r = todayRange(), cov = coverage(r);
  $('lNow').innerHTML = leafLegend();
  const peak = leafChart('chNow', r, 'top', 'avg', 280);
  if (peak != null) $('tNow').textContent = `ผิวบนใบวันนี้ สูงสุดเฉลี่ย ${peak.toFixed(1)}°C`;
  $('sNow').textContent = `ค่าเฉลี่ยราย ${logMin()} นาที จาก ${cov.got} รอบ`;
}

function simpleChart(id, r, series, axis, extra = {}) {
  const B = bucketize(Object.fromEntries(series.map((s, i) => ['k' + i, s.values])), r, false);
  const [lo, hi] = extent(...series.map((_, i) => B['k' + i]));
  const ax = axis.min != null && axis.max != null ? axis : { ...padDomain(lo, hi, axis.minSpan || 2), ...axis };
  if (axis.max == null && axis.min != null) ax.max = isFinite(hi) ? Math.max(hi * 1.1, axis.min + (axis.minSpan || 1)) : axis.min + (axis.minSpan || 1);
  drawChart($(id), {
    height: extra.height || 220, x0: r.x0, x1: r.x1, times: B.t, aria: extra.aria || id, axes: { l: ax },
    lines: extra.lines, bands: extra.bands,
    series: series.map((s, i) => ({ name: s.name, color: s.color, v: B['k' + i], fmt: s.fmt, area: s.area })),
  });
  return { lo, hi };
}

const dailyDays = () => Math.max(7, state.range);   // กราฟรายวันดูอย่างน้อย 7 วัน
function deltaSeries() {
  return state.S.t.map((_, i) => underMinusAir(k => state.S.avg[k][i]));
}
function daily() {
  const S = state.S, dT = deltaSeries(), days = new Map();
  for (let i = 0; i < S.n; i++) {
    if (S.count[i] == null) continue;
    const d = dayStart(S.t[i]), h = hourOf(S.t[i]);
    if (!days.has(d)) days.set(d, { d, mid: [], heat: null });
    const o = days.get(d);
    if (S.heat[i] != null) o.heat = Math.max(o.heat ?? 0, S.heat[i]);
    if (dT[i] != null && h >= 11 && h < 14 && S.avg.lux[i] >= cfg().luxMin && S.avg.rh[i] != null && S.avg.rh[i] <= 95) o.mid.push(dT[i]);
  }
  return [...days.values()].filter(o => o.d > Date.now() - dailyDays() * DAY).map(o => ({ d: o.d, heat: o.heat, mid: meanOf(o.mid), midN: o.mid.length }));
}
function dayChart(id, days, key, color, name, unit, fmtV) {
  const v = days.map(o => o[key]), [a, b] = extent(v);
  const axis = key === 'heat' ? { min: 0, max: isFinite(b) ? Math.max(30, b * 1.15) : 30, unit } : { ...padDomain(a, b, 2), unit, tick: x => x.toFixed(1) };
  const r = xRange();
  drawChart($(id), {
    height: 220, x0: days.length ? days[0].d : r.x0, x1: days.length ? days[days.length - 1].d + DAY : r.x1,
    times: days.map(o => o.d + 12 * HOUR), aria: name, axes: { l: axis }, series: [{ name, color, v, fmt: fmtV, dots: true }],
  });
}

function renderStats(r) {
  const S = state.S, idx = indexesIn(r);
  const rows = LEAVES.map((lf, i) => {
    const top = idx.map(k => S.avg[lf.top][k]), under = idx.map(k => S.avg[lf.under][k]);
    const both = idx.map(k => S.avg[lf.top][k] != null && S.avg[lf.under][k] != null ? S.avg[lf.top][k] - S.avg[lf.under][k] : null);
    let peak = null;
    idx.forEach(k => { const v = S.max[lf.top][k]; if (v != null && (!peak || v > peak.v)) peak = { v, t: S.t[k] }; });
    return `<tr><td><span class="who s${i + 1}"></span><b>ใบ ${i + 1}</b></td><td class="num">${fmt(meanOf(top), 2)}</td><td class="num">${fmt(peak?.v, 2)}</td>` +
      `<td>${peak ? `${dmon(peak.t)} ${hhmm(peak.t)}` : '—'}</td><td class="num">${fmt(meanOf(under), 2)}</td><td class="num">${signed(meanOf(both), 2)}</td>` +
      `<td class="num">${top.filter(v => v != null).length}</td></tr>`;
  }).join('');
  $('stats').innerHTML = `<thead><tr><th>ใบ</th><th class="r">บนใบเฉลี่ย °C</th><th class="r">บนใบสูงสุด °C</th><th>เวลาที่สูงสุด</th><th class="r">ใต้ใบเฉลี่ย °C</th><th class="r">บน−ใต้ เฉลี่ย</th><th class="r">n</th></tr></thead><tbody>${rows}</tbody>`;
  $('sStats').textContent = `คำนวณจากรอบบันทึกในช่วงที่เลือก n = จำนวนรอบที่หัวบนใบมีค่า`;
}

function renderHistory() {
  const S = state.S, st = cfg(), r = xRange(), cov = coverage(r);
  const label = state.range === 1 ? 'วันนี้' : `${state.range} วันล่าสุด`;
  $('coverage').innerHTML = cov.pct == null ? 'ยังไม่มีข้อมูล' : `ข้อมูลครบ <b>${cov.pct.toFixed(1)}%</b> (${cov.got.toLocaleString('th-TH')} จาก ${cov.expected.toLocaleString('th-TH')} รอบ)`;

  if (state.tab === 'heat') {
    $('lMain').innerHTML = leafLegend();
    const peak = leafChart('chMain', r, state.surface, state.stat, 320);
    const place = NTC_PLACE[state.surface];
    $('tMain').textContent = peak == null ? `อุณหภูมิ${place}เทียบอากาศ` : `${place}ร้อนสุด ${peak.toFixed(1)}°C ${label}`;
    $('sMain').textContent = `${state.stat === 'max' ? 'ค่าสูงสุด' : 'ค่าเฉลี่ย'}ของแต่ละรอบ ${logMin()} นาที อากาศจาก SHT31`;
    renderStats(r);
    const days = daily();
    $('tHeat').textContent = `ใบเกิน ${st.leafRisk}°C ${days.filter(o => o.heat > 0).length} จาก ${days.length} วัน`;
    dayChart('chHeat', days, 'heat', 'var(--th2)', 'นาทีสะสม', 'นาที', v => Math.round(v) + ' นาที');
  } else if (state.tab === 'delta') {
    const bands = []; for (let d = dayStart(r.x0); d < r.x1; d += DAY) bands.push([d + 11 * HOUR, d + 14 * HOUR]);
    const dr = simpleChart('chDelta', r, [{ name: 'ใต้ใบ − อากาศ', color: 'var(--ink2)', values: deltaSeries(), fmt: v => signed(v) + '°C' }],
      { unit: '°C', minSpan: 4 }, { height: 260, bands, lines: [{ y: 0, label: 'เท่าอากาศ', color: 'var(--muted)' }] });
    $('tDelta').textContent = isFinite(dr.hi) ? `ใต้ใบต่างจากอากาศ ${signed(dr.lo)} ถึง ${signed(dr.hi)}°C` : 'ใต้ใบเทียบอากาศ';
    const days = daily(), mids = days.filter(o => o.mid != null), last = mids[mids.length - 1];
    $('tMid').textContent = last ? `กลางวันล่าสุด (${dmon(last.d)}) ใต้ใบ ${signed(last.mid)}°C เทียบอากาศ` : 'ยังไม่มีช่วงกลางวันที่เข้าเงื่อนไข';
    $('sMid').textContent = `เฉลี่ย 11:00–14:00 เฉพาะรอบที่แสง ≥ ${st.luxMin.toLocaleString('th-TH')} lux และ RH ≤ 95% มี ${mids.length} วันที่เข้าเงื่อนไข`;
    dayChart('chMid', days, 'mid', 'var(--ink2)', 'ใต้ใบ − อากาศ (กลางวัน)', '°C', v => signed(v) + '°C');
  } else {
    $('lAir').innerHTML = legendItem('var(--ink2)', 'SHT31') + legendItem('var(--s1)', 'เหนือใบ 1 (c2)');
    simpleChart('chAir', r, [
      { name: 'อากาศ (SHT31)', color: 'var(--ink2)', values: S.avg.t_air, fmt: f1 },
      { name: 'เหนือใบ 1', color: 'var(--s1)', values: S.avg.c2, fmt: f1 }], { unit: '°C' });
    simpleChart('chRh', r, [{ name: 'RH', color: 'var(--ink2)', values: S.avg.rh, fmt: v => v.toFixed(0) + '%' }], { min: 20, max: 100, unit: '%' });
    simpleChart('chVpd', r, [{ name: 'VPD', color: 'var(--ink2)', values: S.avg.vpd, fmt: v => v.toFixed(2) + ' kPa' }], { min: 0, minSpan: 3, unit: 'kPa' });
    simpleChart('chLux', r, [{ name: 'แสง', color: 'var(--ink2)', values: S.avg.lux, fmt: v => Math.round(v).toLocaleString('th-TH') + ' lux', area: true }],
      { min: 0, minSpan: 100000, unit: 'lux', tick: v => v / 1000 + 'k' });
    simpleChart('chSoil', r, [{ name: 'อุณหภูมิดิน', color: 'var(--ink2)', values: S.avg.t_soil, fmt: f1 }], { unit: '°C', minSpan: 4 });
    simpleChart('chBat', r, [{ name: 'แบตเตอรี่', color: 'var(--ink2)', values: S.avg.vbat, fmt: v => v.toFixed(2) + ' V' }], { min: 11, max: 15, unit: 'V' },
      { lines: [{ y: st.vbatWarn, label: `${st.vbatWarn} V`, color: 'var(--th1)' }, { y: st.vbatCrit, label: `${st.vbatCrit} V`, color: 'var(--th2)' }] });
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
