// In-house procedural audio (port of Synth.cs + AudioDirector.cs): a Karplus-Strong tanpura with jawari,
// a bansuri phrase in raga Bhupali at each boon, wind that rises with heat stress, the engine's hum, and effects.
const RATE = 44100;

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function normalize(d, peak) { let m = 1e-6; for (const v of d) m = Math.max(m, Math.abs(v)); const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; return d; }

function pluck(buf, start, freq, seconds, decay, gain, seed, jawari) {
  const r = rng(seed), n = Math.max(2, Math.round(RATE / freq)), ring = Float32Array.from({ length: n }, () => r() * 2 - 1);
  const len = Math.min(buf.length, start + Math.floor(seconds * RATE)) - start;
  for (let i = 0, p = 0; i < len; i++) {
    const q = (p + 1) % n, y = 0.5 * (ring[p] + ring[q]) * decay;
    ring[p] = y; p = q;
    // Jawari: the flat bridge lets the string graze it, folding energy into high partials.
    buf[(start + i) % buf.length] += (Math.tanh(y * jawari) / Math.max(1, jawari * 0.6)) * gain; // wrap: a seamless loop
  }
}
function tanpura(sa, cycle = 4.8) {
  const buf = new Float32Array(Math.floor(cycle * RATE)), step = cycle / 4;
  const f = [sa * 0.75, sa, sa, sa * 0.5], g = [0.8, 0.7, 0.7, 1]; // Pa (mandra), Sa, Sa, Sa (mandra)
  for (let k = 0; k < 4; k++) pluck(buf, Math.floor(k * step * RATE), f[k], cycle * 1.6, 0.99998, g[k], 11 + k, 2.2);
  return normalize(buf, 0.6);
}
function wind(seconds = 8) {
  const len = Math.floor(seconds * RATE), r = rng(3), raw = new Float32Array(len * 2);
  let b = 0;
  for (let i = 0; i < raw.length; i++) { b = (b + 0.02 * (r() * 2 - 1)) * 0.998; raw[i] = b * (0.6 + 0.4 * Math.sin((2 * Math.PI * i) / (RATE * 5.3))); }
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / len; out[i] = raw[i + len] * t + raw[i] * (1 - t); }
  return normalize(out, 0.5);
}
// Bhupali: S R G P D (0 2 4 7 9). A short aroha-avaroha phrase that comes to rest on Sa.
const NOTES = [0, 2, 4, 7, 9, 12, 9, 7, 4, 2, 4, 0], BEATS = [1, 1, 1.5, 1, 1, 2.5, 1, 1, 1, 1, 1.5, 3.5];
function bansuri(sa, beat = 0.55) {
  const total = BEATS.reduce((a, b) => a + b * beat, 0), len = Math.floor((total + 1.5) * RATE), buf = new Float32Array(len), r = rng(7);
  let phase = 0, i0 = 0, prevF = sa * 2 ** (NOTES[0] / 12) * 2, lp = 0;
  for (let k = 0; k < NOTES.length; k++) {
    const f = sa * 2 ** (NOTES[k] / 12) * 2, n = Math.floor(BEATS[k] * beat * RATE);
    for (let i = 0; i < n && i0 + i < len; i++) {
      const t = i / RATE, glide = Math.min(1, t / 0.12); // meend from the previous note
      const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, Math.max(0, t - 0.25));
      phase += (2 * Math.PI * (prevF + (f - prevF) * glide) * vib) / RATE;
      const env = Math.min(1, t / 0.06) * Math.min(1, Math.max(0, (n / RATE - t) / 0.08));
      lp += 0.08 * (r() * 2 - 1 - lp);
      buf[i0 + i] += env * (0.85 * (Math.sin(phase) + 0.18 * Math.sin(2 * phase) + 0.05 * Math.sin(3 * phase)) + 0.25 * lp);
    }
    i0 += n; prevF = f;
  }
  for (let i = len - 1; i >= 0; i--) for (const tp of [1789, 2711, 4049, 6211]) if (i - tp >= 0) buf[i] += buf[i - tp] * 0.22;
  return normalize(buf, 0.45);
}
function effect(kind) {
  const r = rng(kind.length * 31 + 101);
  if (kind === 'creak') { // ice forming: short resonant cracks
    const b = new Float32Array(Math.floor(1.4 * RATE));
    for (let c = 0; c < 9; c++) {
      const at = Math.floor(r() * (b.length - RATE * 0.2)), f = 900 + r() * 2500, a = r() * 0.6 + 0.4;
      for (let i = 0; i < RATE * 0.15 && at + i < b.length; i++) { const t = i / RATE; b[at + i] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 40) * a; }
    }
    return normalize(b, 0.5);
  }
  if (kind === 'hiss') {
    const b = new Float32Array(Math.floor(2.5 * RATE));
    let prev = 0;
    for (let i = 0; i < b.length; i++) { const x = r() * 2 - 1, t = i / RATE; b[i] = (x - prev) * Math.min(1, t / 0.05) * Math.exp(-t * 1.2); prev = x; }
    return normalize(b, 0.4);
  }
  if (kind === 'clank' || kind === 'door') { // inharmonic partials of a struck plate (+ a thud for doors)
    const door = kind === 'door', b = new Float32Array(Math.floor((door ? 3 : 1.6) * RATE)), P = [1, 2.76, 5.4, 8.93], f0 = door ? 70 : 220;
    for (let i = 0; i < b.length; i++) {
      const t = i / RATE;
      let s = 0;
      for (let k = 0; k < 4; k++) s += (Math.sin(2 * Math.PI * f0 * P[k] * t) * Math.exp(-t * (1.5 + k * 2))) / (k + 1);
      if (door) s += Math.sin(2 * Math.PI * 38 * t) * Math.exp(-t * 2.5) * Math.min(1, t / 0.3);
      b[i] = s;
    }
    return normalize(b, 0.55);
  }
  if (kind === 'crack') {
    const b = new Float32Array(Math.floor(1.2 * RATE));
    for (let i = 0; i < b.length; i++) { const t = i / RATE; b[i] = (r() * 2 - 1) * Math.exp(-t * 9) + Math.sin(2 * Math.PI * 3100 * t) * Math.exp(-t * 20) * 0.5; }
    return normalize(b, 0.6);
  }
  const b = new Float32Array(RATE * 2); // hum: the engine at rest, a loop
  for (let i = 0; i < b.length; i++) { const t = i / RATE; b[i] = Math.sin(2 * Math.PI * 55 * t) + 0.4 * Math.sin(2 * Math.PI * 110 * t) + 0.15 * Math.sin(2 * Math.PI * 165.5 * t); }
  return normalize(b, 0.35);
}

export class Audio {
  constructor() { this.ctx = null; this.sa = 0; }

  // Must be called from a key press or click (browser autoplay rules).
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)());
    this.master = ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(ctx.destination);
    this.clip = (data) => { const b = ctx.createBuffer(1, data.length, RATE); b.copyToChannel(data, 0); return b; };
    this.sfx = Object.fromEntries(['creak', 'hiss', 'clank', 'door', 'crack'].map((k) => [k, this.clip(effect(k))]));
    this.drone = this.loop(null); this.wind = this.loop(this.clip(wind())); this.hum = this.loop(this.clip(effect('hum')));
  }
  loop(buffer) {
    const g = this.ctx.createGain(); g.gain.value = 0; g.connect(this.master);
    const o = { gain: g, src: null };
    if (buffer) this.setBuffer(o, buffer);
    return o;
  }
  setBuffer(o, buffer) {
    o.src?.stop();
    const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.connect(o.gain); s.start();
    o.src = s;
  }
  setSa(sa) { // each stanza has its own drone
    if (!this.ctx || this.sa === sa) return;
    this.sa = sa;
    this.setBuffer(this.drone, this.clip(tanpura(sa)));
    this.phraseBuf = this.clip(bansuri(sa));
  }
  phrase() {
    if (!this.ctx || !this.phraseBuf || this.phraseUntil > this.ctx.currentTime) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    g.gain.value = 0.55; s.buffer = this.phraseBuf; s.connect(g); g.connect(this.master); s.start();
    this.phraseUntil = this.ctx.currentTime + this.phraseBuf.duration;
  }
  play(kind, volume = 0.8) {
    if (!this.ctx || !this.sfx[kind]) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    g.gain.value = volume; s.buffer = this.sfx[kind]; s.connect(g); g.connect(this.master); s.start();
  }
  // Per frame: speaking ducks the drone; heat stress raises the wind; the engine's work bends its hum.
  update({ speaking = false, stress = 0, mode = '', store = 0, droneLevel = 1, humOn = true }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, phrasing = this.phraseUntil > now;
    const duck = (speaking ? 0.6 : 1) * (phrasing ? 0.5 : 1);
    this.drone.gain.gain.setTargetAtTime(0.16 * duck * droneLevel, now, 1.2);
    this.wind.gain.gain.setTargetAtTime(0.1 + 0.35 * stress, now, 0.8);
    if (this.wind.src) this.wind.src.playbackRate.setTargetAtTime(1 + 0.25 * stress, now, 0.5);
    const working = mode === 'drawing' || mode === 'releasing' || mode === 'restoring';
    this.hum.gain.gain.setTargetAtTime(humOn ? 0.04 + (working ? 0.18 : 0) + 0.1 * Math.min(1, store) : 0, now, 0.3);
    const pitch = mode === 'drawing' ? 0.85 : mode === 'releasing' ? 1.25 : mode === 'restoring' ? 1.6 : 1;
    if (this.hum.src) this.hum.src.playbackRate.setTargetAtTime(pitch + 0.3 * store, now, 0.4);
  }
}
