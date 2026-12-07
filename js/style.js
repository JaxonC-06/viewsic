// The look shared by the Radial and Wave screens. In phase 4 Claude picks this
// per record (setStyle); until then a tap on either screen steps through presets.
const PRESETS = [
  { name: 'Dusk',    palette: ['#4f9dff', '#b98cff', '#ff7ad9'], background: '#07070b', motion: 1.0 },
  { name: 'Ember',   palette: ['#ff2fa0', '#ff8a3c', '#ffd84a'], background: '#0a0706', motion: 1.15 },
  { name: 'Ultra',   palette: ['#2a4bff', '#a020ff', '#ff2fd0'], background: '#06050c', motion: 0.9 },
  { name: 'Aurora',  palette: ['#3b6bff', '#d8e04a', '#ff4fb0'], background: '#060a24', motion: 1.0 },
  { name: 'Lagoon',  palette: ['#19d3c5', '#3b8bff', '#b6f36a'], background: '#04090c', motion: 0.85 },
];
let i = 0;
try { i = (+localStorage.getItem('vv.preset') || 0) % PRESETS.length; } catch {}
export const style = { ...PRESETS[i] };
export function setStyle(s) { Object.assign(style, s); style.version = (style.version || 0) + 1; }
export function nextPreset() {
  i = (i + 1) % PRESETS.length;
  try { localStorage.setItem('vv.preset', i); } catch {}
  setStyle(PRESETS[i]);
  return style.name;
}

export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
// Size a canvas to its box; returns true if it changed.
export function fit(canvas, maxDpr = 1.5) {
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (!w || !h || (canvas.width === w && canvas.height === h)) return false;
  canvas.width = w; canvas.height = h;
  return true;
}
// Read the band array at a fractional position with a smooth (Catmull-Rom) curve.
export function sample(bands, pos) {
  const n = bands.length - 1;
  pos = Math.max(0, Math.min(n, pos));
  const i = Math.min(n - 1, Math.floor(pos)), f = pos - i;
  const p0 = bands[Math.max(0, i - 1)], p1 = bands[i], p2 = bands[i + 1], p3 = bands[Math.min(n, i + 2)];
  const v = 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
  return v < 0 ? 0 : v;
}
// Follow `src` into `dst` at `rate` (0..1) while blurring neighbouring bands together,
// so line art gets rounded shapes instead of a jagged bar-graph outline.
export function soften(dst, src, rate) {
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const a = src[Math.max(0, i - 2)], b = src[Math.max(0, i - 1)], c = src[i], d = src[Math.min(n - 1, i + 1)], e = src[Math.min(n - 1, i + 2)];
    dst[i] += ((a + 4 * b + 6 * c + 4 * d + e) / 16 - dst[i]) * rate;
  }
}
