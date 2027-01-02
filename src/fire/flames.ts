import * as THREE from 'three';
import { world } from '../world/materials';
import type { Jet } from './brigade';
import type { Fire, Fires, Source } from './fires';
import { poolRadius } from './fires';

const MAX = 1500, STAINS = 90;
enum Kind { Flame, Smoke, Water, Ember }

interface Bit { kind: Kind; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; long: number; tone: number; alpha: number; seed: number; glow: number; depth: number }

/**
 * Flames, smoke, steam, sparks and water. Flames are as tall, and smoke as thick, as the power of
 * each fire asks for. Everything is drawn in one go, from the farthest to the nearest.
 */
export class Flames {
  readonly group = new THREE.Group();
  /** Less of everything on a slow machine. */
  density = 1;
  private bits: Bit[] = [];
  private mesh: THREE.Mesh;
  private place: THREE.InstancedBufferAttribute;
  private look: THREE.InstancedBufferAttribute;
  private more: THREE.InstancedBufferAttribute;
  private dir: THREE.InstancedBufferAttribute;
  private stains: THREE.InstancedMesh;
  private debt = new Map<string, number>();
  /** Carcasses that still smoke. */
  private embers: { x: number; y: number; z: number; r: number; left: number; wet: boolean }[] = [];
  private clock = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (n: string, k: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * k), k).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.place = make('aPlace', 4);
    this.look = make('aLook', 4);
    this.more = make('aMore', 4);
    this.dir = make('aDir', 3);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uTime: world.uTime, uSkyLow: world.uSkyLow, uSkyTop: world.uSkyTop, uNight: world.uNight, uLampMap: world.uLampMap, uLampArea: world.uLampArea },
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    // Petrol on the ground: dark and glossy
    this.stains = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.08, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), STAINS);
    this.stains.frustumCulled = false;
    this.stains.count = 0;
    this.group.add(this.stains, this.mesh);
  }

  private add(b: Partial<Bit> & { kind: Kind; x: number; y: number; z: number }): void {
    if (this.bits.length < MAX) this.bits.push({ vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0.5, grow: 0, long: 1, tone: 0.5, alpha: 1, seed: Math.random(), glow: 0, depth: 0, ...b });
  }

  /** So many per second, whatever the frame rate. */
  private count(key: string, rate: number, dt: number): number {
    const n = (this.debt.get(key) ?? Math.random()) + rate * dt * this.density, whole = Math.floor(n);
    this.debt.set(key, n - whole);
    return Math.min(40, whole);
  }

  private emit(s: Source, key: string, dt: number, far: number): void {
    const rnd = () => Math.random() - 0.5, jet = s.dark < 0.15 && s.power > 5000, big = Math.sqrt(s.power / 1000), less = far > 90 ? 0.45 : far > 45 ? 0.7 : 1;
    const life = 0.42 + Math.min(0.5, s.tall * 0.09), up = (s.tall / life) * 0.72, lean = 1.6 / life;
    for (let n = this.count(key + 'f', ((3.5 + 13 * big) / life) * less, dt); n > 0; n--) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * s.r, edge = r / (s.r + 0.01), size = (0.16 + 0.13 * s.tall + 0.25 * s.r) * (0.7 + 0.6 * Math.random());
      // Those at the edge are drawn in by the draught and stay lower.
      this.add({ kind: Kind.Flame, x: s.x + Math.cos(a) * r, y: s.y + size * 0.35 + Math.random() * 0.25, z: s.z + Math.sin(a) * r, vx: s.dx * lean - Math.cos(a) * edge * 0.5 + rnd() * 0.5, vy: up * (1 - 0.4 * edge) * (0.75 + 0.5 * Math.random()), vz: s.dz * lean - Math.sin(a) * edge * 0.5 + rnd() * 0.5, life: life * (0.7 + 0.6 * Math.random()), size, grow: -size * 0.35, long: jet ? 2.6 : 1.35 + 0.15 * s.tall, tone: jet ? 1 : 0.55 + 0.45 * Math.random(), alpha: 1 });
    }
    if (jet) return;
    const thick = (0.2 + 0.8 * s.dark), rise = 1.5 + 1.1 * s.power ** 0.2;
    for (let n = this.count(key + 's', (0.8 + 2.6 * big) * (0.45 + 0.55 * s.dark) * less, dt); n > 0; n--)
      this.add({ kind: Kind.Smoke, x: s.x + s.dx * 1.1 + rnd() * s.r, y: s.y + s.tall * (0.5 + 0.35 * Math.random()), z: s.z + s.dz * 1.1 + rnd() * s.r, vx: s.dx * 0.9 + rnd() * 0.6, vy: rise * (0.8 + 0.4 * Math.random()), vz: s.dz * 0.9 + rnd() * 0.6, life: 5 + 4 * Math.random(), size: 0.35 + s.r * 0.5 + s.tall * 0.16, grow: 0.34 + 0.16 * big, tone: 0.6 - 0.57 * s.dark, alpha: 0.34 + 0.42 * thick, glow: Math.min(1, 0.35 + big * 0.3) });
    for (let n = this.count(key + 'e', Math.min(9, big * 2.2) * less, dt); n > 0; n--)
      this.add({ kind: Kind.Ember, x: s.x + rnd() * s.r, y: s.y + s.tall * 0.3, z: s.z + rnd() * s.r, vx: s.dx * 1.2 + rnd() * 1.6, vy: up * 0.55 + Math.random() * 2, vz: s.dz * 1.2 + rnd() * 1.6, life: 0.8 + 1.8 * Math.random(), size: 0.018 + 0.018 * Math.random(), long: 2.2, alpha: 1 });
  }

  private steam(x: number, y: number, z: number, r: number, much: number, dt: number, key: string): void {
    const rnd = () => Math.random() - 0.5;
    for (let n = this.count(key, much, dt); n > 0; n--) this.add({ kind: Kind.Smoke, x: x + rnd() * r, y: y + Math.random() * 0.4, z: z + rnd() * r, vx: rnd() * 1.4, vy: 1.6 + Math.random() * 1.4, vz: rnd() * 1.4, life: 2 + 2.2 * Math.random(), size: 0.4 + 0.3 * Math.random(), grow: 0.75, tone: 0.9, alpha: 0.34 });
  }

  /** Something bursts: `force` from 0 to 1. */
  burst(x: number, y: number, z: number, force: number): void {
    const r = () => Math.random() - 0.5;
    for (let i = 0; i < 6 + force * 22; i++) this.add({ kind: Kind.Flame, x: x + r() * 0.6, y: y + Math.random() * 0.5, z: z + r() * 0.6, vx: r() * 6 * (0.4 + force), vy: 1 + Math.random() * 5 * (0.3 + force), vz: r() * 6 * (0.4 + force), life: 0.35 + Math.random() * 0.4, size: 0.35 + force * 0.7, grow: 0.6, long: 1.2, tone: 0.6 + 0.4 * Math.random() });
    for (let i = 0; i < 12; i++) this.add({ kind: Kind.Ember, x, y, z, vx: r() * 9, vy: 1 + Math.random() * 6, vz: r() * 9, life: 0.5 + Math.random(), size: 0.022, long: 2.5 });
  }

  ended(f: Fire): void {
    const o = f.fuel.at();
    this.embers.push({ x: o.x, y: o.y + Math.min(1.1, f.fuel.high * 0.5), z: o.z, r: f.fuel.r * 1.4, left: f.out === 'burnt' ? 45 : 22, wet: f.out !== 'burnt' });
  }

  private spray(j: Jet, k: number, dt: number): void {
    const d = Math.hypot(j.tx - j.x, j.tz - j.z), t = Math.max(0.12, d / 21), g = 9.8, rnd = () => Math.random() - 0.5;
    const vx = (j.tx - j.x) / t, vz = (j.tz - j.z) / t, vy = (j.ty - j.y) / t + (g * t) / 2;
    for (let n = this.count(`w${k}`, 190, dt); n > 0; n--) {
      const late = Math.random() * dt, wide = 0.7;
      this.add({ kind: Kind.Water, x: j.x + vx * late, y: j.y + vy * late, z: j.z + vz * late, vx: vx + rnd() * wide, vy: vy + rnd() * wide, vz: vz + rnd() * wide, life: t * (0.92 + 0.14 * Math.random()), size: 0.05, grow: 0.17, long: 6.5, alpha: 0.62 });
    }
    // Spray where it hits
    for (let n = this.count(`h${k}`, 34, dt); n > 0; n--) this.add({ kind: Kind.Water, x: j.tx + rnd() * 0.7, y: j.ty + rnd() * 0.4, z: j.tz + rnd() * 0.7, vx: rnd() * 4 - vx * 0.08, vy: 1 + Math.random() * 2, vz: rnd() * 4 - vz * 0.08, life: 0.35 + Math.random() * 0.3, size: 0.06, grow: 0.5, long: 1.4, alpha: 0.28 });
  }

  update(dt: number, fires: Fires, jets: readonly Jet[], camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], { wind } = fires;
    this.clock += dt;
    if (dt > 0) {
      fires.sources.forEach((s, i) => { const far = Math.hypot(s.x - cx, s.z - cz); if (far < 260) this.emit(s, s.fire ? `a${i}` : `p${i}`, dt, far); });
      for (const f of fires.list) if (f.steam > 0) { const o = f.fuel.at(); this.steam(o.x, o.y + f.fuel.high * 0.6, o.z, f.fuel.vehicle ? f.fuel.vehicle.spec.length * 0.6 : f.fuel.r * 1.5, Math.min(16, 5 + f.steam * 2), dt, 'steam'); }
      this.embers = this.embers.filter((o) => (o.left -= dt) > 0);
      this.embers.forEach((o, i) => { if (Math.hypot(o.x - cx, o.z - cz) < 140) this.steam(o.x, o.y, o.z, o.r, Math.min(1.5, o.left * 0.12), dt, `o${i}`); });
      jets.forEach((j, k) => this.spray(j, k, dt));
      const slow = Math.exp(-dt * 0.55), drift = Math.min(1, dt * 0.9);
      let n = 0;
      for (const b of this.bits) {
        b.age += dt;
        if (b.age >= b.life) continue;
        if (b.kind === Kind.Smoke) { b.vy = 0.9 + (b.vy - 0.9) * slow; b.vx += (wind.x * 0.75 - b.vx) * drift; b.vz += (wind.z * 0.75 - b.vz) * drift; }
        else if (b.kind === Kind.Water) b.vy -= 9.8 * dt;
        else if (b.kind === Kind.Ember) { b.vy -= 1.5 * dt; b.vx += Math.sin(this.clock * 7 + b.seed * 40) * dt * 6; b.vz += Math.cos(this.clock * 6 + b.seed * 50) * dt * 6; }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.size = Math.max(0.01, b.size + b.grow * dt);
        if (b.y < 0.02 && b.kind !== Kind.Flame) { if (b.kind === Kind.Smoke) b.y = 0.02; else continue; }
        this.bits[n++] = b;
      }
      this.bits.length = n;
    }
    for (const b of this.bits) b.depth = (b.x - cx) * -e[8] + (b.y - cy) * -e[9] + (b.z - cz) * -e[10] - (b.kind === Kind.Flame ? 0.3 : 0);
    this.bits.sort((a, b) => b.depth - a.depth);
    this.bits.forEach((b, i) => {
      this.place.setXYZW(i, b.x, b.y, b.z, b.size);
      this.look.setXYZW(i, b.kind, b.age / b.life, b.seed, b.long);
      this.more.setXYZW(i, b.tone, b.alpha, b.glow, 0);
      this.dir.setXYZ(i, b.vx, b.vy, b.vz);
    });
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.bits.length;
    this.mesh.visible = this.bits.length > 0;
    for (const a of [this.place, this.look, this.more, this.dir]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.bits.length * a.itemSize); a.needsUpdate = this.bits.length > 0; }
    this.puddles(fires);
    this.light(fires, cx, cz);
  }

  private puddles(fires: Fires): void {
    const m = new THREE.Matrix4();
    let n = 0;
    for (const p of fires.pools) if (!p.lit && n < STAINS) { const r = poolRadius(p.litres); this.stains.setMatrixAt(n++, m.makeScale(r * (0.9 + 0.2 * Math.sin(p.x * 9)), 1, r).setPosition(p.x, p.y + 0.012, p.z)); }
    this.stains.count = n;
    this.stains.visible = n > 0;
    if (n) this.stains.instanceMatrix.needsUpdate = true;
  }

  /** The four strongest blazes light what is around them. */
  private light(fires: Fires, cx: number, cz: number): void {
    const groups: { x: number; y: number; z: number; p: number }[] = [];
    for (const s of fires.sources) {
      const g = groups.find((o) => Math.hypot(o.x - s.x, o.z - s.z) < 4);
      if (g) { const k = s.power / (g.p + s.power); g.x += (s.x - g.x) * k; g.z += (s.z - g.z) * k; g.y += (s.y + s.tall * 0.45 - g.y) * k; g.p += s.power; } else groups.push({ x: s.x, y: s.y + s.tall * 0.45, z: s.z, p: s.power });
    }
    groups.sort((a, b) => b.p / (900 + (b.x - cx) ** 2 + (b.z - cz) ** 2) - a.p / (900 + (a.x - cx) ** 2 + (a.z - cz) ** 2));
    world.uFire.value.forEach((v, i) => {
      const g = groups[i], t = this.clock;
      if (!g) { v.set(0, 0, 0, 0); return; }
      const flicker = 0.84 + 0.1 * Math.sin(t * 11 + i * 2) * Math.sin(t * 6.3) + 0.08 * Math.sin(t * 23.7 + i);
      v.set(g.x + 0.25 * Math.sin(t * 7.1), g.y + 0.2 * Math.sin(t * 9.3), g.z + 0.25 * Math.cos(t * 6.7), 7.5 * (g.p / 1000) ** 0.8 * flicker);
    });
  }
}

const VERTEX = /* glsl */ `
  attribute vec4 aPlace, aLook, aMore; attribute vec3 aDir;
  varying vec2 vUv; varying vec4 vLook, vMore; varying float vNear; varying vec3 vAt;
  void main() {
    vUv = position.xy; vLook = aLook; vMore = aMore; vAt = aPlace.xyz;
    vec4 c = viewMatrix * vec4(aPlace.xyz, 1.0);
    vec2 s = vec2(aPlace.w), axis = vec2(0.0, 1.0);
    if (aLook.x != 1.0) {
      // Stretched along the way it goes, as seen on the screen
      vec2 d = (viewMatrix * vec4(aDir, 0.0)).xy; float l = length(d), all = length(aDir) + 1e-4;
      if (l > 1e-3) axis = d / l;
      s.y *= mix(1.0, aLook.w, clamp(l / all * 1.3, 0.0, 1.0));
    } else { float a = aLook.z * 40.0 + aLook.y * (aLook.z - 0.5) * 2.5; axis = vec2(sin(a), cos(a)); }
    c.xy += vec2(axis.y, -axis.x) * position.x * s.x + axis * position.y * s.y;
    vNear = -c.z;
    gl_Position = projectionMatrix * c;
  }`;

const FRAGMENT = /* glsl */ `
  varying vec2 vUv; varying vec4 vLook, vMore; varying float vNear; varying vec3 vAt;
  uniform float uTime, uNight; uniform vec3 uSkyLow, uSkyTop, uLampArea; uniform sampler2D uLampMap;
  float h(vec2 p) { vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + 1.), f.x), f.y); }
  float fbm(vec2 p) { return noise(p) * .55 + noise(p * 2.1 + 7.3) * .29 + noise(p * 4.3 + 3.1) * .16; }
  void main() {
    vec2 q = vUv; float age = vLook.y, seed = vLook.z * 91.7; vec4 c;
    if (vLook.x < .5) {
      // A tongue: wide at the foot, torn at the tip, white-yellow where it is thick
      float t = uTime * 1.7 + seed;
      q.x += (noise(vec2(q.y * 1.7 - t * 1.6, seed)) - .5) * .7 * (q.y * .5 + .6);
      float w = mix(.95, .3, smoothstep(-.5, 1., q.y)), d = length(vec2(q.x / w, q.y * (q.y > 0. ? .96 : 1.25)));
      float n = fbm(vec2(q.x * 2.1 + seed, q.y * 1.25 - t * 1.5)), m = 1. - smoothstep(.1, 1., d + (n - .46) * 1.5 + age * .45);
      m *= smoothstep(0., .12, age) * (1. - smoothstep(.55, 1., age));
      if (m < .01) discard;
      float heat = m * (1.15 - age * .7) * (.7 + .5 * vMore.x);
      vec3 col = mix(vec3(.9, .09, .008), vec3(2.6, .62, .06), smoothstep(.06, .38, heat));
      col = mix(col, vec3(4.4, 2.1, .5), smoothstep(.38, .85, heat));
      c = vec4(col * m * .8, m * .66);
    } else if (vLook.x < 1.5) {
      float n = fbm(q * 1.5 + seed + vec2(0., age * 1.2)), d = length(q), m = 1. - smoothstep(.05, 1., d + (n - .45) * 1.25);
      m *= smoothstep(0., .08, age) * pow(1. - age, .8) * vMore.y * smoothstep(.4, 3., vNear);
      if (m < .004) discard;
      vec3 lamp = texture2D(uLampMap, (vAt.xz - uLampArea.xy) / uLampArea.z + .5).rgb;
      vec3 light = mix(uSkyLow, uSkyTop, .5) * (.75 + .45 * (n + q.y * .0)) + lamp * lamp * uNight * .5 * exp(-max(0., vAt.y - 7.) * .2);
      vec3 col = light * vMore.x + vec3(1.1, .3, .05) * vMore.z * exp(-age * 26.) * (.2 + n);
      c = vec4(col * m, m);
    } else if (vLook.x < 2.5) {
      float d = length(q), n = noise(q * vec2(3., 1.5) + seed), m = (1. - smoothstep(.2, 1., d + (n - .5) * .7)) * vMore.y * (1. - smoothstep(.7, 1., age) * .6) * smoothstep(.3, 1.5, vNear);
      if (m < .01) discard;
      vec3 col = mix(uSkyLow, vec3(1.), .25) * mix(.95, .3, uNight) + .05;
      c = vec4(col * m, m);
    } else {
      float m = 1. - smoothstep(.3, 1., length(q));
      if (m < .02) discard;
      c = vec4(mix(vec3(3.2, .8, .08), vec3(1.6, .2, .02), age) * m * (1. - age * age), 0.);
    }
    gl_FragColor = c;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
