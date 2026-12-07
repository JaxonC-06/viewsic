// Screen 1: LED-matrix spectrum display in a walnut case, three working knobs.
import { BANDS } from '../audio.js';

const COLS = BANDS;
const MODES = ['mirror', 'rainbow', 'blue', 'glow'];
const store = {
  get(k, d) { try { const v = localStorage.getItem('vv.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('vv.' + k, JSON.stringify(v)); } catch {} },
};

// colour ramps: [position, r, g, b]
const RAMP_MIRROR = [[0, 255, 52, 36], [.22, 255, 128, 28], [.42, 255, 214, 64], [.62, 96, 176, 255], [1, 44, 84, 255]];
const RAMP_BLUE = [[0, 18, 58, 196], [.55, 36, 120, 255], [1, 120, 214, 255]];
const RAMP_GLOW = [[0, 176, 44, 255], [.3, 255, 44, 190], [.5, 255, 70, 60], [.72, 255, 140, 34], [1, 255, 206, 70]];

function ramp(stops, t, out) {
  if (t <= stops[0][0]) { out[0] = stops[0][1]; out[1] = stops[0][2]; out[2] = stops[0][3]; return; }
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const a = stops[i - 1], b = stops[i], f = (t - a[0]) / (b[0] - a[0]);
      out[0] = a[1] + (b[1] - a[1]) * f; out[1] = a[2] + (b[2] - a[2]) * f; out[2] = a[3] + (b[3] - a[3]) * f;
      return;
    }
  }
  const l = stops[stops.length - 1]; out[0] = l[1]; out[1] = l[2]; out[2] = l[3];
}
function hue(h, out) { // h in degrees, full saturation
  const x = (h % 360) / 60, i = Math.floor(x), f = x - i, q = 1 - f;
  const t = [[1, f, 0], [q, 1, 0], [0, 1, f], [0, q, 1], [f, 0, 1], [1, 0, q]][i % 6];
  out[0] = t[0] * 255; out[1] = t[1] * 255; out[2] = t[2] * 255;
}

export function createPetru(engine) {
  const el = document.createElement('section');
  el.className = 'screen petru';
  el.innerHTML = `
    <div class="petru-face">
      <div class="petru-knobs">
        <div class="knob-row"><span class="knob-label">On / Off<br>Brightness</span><div class="knob" data-knob="brightness"><div class="knob-cap"></div></div></div>
        <div class="knob-row"><span class="knob-label">Sensitivity</span><div class="knob" data-knob="sensitivity"><div class="knob-cap"></div></div></div>
        <div class="knob-row"><span class="knob-label">Mode</span><div class="knob" data-knob="mode"><div class="knob-cap"></div></div></div>
      </div>
      <div class="petru-glass"><canvas class="glow"></canvas><canvas class="leds"></canvas></div>
    </div>`;

  const glass = el.querySelector('.petru-glass');
  const leds = el.querySelector('.leds'), glow = el.querySelector('.glow');
  const ctx = leds.getContext('2d'), gctx = glow.getContext('2d');
  let rows = 12, cell = 0, ox = 0, oy = 0, pad = 0, radius = 0, off = null, gimg = null;

  const state = {
    brightness: store.get('brightness', 0.9),
    lastBrightness: store.get('lastBrightness', 0.9),
    sensitivity: store.get('sensitivity', 0.5),
    mode: store.get('mode', 0),
  };
  engine.sensitivity = state.sensitivity;

  // ---- knobs ----
  const knobs = {};
  el.querySelectorAll('.knob').forEach(k => { knobs[k.dataset.knob] = k; bindKnob(k); });
  function paintKnobs() {
    knobs.brightness.style.setProperty('--angle', (-135 + state.brightness * 270) + 'deg');
    knobs.sensitivity.style.setProperty('--angle', (-135 + state.sensitivity * 270) + 'deg');
    knobs.mode.style.setProperty('--angle', (-135 + state.mode * 90) + 'deg');
    glass.style.opacity = state.brightness < 0.04 ? 0 : 0.25 + state.brightness * 0.75;
  }
  function bindKnob(k) {
    const name = k.dataset.knob;
    let sx = 0, sy = 0, start = 0, moved = false, acc = 0;
    k.addEventListener('pointerdown', e => {
      e.stopPropagation(); k.setPointerCapture(e.pointerId);
      sx = e.clientX; sy = e.clientY; moved = false; acc = 0;
      start = state[name];
    });
    k.addEventListener('pointermove', e => {
      if (!k.hasPointerCapture(e.pointerId)) return;
      e.stopPropagation();
      const d = (e.clientX - sx) - (e.clientY - sy);       // right or up = more
      if (Math.abs(d) > 6) moved = true;
      if (name === 'mode') {
        const step = Math.round(d / 70);
        if (step !== acc) { state.mode = Math.max(0, Math.min(MODES.length - 1, start + step)); acc = step; }
      } else {
        state[name] = Math.max(0, Math.min(1, start + d / 260));
        if (name === 'sensitivity') engine.sensitivity = state.sensitivity;
      }
      paintKnobs();
    });
    const end = e => {
      if (!k.hasPointerCapture(e.pointerId)) return;
      e.stopPropagation(); k.releasePointerCapture(e.pointerId);
      if (!moved) {                                         // a tap
        if (name === 'mode') state.mode = (state.mode + 1) % MODES.length;
        if (name === 'brightness') {
          if (state.brightness < 0.04) state.brightness = state.lastBrightness;
          else { state.lastBrightness = state.brightness; state.brightness = 0; }
        }
      }
      if (state.brightness >= 0.04) state.lastBrightness = state.brightness;
      for (const key of Object.keys(state)) store.set(key, state[key]);
      paintKnobs();
    };
    k.addEventListener('pointerup', end);
    k.addEventListener('pointercancel', end);
  }
  paintKnobs();

  // ---- matrix geometry ----
  function layout() {
    const w = glass.clientWidth, h = glass.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    leds.width = Math.round(w * dpr); leds.height = Math.round(h * dpr);
    const margin = Math.round(leds.height * 0.03);
    cell = Math.floor((leds.width - margin * 2) / COLS);
    rows = Math.max(6, Math.floor((leds.height - margin * 2) / cell));
    ox = Math.round((leds.width - cell * COLS) / 2);
    oy = Math.round((leds.height - cell * rows) / 2);
    pad = Math.max(1, Math.round(cell * 0.075));
    radius = cell * 0.16;
    glow.width = COLS; glow.height = rows;
    // the glow layer sits exactly behind the matrix, not the whole glass
    Object.assign(glow.style, { left: ox / dpr + 'px', top: oy / dpr + 'px', width: cell * COLS / dpr + 'px', height: cell * rows / dpr + 'px' });
    gimg = gctx.createImageData(COLS, rows);
    // unlit LEDs, drawn once
    off = document.createElement('canvas'); off.width = leds.width; off.height = leds.height;
    const o = off.getContext('2d');
    o.fillStyle = '#0d0d10';
    for (let c = 0; c < COLS; c++) for (let r = 0; r < rows; r++) {
      o.beginPath(); o.roundRect(ox + c * cell + pad, oy + r * cell + pad, cell - pad * 2, cell - pad * 2, radius); o.fill();
    }
  }
  new ResizeObserver(layout).observe(glass);

  // ---- per-mode colour: fills rgb, returns intensity 0..1 for LED (c, r); r = 0 is the bottom row ----
  const rgb = [0, 0, 0];
  const cellFns = {
    mirror(c, r) {
      const half = rows / 2;
      const d = Math.abs(r + 0.5 - half);                   // distance from centre line, in cells
      const h = Math.max(0.5, engine.bands[c] * half);
      const a = Math.max(0, Math.min(1, h - d + 0.5));
      if (a > 0) ramp(RAMP_MIRROR, d / half, rgb);
      return a;
    },
    rainbow(c, r) {
      const h = engine.bands[c] * rows;
      let a = Math.max(0, Math.min(1, h - r));
      const pk = Math.min(rows - 1, Math.floor(engine.peaks[c] * rows));
      if (r === pk && engine.peaks[c] > 0.04) a = Math.max(a, 0.95);
      if (a > 0) hue((c / (COLS - 1)) * 285, rgb);
      return a;
    },
    blue(c, r) {
      const h = engine.bands[c] * rows;
      const a = Math.max(0, Math.min(1, h - r));
      if (a > 0) ramp(RAMP_BLUE, h > 1 ? r / (h - 1) : 1, rgb);
      return a;
    },
    glow(c, r, t) {
      const ax = COLS / rows;
      const x = ((c + 0.5) / COLS - 0.5) * ax, y = (r + 0.5) / rows - 0.5;
      const cx = Math.sin(t * 0.23) * 0.22 * ax, cy = Math.cos(t * 0.31) * 0.12;
      const dx = (x - cx) / 1.7, dy = y - cy;                // wide, flat blob like the original
      const wob = Math.sin(x * 5 + t * 0.9) * 0.035 + Math.sin(y * 7 - t * 0.7) * 0.035;
      const rad = 0.13 + engine.bass * 0.2 + engine.level * 0.1;
      const v = (Math.sqrt(dx * dx + dy * dy) + wob) / rad;  // 0 at centre, 1 at blob edge
      ramp(RAMP_GLOW, Math.min(1, v * 0.42), rgb);
      return 0.72 + 0.28 * Math.min(1, engine.level * 2.2);
    },
  };

  function render(now) {
    if (!cell) layout();
    if (!cell) return;
    ctx.clearRect(0, 0, leds.width, leds.height);
    ctx.drawImage(off, 0, 0);
    const fn = cellFns[MODES[state.mode]], t = now / 1000, data = gimg.data;
    for (let r = 0; r < rows; r++) {
      const y = oy + (rows - 1 - r) * cell + pad;
      for (let c = 0; c < COLS; c++) {
        const a = fn(c, r, t);
        const gi = ((rows - 1 - r) * COLS + c) * 4;
        if (a <= 0.02) { data[gi + 3] = 0; continue; }
        data[gi] = rgb[0]; data[gi + 1] = rgb[1]; data[gi + 2] = rgb[2]; data[gi + 3] = a * 255;
        ctx.globalAlpha = a;
        ctx.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
        ctx.beginPath(); ctx.roundRect(ox + c * cell + pad, y, cell - pad * 2, cell - pad * 2, radius); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    gctx.putImageData(gimg, 0, 0);
  }

  return { el, name: 'Petru', render };
}
