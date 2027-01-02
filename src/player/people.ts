import * as THREE from 'three';
import type { Vehicle } from '../vehicles/fleet';
import { resolve, type Solid, touchCircle } from '../vehicles/physics';
import { along, type Edge, progress, type StreetGraph } from '../vehicles/graph';
import type { Obstacle } from '../vehicles/traffic';
import { materials } from '../world/materials';
import { disc, finish, STEEL, tube } from '../vehicles/shapes';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { crowdGeometry } from './body';

const FAR = 95, DROP = 125, FALL = 4.5;
const TOPS = [0xe8e6e0, 0x22262c, 0x7fa9cf, 0x8c2f2a, 0x2f4a6b, 0xc7b18a, 0x4c5a44, 0xd4a73a, 0x9a9da0, 0x5b3a58, 0x14345c, 0xb5695a];
const BOTTOMS = [0x1f2a40, 0x33435f, 0x15161a, 0x6a6152, 0x4a4d52, 0x8d7f67, 0x273022];
const SKINS = [0xd9a98a, 0xc8906c, 0xe3bb9f, 0xa8704e, 0xb98261, 0x84543a];
const HAIRS = [0x18110d, 0x2b1b12, 0x4a2f1c, 0x0c0a09, 0x7b5a36, 0x8b8985, 0x5d2a18];

/** Something to do at a place: hail a taxi, walk to its door. */
export interface Task { x: number; z: number; /** Which way to look once there. */ face: number; hail: boolean; there: boolean }

export interface Walker {
  x: number; z: number; heading: number; speed: number; pace: number; phase: number; tall: number;
  edge: Edge; s: number; side: number; out: number; rest: number; down: number; push: [number, number]; flee: number;
  tint: number[];
  task: Task | null;
  /** Somebody with a part to play: never leaves, and goes back to their place. */
  stays?: boolean;
  /** Colour of the umbrella, or -1 for those who forgot it, and how far it is open. */
  brolly: number; open: number;
}

const BROLLIES = [0x14161a, 0x14161a, 0x14161a, 0x1d2c4a, 0x7a1620, 0x2c4a36, 0xb8912c, 0x8f8f93];

/** An open umbrella in the right hand, for somebody who faces +x. */
function umbrella(): THREE.BufferGeometry {
  const top = 2.13, x = 0.14, z = 0.14, parts = [tube([0.24, 1.06, 0.22], [x, top, z], 0.009, 0x8a8d90, STEEL), disc(0.24, 1.08, 0.22, 0.02, 0.05, 0x1a1210)];
  for (const inside of [false, true]) {
    const g = new THREE.SphereGeometry(0.72, 8, 3, 0, Math.PI * 2, 0, 0.78).scale(1, 0.85, 1).translate(x, top - 0.6, z);
    if (inside) {
      const i = g.index!, n = g.attributes.normal;
      for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); }
      for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
    }
    parts.push(finish(g, 0xffffff, [0.5, 0, 0]));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** One kind of figure, drawn many times: the tints are in the order top, bottom, skin, hair. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private gait: THREE.InstancedBufferAttribute;
  private tints: THREE.InstancedBufferAttribute[];
  private c = new THREE.Color();

  constructor(long: boolean, skirt: boolean, max: number) {
    const g = crowdGeometry(long, skirt);
    this.gait = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aGait', this.gait);
    this.tints = ['aTop', 'aBottom', 'aSkin', 'aHair'].map((n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
      g.setAttribute(n, a);
      return a;
    });
    this.mesh = new THREE.InstancedMesh(g, materials.people, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  /** `gait` is explained in the shader of materials.people. */
  set(i: number, at: THREE.Matrix4, gait: [number, number, number, number], tint: number[]): void {
    this.mesh.setMatrixAt(i, at);
    this.gait.setXYZW(i, ...gait);
    this.tints.forEach((a, k) => { this.c.setHex(tint[k]); a.setXYZ(i, this.c.r, this.c.g, this.c.b); });
  }

  /** How many to draw, once they are all set. */
  show(count: number): void {
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = this.gait.needsUpdate = true;
    for (const a of this.tints) a.needsUpdate = true;
  }
}

/** Clothes, skin and hair of somebody, at random. */
export function dress(random: () => number): number[] {
  return [TOPS, BOTTOMS, SKINS, HAIRS].map((l) => l[Math.floor(random() * l.length)]);
}

/** Pedestrians on the pavements: one draw call for each of three figures, moved in the shader. */
export class People {
  readonly group = new THREE.Group();
  target = 110;
  /** 0 dry … 1 downpour: umbrellas open, the others hurry, and fewer go out. */
  rain = 0;
  /** Fires: everybody runs from within r metres, and some stop further away to look. */
  alarms: { x: number; z: number; r: number }[] = [];
  private brollies: THREE.InstancedMesh;
  /** Men, women in a skirt, and women in trousers: the last ones only come from the bicycles. */
  private walkers: Walker[][] = [[], [], []];
  private crowds: Crowd[];
  private started = false;
  private was = { x: 0, z: 0 };
  static readonly MAX = 90;

  constructor(private graph: StreetGraph, private random: () => number = Math.random) {
    this.crowds = [[false, false], [true, true], [true, false]].map(([long, skirt]) => new Crowd(long, skirt, People.MAX));
    for (const c of this.crowds) this.group.add(c.mesh);
    this.brollies = new THREE.InstancedMesh(umbrella(), materials.solid, People.MAX * 3);
    this.brollies.frustumCulled = false;
    this.brollies.castShadow = true;
    this.brollies.count = 0;
    this.group.add(this.brollies);
  }

  height: (x: number, z: number) => number = () => 0.15;
  /** How far to move a person who walks into a wall or a pole. */
  push: (x: number, z: number, r: number) => [number, number] | null = () => null;

  private spawn(kind: number, x: number, z: number): void {
    for (let n = 0; n < 30; n++) {
      const e = this.graph.edges[Math.floor(this.random() * this.graph.edges.length)];
      if (e.length < 30) continue;
      const side = this.random() < 0.5 ? 1 : -1, out = 1.45 + this.random() * 0.85, s = 10 + this.random() * (e.length - 20);
      // Starts near the kerb, where there is no wall yet.
      const p = along(e.pts, s, side * (e.road.width / 2 + 0.7)), d = Math.hypot(p.x - x, p.z - z);
      if (d > FAR || d < (this.started ? 55 : 5) || this.push(p.x, p.z, 0.28)) continue;
      const pick = (l: number[]) => l[Math.floor(this.random() * l.length)];
      const pace = 1.05 + this.random() * 0.6;
      this.walkers[kind].push({
        x: p.x, z: p.z, heading: p.angle, speed: pace, pace, phase: this.random() * 6, tall: (kind ? 0.93 : 1) + this.random() * 0.1 - 0.04,
        edge: e, s, side, out, rest: this.random() < 0.1 ? 20 + this.random() * 60 : 0, down: 0, push: [0, 0], flee: 0,
        tint: dress(this.random),
        task: null,
        brolly: this.random() < 0.62 ? pick(BROLLIES) : -1, open: this.rain > 0.1 ? 1 : 0,
      });
      return;
    }
  }

  /** Somebody gets out of a vehicle in a hurry. */
  escape(x: number, z: number, heading: number, kind = this.random() < 0.5 ? 1 : 0, tint = dress(this.random)): void {
    const pace = 1.1 + this.random() * 0.5;
    const w: Walker = {
      x, z, heading, speed: 3, pace, phase: 0, tall: (kind ? 0.93 : 1) + this.random() * 0.1 - 0.04, edge: this.graph.edges[0], s: 0, side: 1, out: 1.6, rest: 0, down: 0, push: [0, 0], flee: 0,
      tint, task: null, brolly: -1, open: 0,
    };
    this.kinds.set(w, kind);
    this.add(w, x, z, heading);
    w.flee = 1.6 + this.random();
  }

  /** Somebody with a part to play waits at a place until they are let go. */
  post(x: number, z: number, face: number, woman: boolean, tint: number[]): Walker {
    this.escape(x, z, face, woman ? 1 : 0, tint);
    const list = this.walkers[woman ? 1 : 0], w = list[list.length - 1];
    Object.assign(w, { flee: 0, speed: 0, stays: true, task: { x, z, face, hail: false, there: true } });
    return w;
  }

  /** Back to an ordinary life. */
  dismiss(w: Walker): void {
    w.stays = false;
    const { x, z, heading } = w;
    this.remove(w);
    this.add(w, x, z, heading);
  }

  /** Somebody gets off a bicycle, or is thrown from it with the velocity `thrown`. */
  dismount(kind: number, tint: number[], x: number, z: number, heading: number, thrown: [number, number] | null): void {
    this.escape(x, z, heading, kind, tint);
    const w = this.walkers[kind][this.walkers[kind].length - 1];
    if (!thrown) return;
    w.flee = 0;
    w.down = FALL + Math.min(3, Math.hypot(...thrown) * 0.2);
    w.push = thrown;
  }

  /** Sends the best placed person to the kerb to hail a taxi. `score` rates a spot, 0 to refuse it. */
  hail(score: (e: Edge, s: number, x: number, z: number) => number): Walker | null {
    let best: Walker | null = null, top = 0;
    for (const w of this.walkers.flat()) {
      if (w.task || w.down > 0) continue;
      const p = this.kerb(w), k = Math.hypot(p.x - w.x, p.z - w.z) > 5 || this.push(p.x, p.z, 0.28) ? 0 : score(w.edge, w.s, p.x, p.z);
      if (k > top) { top = k; best = w; }
    }
    if (best) this.wave(best);
    return best;
  }

  private kerb(w: Walker): { x: number; z: number; angle: number } {
    return along(w.edge.pts, w.s, w.side * (w.edge.road.width / 2 + 0.5));
  }

  /** Back to the kerb, arm up. */
  wave(w: Walker): void {
    const p = this.kerb(w);
    w.rest = 0;
    w.task = { x: p.x, z: p.z, face: p.angle - (w.side * Math.PI) / 2, hail: true, there: false };
  }

  release(w: Walker): void { w.task = null; }

  has(w: Walker): boolean { return this.walkers.some((l) => l.includes(w)); }

  remove(w: Walker): void {
    this.walkers.forEach((l, kind) => { if (l.includes(w)) { this.kinds.set(w, kind); l.splice(l.indexOf(w), 1); } });
  }

  /** Puts somebody back in the street, on their way along the nearest pavement. */
  add(w: Walker, x: number, z: number, heading: number): void {
    let d = Infinity;
    for (const e of this.graph.edges) {
      if (e.length < 12 || Math.min(e.pts[0], e.pts[e.pts.length - 2]) - 40 > x || Math.max(e.pts[0], e.pts[e.pts.length - 2]) + 40 < x) continue;
      const s = progress(e.pts, x, z), p = along(e.pts, s, 0), o = Math.hypot(p.x - x, p.z - z) - e.road.width / 2;
      if (o >= d) continue;
      d = o;
      Object.assign(w, { edge: e, s, side: -(x - p.x) * Math.sin(p.angle) + (z - p.z) * Math.cos(p.angle) >= 0 ? 1 : -1 });
    }
    Object.assign(w, { x, z, heading, speed: 0, down: 0, flee: 0, rest: 0, push: [0, 0], task: null });
    const list = this.walkers[this.kinds.get(w) ?? 0];
    if (list.length >= People.MAX) list.splice(list.findIndex((o) => !o.stays), 1);
    list.push(w);
  }

  /** Man or woman, for those who left the street. */
  private kinds = new WeakMap<Walker, number>();

  /** At a corner: carry on round the block or cross, never walk through the middle. */
  private turn(w: Walker): void {
    const out = this.graph.nodes[w.edge.to].out.filter((e) => e.to !== w.edge.from && e.length > 8);
    const list = out.length ? out : this.graph.nodes[w.edge.to].out;
    let best: { e: Edge; side: number; d: number } | null = null;
    for (const e of list)
      for (const side of [-1, 1]) {
        const p = along(e.pts, this.margin(e, 0), side * (e.road.width / 2 + w.out));
        const d = Math.hypot(p.x - w.x, p.z - w.z) * (0.5 + this.random());
        if (!best || d < best.d) best = { e, side, d };
      }
    if (best) Object.assign(w, { edge: best.e, side: best.side, s: this.margin(best.e, 0) });
  }

  /** Distance from a crossing where its own pavement begins. */
  private margin(e: Edge, end: 0 | 1): number {
    return Math.min(e.length * 0.45, this.graph.nodes[end ? e.to : e.from].half + w_(e));
  }

  /**
   * Nobody goes through a vehicle: people are shoved, or thrown when it comes fast, and the
   * vehicle feels it. Someone stuck against a wall stops it. Call at every step of physics.
   */
  contacts(vehicles: readonly Vehicle[]): void {
    for (const list of this.walkers)
      for (const w of list)
        for (const v of vehicles) {
          if (Math.abs(w.x - v.x) > 7 || Math.abs(w.z - v.z) > 7) continue;
          const r = w.down > 0 ? 0.42 : 0.28, c = touchCircle(w.x, w.z, r, v);
          if (!c) continue;
          const me: Solid = { x: w.x, z: w.z, vx: w.push[0], vz: w.push[1], spin: 0, im: 1 / 75, ii: 0 };
          if (w.down <= 0) { me.vx = Math.cos(w.heading) * w.speed; me.vz = Math.sin(w.heading) * w.speed; }
          const { speed } = resolve(me, v, { ...c, depth: 0 }, 0.1, 0.2);
          w.x += c.nx * c.depth;
          w.z += c.nz * c.depth;
          if (speed > 2.2 || w.down > 0) {
            if (w.down <= 0) { w.down = FALL + Math.min(3, speed * 0.2); w.heading = Math.atan2(-me.vz, -me.vx); this.onHit(w.x, w.z, speed); }
            w.push = [me.vx, me.vz];
          } else if (speed > 0.2) { w.heading = Math.atan2(c.nz, c.nx); w.flee = 0.35; }
          const wall = this.push(w.x, w.z, r);
          if (!wall) continue;
          w.x += wall[0];
          w.z += wall[1];
          const still = touchCircle(w.x, w.z, r, v);
          if (still) resolve(v, null, { x: still.x, z: still.z, nx: -still.nx, nz: -still.nz, depth: still.depth }, 0, 0.2);
        }
  }

  /** Something that flies about hits people: new speed and strength of the blow, or null. */
  struck: (x: number, z: number, r: number, vx: number, vz: number) => { vx: number; vz: number; speed: number } | null = () => null;

  /** Call at every step of physics while something moves. */
  dodge(): void {
    for (const list of this.walkers)
      for (const w of list) {
        const up = w.down <= 0, k = this.struck(w.x, w.z, up ? 0.28 : 0.4, up ? Math.cos(w.heading) * w.speed : w.push[0], up ? Math.sin(w.heading) * w.speed : w.push[1]);
        if (!k) continue;
        if (!up) w.push = [k.vx, k.vz];
        else if (k.speed > 1.5) { w.down = FALL + Math.min(3, k.speed * 0.3); w.push = [k.vx, k.vz]; w.heading = Math.atan2(-k.vz, -k.vx); this.onHit(w.x, w.z, k.speed); }
        else w.flee = 0.35;
      }
  }

  onHit: (x: number, z: number, speed: number) => void = () => {};

  /** The player walks into people: both give way, and whoever is run into staggers. */
  shove(x: number, z: number, r: number, speed: number): [number, number] | null {
    let px = 0, pz = 0;
    for (const list of this.walkers)
      for (const w of list) {
        const dx = x + px - w.x, dz = z + pz - w.z, min = r + (w.down > 0 ? 0.35 : 0.26), d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-6) continue;
        const k = (min - d) / d;
        px += dx * k * 0.6;
        pz += dz * k * 0.6;
        w.x -= dx * k * 0.4;
        w.z -= dz * k * 0.4;
        if (speed > 4.5 && w.down <= 0) { w.down = FALL - 1.5; w.push = [(-dx / d) * 2, (-dz / d) * 2]; w.heading = Math.atan2(dz, dx); }
      }
    return px || pz ? [px, pz] : null;
  }

  update(dt: number, x: number, z: number, player: Obstacle | null, vehicles: Iterable<Vehicle>): void {
    const fast = [...vehicles].filter((v) => v.speed > 2.5 || v.speed < -2.5);
    // Carried far away by the map: fill the streets again at once.
    if (Math.hypot(x - this.was.x, z - this.was.z) > 60) this.started = false;
    this.was = { x, z };
    this.apart();
    let shown = 0;
    this.walkers.forEach((list, kind) => {
      for (let n = 0; list.length < (kind > 1 ? 0 : Math.min(People.MAX, this.target / 2)) * (1 - 0.45 * this.rain) && n < (this.started ? 1 : 200); n++) this.spawn(kind, x, z);
      for (let i = list.length - 1; i >= 0; i--) if (!list[i].stays && Math.hypot(list[i].x - x, list[i].z - z) > DROP) list.splice(i, 1);
      for (const w of list) this.step(w, dt, player, fast);
      this.draw(kind, list);
      for (const w of list) if (w.open > 0.02 && w.down <= 0) this.cover(shown++, w);
    });
    this.brollies.count = shown;
    this.brollies.instanceMatrix.needsUpdate = true;
    if (this.brollies.instanceColor) this.brollies.instanceColor.needsUpdate = true;
    this.started = true;
  }

  private cover(i: number, w: Walker): void {
    const m = new THREE.Matrix4(), k = w.tall, o = w.open;
    m.compose(new THREE.Vector3(w.x, this.height(w.x, w.z), w.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -w.heading), new THREE.Vector3(k * o, k, k * o));
    this.brollies.setMatrixAt(i, m);
    this.brollies.setColorAt(i, new THREE.Color(w.brolly));
  }

  /** Walkers do not walk through each other either. */
  private apart(): void {
    const all = this.walkers.flat();
    for (let i = 0; i < all.length; i++)
      for (let k = i + 1; k < all.length; k++) {
        const a = all[i], b = all[k], dx = a.x - b.x, dz = a.z - b.z;
        if (Math.abs(dx) > 0.5 || Math.abs(dz) > 0.5) continue;
        const d = Math.hypot(dx, dz);
        if (d >= 0.5 || d < 1e-6) continue;
        // Each keeps to the right of the other.
        const o = ((0.5 - d) / d) * 0.5, s = 0.25 * (0.5 - d);
        a.x += dx * o - dz * s; a.z += dz * o + dx * s;
        b.x -= dx * o - dz * s; b.z -= dz * o + dx * s;
      }
  }

  private step(w: Walker, dt: number, player: Obstacle | null, fast: Vehicle[]): void {
    if (w.down > 0) {
      w.down -= dt;
      w.x += w.push[0] * dt;
      w.z += w.push[1] * dt;
      w.push[0] *= Math.exp(-dt * 3);
      w.push[1] *= Math.exp(-dt * 3);
      const wall = this.push(w.x, w.z, 0.3);
      if (wall) { w.x += wall[0]; w.z += wall[1]; w.push = [0, 0]; }
      return;
    }
    const wetted = this.rain > 0.1;
    if (w.brolly >= 0) w.open = Math.min(1, Math.max(0, w.open + (wetted ? dt : -dt) * 1.5));
    // Without an umbrella nobody lingers under the rain.
    const pace = w.pace * (wetted ? (w.brolly < 0 ? 1.9 : 1.15) : 1);
    let want = w.rest > 0 && !(wetted && w.brolly < 0) ? 0 : pace;
    w.rest -= dt;
    w.flee -= dt;
    for (const v of fast) {
      const dx = w.x - v.x, dz = w.z - v.z;
      if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue;
      const c = Math.cos(v.heading) * Math.sign(v.speed), s = Math.sin(v.heading) * Math.sign(v.speed), f = dx * c + dz * s, l = -dx * s + dz * c;
      if ((v.rig || v.driver?.astray) && f > 0 && f < 13 && Math.abs(l) < v.spec.width / 2 + (w.task ? 0.1 : 0.9)) {
        // Jump aside, away from the path of the vehicle
        w.heading = v.heading + (l > 0 ? Math.PI / 2 : -Math.PI / 2);
        w.flee = 0.5;
      }
    }
    let look: { x: number; z: number } | null = null;
    for (const a of this.alarms) {
      const dx = w.x - a.x, dz = w.z - a.z, d = Math.hypot(dx, dz);
      if (d < a.r) { w.heading = Math.atan2(dz, dx); w.flee = 0.7; } else if (d < a.r + 13 && !w.task && (w.pace * 977) % 1 < 0.55) look = a;
    }
    if (w.flee > 0) want = 5;
    else if (look) {
      want = 0;
      const a = Math.atan2(look.z - w.z, look.x - w.x) - w.heading;
      w.heading += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 5);
    }
    else if (w.task) {
      const dx = w.task.x - w.x, dz = w.task.z - w.z, d = Math.hypot(dx, dz);
      // Stays put until pushed well away.
      w.task.there = d < (w.task.there ? 0.9 : 0.35);
      want = w.task.there ? 0 : Math.min(w.pace * 1.3, d * 3);
      const a = (w.task.there ? w.task.face : Math.atan2(dz, dx)) - w.heading;
      w.heading += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 7);
    }
    else {
      if (w.s >= w.edge.length - this.margin(w.edge, 1)) this.turn(w);
      const t = along(w.edge.pts, w.s, w.side * (w.edge.road.width / 2 + w.out)), d = Math.hypot(t.x - w.x, t.z - w.z);
      if (d < 1.4) w.s += pace * dt * 1.6;
      if (want) {
        const a = Math.atan2(t.z - w.z, t.x - w.x) - w.heading;
        if (d > 0.3) w.heading += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 5);
      }
    }
    w.speed += (want - w.speed) * Math.min(1, dt * 6);
    w.x += Math.cos(w.heading) * w.speed * dt;
    w.z += Math.sin(w.heading) * w.speed * dt;
    const wall = this.push(w.x, w.z, 0.28);
    if (wall) {
      w.x += wall[0];
      w.z += wall[1];
      // Walk further from the wall, or from the tree.
      const a = along(w.edge.pts, w.s, 0).angle, outward = (-Math.sin(a) * wall[0] + Math.cos(a) * wall[1]) * w.side;
      w.out = Math.min(3, Math.max(0.5, w.out + Math.sign(outward) * dt * 0.9));
    }
    if (player) {
      const dx = w.x - player.x, dz = w.z - player.z, d = Math.hypot(dx, dz) || 1, min = player.r + 0.3;
      if (d < min) { w.x = player.x + (dx / d) * min; w.z = player.z + (dz / d) * min; }
    }
    w.phase += w.speed * dt * (w.speed > 3 ? 2.2 : 4.1) / w.tall;
  }

  private draw(kind: number, list: Walker[]): void {
    const crowd = this.crowds[kind], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    list.forEach((w, i) => crowd.set(i, m.compose(new THREE.Vector3(w.x, this.height(w.x, w.z), w.z), q.setFromAxisAngle(up, -w.heading), one),
      [w.phase, Math.min(1.25, w.speed / 1.5), w.down > 0 ? Math.min(1, 0.35 + (FALL - Math.min(FALL, w.down)) * 4, w.down * 1.6) : w.task?.hail && w.task.there ? -1 : 0, w.tall + (w.open > 0.02 && w.down <= 0 ? 5 : 0)], w.tint));
    crowd.show(list.length);
  }

  /** Those who stand on or near the carriageway, for the traffic to avoid. */
  obstacles(): Obstacle[] {
    return this.walkers.flat().filter((w) => w.down > 0 || this.height(w.x, w.z) < 0.1).map((w) => ({ x: w.x, z: w.z, r: 0.3 }));
  }

  /** Everybody, for those who walk with them. */
  everybody(): Walker[] { return this.walkers.flat(); }

  positions(): { x: number; z: number }[] { return this.walkers.flat(); }

  get count(): number { return this.walkers.flat().length; }
}

const w_ = (e: Edge) => (e.road.width > 10 ? 3.4 : 2.6);
