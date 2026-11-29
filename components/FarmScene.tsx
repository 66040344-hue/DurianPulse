"use client";
import { useEffect, useRef, type RefObject } from "react";

/**
 * ฉากพื้นหลังหน้า Login: ผืนสวนดิจิทัล ทุเรียนโฮโลแกรม 3 มิติ และเซนเซอร์
 * วาดด้วย canvas ผืนเดียว และรวมเส้นเป็นชุดก่อนวาด เพื่อให้ลื่นบนมือถือ
 */

const LIME = "200,245,96";
const MINT = "77,240,192";
const GOLD = "255,205,70";
const TAU = Math.PI * 2;
const SENSORS = ["อุณหภูมิ", "ความชื้น", "ปริมาณฝน", "แสงแดด"];

type V = [number, number, number];

/** จุดกระจายสม่ำเสมอบนผลทุเรียน (ทรงรี) พร้อมทิศของหนาม */
function makeFruit(n: number) {
  const pts: { p: V; n: V; len: number }[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), a = i * golden;
    const p: V = [Math.cos(a) * r * 0.76, y, Math.sin(a) * r * 0.76];
    const nx = p[0] / 0.5776, ny = p[1], nz = p[2] / 0.5776, m = Math.hypot(nx, ny, nz);
    pts.push({ p, n: [nx / m, ny / m, nz / m], len: 0.13 + 0.07 * Math.abs(Math.sin(i * 7.3)) });
  }
  // โครงตาข่าย: เชื่อมแต่ละจุดกับจุดใกล้ที่สุด 3 จุด
  const edges: [number, number][] = [];
  const seen = new Set<string>();
  pts.forEach((a, i) => {
    pts.map((b, j) => ({ j, d: Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) }))
      .sort((x, y) => x.d - y.d).slice(1, 4)
      .forEach(({ j }) => { const k = i < j ? `${i}-${j}` : `${j}-${i}`; if (!seen.has(k)) { seen.add(k); edges.push([i, j]); } });
  });
  return { pts, edges };
}

function glowSprite(rgb: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.25, `rgba(${rgb},.45)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** anchor = กรอบว่างในหน้า ใช้กำหนดตำแหน่งและขนาดของผลทุเรียน */
export default function FarmScene({ anchor }: { anchor: RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current, box = anchor.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !box || !ctx) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const small = window.innerWidth < 700;
    const fruit = makeFruit(small ? 110 : 170);
    const lime = glowSprite(LIME), mint = glowSprite(MINT), gold = glowSprite(GOLD);
    const motes = Array.from({ length: small ? 28 : 60 }, () => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.6, v: 0.008 + Math.random() * 0.025 }));
    const nodes = Array.from({ length: 12 }, (_, i) => ({ lane: ((i * 5) % 12) - 5.5, z: (i * 0.618) % 1 }));

    let W = 0, H = 0, cx = 0, cy = 0, R = 0, horizon = 0, dpr = 1, maxDpr = 1.75;
    let ground: CanvasGradient | null = null, beam: CanvasGradient | null = null;

    function resize() {
      const host = canvas!.getBoundingClientRect(), a = box!.getBoundingClientRect();
      W = host.width; H = host.height;
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      canvas!.width = Math.round(W * dpr); canvas!.height = Math.round(H * dpr);
      cx = a.left - host.left + a.width / 2;
      cy = a.top - host.top + a.height * 0.47;
      R = Math.max(40, Math.min(a.width * 0.25, a.height * 0.32));
      horizon = Math.min(H * 0.78, cy + R * 1.05);
      ground = ctx!.createLinearGradient(0, horizon, 0, H);
      ground.addColorStop(0, `rgba(${MINT},0)`);
      ground.addColorStop(0.25, `rgba(${MINT},.22)`);
      ground.addColorStop(1, `rgba(${MINT},.08)`);
      beam = ctx!.createLinearGradient(0, cy - R, 0, cy + R * 1.5);
      beam.addColorStop(0, `rgba(${MINT},0)`);
      beam.addColorStop(1, `rgba(${MINT},.16)`);
    }

    const glow = (img: HTMLCanvasElement, x: number, y: number, size: number, alpha = 1) => {
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
      ctx.globalAlpha = 1;
    };
    const line = (x1: number, y1: number, x2: number, y2: number) => { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); };
    const ellipse = (x: number, y: number, rx: number, ry: number, color: string, width = 1, from = 0, to = TAU, tilt = 0) => {
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, tilt, from, to); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    };

    function drawGround(t: number) {
      const depth = H - horizon, spread = Math.max(W, 700);
      ctx!.lineWidth = 1;
      ctx!.strokeStyle = ground!;
      ctx!.beginPath();
      for (let i = -14; i <= 14; i++) line(cx + i * 14, horizon, cx + i * spread * 0.14, H);
      for (let k = 0; k < 14; k++) {
        const z = ((k + t * 0.45) % 14) / 14, y = horizon + depth * z * z;
        line(0, y, W, y);
      }
      ctx!.stroke();
      // เซนเซอร์ในแปลง เลื่อนเข้าหาผู้ชมพร้อมพื้น
      for (const n of nodes) {
        const z = (n.z + (t * 0.45) / 14) % 1, k = z * z;
        const x = cx + n.lane * (14 + (spread * 0.14 - 14) * k), y = horizon + depth * k;
        if (x < -40 || x > W + 40) continue;
        const a = Math.min(1, z * 3) * (1 - Math.max(0, z - 0.85) / 0.15);
        const ping = (t * 0.6 + n.z * 5) % 1;
        ellipse(x, y, 4 + ping * 34 * k, (4 + ping * 34 * k) * 0.32, `rgba(${LIME},${(1 - ping) * 0.5 * a})`);
        ctx!.beginPath(); line(x, y, x, y - 6 - 30 * k); ctx!.strokeStyle = `rgba(${LIME},${0.45 * a})`; ctx!.stroke();
        glow(lime, x, y - 6 - 30 * k, 6 + 16 * k, a);
      }
    }

    function drawBase(t: number) {
      const by = cy + R * 1.38;
      ctx!.fillStyle = beam!;
      ctx!.beginPath(); ctx!.moveTo(cx - R * 0.45, by); ctx!.lineTo(cx - R * 1.05, cy - R); ctx!.lineTo(cx + R * 1.05, cy - R); ctx!.lineTo(cx + R * 0.45, by); ctx!.fill();
      glow(mint, cx, by, R * 1.6, 0.35);
      [0.5, 0.78, 1.05].forEach((s, i) => {
        ellipse(cx, by, R * s, R * s * 0.2, `rgba(${MINT},${0.55 - i * 0.14})`, 1.2);
        const a = t * (i % 2 ? -0.9 : 0.7) + i * 2;
        ellipse(cx, by, R * s, R * s * 0.2, `rgba(${LIME},.9)`, 2.5, a, a + 0.7);
      });
    }

    /** วงโคจร: back = ครึ่งที่อยู่หลังผล วาดก่อนผลทุเรียน */
    function drawOrbits(t: number, back: boolean) {
      [{ r: 1.55, ry: 0.42, tilt: -0.34, v: 0.8, c: MINT }, { r: 1.38, ry: 0.3, tilt: 0.42, v: -1.15, c: GOLD }].forEach((o) => {
        ellipse(cx, cy, R * o.r, R * o.ry, `rgba(${o.c},${back ? 0.16 : 0.42})`, 1, back ? Math.PI : 0, back ? TAU : Math.PI, o.tilt);
        for (let i = 0; i < 9; i++) {
          const a = (((t * o.v - i * 0.07 * Math.sign(o.v)) % TAU) + TAU) % TAU;
          if (a > Math.PI !== back) continue;
          const ex = Math.cos(a) * R * o.r, ey = Math.sin(a) * R * o.ry;
          const x = cx + ex * Math.cos(o.tilt) - ey * Math.sin(o.tilt), y = cy + ex * Math.sin(o.tilt) + ey * Math.cos(o.tilt);
          glow(o.c === MINT ? mint : gold, x, y, (i ? 12 : 22) * (back ? 0.7 : 1), 1 - i * 0.11);
        }
      });
    }

    function drawFruit(t: number) {
      const spin = t * 0.42, cos = Math.cos(spin), sin = Math.sin(spin), tc = Math.cos(0.22), ts = Math.sin(0.22);
      const turn = ([x, y, z]: V): V => {
        const x1 = x * cos + z * sin, z1 = z * cos - x * sin;
        return [x1, y * tc - z1 * ts, y * ts + z1 * tc];
      };
      const project = ([x, y, z]: V) => { const k = 3.6 / (3.6 - z); return [cx + x * R * k, cy - y * R * k] as const; };
      const scan = Math.sin(t * 0.9) * 1.1;
      const P = fruit.pts.map(({ p, n, len }) => {
        const base = turn(p), tip = turn([p[0] + n[0] * len, p[1] + n[1] * len, p[2] + n[2] * len]);
        return { b: project(base), tip: project(tip), z: base[2], lit: Math.abs(p[1] - scan) < 0.13 };
      });
      glow(lime, cx, cy, R * 3.1, 0.2);

      // แบ่งตามความลึก 3 ชั้น แล้ววาดเป็นชุด
      const layer = (z: number) => (z < -0.25 ? 0 : z < 0.3 ? 1 : 2);
      for (let l = 0; l < 3; l++) {
        ctx!.beginPath();
        for (const [i, j] of fruit.edges) if (layer((P[i].z + P[j].z) / 2) === l) line(P[i].b[0], P[i].b[1], P[j].b[0], P[j].b[1]);
        ctx!.strokeStyle = `rgba(${MINT},${[0.09, 0.2, 0.34][l]})`; ctx!.lineWidth = 1; ctx!.stroke();
        ctx!.beginPath();
        for (const q of P) {
          if (layer(q.z) !== l) continue;
          const dx = q.tip[0] - q.b[0], dy = q.tip[1] - q.b[1], m = Math.hypot(dx, dy);
          // ฐานหนามตั้งฉากกับทิศหนาม หนามที่ชี้เข้าหาผู้ชมใช้ฐานแนวนอน
          const w = R * 0.05, ox = m > 1 ? (-dy / m) * w : w, oy = m > 1 ? (dx / m) * w : 0;
          ctx!.moveTo(q.b[0] + ox, q.b[1] + oy); ctx!.lineTo(q.tip[0], q.tip[1]); ctx!.lineTo(q.b[0] - ox, q.b[1] - oy);
        }
        ctx!.strokeStyle = `rgba(${LIME},${[0.2, 0.5, 0.95][l]})`; ctx!.lineWidth = l === 2 ? 1.4 : 1; ctx!.stroke();
      }
      P.forEach((q, i) => {
        if (q.lit) glow(q.z > 0 ? lime : mint, q.tip[0], q.tip[1], q.z > 0 ? 16 : 9, 0.95);
        else if (q.z > 0.25 && i % 4 === 0) glow(gold, q.tip[0], q.tip[1], 9, 0.8);
      });

      // ขั้วผล
      const top = project(turn([0, 1.08, 0])), end = project(turn([0.12, 1.42, 0]));
      ctx!.beginPath(); ctx!.moveTo(top[0], top[1]); ctx!.quadraticCurveTo(top[0], end[1], end[0], end[1]);
      ctx!.strokeStyle = `rgba(${GOLD},.9)`; ctx!.lineWidth = Math.max(2, R * 0.045); ctx!.lineCap = "round"; ctx!.stroke(); ctx!.lineCap = "butt";

      // วงสแกน
      const sy = cy - scan * R * tc, sr = R * (Math.abs(scan) < 1 ? 0.76 * Math.sqrt(1 - scan * scan) + 0.34 : 0.34);
      ellipse(cx, sy, sr, sr * 0.2, `rgba(${LIME},.75)`, 1.5);
    }

    function drawSensors(t: number) {
      const aw = box!.clientWidth, dx = Math.min(R * 1.75, aw / 2 - 48);
      const spots = [[-1, -0.82], [1, -0.55], [-1, 0.62], [1, 0.86]];
      ctx!.font = `500 ${R < 90 ? 11 : 13}px Anuphan, sans-serif`;
      ctx!.textBaseline = "middle"; ctx!.textAlign = "center";
      spots.forEach(([sx, sy], i) => {
        const x = cx + sx * dx, y = cy + sy * R + Math.sin(t * 1.3 + i * 1.7) * 4;
        const hx = cx + sx * R * 0.62, hy = cy + sy * R * 0.55;
        ctx!.beginPath(); line(x, y, hx, hy); ctx!.strokeStyle = `rgba(${MINT},.28)`; ctx!.lineWidth = 1; ctx!.stroke();
        const k = (t * 0.55 + i * 0.27) % 1; // ข้อมูลวิ่งจากเซนเซอร์เข้าสู่ผล
        glow(lime, x + (hx - x) * k, y + (hy - y) * k, 14, Math.sin(k * Math.PI));
        const w = ctx!.measureText(SENSORS[i]).width + 28, h = R < 90 ? 22 : 28;
        ctx!.beginPath(); ctx!.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
        ctx!.fillStyle = "rgba(4,24,18,.88)"; ctx!.fill(); ctx!.strokeStyle = `rgba(${MINT},.55)`; ctx!.stroke();
        glow(lime, x - w / 2 + 11, y, 11, 0.6 + 0.4 * Math.sin(t * 3 + i));
        ctx!.fillStyle = "#e4fff3"; ctx!.fillText(SENSORS[i], x + 6, y + 1);
      });
    }

    function draw(t: number) {
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, W, H);
      drawGround(t);
      for (const m of motes) {
        const y = (((m.y - t * m.v) % 1) + 1) % 1;
        glow(m.s > 1.5 ? lime : mint, m.x * W + Math.sin(t * 0.6 + m.y * 20) * 8, y * H, m.s * 5, 0.55 * Math.sin(y * Math.PI));
      }
      drawBase(t);
      drawOrbits(t, true);
      drawFruit(t);
      drawOrbits(t, false);
      drawSensors(t);
    }

    let frame = 0, last = 0, clock = 2.4, slow = 0, count = 0;
    function tick(now: number) {
      const gap = last ? now - last : 16;
      last = now;
      clock += Math.min(gap, 50) / 1000;
      draw(clock);
      // เครื่องช้า: ลดความละเอียดลงเพื่อรักษาความลื่น
      if (maxDpr > 1 && gap < 200) {
        slow += gap; count++;
        if (count === 90) { if (slow / count > 24) { maxDpr = 1; motes.length = Math.floor(motes.length / 2); resize(); } slow = count = 0; }
      }
      frame = requestAnimationFrame(tick);
    }
    function start() {
      cancelAnimationFrame(frame); last = 0;
      // ผู้ใช้ที่ปิดภาพเคลื่อนไหวในระบบจะเห็นภาพนิ่ง
      if (still.matches) draw(clock); else frame = requestAnimationFrame(tick);
    }

    const observer = new ResizeObserver(() => { resize(); draw(clock); });
    observer.observe(canvas); observer.observe(box);
    resize(); start();
    still.addEventListener("change", start);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); still.removeEventListener("change", start); };
  }, [anchor]);

  return <canvas ref={ref} className="scene" aria-hidden />;
}
