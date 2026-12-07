// The library panel: your records as a cover grid, a filter box, and a
// search of MusicBrainz for adding one that fingerprinting missed.
import { lib, np, setAlbum, clearAlbum, esc, matches } from './store.js';
import { searchAlbums, loadAlbum, coverUrl } from './musicdb.js';

export function createLibrary() {
  const el = document.createElement('div');
  el.className = 'overlay library'; el.hidden = true;
  el.innerHTML = `
    <div class="lib-panel">
      <header>
        <input type="search" placeholder="Search your records, or type an album to add" autocomplete="off" enterkeyhint="search">
        <button data-act="online">Find online</button>
        <button data-act="none">No record</button>
        <button data-act="edit">Remove records</button>
        <button data-act="close" class="primary">Done</button>
      </header>
      <p class="lib-note"></p>
      <div class="lib-results" hidden></div>
      <div class="lib-grid"></div>
    </div>`;
  const q = s => el.querySelector(s);
  const input = q('input'), grid = q('.lib-grid'), results = q('.lib-results'), note = q('.lib-note');
  let editing = false, found = [];

  function paint() {
    const f = input.value.trim();
    const all = lib.all();
    const list = f ? all.filter(a => matches(f, a.artist + ' ' + a.title)) : all;
    q('[data-act=none]').hidden = !np.album;
    grid.classList.toggle('editing', editing);
    q('[data-act=edit]').hidden = !all.length;
    grid.innerHTML = list.map(a => `
      <button class="tile" data-id="${esc(a.id)}">
        <span class="art">${a.cover ? `<img loading="lazy" src="${esc(a.cover)}" alt="" ${a.coverAlt ? `data-alt="${esc(a.coverAlt)}"` : ''}>` : ''}</span>
        <b>${esc(a.title)}</b><small>${esc(a.artist)}</small>
        <i class="del" data-del="${esc(a.id)}" aria-label="Remove">×</i>
      </button>`).join('');
    if (!results.hidden) return;
    note.textContent = !all.length ? 'Your library is empty. Records are added here as they are identified, or type an album name and choose Find online.'
      : editing ? 'Tap the red × on a record to remove it from your library.'
      : !list.length ? 'Not in your library. Choose Find online to add it.' : '';
  }
  // a cover that fails to load falls back to the second source, then to a blank sleeve
  el.addEventListener('error', e => {
    const img = e.target;
    if (img.tagName !== 'IMG') return;
    if (img.dataset.alt) { img.src = img.dataset.alt; delete img.dataset.alt; } else img.remove();
  }, true);

  async function online() {
    const text = input.value.trim();
    if (text.length < 2) { note.textContent = 'Type an album or artist first.'; return; }
    note.textContent = 'Searching…'; results.hidden = false; results.innerHTML = '';
    try {
      found = await searchAlbums(text);
      note.textContent = found.length ? 'Tap the right record to add it.' : 'Nothing found. Try the artist and album together.';
      results.innerHTML = found.map((g, i) =>
        `<button data-i="${i}"><span class="thumb"><img loading="lazy" src="${coverUrl(g.id, 250)}" alt=""></span>
          <span class="txt"><b>${esc(g.title)}</b><span>${esc(g.artist)}${g.year ? ' · ' + g.year : ''}${g.type ? ' · ' + esc(g.type) : ''}</span></span></button>`).join('');
    } catch (err) { note.textContent = err.message; }
  }
  async function add(g) {
    note.textContent = `Adding ${g.title}…`; results.innerHTML = '';
    try { setAlbum(await loadAlbum(g)); close(); }
    catch (err) { note.textContent = err.message; }
  }
  function close() { el.hidden = true; results.hidden = true; input.value = ''; editing = false; input.blur(); }

  input.addEventListener('input', () => { results.hidden = true; paint(); });
  const stopEditing = () => { editing = false; q('[data-act=edit]').textContent = 'Remove records'; };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { input.blur(); online(); } e.stopPropagation(); });
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('click', e => {
    const act = e.target.dataset?.act;
    if (act === 'close') return close();
    if (act === 'online') { stopEditing(); paint(); return online(); }
    if (act === 'none') { clearAlbum(); return close(); }
    if (act === 'edit') { editing = !editing; e.target.textContent = editing ? 'Finish removing' : 'Remove records'; return paint(); }
    const del = e.target.dataset?.del;
    if (del) { if (np.album?.id === del) clearAlbum(); lib.remove(del); return paint(); }
    const res = e.target.closest('.lib-results button');
    if (res) return add(found[+res.dataset.i]);
    const tile = e.target.closest('.tile');
    if (tile && !editing) { setAlbum(lib.get(tile.dataset.id)); close(); }
  });

  return { el, open() { el.hidden = false; q('[data-act=edit]').textContent = 'Remove records'; paint(); } };
}
