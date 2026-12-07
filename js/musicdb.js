// Album details from MusicBrainz (free, no key). It allows about one request
// a second and is sometimes busy, so calls are queued and retried.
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
export const coverUrl = id => `https://coverartarchive.org/release-group/${id}/front-500`;

// Free-text search, for the library's "add a record" box.
export async function searchAlbums(text) {
  const d = await mb('release-group/?limit=15&query=' + encodeURIComponent(text));
  return (d['release-groups'] || []).map(group);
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
