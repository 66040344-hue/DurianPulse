/* ============================================================
   กราฟิกประกอบค่าในฉากสถานีอากาศ ทุกชิ้นขยับตามค่าจริง
   ค่าว่าง (null) = วาดเฉพาะโครง
   ช่วงสเกลใช้เพื่อวาดภาพเท่านั้น ไม่ใช่เกณฑ์ตัดสิน
   ============================================================ */
const Gauge = (() => {
  const part = (v, lo, hi) => v == null ? 0 : Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  const svg = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;
  const n = v => v.toFixed(1);

  /* ปรอท: 15–45°C */
  function tube(v, x, color) {
    const h = 4 + part(v, 15, 45) * 32;
    return `<path class="g-body" d="M${x - 6} 34V9a6 6 0 0 1 12 0V34a10 10 0 1 1 -12 0Z"/>` +
      (v == null ? '' : `<circle cx="${x}" cy="42" r="6.5" fill="${color}"/><rect x="${x - 2.5}" y="${n(42 - h)}" width="5" height="${n(h)}" rx="2.5" fill="${color}"/>`) +
      `<path class="g-line" d="M${x + 9} 12h5M${x + 9} 20h3M${x + 9} 28h5"/>`;
  }
  const air = v => svg(34, 54, tube(v, 13, '#ef5b45'));

  /* ดิน: ปรอทปักในชั้นดิน */
  const soil = v => svg(40, 54,
    '<path d="M1 28q10-4 19 0t19 0v22a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3Z" fill="#8a5a38"/>' +
    '<g fill="#fff" opacity=".28"><circle cx="7" cy="37" r="1.6"/><circle cx="33" cy="43" r="2"/><circle cx="9" cy="47" r="1.2"/></g>' +
    tube(v, 18, '#f09a2a'));

  /* ความชื้น: หยดน้ำเต็มตามเปอร์เซ็นต์ */
  function humidity(v) {
    const d = 'M16 3C22 13 29 19 29 27a13 13 0 0 1-26 0C3 19 10 13 16 3Z';
    const y = 40 - part(v, 0, 100) * 37;
    return svg(32, 42, `<clipPath id="gDrop"><path d="${d}"/></clipPath><path class="g-body" d="${d}"/>` +
      (v == null ? '' : `<path clip-path="url(#gDrop)" fill="#3b9ae8" d="M0 ${n(y)}q8-3 16 0t16 0V42H0Z"/>`) +
      `<path class="g-edge" d="${d}"/>`);
  }

  /* VPD: หน้าปัดเข็ม 0–3 kPa */
  function vpd(v) {
    const a = Math.PI * (1 - part(v, 0, 3));
    const arc = 'M4 24a16 16 0 0 1 32 0';
    return svg(40, 30, `<path class="g-track" d="${arc}"/>` +
      (v == null ? '' : `<path d="${arc}" fill="none" stroke="#2fb7a5" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="${n(part(v, 0, 3) * 100)} 200"/>` +
        `<path class="g-needle" d="M20 24L${n(20 + Math.cos(a) * 12)} ${n(24 - Math.sin(a) * 12)}"/><circle cx="20" cy="24" r="3" fill="currentColor"/>`));
  }

  /* แสง: ดวงอาทิตย์ รัศมีติดตามความเข้ม (เต็มที่ 80 klux) ต่ำกว่า 1 klux เป็นพระจันทร์ */
  function light(v) {
    if (v != null && v < 1000) return svg(46, 46, '<path d="M27 8a16 16 0 1 0 11 25a13 13 0 0 1-11-25Z" fill="#c9d2ee" stroke="#8f9cc4" stroke-width="1.2"/><g fill="#8f9cc4"><circle cx="37" cy="12" r="1.8"/><circle cx="41" cy="22" r="1.2"/></g>');
    const lit = Math.ceil(part(v, 0, 80000) * 8);
    let rays = '';
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 - Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      rays += `<path class="${i < lit ? 'g-ray' : 'g-ray off'}" d="M${n(23 + c * 15)} ${n(23 + s * 15)}L${n(23 + c * 21)} ${n(23 + s * 21)}"/>`;
    }
    return svg(46, 46, rays + (v == null ? '<circle class="g-body" cx="23" cy="23" r="10"/>' : '<circle cx="23" cy="23" r="10" fill="#ffc21c"/>'));
  }
  const lightWord = v => v == null ? '' : v < 1000 ? 'มืด' : v < 10000 ? 'แสงน้อย' : v < 40000 ? 'แสงปานกลาง' : 'แดดจัด';

  /* แบตเตอรี่: ระดับตามแรงดัน 11.0–13.0 V สีตามเกณฑ์เตือน/วิกฤต */
  function battery(v, warn, crit) {
    const color = v < crit ? '#e5483c' : v < warn ? '#e8a613' : '#36b26b';
    const h = part(v, 11, 13) * 34;
    return svg(28, 48, '<rect x="9" y="1" width="10" height="5" rx="1.5" fill="currentColor" opacity=".55"/><rect class="g-body" x="3" y="6" width="22" height="40" rx="4"/>' +
      (v == null ? '' : `<rect x="6" y="${n(43 - h)}" width="16" height="${n(h)}" rx="2" fill="${color}"/>`) +
      '<rect class="g-edge" x="3" y="6" width="22" height="40" rx="4"/>');
  }
  const batteryWord = (v, warn, crit) => v == null ? '' : v < crit ? 'ต่ำมาก' : v < warn ? 'ต่ำ' : 'ปกติ';

  /* ใต้ใบเทียบอากาศ: แถบออกจากศูนย์กลาง ซ้ายเย็นกว่า ขวาอุ่นกว่า (±5°C) */
  function delta(v) {
    const w = v == null ? 0 : Math.min(1, Math.abs(v) / 5) * 20;
    return svg(46, 44, '<path d="M8 17C14 4 30 2 40 8C34 20 18 24 8 17Z" fill="#c9974a"/><path d="M5 19L34 10" stroke="#fff" stroke-width="1.3" opacity=".7" fill="none"/>' +
      '<rect class="g-body" x="3" y="30" width="40" height="8" rx="4"/>' +
      (v == null ? '' : `<rect x="${n(v < 0 ? 23 - w : 23)}" y="30" width="${n(w)}" height="8" fill="${v < 0 ? '#3b9ae8' : '#ef5b45'}"/>`) +
      '<path class="g-needle" d="M23 27v14"/>');
  }
  const deltaWord = v => v == null ? '' : Math.abs(v) < 0.05 ? 'เท่าอากาศ' : v < 0 ? 'เย็นกว่าอากาศ' : 'อุ่นกว่าอากาศ';

  /* นาทีใบร้อน: วงนาฬิกา เต็มวงที่ 4 ชั่วโมง */
  function heat(v) {
    return svg(46, 46, '<circle class="g-track" cx="23" cy="23" r="18"/>' +
      (v > 0 ? `<circle cx="23" cy="23" r="18" fill="none" stroke="#ef5b45" stroke-width="6" pathLength="100" stroke-dasharray="${n(part(v, 0, 240) * 100)} 200" transform="rotate(-90 23 23)"/>` : '') +
      `<path d="M23 13c4 5 7 8 7 13a7 7 0 0 1-14 0c0-3 1.500-5 3-6.500c0 2 1 3 2 3.500c0-4 0-7 2-10Z" fill="${v > 0 ? '#ff8a2a' : 'currentColor'}" opacity="${v > 0 ? 1 : .28}"/>`);
  }

  return { air, soil, humidity, vpd, light, lightWord, battery, batteryWord, delta, deltaWord, heat };
})();
