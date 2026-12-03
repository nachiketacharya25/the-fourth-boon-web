// The loop and the flow: Title (the Shaft) -> Hima -> lift -> Lauha -> lift -> Vayu -> lift -> Surface -> credits.
import { Renderer, StanzaView, placeCamera } from './render.js';
import { ShaftView } from './shaft.js';
import { build, Order } from './stanzas.js';
import { Player, bindInput, keys, mouse, wasPressed, endFrame } from './player.js';
import { DemonEngine } from './engine.js';
import { Ledger } from './ledger.js';
import { bus, updateVoice, speaking, voice, clearVoice } from './voice.js';
import { Audio } from './audio.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#c');
const R = new Renderer(canvas);
const audio = new Audio();
const shaft = new ShaftView(R);
bindInput(canvas);

const S = { mode: 'title', world: null, view: null, player: null, engine: null, saveTimer: 0, t: 0, ledgerOpen: false, inst: false, menuSel: 0, confirmErase: false, busy: false };
const RIDES = { hima: [1, 4], lauha: [4, 7], vayu: [7, 10] };

// ───────── HUD ─────────
const fade = $('#fade'), card = $('#card'), subs = $('#subs'), menu = $('#menu'), hint = $('#hint'), inst = $('#inst'), cross = $('#crosshair'), vignette = $('#vignette');
function fadeTo(opacity, seconds) { fade.style.transition = `opacity ${seconds}s ease`; fade.style.opacity = opacity; }
let cardTimer;
function showCard(title, sub, seconds = 5) {
  card.querySelector('h1').textContent = title;
  card.querySelector('p').textContent = sub;
  card.style.opacity = 1;
  clearTimeout(cardTimer);
  cardTimer = setTimeout(() => (card.style.opacity = 0), seconds * 1000);
}
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

bus.play = (k) => audio.play(k);
bus.phrase = () => audio.phrase();
bus.title = showCard;
bus.fadeOutThen = (s, fn) => { fadeTo(1, s); setTimeout(fn, s * 1000); };
bus.credits = (text, s) => { const c = $('#credits'); c.textContent = text; c.style.opacity = 1; fadeTo(1, 0.01); setTimeout(() => (c.style.opacity = 0), (s - 2) * 1000); };
bus.next = () => advance();
bus.toTitle = () => goTitle();

// ───────── title menu (keyboard first) ─────────
function menuItems() {
  return Ledger.hasJourney
    ? [{ label: 'Continue', go: () => begin(false) }, { label: S.confirmErase ? 'Erase the ledger? Press again' : 'New Ascent', go: newAscent }]
    : [{ label: 'Begin', go: () => begin(true) }];
}
function drawMenu() {
  const ul = menu.querySelector('ul');
  const items = menuItems();
  S.menuSel = Math.min(S.menuSel, items.length - 1);
  ul.innerHTML = '';
  items.forEach((it, i) => {
    const li = document.createElement('li');
    li.textContent = it.label;
    if (i === S.menuSel) li.className = 'sel';
    li.onmouseenter = () => { S.menuSel = i; drawMenu(); };
    li.onclick = () => it.go();
    ul.appendChild(li);
  });
}
function newAscent() {
  if (!S.confirmErase) { S.confirmErase = true; drawMenu(); return; }
  Ledger.erase(); S.confirmErase = false; S.menuSel = 0; drawMenu();
}
function menuInput() {
  const items = menuItems();
  if (wasPressed('ArrowDown') || wasPressed('KeyS')) { S.menuSel = (S.menuSel + 1) % items.length; S.confirmErase = false; drawMenu(); }
  if (wasPressed('ArrowUp') || wasPressed('KeyW')) { S.menuSel = (S.menuSel + items.length - 1) % items.length; S.confirmErase = false; drawMenu(); }
  if (wasPressed('Enter') || wasPressed('Space')) items[S.menuSel].go();
}

async function goTitle() {
  S.mode = 'title';
  document.exitPointerLock?.();
  canvas.dataset.lockable = '0';
  cross.style.display = 'none'; inst.style.display = 'none'; hint.style.opacity = 0;
  $('#credits').style.opacity = 0;
  disposeView();
  clearVoice();
  shaft.title();
  audio.setSa(130.81);
  fadeTo(0, 3);
  S.confirmErase = false;
  drawMenu();
  menu.classList.add('show');
}

async function begin(fresh) {
  if (S.busy) return;
  S.busy = true;
  audio.start();
  audio.setSa(130.81);
  if (fresh) Ledger.erase();
  menu.classList.remove('show');
  fadeTo(1, 2);
  await wait(2.2);
  await loadStanza(Ledger.scene && Order.includes(Ledger.scene) ? Ledger.scene : 'hima');
  S.busy = false;
}

// After an altar: the lift carries you up the Shaft to the next stanza.
async function advance() {
  if (S.busy) return;
  S.busy = true;
  const id = S.world?.id, next = Order[Order.indexOf(id) + 1];
  document.exitPointerLock?.();
  if (!next) { S.busy = false; return goTitle(); }
  disposeView();
  clearVoice();
  S.mode = 'ride';
  cross.style.display = 'none'; inst.style.display = 'none'; hint.style.opacity = 0;
  const [a, b] = RIDES[id];
  shaft.ride(a, b, 11);
  fadeTo(0, 2.5);
  showCard(next === 'surface' ? 'UPWARD' : 'THE SHAFT', next === 'surface' ? 'toward the light you hid' : 'the lift remembers the way up', 6);
  await wait(9);
  fadeTo(1, next === 'surface' ? 2.5 : 2);
  await wait(2.6);
  await loadStanza(next);
  S.busy = false;
}

function disposeView() {
  if (!S.view) return;
  S.view.scene.traverse((o) => { o.geometry?.dispose(); });
  S.view = null; S.world = null; S.player = null; S.engine = null;
}

async function loadStanza(id) {
  disposeView();
  clearVoice();
  const world = build[id]();
  world.start();
  const d = Ledger.d;
  const player = new Player(world, d.position || world.spawn, d.position ? d.yaw : world.spawnYaw);
  const engine = new DemonEngine(world);
  engine.stored = d.engineStored || 0;
  Object.assign(S, { world, player, engine, view: new StanzaView(R, world), mode: 'play', saveTimer: 0 });
  audio.setSa(world.look.sa);
  canvas.dataset.lockable = '1';
  canvas.focus();
  cross.style.display = '';
  showHint();
  await wait(0.3);
  fadeTo(0, 2.5);
  showCard(world.look.title, world.look.subtitle, 5);
}

function showHint() {
  const restore = DemonEngine.canRestore ? ' · hold <b>R</b> restore' : '';
  hint.innerHTML = `<b>WASD</b> walk · <b>arrows</b> look · <b>Space</b> climb · hold <b>Q</b> draw heat · hold <b>E</b> release${restore} · <b>Tab</b> ledger · <b>I</b> instruments`;
  hint.style.opacity = 1;
  setTimeout(() => (hint.style.opacity = 0), 14000);
}

// ───────── ledger (Tab) and instruments (I / F1) ─────────
function toggleLedger(open = !S.ledgerOpen) {
  S.ledgerOpen = open;
  const p = $('#ledger');
  p.classList.toggle('open', open);
  if (!open) return;
  document.exitPointerLock?.();
  const d = Ledger.d, esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  p.querySelector('.sheet').innerHTML =
    `<h2>The Ledger · ${d.boons} of 3 boons</h2>` +
    (d.pages.length ? d.pages.map((x) => `<div class="page">${esc(x)}</div>`).join('') : '<div class="page">The first page is missing. CHITRAGUPT keeps it.</div>') +
    `<h2>Scars · ${d.scarNotes.length}</h2>` +
    (d.scarNotes.length ? d.scarNotes.map((x) => `<div class="scar">${esc(x)}</div>`).join('') : '<div>No scars written.</div>') +
    `<h2>Hands</h2><div class="keys">
      <b>W A S D</b> walk<br><b>Arrow keys</b> look (or drag on the trackpad; click to lock the mouse)<br><b>Space</b> climb<br>
      <b>Hold Q</b> draw heat out of what you aim at<br><b>Hold E</b> release it into what you aim at (aim at nothing: your own air)<br>
      <b>Hold R</b> restore rust to iron (after the first boon)<br><b>Tab</b> this ledger · <b>I</b> or <b>F1</b> instruments · <b>Esc</b> release the mouse</div>`;
}

function fmtK(k) { return `${(k - 273.15).toFixed(1)} °C`; }
function drawInstruments() {
  const e = S.engine, n = e.target, r = e.rustTarget, air = e.airHere(S.player.pos);
  let target = '<span class="v">your own air</span>air';
  if (n) {
    target = `${n.name}<span class="v">${fmtK(n.temperature)}</span>`;
    if (n.hasWater) target += `<br>ice<span class="v">${Math.round(n.iceFraction * 100)}%</span>`;
    if (n.stackReference) target += `<br>draught<span class="v">${n.stackPressure.toFixed(0)} Pa</span>`;
    if (!n.acceptsHeat) target += '<br><span class="v">broken</span>';
  } else if (r) target = `${r.name}<span class="v">${Math.round(r.restored * 100)}% iron</span>`;
  inst.innerHTML = `${target}<br>air here<span class="v">${air ? fmtK(air.temperature) : '—'}</span><br>engine<span class="v">${(e.stored / 1e6).toFixed(0)} / ${(e.storeCapacity / 1e6).toFixed(0)} MJ</span>` +
    `<div class="bar"><i style="width:${Math.min(100, e.storeFraction * 100)}%"></i></div>${e.mode ? `<span style="color:var(--ink)">${e.mode}</span>` : '&nbsp;'}`;
}

// ───────── the loop ─────────
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  S.t += dt;
  updateVoice(dt);
  const line = speaking();
  subs.style.opacity = voice.alpha;
  if (line) { subs.querySelector('.sa').textContent = line.sanskrit || ''; subs.querySelector('.en').textContent = line.english || ''; }

  if (S.mode === 'title' || S.mode === 'ride') {
    if (S.mode === 'title' && !S.busy) menuInput();
    shaft.update(dt);
    R.render(shaft.scene);
    audio.update({ speaking: !!line, humOn: false });
    endFrame();
    return;
  }
  if (S.mode !== 'play' || !S.view) { endFrame(); return; }

  if (wasPressed('Tab') || (S.ledgerOpen && wasPressed('Escape'))) toggleLedger();
  if (wasPressed('KeyI') || wasPressed('F1')) { S.inst = !S.inst; inst.style.display = S.inst ? 'block' : 'none'; }

  const { world, player, engine, view } = S;
  player.update(dt, S.ledgerOpen);
  const eye = player.eye, fwd = player.forward;
  engine.aim(eye, fwd);
  const input = S.ledgerOpen ? {} : { draw: keys.has('KeyQ') || (mouse.locked && mouse.left), push: keys.has('KeyE') || (mouse.locked && mouse.right), restore: keys.has('KeyR') };
  engine.update(dt, input, player.pos);
  const hit = engine.target || engine.rustTarget ? world.raycast(eye, fwd, engine.range) : null;
  engine.hitPoint = hit ? [eye[0] + fwd[0] * hit.dist, eye[1] + fwd[1] * hit.dist, eye[2] + fwd[2] * hit.dist] : null;
  world.update(dt);

  // The world as you left it, every five seconds you stand still on solid ground.
  S.saveTimer += dt;
  if (S.saveTimer > 5 && player.grounded) { S.saveTimer = 0; Ledger.saveWorld(world.snapshot(), engine.stored, [...player.pos], player.yaw); }

  view.update(dt, S.t, engine, eye);
  placeCamera(R.camera, player.pos, player.yaw, player.pitch);
  cross.className = engine.target || engine.rustTarget ? 'on' : '';
  if (S.inst) drawInstruments();
  const st = player.stress;
  vignette.style.opacity = st;
  vignette.style.background = `radial-gradient(ellipse at center, transparent 35%, ${player.cold ? 'rgba(13,31,77,.85)' : 'rgba(89,20,5,.85)'} 100%)`;
  canvas.style.filter = st > 0.02 ? `blur(${(st * 3).toFixed(2)}px)` : '';
  audio.update({ speaking: !!line, stress: st, mode: engine.mode, store: engine.storeFraction });
  R.render(view.scene);
  endFrame();
}

// ───────── start ─────────
const params = new URLSearchParams(location.search);
const jump = params.get('stanza');
$('#loading').style.display = 'none';
if (jump && build[jump]) { // debug: ?stanza=lauha starts there with the earlier boons granted
  Ledger.erase();
  for (let i = 1; i <= Order.indexOf(jump); i++) Ledger.grantBoon(i, `LEDGER · PAGE ${'I'.repeat(i)} (debug)`);
  loadStanza(jump);
} else if (params.has('ride')) { S.mode = 'ride'; shaft.ride(1, 10, 14); fadeTo(0, 1); }
else goTitle();
// Keyboard-only players can start the audio with any key on the title.
addEventListener('keydown', () => audio.ctx && audio.ctx.resume(), { once: false });
requestAnimationFrame(frame);
window.__game = S; // for debugging in the console
window.__frame = frame; // step frames by hand when the tab is hidden
