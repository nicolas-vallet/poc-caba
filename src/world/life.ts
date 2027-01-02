import * as THREE from 'three';
import type { Walker } from '../player/people';
import { along, type StreetGraph } from '../vehicles/graph';
import type { Vehicle } from '../vehicles/fleet';
import { MeshBuilder } from './geometry';
import { materials, world } from './materials';

/** What the animals and the leaves need to know of the city. */
export interface Ground {
  height: (x: number, z: number) => number;
  push: (x: number, z: number, r: number) => [number, number] | null;
  clear: (ax: number, az: number, bx: number, bz: number) => boolean;
  /** Street trees standing within r metres. */
  trees: (x: number, z: number, r: number) => { x: number; z: number }[];
}
interface Mover { x: number; z: number; speed: number }

const BIRDS = 110, LEAVES = 260, DOGS = 44;
const up = new THREE.Vector3(0, 1, 0);
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Triangles with the part of the body they belong to. */
class Body extends MeshBuilder {
  readonly limb: number[] = [];
  part(kind: number, side: number, x: number, y: number): this {
    while (this.limb.length < this.size * 4) this.limb.push(kind, side, x, y);
    return this;
  }
  done(max: number): { geometry: THREE.BufferGeometry; live: THREE.InstancedBufferAttribute } {
    const geometry = this.build(), live = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    for (const k of ['uv', 'aSurf']) geometry.deleteAttribute(k);
    geometry.setAttribute('aLimb', new THREE.Float32BufferAttribute(this.limb, 4));
    geometry.setAttribute('aLive', live);
    return { geometry, live };
  }
  /** Solid of revolution lying along x: profile of [x, y of its axis, radius]. */
  barrel(profile: [number, number, number][], sides: number, hex: number, z = 0, flat = 1): this {
    for (let k = 1; k < profile.length; k++) {
      const [x0, y0, r0] = profile[k - 1], [x1, y1, r1] = profile[k];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * 6.2832, b = ((i + 1) / sides) * 6.2832;
        const at = (x: number, y: number, r: number, t: number): [number, number, number] => [x, y + Math.cos(t) * r, z + Math.sin(t) * r * flat];
        // Smooth enough: normals point away from the axis.
        for (const [x, y, r, t] of [[x0, y0, r0, a], [x0, y0, r0, b], [x1, y1, r1, b], [x0, y0, r0, a], [x1, y1, r1, b], [x1, y1, r1, a]]) { this.pos.push(...at(x, y, r, t)); this.nor.push(0, Math.cos(t), Math.sin(t)); this.uv.push(0, 0); }
        this.tint(hex, 6);
      }
    }
    return this;
  }
}

/** A pigeon that faces +x, feet at y = 0. */
function pigeon(): Body {
  const b = new Body();
  b.barrel([[-0.13, 0.1, 0.015], [-0.06, 0.11, 0.05], [0.03, 0.12, 0.062], [0.09, 0.15, 0.035]], 7, 0xffffff).part(0, 0, 0, 0);
  b.quad([[-0.12, 0.105, -0.03], [-0.24, 0.085, -0.045], [-0.24, 0.085, 0.045], [-0.12, 0.105, 0.03]], 0x5a5f68);
  b.part(0, 0, 0, 0);
  b.barrel([[0.07, 0.14, 0.036], [0.11, 0.2, 0.027], [0.125, 0.225, 0.03], [0.155, 0.225, 0.012]], 6, 0x6d8f84).box(0, 0, 0, 0.17, 0.215, 0, 0.035, 0.012, 0.012, 0x2b2b2b).part(4, 0, 0.06, 0.13);
  for (const s of [-1, 1]) {
    b.quad([[0.07, 0.15, s * 0.04], [0.05, 0.15, s * 0.2], [-0.07, 0.15, s * 0.2], [-0.09, 0.15, s * 0.04]], 0xe2e5e8);
    b.quad([[0.05, 0.15, s * 0.2], [-0.02, 0.15, s * 0.36], [-0.07, 0.15, s * 0.34], [-0.07, 0.15, s * 0.2]], 0x70757e);
    b.part(1, s, 0, 0.15);
    b.box(0, 0, 0, 0, 0, s * 0.022, 0.01, 0.07, 0.01, 0xc8605a).part(2, s > 0 ? 1 : 0, 0, 0.07);
  }
  return b;
}

/** A dog of middling size that faces +x, 55 cm high. */
function dog(): Body {
  const b = new Body(), W = 0xffffff;
  b.barrel([[-0.33, 0.42, 0.03], [-0.28, 0.42, 0.1], [-0.08, 0.41, 0.105], [0.14, 0.41, 0.13], [0.25, 0.44, 0.09], [0.29, 0.46, 0.03]], 8, W, 0, 0.82).part(0, 0, 0, 0);
  b.barrel([[0.2, 0.44, 0.085], [0.3, 0.58, 0.06]], 7, W).barrel([[0.26, 0.6, 0.04], [0.31, 0.62, 0.078], [0.38, 0.61, 0.062], [0.42, 0.585, 0.036], [0.49, 0.575, 0.03], [0.5, 0.575, 0.001]], 7, W);
  b.box(0, 0, 0, 0.5, 0.575, 0, 0.02, 0.022, 0.028, 0x141414);
  for (const s of [-1, 1]) { b.box(0, 0, 0, 0.3, 0.6, s * 0.07, 0.05, 0.1, 0.018, 0xa8a8a8); b.box(0, 0, 0, 0.405, 0.628, s * 0.04, 0.012, 0.014, 0.014, 0x101010); }
  b.box(0, 0, 0, 0.245, 0.5, 0, 0.03, 0.1, 0.15, 0xb5161b).part(4, 0, 0.2, 0.44);
  for (const s of [-1, 1]) for (const x of [-0.24, 0.17]) b.box(0, 0, 0, x, 0.03, s * 0.065, 0.05, 0.36, 0.045, W).box(0, 0, 0, x + 0.015, 0, s * 0.065, 0.08, 0.035, 0.05, 0xd8d8d8).part(2, (s > 0 ? 1 : 0) + (x > 0 ? 1 : 0), x, 0.38);
  b.barrel([[-0.3, 0.46, 0.028], [-0.42, 0.56, 0.022], [-0.5, 0.66, 0.008]], 5, W).part(3, 0, -0.3, 0.46);
  return b;
}

type Mood = 'walk' | 'fly' | 'gone';
interface Bird { x: number; y: number; z: number; a: number; tx: number; tz: number; wait: number; phase: number; peck: number; tint: number; size: number; t: number; late: number; from: [number, number, number]; to: [number, number, number]; top: number; time: number; bend: number }
interface Flock { x: number; z: number; mood: Mood; birds: Bird[]; calm: number }
interface Dog { x: number; z: number; a: number; speed: number; phase: number; ahead: number; side: number; size: number; tint: number }
interface Leaf { x: number; y: number; z: number; vx: number; vy: number; vz: number; a: number; roll: number; spin: number; floor: number; size: number; heavy: number; look: number }

const COATS = [0x8a5a34, 0x2b2622, 0xe6dccb, 0xb98a5a, 0x5b4a3e, 0xf1efe9, 0xa8794a, 0x6e6a66];
const PLUMES = [0x8d95a0, 0x7a828e, 0x9aa2ac, 0x6a6f79, 0xa9a29a, 0xd8dadd, 0x56504e];
const FALLEN = [0xb8923c, 0x9a7a30, 0x8a8f3c, 0xa8642e, 0x7f8f3a, 0xc2a24a];

/** Pigeons, dogs on their leads, and leaves and papers in the wind. Nothing here is real data. */
export class Life {
  readonly group = new THREE.Group();
  /** 0 … 1: how many of them, for the slower machines. */
  density = 1;
  readonly flocks: Flock[] = [];
  readonly leaves: Leaf[] = [];
  private dogs = new Map<Walker, Dog[]>();
  private met = new WeakSet<Walker>();
  private birdMesh: THREE.InstancedMesh; private birdLive: THREE.InstancedBufferAttribute;
  private dogMesh: THREE.InstancedMesh; private dogLive: THREE.InstancedBufferAttribute;
  private leads: THREE.InstancedMesh;
  private leafMesh: THREE.InstancedMesh;
  private tick = 0;
  private sown = { x: 1e9, z: 1e9 };

  constructor(private graph: StreetGraph, private ground: Ground, private random: () => number = Math.random) {
    const make = (b: Body, max: number): [THREE.InstancedMesh, THREE.InstancedBufferAttribute] => {
      const { geometry, live } = b.done(max), m = new THREE.InstancedMesh(geometry, materials.animals, max);
      return [this.ready(m), live];
    };
    [this.birdMesh, this.birdLive] = make(pigeon(), BIRDS);
    [this.dogMesh, this.dogLive] = make(dog(), DOGS);
    this.leads = this.ready(new THREE.InstancedMesh(new MeshBuilder().mat(0.7).box(0, 0, 0, 0, -0.5, 0, 1, 1, 1, 0x8a1c1c).build(), materials.solid, DOGS));
    this.leads.castShadow = false;
    // A leaf is folded along its middle, and seen from above and below.
    const l = new MeshBuilder().mat(0.9), w = 0.34;
    for (const s of [-1, 1]) { const q: [number, number, number][] = [[-0.5, 0, 0], [0.05, 0.12, s * w], [0.5, 0, 0], [0.5, 0, 0]]; l.quad(q, 0xffffff); l.quad([...q].reverse(), 0xffffff); }
    this.leafMesh = this.ready(new THREE.InstancedMesh(l.build(), materials.solid, LEAVES));
    this.leafMesh.castShadow = false;
  }

  private ready(m: THREE.InstancedMesh): THREE.InstancedMesh {
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    m.count = 0;
    this.group.add(m);
    return m;
  }

  get birds(): number { return this.flocks.reduce((n, f) => n + f.birds.length, 0); }
  get walked(): number { return [...this.dogs.values()].reduce((n, l) => n + l.length, 0); }

  update(dt: number, x: number, z: number, walkers: Walker[], player: Mover | null, vehicles: readonly Vehicle[]): void {
    this.tick++;
    const quick = vehicles.filter((v) => Math.hypot(v.vx, v.vz) > 2.5);
    this.fly(dt, x, z, player, quick);
    this.walk(dt, x, z, walkers, player, quick);
    this.blow(dt, x, z, quick);
  }

  // ---------------------------------------------------------------- pigeons
  /** A spot on a pavement, away from walls and furniture. */
  private spot(x: number, z: number, near: number, far: number): { x: number; z: number } | null {
    const { edges } = this.graph;
    for (let n = 0; n < 40; n++) {
      const e = edges[Math.floor(this.random() * edges.length)];
      if (e.length < 24) continue;
      const p = along(e.pts, 9 + this.random() * (e.length - 18), (this.random() < 0.5 ? 1 : -1) * (e.road.width / 2 + 1.7)), d = Math.hypot(p.x - x, p.z - z);
      if (d > near && d < far && !this.ground.push(p.x, p.z, 0.5)) return p;
    }
    return null;
  }

  private settle(x: number, z: number, near: number): void {
    const p = this.spot(x, z, near, 75);
    if (!p) return;
    const birds = Array.from({ length: 5 + Math.floor(this.random() * 9) }, (): Bird => {
      const a = this.random() * 6.3, r = Math.sqrt(this.random()) * 1.9;
      return { x: p.x + Math.cos(a) * r, y: 0, z: p.z + Math.sin(a) * r, a: this.random() * 6.3, tx: p.x, tz: p.z, wait: this.random() * 3, phase: this.random() * 6, peck: 0, tint: PLUMES[Math.floor(this.random() * PLUMES.length)], size: 0.95 + this.random() * 0.2, t: 0, late: 0, from: [0, 0, 0], to: [0, 0, 0], top: 0, time: 1, bend: 0 };
    });
    for (const b of birds) { const o = this.ground.push(b.x, b.z, 0.12); if (o) { b.x = p.x; b.z = p.z; } b.y = this.ground.height(b.x, b.z); }
    this.flocks.push({ x: p.x, z: p.z, mood: 'walk', birds, calm: 0 });
  }

  /** A whole flock takes off, for another pavement in sight or for good. */
  scare(f: Flock): void {
    if (f.mood !== 'walk') return;
    let to: { x: number; z: number } | null = null;
    for (let n = 0; n < 4 && !to; n++) { const p = this.spot(f.x, f.z, 14, 55); if (p && this.ground.clear(f.x, f.z, p.x, p.z)) to = p; }
    f.mood = to ? 'fly' : 'gone';
    const away = this.random() * 6.3, bend = (this.random() - 0.5) * 4;
    for (const b of f.birds) {
      const u = (this.random() - 0.5) * 3, v = (this.random() - 0.5) * 3, end = to ?? { x: f.x + Math.cos(away) * 60, z: f.z + Math.sin(away) * 60 };
      Object.assign(b, { t: 0, late: this.random() * 0.35, from: [b.x, b.y, b.z], to: [end.x + u, to ? this.ground.height(end.x + u, end.z + v) : 34 + this.random() * 6, end.z + v], top: to ? 7 + this.random() * 4 : 16, bend: bend + this.random() * 2 });
      b.time = Math.hypot(b.to[0] - b.x, b.to[2] - b.z) / 8 + 1.6;
    }
    if (to) { f.x = to.x; f.z = to.z; }
  }

  /** A loud noise within r metres. */
  noise(x: number, z: number, r: number): void { for (const f of this.flocks) if (Math.hypot(f.x - x, f.z - z) < r) this.scare(f); }

  private fly(dt: number, x: number, z: number, player: Mover | null, quick: readonly Vehicle[]): void {
    const night = world.uNight.value > 0.7, most = night ? 0 : Math.round(9 * this.density);
    for (let i = this.flocks.length - 1; i >= 0; i--) {
      const f = this.flocks[i];
      if (Math.hypot(f.x - x, f.z - z) > 110 || !f.birds.length) this.flocks.splice(i, 1);
      else if (night && this.random() < dt * 0.3) this.scare(f);
    }
    if (this.flocks.length < most && this.birds < BIRDS - 14) this.settle(x, z, this.flocks.length > most / 2 ? 30 : 9);
    let n = 0;
    for (const f of this.flocks) {
      if (f.mood === 'walk') {
        f.calm += dt;
        const alarm = (player && Math.hypot(player.x - f.x, player.z - f.z) < 2.6 + Math.min(4, Math.abs(player.speed) * 0.7))
          || quick.some((v) => { const d = Math.hypot(v.x - f.x, v.z - f.z); return d < 4.2 && Math.hypot(v.vx, v.vz) > 5 && f.calm > 1; });
        if (alarm) this.scare(f);
      }
      let busy = false;
      for (const b of f.birds) {
        let live: [number, number, number];
        if (f.mood === 'walk') {
          b.y = Math.max(b.y - dt, this.tick % 20 ? b.y : this.ground.height(b.x, b.z));
          b.wait -= dt;
          const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz), goes = b.wait < 0 && d > 0.06;
          if (goes) {
            b.a += turn(Math.atan2(dz, dx) - b.a) * Math.min(1, dt * 7);
            b.x += Math.cos(b.a) * 0.42 * dt; b.z += Math.sin(b.a) * 0.42 * dt;
            b.phase += dt * 17;
          } else if (b.wait < 0) {
            const a = this.random() * 6.3, r = Math.sqrt(this.random()) * 2, px = f.x + Math.cos(a) * r, pz = f.z + Math.sin(a) * r;
            if (!this.ground.push(px, pz, 0.12)) { b.tx = px; b.tz = pz; }
            b.wait = 0.5 + this.random() * 2.4;
            b.peck = this.random() < 0.75 ? 1 : 0;
          }
          live = [b.phase, goes ? 1 : 0, goes || !b.peck ? 0 : -Math.max(0, Math.sin(b.wait * 7))];
        } else {
          b.late -= dt;
          if (b.late <= 0) b.t = Math.min(1, b.t + dt / b.time);
          busy ||= b.t < 1;
          // Up first, then across, and down to the ground.
          const t = b.t, e = t * t * (3 - 2 * t), g = 1 - e, arc = Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.7))), w = Math.sin(Math.PI * e) * b.bend;
          const ux = b.to[0] - b.from[0], uz = b.to[2] - b.from[2], l = Math.hypot(ux, uz) || 1;
          const px = b.from[0] * g + b.to[0] * e - (uz / l) * w, pz = b.from[2] * g + b.to[2] * e + (ux / l) * w, py = b.from[1] * g + b.to[1] * e + arc * b.top;
          if (Math.hypot(px - b.x, pz - b.z) > 1e-3) b.a += turn(Math.atan2(pz - b.z, px - b.x) - b.a) * Math.min(1, dt * 9);
          // Glides when it comes down.
          b.phase += dt * (py < b.y ? 13 : 34);
          b.x = px; b.y = py; b.z = pz;
          live = [b.phase, 0, t <= 0 || t >= 1 ? 0 : 1];
        }
        if (n < BIRDS) this.place(this.birdMesh, this.birdLive, n++, b.x, b.y, b.z, b.a, b.size, b.tint, live);
      }
      if (f.mood !== 'walk' && !busy) {
        if (f.mood === 'gone') f.birds.length = 0;
        else { f.mood = 'walk'; f.calm = 0; for (const b of f.birds) { b.tx = b.x; b.tz = b.z; b.wait = this.random(); } }
      }
    }
    this.show(this.birdMesh, n, this.birdLive);
  }

  // ------------------------------------------------------------------- dogs
  private walk(dt: number, x: number, z: number, walkers: Walker[], player: Mover | null, quick: readonly Vehicle[]): void {
    const here = new Set(walkers);
    for (const w of this.dogs.keys()) if (!here.has(w)) this.dogs.delete(w);
    for (const w of walkers) {
      if (this.met.has(w)) continue;
      this.met.add(w);
      if (w.stays || w.task || w.flee > 0 || w.down > 0) continue;
      const r = this.random() / Math.max(0.3, this.density), pack = r < 0.02 && ![...this.dogs.values()].some((l) => l.length > 3), n = pack ? 5 + Math.floor(this.random() * 3) : r < 0.1 ? 1 : 0;
      if (!n || this.walked + n > DOGS) continue;
      // A walker of dogs takes up the pavement: near the kerb, and not too fast.
      if (pack) { w.pace = 1.05; w.out = Math.max(1.5, w.out - 0.2); w.rest = 0; }
      this.dogs.set(w, Array.from({ length: n }, (_, i): Dog => {
        const size = pack ? 0.7 + this.random() * 0.65 : 0.5 + this.random() * 0.75;
        return { x: w.x, z: w.z, a: w.heading, speed: 0, phase: this.random() * 6, ahead: pack ? 0.55 + 0.42 * (i >> 1) + 0.15 * this.random() : 0.45 + 0.3 * this.random(), side: pack ? (i % 2 ? 0.34 : -0.34) * (1 + 0.5 * this.random()) : 0.5, size, tint: COATS[Math.floor(this.random() * COATS.length)] };
      }));
    }
    let n = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), d_ = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
    for (const [w, list] of this.dogs) {
      const c = Math.cos(w.heading), h = Math.sin(w.heading), far = Math.hypot(w.x - x, w.z - z) > 90;
      for (const d of list) {
        // Each has its own place in front of who holds it, and wanders a little around it.
        const u = d.ahead + 0.14 * Math.sin(world.uTime.value * 0.7 + d.phase * 0.02 + d.size * 9), v = d.side + 0.12 * Math.sin(world.uTime.value * 0.53 + d.size * 20);
        const dx = w.x + c * u - h * v - d.x, dz = w.z + h * u + c * v - d.z, gap = Math.hypot(dx, dz);
        if (gap > 6) { d.x += dx; d.z += dz; }
        const want = gap < 0.12 && w.speed < 0.2 ? 0 : Math.min(7, Math.max(0, w.speed) * Math.min(1, gap * 4) + gap * 1.8);
        d.speed += (want - d.speed) * Math.min(1, dt * 7);
        if (d.speed > 0.1) d.a += turn(Math.atan2(dz, dx) - d.a) * Math.min(1, dt * 6);
        else d.a += turn(w.heading - d.a) * Math.min(1, dt * 1.5);
        d.x += Math.cos(d.a) * d.speed * dt; d.z += Math.sin(d.a) * d.speed * dt;
        if (!far) {
          for (const o of quick) {
            const ox = d.x - o.x, oz = d.z - o.z, l = Math.hypot(ox, oz), e = Math.hypot(o.vx, o.vz), f = (ox * o.vx + oz * o.vz) / e, side = (ox * -o.vz + oz * o.vx) / e;
            // Leaps out of the way
            if (l < 9 && f > -1 && Math.abs(side) < o.spec.width / 2 + 0.7) { const k = Math.sign(side || 1) * dt * 6; d.x += (-o.vz / e) * k; d.z += (o.vx / e) * k; }
          }
          if (player) { const ox = d.x - player.x, oz = d.z - player.z, l = Math.hypot(ox, oz); if (l < 0.5 && l > 1e-4) { d.x += (ox / l) * (0.5 - l); d.z += (oz / l) * (0.5 - l); } }
          const o = this.ground.push(d.x, d.z, 0.16 * d.size);
          if (o) { d.x += o[0]; d.z += o[1]; }
        }
        d.phase += (d.speed * dt * 9) / d.size;
        const y = this.ground.height(d.x, d.z);
        if (n >= DOGS) continue;
        this.place(this.dogMesh, this.dogLive, n, d.x, y, d.z, d.a, d.size, d.tint, [d.phase, Math.min(1, d.speed / 1.4), 0]);
        const hx = w.x + c * 0.16 - h * 0.24, hz = w.z + h * 0.16 + c * 0.24, hy = this.ground.height(w.x, w.z) + (w.down > 0 ? 0.3 : 0.88 * w.tall);
        d_.set(d.x + Math.cos(d.a) * 0.22 * d.size - hx, y + 0.55 * d.size - hy, d.z + Math.sin(d.a) * 0.22 * d.size - hz);
        const l = d_.length();
        m.compose(p.set(hx, hy, hz).addScaledVector(d_, 0.5), q.setFromUnitVectors(X, d_.divideScalar(l)), s.set(l, 0.014, 0.014));
        this.leads.setMatrixAt(n++, m);
      }
    }
    this.show(this.dogMesh, n, this.dogLive);
    this.show(this.leads, n);
  }

  // ----------------------------------------------------------------- leaves
  private sow(l: Leaf, x: number, z: number, near: number): void {
    const trees = this.random() < 0.5 ? this.ground.trees(x, z, 30) : [], t = trees[Math.floor(this.random() * trees.length)];
    l.vx = l.vy = l.vz = 0;
    for (let n = 0; n < 6; n++) {
      const a = this.random() * 6.3, r = t ? 1.8 * Math.sqrt(this.random()) : near + (34 - near) * Math.sqrt(this.random());
      l.x = (t?.x ?? x) + Math.cos(a) * r; l.z = (t?.z ?? z) + Math.sin(a) * r;
      if (!this.ground.push(l.x, l.z, 0.15)) break;
    }
    l.floor = this.ground.height(l.x, l.z) + 0.02;
    l.y = t && !(l.look === 1) ? 2.5 + this.random() * 3 : l.floor;
  }

  private blow(dt: number, x: number, z: number, quick: readonly Vehicle[]): void {
    const most = Math.round(LEAVES * this.density), wind = world.uWind.value, wet = world.uWet.value.x, time = world.uTime.value, moved = Math.hypot(x - this.sown.x, z - this.sown.z) > 80;
    this.sown = { x, z };
    while (this.leaves.length < most) {
      const paper = this.random() < 0.13;
      const l: Leaf = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, a: this.random() * 6.3, roll: 0, spin: 0, floor: 0, size: paper ? 0.19 + this.random() * 0.1 : 0.11 + this.random() * 0.1, heavy: 0.7 + this.random() * 0.8, look: paper ? 1 : 0 };
      this.sow(l, x, z, 2);
      this.leafMesh.setColorAt(this.leaves.length, new THREE.Color(paper ? 0xe9e6dc : FALLEN[Math.floor(this.random() * FALLEN.length)]));
      this.leaves.push(l);
      this.leafMesh.instanceColor!.needsUpdate = true;
    }
    this.leaves.length = Math.min(this.leaves.length, most);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    this.leaves.forEach((l, i) => {
      if (moved) this.sow(l, x, z, 2);
      else if (Math.hypot(l.x - x, l.z - z) > 38) this.sow(l, x, z, 24);
      const low = l.y <= l.floor + 0.01;
      // Gusts come along the street in waves, and now and then a whirl.
      const wave = Math.max(0, Math.sin(time * 0.6 - (l.x * wind.x + l.z * wind.y) * 0.02 + l.heavy) + 0.35 * Math.sin(time * 2.3 + l.x * 0.4)), gust = (wind.z * wave) / l.heavy;
      for (const v of quick) {
        const dx = l.x - v.x, dz = l.z - v.z;
        if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
        const k = Math.hypot(v.vx, v.vz), d = Math.hypot(dx, dz);
        if (k > 4 && d < v.spec.length / 2 + 0.9 && l.y < 1.6) { const f = (1 - wet * 0.8) * dt * 12; l.vx += (v.vx * 0.45 + dx * 0.9 - l.vx) * Math.min(1, f); l.vz += (v.vz * 0.45 + dz * 0.9 - l.vz) * Math.min(1, f); l.vy = Math.max(l.vy, (0.7 + this.random() * 1.6) * (1 - wet * 0.8)); l.spin = 9; }
      }
      if (!low || l.vy > 0) {
        const air = Math.min(1, dt * 2.2);
        l.vx += (wind.x * 0.55 + Math.sin(time * 2.1 + i) * 0.5 - l.vx) * air; l.vz += (wind.y * 0.55 + Math.cos(time * 1.7 + i * 2) * 0.5 - l.vz) * air;
        l.vy += (-0.75 * l.heavy - wet - l.vy) * Math.min(1, dt * 2.6);
        l.spin += (4 - l.spin) * air;
      } else if (gust > 2.6 && wet < 0.15) {
        // Slides and hops along the ground
        l.vx += (wind.x * 0.5 - l.vx) * Math.min(1, dt * 3); l.vz += (wind.y * 0.5 - l.vz) * Math.min(1, dt * 3);
        l.spin = 5;
        if (this.random() < dt * 1.6) l.vy = 0.5 + this.random() * 0.14 * wind.z;
      } else { const k = Math.exp(-dt * 7); l.vx *= k; l.vz *= k; l.spin *= k; }
      if (l.vx || l.vz || l.vy) {
        l.x += l.vx * dt; l.y += l.vy * dt; l.z += l.vz * dt;
        if ((this.tick + i) % 6 === 0 && Math.abs(l.vx) + Math.abs(l.vz) > 0.05) {
          const o = l.y < 2 ? this.ground.push(l.x, l.z, 0.1) : null;
          if (o) { l.x += o[0]; l.z += o[1]; l.vx *= -0.2; l.vz *= -0.2; }
          l.floor = this.ground.height(l.x, l.z) + 0.02;
        }
        if (l.y < l.floor) { l.y = l.floor; l.vy = 0; }
      }
      l.a += l.spin * dt * 0.6;
      l.roll = l.y > l.floor + 0.02 ? l.roll + l.spin * dt : l.roll * Math.exp(-dt * 8);
      m.compose(p.set(l.x, l.y, l.z), q.setFromEuler(e.set(Math.sin(l.roll) * 1.1, l.a, Math.sin(l.roll * 0.7) * 1.2)), s.setScalar(l.size));
      this.leafMesh.setMatrixAt(i, m);
    });
    this.show(this.leafMesh, this.leaves.length);
  }

  // ---------------------------------------------------------------- drawing
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color();
  private place(mesh: THREE.InstancedMesh, live: THREE.InstancedBufferAttribute, i: number, x: number, y: number, z: number, a: number, size: number, tint: number, l: [number, number, number]): void {
    mesh.setMatrixAt(i, this.m.compose(this.p.set(x, y, z), this.q.setFromAxisAngle(up, -a), this.s.setScalar(size)));
    mesh.setColorAt(i, this.c.setHex(tint));
    live.setXYZ(i, ...l);
  }
  private show(mesh: THREE.InstancedMesh, n: number, live?: THREE.InstancedBufferAttribute): void {
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (live) { live.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; }
  }
}
