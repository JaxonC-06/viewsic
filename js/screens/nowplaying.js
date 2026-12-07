// Screen 4: what is on the platter — cover, tracklist and a few live numbers.
import { np, lib, onChange, setTrack, esc } from '../store.js';
import { Tempo } from '../tempo.js';
import { director, onDirector } from '../artdirector.js';

const VINYL = `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="96" fill="#0c0c0e"/>
<g fill="none" stroke="#1d1d21" stroke-width="1.5"><circle cx="100" cy="100" r="84"/><circle cx="100" cy="100" r="72"/><circle cx="100" cy="100" r="60"/><circle cx="100" cy="100" r="48"/></g>
<circle cx="100" cy="100" r="30" fill="#2a2a30"/><circle cx="100" cy="100" r="4" fill="#0c0c0e"/></svg>`;
const mmss = ms => ms ? `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}` : '';

export function createNowPlaying(engine, actions) {
  const el = document.createElement('section');
  el.className = 'screen now';
  el.innerHTML = `
    <div class="now-bg"></div>
    <div class="now-grid">
      <div class="now-cover"></div>
      <div class="now-info">
        <p class="now-status"></p>
        <h2 class="now-title"></h2>
        <p class="now-artist"></p>
        <p class="now-meta"></p>
        <p class="now-notes"></p>
        <p class="now-people"></p>
        <ol class="now-tracks"></ol>
        <div class="now-stats">
          <div><b class="s-bpm">–</b><span>BPM (approx.)</span></div>
          <div><div class="meter"><i></i></div><span>Level</span></div>
          <div><b class="s-plays">0</b><span>Spins of this record</span></div>
          <div><b class="s-lib">0</b><span>Records in library</span></div>
        </div>
        <div class="now-actions">
          <button data-act="identify">Identify now</button>
          <button data-act="library">Library</button>
          <button data-act="redesign" hidden>New look</button>
          <button data-act="clear" hidden>Clear record</button>
        </div>
      </div>
    </div>`;
  const q = s => el.querySelector(s);
  const tempo = new Tempo();
  let last = 0, shownBpm = '', coverFor = null;

  el.querySelector('.now-actions').addEventListener('click', e => {
    const act = e.target.dataset?.act;
    if (act) actions[act]();
  });
  q('.now-tracks').addEventListener('click', e => {
    const li = e.target.closest('li');
    if (li && np.album) setTrack(np.album.tracks[+li.dataset.i].title);
  });

  function paintCover(a) {
    const box = q('.now-cover'), bg = q('.now-bg');
    const key = a ? a.id + '|' + a.cover : '';
    if (key === coverFor) return;
    coverFor = key;
    box.innerHTML = VINYL; bg.style.backgroundImage = '';
    const tryLoad = urls => {
      const url = urls.shift();
      if (!url) return;
      const img = new Image();
      img.alt = a.title + ' cover';
      img.onload = () => { if (coverFor === key) { box.innerHTML = ''; box.appendChild(img); bg.style.backgroundImage = `url("${url}")`; } };
      img.onerror = () => tryLoad(urls);
      img.src = url;
    };
    if (a) tryLoad([a.cover, a.coverAlt].filter(Boolean));
  }

  function paint() {
    const a = np.album;
    const busy = np.status === 'listening';
    q('.now-status').textContent = np.message || (a ? '' : 'Nothing identified yet');
    q('.now-status').className = 'now-status ' + np.status;
    q('[data-act=identify]').disabled = busy;
    q('.now-title').textContent = a ? a.title : 'Drop the needle';
    q('.now-artist').textContent = a ? a.artist : 'Viewsic will work out what is playing, or pick a record from your library.';
    const art = a?.art;
    q('.now-meta').innerHTML = a ? esc([a.year, a.label, a.genre, art?.mood].filter(Boolean).join(' · '))
      + (art ? `<span class="now-swatch">${art.palette.map(c => `<i style="background:${esc(c)}"></i>`).join('')}</span>` : '') : '';
    const notes = q('.now-notes');
    notes.className = 'now-notes' + (art ? '' : ' hint');
    notes.innerHTML = !a ? '' : art ? esc(art.notes) + '<small>Written by Claude; details may be imperfect.</small>' : esc(director.message);
    q('.now-people').innerHTML = art ? art.personnel.map(p => `<b>${esc(p.name)}</b> ${esc(p.role)}`).join(' · ') : '';
    q('[data-act=clear]').hidden = !a;
    const re = q('[data-act=redesign]');
    re.hidden = !art; re.disabled = director.status === 'working';
    q('.now-tracks').innerHTML = a ? (a.tracks || []).map((t, i) =>
      `<li data-i="${i}" class="${t.title === np.track ? 'on' : ''}"><span class="n">${esc(t.n)}</span><span class="t">${esc(t.title)}</span><span class="d">${mmss(t.ms)}</span></li>`).join('') : '';
    // Keep the current track in view by scrolling the list itself. (scrollIntoView also
    // drags the whole page sideways to this screen when another screen is showing.)
    const list = q('.now-tracks'), on = q('.now-tracks li.on');
    if (on) {
      const top = on.offsetTop - list.offsetTop, bottom = top + on.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
    q('.s-plays').textContent = a ? a.plays || 0 : 0;
    q('.s-lib').textContent = lib.count();
    paintCover(a);
  }
  onChange(paint); onDirector(paint); paint();

  const bar = q('.meter i');
  function render(now) {
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now;
    tempo.push(engine.bass, dt);
    bar.style.transform = `scaleX(${Math.min(1, engine.level * 1.8).toFixed(3)})`;
    const b = tempo.bpm ? String(Math.round(tempo.bpm)) : '–';
    if (b !== shownBpm) { shownBpm = b; q('.s-bpm').textContent = b; }
  }
  // keep the tempo estimate warm while other screens are showing
  function background(now) { const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016); last = now; tempo.push(engine.bass, dt); }

  return { el, name: 'Now playing', render, background };
}
