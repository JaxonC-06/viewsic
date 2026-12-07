// Screen 3: crossing gradient ribbons with dotted trails, tapering to a point at each side.
import { BANDS } from '../audio.js';
import { style, fit, sample, soften, hexRgb, nextPreset } from '../style.js';

const STEPS = 160;           // points along each curve
const TRAILS = 9, DOTS = 110;

export function createWave(engine, toast) {
  const el = document.createElement('section');
  el.className = 'screen art';
  el.innerHTML = '<canvas></canvas>';
  const canvas = el.firstChild, ctx = canvas.getContext('2d');
  let bass = 0, mid = 0, treb = 0, phase = 0, last = 0;
  const smooth = new Float32Array(BANDS);

  // One ribbon edge. x in 0..1, returns -1..1-ish (before scaling).
  function curve(x, j, t, flip) {
    const taper = Math.pow(Math.sin(Math.PI * x), 1.6);
    const s = flip ? -0.62 : 1;
    const a = Math.sin(x * 6.3 * (0.9 + j * 0.22) + phase * (1 + j * 0.31) + j * 2.1) * (0.2 + bass * 0.75);
    const b = Math.sin(x * 13.5 - phase * 1.7 + j * 1.3 + (flip ? 1.1 : 0)) * (0.06 + mid * 0.5);
    const c = Math.sin(x * 29 + phase * 2.6 + j * 0.7) * treb * 0.22;
    const spec = sample(smooth, Math.abs(x * 2 - 1) * (BANDS - 1) * 0.7) * 0.42 * (j % 2 ? -1 : 1);
    // soft ceiling: loud passages flatten toward the limit instead of running off the screen
    return 0.86 * Math.tanh(taper * s * (a + b + c + spec) / 0.86);
  }

  function render(now) {
    fit(canvas);
    const w = canvas.width, h = canvas.height;
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now;
    const B = engine.bands; let lo = 0, mi = 0, hi = 0;
    soften(smooth, B, Math.min(1, dt * 9));
    for (let i = 0; i < BANDS; i++) {
      if (i < 6) lo += B[i]; else if (i < 18) mi += B[i]; else hi += B[i];
    }
    const k = Math.min(1, dt * 7);
    bass += (lo / 6 - bass) * k; mid += (mi / 12 - mid) * k; treb += (hi / 14 - treb) * k;
    phase += dt * (0.35 + engine.level * 1.3) * style.motion;
    const t = now / 1000;

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.background;
    ctx.fillRect(0, 0, w, h);
    const [r0, g0, b0] = hexRgb(style.palette[0]);
    const halo = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.55);
    halo.addColorStop(0, `rgba(${r0},${g0},${b0},${0.10 + engine.level * 0.12})`);
    halo.addColorStop(1, `rgba(${r0},${g0},${b0},0)`);
    ctx.fillStyle = halo; ctx.fillRect(0, 0, w, h);

    const x0 = w * 0.05, span = w * 0.9, cy = h / 2, H = h * 0.5;
    const P = style.palette;

    // dotted trails first, behind the ribbons
    ctx.globalCompositeOperation = 'source-over';
    const dot = Math.max(2, h / 300);
    for (let n = 0; n < TRAILS; n++) {
      const m = n / (TRAILS - 1);                       // spreads the trails between and beyond the ribbons
      const j = n % 3, flip = n % 2 === 1;
      const [r, g, b] = hexRgb(P[j]);
      ctx.fillStyle = `rgb(${(r + 255) >> 1},${(g + 255) >> 1},${(b + 255) >> 1})`;
      const scale = 0.6 + m * 1.25, lag = (m - 0.5) * 0.1;
      for (let d = 0; d <= DOTS; d++) {
        const x = d / DOTS;
        const y = 0.92 * Math.tanh(curve(Math.min(1, Math.max(0, x + lag)), j, t, flip) * scale / 0.92);
        const edge = Math.sin(Math.PI * x);
        ctx.globalAlpha = Math.min(1, (0.3 + 0.7 * edge) * (0.45 + Math.abs(y) * 1.6));
        ctx.fillRect(x0 + x * span - dot / 2, cy - y * H - dot / 2, dot, dot);
      }
    }

    // ribbons: each is the area between a curve and its flatter mirror image
    ctx.globalCompositeOperation = 'source-over';
    for (let j = 0; j < 3; j++) {
      const grad = ctx.createLinearGradient(x0, 0, x0 + span, 0);
      const [r, g, b] = hexRgb(P[j]), [r2, g2, b2] = hexRgb(P[(j + 1) % 3]);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.9)`);
      grad.addColorStop(0.5 + 0.3 * Math.sin(t * 0.2 + j * 2), `rgba(${r},${g},${b},0.85)`);
      grad.addColorStop(1, `rgba(${r2},${g2},${b2},0.8)`);
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.86;
      ctx.beginPath();
      for (let s = 0; s <= STEPS; s++) {
        const x = s / STEPS, y = cy - curve(x, j, t, false) * H;
        s ? ctx.lineTo(x0 + x * span, y) : ctx.moveTo(x0 + x * span, y);
      }
      for (let s = STEPS; s >= 0; s--) {
        const x = s / STEPS;
        ctx.lineTo(x0 + x * span, cy - curve(x, j, t, true) * H);
      }
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  return { el, name: 'Wave', render, tap() { toast(nextPreset()); } };
}
