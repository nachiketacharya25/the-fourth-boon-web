// Everything you see. The world lives in Unity's left-handed coordinates; the root group mirrors x so three.js
// (right-handed) shows it the same way round. Heat is drawn in the world itself: frost, glow, ice, steam.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// The single-file build embeds every asset in window.__ASSETS; the dev build loads them from assets/.
const asset = (name) => globalThis.__ASSETS?.[name] ?? 'assets/' + name;
const DEG = Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;
const inv = (a, b, v) => Math.min(1, Math.max(0, (v - a) / (b - a)));

// ───────────────────────── renderer ─────────────────────────
export class Renderer {
  constructor(canvas) {
    const r = (this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.85;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.03, 300);
    this.camera.rotation.order = 'YXZ';
    this.composer = new EffectComposer(r);
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.7, 0.82);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.pmrem = new THREE.PMREMGenerator(r);
    this.roomEnv = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.mats = new Materials(r);
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    if (!w || !h) return; // a hidden window reports 0x0: keep the last size
    this.gl.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  render(scene) {
    this.renderPass.scene = scene;
    this.composer.render();
  }
  async loadSky() {
    if (this.skyEnv) return this.skyEnv;
    const hdr = await new RGBELoader().loadAsync(asset('kloofendal_overcast_puresky_1k.hdr'));
    this.skyEnv = this.pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    return this.skyEnv;
  }
}

// ───────────────────────── materials (Poly Haven CC0 sets) ─────────────────────────
class Materials {
  constructor(gl) {
    this.loader = new THREE.TextureLoader();
    this.aniso = gl.capabilities.getMaxAnisotropy();
    this.sets = {};
    this.cache = {};
  }
  set(id) {
    if (this.sets[id]) return this.sets[id];
    const load = (m, srgb) => {
      const t = this.loader.load(asset(`${id}_${m}_1k.jpg`));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = this.aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    return (this.sets[id] = { map: load('diff', true), normalMap: load('nor_gl'), arm: load('arm') });
  }
  pbr(id, tint, { metal = 1, rough = 1, normal = 1, env = 1 } = {}) {
    const s = this.set(id);
    return new THREE.MeshStandardMaterial({
      map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(normal, normal),
      aoMap: s.arm, roughnessMap: s.arm, metalnessMap: s.arm,
      color: new THREE.Color(...tint), metalness: metal, roughness: rough, envMapIntensity: env,
    });
  }
  // One shared material per key; per-box clones for anything that changes (frost, glow, rust, tint).
  get(key) {
    if (this.cache[key]) return this.cache[key];
    const M = THREE.MeshStandardMaterial;
    const m = {
      concrete: () => this.pbr('concrete_wall_008', [0.5, 0.5, 0.52], { metal: 0 }),
      floor: () => this.pbr('concrete_wall_008', [0.32, 0.32, 0.34], { metal: 0, normal: 1.4 }),
      stone: () => this.pbr('concrete_wall_008', [0.95, 0.88, 0.78], { metal: 0 }),
      steel: () => this.pbr('metal_plate', [0.75, 0.76, 0.78], { env: 1.4 }),
      pipe: () => this.pbr('metal_plate', [0.6, 0.68, 0.75], { env: 1.4 }),
      grille: () => this.pbr('metal_plate', [0.25, 0.25, 0.27]),
      hull: () => this.pbr('metal_plate', [1, 1, 1], { env: 1.6 }),
      rock: () => this.pbr('rock_wall_08', [0.8, 0.76, 0.72], { metal: 0, normal: 1.5 }),
      ground: () => this.pbr('rock_wall_08', [0.55, 0.5, 0.47], { metal: 0 }),
      ash: () => this.pbr('snow_02', [0.42, 0.4, 0.38], { metal: 0, normal: 1.2 }),
      rust: () => this.pbr('rusty_metal_02', [1, 1, 1]),
      rubber: () => new M({ color: 0x1c1c1e, roughness: 0.75 }),
      dark: () => new M({ color: 0x0b0b0b, roughness: 0.9 }),
      crack: () => new THREE.MeshBasicMaterial({ color: 0x050506 }),
      water: () => {
        const s = this.set('snow_02');
        return new M({ color: new THREE.Color(0.12, 0.24, 0.3), roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.72, normalMap: s.normalMap, normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 2 });
      },
      glass: () => new THREE.MeshPhysicalMaterial({ color: 0xb3d1e6, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 2.5, clearcoat: 1, depthWrite: false }),
      cracked: () => new THREE.MeshPhysicalMaterial({ color: 0xd9e0e6, roughness: 0.5, transparent: true, opacity: 0.5, depthWrite: false }),
      lamp: () => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.95, 1).multiplyScalar(6) }),
      screen: () => new THREE.MeshBasicMaterial({ color: 0x334455 }),
      steam: () => new M({ visible: false }),
      smoke: () => new M({ visible: false }),
    }[key];
    return (this.cache[key] = m ? m() : new M({ color: 0xff00ff }));
  }
}

// A box whose UVs tile in world metres, so textures keep their scale on every wall.
function boxGeo(sx, sy, sz, tile) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv;
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
  }
  return g;
}
const TILE = { concrete: 3, floor: 2.5, stone: 2, steel: 1.5, pipe: 1, grille: 0.8, hull: 10, rock: 2.5, ground: 8, ash: 4, rust: 1.2, water: 1.5 };

// Soft round sprite for steam, smoke, dust and ash.
let _puff;
function puffTexture() {
  if (_puff) return _puff;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (_puff = new THREE.CanvasTexture(c));
}

// A cone of light in dusty air: the poster's god-rays, cheaply.
function lightCone(color, radius, height, strength) {
  const geo = new THREE.CylinderGeometry(0.15, radius, height, 32, 1, true);
  geo.translate(0, -height / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(...color).multiplyScalar(strength) }, height: { value: height } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ vY = position.y; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 color; uniform float height; varying float vY; varying vec3 vN; varying vec3 vV;
      void main(){ float along = 1. + vY/height; float rim = pow(abs(dot(vN, vV)), 1.6);
        gl_FragColor = vec4(color * rim * along * along * 0.35, 1.); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 5;
  return m;
}

// Ash-gold sky: gradient, a smothered sun, slow clouds.
export function skyDome(radius, { top = [0.32, 0.26, 0.22], mid = [0.95, 0.55, 0.3], bottom = [0.2, 0.18, 0.17], sunDir = [0.3, 0.25, 0.9], brightness = 1 } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { top: { value: new THREE.Color(...top) }, mid: { value: new THREE.Color(...mid) }, bottom: { value: new THREE.Color(...bottom) }, sunDir: { value: new THREE.Vector3(...sunDir).normalize() }, time: { value: 0 }, bright: { value: brightness } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 top, mid, bottom, sunDir; uniform float time, bright; varying vec3 vDir;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=.5; } return s; }
      void main(){ vec3 d = normalize(vDir); float y = d.y;
        vec3 c = y > 0. ? mix(mid, top, pow(y, .55)) : mix(mid, bottom, pow(-y, .4));
        float s = max(dot(d, sunDir), 0.);
        c += vec3(1., .62, .32) * (pow(s, 12.) * .9 + pow(s, 600.) * 6.);
        if (y > 0.) { vec2 uv = d.xz / (y + .15) * 1.4 + vec2(time*.006, time*.002);
          float cl = smoothstep(.45, .85, fbm(uv)); c = mix(c, mix(top*1.3, mid*1.1, pow(s,4.)), cl * .55 * smoothstep(0., .25, y)); }
        gl_FragColor = vec4(c * bright, 1.); }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

// Drifting motes: dust underground, ash on the surface.
function motes(count, spread, color, size, opacity) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = (Math.random() - 0.5) * spread;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ map: puffTexture(), color: new THREE.Color(...color), size, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.userData.spread = spread;
  return p;
}

// ───────────────────────── a stanza, drawn ─────────────────────────
const FROST = new THREE.Color(0.82, 0.9, 1), ICE = new THREE.Color(0.75, 0.88, 0.98);
const GLOW_A = new THREE.Color(1, 0.25, 0.05), GLOW_B = new THREE.Color(1, 0.6, 0.3);

export class StanzaView {
  constructor(R, world) {
    this.R = R;
    this.world = world;
    const look = world.look;
    const scene = (this.scene = new THREE.Scene());
    const root = (this.root = new THREE.Group());
    root.scale.x = -1; // left-handed world -> right-handed renderer
    scene.add(root);

    if (look.sky) {
      this.sky = skyDome(1500, { sunDir: [0.43, 0.24, 0.87] });
      scene.add(this.sky);
      scene.fog = new THREE.FogExp2(new THREE.Color(...look.fog).multiplyScalar(0.85), 0.0032);
      R.loadSky().then((env) => { scene.environment = env; scene.environmentIntensity = 0.55; });
      R.camera.far = 2000;
    } else {
      scene.background = new THREE.Color(...look.fog).multiplyScalar(0.02);
      scene.fog = new THREE.FogExp2(new THREE.Color(...look.fog).multiplyScalar(0.045), 0.9 / look.fogDistance);
      scene.environment = R.roomEnv;
      scene.environmentIntensity = 0.15;
      R.camera.far = 300;
    }
    R.camera.updateProjectionMatrix();
    scene.add(new THREE.HemisphereLight(new THREE.Color(...look.light), 0x080808, look.sky ? 0.4 : 0.12));

    this.dynamic = [];
    for (const b of world.boxes) this.addBox(b);
    for (const l of world.lights) this.addLight(l);
    for (const lb of world.labels || []) this.addLabel(lb);

    this.dust = motes(look.sky ? 2500 : 900, look.sky ? 60 : 24, look.sky ? [0.5, 0.45, 0.42] : look.light, look.sky ? 0.09 : 0.035, look.sky ? 0.5 : 0.35);
    if (look.sky) this.dust.material.blending = THREE.NormalBlending;
    scene.add(this.dust);

    // The engine in your hand: worn casing, a core that glows with stored heat.
    this.device = makeDevice(R);
    R.camera.add(this.device.group);
    scene.add(R.camera);
    this.beam = makeBeam();
    scene.add(this.beam.points);
  }

  addBox(b) {
    const size = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
    const center = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    if (b.mat === 'steam' || b.mat === 'smoke') return this.addPuffs(b, size, center);

    let geo;
    if (b.shape === 'cyl') { geo = new THREE.CylinderGeometry(size[0] / 2, size[0] / 2, size[2], 24); geo.rotateX(Math.PI / 2); }
    else if (b.shape === 'capsule') geo = new THREE.CapsuleGeometry(size[0] / 2, size[1] - size[0], 12, 48);
    else if (b.shape === 'dune') { geo = new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2); geo.scale(size[0], size[1] * 2, size[2]); geo.translate(0, -size[1] / 2, 0); }
    else geo = boxGeo(size[0], size[1], size[2], TILE[b.mat] || 2);

    const shared = this.R.mats.get(b.mat);
    const needsOwn = b.vis || b.rust || b.tint;
    let mat = needsOwn ? shared.clone() : shared;
    if (b.tint && b.mat === 'lamp') mat.color = new THREE.Color(...b.tint).multiplyScalar(7);
    if (b.tint && b.mat === 'screen') mat.color = new THREE.Color(...b.tint).multiplyScalar(0.9);
    if (b.vis && b.mat !== 'water') mat.emissive = new THREE.Color(0, 0, 0);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...center);
    if (b.rot) mesh.rotation.set(b.rot[0] * DEG, b.rot[1] * DEG, b.rot[2] * DEG, 'YXZ');
    const opaque = !mat.transparent && b.mat !== 'lamp' && b.mat !== 'crack';
    mesh.castShadow = opaque && size[0] * size[1] * size[2] < 200;
    mesh.receiveShadow = opaque;
    this.root.add(mesh);
    b._mesh = mesh;
    b._base = mat.color.clone();
    b._center = center;

    if (b.rust) { // rust is a skin over iron; restoring fades the skin away
      const iron = new THREE.Mesh(geo, this.R.mats.get('steel'));
      const s = 0.998;
      iron.scale.set(s, s, s);
      mesh.add(iron);
      mat.transparent = true;
      mat.depthWrite = false;
      b._iron = iron;
    }
    if (b.vis || b.rust || b.offset || !b.active || b.dynamic || b.collide !== b.solid || b.mat === 'water') this.dynamic.push(b);
  }

  addPuffs(b, size, center) {
    const group = new THREE.Group();
    const dark = b.mat === 'smoke';
    const mat = new THREE.SpriteMaterial({ map: puffTexture(), color: dark ? 0x1a1512 : 0xe8eef2, transparent: true, opacity: dark ? 0.5 : 0.28, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Sprite(mat);
      s.position.set(center[0] + (Math.random() - 0.5) * size[0], center[1] + (Math.random() - 0.5) * size[1], center[2] + (Math.random() - 0.5) * size[2]);
      s.scale.setScalar(1.2 + Math.random() * 1.4);
      s.userData = { y0: s.position.y, phase: Math.random() * 6 };
      group.add(s);
    }
    this.root.add(group);
    b._mesh = group;
    b._puffs = true;
    this.dynamic.push(b);
  }

  addLight(l) {
    const color = new THREE.Color(...l.color);
    let light;
    if (l.sun) {
      light = new THREE.DirectionalLight(color, 3.2);
      const e = new THREE.Euler(l.euler[0] * DEG, l.euler[1] * DEG, 0, 'YXZ');
      const fwd = new THREE.Vector3(0, 0, 1).applyEuler(e); // Unity forward
      light.position.set(-fwd.x * 200, -fwd.y * 200, -fwd.z * 200 + 60);
      light.target.position.set(0, 0, 60);
      this.root.add(light.target);
      light.castShadow = true;
      light.shadow.mapSize.set(2048, 2048);
      Object.assign(light.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 600 });
      light.shadow.bias = -0.0005;
    } else if (l.spot) {
      light = new THREE.SpotLight(color, l.lumens / (4 * Math.PI) * 0.9, l.range * 1.6, 55 * DEG / 2 * 1.1, 0.45, 2);
      light.position.set(...l.pos);
      light.target.position.set(l.pos[0], 0, l.pos[2]);
      this.root.add(light.target);
      light.castShadow = l.shadows;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.bias = -0.0008;
      const cone = lightCone(l.color, l.range * 0.25, l.pos[1], 0.25);
      cone.position.set(...l.pos);
      this.root.add(cone);
    } else {
      light = new THREE.PointLight(color, (l.lumens / (4 * Math.PI)) * 0.45, l.range * 2, 2);
      light.position.set(...l.pos);
      if (l.lumens >= 500 && l.pos[1] < 12 && !this.world.look.sky) {
        const cone = lightCone(l.color, 2.6, Math.min(l.pos[1] + 0.2, 7), 0.09);
        cone.position.set(l.pos[0], l.pos[1] + 0.15, l.pos[2]);
        this.root.add(cone);
        l._cone = cone;
      }
    }
    l._light = light;
    l._intensity = light.intensity;
    this.root.add(light);
  }

  addLabel(lb) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const x = c.getContext('2d');
    x.font = '300 52px "Cormorant Garamond", Georgia, serif';
    x.fillStyle = '#f4e6cf'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.letterSpacing = '10px';
    x.fillText(lb.text, 256, 48);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    s.scale.set(4, 0.75, 1);
    s.position.set(...lb.pos);
    this.root.add(s);
  }

  update(dt, t, engine, eyePos) {
    for (const b of this.dynamic) {
      const m = b._mesh;
      m.visible = b.active;
      if (!b.active) continue;
      if (b._puffs) {
        for (const s of m.children) { s.userData.phase += dt; s.position.y = s.userData.y0 + Math.sin(s.userData.phase * 0.7) * 0.25; s.material.rotation += dt * 0.1; }
        continue;
      }
      if (b.offset) m.position.set(b._center[0] + b.offset.x, b._center[1] + b.offset.y, b._center[2] + b.offset.z);
      if (b.dynamic) { const h = b.max[1] - b.min[1], full = m.geometry.parameters.height; m.scale.y = h / full; m.position.y = b.min[1] + h / 2; }
      const mat = m.material;
      if (b.mat === 'water') {
        if (mat.normalMap) mat.normalMap.offset.set(t * 0.01, t * 0.013);
        const ice = b.node ? b.node.iceFraction : 0;
        mat.color.copy(b._base).lerp(ICE, ice);
        mat.opacity = lerp(0.72, 0.95, ice);
        mat.roughness = lerp(0.06, 0.45, ice);
        mat.normalScale.setScalar(lerp(0.12, 1.2, ice));
        continue;
      }
      if (b.node && b.vis) {
        const T = b.node.temperature;
        mat.color.copy(b._base).lerp(FROST, inv(278, 258, T) * 0.85);
        if (b.node.hasWater) mat.color.copy(b._base).lerp(FROST, b.node.iceFraction * 0.8);
        const g = inv(b.vis.glowStart || 320, b.vis.glowFull || 420, T);
        mat.emissive.copy(GLOW_A).lerp(GLOW_B, g);
        mat.emissiveIntensity = g * g * 6;
      }
      if (b.rust) { mat.opacity = 1 - b.rust.restored; m.visible = true; }
    }
    for (const l of this.world.lights) {
      const on = l.active ? 1 : 0;
      if (l._light) l._light.intensity = lerp(l._light.intensity, l._intensity * on, Math.min(1, dt * 3));
      if (l._cone) l._cone.visible = l.active;
    }
    // Dust drifts with you.
    const d = this.dust, s = d.userData.spread, p = d.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i) - dt * (this.world.look.sky ? 0.5 : 0.05), z = p.getZ(i) + dt * 0.1;
      const ex = -eyePos[0], ey = eyePos[1], ez = eyePos[2];
      if (y < ey - s / 2) y += s; if (y > ey + s / 2) y -= s;
      if (x < ex - s / 2) x += s; if (x > ex + s / 2) x -= s;
      if (z < ez - s / 2) z += s; if (z > ez + s / 2) z -= s;
      p.setXYZ(i, x, y, z);
    }
    p.needsUpdate = true;
    if (this.sky) this.sky.material.uniforms.time.value = t;
    this.device.update(dt, engine);
    this.beam.update(dt, engine, this.R.camera);
  }
}

// ───────────────────────── the device ─────────────────────────
function makeDevice(R) {
  const group = new THREE.Group();
  group.position.set(0.3, -0.3, -0.72);
  group.scale.setScalar(0.85);
  group.rotation.set(0.06, -0.12, 0);
  const brass = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 1, roughness: 0.38 });
  const casing = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.1, 0.32), R.mats.pbr('metal_plate', [0.5, 0.48, 0.45]));
  group.add(casing);
  for (const z of [-0.12, 0.12]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 8, 24), brass); ring.position.set(0, 0.055, z); ring.rotation.y = Math.PI / 2; group.add(ring); }
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x4d80ff });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.24, 16), coreMat);
  core.rotation.x = Math.PI / 2; core.position.y = 0.06;
  group.add(core);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 20), new THREE.MeshPhysicalMaterial({ color: 0xddeeff, roughness: 0.25, transparent: true, opacity: 0.3, depthWrite: false }));
  glass.rotation.x = Math.PI / 2; glass.position.y = 0.06;
  group.add(glass);
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), new THREE.MeshStandardMaterial({ color: 0xe9dfc8, roughness: 0.6 }));
  dial.position.set(-0.066, 0.01, 0.06); dial.rotation.y = -Math.PI / 2;
  group.add(dial);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.026, 0.002), new THREE.MeshBasicMaterial({ color: 0x8a1c10 }));
  needle.geometry.translate(0, 0.012, 0);
  needle.position.set(-0.068, 0.005, 0.06);
  group.add(needle);
  const glow = new THREE.PointLight(0x6688ff, 0.2, 1.5, 2);
  glow.position.set(0, 0.1, 0);
  group.add(glow);
  group.traverse((o) => { o.renderOrder = 10; if (o.material) o.material.depthTest = true; });
  const cold = new THREE.Color(0.3, 0.5, 1), hot = new THREE.Color(1, 0.35, 0.08);
  let bob = 0;
  return {
    group,
    update(dt, e) {
      const f = Math.min(1, e ? e.storeFraction : 0);
      coreMat.color.copy(cold).lerp(hot, f).multiplyScalar(lerp(1.4, 6, f * f));
      glow.color.copy(cold).lerp(hot, f);
      const working = e && ['drawing', 'releasing', 'restoring'].includes(e.mode);
      glow.intensity = 0.05 + f * 0.25 + (working ? 0.15 : 0);
      needle.rotation.x = lerp(1.2, -1.2, f);
      bob += dt * (working ? 30 : 1.5);
      group.position.y = -0.3 + Math.sin(bob) * (working ? 0.002 : 0.004);
    },
  };
}

// Heat made visible between you and the target: blue flowing in when drawing, ember flowing out when releasing.
function makeBeam() {
  const N = 80;
  const pos = new Float32Array(N * 3), seed = Float32Array.from({ length: N }, Math.random);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ map: puffTexture(), size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x66aaff });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  let t = 0, alpha = 0;
  const tip = new THREE.Vector3(), target = new THREE.Vector3(), tmp = new THREE.Vector3();
  return {
    points,
    update(dt, e, cam) {
      t += dt;
      const mode = e?.mode;
      const active = mode === 'drawing' || mode === 'releasing' || mode === 'restoring';
      alpha = lerp(alpha, active ? 1 : 0, Math.min(1, dt * 6));
      mat.opacity = alpha * 0.9;
      points.visible = alpha > 0.02;
      if (!points.visible) return;
      mat.color.set(mode === 'drawing' ? 0x6fb6ff : mode === 'restoring' ? 0x9fe0c0 : 0xff7a30).multiplyScalar(2);
      tip.set(0.2, -0.17, -0.65).applyMatrix4(cam.matrixWorld);
      const hit = e.hitPoint;
      if (hit) target.set(-hit[0], hit[1], hit[2]); else target.set(0, 0, -3).applyMatrix4(cam.matrixWorld);
      const inward = mode !== 'releasing';
      for (let i = 0; i < N; i++) {
        let k = (seed[i] + t * 0.9) % 1;
        if (inward) k = 1 - k;
        tmp.lerpVectors(tip, target, k);
        const wob = Math.sin((seed[i] * 50 + t * 6)) * 0.08 * Math.sin(k * Math.PI);
        pos[i * 3] = tmp.x + wob; pos[i * 3 + 1] = tmp.y + wob * 0.6; pos[i * 3 + 2] = tmp.z - wob * 0.4;
      }
      g.attributes.position.needsUpdate = true;
    },
  };
}

// Unity eyes (feet + 1.65, yaw/pitch in degrees) -> three camera.
export function placeCamera(cam, pos, yaw, pitch) {
  cam.position.set(-pos[0], pos[1] + 1.65, pos[2]);
  cam.rotation.set(-pitch * DEG, Math.PI - yaw * DEG, 0, 'YXZ');
}
