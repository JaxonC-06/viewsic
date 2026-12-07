// Screen 2: a ring of stacked gradient lines that the music pushes outward.
import { BANDS } from '../audio.js';
import { style, fit, sample, soften, nextPreset } from '../style.js';

const LINES = 38, POINTS = 220, STRIDE = 2;

export function createRadial(engine, toast) {
  const el = document.createElement('section');
  el.className = 'screen art';
  el.innerHTML = '<canvas></canvas>';
  const canvas = el.firstChild, ctx = canvas.getContext('2d');

  // Each line reads a slightly older snapshot of the spectrum, so a hit
  // lands on the outer edge first and ripples inward.
  const history = Array.from({ length: LINES * STRIDE }, () => new Float32Array(BANDS));
  const soft = new Float32Array(BANDS);
  let head = 0, pulse = 0, spin = 0, last = 0;

  function render(now) {
    fit(canvas);
    const w = canvas.width, h = canvas.height, t = now / 1000;
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now;
    head = (head + 1) % history.length;
    soften(soft, engine.bands, Math.min(1, dt * 14));
    history[head].set(soft);
    pulse += (engine.bass - pulse) * Math.min(1, dt * 10);
    spin += dt * (0.05 + engine.level * 0.25) * style.motion;

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = style.background;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2;
    const rin = R * (0.33 + pulse * 0.05), thick = R * 0.09, amp = R * 0.5;   // rin + thick + amp stays under R, so peaks never leave the screen
    const [c0, c1, c2] = style.palette;
    const ga = t * 0.12 * style.motion, gx = Math.cos(ga) * R * 0.9, gy = Math.sin(ga) * R * 0.9;
    const grad = ctx.createLinearGradient(cx - gx, cy - gy, cx + gx, cy + gy);
    grad.addColorStop(0, c0); grad.addColorStop(0.5, c1); grad.addColorStop(1, c2);
    ctx.strokeStyle = grad;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, R / 420);

    for (let k = 0; k < LINES; k++) {
      const u = (k + 1) / LINES;                              // 0 inner … 1 outer
      const snap = history[(head - (LINES - 1 - k) * STRIDE + history.length * 2) % history.length];
      const twist = spin + (1 - u) * 0.35 * Math.sin(t * 0.21 * style.motion);
      ctx.globalAlpha = 0.28 + u * 0.6;
      ctx.beginPath();
      for (let p = 0; p <= POINTS; p++) {
        const a = (p / POINTS) * Math.PI * 2;
        // fold the spectrum around the ring twice, mirrored, so the shape closes smoothly
        const f = Math.abs(((a / Math.PI) * 2) % 2 - 1);      // 0..1..0, two lobes of bass
        const v = sample(snap, f * (BANDS - 1) * 0.82);
        const organic = 0.5 + 0.5 * Math.sin(a * 3 + t * 0.6 * style.motion + u * 1.4)
                      * Math.sin(a * 5 - t * 0.37 * style.motion);
        const r = rin + u * (thick + amp * Math.min(1, Math.pow(v, 0.75) * 0.86 + organic * 0.14 * (0.3 + engine.level)));
        const x = cx + Math.cos(a + twist) * r, y = cy + Math.sin(a + twist) * r;
        p ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  return { el, name: 'Radial', render, tap() { toast(nextPreset()); } };
}
