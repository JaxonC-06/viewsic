// Claude as art director: once per record, it picks the colours and motion
// for the Radial and Wave screens and writes a short liner note. The result
// is saved with the album, so each record costs one request, ever.
import { lib, np, prefs, onChange } from './store.js';
import { setStyle } from './style.js';

const SDK = 'https://esm.sh/@anthropic-ai/sdk@0';
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['palette', 'background', 'motion', 'mood', 'notes', 'personnel'],
  properties: {
    palette: { type: 'array', items: { type: 'string' }, description: 'Exactly three vivid colours as #rrggbb, ordered as a gradient.' },
    background: { type: 'string', description: 'A very dark background colour as #rrggbb.' },
    motion: { type: 'number', description: 'How restless the visuals are: 0.6 slow and drifting, 1.0 moderate, 1.5 urgent.' },
    mood: { type: 'string', description: 'Two or three words for the feel of the record.' },
    notes: { type: 'string', description: 'Liner note, 45 to 70 words.' },
    personnel: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'role'],
      properties: { name: { type: 'string' }, role: { type: 'string' } } }, description: 'Up to six key people on the record.' },
  },
};
const SYSTEM = `You are the art director for a music visualizer that sits beside a record player. For the record you are given, choose a look for two abstract animations (a glowing ring of fine lines, and crossing translucent ribbons) and write a short liner note for the listener.

Colours: three saturated colours that suit the record, drawing on its cover art if you know it and otherwise on its sound and era. They are drawn as light on a near-black background, so avoid dark or muddy colours. The background should be almost black with a slight tint.

Liner note and personnel: someone will read this while the record plays, so make it specific and worth reading: where the record sits in the artist's story, how it was made, or what to listen for. State only facts you are confident of. If you do not recognise the record, write about what the artist, genre and year suggest in general terms without inventing specifics, and return an empty personnel list.`;

const HEX = /^#[0-9a-f]{6}$/i;
const luma = h => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };

// Never trust the shape blindly: bad values fall back rather than break the screens.
function clean(raw) {
  const palette = (raw.palette || []).filter(c => HEX.test(c)).slice(0, 3);
  if (palette.length < 3) throw new Error('Claude returned an unusable palette.');
  return {
    palette,
    background: HEX.test(raw.background) && luma(raw.background) < 0.16 ? raw.background : '#07070b',
    motion: Math.max(0.6, Math.min(1.5, +raw.motion || 1)),
    mood: String(raw.mood || '').slice(0, 60),
    notes: String(raw.notes || '').slice(0, 900),
    personnel: (raw.personnel || []).slice(0, 6).map(p => ({ name: String(p.name || ''), role: String(p.role || '') })).filter(p => p.name),
  };
}

async function ask(album, key) {
  const { default: Anthropic } = await import(SDK);
  // The key lives on this tablet and calls go straight from it, so there is no server to hide it behind.
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const tracks = (album.tracks || []).map(t => t.title).slice(0, 30).join('; ');
  const res = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content:
      `Record: ${album.title}\nArtist: ${album.artist}\nYear: ${album.year || 'unknown'}\nLabel: ${album.label || 'unknown'}\nGenre: ${album.genre || 'unknown'}\nTracks: ${tracks || 'unknown'}` }],
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to write about this record.');
  if (res.stop_reason === 'max_tokens') throw new Error('Claude ran out of room. Try again.');
  const text = res.content.find(b => b.type === 'text')?.text;
  return clean(JSON.parse(text));
}

export const director = { status: 'idle', message: '' };   // idle | working | error | nokey
const listeners = new Set();
export function onDirector(fn) { listeners.add(fn); }
const say = (status, message = '') => { director.status = status; director.message = message; listeners.forEach(f => f()); };

const apply = art => setStyle({ name: art.mood || 'Claude', palette: art.palette, background: art.background, motion: art.motion });
let inFlight = null;

export async function direct(album, force = false) {
  if (!album) return;
  if (album.art && !force) { apply(album.art); return say('idle'); }
  const key = prefs.get('claudeKey', '');
  if (!key) return say('nokey', 'Add your Claude API key in settings for a look and liner notes made for each record.');
  if (inFlight === album.id) return;
  inFlight = album.id;
  say('working', 'Claude is designing a look for this record…');
  try {
    const art = await ask(album, key);
    const saved = lib.save({ ...lib.get(album.id), art });
    if (np.album?.id === album.id) { np.album = saved; apply(art); }
    say('idle');
  } catch (err) {
    const status = err?.status;
    say('error', status === 401 ? 'Claude rejected the API key. Check it in settings.'
      : status === 429 ? 'Claude is rate limited or out of credit. Try again later.'
      : 'Claude could not design this record: ' + (err?.message || 'unknown error'));
  } finally { inFlight = null; }
}

// follow the platter: whenever the album changes, restyle
let current = null;
onChange(() => {
  const id = np.album?.id || null;
  if (id === current) return;
  current = id;
  direct(np.album);
});
if (np.album) { current = np.album.id; direct(np.album); }
