// Nachiket: first person, never seen. Port of FirstPersonController + Breath.
// Keyboard-only works end to end: WASD move, arrows look, Space climb, Q/E/R the engine.
// A trackpad drag or a locked mouse also looks; mouse buttons also draw/release while locked.

export const keys = new Set();
const pressed = new Set();
export const mouse = { dx: 0, dy: 0, left: false, right: false, dragging: false, locked: false };

export function wasPressed(code) { return pressed.has(code); }
export function endFrame() { pressed.clear(); mouse.dx = mouse.dy = 0; }

const GAME_KEYS = ['Space', 'Tab', 'F1', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
export function bindInput(canvas) {
  addEventListener('keydown', (e) => {
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  let down = null;
  canvas.addEventListener('mousedown', (e) => {
    if (mouse.locked) { if (e.button === 0) mouse.left = true; if (e.button === 2) mouse.right = true; return; }
    down = { x: e.clientX, y: e.clientY, moved: 0 };
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 0) mouse.left = false;
    if (e.button === 2) mouse.right = false;
    if (down && down.moved < 4 && !mouse.locked && canvas.dataset.lockable === '1') canvas.requestPointerLock?.();
    down = null; mouse.dragging = false;
  });
  addEventListener('mousemove', (e) => {
    if (mouse.locked) { mouse.dx += e.movementX; mouse.dy += e.movementY; return; }
    if (down) { down.moved += Math.abs(e.movementX) + Math.abs(e.movementY); mouse.dragging = true; mouse.dx += e.movementX; mouse.dy += e.movementY; }
  });
  document.addEventListener('pointerlockchange', () => { mouse.locked = document.pointerLockElement === canvas; mouse.left = mouse.right = false; });
}

const R = 0.35, H = 1.8, STEP = 0.31;

export class Player {
  constructor(world, pos, yaw = 0) {
    this.world = world;
    this.pos = [...pos];
    this.yaw = yaw;
    this.pitch = 0;
    this.vy = 0;
    this.grounded = false;
    this.speedMultiplier = 1;
    this.stress = 0; this.cold = false;
    this.walkSpeed = 3.2; this.keyLook = 90; this.jumpHeight = 1.1; this.gravity = -14;
    world.player = { pos: this.pos, r: R, h: H };
  }

  get eye() { return [this.pos[0], this.pos[1] + 1.65, this.pos[2]]; }
  get forward() {
    const y = (this.yaw * Math.PI) / 180, p = (this.pitch * Math.PI) / 180;
    return [Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p)];
  }

  update(dt, frozen = false) {
    // Look: arrows, then trackpad drag / locked mouse.
    let kx = 0, ky = 0;
    if (keys.has('ArrowLeft')) kx -= 1;
    if (keys.has('ArrowRight')) kx += 1;
    if (keys.has('ArrowUp')) ky += 1;
    if (keys.has('ArrowDown')) ky -= 1;
    this.yaw += kx * this.keyLook * dt;
    this.pitch = clamp(this.pitch - ky * this.keyLook * dt, -85, 85);
    const sens = mouse.locked ? 0.08 : 0.22;
    this.yaw += mouse.dx * sens;
    this.pitch = clamp(this.pitch + mouse.dy * sens, -85, 85);

    let mx = 0, mz = 0;
    if (!frozen) {
      if (keys.has('KeyW')) mz += 1;
      if (keys.has('KeyS')) mz -= 1;
      if (keys.has('KeyD')) mx += 1;
      if (keys.has('KeyA')) mx -= 1;
    }
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const y = (this.yaw * Math.PI) / 180, sp = this.walkSpeed * this.speedMultiplier;
    // Unity: forward (sin, 0, cos), right (cos, 0, -sin).
    const vx = (Math.cos(y) * mx + Math.sin(y) * mz) * sp;
    const vz = (-Math.sin(y) * mx + Math.cos(y) * mz) * sp;

    if (this.grounded) { this.vy = -1; if (!frozen && wasPressed('Space')) this.vy = Math.sqrt(-2 * this.gravity * this.jumpHeight); }
    this.vy += this.gravity * dt;

    const solids = this.world.colliders();
    this.moveAxis(0, vx * dt, solids);
    this.moveAxis(2, vz * dt, solids);
    this.grounded = false;
    this.moveY(this.vy * dt, solids);
    if (this.pos[1] < -40) this.pos[1] = 2; // never lost in the void

    this.breathe(dt);
  }

  bounds(b) { return this.world.boxBounds(b); }
  overlap(b, p = this.pos) {
    const [mn, mx] = this.bounds(b);
    return p[0] - R < mx[0] && p[0] + R > mn[0] && p[1] < mx[1] && p[1] + H > mn[1] && p[2] - R < mx[2] && p[2] + R > mn[2];
  }
  anyOverlap(solids, p) { return solids.some((b) => this.overlap(b, p)); }

  moveAxis(axis, d, solids) {
    if (d === 0) return;
    this.pos[axis] += d;
    for (const b of solids) {
      if (!this.overlap(b)) continue;
      const [mn, mx] = this.bounds(b);
      // A low edge (stair) is climbed, if there is room above it.
      const rise = mx[1] - this.pos[1];
      if (rise > 0 && rise <= STEP && this.grounded) { // like Unity: steps only from the ground
        const up = [...this.pos]; up[1] = mx[1] + 0.001;
        if (!this.anyOverlap(solids, up)) { this.pos[1] = up[1]; continue; }
      }
      this.pos[axis] = d > 0 ? mn[axis] - R - 1e-4 : mx[axis] + R + 1e-4;
    }
  }

  moveY(d, solids) {
    this.pos[1] += d;
    for (const b of solids) {
      if (!this.overlap(b)) continue;
      const [mn, mx] = this.bounds(b);
      if (d <= 0) { this.pos[1] = mx[1]; this.grounded = true; this.vy = 0; }
      else { this.pos[1] = mn[1] - H - 1e-4; this.vy = 0; }
    }
    // Ground probe so we stay "grounded" on flat floors between frames.
    if (!this.grounded) {
      const probe = [this.pos[0], this.pos[1] - 0.02, this.pos[2]];
      if (solids.some((b) => this.overlap(b, probe))) this.grounded = this.vy <= 0;
    }
  }

  // Heat stress above 35 C, cold stress below 5 C. Your own air has a price both ways.
  breathe(dt) {
    const air = this.world.airAt([this.pos[0], this.pos[1] + 1, this.pos[2]]);
    const t = air ? air.temperature : 283;
    const hot = inv(308, 323, t), cold = inv(278, 263, t);
    const target = Math.max(hot, cold);
    if (target > 0.01) this.cold = cold > hot;
    // Recovery is slower than onset: the body remembers.
    const rate = target > this.stress ? 0.5 : 0.15;
    this.stress += clamp(target - this.stress, -rate * dt, rate * dt);
    this.speedMultiplier = 1 + (0.45 - 1) * this.stress;
  }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const inv = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
