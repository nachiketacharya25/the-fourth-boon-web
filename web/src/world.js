// The level kit (port of Kit.cs) and the world's rules (scars, gates, ice bridges, ash, voices, altars).
// Pure data + logic in Unity's coordinates (left-handed, +z forward). render.js draws it; tests run it headless.
import { ThermalNetwork, RustNode, AirDensity, AirCp, WaterCp, SteelCp, BunkerK } from './thermal.js';
import { Ledger } from './ledger.js';
import { say, sayLines, whenQuiet, bus } from './voice.js';

export const W = 6, Wall = 0.4;
export { WaterCp };
export const rect = (x, y, w, h) => ({ xMin: x, yMin: y, xMax: x + w, yMax: y + h });
const V = (x, y, z) => [x, y, z];
const rgb = (r, g, b, a = 1) => [r, g, b, a];

export class World {
  constructor(id, look) {
    this.id = id;
    this.look = look;
    this.net = new ThermalNetwork();
    this.boxes = []; this.lights = []; this.rooms = []; this.rust = [];
    this.scars = []; this.gates = []; this.bridges = []; this.ash = []; this.zones = []; this.floods = [];
    this.bedrock = this.net.node('Bedrock', 1e12, BunkerK);
    this.spawn = V(0, 0.05, 2.5); this.spawnYaw = 0;
    this.player = null; // { pos, half extents } set by the game; null in tests
    this._acc = 0;
  }

  // ───────── primitives ─────────
  box(name, min, max, mat, collide = true, extra = {}) {
    const b = { name, min: [...min], max: [...max], mat, collide, solid: collide, active: true, aim: false, node: null, vis: null, rust: null, offset: null, rot: null, shape: 'box', ...extra };
    for (let i = 0; i < 3; i++) if (b.min[i] > b.max[i]) [b.min[i], b.max[i]] = [b.max[i], b.min[i]];
    this.boxes.push(b);
    return b;
  }
  node(name, c, t, water = 0) { return this.net.node(name, c, t, water); }
  link(a, b, g) { this.net.link(a, b, g); }
  lamp(name, pos, color, lumens, range, shadows, spot = false) {
    const l = { name, pos: [...pos], color, lumens, range, shadows, spot, active: true };
    this.lights.push(l);
    if (!spot) this.box(name + ' fixture', V(pos[0] - 0.25, pos[1] + 0.15, pos[2] - 0.1), V(pos[0] + 0.25, pos[1] + 0.25, pos[2] + 0.1), 'lamp', false, { tint: color });
    return l;
  }
  roomLamp(name, z, ceil, lumens = 900, shadows = true) { return this.lamp(name, V(0, ceil - 0.5, z), this.look.light, lumens, 15, shadows); }

  // ───────── rooms and walls ─────────
  room(name, z0, z1, yBottom, ceil, { leftHole, rightHole, startK = BunkerK, ceilingHole, openAir = false } = {}) {
    if (!openAir) {
      this.wallX(name + ' left wall', -1, z0, z1, yBottom, ceil, leftHole);
      this.wallX(name + ' right wall', +1, z0, z1, yBottom, ceil, rightHole);
      const xa = -W - Wall, xb = W + Wall, c0 = ceil, c1 = ceil + Wall;
      if (!ceilingHole) this.box(name + ' ceiling', V(xa, c0, z0), V(xb, c1, z1), 'concrete');
      else {
        const h = ceilingHole; // xMin/xMax in x, yMin/yMax in z
        this.box(name + ' ceiling A', V(xa, c0, z0), V(xb, c1, h.yMin), 'concrete');
        this.box(name + ' ceiling B', V(xa, c0, h.yMax), V(xb, c1, z1), 'concrete');
        this.box(name + ' ceiling C', V(xa, c0, h.yMin), V(h.xMin, c1, h.yMax), 'concrete');
        this.box(name + ' ceiling D', V(h.xMax, c0, h.yMin), V(xb, c1, h.yMax), 'concrete');
      }
    }
    const volume = 2 * W * (z1 - z0) * ceil;
    const air = this.node(name + ' air', volume * AirDensity * AirCp, startK);
    this.rooms.push({ name, min: V(-W, yBottom, z0), max: V(W, ceil, z1), air });
    if (!openAir) this.link(air, this.bedrock, volume * 9); // open air is the weather's, not the rock's
    return air;
  }
  wallX(name, side, z0, z1, yBottom, yTop, hole) {
    const x0 = side < 0 ? -W - Wall : W, x1 = x0 + Wall;
    if (!hole) return void this.box(name, V(x0, yBottom, z0), V(x1, yTop, z1), 'concrete');
    const h = hole; // xMin/xMax along z, yMin/yMax in y
    this.box(name + ' A', V(x0, yBottom, z0), V(x1, yTop, h.xMin), 'concrete');
    this.box(name + ' B', V(x0, yBottom, h.xMax), V(x1, yTop, z1), 'concrete');
    this.box(name + ' lintel', V(x0, h.yMax, h.xMin), V(x1, yTop, h.xMax), 'concrete');
    this.box(name + ' sill', V(x0, yBottom, h.xMin), V(x1, h.yMin, h.xMax), 'concrete');
  }
  wallZ(name, z, yBottom, yTop, hole) {
    const a = z - Wall / 2, b = z + Wall / 2, xa = -W - Wall, xb = W + Wall;
    if (!hole) return void this.box(name, V(xa, yBottom, a), V(xb, yTop, b), 'concrete');
    const h = hole;
    this.box(name + ' L', V(xa, yBottom, a), V(h.xMin, yTop, b), 'concrete');
    this.box(name + ' R', V(h.xMax, yBottom, a), V(xb, yTop, b), 'concrete');
    this.box(name + ' top', V(h.xMin, h.yMax, a), V(h.xMax, yTop, b), 'concrete');
    if (h.yMin > 0) this.box(name + ' sill', V(h.xMin, yBottom, a), V(h.xMax, h.yMin, b), 'concrete');
  }
  floor(name, z0, z1, mat = 'floor') { this.box(name, V(-W, -0.4, z0), V(W, 0, z1), mat); }
  door(name, z, offset = { x: 0, y: 0, z: 0 }) {
    return this.box(name, V(-1.5, 0, z - 0.15), V(1.5, 3.2, z + 0.15), 'steel', true, { offset });
  }
  gate(name, door, openLine, cond = {}) {
    const g = { name, door, openLine, mustBeFrozen: [], mustBeHot: [], hotKelvin: 450, mustBeRestored: [], draughtShaft: null, draughtPa: 0, t: 0, open: false, ...cond, flag: `${this.id}/gate/${name}` };
    this.gates.push(g);
    return g;
  }

  // ───────── water, seals ─────────
  waterStrip(name, za, zb, air, frozenLine) {
    const depth = 0.08, kg = 2 * (zb - za) * depth * 1000;
    const node = this.node(name + ' channel water', kg * WaterCp, 277, kg);
    const b = this.box(name + ' bridge water', V(-1, -depth, za), V(1, 0, zb), 'water', true, { aim: true, node, vis: { base: rgb(0.12, 0.24, 0.3, 0.7) } });
    this.link(node, air, 800);
    this.bridges.push({ water: node, box: b, meltsBelow: 0.5, frozenLine, solid: false, announced: false });
    b.solid = false;
    this.box(name + ' water L', V(-W, -0.25, za), V(-1, -0.15, zb), 'water', false);
    this.box(name + ' water R', V(1, -0.25, za), V(W, -0.15, zb), 'water', false);
    for (const z of [za, zb]) {
      this.box('Post', V(-1.2, 0, z - 0.1), V(-1.05, 1, z + 0.1), 'steel');
      this.box('Post', V(1.05, 0, z - 0.1), V(1.2, 1, z + 0.1), 'steel');
    }
    return node;
  }
  channel(name, z0, za, zb, z1) {
    this.box(name + ' floor A', V(-W, -2.5, z0), V(W, 0, za), 'floor');
    this.box(name + ' floor B', V(-W, -2.5, zb), V(W, 0, z1), 'floor');
    this.box(name + ' channel bed', V(-W, -2.9, za), V(W, -2.5, zb), 'concrete');
    for (let i = 1; i <= 10; i++) {
      const top = -2.5 + 0.25 * i, s = za + 0.4 * (10 - i);
      this.box(`${name} stairs ${i}`, V(-5.8, -2.5, s), V(-3.8, top, s + 0.4), 'concrete');
    }
  }
  sealDoor(name, z, air, kg = 150) {
    const seal = this.node(name + ' door seal', kg * WaterCp, 279, kg);
    this.link(seal, air, 600);
    const s = z - Wall / 2 - 0.15, vis = { base: rgb(0.16, 0.16, 0.17) };
    this.box('Seal L', V(-1.8, 0, s - 0.15), V(-1.5, 3.5, s + 0.15), 'rubber', true, { node: seal, vis });
    this.box('Seal R', V(1.5, 0, s - 0.15), V(1.8, 3.5, s + 0.15), 'rubber', true, { node: seal, vis });
    this.box('Seal top', V(-1.8, 3.2, s - 0.15), V(1.8, 3.5, s + 0.15), 'rubber', true, { node: seal, vis });
    const door = this.door(name + ' pressure door', z);
    door.node = seal;
    door.vis = { base: rgb(0.42, 0.43, 0.45) };
    return { seal, door };
  }

  // ───────── sinks ─────────
  pipe(name, x, y, z0, z1, radius, heatCapacity, tempK, air, toAir, scarId, note, line, enable = [], disable = []) {
    const node = this.node(name, heatCapacity, tempK);
    this.box(name, V(x - radius, y - radius, z0), V(x + radius, y + radius, z1), 'pipe', true, { shape: 'cyl', node, vis: { base: rgb(0.32, 0.36, 0.4) } });
    this.link(node, air, toAir);
    // Coolant boils, the line ruptures.
    this.scar(scarId, node, 373.15, note, line.replace(/ \| /g, ' '), enable, disable, { stopsAccepting: true, sound: 'hiss' });
    return node;
  }
  rock(name, min, max, air, heatCapacity = 3e5, drain = 2e4) {
    const node = this.node(name, heatCapacity, BunkerK);
    node.maxAcceptTemperature = 420;
    this.box(name, min, max, 'rock', true, { node, vis: { base: rgb(0.26, 0.24, 0.22) } });
    this.link(node, this.bedrock, drain);
    this.link(node, air, 1500);
    return node;
  }
  scar(id, node, above, note, line, enable = [], disable = [], { stopsAccepting = false, sound } = {}) {
    const s = { id, node, above, note, line, enable, disable, stopsAccepting, sound: sound || (enable.length ? 'crack' : 'hiss'), applied: false };
    this.scars.push(s);
    return s;
  }
  airScar(air, id, aboveK, note, line, enable = [], disable = []) { return this.scar(id, air, aboveK, note, line.replace(/ \| /g, ' '), enable, disable); }
  window(name, left, z0, z1, y0, y1) {
    const x = left ? -W - Wall / 2 : W + Wall / 2;
    const intact = this.box(name, V(x - 0.03, y0, z0), V(x + 0.03, y1, z1), 'glass');
    const zm = (z0 + z1) / 2, ym = (y0 + y1) / 2;
    const cracked = [
      this.box(name + ' pane (cracked)', V(x - 0.03, y0, z0), V(x + 0.03, y1, z1), 'cracked'),
      this.box('Crack', V(x - 0.05, ym - 0.01, z0 + 0.3), V(x + 0.05, ym + 0.01, z1 - 0.5), 'crack', false, { rot: [18, 0, 0] }),
      this.box('Crack', V(x - 0.05, y0 + 0.2, zm - 0.01), V(x + 0.05, y1 - 0.3, zm + 0.01), 'crack', false, { rot: [-24, 0, 0] }),
    ];
    cracked.forEach((c) => (c.active = false));
    return { intact: [intact], cracked };
  }
  sideRoom(name, left, z0, z1, lampColor, lumens) {
    const s = left ? -1 : 1, inner = s * (W + Wall), outer = s * 9.5, back = s * 9.9;
    const mn = Math.min, mx = Math.max;
    this.box(name + ' floor', V(mn(inner, outer), -0.4, z0 - 0.4), V(mx(inner, outer), 0, z1 + 0.4), 'floor');
    this.box(name + ' ceiling', V(mn(inner, outer), 4, z0 - 0.4), V(mx(inner, outer), 4.4, z1 + 0.4), 'concrete');
    this.box(name + ' back', V(mn(outer, back), 0, z0 - 0.4), V(mx(outer, back), 4, z1 + 0.4), 'concrete');
    this.box(name + ' end A', V(mn(inner, outer), 0, z0 - 0.8), V(mx(inner, outer), 4, z0 - 0.4), 'concrete');
    this.box(name + ' end B', V(mn(inner, outer), 0, z1 + 0.4), V(mx(inner, outer), 4, z1 + 0.8), 'concrete');
    this.box(name + ' desk', V(s * 8.3 - 0.5, 0, z0 + 1.5), V(s * 8.3 + 0.5, 0.8, z1 - 1.5), 'steel');
    // Monitors and papers: someone worked here.
    for (let z = z0 + 2; z < z1 - 1.5; z += 1.4) this.box(name + ' screen', V(s * 8.55 - 0.03, 0.8, z), V(s * 8.55 + 0.03, 1.3, z + 0.7), 'screen', false, { tint: lampColor });
    return this.lamp(name + ' lamp', V(s * 8.6, 3.4, (z0 + z1) / 2), lampColor, lumens, 7, false);
  }
  steam(name, at, puffs) {
    const list = [];
    for (let i = 0; i < puffs; i++) {
      const p = this.box(`${name} ${i}`, V(at[0] - 0.4 * i, at[1] + 0.35 * i, at[2] + 1.1 * i), V(at[0] - 0.4 * i + 0.9, at[1] + 0.35 * i + 1.4, at[2] + 1.1 * i + 1.2), 'steam', false);
      p.active = false;
      list.push(p);
    }
    return list;
  }

  // ───────── iron and air ─────────
  rustBox(name, min, max, kg, restoredLine, offset = null) {
    const r = new RustNode(name, kg, restoredLine);
    this.rust.push(r);
    this.box(name, min, max, 'rust', true, { rust: r, offset });
    return r;
  }
  flange(name, min, max, steelKg, air, offset = null) {
    const n = this.node(name, steelKg * SteelCp, BunkerK);
    // Steel: a dull glow well below red heat reads as "hot" to a player.
    this.box(name, min, max, 'steel', true, { node: n, offset, vis: { base: rgb(0.42, 0.43, 0.45), glowStart: 420, glowFull: 700 } });
    this.link(n, air, 400);
    return n;
  }
  shaft(name, x, z, size, height, ceil, room, sky) {
    const h = size / 2, vol = size * size * height;
    const n = this.node(name, vol * AirDensity * AirCp, BunkerK);
    n.stackReference = room; n.stackHeight = height;
    n.maxAcceptTemperature = 420; // sheet-metal flue: past ~150 C the old soot would catch
    this.box(name + ' grille', V(x - h, 0, z - h), V(x + h, 0.25, z + h), 'grille', true, { node: n, vis: { base: rgb(0.15, 0.15, 0.16) } });
    this.box(name + ' throat N', V(x - h - Wall, ceil, z + h), V(x + h + Wall, ceil + height, z + h + Wall), 'concrete');
    this.box(name + ' throat S', V(x - h - Wall, ceil, z - h - Wall), V(x + h + Wall, ceil + height, z - h), 'concrete');
    this.box(name + ' throat E', V(x + h, ceil, z - h), V(x + h + Wall, ceil + height, z + h), 'concrete');
    this.box(name + ' throat W', V(x - h - Wall, ceil, z - h), V(x - h, ceil + height, z + h), 'concrete');
    this.box(name + ' cap', V(x - h - Wall, ceil + height, z - h - Wall), V(x + h + Wall, ceil + height + Wall, z + h + Wall), 'grille');
    this.lamp(name + ' sky glimmer', V(x, ceil + height - 1, z), rgb(1, 0.75, 0.5), 200, height, false);
    this.link(n, sky, 25000); // updraft carries heat away (fixed conductance: the gray-box)
    this.link(n, room, 3000);
    return n;
  }

  // ───────── story ─────────
  zone(min, max, onEnter) { this.zones.push({ min, max, onEnter, inside: false }); }
  voice(name, min, max, sanskrit, line) {
    let done = false;
    this.zone(min, max, () => { if (done) return; done = true; sayLines(line, sanskrit); });
  }
  altarRoom(z0, z1, boon, sanskrit, translation, grantLine, page, endTitle, endSubtitle) {
    const ceil = 8;
    const air = this.room('Altar', z0, z1, -3, ceil);
    this.floor('Altar floor', z0, z1, 'stone');
    this.wallZ('Altar end wall', z1, -3, ceil, null);
    const zm = (z0 + z1) / 2 + 0.5;
    this.box('Altar plinth', V(-0.8, 0, zm - 0.8), V(0.8, 1, zm + 0.8), 'stone');
    this.box('Altar ledger', V(-0.35, 1, zm - 0.3), V(0.35, 1.06, zm + 0.3), 'rubber');
    this.lamp('Altar light', V(0, ceil - 0.4, zm), rgb(1, 0.86, 0.66), 4000, 14, true, true);
    this.lamp('Altar fill', V(0, 3, z0 + 1.5), this.look.light, 150, 8, false);
    let done = false;
    this.zone(V(-W, 0, zm - ((z1 - z0) - 3) / 2), V(W, ceil, zm + ((z1 - z0) - 3) / 2), () => {
      if (done) return;
      done = true;
      if (Ledger.boons >= boon) { say('This boon is already yours. Go on.'); whenQuiet(() => bus.next()); return; }
      const scars = [...Ledger.scarNotes];
      Ledger.grantBoon(boon, page);
      bus.phrase();
      say(translation, sanskrit);
      if (scars.length === 0) say('You leave no mark behind you. Few do.');
      else { say('Before the boon, the ledger. This is what the way up has cost:'); scars.forEach((s) => say(s)); }
      say(grantLine);
      say(page);
      const sub = scars.length === 0 ? endSubtitle : `${endSubtitle}  ·  ${scars.length} ${scars.length === 1 ? 'scar' : 'scars'} written`;
      whenQuiet(() => { bus.title(endTitle, sub, 9); bus.fadeOutThen(9, () => bus.next()); });
    });
    return air;
  }

  // ───────── queries ─────────
  roomAt(p) {
    for (const r of this.rooms) if (inside(p, r.min, r.max)) return r;
    return this.rooms[0] || null;
  }
  airAt(p) { return this.roomAt(p)?.air || null; }
  boxBounds(b) {
    const o = b.offset;
    return o ? [[b.min[0] + o.x, b.min[1] + o.y, b.min[2] + o.z], [b.max[0] + o.x, b.max[1] + o.y, b.max[2] + o.z]] : [b.min, b.max];
  }
  colliders() { return this.boxes.filter((b) => b.active && b.solid); }

  // The first solid (or aimable) thing along the ray. Returns { box, dist } or null.
  raycast(o, d, range) {
    let best = null, bestT = range;
    for (const b of this.boxes) {
      if (!b.active || !(b.solid || b.aim)) continue;
      const [mn, mx] = this.boxBounds(b);
      let t0 = 0, t1 = bestT, ok = true;
      for (let i = 0; i < 3 && ok; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) ok = false; continue; }
        let a = (mn[i] - o[i]) / d[i], c = (mx[i] - o[i]) / d[i];
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        if (t0 > t1) ok = false;
      }
      if (ok && t0 < bestT) { bestT = t0; best = b; }
    }
    return best ? { box: best, dist: bestT } : null;
  }

  playerOverlaps(mn, mx) {
    const p = this.player;
    if (!p) return false;
    return p.pos[0] - p.r < mx[0] && p.pos[0] + p.r > mn[0] && p.pos[1] < mx[1] && p.pos[1] + p.h > mn[1] && p.pos[2] - p.r < mx[2] && p.pos[2] + p.r > mn[2];
  }

  // ───────── the world's rules, every frame ─────────
  start() {
    Ledger.enterScene(this.id);
    const saved = Ledger.d.nodes || {};
    for (const n of this.net.nodes) {
      const s = saved[n.name];
      if (s) [n.temperature, n.iceFraction, n.acceptsHeat] = s;
    }
    for (const r of this.rust) { const s = saved['rust/' + r.name]; if (s) { r.restored = s[1]; r.announced = r.isRestored; } }
    for (const s of this.scars) if (Ledger.hasScar(s.id)) this.applyScar(s);
    for (const g of this.gates) if (Ledger.hasFlag(g.flag)) { g.open = true; g.t = 1; g.door.offset.y = 3.2; }
    for (const a of this.ash) if (Ledger.hasFlag(a.flag)) a.cleared = 1;
    for (const b of this.bridges) { b.solid = b.water.isFrozen; b.box.solid = b.solid; b.announced = b.solid; }
  }

  snapshot() {
    const nodes = {};
    for (const n of this.net.nodes) nodes[n.name] = [n.temperature, n.iceFraction, n.acceptsHeat];
    for (const r of this.rust) nodes['rust/' + r.name] = [0, r.restored, true];
    return nodes;
  }

  applyScar(s) {
    s.applied = true;
    s.enable.forEach((o) => (o.active = true));
    s.disable.forEach((o) => (o.active = false));
    if (s.stopsAccepting) s.node.acceptsHeat = false;
    s.enable.filter((o) => o.mat === 'water' && o.collide).forEach((o) => this.floods.push(o)); // solid once clear of the player
    s.enable.filter((o) => o.mat === 'water' && o.collide).forEach((o) => (o.solid = false));
  }

  update(dt) {
    // Fixed 50 Hz heat flow, like Unity's FixedUpdate.
    this._acc += dt;
    while (this._acc >= 0.02) { this.net.step(0.02); this._acc -= 0.02; }

    for (const s of this.scars) {
      if (s.applied || s.node.temperature <= s.above) continue;
      Ledger.recordScar(s.id, s.note);
      this.applyScar(s);
      bus.play(s.sound);
      if (s.line) say(s.line);
    }

    for (const g of this.gates) {
      if (!g.open && gateMet(g)) {
        g.open = true;
        Ledger.setFlag(g.flag);
        if (g.openLine) say(g.openLine);
        bus.play('door');
      }
      if (g.open && g.t < 1) {
        g.t = Math.min(1, g.t + dt / 4);
        g.door.offset.y = 3.2 * g.t * g.t * (3 - 2 * g.t);
      }
    }

    for (const b of this.bridges) {
      if (!b.solid && b.water.isFrozen) b.solid = true;
      else if (b.solid && b.water.iceFraction < b.meltsBelow) b.solid = false;
      let enable = b.solid;
      if (enable && !b.box.solid && this.playerOverlaps(b.box.min, b.box.max)) enable = false; // wait until the player steps out
      b.box.solid = enable;
      if (b.solid && !b.announced) { b.announced = true; if (b.frozenLine) say(b.frozenLine); bus.play('creak'); }
    }

    for (const f of this.floods) if (f.active && !f.solid && !this.playerOverlaps(f.min, f.max)) f.solid = true;

    for (const r of this.rust) if (r.isRestored && !r.announced) { r.announced = true; if (r.restoredLine) say(r.restoredLine); bus.play('clank'); }

    for (const a of this.ash) {
      if (a.cleared < 1 && a.shaft.stackPressure >= a.clearsAbovePa) {
        a.cleared = Math.min(1, a.cleared + dt / a.secondsToClear);
        if (a.cleared >= 1) { Ledger.setFlag(a.flag); if (a.clearedLine) say(a.clearedLine); bus.play('hiss'); }
      }
      a.box.max[1] = a.box.min[1] + Math.max(0.01, a.height * (1 - a.cleared));
      if (a.cleared >= 1) { a.box.solid = false; a.box.active = false; }
    }

    if (this.player) {
      const p = this.player.pos, head = [p[0], p[1] + 1, p[2]];
      for (const z of this.zones) {
        const inn = inside(head, z.min, z.max);
        if (inn && !z.inside) z.onEnter();
        z.inside = inn;
      }
    }
  }
}

export function gateMet(g) {
  let conditions = 0;
  for (const n of g.mustBeFrozen) { conditions++; if (!n.isFrozen) return false; }
  for (const n of g.mustBeHot) { conditions++; if (n.temperature < g.hotKelvin) return false; }
  for (const r of g.mustBeRestored) { conditions++; if (!r.isRestored) return false; }
  if (g.draughtShaft && g.draughtPa > 0) { conditions++; if (g.draughtShaft.stackPressure < g.draughtPa) return false; }
  return conditions > 0;
}

const inside = (p, mn, mx) => p[0] >= mn[0] && p[0] <= mx[0] && p[1] >= mn[1] && p[1] <= mx[1] && p[2] >= mn[2] && p[2] <= mx[2];
