import { AudioEngine } from './audio.js';
import { createPetru } from './screens/petru.js';
import { createRadial } from './screens/radial.js';
import { createWave } from './screens/wave.js';
import { createNowPlaying } from './screens/nowplaying.js';
import { createLibrary } from './library-ui.js';
import { Recognizer } from './recognizer.js';
import { prefs, np, clearAlbum } from './store.js';

const VERSION = 10;                  // shown in settings, to tell which build the tablet is running
import { direct } from './artdirector.js';

const $ = id => document.getElementById(id);
const engine = new AudioEngine();
window.vv = { engine };            // for poking at from the console

const recognizer = new Recognizer(engine);
window.vv.recognizer = recognizer;
const library = createLibrary();
document.body.appendChild(library.el);

const screens = [
  createPetru(engine),
  createRadial(engine, msg => toast(msg, 1400)),
  createWave(engine, msg => toast(msg, 1400)),
  createNowPlaying(engine, { identify: () => recognizer.identify(false), library: () => library.open(), redesign: () => direct(np.album, true), clear: () => clearAlbum() }),
];

// ---------- screen strip + swipe ----------
const strip = $('screens'), dots = $('dots');
let index = 0;
try { index = Math.min(screens.length - 1, +localStorage.getItem('vv.screen') || 0); } catch {}
screens.forEach(s => { strip.appendChild(s.el); dots.appendChild(document.createElement('span')); });
function go(i) {
  index = Math.max(0, Math.min(screens.length - 1, i));
  strip.style.transform = `translateX(${-index * 100}%)`;
  [...dots.children].forEach((d, n) => d.classList.toggle('on', n === index));
  try { localStorage.setItem('vv.screen', index); } catch {}
  showChrome();
}
let chromeTimer;
function showChrome() {
  document.body.classList.add('show-chrome');
  clearTimeout(chromeTimer);
  chromeTimer = setTimeout(() => document.body.classList.remove('show-chrome'), 3200);
}
let swipe = null;
strip.addEventListener('pointerdown', e => { swipe = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
window.addEventListener('pointerup', e => {
  if (!swipe || swipe.id !== e.pointerId) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(index + (dx < 0 ? 1 : -1));
  else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) { showChrome(); screens[index].tap?.(); }
});
window.addEventListener('pointercancel', () => { swipe = null; });
window.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight') go(index + 1);
  if (e.key === 'ArrowLeft') go(index - 1);
});

// Safety net: the screens move by transform only, so the page itself must never be scrolled.
window.addEventListener('scroll', () => {
  if (document.body.scrollLeft || document.documentElement.scrollLeft || window.scrollX) {
    document.body.scrollLeft = 0; document.documentElement.scrollLeft = 0; window.scrollTo(0, 0);
  }
}, true);

// ---------- keep the tablet awake and full screen ----------
let wake = null;
async function keepAwake() {
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
async function goFullscreen() {
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {}
  try { await screen.orientation?.lock?.('landscape'); } catch {}
}

// ---------- start + settings ----------
function toast(msg, ms = 5000) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}
function micError(err) {
  if (!window.isSecureContext) return 'The microphone only works when the page is served over https.';
  if (err?.name === 'NotAllowedError') return 'Microphone permission was refused.';
  if (err?.name === 'NotFoundError') return 'No audio input was found.';
  return err?.message || 'The audio input could not be opened.';
}
async function begin(useMic) {
  goFullscreen(); keepAwake();
  if (useMic) {
    try { await engine.useInput(); }
    catch (err) { engine.useDemo(); toast(micError(err) + ' Running the demo signal instead.'); }
  } else engine.useDemo();
  $('start').hidden = true;
  $('start').style.display = 'none';
  showChrome();
}
$('start-mic').onclick = () => begin(true);
$('start-demo').onclick = () => begin(false);

async function openSettings() {
  const sel = $('source'), note = $('settings-note');
  note.textContent = '';
  $('version').textContent = 'Viewsic version ' + VERSION;
  $('audd').value = prefs.get('auddToken', '');
  $('claude').value = prefs.get('claudeKey', '');
  const inputs = await engine.listInputs();
  sel.innerHTML = '';
  sel.add(new Option('Demo signal', 'demo'));
  if (!inputs.length || !inputs.some(d => d.label)) sel.add(new Option('Microphone', 'input:'));
  inputs.filter(d => d.label).forEach(d => sel.add(new Option(d.label, 'input:' + d.deviceId)));
  sel.value = engine.source === 'demo' ? 'demo'
    : ([...sel.options].find(o => o.value === 'input:' + engine.deviceId)?.value ?? sel.options[1].value);
  $('settings').hidden = false;
}
$('gear').onclick = e => { e.stopPropagation(); openSettings(); };
$('source').onchange = async e => {
  const v = e.target.value, note = $('settings-note');
  if (v === 'demo') { engine.useDemo(); note.textContent = ''; return; }
  try { await engine.useInput(v.slice(6) || null); await openSettings(); note.textContent = 'Listening.'; }
  catch (err) { engine.useDemo(); e.target.value = 'demo'; note.textContent = micError(err); }
};
$('settings-close').onclick = () => { $('settings').hidden = true; };
$('audd').onchange = e => prefs.set('auddToken', e.target.value.trim());
$('audd').addEventListener('keydown', e => e.stopPropagation());
$('claude').onchange = e => { prefs.set('claudeKey', e.target.value.trim()); direct(np.album); };
$('claude').addEventListener('keydown', e => e.stopPropagation());
// "Install app" appears when Chrome is willing to install Viewsic to the home screen
let installEvent = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('install').hidden = false; });
$('install').onclick = async () => { await installEvent?.prompt(); installEvent = null; $('install').hidden = true; };
$('fullscreen').onclick = () => { document.fullscreenElement ? document.exitFullscreen() : goFullscreen(); };
for (const id of ['start', 'settings', 'gear']) $(id).addEventListener('pointerdown', e => e.stopPropagation());

// ---------- frame loop: only the visible screen draws ----------
let lastFrame = 0;
function frame(now) {
  const dt = Math.min(0.1, lastFrame ? (now - lastFrame) / 1000 : 0.016); lastFrame = now;
  engine.update(now);
  recognizer.tick(dt, now);
  screens[index].render(now);
  for (let i = 0; i < screens.length; i++) if (i !== index) screens[i].background?.(now);
  requestAnimationFrame(frame);
}
go(index);
requestAnimationFrame(frame);

// ?demo skips the start panel (handy for testing)
if (new URLSearchParams(location.search).has('demo')) begin(false);
