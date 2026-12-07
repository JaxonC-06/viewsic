// Album details from MusicBrainz (free, no key). It allows about one request
// a second and is sometimes busy, so calls are queued and retried.
import { words, variants } from './store.js';

const ROOT = 'https://musicbrainz.org/ws/2/';
let chain = Promise.resolve();
const wait = ms => new Promise(r => setTimeout(r, ms));

function mb(path) {
  const run = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(ROOT + path + (path.includes('?') ? '&' : '?') + 'fmt=json');
      await wait(1100);
      if (res.ok) return res.json();
      if (res.status !== 503 && res.status !== 429) throw new Error('MusicBrainz error ' + res.status);
      await wait(1500 * (attempt + 1));
    }
    throw new Error('MusicBrainz is busy. Try again in a moment.');
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}
const credit = ac => (ac || []).map(c => (c.name || c.artist?.name || '') + (c.joinphrase || '')).join('');
const quote = s => '"' + String(s).replace(/["\\]/g, ' ') + '"';
const tidy = s => String(s || '').replace(/\s*[\(\[][^\)\]]*(deluxe|remaster|edition|version|expanded|anniversary|bonus)[^\)\]]*[\)\]]/ig, '').trim();
const group = g => ({
  id: g.id, title: g.title, artist: credit(g['artist-credit']),
  year: (g['first-release-date'] || '').slice(0, 4), type: g['primary-type'] || '',
});
export const coverUrl = (id, size = 500) => `https://coverartarchive.org/release-group/${id}/front-${size}`;

// Search for the library's "add a record" box. MusicBrainz has no popularity
// figure, so results are ranked by how many pressings an album has had: a
// famous record has been issued hundreds of times, an obscure namesake once.
export async function searchAlbums(text) {
  const ws = words(text);
  if (!ws.length) return [];
  // every word must appear in the artist or the title
  const q = ws.map(w => { const v = variants(w).join(' OR '); return `(artist:(${v}) OR releasegroup:(${v}))`; }).join(' AND ');
  // Albums first: a one-word title like "Thriller" matches hundreds of singles and EPs
  // that would otherwise crowd the famous album out of the first page of results.
  let found = (await mb('release-group/?limit=100&query=' + encodeURIComponent(`(${q}) AND primarytype:album`)))['release-groups'] || [];
  if (found.length < 5) {
    const more = (await mb('release-group/?limit=100&query=' + encodeURIComponent(q)))['release-groups'] || [];
    found = found.concat(more.filter(g => !found.some(f => f.id === g.id)));
  }
  const rank = g => {
    const studio = g['primary-type'] === 'Album' && !(g['secondary-types'] || []).length;
    const title = words(g.title), exact = title.length && title.every(t => ws.some(w => variants(w).includes(t)));
    return (studio ? 1000 : g['primary-type'] === 'Album' ? 300 : 0) + (exact ? 150 : 0) + Math.min(400, (g.count || 1) * 4) + (g.score || 0) / 10;
  };
  return found.sort((a, b) => rank(b) - rank(a)).slice(0, 15).map(g => ({
    ...group(g), type: [g['primary-type'], ...(g['secondary-types'] || [])].filter(Boolean).join(', '),
  }));
}

// Best album match for an artist + album name (as a fingerprint service reports them).
export async function findAlbum(artist, album) {
  const q = `releasegroup:${quote(tidy(album))} AND artist:${quote(artist)}`;
  let list = (await mb('release-group/?limit=8&query=' + encodeURIComponent(q)))['release-groups'] || [];
  if (!list.length) list = (await mb('release-group/?limit=8&query=' + encodeURIComponent(tidy(album) + ' ' + artist)))['release-groups'] || [];
  if (!list.length) return null;
  return group(list.find(g => g['primary-type'] === 'Album') || list[0]);
}

// Full album record (tracklist, label) for a release group, preferring a vinyl pressing.
export async function loadAlbum(rg) {
  const album = { id: rg.id, title: rg.title, artist: rg.artist, year: rg.year, label: '', cover: coverUrl(rg.id), tracks: [] };
  const d = await mb('release/?limit=50&query=' + encodeURIComponent(`rgid:${rg.id} AND status:official`));
  const rels = d.releases || [];
  if (!rels.length) return album;
  const isVinyl = r => (r.media || []).some(m => /vinyl/i.test(m.format || ''));
  rels.sort((a, b) => (isVinyl(b) - isVinyl(a)) || (a.date || '9999').localeCompare(b.date || '9999'));
  const full = await mb(`release/${rels[0].id}?inc=recordings+labels`);
  album.label = full['label-info']?.find(l => l.label)?.label.name || '';
  for (const m of full.media || []) for (const t of m.tracks || []) {
    album.tracks.push({ n: t.number || String(t.position), title: t.title, ms: t.length || t.recording?.length || 0 });
  }
  return album;
}
