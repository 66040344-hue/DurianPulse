/* ============================================================
   สอบเทียบ NTC แบบจุดเดียว: ทุกหัวอยู่ในน้ำเดียวกัน
   ค่าชดเชยใหม่ = ค่าชดเชยเดิม + (ค่าอ้างอิง − ค่าเฉลี่ยที่หัวนั้นอ่านได้)
   เฟิร์มแวร์บวกค่าชดเชยให้แล้วก่อนส่ง จึงต้องบวกสะสมกับค่าเดิม
   ============================================================ */
const CAL_LIMIT = 5;          // ช่วงที่เฟิร์มแวร์ยอมรับ (settings.cpp)
const CAL_SD_MAX = 0.15;      // ส่วนเบี่ยงเบนเกินนี้ถือว่ายังไม่นิ่ง
const CAL_WAIT_S = 360;       // เครื่องอ่าน config ทุก 5 นาที ต้องรอให้ค่าชดเชยล่าสุดถูกใช้ก่อน

/* คำนวณล้วน ๆ ไม่แตะหน้าจอ: samples = [{c0:.., c1:..}, ...] */
function computeCalibration(samples, offsets, refInput) {
  const stats = NTC.map(k => {
    const v = samples.map(s => leafOk(numOrNull(s[k]))).filter(x => x != null);
    if (v.length < samples.length * 0.8) return { k, mean: null };
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
    return { k, mean, sd };
  });
  const means = stats.filter(s => s.mean != null).map(s => s.mean);
  if (!means.length) return null;
  const water = means.reduce((a, b) => a + b, 0) / means.length;
  const ref = refInput ?? water;
  stats.forEach(s => {
    s.old = offsets?.[s.k] ?? 0;
    s.next = s.mean == null ? s.old : Math.round((s.old + ref - s.mean) * 100) / 100;
    s.problem = s.mean == null ? 'ไม่มีค่า' : Math.abs(s.next) > CAL_LIMIT ? 'ต่างเกิน 5°C' : s.sd > CAL_SD_MAX ? 'ยังไม่นิ่ง' : '';
  });
  return {
    stats, ref, water, usedRef: refInput != null, n: samples.length,
    spread: Math.max(...means) - Math.min(...means),
    blocked: stats.some(s => s.problem === 'ต่างเกิน 5°C'),
  };
}

const Calib = (() => {
  let run = null, result = null, demoTimer = 0;

  function setRunning(on) {
    $('calStart').hidden = on;
    $('calCancel').hidden = !on;
    $('calProg').hidden = !on;
  }
  function stop() {
    clearInterval(demoTimer);
    run = null;
    setRunning(false);
  }
  function clearResult() {
    result = null;
    $('calTable').innerHTML = '';
    $('calSave').hidden = true;
  }

  function start() {
    clearResult();
    const since = Date.now() / 1000 - (state.config.offset_ts || 0);
    if (!DEMO && since < CAL_WAIT_S) {
      $('calMsg').textContent = `เพิ่งแก้ค่าชดเชย รออีก ${Math.ceil((CAL_WAIT_S - since) / 60)} นาทีให้เครื่องรับค่าใหม่ก่อน`;
      return;
    }
    if (!DEMO && (ageMin() == null || ageMin() > staleLimits().crit)) {
      $('calMsg').textContent = 'อุปกรณ์ยังไม่ออนไลน์ จึงเก็บค่าไม่ได้';
      return;
    }
    const ref = $('calRef').value === '' ? null : Number($('calRef').value);
    run = { n: Number($('calN').value), ref, samples: [], lastTs: state.latest?.ts || 0, offsets: { ...(state.config.offset || {}) } };
    $('calProg').max = run.n;
    $('calProg').value = 0;
    setRunning(true);
    $('calMsg').textContent = DEMO ? 'จำลองน้ำ 30°C กำลังเก็บค่า…'
      : `กำลังเก็บค่า รอบใหม่มาทุก ${state.config.latest_s} วินาที เปิดหน้านี้ค้างไว้`;
    if (DEMO) {
      const bias = [0.42, -0.31, 0.12, -0.08, 0.27, -0.45, 0.05, 0.19, -0.22];
      demoTimer = setInterval(() => {
        const s = {};
        NTC.forEach((k, i) => { s[k] = 30 + bias[i] + (run.offsets[k] ?? 0) + (Math.random() - 0.5) * 0.06; });
        add(s);
      }, 500);
    }
  }

  function add(sample) {
    if (!run) return;
    run.samples.push(sample);
    $('calProg').value = run.samples.length;
    if (run.samples.length >= run.n) finish();
  }
  /* เรียกทุกครั้งที่ได้ latest ใหม่จาก Firebase นับเฉพาะรอบที่เวลาเปลี่ยน */
  function onLatest(latest) {
    if (!run || DEMO || !latest?.ts || latest.ts <= run.lastTs) return;
    run.lastTs = latest.ts;
    add(latest);
  }

  function finish() {
    const r = computeCalibration(run.samples, run.offsets, run.ref);
    stop();
    if (!r) { $('calMsg').textContent = 'ไม่มีหัววัดที่อ่านค่าได้ ตรวจสายก่อน'; return; }
    result = r;
    $('calTable').innerHTML = `<thead><tr><th>ช่อง</th><th class="r">อ่านได้เฉลี่ย °C</th><th class="r">SD</th><th class="r">ชดเชยเดิม</th><th class="r">ชดเชยใหม่</th><th>หมายเหตุ</th></tr></thead><tbody>` +
      r.stats.map(s => `<tr><td><b>${s.k}</b></td><td class="num">${fmt(s.mean, 2)}</td><td class="num">${s.mean == null ? '—' : s.sd.toFixed(2)}</td>` +
        `<td class="num">${signed(s.old, 2)}</td><td class="num"><b>${signed(s.next, 2)}</b></td><td>${s.problem ? chip('warn', s.problem) : ''}</td></tr>`).join('') + '</tbody>';
    $('calMsg').textContent = `ค่าอ้างอิง ${r.ref.toFixed(2)}°C (${r.usedRef ? 'เทอร์มอมิเตอร์' : 'ค่าเฉลี่ยของทุกหัว'}) หัวต่างกันสูงสุดก่อนปรับ ${r.spread.toFixed(2)}°C` +
      (r.blocked ? ' มีหัวต่างเกินช่วงที่เครื่องรับได้ ตรวจว่าจุ่มครบทุกหัวแล้วทำใหม่' : '');
    $('calSave').hidden = r.blocked;
  }

  async function save() {
    if (!result) return;
    const now = Math.floor(Date.now() / 1000);
    const offset = Object.fromEntries(result.stats.map(s => [s.k, s.next]));
    const prev = offsetsOf(Object.fromEntries(result.stats.map(s => [s.k, s.old])));
    const cal = { ts: now, n: result.n, water: r2(result.ref), spread: r2(result.spread), manual: false };
    $('calMsg').textContent = 'กำลังบันทึก…';
    try {
      // cal_log เก็บค่าก่อนและหลัง แสดงเป็นหมุดบนกราฟ ให้รู้ว่าช่วงไหนหัววัดแช่น้ำและค่าชดเชยเปลี่ยนเมื่อไร
      const warn = await saveDeviceConfig({ offset, offset_ts: now, cal }, { ...cal, thermo: result.usedRef, offset, prev });
      clearResult();
      $('calMsg').textContent = (DEMO ? 'บันทึกในโหมดจำลองแล้ว' : 'บันทึกแล้ว เครื่องจะใช้ค่าใหม่ภายใน 5 นาที ค่าช่วงที่แช่น้ำยังอยู่ในประวัติ') + (warn ? NOLOG_TEXT : '');
    } catch (e) {
      $('calMsg').textContent = 'บันทึกไม่ได้: ' + e.message;
    }
  }

  function init() {
    $('calStart').onclick = start;
    $('calCancel').onclick = () => { stop(); $('calMsg').textContent = 'ยกเลิกแล้ว'; };
    $('calSave').onclick = save;
  }
  return { init, onLatest, running: () => !!run };
})();
