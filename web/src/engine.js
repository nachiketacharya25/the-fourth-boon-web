// Maxwell's demon in your hand (port of DemonEngine.cs). Hold Q to draw heat out of what you aim at; hold E to
// push stored heat into it (aim at nothing: the air around you). From the iron halls on, hold R to restore rust.
// Real physics: moving heat Q out of something cold (Tc) and rejecting it warm (Th) needs W = Q (Th/Tc - 1) of work
// (Carnot), and the device must reject Q + W. The ONE lie: the cell supplies the work and the store holds
// hundreds of megajoules in your hand. When the store is full it vents into the air you breathe.
import { RustNode } from './thermal.js';
import { Ledger } from './ledger.js';
import { say } from './voice.js';

export class DemonEngine {
  constructor(world) {
    this.world = world;
    this.range = 14;
    this.drawPower = 15e6;     // W, heat drawn from the target (the one lie)
    this.pushPower = 20e6;     // W, heat pushed into the target
    this.restorePower = 6e6;   // W, chemical energy into reducing rust
    this.storeCapacity = 150e6; // J
    this.rejectTemperature = 330; // K, sets the Carnot cost
    this.stored = 0;
    this.target = null; this.rustTarget = null; this.targetBox = null;
    this.mode = '';
    this.warned = {};
  }
  static get canRestore() { return Ledger.boons >= 1; }
  get storeFraction() { return this.stored / this.storeCapacity; }

  aim(eye, dir) {
    const hit = this.world.raycast(eye, dir, this.range);
    this.targetBox = hit?.box || null;
    this.target = hit?.box.node || null;
    this.rustTarget = hit?.box.rust || null;
  }

  // input: { draw, push, restore } booleans; pos: player feet position.
  update(dt, input, pos) {
    this.mode = '';
    if (input.restore && DemonEngine.canRestore) {
      if (this.rustTarget) this.restore(this.rustTarget, dt);
      else this.mode = 'nothing here has rusted';
    } else {
      const subject = this.target || this.airHere(pos); // aiming at nothing in particular means the air around you
      if (subject) {
        if (input.draw) this.draw(subject, dt);
        else if (input.push) this.push(subject, dt);
      }
    }
    if (!this.warned.full && this.storeFraction > 0.8) {
      this.warned.full = true;
      say('The engine is nearly full. Give the warmth somewhere to live, or it will choose for you.');
    }
    if (this.stored > this.storeCapacity) this.vent(this.stored - this.storeCapacity, pos);
  }

  draw(n, dt) {
    if (n.temperature <= n.minDrawTemperature) { this.mode = 'cannot draw: too cold'; return; }
    const q = this.drawPower * dt, tc = n.temperature;
    const w = tc < this.rejectTemperature ? q * (this.rejectTemperature / tc - 1) : 0;
    n.addHeat(-q);
    this.stored += q + w;
    this.mode = 'drawing';
  }

  push(n, dt) {
    if (!n.acceptsHeat) { this.mode = 'it takes no more'; return; }
    let q = Math.min(this.pushPower * dt, this.stored, n.headroom());
    if (q <= 0) {
      this.mode = this.stored <= 0 ? 'empty' : 'saturated: wait';
      if (this.stored > 0 && n.maxAcceptTemperature > 0 && !this.warned.stone) {
        this.warned.stone = true;
        say('The stone is full. Wait. It is drinking the warmth down into the mountain.');
      }
      return;
    }
    // Second law: lifting heat above the engine's own temperature costs work, which arrives as extra heat.
    const delivered = n.temperature > this.rejectTemperature ? q * (n.temperature / this.rejectTemperature) : q;
    n.addHeat(delivered);
    this.stored -= q;
    this.mode = 'releasing';
  }

  // Reduce rust back to iron. The bonds store most of it; the cell's losses become heat in the store.
  restore(r, dt) {
    if (r.isRestored) { this.mode = 'already iron'; return; }
    const used = r.restore(this.restorePower * dt);
    this.stored += used * (1 / RustNode.CellEfficiency - 1);
    this.mode = 'restoring';
  }

  airHere(pos) { return this.world.airAt([pos[0], pos[1] + 1, pos[2]]); }

  // Overflow goes where you stand. That is the price of not choosing.
  vent(j, pos) {
    this.airHere(pos)?.addHeat(j);
    this.stored -= j;
    if (!this.warned.vent) { this.warned.vent = true; say('The engine was full. It breathed out into your air.'); }
  }
}
