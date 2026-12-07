// Everything Viewsic remembers lives in this tablet's browser storage:
// the record library, the spin history and what is on the platter now.
const read = (k, d) => { try { const v = localStorage.getItem('vv.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem('vv.' + k, JSON.stringify(v)); } catch {} };
export const prefs = { get: read, set: write };

export const norm = s => (s || '').toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, ' ')                       // (Remastered 2011), [Deluxe]
  .replace(/\s-\s.*(remaster|version|edit|mix|mono|stereo).*$/i, ' ')
  .normalize('NFKD').replace(/[^a-z0-9]+/g, '');
// Search words, with "2" and "ii" treated as the same word so "zeppelin 2" finds "Led Zeppelin II".
const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
export const words = s => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
export const variants = w => { const n = ROMAN.indexOf(w); return /^([1-9]|10)$/.test(w) ? [w, ROMAN[+w]] : n > 0 ? [w, String(n)] : [w]; };
// True when every word of the query appears in the text (as a whole word or the start of one).
export function matches(query, text) {
  const have = words(text);
  return words(query).every(q => variants(q).some(v => have.some(h => h === v || (v.length > 2 && h.startsWith(v)))));
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- library: { [albumId]: album } ----
let library = read('library', {});
let history = read('history', []);                         // [{ id, track, at }]
export const lib = {
  all() { return Object.values(library).sort((a, b) => (b.lastPlayed || b.addedAt) - (a.lastPlayed || a.addedAt)); },
  get(id) { return library[id] || null; },
  count() { return Object.keys(library).length; },
  save(album) {
    const old = library[album.id];
    library[album.id] = { plays: 0, addedAt: Date.now(), ...old, ...album };
    write('library', library);
    return library[album.id];
  },
  remove(id) { delete library[id]; write('library', library); },
  // Find an album we already own that has this track by this artist.
  findTrack(artist, title) {
    const a = norm(artist), t = norm(title);
    if (!t) return null;
    for (const al of Object.values(library)) {
      const la = norm(al.artist);
      if (a && la && !la.includes(a) && !a.includes(la)) continue;
      const tr = (al.tracks || []).find(x => norm(x.title) === t);
      if (tr) return { album: al, track: tr.title };
    }
    return null;
  },
  totalSpins() { return history.length; },
};

// ---- what is playing ----
const listeners = new Set();
export const np = { album: null, track: null, status: 'idle', message: '' };
export function onChange(fn) { listeners.add(fn); }
export function setStatus(status, message = '') { np.status = status; np.message = message; listeners.forEach(f => f()); }
export function setTrack(title) {
  np.track = title; write('now', { id: np.album?.id, track: title });
  listeners.forEach(f => f());
}
export function setAlbum(album, track = null) {
  const now = Date.now();
  let saved = lib.save(album);
  const changed = np.album?.id !== saved.id;
  // one "spin" per sitting: a new record, or the same one after a long break
  if (changed || now - (saved.lastPlayed || 0) > 45 * 60 * 1000) {
    saved = lib.save({ ...saved, plays: (saved.plays || 0) + 1 });
    history.push({ id: saved.id, at: now });
    if (history.length > 2000) history = history.slice(-2000);
    write('history', history);
  }
  saved = lib.save({ ...saved, lastPlayed: now });
  np.album = saved; np.track = track;
  write('now', { id: saved.id, track });
  listeners.forEach(f => f());
}
export function clearAlbum() {
  np.album = null; np.track = null; np.status = 'idle'; np.message = '';
  write('now', null);
  listeners.forEach(f => f());
}
// restore the last record on launch
const last = read('now', null);
if (last?.id && library[last.id]) { np.album = library[last.id]; np.track = last.track || null; }
