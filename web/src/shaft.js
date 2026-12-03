// The Shaft: the poster, built. A vast cylindrical bunker atrium, glass chambers on its rings, vines, a lift,
// and the oculus of ash-gold sky at the top. The title screen looks up it; between stanzas the lift carries you higher.
import * as THREE from 'three';
import { skyDome } from './render.js';

const R_WALL = 16, R_IN = 9.5, LEVEL = 14, LEVELS = 10, TOP = LEVEL * LEVELS + 8;

function scaleUV(geo, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

export class ShaftView {
  constructor(R) {
    this.R = R;
    const mats = R.mats, scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x05090b);
    scene.fog = new THREE.FogExp2(new THREE.Color(0x0e1a1e), 0.011);
    scene.environment = R.roomEnv;
    scene.environmentIntensity = 0.3;
    scene.add(new THREE.HemisphereLight(0x9fc4d0, 0x0a0806, 0.22));

    const concrete = mats.get('concrete'), steel = mats.get('steel'), dark = mats.get('dark');
    const wall = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(R_WALL, R_WALL, TOP, 96, 1, true), 34, TOP / 3), concrete.clone());
    wall.material.side = THREE.BackSide;
    wall.position.y = TOP / 2 - 2;
    wall.receiveShadow = true;
    scene.add(wall);
    const floor = new THREE.Mesh(scaleUV(new THREE.CircleGeometry(R_WALL, 64), 10, 10), mats.get('floor'));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -2; floor.receiveShadow = true;
    scene.add(floor);

    const rnd = mulberry(5);
    const chamberLights = [], posts = [], leaves = [];
    const instanced = (geo, mat, list) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mx, i) => m.setMatrixAt(i, mx));
      scene.add(m);
    };
    const ringMat = steel.clone(); ringMat.side = THREE.DoubleSide;
    const glassMat = mats.get('glass').clone(); glassMat.side = THREE.DoubleSide; glassMat.opacity = 0.22;
    const underLight = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.75, 0.9, 1).multiplyScalar(1.4) });
    for (let k = 0; k <= LEVELS; k++) {
      const y = k * LEVEL;
      if (k > 0) { // a strip of light under each balcony edge
        const under = new THREE.Mesh(new THREE.TorusGeometry(R_IN + 0.25, 0.04, 4, 128), underLight);
        under.rotation.x = Math.PI / 2; under.position.y = y - 0.62;
        scene.add(under);
      }
      const ring = new THREE.Mesh(scaleUV(new THREE.RingGeometry(R_IN, R_WALL, 96, 1), 6, 6), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = y;
      ring.receiveShadow = ring.castShadow = true;
      scene.add(ring);
      const edge = new THREE.Mesh(new THREE.CylinderGeometry(R_IN, R_IN, 0.6, 96, 1, true), dark);
      edge.position.y = y - 0.3; edge.castShadow = true;
      scene.add(edge);
      const rail = new THREE.Mesh(new THREE.TorusGeometry(R_IN + 0.1, 0.035, 6, 128), steel);
      rail.rotation.x = Math.PI / 2; rail.position.y = y + 1.05;
      scene.add(rail);
      for (let p = 0; p < 48; p++) {
        const a = (p / 48) * Math.PI * 2;
        posts.push(new THREE.Matrix4().makeTranslation(Math.cos(a) * (R_IN + 0.1), y + 0.52, Math.sin(a) * (R_IN + 0.1)));
      }
      // Chambers: open-fronted rooms in the wall, behind glass. Most are dead; some still glow.
      const n = k === 0 ? 0 : 7; // the ground ring is where you stand
      for (let c = 0; c < n; c++) {
        const a = ((c + rnd() * 0.5) / n) * Math.PI * 2 + k * 0.7;
        const lit = rnd() < 0.55, hue = rnd() < 0.8 ? new THREE.Color(0.7, 0.92, 1) : new THREE.Color(1, 0.78, 0.5);
        // A glass room standing on the balcony against the wall: concrete slabs and back, glass on three sides.
        const room = new THREE.Group();
        room.position.set(Math.cos(a) * (R_WALL - 1.7), y, Math.sin(a) * (R_WALL - 1.7));
        room.lookAt(0, y, 0);
        const slab = (w, h, d, px, py, pz) => { const m = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(w, h, d), w / 3, Math.max(h, d) / 3), concrete); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; room.add(m); };
        slab(4.8, 0.3, 3.6, 0, 0.15, 0);
        slab(4.8, 0.4, 3.6, 0, 3.6, 0);
        slab(4.8, 3.4, 0.3, 0, 1.85, -1.65);
        for (const [x, z] of [[-2.35, 1.75], [2.35, 1.75]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.3, 0.12), steel); p.position.set(x, 1.95, z); room.add(p); }
        for (const [w, rx, px, pz] of [[4.6, 0, 0, 1.75], [3.4, Math.PI / 2, -2.35, 0.05], [3.4, Math.PI / 2, 2.35, 0.05]]) {
          const g = new THREE.Mesh(new THREE.PlaneGeometry(w, 3.3), glassMat);
          g.rotation.y = rx; g.position.set(px, 1.95, pz);
          room.add(g);
        }
        if (lit) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.05, 0.3), new THREE.MeshBasicMaterial({ color: hue.clone().multiplyScalar(5) }));
          strip.position.set(0, 3.37, 0);
          room.add(strip);
          for (let d = 0; d < 2; d++) { // desks and screens: someone worked here
            const desk = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 0.7), steel);
            desk.position.set(-1 + d * 2, 0.7, -1);
            room.add(desk);
            const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshBasicMaterial({ color: hue.clone().multiplyScalar(rnd() * 1.2 + 0.4) }));
            scr.position.set(-1 + d * 2, 1.45, -1.3);
            room.add(scr);
          }
          if (chamberLights.length < 7 && k < 7) chamberLights.push({ room, hue });
        }
        scene.add(room);
      }
    }
    for (const { room, hue } of chamberLights) {
      const l = new THREE.PointLight(hue, 25, 14, 1.8);
      l.position.set(0, 2.6, 0.6);
      room.add(l);
    }

    // The relic: a lit wireframe cube floating in one chamber, as on the poster.
    const cube = (this.cube = new THREE.Group());
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.1, 1.1, 1.1)), new THREE.LineBasicMaterial({ color: new THREE.Color(0.8, 0.95, 1).multiplyScalar(6) }));
    cube.add(edges);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 0.85, 1).multiplyScalar(2), wireframe: true }));
    cube.add(inner);
    cube.position.set(Math.cos(0.4) * 11.5, LEVEL * 2 + 2, Math.sin(0.4) * 11.5);
    scene.add(cube);
    const cubeLight = new THREE.PointLight(0x9fe0ff, 40, 12, 1.8);
    cube.add(cubeLight);

    // The lift: four steel beams up the middle, and its platform.
    for (const [x, z] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) {
      const beam = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(0.35, TOP, 0.35), 0.3, TOP / 2), steel);
      beam.position.set(x, TOP / 2 - 2, z); beam.castShadow = true;
      scene.add(beam);
    }
    this.lift = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(3.8, 0.3, 3.8), 2, 2), mats.get('grille'));
    this.lift.castShadow = this.lift.receiveShadow = true;
    scene.add(this.lift);
    for (const [k, a] of [[3, 0.3], [5, 1.9], [8, 3.6]]) { // catwalks across the void
      const bridge = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(R_IN * 2, 0.25, 1.6), 8, 1), steel);
      bridge.position.y = k * LEVEL; bridge.rotation.y = a; bridge.castShadow = true;
      scene.add(bridge);
    }

    // Vines, hanging from the rings into the void.
    const vineMat = new THREE.MeshStandardMaterial({ color: 0x1d2a14, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d4a1c, roughness: 0.8, side: THREE.DoubleSide });
    const leaf = new THREE.PlaneGeometry(0.22, 0.14);
    for (let i = 0; i < 70; i++) {
      const k = 1 + Math.floor(rnd() * LEVELS), a = rnd() * Math.PI * 2, r = R_IN + 0.2 + rnd() * 5, len = 2 + rnd() * 9;
      const x = Math.cos(a) * r, z = Math.sin(a) * r, y = k * LEVEL;
      const pts = []; for (let s = 0; s <= 6; s++) pts.push(new THREE.Vector3(x + Math.sin(s + i) * 0.25 * (s / 6), y - (len * s) / 6, z + Math.cos(s * 1.3 + i) * 0.25 * (s / 6)));
      const curve = new THREE.CatmullRomCurve3(pts);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.03, 4), vineMat));
      for (let l = 0; l < len * 4; l++) {
        const p = curve.getPoint(rnd());
        leaves.push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)), new THREE.Vector3(1, 1, 1)));
      }
    }
    instanced(leaf, leafMat, leaves);
    instanced(new THREE.BoxGeometry(0.05, 1.05, 0.05), steel, posts);

    // The oculus: ruins at the rim, the ash-gold sky beyond, and the light falling all the way down.
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rnd() * 0.2, r = R_WALL + 6 + rnd() * 40, h = 10 + rnd() * 50;
      const t = new THREE.Mesh(new THREE.BoxGeometry(5 + rnd() * 8, h, 5 + rnd() * 8), new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 1 }));
      t.position.set(Math.cos(a) * r, TOP - 2 + h / 2, Math.sin(a) * r);
      t.rotation.set(0, rnd() * 3, (rnd() - 0.5) * 0.15);
      scene.add(t);
    }
    const lip = new THREE.Mesh(new THREE.RingGeometry(R_WALL, R_WALL + 60, 64), new THREE.MeshStandardMaterial({ color: 0x14100d, roughness: 1, side: THREE.DoubleSide }));
    lip.rotation.x = -Math.PI / 2; lip.position.y = TOP - 2;
    scene.add(lip);
    this.sky = skyDome(900, { sunDir: [0.35, 0.8, -0.45], top: [0.42, 0.3, 0.2], mid: [1.0, 0.6, 0.3], brightness: 0.95 });
    this.sky.position.y = TOP;
    this.sky.material.fog = false;
    scene.add(this.sky);
    const sun = new THREE.DirectionalLight(0xffc98a, 2.2);
    sun.position.set(18, TOP + 120, -24);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 10, far: 400 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
    scene.add(sun, sun.target);
    const shaftBeam = new THREE.Mesh(new THREE.CylinderGeometry(R_WALL * 0.6, R_WALL * 0.35, TOP, 48, 1, true), new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color(1, 0.74, 0.42) }, top: { value: TOP } },
      vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = position.y; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 c; uniform float top; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float h = clamp(vY/top + .5, 0., 1.); float rim = pow(abs(dot(vN,vV)), 2.); gl_FragColor = vec4(c * rim * pow(h, 3.) * .07, 1.); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    shaftBeam.position.set(2, TOP / 2 - 2, -2);
    shaftBeam.rotation.z = 0.06;
    scene.add(shaftBeam);

    // Dust in the light.
    const N = 1600, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const a = rnd() * 6.28, r = Math.sqrt(rnd()) * R_WALL; pos.set([Math.cos(a) * r, rnd() * TOP, Math.sin(a) * r], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffd9a8, size: 0.06, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    scene.add(this.dust);

    this.mode = 'title';
    this.t = 0;
  }

  title() { this.mode = 'title'; this.t = 0; }
  // Ride the lift from one level to another over `seconds`.
  ride(fromLevel, toLevel, seconds) { this.mode = 'ride'; this.t = 0; this.from = fromLevel; this.to = toLevel; this.seconds = seconds; }

  update(dt) {
    this.t += dt;
    const cam = this.R.camera, t = this.t;
    cam.far = 2000; cam.updateProjectionMatrix();
    this.sky.material.uniforms.time.value += dt;
    this.cube.rotation.set(t * 0.3, t * 0.45, 0);
    this.dust.rotation.y += dt * 0.01;
    if (this.mode === 'title') {
      // Standing on the lowest ring, looking up the shaft, as on the poster.
      const a = 2.2 + Math.sin(t * 0.05) * 0.15;
      cam.position.set(Math.cos(a) * 6.5, 1.75 + Math.sin(t * 0.3) * 0.02, Math.sin(a) * 6.5);
      cam.lookAt(Math.cos(a + Math.PI) * 11 + Math.sin(t * 0.07) * 1.5, 34, Math.sin(a + Math.PI) * 11);
      this.lift.position.y = LEVEL * 2;
    } else {
      const k = Math.min(1, t / this.seconds), e = k * k * (3 - 2 * k);
      const y = (this.from + (this.to - this.from) * e) * LEVEL;
      this.lift.position.y = y - 0.15;
      const yaw = t * 0.12 + this.from;
      cam.position.set(0, y + 1.65, 0);
      cam.rotation.order = 'YXZ';
      cam.rotation.set(0.12 + e * 0.6, yaw, 0);
    }
  }
}

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
