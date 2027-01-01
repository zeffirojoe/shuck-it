// The page around the game: loading it, the start screen, the save, the mouse, and the controls for touch screens.
// game/scripts/web.gd is the other half, inside the game.
import { warm } from './warm-86398bc37b.js';
const { slug, engine, pack, sizes, shaders, touch: PADS } = window.GAME;
const $ = s => document.querySelector(s), canvas = $('#view'), body = document.body, begin = $('#begin');
const touch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
body.classList.toggle('touch', touch);

// ---- Saving ----
// One save per game in this browser. Whichever tab started playing last owns it, so an old tab can't write over it.
const KEY = slug, OWNER = `${slug}:tab`, ME = Math.random().toString(36).slice(2);
let stale = false, told = false, read = null;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };
// Asked before every save, and whenever this tab comes back: a tab the browser had put to sleep hears nothing.
function mine() {
  const owner = store.get(OWNER);
  if (playing && !stale && owner && owner !== ME) { stale = true; letGo(); send('away'); show('other'); }
  return playing && !stale;
}
addEventListener('storage', mine); addEventListener('pageshow', mine);

// ---- Sound ----
// The game's own loop stops in a hidden tab, but looping sounds would carry on without it.
const sound = [];
for (const k of ['AudioContext', 'webkitAudioContext']) if (window[k]) window[k] = class extends window[k] { constructor(...a) { super(...a); sound.push(this); } };
const hear = on => { for (const c of sound) on ? c.resume().catch(() => {}) : c.suspend().catch(() => {}); };

// ---- How often ----
// Screens that show 120 or more pictures a second would have the game draw them all, for a hot phone and an empty
// battery. It draws every second one there, or fewer, so 60 to 90 a second. Behind the start screen a few will do.
const raf = window.requestAnimationFrame.bind(window), gaps = []; let every = 1, count = 0, last = 0;
window.requestAnimationFrame = window.everyPicture ? raf : f => raf(function tick(t) {
  if (t > last) { gaps.push(t - last); last = t; count++; }
  if (gaps.length >= 60) { every = Math.max(1, Math.ceil(1000 / gaps.sort((a, b) => a - b)[15] / 92)); gaps.length = 0; }
  if (count % (body.classList.contains('ready') && !playing ? every * 4 : every)) raf(tick); else f(t);
});

// ---- Talking to the game ----
let hook = null, playing = false, wants = false, mode = '';
const send = (...a) => hook?.(...a);
window.page = {
  hook(f) { hook = f; }, touch: () => touch, room, side: () => side, // build.mjs has the engine ask for the last two
  load() {
    read = store.get(KEY);
    try { JSON.parse(read || '{}'); return read ?? ''; }
    catch { store.set(`${KEY}:unreadable`, read); $('.keep').textContent = 'Your saved game couldn’t be read, so this will be a new one. The old one is kept in this browser.'; return ''; }
  },
  save(text) { if (!mine()) return false; const ok = store.set(KEY, text); if (!ok && !told) { told = true; show('full'); } return ok; },
  ready() { body.classList.add('ready'); begin.disabled = false; begin.querySelector('span').textContent = begin.dataset.go; if (!touch) begin.focus({ preventScroll: true }); },
  mode(name, mouse) { mode = name; wants = mouse; body.dataset.mode = name; layPads(); if (!mouse) body.classList.remove('loose'); else setTimeout(checkMouse, 250); },
  canFill: () => !!document.fullscreenEnabled, filled: () => !!document.fullscreenElement,
  fill(on) { if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); },
  sound: () => sound.map(c => c.state),
  debug: (...a) => { window.page.answer = null; send('debug', ...a); return window.page.answer && JSON.parse(window.page.answer); }, answer: null,
};

function show(id) { for (const el of document.querySelectorAll('.over')) el.hidden = el.id !== id; if (id) document.exitPointerLock?.(); }
$('#other button').onclick = () => location.reload();
$('#full button').onclick = () => { show(); canvas.focus(); };

begin.onclick = () => {
  if (playing || !body.classList.contains('ready')) return;
  if (store.get(KEY) !== read) return location.reload(); // another tab has played on since this one loaded
  playing = true; store.set(OWNER, ME); hear(true); body.classList.add('playing');
  canvas.focus(); send('begin'); turn(); setTimeout(() => $('#start').remove(), 700);
};
// Saving here is what makes closing the tab safe: nothing else in the game gets to run by then.
const leave = () => { letGo(); if (mine()) send('hide'); };
addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => { if (document.hidden) { leave(); hear(false); } else { mine(); if (playing) hear(true); } });

// ---- The mouse ----
// Browsers let go of the mouse on Esc without telling the game about the key, and only take it back after a click.
// Where they never let go in the first place, it still plays with a loose mouse.
const lock = canvas.requestPointerLock?.bind(canvas);
let refused = lock && !touch ? 0 : 3, freed = 0;
canvas.requestPointerLock = () => { if (navigator.userActivation?.isActive !== false) try { lock?.()?.catch?.(() => {}); } catch { /* asked again on the next click */ } };
const locked = () => document.pointerLockElement === canvas;
const checkMouse = () => body.classList.toggle('loose', playing && wants && !locked() && !stale && refused < 3);
let had = false;
document.addEventListener('pointerlockchange', () => { const now = locked(); if (now) refused = 0; else freed = performance.now(); if (had && !now && wants) send('loose'); had = now; checkMouse(); });
document.addEventListener('pointerlockerror', () => { if (performance.now() - freed > 1500) refused++; checkMouse(); }); // right after Esc they always say no
addEventListener('mousedown', e => { if (playing && wants && !locked() && refused < 3 && e.target === canvas) { e.stopImmediatePropagation(); e.preventDefault(); canvas.focus(); canvas.requestPointerLock(); } }, true);
canvas.addEventListener('contextmenu', e => e.preventDefault());

// ---- Touch controls ----
const pads = $('#pads'), stick = $('#stick'), knob = stick.querySelector('i'), fingers = new Map(), held = new Map();
function letGo() { for (const a of held.values()) send('press', a, false); held.clear(); if ([...fingers.values()].some(f => f.stick)) send('stick', 0, 0); fingers.clear(); stick.hidden = true; for (const b of pads.querySelectorAll('.down')) b.classList.remove('down'); }
function layPads() {
  if (!touch) return;
  letGo();
  const p = PADS[mode] ?? {};
  pads.hidden = !playing || !PADS[mode]; pads.classList.toggle('walk', !!p.walk);
  $('#buttons').replaceChildren(...(p.buttons ?? []).map(([action, label, big]) => { const b = document.createElement('button'); b.textContent = label; b.className = action + (big ? ' big' : ''); b.dataset.action = action; return b; }));
}
const RADIUS = 52;
function steer(f, e) {
  const [ex, ey] = place(e); let x = (ex - f.x) / RADIUS, y = (ey - f.y) / RADIUS; const far = Math.hypot(x, y), run = far > 1.45;
  if (far > 1) { x /= far; y /= far; }
  knob.style.transform = `translate(${x * RADIUS}px, ${y * RADIUS}px)`; stick.classList.toggle('run', run);
  const k = Math.hypot(x, y) < .16 ? 0 : 1; send('stick', x * k, y * k); if (run !== f.run) { f.run = run; send('press', 'sprint', run); if (run) held.set('run', 'sprint'); else held.delete('run'); }
}
pads.addEventListener('pointerdown', e => {
  e.preventDefault(); hear(true);
  const b = e.target.closest('button');
  if (b) { b.setPointerCapture(e.pointerId); b.classList.add('down'); held.set(e.pointerId, b.dataset.action); send('press', b.dataset.action, true); return; }
  if (!pads.classList.contains('walk')) return;
  pads.setPointerCapture(e.pointerId);
  const [x, y] = place(e), left = x < room()[0] * .42 && ![...fingers.values()].some(f => f.stick), f = { stick: left, x, y, run: false };
  fingers.set(e.pointerId, f);
  if (left) { stick.hidden = false; stick.style.left = `${f.x}px`; stick.style.top = `${f.y}px`; steer(f, e); }
});
pads.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (!f) return; if (f.stick) return steer(f, e); const [x, y] = place(e); send('look', x - f.x, y - f.y); f.x = x; f.y = y; });
const up = e => {
  if (held.has(e.pointerId)) { send('press', held.get(e.pointerId), false); held.delete(e.pointerId); }
  e.target.closest?.('button')?.classList.remove('down');
  const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId);
  if (f.stick) { stick.hidden = true; send('stick', 0, 0); if (f.run) { held.delete('run'); send('press', 'sprint', false); } }
};
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pads.addEventListener(t, up);
addEventListener('blur', letGo);

// ---- Which way up ----
// The game is always wide. Android turns the page when asked to. An iPhone can't be asked, and with its rotation lock
// on, or inside another app, the page stays upright however the phone is held. So on an upright page the game lies on
// its side, which is the right way up for whoever turns the phone. If the page does turn, the game stands up again.
const tall = matchMedia('(orientation: portrait)');
let side = false, asking = false, fits = '';
const lies = () => touch && playing && !asking && tall.matches, size = () => `${innerWidth} ${innerHeight}`;
// As wide and high as the game sees it. The engine asks for every picture, so this also notices a turn that the
// browser reported too early or not at all, as iPhones do.
function room() { if (lies() !== side || size() !== fits) queueMicrotask(lie); return side ? [innerHeight, innerWidth] : [innerWidth, innerHeight]; }
function place(e) { return side ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY]; } // where a finger is in there
function lie() {
  const now = lies(); fits = size();
  if (now !== side) { letGo(); side = now; body.classList.toggle('side', side); }
  const [w, h] = room(); body.style.setProperty('--w', `${w}px`); body.style.setProperty('--h', `${h}px`);
}
async function turn() {
  if (!touch) return;
  const full = document.documentElement.requestFullscreen?.();
  if (full) { asking = true; await Promise.race([full.then(() => screen.orientation?.lock?.('landscape')).catch(() => {}), new Promise(ok => setTimeout(ok, 1500))]); asking = false; }
  lie();
}
tall.addEventListener('change', lie); addEventListener('resize', lie); lie();
for (const t of ['touchstart', 'touchmove', 'gesturestart', 'dblclick']) document.addEventListener(t, e => { if (playing && !e.target.closest('.over')) e.preventDefault(); }, { passive: false });

// ---- Loading ----
const fail = why => { console.error(why); body.classList.add('failed'); $('#start .say').textContent = 'This browser couldn’t open the game. It needs WebGL 2, so try updating it, or use another one.'; begin.hidden = true; };
canvas.addEventListener('webglcontextlost', () => { if (playing) { leave(); show('lost'); } });
$('#lost button').onclick = () => location.reload();
(async () => {
  try {
    const script = document.createElement('script'), loaded = new Promise((ok, no) => { script.onload = ok; script.onerror = () => no(new Error('the engine did not load')); });
    script.src = `${engine}.js`; document.head.append(script); await loaded;
    if (Engine.getMissingFeatures({ threads: false }).length) throw new Error('missing browser features');
    const total = sizes[`${engine}.wasm`] + sizes[pack], godot = new Engine({ canvas, executable: engine, mainPack: pack, fileSizes: sizes, canvasResizePolicy: 2, focusCanvas: false, unloadAfterInit: true, args: [], experimentalVK: false, onProgress: now => { const p = Math.min(1, now / total); begin.style.setProperty('--p', p); if (p < 1) begin.querySelector('span').textContent = `Loading ${Math.floor(p * 100)}%`; else begin.querySelector('span').textContent = 'Nearly there'; } });
    await Promise.all([godot.init(engine), godot.preloadFile(pack, pack), warm(canvas, shaders).catch(e => console.warn('shaders', e))]);
    await godot.start({ args: ['--main-pack', pack] });
  } catch (e) { fail(e); }
})();
