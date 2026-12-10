/* ============================================================
   ฉากสถานีอากาศในสวนทุเรียน
   สีท้องฟ้า ดวงอาทิตย์ และดวงจันทร์ใช้เวลาของเครื่องที่เปิดเว็บ (ไม่ใช่เวลาของข้อมูล)
   วาดเฉพาะอุปกรณ์ที่มีจริง: BH1750, SHT31, กล่อง ESP32 + แบตเตอรี่, DS18B20, หัววัดใบ
   ทดลองดูช่วงอื่นได้ด้วย ?hour=5.5
   ============================================================ */
const Weather = (() => {
  /* [ชั่วโมงเริ่ม, รหัส, ชื่อ] ก่อน 04:00 ถือเป็นค่ำของคืนก่อน */
  const PERIODS = [
    [4, 'predawn', 'เช้ามืด'], [6, 'morning', 'เช้า'], [9, 'late', 'สาย'], [11, 'noon', 'กลางวัน'],
    [13, 'afternoon', 'บ่าย'], [16, 'evening', 'เย็น'], [18, 'dusk', 'ก่อนค่ำ'], [19, 'night', 'ค่ำ'],
  ];
  const forced = parseFloat(new URLSearchParams(location.search).get('hour'));
  const periodAt = h => PERIODS.filter(p => h >= p[0]).pop() || PERIODS[PERIODS.length - 1];

  const n = v => v.toFixed(1);
  const rnd = (i, k) => hash(i + 1, k + 7);   // สุ่มแบบคงที่ ภาพเหมือนเดิมทุกครั้ง

  /* ใบทุเรียนรูปรี ปลายแหลม ชี้ไปตามมุม a (องศา) */
  const leaf = (x, y, len, a, cls) =>
    `<path class="${cls}" transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})" d="M0 0Q${n(len * .4)} ${n(-len * .27)} ${n(len)} 0Q${n(len * .4)} ${n(len * .27)} 0 0Z"/>`;

  function fruit(x, y, r) {
    let d = '';
    for (let i = 0; i < 28; i++) {
      const a = i / 28 * Math.PI * 2, k = i % 2 ? 1 : 1.2;
      d += `${i ? 'L' : 'M'}${n(x + Math.cos(a) * r * k)} ${n(y + Math.sin(a) * r * 1.22 * k)}`;
    }
    return `<path class="stem" d="M${x} ${n(y - r * 1.9)}L${x} ${n(y - r)}"/><path class="fruit" d="${d}Z"/>` +
      `<path class="spike" d="M${n(x - r * .45)} ${n(y - r * .3)}l${n(r * .22)} ${n(-r * .3)}l${n(r * .22)} ${n(r * .3)}M${n(x + r * .1)} ${n(y + r * .35)}l${n(r * .22)} ${n(-r * .3)}l${n(r * .22)} ${n(r * .3)}M${n(x - r * .4)} ${n(y + r * .7)}l${n(r * .2)} ${n(-r * .25)}l${n(r * .2)} ${n(r * .25)}"/>`;
  }

  /* ต้นทุเรียน: ลำต้นตรง กิ่งออกแนวราบเป็นชั้น ทรงพุ่มสามเหลี่ยม */
  function durianTree(cx) {
    const tiers = [[392, 178], [338, 160], [286, 134], [236, 108], [190, 80], [150, 50]];
    let back = '', branches = '', front = '', id = 0;
    tiers.forEach(([y, w], t) => {
      branches += `<path class="branch" d="M${cx} ${y - 8}Q${cx - w * .5} ${y - 20} ${cx - w * .92} ${y + 6}M${cx} ${y - 8}Q${cx + w * .5} ${y - 20} ${cx + w * .92} ${y + 6}"/>`;
      const count = Math.round(w / 3.4);
      for (let i = 0; i < count; i++, id++) {
        const u = (i / (count - 1)) * 2 - 1;
        const x = cx + u * w * .9 + (rnd(id, 1) - .5) * 22;
        const y0 = y - 14 * (1 - u * u) + (rnd(id, 2) - .5) * 26 + 4;
        const a = (u < 0 ? 180 - 18 : 18) + (rnd(id, 3) - .5) * 100 + (u < 0 ? -12 : 12);
        const pick = rnd(id, 4);
        const svg = leaf(x, y0, 24 + rnd(id, 5) * 18, a, pick < .14 ? 'lf-u' : pick < .55 ? 'lf-b' : 'lf-a');
        if (i % 2) front += svg; else back += svg;
      }
      for (let i = 0; i < 9; i++, id++) back += leaf(cx + (rnd(id, 6) - .5) * w * .7, y - 22 - rnd(id, 7) * 26, 30, rnd(id, 8) * 360, 'lf-a');
    });
    let crown = '';
    for (let i = 0; i < 12; i++) crown += leaf(cx + (rnd(i, 9) - .5) * 26, 128 + rnd(i, 10) * 24, 26, -90 + (rnd(i, 11) - .5) * 150, i % 3 ? 'lf-a' : 'lf-b');
    return `<g>${back}<path class="trunk" d="M${cx - 15} 484L${cx - 6} 300L${cx - 2} 140L${cx + 2} 140L${cx + 7} 300L${cx + 17} 484Z"/>` +
      `${branches}${front}${crown}` +
      fruit(cx - 46, 363, 14) + fruit(cx - 22, 372, 11) + fruit(cx + 62, 416, 15) + fruit(cx + 40, 308, 11) + fruit(cx + 86, 360, 10) + '</g>';
  }

  /* แนวต้นทุเรียนไกล ๆ */
  function orchardRow(y, size, gap, cls, seed) {
    let s = `<g class="${cls}">`;
    for (let i = 0, x = -10; x < 1220; i++, x += gap) {
      const h = size * (.8 + rnd(i, seed) * .45), w = h * .32, px = x + (rnd(i, seed + 1) - .5) * gap * .5;
      s += `<path d="M${n(px)} ${n(y - h)}Q${n(px + w * .5)} ${n(y - h * .72)} ${n(px + w * .6)} ${n(y - h * .62)}L${n(px + w * .4)} ${n(y - h * .62)}Q${n(px + w * 1.2)} ${n(y - h * .3)} ${n(px + w)} ${y - 6}Q${n(px)} ${y + 4} ${n(px - w)} ${y - 6}Q${n(px - w * 1.2)} ${n(y - h * .3)} ${n(px - w * .4)} ${n(y - h * .62)}L${n(px - w * .6)} ${n(y - h * .62)}Q${n(px - w * .5)} ${n(y - h * .72)} ${n(px)} ${n(y - h)}Z"/>`;
    }
    return s + '</g>';
  }

  function station() {
    const louvres = [0, 1, 2, 3, 4].map(i => `<path class="white" d="M${748} ${222 + i * 11}h30l6 8h-42z"/>`).join('');
    return `<g>
      <ellipse class="shade" cx="720" cy="482" rx="70" ry="9"/>
      <path class="guy" d="M720 190L650 480M720 190L792 480"/>
      <rect class="metal" x="715" y="128" width="10" height="354" rx="3"/>
      <rect class="metal" x="700" y="474" width="40" height="10" rx="3"/>
      <!-- BH1750 -->
      <rect class="box" x="704" y="122" width="32" height="12" rx="3"/>
      <path class="dome" d="M708 122a12 12 0 0 1 24 0z"/>
      <!-- แผงโซลาร์ -->
      <path class="metal" d="M718 170L678 178l2 5 38-6z"/>
      <path class="panel-f" d="M622 192L684 142L716 160L654 212Z"/>
      <path class="panel-c" d="M643 175L675 193M663 159L695 177M638 201L700 151"/>
      <!-- กระบังรังสี SHT31 -->
      <rect class="metal" x="724" y="244" width="22" height="6"/>
      <path class="white" d="M752 222a11 8 0 0 1 22 0z"/>${louvres}
      <!-- กล่อง ESP32 และแบตเตอรี่ -->
      <rect class="box" x="688" y="340" width="78" height="96" rx="7"/>
      <path class="lid" d="M696 350h62v76h-62z"/>
      <circle class="led" cx="748" cy="362" r="4"/>
      <path class="batt" d="M708 390h30v17h-30zM738 395h4v7h-4z"/>
      <path class="batt-f" d="M711 393h8v11h-8zM721 393h8v11h-8z"/>
    </g>`;
  }

  function scene() {
    let stars = '', flies = '', tufts = '', stones = '';
    for (let i = 0; i < 70; i++) stars += `<circle cx="${n(rnd(i, 20) * 1200)}" cy="${n(rnd(i, 21) * 270)}" r="${n(.7 + rnd(i, 22) * 1.2)}" opacity="${n(.4 + rnd(i, 23) * .6)}"/>`;
    for (let i = 0; i < 14; i++) flies += `<circle style="animation-delay:-${n(rnd(i, 30) * 6)}s" cx="${n(150 + rnd(i, 31) * 800)}" cy="${n(340 + rnd(i, 32) * 120)}" r="2.4"/>`;
    for (let i = 0; i < 90; i++) {
      const x = rnd(i, 40) * 1200, y = 428 + rnd(i, 41) * 62;
      tufts += `M${n(x)} ${n(y)}l-4 -9M${n(x)} ${n(y)}l1 -12M${n(x)} ${n(y)}l6 -8`;
    }
    for (let i = 0; i < 40; i++) stones += `<ellipse cx="${n(rnd(i, 50) * 1200)}" cy="${n(512 + rnd(i, 51) * 42)}" rx="${n(2 + rnd(i, 52) * 5)}" ry="${n(1.5 + rnd(i, 53) * 3)}"/>`;
    const cloud = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 40a24 24 0 0 1 26-24a34 34 0 0 1 62-8a28 28 0 0 1 44 16a17 17 0 0 1 4 34H16A17 17 0 0 1 0 40Z"/></g>`;

    return `<svg viewBox="0 0 1200 560" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="wsSky" x1="0" y1="0" x2="0" y2="1">
          <stop class="sk1" offset="0"/><stop class="sk2" offset=".55"/><stop class="sk3" offset="1"/>
        </linearGradient>
        <radialGradient id="wsMist"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
        <radialGradient id="wsGlow"><stop class="gl1" offset="0"/><stop class="gl2" offset="1"/></radialGradient>
      </defs>
      <rect width="1200" height="420" fill="url(#wsSky)"/>
      <g class="stars">${stars}</g>
      <g id="wsSun" class="sun"><circle r="110" fill="url(#wsGlow)"/><circle class="disc" r="30"/></g>
      <g id="wsMoon" class="moon"><circle class="halo" r="46"/><path d="M8 -24a25 25 0 1 0 16 36a21 21 0 0 1 -16 -36z"/></g>
      <g class="clouds">${cloud(130, 108, 1)}${cloud(470, 52, .7)}${cloud(860, 130, 1.15)}</g>
      <path class="hill1" d="M0 330Q150 232 330 296T660 268T950 292T1200 250V430H0Z"/>
      <path class="hill2" d="M0 360Q200 300 430 346T880 336T1200 322V440H0Z"/>
      ${orchardRow(382, 56, 40, 'row1', 60)}
      <path class="field" d="M0 378Q300 362 600 378T1200 372V500H0Z"/>
      ${orchardRow(412, 78, 96, 'row2', 70)}
      <path class="ground" d="M0 418Q320 400 640 420T1200 412V500H0Z"/>
      <g class="mist"><ellipse cx="260" cy="388" rx="370" ry="36"/><ellipse cx="880" cy="370" rx="420" ry="30"/><ellipse cx="640" cy="420" rx="300" ry="24"/></g>
      <ellipse class="shade" cx="400" cy="482" rx="170" ry="15"/>
      <path class="tuft" d="${tufts}"/>
      <rect class="soil" y="492" width="1200" height="68"/>
      <rect class="soil-top" y="490" width="1200" height="7"/>
      <g class="stones">${stones}</g>
      ${durianTree(400)}
      <!-- ใบที่ติดหัววัด -->
      <path class="branch" d="M330 292Q306 270 292 268"/>
      ${leaf(298, 268, 76, 186, 'lf-u')}
      <path class="rib" d="M296 268L230 261"/>
      <path class="wire" d="M262 265C300 330 360 300 392 380S520 478 688 420"/>
      <circle class="probe" cx="262" cy="265" r="7"/>
      ${station()}
      <!-- DS18B20 ในดิน -->
      <path class="wire" d="M706 436C706 470 690 478 688 500V515"/>
      <rect class="probe" x="683" y="512" width="10" height="30" rx="5"/>
      <g class="lead">
        <path d="M262 265L120 360"/><path d="M732 122L1080 55"/><path d="M780 240L1080 200"/>
        <path d="M766 408L1080 380"/><path d="M696 527L850 527"/>
      </g>
      <g class="flies">${flies}</g>
    </svg>`;
  }

  /* ดวงอาทิตย์/ดวงจันทร์เคลื่อนตามเวลา: ขึ้นซ้าย ตกขวา */
  function place(id, f, x0, width) {
    const el = $(id);
    el.style.display = f >= 0 && f <= 1 ? '' : 'none';
    if (f >= 0 && f <= 1) el.setAttribute('transform', `translate(${n(x0 + f * width)} ${n(322 - Math.sin(Math.PI * f) * 252)})`);
  }

  function tick() {
    const now = new Date();
    const h = isFinite(forced) ? ((forced % 24) + 24) % 24 : now.getHours() + now.getMinutes() / 60;
    const [, key, name] = periodAt(h);
    $('ws').dataset.p = key;
    $('wsName').textContent = name;
    $('wsClock').textContent = `${pad(Math.floor(h))}:${pad(Math.round(h % 1 * 60) % 60)} น.`;
    place('wsSun', (h - 5.8) / (18.8 - 5.8), 250, 660);
    place('wsMoon', ((h - 18.8 + 24) % 24) / 11, 560, 340);
  }

  function init() {
    $('wsScene').innerHTML = scene();
    tick();
    setInterval(tick, 15e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }

  return { init, tick };
})();
