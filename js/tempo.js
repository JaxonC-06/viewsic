// Rough tempo estimate from the rhythm of the bass.
const RATE = 50, SIZE = 512;                               // about ten seconds of history

export class Tempo {
  constructor() { this.buf = new Float32Array(SIZE); this.i = 0; this.acc = 0; this.since = 0; this.bpm = null; this.filled = 0; }
  push(value, dt) {
    this.acc += dt; this.since += dt;
    while (this.acc >= 1 / RATE) {
      this.acc -= 1 / RATE;
      this.buf[this.i] = value; this.i = (this.i + 1) % SIZE; this.filled = Math.min(SIZE, this.filled + 1);
    }
    if (this.since > 1.5 && this.filled === SIZE) { this.since = 0; this._estimate(); }
  }
  _estimate() {
    const on = new Float32Array(SIZE);
    let energy = 0;
    for (let k = 1; k < SIZE; k++) {
      const d = this.buf[(this.i + k) % SIZE] - this.buf[(this.i + k - 1) % SIZE];
      on[k] = d > 0 ? d : 0; energy += on[k] * on[k];
    }
    if (energy < 0.02) { this.bpm = null; return; }         // nothing rhythmic to hear
    const corr = lag => { let s = 0; for (let k = lag; k < SIZE; k++) s += on[k] * on[k - lag]; return s / (SIZE - lag); };
    const lo = Math.round(RATE * 60 / 180), hi = Math.round(RATE * 60 / 70);
    let best = lo, bestV = -1;
    for (let lag = lo; lag <= hi; lag++) { const v = corr(lag); if (v > bestV) { bestV = v; best = lag; } }
    if (bestV < (energy / SIZE) * 0.12) { this.bpm = null; return; }
    const a = corr(best - 1), b = bestV, c = corr(best + 1), den = a - 2 * b + c;
    const fine = best + (den ? 0.5 * (a - c) / den : 0);
    const bpm = RATE * 60 / fine;
    this.bpm = this.bpm && Math.abs(this.bpm - bpm) < 8 ? this.bpm * 0.6 + bpm * 0.4 : bpm;
  }
}
