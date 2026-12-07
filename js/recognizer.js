// Works out what record is playing by sending a short clip to AudD
// (a Shazam-style fingerprinting service), then filling in album details.
import { lib, np, prefs, setAlbum, setStatus, setTrack, norm } from './store.js';
import { findAlbum, loadAlbum } from './musicdb.js';

const CLIP_MS = 8000;
const MIN_GAP_MS = 15000;          // never ask more often than this

// Record a clip from the live input and return it as a small mono WAV,
// which every fingerprinting service accepts.
async function recordWav(stream, ms) {
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise((res, rej) => { rec.onstop = res; rec.onerror = e => rej(e.error || new Error('Recording failed')); });
  rec.start();
  await new Promise(r => setTimeout(r, ms));
  rec.stop(); await done;
  const buf = await new Blob(chunks).arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const tmp = new Ctx();
  const decoded = await tmp.decodeAudioData(buf);
  tmp.close();
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  let peak = 0; for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const g = peak > 0.001 ? 0.9 / peak : 1;                 // a quiet mic still gives a full-scale clip
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i] * g)) * 32767, true);
  return new Blob([out], { type: 'audio/wav' });
}

async function askAudd(wav, token) {
  const form = new FormData();
  form.append('api_token', token);
  form.append('return', 'apple_music');
  form.append('file', wav, 'clip.wav');
  const res = await fetch('https://api.audd.io/', { method: 'POST', body: form });
  const d = await res.json();
  if (d.status !== 'success') throw new Error(d.error?.error_message || 'The fingerprint service returned an error.');
  const r = d.result;
  if (!r) return null;
  const am = r.apple_music || {};
  return {
    artist: r.artist, title: r.title,
    album: r.album || am.albumName || '',
    year: (am.releaseDate || r.release_date || '').slice(0, 4),
    label: r.label || '',
    genre: (am.genreNames || []).filter(g => g !== 'Music')[0] || '',
    art: am.artwork?.url ? am.artwork.url.replace('{w}', '600').replace('{h}', '600') : '',
  };
}

// Turn a fingerprint hit into an album in the library.
async function adopt(hit) {
  const owned = lib.findTrack(hit.artist, hit.title);
  if (owned) { setAlbum(owned.album, owned.track); return; }
  let album = null;
  try {
    const rg = hit.album && await findAlbum(hit.artist, hit.album);
    // a loose text search can land on a different artist entirely: only trust a match on the artist too
    const a = norm(hit.artist), b = norm(rg?.artist);
    if (rg && a && b && (a.includes(b) || b.includes(a))) album = await loadAlbum(rg);
  } catch (err) { console.warn(err); }
  if (!album) {                                             // details unavailable: keep what the fingerprint told us
    album = { id: 'fp:' + norm(hit.artist) + ':' + norm(hit.album || hit.title), title: hit.album || hit.title,
      artist: hit.artist, year: hit.year, label: hit.label, cover: hit.art, tracks: [{ n: '', title: hit.title, ms: 0 }] };
  }
  album.genre = hit.genre; album.coverAlt = hit.art;
  if (!album.label) album.label = hit.label;
  const match = (album.tracks || []).find(t => norm(t.title) === norm(hit.title));
  setAlbum(album, match ? match.title : hit.title);
}

export class Recognizer {
  constructor(engine) {
    this.engine = engine;
    this.busy = false; this.lastAsk = 0;
    this.floor = 0.02; this.quiet = 0; this.loud = 0; this.pending = false; this.tries = 0; this.retryAt = 0;
  }
  get token() { return prefs.get('auddToken', ''); }

  // Called every frame. Watches for the needle drop and the gaps between tracks.
  tick(dt, now) {
    const e = this.engine;
    if (e.source !== 'input') return;
    const v = e.rawLevel;
    // the noise floor creeps up slowly and drops quickly, so it settles on the room's hush
    this.floor = v < this.floor ? this.floor + (v - this.floor) * Math.min(1, dt * 4) : this.floor + (v - this.floor) * Math.min(1, dt * 0.01);
    const music = v > this.floor * 2.2 + 0.025;
    if (music) {
      this.loud += dt;
      if (this.quiet > 0.7 && !this.pending) { this.pending = true; this.tries = 0; }   // silence just ended: new track or new side
      if (this.loud > 1) this.quiet = 0;
      if (this.pending && this.loud > 3.5 && !this.busy && now > this.retryAt && now - this.lastAsk > MIN_GAP_MS) this.identify(true);
    } else {
      this.quiet += dt;
      if (this.quiet > 0.7) this.loud = 0;
      if (this.quiet > 6 && np.status === 'listening') setStatus('idle');
    }
  }

  // auto = triggered by the music itself; otherwise the Identify button.
  async identify(auto = false) {
    if (this.busy) return;
    const stream = this.engine.stream;
    if (!stream) return setStatus('error', 'Identifying needs the microphone. Choose it in settings.');
    if (!this.token) { this.pending = false; return setStatus('error', 'Add your AudD token in settings to identify records automatically.'); }
    this.busy = true; this.lastAsk = performance.now();
    setStatus('listening', 'Listening…');
    try {
      const wav = await recordWav(stream, CLIP_MS);
      setStatus('listening', 'Identifying…');
      const hit = await askAudd(wav, this.token);
      if (hit) {
        this.pending = false;
        setStatus('listening', `Found ${hit.title}. Fetching the album…`);
        await adopt(hit);
        setStatus('matched');
      } else if (auto && ++this.tries < 3) {
        this.retryAt = performance.now() + 25000;           // try again further into the track
        setStatus('idle');
      } else {
        this.pending = false;
        setStatus('nomatch', 'No match. Pick the record from your library.');
      }
    } catch (err) {
      this.pending = false;
      setStatus('error', err.message || 'Identifying failed.');
    } finally { this.busy = false; }
  }
}
export { setTrack };
