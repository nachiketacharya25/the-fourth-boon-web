// The thermal model. Ported line-for-line from the Unity gray-box (ThermalNode, ThermalLink, ThermalNetwork, RustNode).
// All units SI: joules, kelvin, kilograms. Energy is exact; only the demon engine's power is fiction.
// Internal energy (relative to 0 K) = heatCapacity * T - iceFraction * waterMass * L.
// ponytail: one constant heat capacity per node (water's sensible heat lumped in), add separate ice/liquid
// capacities if sub-zero gameplay ever needs that precision.

export const FreezingPoint = 273.15; // K
export const LatentFusion = 334000; // J/kg, water
export const AirDensity = 1.2, AirCp = 1005, WaterCp = 4186, SteelCp = 490, BunkerK = 283.15;

export class ThermalNode {
  constructor(name, heatCapacity, temperature, waterMassKg = 0) {
    this.name = name;
    this.heatCapacity = heatCapacity;
    this.temperature = temperature;
    this.waterMassKg = waterMassKg;
    this.iceFraction = 0;
    this.acceptsHeat = true;
    this.maxAcceptTemperature = 0; // stone: slow but safe. 0 = no cap
    this.minDrawTemperature = 200;
    this.stackReference = null; // shafts: the room at the base
    this.stackHeight = 0;
  }

  get hasWater() { return this.waterMassKg > 0; }
  // 95%: a crust that bears weight. (98% proved too fine a line; the room's warmth nibbles it back.)
  get isFrozen() { return this.hasWater && this.iceFraction >= 0.95; }
  get celsius() { return this.temperature - FreezingPoint; }
  get energy() { return this.heatCapacity * this.temperature - this.iceFraction * this.waterMassKg * LatentFusion; }

  // Draught pressure at the base of a warm shaft: dP = rho_room * g * h * (1 - T_room / T_shaft). Pascals.
  get stackPressure() {
    if (!this.stackReference || this.stackHeight <= 0 || this.temperature <= 0) return 0;
    const tRef = this.stackReference.temperature;
    const rho = 101325 / (287.05 * tRef);
    return rho * 9.81 * this.stackHeight * (1 - tRef / this.temperature);
  }

  // Add (positive) or remove (negative) heat in joules, passing through the ice/water plateau.
  addHeat(joules) {
    if (this.heatCapacity <= 0 || joules === 0) return;
    const c = this.heatCapacity;
    let t = this.temperature, q = joules;

    if (this.hasWater) {
      const latentTotal = this.waterMassKg * LatentFusion;
      if (q < 0) {
        if (t > FreezingPoint) { // cool liquid to the freezing point first
          const toFp = c * (t - FreezingPoint);
          if (-q <= toFp) { this.temperature = t + q / c; return; }
          q += toFp; t = FreezingPoint;
        }
        if (t >= FreezingPoint - 1e-4 && this.iceFraction < 1) { // freeze on the plateau
          const canFreeze = (1 - this.iceFraction) * latentTotal;
          if (-q <= canFreeze) { this.iceFraction += -q / latentTotal; this.temperature = FreezingPoint; return; }
          q += canFreeze; this.iceFraction = 1;
        }
      } else {
        if (t < FreezingPoint) { // warm ice to the freezing point first
          const toFp = c * (FreezingPoint - t);
          if (q <= toFp) { this.temperature = t + q / c; return; }
          q -= toFp; t = FreezingPoint;
        }
        if (t <= FreezingPoint + 1e-4 && this.iceFraction > 0) { // melt on the plateau
          const canMelt = this.iceFraction * latentTotal;
          if (q <= canMelt) { this.iceFraction -= q / latentTotal; this.temperature = FreezingPoint; return; }
          q -= canMelt; this.iceFraction = 0;
        }
      }
    }
    this.temperature = t + q / c;
  }

  // Joules that could be pushed in before reaching maxAcceptTemperature (Infinity if uncapped).
  headroom() {
    if (!this.acceptsHeat) return 0;
    if (this.maxAcceptTemperature <= 0) return Infinity;
    let h = this.heatCapacity * (this.maxAcceptTemperature - this.temperature);
    if (this.hasWater && this.temperature <= FreezingPoint) h += this.iceFraction * this.waterMassKg * LatentFusion;
    return Math.max(0, h);
  }
}

export class RustNode {
  static ReductionEnthalpy = 5.161e6; // J per kg Fe2O3 (824.2 kJ/mol / 0.15969 kg/mol)
  static CellEfficiency = 0.6;
  constructor(name, rustKg, restoredLine = '') {
    this.name = name;
    this.rustKg = rustKg;
    this.restored = 0;
    this.restoredLine = restoredLine;
    this.announced = false;
  }
  get isRestored() { return this.restored >= 0.97; }
  get chemicalRemaining() { return (1 - this.restored) * this.rustKg * RustNode.ReductionEnthalpy; }
  restore(chemicalJoules) {
    const used = Math.min(chemicalJoules, this.chemicalRemaining);
    if (used <= 0) return 0;
    this.restored = Math.min(1, this.restored + used / (this.rustKg * RustNode.ReductionEnthalpy));
    return used;
  }
}

// Heat flow across every link. Explicit Euler with automatic substeps so it never oscillates;
// each transfer is applied symmetrically, so total energy is conserved exactly.
export class ThermalNetwork {
  constructor() { this.nodes = []; this.links = []; }
  node(name, heatCapacity, tempK, waterKg = 0) {
    const n = new ThermalNode(name, heatCapacity, tempK, waterKg);
    this.nodes.push(n);
    return n;
  }
  link(a, b, conductance) { this.links.push({ a, b, conductance }); }

  step(dt) {
    const links = this.links;
    if (dt <= 0 || links.length === 0) return;
    let worst = 0; // stability: G*dt*(1/Ca + 1/Cb) must stay below ~0.5
    for (const l of links) {
      const k = l.conductance * dt * (1 / l.a.heatCapacity + 1 / l.b.heatCapacity);
      if (k > worst) worst = k;
    }
    const n = Math.min(64, Math.max(1, Math.ceil(worst / 0.5)));
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      for (const l of links) {
        const q = l.conductance * (l.a.temperature - l.b.temperature) * h;
        l.a.addHeat(-q);
        l.b.addHeat(q);
      }
    }
  }

  totalEnergy() { return this.nodes.reduce((e, n) => e + n.energy, 0); }
}
