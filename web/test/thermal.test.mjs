// node web/test/thermal.test.mjs — the thermal self-check plus a scripted, scar-free solve of every chamber.
import assert from 'node:assert/strict';
import { ThermalNode, ThermalNetwork } from '../src/thermal.js';
import { DemonEngine } from '../src/engine.js';
import { Ledger } from '../src/ledger.js';
import { buildHima, buildLauha, buildVayu, buildSurface } from '../src/stanzas.js';
import { clearVoice, updateVoice } from '../src/voice.js';

let checks = 0;
const ok = (cond, what) => { assert.ok(cond, what); checks++; console.log('  ✓ ' + what); };
const near = (a, b, eps) => Math.abs(a - b) < eps;

console.log('Physics');
{
  const w = new ThermalNode('w', 4186, 274.15, 1);
  const e0 = w.energy;
  w.addHeat(-4186); ok(near(w.temperature, 273.15, 1e-6) && w.iceFraction < 1e-9, 'cools to 0 C before freezing');
  w.addHeat(-167000); ok(near(w.iceFraction, 0.5, 1e-6) && near(w.temperature, 273.15, 1e-6), 'half frozen on the plateau');
  w.addHeat(-167000 - 4186); ok(w.isFrozen && near(w.temperature, 272.15, 1e-6), 'fully frozen, then cools below 0 C');
  w.addHeat(4186 + 334000 + 4186); ok(w.iceFraction < 1e-9 && near(w.temperature, 274.15, 1e-6), 'melting is the exact reverse');
  ok(near(w.energy, e0, 1e-6), 'energy bookkeeping matches after a full cycle');

  const net = new ThermalNetwork();
  const hot = net.node('hot', 1e6, 400), cold = net.node('cold', 3e6, 280);
  net.link(hot, cold, 5e5); // stiff: forces substeps
  const before = net.totalEnergy();
  for (let i = 0; i < 500; i++) net.step(0.02);
  ok(Math.abs(net.totalEnergy() - before) / before < 1e-12, 'conduction conserves energy');
  ok(near(hot.temperature, 310, 0.5) && near(cold.temperature, 310, 0.5), 'converges to 310 K');
  ok(hot.temperature >= cold.temperature - 1e-9, 'no oscillation past equilibrium');
  ok(near(330 / 273.15 - 1, 0.2081, 1e-3), 'Carnot cost at 0 C is ~20.8%');
}

// ───────── a patient player ─────────
// Draws (or restores) until the store is 70% full, then dumps into the first sink still below its safe temperature.
const DT = 0.05;
function solve(w, e, { work, sinks, until, maxSeconds = 3600, label }) {
  let dumping = false;
  for (let t = 0; t < maxSeconds; t += DT) {
    if (until()) return t;
    const task = work.find((x) => !x.done());
    if (e.stored > 0.7 * e.storeCapacity || (!task && e.stored > 0)) dumping = true;
    if (e.stored < 0.02 * e.storeCapacity && task) dumping = false;
    const sink = sinks.find((s) => s.node.temperature < s.safe && s.node.headroom() > 1);
    if (dumping && sink) e.push(sink.node, DT);
    else if (!dumping && task) task.act(DT);
    w.update(DT);
    updateVoice(DT);
  }
  throw new Error(`${label}: not solved in ${maxSeconds}s`);
}
const find = (w, name) => w.net.nodes.find((n) => n.name === name) || assert.fail('no node ' + name);
const rust = (w, name) => w.rust.find((r) => r.name === name);
const draw = (e, n) => ({ done: () => n.isFrozen || (!n.hasWater && n.temperature < 290), act: (dt) => e.draw(n, dt) });
const restore = (e, r) => ({ done: () => r.isRestored, act: (dt) => e.restore(r, dt) });
const gate = (w, name) => w.gates.find((g) => g.name === name);
const noScars = (what) => ok(Ledger.d.scars.length === 0, `${what} — solved with no scars`);

function fresh(builder) {
  Ledger.erase(); clearVoice();
  const w = builder();
  w.start();
  return [w, new DemonEngine(w)];
}

console.log('Stanza I · Hima');
{
  const [w, e] = fresh(buildHima);
  const pipe = find(w, 'Cistern coolant pipe'), rock = find(w, 'Cistern rock face'), water = find(w, 'Cistern channel water');
  let t = solve(w, e, { label: 'Cistern', work: [draw(e, water)], sinks: [{ node: pipe, safe: 360 }, { node: rock, safe: 410 }], until: () => w.bridges[0].solid && e.stored < 1e6 });
  ok(true, `Cistern bridge frozen in ${t.toFixed(0)} s`);

  const seal = find(w, 'Seal door seal'), sp = find(w, 'Seal feed pipe'), sr = find(w, 'Seal rock face');
  t = solve(w, e, { label: 'Seal', work: [draw(e, seal)], sinks: [{ node: sp, safe: 365 }, { node: sr, safe: 410 }], until: () => gate(w, 'Seal gate').open && e.stored < 1e6 });
  ok(true, `Seal door opened in ${t.toFixed(0)} s (heat split between pipe and stone)`);

  const slush = find(w, 'Slush pool'), stone = find(w, 'Breath stone');
  t = solve(w, e, { label: 'Breath', work: [draw(e, slush)], sinks: [{ node: stone, safe: 415 }], until: () => w.bridges[1].solid && e.stored < 1e6 });
  ok(true, `Breath ice step formed in ${t.toFixed(0)} s, using only the patient stone`);

  const tw = find(w, 'Test channel water'), ts = find(w, 'Test door seal'), tp = find(w, 'Test coolant pipe'), tr = find(w, 'Test rock face');
  t = solve(w, e, { label: 'First Test', work: [draw(e, tw), draw(e, ts)], sinks: [{ node: tp, safe: 360 }, { node: tr, safe: 410 }], until: () => gate(w, 'Test gate').open && w.bridges[2].solid });
  ok(true, `First Test: bridge and door in ${t.toFixed(0)} s`);
  noScars('Stanza I');

  w.player = { pos: [0, 0, 95.5], r: 0.35, h: 1.8 }; // step into the altar
  w.update(DT);
  ok(Ledger.boons === 1 && Ledger.pages.length === 1, 'Altar grants Boon I and Page I');
}

console.log('Stanza I · scars');
{
  const [w, e] = fresh(buildHima);
  const air = find(w, 'Cistern air');
  for (let t = 0; t < 60 && !Ledger.hasScar('cistern-air'); t += DT) { e.draw(find(w, 'Cistern channel water'), DT); e.push(air, DT); w.update(DT); }
  ok(Ledger.hasScar('cistern-air'), 'dumping into the Cistern air cracks the observation glass');
  ok(w.boxes.find((b) => b.name === 'Cistern glass pane (cracked)').active && !w.boxes.find((b) => b.name === 'Cistern glass').active, 'cracked pane replaces the intact one');

  const pipe = find(w, 'Seal feed pipe');
  e.stored = 100e6;
  for (let t = 0; t < 30 && !Ledger.hasScar('seal-pipe-burst'); t += DT) { e.push(pipe, DT); w.update(DT); }
  ok(Ledger.hasScar('seal-pipe-burst') && !pipe.acceptsHeat, 'overloading the Seal pipe bursts it');
  ok(w.boxes.find((b) => b.name === 'Lower walk flood').active, 'the lower walk floods');
}

console.log('Stanza II · Lauha');
{
  const [w, e] = fresh(buildLauha);
  Ledger.grantBoon(1, 'p');
  const hp = find(w, 'Hinge oil line'), hr = find(w, 'Hinge rock face');
  let t = solve(w, e, { label: 'Hinge', work: [restore(e, rust(w, 'Hinge post'))], sinks: [{ node: hp, safe: 360 }, { node: hr, safe: 410 }], until: () => gate(w, 'Rusted gate').open && e.stored < 1e6 });
  ok(true, `Hinge restored, gate open in ${t.toFixed(0)} s`);

  const sump = find(w, 'Warm sump'), fl = find(w, 'Seized flange');
  t = solve(w, e, { label: 'Bolt', work: [{ done: () => e.stored > 60e6, act: (dt) => e.draw(sump, dt) }], sinks: [{ node: fl, safe: 470 }], until: () => gate(w, 'Flange gate').open });
  ok(true, `Bolt: sump heat carried to the flange in ${t.toFixed(0)} s`);
  const br = find(w, 'Bolt rock face');
  solve(w, e, { label: 'Bolt leftovers', work: [], sinks: [{ node: br, safe: 410 }], until: () => e.stored < 1e6 });

  const f2 = find(w, 'Second flange'), tp = find(w, 'Test oil line'), tr = find(w, 'Test rock face');
  t = solve(w, e, { label: 'Second Test', work: [restore(e, rust(w, 'Lock bar'))], sinks: [{ node: f2, safe: 470 }, { node: tp, safe: 360 }, { node: tr, safe: 410 }], until: () => gate(w, 'Test lock gate').open });
  ok(true, `Second Test: lock bar's waste heat freed the flange in ${t.toFixed(0)} s`);
  noScars('Stanza II');
}

console.log('Stanza III · Vayu');
{
  const [w, e] = fresh(buildVayu);
  Ledger.grantBoon(2, 'p');
  const tank = find(w, 'Cold tank'), fs = find(w, 'Flue shaft');
  let t = solve(w, e, { label: 'Flue', work: [{ done: () => e.stored > 20e6, act: (dt) => e.draw(tank, dt) }], sinks: [{ node: fs, safe: 330 }], until: () => gate(w, 'Draught gate').open });
  ok(true, `Flue: shaft drew ${fs.stackPressure.toFixed(0)} Pa, door lifted in ${t.toFixed(0)} s`);

  const as = find(w, 'Ash shaft');
  t = solve(w, e, { label: 'Ash', work: [{ done: () => e.stored > 20e6, act: (dt) => e.draw(tank, dt) }], sinks: [{ node: as, safe: 318 }], until: () => w.ash[0].cleared >= 1 });
  ok(true, `Ash Stair cleared in ${t.toFixed(0)} s`);

  const seal = find(w, 'Third door seal'), tp = find(w, 'Third coolant pipe'), tr = find(w, 'Third rock face'), ts = find(w, 'Third shaft');
  solve(w, e, { label: 'Third (seal, bar)', work: [draw(e, seal), restore(e, rust(w, 'Third lock bar'))], sinks: [{ node: tp, safe: 360 }, { node: tr, safe: 410 }], until: () => seal.isFrozen && rust(w, 'Third lock bar').isRestored && e.stored < 1e6 });
  t = solve(w, e, { label: 'Third (shaft)', work: [{ done: () => e.stored > 15e6, act: (dt) => e.draw(find(w, 'Third Test air'), dt) }], sinks: [{ node: ts, safe: 335 }], until: () => gate(w, 'Third gate').open });
  ok(true, `Third Test: ice, iron and a ${ts.stackPressure.toFixed(0)} Pa draught opened the door`);
  noScars('Stanza III');
}

console.log('Surface');
{
  Ledger.erase(); clearVoice();
  const w = buildSurface();
  w.start();
  w.player = { pos: [8, 0.4, 121], r: 0.35, h: 1.8 };
  w.update(DT);
  ok(Ledger.ending === 'shreyas', 'walking to the Ledger plinth chooses shreyas');
  for (const b of [buildHima, buildLauha, buildVayu, buildSurface]) {
    const x = b();
    const names = x.net.nodes.map((n) => n.name);
    ok(new Set(names).size === names.length, `${x.id}: node names are unique (save keys)`);
  }
}

console.log(`\nAll ${checks} checks passed.`);
