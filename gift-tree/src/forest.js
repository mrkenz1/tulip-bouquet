// Paints the quiet night forest behind the tree onto a 2D canvas.
import { random } from './gl.js';

export function paintForest(width, height, horizon) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const g = c.getContext('2d');
  const rnd = random(2027);
  const hy = height * horizon;
  const unit = Math.max(height, width * 0.7);

  const sky = g.createLinearGradient(0, 0, 0, hy * 1.04);
  sky.addColorStop(0, '#0c0f26');
  sky.addColorStop(0.45, '#1e1c43');
  sky.addColorStop(0.8, '#2b3155');
  sky.addColorStop(1, '#3a4763');
  g.fillStyle = sky;
  g.fillRect(0, 0, width, hy * 1.05);

  // Long soft clouds
  for (let i = 0; i < 26; i++) {
    const x = rnd() * width;
    const y = rnd() * hy * 0.62;
    const w = unit * (0.18 + rnd() * 0.3);
    const h = w * (0.07 + rnd() * 0.08);
    g.save();
    g.translate(x, y); g.scale(1, h / w);
    const cloud = g.createRadialGradient(0, 0, 0, 0, 0, w);
    const tone = rnd() > 0.5 ? '104,92,150' : '9,11,28';
    cloud.addColorStop(0, `rgba(${tone},${0.10 + rnd() * 0.12})`);
    cloud.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = cloud;
    g.fillRect(-w, -w, w * 2, w * 2);
    g.restore();
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(226,230,255,${0.15 + rnd() * 0.5})`;
    const s = unit * (0.0006 + rnd() * 0.0011);
    g.beginPath(); g.arc(rnd() * width, rnd() * hy * 0.6, s, 0, 7); g.fill();
  }

  // Moon
  const mx = width * 0.13;
  const my = height * 0.155;
  const mr = unit * 0.0115;
  const halo = g.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 11);
  halo.addColorStop(0, 'rgba(196,206,245,.42)');
  halo.addColorStop(0.25, 'rgba(150,160,215,.13)');
  halo.addColorStop(1, 'rgba(150,160,215,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, width, hy);
  g.fillStyle = '#e3e7f6';
  g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();

  const fir = (g, x, base, h, color) => {
    g.fillStyle = color;
    g.strokeStyle = color;
    g.lineCap = 'round';
    g.fillRect(x - h * 0.006, base - h, h * 0.012, h);
    const lean = 0.8 + rnd() * 0.4;
    // Dense heart of the tree, so the sky does not shine through
    g.beginPath(); g.moveTo(x, base - h);
    for (const side of [1, -1]) {
      for (let i = 0; i <= 18; i++) {
        const t = side > 0 ? i / 18 : 1 - i / 18;
        const tooth = 0.62 + 0.38 * ((i % 3) / 2);
        g.lineTo(x + side * h * 0.135 * Math.pow(t, 0.85) * tooth, base - h * (0.98 - 0.98 * t));
      }
    }
    g.fill();
    const rows = Math.round(44 + (h / unit) * 70);
    for (let i = 0; i < rows; i++) {
      const t = (i + rnd() * 0.6) / rows;
      const y = base - h * (0.99 - 0.985 * t);
      const half = h * 0.19 * Math.pow(t, 0.8) * (0.72 + 0.28 * ((i % 4) / 3));
      for (const side of [-1, 1]) {
        const l = half * (0.55 + rnd() * 0.6) * (side > 0 ? lean : 2 - lean);
        const sag = h * (0.012 + 0.03 * t) * (0.6 + rnd() * 0.8);
        g.lineWidth = h * (0.005 + 0.014 * t);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + side * l * 0.6, y + sag * 0.35, x + side * l, y + sag);
        g.stroke();
        // Hanging twigs give the edge a feathery look
        g.lineWidth = h * 0.0035;
        for (let k = 0.35; k < 1; k += 0.16) {
          const tx = x + side * l * k;
          const ty = y + sag * k * k;
          g.beginPath(); g.moveTo(tx, ty);
          g.lineTo(tx + side * l * 0.06, ty + h * (0.012 + 0.014 * rnd()));
          g.stroke();
        }
      }
    }
  };
  const mist = (y, h, alpha) => {
    const m = g.createLinearGradient(0, y - h, 0, y + h * 0.4);
    m.addColorStop(0, 'rgba(92,110,146,0)');
    m.addColorStop(0.75, `rgba(92,110,146,${alpha})`);
    m.addColorStop(1, 'rgba(92,110,146,0)');
    g.fillStyle = m; g.fillRect(0, y - h, width, h * 1.4);
  };

  // Snowy ground
  const ground = g.createLinearGradient(0, hy, 0, height);
  ground.addColorStop(0, '#4a5a77');
  ground.addColorStop(0.18, '#36445f');
  ground.addColorStop(0.6, '#1d273c');
  ground.addColorStop(1, '#0d1322');
  g.fillStyle = ground;
  g.fillRect(0, hy, width, height - hy);

  const layers = [
    { h: 0.17, base: 0.004, gap: 0.045, color: '#2c3654' },
    { h: 0.26, base: 0.014, gap: 0.075, color: '#1f2943' },
    { h: 0.38, base: 0.034, gap: 0.15, color: '#131b30' },
  ];
  layers.forEach((l, n) => {
    // Distant trees are painted small and stretched, which softens them cheaply.
    const shrink = [0.4, 0.55, 0.8][n];
    const sheet = document.createElement('canvas');
    sheet.width = Math.ceil(width * shrink); sheet.height = Math.ceil(height * shrink);
    const ink = sheet.getContext('2d');
    ink.scale(shrink, shrink);
    for (let x = -unit * 0.05 + rnd() * unit * l.gap; x < width + unit * 0.05; x += unit * l.gap * (0.6 + rnd() * 0.8)) {
      fir(ink, x, hy + unit * (l.base + rnd() * 0.010), unit * l.h * (0.72 + rnd() * 0.5), l.color);
    }
    g.drawImage(sheet, 0, 0, width, height);
    mist(hy + unit * (l.base + 0.012), unit * 0.11, 0.55 - n * 0.12);
  });

  // Drifts
  for (let i = 0; i < 16; i++) {
    const y = hy + (height - hy) * (0.1 + 0.9 * rnd() ** 1.4);
    const w = width * (0.3 + rnd() * 0.6);
    const x = rnd() * width;
    g.save();
    g.translate(x, y); g.scale(1, 0.16);
    const d = g.createRadialGradient(0, 0, 0, 0, 0, w);
    const light = rnd() > 0.45;
    d.addColorStop(0, light ? 'rgba(134,154,190,.09)' : 'rgba(6,10,20,.16)');
    d.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = d; g.fillRect(-w, -w, w * 2, w * 2);
    g.restore();
  }

  // Fine grain hides colour steps in the dark gradients.
  const img = g.getImageData(0, 0, width, height);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 5;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}
