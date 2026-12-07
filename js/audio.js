// Audio engine: turns whatever the tablet hears into a small set of numbers
// every frame that the screens draw from.
//
//   engine.bands   Float32Array(BANDS), 0..1, log-spaced 40 Hz – 16 kHz, smoothed
//   engine.peaks   Float32Array(BANDS), slow-falling peak hold per band
//   engine.level   overall loudness 0..1
//   engine.bass    low-end energy 0..1
//   engine.spectrum / engine.wave   raw analyser data (for later screens)
//
// Sources: 'demo' (synthesised, needs no permission) or an input device
// (the built-in mic now, a USB line-in later — same code path, different deviceId).

export const BANDS = 32;
const F_MIN = 40, F_MAX = 16000;
const FFT = 4096;

export class AudioEngine {
  constructor() {
    this.bands = new Float32Array(BANDS);
    this.peaks = new Float32Array(BANDS);
    this.level = 0;
    this.bass = 0;
    this.rawLevel = 0;           // loudness before any gain: used to tell music from silence
    this.sensitivity = 0.5;      // 0..1, set by the knob
    this.source = 'demo';        // 'demo' | 'input'
    this.deviceId = null;
    this.spectrum = new Uint8Array(FFT / 2);
    this.wave = new Uint8Array(FFT);
    this._raw = new Float32Array(BANDS);
    this._agc = 0.5;
    this._ctx = null; this._analyser = null; this._stream = null; this._node = null;
    this._last = 0;
  }

  useDemo() {
    this._stopStream();
    this.source = 'demo';
  }

  // Throws if permission is denied or no input exists.
  async useInput(deviceId = null) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open an audio input here.');
    const audio = {
      // The phone-call processing wrecks music: turn all of it off.
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    };
    if (deviceId) audio.deviceId = { exact: deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    this._stopStream();
    if (!this._ctx) this._ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this._ctx.state === 'suspended') await this._ctx.resume();
    const analyser = this._ctx.createAnalyser();
    analyser.fftSize = FFT;
    analyser.smoothingTimeConstant = 0.55;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -18;
    this._node = this._ctx.createMediaStreamSource(stream);
    this._node.connect(analyser);            // never connected to the speakers
    this._analyser = analyser;
    this._stream = stream;
    this.source = 'input';
    this.deviceId = stream.getAudioTracks()[0]?.getSettings().deviceId || deviceId;
    this._agc = 0.5;
  }

  get stream() { return this.source === 'input' ? this._stream : null; }

  async listInputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter(d => d.kind === 'audioinput');
  }

  _stopStream() {
    this._node?.disconnect();
    this._stream?.getTracks().forEach(t => t.stop());
    this._node = this._stream = this._analyser = null;
  }

  // Call once per frame. now = performance.now()
  update(now) {
    const dt = Math.min(0.1, this._last ? (now - this._last) / 1000 : 0.016);
    this._last = now;
    const raw = this._raw;
    if (this.source === 'input' && this._analyser) this._readInput(raw);
    else demoBands(now / 1000, raw);

    // Automatic gain: follow the loudest band slowly so a quiet room and a
    // loud room both fill the display; the knob scales on top of that.
    let top = 0, mean = 0;
    for (let i = 0; i < BANDS; i++) { if (raw[i] > top) top = raw[i]; mean += raw[i]; }
    this.rawLevel = mean / BANDS;
    this._agc = top > this._agc ? top : this._agc + (top - this._agc) * Math.min(1, dt * 0.25);
    const auto = this.source === 'input' ? 0.85 / Math.max(this._agc, 0.22) : 1;
    const gain = auto * (0.35 + this.sensitivity * 1.3);

    const attack = Math.min(1, dt * 28), fall = dt * 1.5, peakFall = dt * 0.45;
    let sum = 0, bass = 0;
    for (let i = 0; i < BANDS; i++) {
      const target = Math.min(1, raw[i] * gain);
      const cur = this.bands[i];
      this.bands[i] = target > cur ? cur + (target - cur) * attack : Math.max(target, cur - fall);
      this.peaks[i] = this.bands[i] >= this.peaks[i] ? this.bands[i] : Math.max(this.bands[i], this.peaks[i] - peakFall);
      sum += this.bands[i];
      if (i < 5) bass += this.bands[i];
    }
    this.level = sum / BANDS;
    this.bass = bass / 5;
  }

  _readInput(out) {
    const a = this._analyser;
    a.getByteFrequencyData(this.spectrum);
    a.getByteTimeDomainData(this.wave);
    const hzPerBin = this._ctx.sampleRate / FFT;
    const ratio = F_MAX / F_MIN;
    const floor = 0.12;                         // ignore room hiss
    for (let i = 0; i < BANDS; i++) {
      const lo = F_MIN * Math.pow(ratio, i / BANDS) / hzPerBin;
      const hi = F_MIN * Math.pow(ratio, (i + 1) / BANDS) / hzPerBin;
      let v = 0;
      const b0 = Math.floor(lo), b1 = Math.max(b0, Math.ceil(hi) - 1);
      if (b1 === b0) {                          // narrow low bands: interpolate
        const f = (lo + hi) / 2 - b0;
        v = this.spectrum[b0] * (1 - f) + (this.spectrum[b0 + 1] || 0) * f;
      } else {
        for (let b = b0; b <= b1; b++) if (this.spectrum[b] > v) v = this.spectrum[b];
      }
      v /= 255;
      v *= 1 + (i / BANDS) * 0.9;               // music rolls off toward the treble; lift it
      out[i] = Math.max(0, (v - floor) / (1 - floor));
    }
  }
}

// ---- demo signal: a made-up groove so every screen can be tuned without a record ----
function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

function demoBands(t, out) {
  const bps = 112 / 60;
  const beat = t * bps, bi = Math.floor(beat), ph = beat - bi;
  const bar = Math.floor(bi / 4), inBar = bi % 4;
  const kick = Math.exp(-ph * 7);
  const snare = (inBar === 1 || inBar === 3) ? Math.exp(-ph * 9) : 0;
  const hat = Math.exp(-((beat * 2) % 1) * 14) * 0.5;
  const bassNote = 2 + Math.floor(hash(bar * 4 + (inBar >> 1)) * 5);
  const section = 0.72 + 0.28 * Math.sin(t * 0.21);     // slow swell, like verse/chorus
  for (let i = 0; i < BANDS; i++) {
    const x = i / (BANDS - 1);
    let v = 0;
    v += kick * Math.exp(-Math.pow(i / 2.6, 2)) * 1.0;
    v += Math.exp(-Math.pow((i - bassNote) / 1.5, 2)) * (0.55 + 0.25 * Math.sin(ph * Math.PI));
    v += snare * Math.exp(-Math.pow((i - 17) / 5, 2)) * 0.8;
    v += hat * Math.exp(-Math.pow((i - 28) / 3, 2));
    // wandering melodic voices
    for (let k = 0; k < 3; k++) {
      const c = 9 + k * 5 + Math.sin(t * (0.5 + k * 0.37) + k * 2.1) * 4;
      const amp = 0.38 + 0.28 * Math.sin(t * (1.3 + k * 0.6) + k);
      v += Math.exp(-Math.pow((i - c) / 1.8, 2)) * amp;
    }
    v += hash(i * 13.7 + Math.floor(t * 20)) * 0.10;     // sparkle
    v *= (1 - x * 0.35) * section;
    out[i] = Math.max(0, Math.min(1, v));
  }
}
