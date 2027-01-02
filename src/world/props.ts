import * as THREE from 'three';
import type { Vehicle } from '../vehicles/fleet';
import { type Contact, resolve, type Solid } from '../vehicles/physics';
import type { VehicleSpec } from '../vehicles/specs';
import type { CollisionWorld, Obstruction } from './collision';
import { MeshBuilder, type Slot } from './geometry';
import { materials } from './materials';
import { Body, glide, meet, overlap, type Touch, turned, type Volume } from './rigid';
import { LOOSE, type Loose, type Stuff } from './stuff';

const CELL = 16, MOST = 110;
/** What somebody on foot can push with, N. */
const ARMS = 320;

/** Vertices of a thing inside the merged mesh of its tile. */
export interface Piece { slot: Slot; from: number; count: number }
/** Or one copy of an instanced mesh. */
export interface Copy { mesh: THREE.InstancedMesh; index: number }

/** Something that still stands where the City, or this game, has put it. */
export interface Prop {
  kind: string;
  stuff: Stuff;
  x: number; y: number; z: number; a: number;
  /** Corner of its tile, origin of the pieces. */
  ox: number; oz: number;
  pieces: Piece[];
  /** Hidden when it falls: cables. */
  wires?: Piece[];
  copies?: Copy[];
  blocks: Obstruction[];
  /** Energy it still resists, J. */
  hold: number;
  lamp?: object;
  body?: Body;
  bent?: number;
}

/** Something set in motion, until its tile is forgotten. */
interface Item { owner: string; kind: string; body: Body; object: THREE.Object3D; stuff: Stuff | null; vehicle: Vehicle | null; floor: number; fx: number; fz: number; rest: number; own: boolean; /** The thing it was while it stood. */ from?: Prop }

type Ground = { collision: CollisionWorld; height: (x: number, z: number) => number };
export type Strike = (v: Vehicle, c: Contact, impulse: number) => void;

const shapes = new Map<string, [number, number, number, number][]>();
/** Bumper, bonnet and cabin: [from, to, bottom, top] along the vehicle. */
function profile(spec: VehicleSpec): [number, number, number, number][] {
  const key = `${spec.label}${spec.length}x${spec.height}`;
  let p = shapes.get(key);
  if (!p) {
    const l = spec.length / 2, h = spec.height;
    p = !spec.leans && h < 1.8 ? [[-l, l, 0.2, 0.62], [-l + 0.06, l - 0.22, 0.58, 0.95], [-l + 0.3, l - 1.25, 0.9, h]] : [[-l, l, spec.leans ? 0.05 : 0.25, h]];
    shapes.set(key, p);
  }
  return p;
}

function volumes(v: Vehicle, y: number): Volume[] {
  const r = turned(v.heading), w = v.spec.width / 2;
  return profile(v.spec).map(([x0, x1, y0, y1]) => {
    const half: [number, number, number] = [(x1 - x0) / 2, (y1 - y0) / 2, w], m = (x0 + x1) / 2, points: [number, number, number][] = [];
    const n = Math.ceil((x1 - x0) / 0.4), k = Math.max(2, Math.ceil((2 * w) / 0.3));
    for (const t of [-0.8, 0, 0.8]) {
      for (let i = 0; i <= n; i++) for (const s of [-1, 1]) points.push([half[0] * ((2 * i) / n - 1), half[1] * t, w * s]);
      for (let i = 1; i < k; i++) for (const s of [-1, 1]) points.push([half[0] * s, half[1] * t, w * ((2 * i) / k - 1)]);
    }
    return { x: v.x + r[0] * m, y: y + (y0 + y1) / 2, z: v.z + r[6] * m, r, half, points };
  });
}

/** Everything of the street that can be knocked over, pushed, broken or spilt. */
export class Props {
  readonly group = new THREE.Group();
  readonly items: Item[] = [];
  private cells = new Map<string, Set<Prop>>();
  private owned = new Map<string, Prop[]>();
  private loose = new Map<string, THREE.BufferGeometry>();
  private volume: { v: Vehicle; list: Volume[] }[] = [];
  wind: [number, number] = [0, 0];
  /** Something broke: glass, splinters, sparks. */
  onBreak: (p: Prop, x: number, y: number, z: number, speed: number) => void = () => {};

  constructor(private city: Ground) {}

  private cell(x: number, z: number): string { return `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`; }

  add(owner: string, p: Prop): Prop {
    const k = this.cell(p.x, p.z);
    (this.cells.get(k) ?? this.cells.set(k, new Set()).get(k)!).add(p);
    (this.owned.get(owner) ?? this.owned.set(owner, []).get(owner)!).push(p);
    return p;
  }

  /** The tile is gone; when it comes back everything is in its place again. */
  drop(owner: string): void {
    for (const p of this.owned.get(owner) ?? []) this.cells.get(this.cell(p.x, p.z))?.delete(p);
    this.owned.delete(owner);
    for (const o of [...this.items]) if (o.owner === owner && !o.vehicle) this.discard(o);
  }

  private discard(o: Item): void {
    this.items.splice(this.items.indexOf(o), 1);
    if (o.vehicle) return;
    this.group.remove(o.object);
    if (o.own) o.object.traverse((m) => { if (m instanceof THREE.InstancedMesh) m.dispose(); else if (m instanceof THREE.Mesh) m.geometry.dispose(); });
  }

  /** What still stands within r metres. */
  around(x: number, z: number, r: number): Prop[] {
    const res: Prop[] = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
        for (const p of this.cells.get(`${i}_${j}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < r + 2.2) res.push(p);
    return res;
  }

  private bodyOf(p: Prop): Body {
    const [u, v] = p.stuff.at ?? [0, 0], c = Math.cos(p.a), s = Math.sin(p.a);
    return (p.body ??= new Body(p.stuff, p.x + c * u - s * v, p.y, p.z + s * u + c * v, p.a));
  }

  /** Cuts a thing out of the scenery and gives it a life of its own. */
  private free(p: Prop, x: number, y: number, z: number, speed: number): Item {
    const body = this.bodyOf(p), k = this.cell(p.x, p.z);
    this.cells.get(k)?.delete(p);
    const owner = [...this.owned].find(([, l]) => l.includes(p))?.[0] ?? '';
    const list = this.owned.get(owner);
    if (list) list.splice(list.indexOf(p), 1);
    this.city.collision.cut(p.blocks);
    const [u, v] = p.stuff.at ?? [0, 0], g = new THREE.Group();
    // Same pieces, seen from the centre of gravity.
    for (const o of p.pieces) { const m = lift(o, p.x - p.ox, p.y, p.z - p.oz, p.a, u, body.cog, v, !!p.stuff.power); if (m) g.add(m); }
    for (const o of p.wires ?? []) hide(o);
    for (const o of p.copies ?? []) { const m = pick(o, p.x - p.ox, p.y + body.cog, p.z - p.oz); if (m) g.add(m); }
    for (const o of g.children) o.castShadow = o.receiveShadow = true;
    this.onBreak(p, x, y, z, speed);
    return this.put({ owner, kind: p.kind, body, object: g, stuff: p.stuff, vehicle: null, floor: p.y, fx: p.x, fz: p.z, rest: 0, own: true, from: p });
  }

  private put(o: Item): Item {
    if (this.items.length >= MOST) {
      const old = this.items.filter((i) => !i.vehicle && i.body.asleep).sort((a, b) => a.body.mass - b.body.mass)[0] ?? this.items.find((i) => !i.vehicle && !i.stuff);
      if (old) this.discard(old);
    }
    this.items.push(o);
    if (!o.vehicle) this.group.add(o.object);
    this.draw(o);
    return o;
  }

  /** Burns a thing a little more: `level` from 0 to 1, of which `was` already shows. `melts` is what is left of its height at the end. */
  char(p: Prop | Item, level: number, was: number, melts = 1): void {
    const k = Math.min(1, (level - was) / (1 - was) * 1.3), sink = (1 - (1 - melts) * level) / (1 - (1 - melts) * was);
    const o = 'owner' in p ? p : this.items.find((i) => i.from === p);
    if (o) {
      o.object.traverse((m) => {
        if (m instanceof THREE.InstancedMesh) { tarnish(m, 0, k, level); return; }
        if (!(m instanceof THREE.Mesh)) return;
        if (!o.own && !m.userData.own) { m.geometry = m.geometry.clone(); m.userData.own = true; }
        blacken(m.geometry, 0, m.geometry.attributes.position.count, k);
      });
      o.object.scale.y = Math.max(0.05, 1 - (1 - melts) * level);
      return;
    }
    const s = p as Prop;
    for (const { slot, from, count } of [...s.pieces, ...(s.wires ?? [])]) if (slot.geometry && count) blacken(slot.geometry, from, count, k, s.y, sink);
    for (const c of s.copies ?? []) tarnish(c.mesh, c.index, k, level);
  }

  /** A bicycle or a motorbike left standing is knocked over. */
  topple(v: Vehicle): void {
    if (this.items.some((o) => o.vehicle === v)) return;
    const { length, height, width } = v.spec, y = this.city.height(v.x, v.z);
    const body = new Body({ size: [length, height, width * 0.7], mass: 1 / v.im, cog: 0.45, friction: 0.5 }, v.x, y, v.z, v.heading);
    body.vx = v.vx;
    body.vz = v.vz;
    v.fallen = true;
    this.put({ owner: '', kind: v.kind, body, object: v.mesh, stuff: null, vehicle: v, floor: y, fx: v.x, fz: v.z, rest: 0, own: false });
  }

  /** Somebody picks it up again. */
  raise(v: Vehicle): void {
    const o = this.items.find((i) => i.vehicle === v);
    if (o) this.discard(o);
    v.fallen = false;
    v.vx = v.vz = v.spin = 0;
    v.mesh.rotation.set(0, -v.heading, 0);
  }

  private draw(o: Item): void {
    const { body: b } = o;
    o.object.quaternion.set(...b.q);
    if (!o.vehicle) { o.object.position.set(b.x, b.y, b.z); return; }
    const d = b.turn([0, -b.cog, 0]);
    o.object.position.set(b.x + d[0], b.y + d[1], b.z + d[2]);
    Object.assign(o.vehicle, { x: b.x, z: b.z, heading: b.heading, vx: b.vx, vz: b.vz });
  }

  /** Bags out of a container, papers out of a kiosk. */
  private spill(o: Item): void {
    const b = o.body, list = o.stuff!.spill!;
    o.stuff = { ...o.stuff!, spill: undefined };
    const up = b.turn([0, b.half[1], 0]), rnd = () => Math.random() - 0.5;
    for (const [kind, n] of list)
      for (let i = 0; i < n; i++) {
        const k = 0.35 + 0.6 * Math.random(), at = b.turn([rnd() * b.half[0] * 1.2, 0, rnd() * b.half[2]]);
        const d = [at[0] + up[0] * k, at[1] + up[1] * k + 0.15, at[2] + up[2] * k], v = b.velocity(d[0], d[1], d[2]);
        const body = new Body(LOOSE[kind], b.x + d[0], Math.max(o.floor + 0.05, b.y + d[1]), b.z + d[2], Math.random() * 6.28);
        // What is inside keeps going while the container slows down.
        Object.assign(body, { vx: v[0] * 0.95 + rnd() * 2.4, vy: Math.max(0, v[1]) + 0.6 + Math.random() * 2.2, vz: v[2] * 0.95 + rnd() * 2.4, wx: rnd() * 9, wy: rnd() * 9, wz: rnd() * 9 });
        const mesh = new THREE.Mesh(this.model(kind, i % 3), materials.solid);
        mesh.castShadow = mesh.receiveShadow = true;
        this.put({ owner: o.owner, kind, body, object: mesh, stuff: null, vehicle: null, floor: o.floor, fx: o.fx, fz: o.fz, rest: 0, own: false });
      }
  }

  private model(kind: Loose, n: number): THREE.BufferGeometry {
    const key = kind + n;
    let g = this.loose.get(key);
    if (g) return g;
    const b = new MeshBuilder(), h = LOOSE[kind].size[1], c = h * (LOOSE[kind].cog ?? 0.45);
    if (kind === 'bag') b.mat(0.35).lathe(0, 0, [[0.001, -c], [0.17, -c], [0.22, 0], [0.15, h * 0.72 - c], [0.03, h * 0.88 - c], [0.07, h - c]], 7, [0x15171a, 0x2a2d30, 0xdfe2e0][n]);
    else if (kind === 'carton') b.mat(0.9).box(0, 0, 0, 0, -c, 0, 0.42, h, 0.36, 0xa9814f);
    else if (kind === 'bottle') b.mat(0.2).lathe(0, 0, [[0.001, -c], [0.04, -c], [0.04, h * 0.6 - c], [0.014, h * 0.78 - c], [0.014, h - c], [0.001, h - c]], 7, [0x2f5f35, 0xbfd6dc, 0x6a3d1c][n]);
    else if (kind === 'sheet') { b.mat(0.9).slab(0, 0, 0.004, 0, 0.3, 0.21, [0xf0ede4, 0xd8d2c2, 0xd9b94a][n]); b.quad([[-0.15, 0, -0.105], [0.15, 0, -0.105], [0.15, 0, 0.105], [-0.15, 0, 0.105]], 0xe8e4d8); }
    else if (kind === 'fruit') b.mat(0.5).lathe(0, 0, [[0.001, -0.05], [0.04, -0.03], [0.05, 0], [0.04, 0.03], [0.001, 0.05]], 7, [0xd9822b, 0xc8201e, 0x6c9a35][n]);
    else { b.mat(0.8).lathe(0, 0, [[0.001, -c], [0.09, -c], [0.13, 0.24 - c], [0.001, 0.22 - c]], 8, 0xa4563a); b.lathe(0, 0, [[0.05, 0.2 - c], [0.17, 0.38 - c], [0.001, h - c]], 6, [0x3f6b2c, 0xe23b4e, 0xf2b705][n]); }
    g = b.build();
    this.loose.set(key, g);
    return g;
  }

  /**
   * Something that moves runs into something that stands. Below the strength of its fixing the
   * thing holds, and may bend; above it the thing comes off and that energy is lost.
   * `c` points towards the thing. Returns the impulse taken by the mover.
   */
  private hit(mover: Solid | Body, p: Prop, c: Touch): number {
    const l = Math.hypot(c.nx, c.nz);
    if (l < 0.3) return 0;
    c = { ...c, nx: c.nx / l, ny: 0, nz: c.nz / l };
    const dx = c.x - mover.x, dz = c.z - mover.z, v = mover instanceof Body ? mover.velocity(dx, c.y - mover.y, dz) : glide(mover, c.x, c.z);
    const speed = v[0] * c.nx + v[2] * c.nz;
    if (speed <= 0.02 && p.hold > 0) { mover.x -= c.nx * Math.min(0.1, c.depth); mover.z -= c.nz * Math.min(0.1, c.depth); return 0; }
    const turn = dx * c.nz - dz * c.nx, mass = 1 / (mover instanceof Body ? mover.ease(dx, c.y - mover.y, dz, c.nx, 0, c.nz) : mover.im + turn * turn * mover.ii), energy = 0.5 * mass * speed * speed;
    if (energy <= p.hold) {
      if (energy > p.hold * 0.2) {
        bend(p, c.nx, c.nz, 0.16 * (energy / p.hold));
        p.hold -= energy * 0.4;
      }
      const back = { x: c.x, z: c.z, nx: -c.nx, nz: -c.nz, depth: Math.min(0.15, c.depth) };
      if (!(mover instanceof Body)) return resolve(mover, null, back, 0.12, 0.5).impulse;
      return meet(null, mover, { ...back, y: c.y, ny: 0 }, 0.2, 0.4).impulse;
    }
    const lost = mass * (speed - Math.sqrt(speed * speed - (2 * p.hold) / mass));
    if (mover instanceof Body) mover.impulse(dx, c.y - mover.y, dz, -c.nx * lost, 0, -c.nz * lost);
    else { mover.vx -= c.nx * lost * mover.im; mover.vz -= c.nz * lost * mover.im; mover.spin -= turn * lost * mover.ii; }
    const body = this.free(p, c.x, c.y, c.z, speed).body, rnd = () => Math.random() - 0.5, tall = p.hold > 0 && p.stuff.size[1] > 2;
    // No blow is perfectly square, and a post that is cut does not stay in balance.
    body.wy += rnd() * Math.min(3, speed * 0.25);
    if (tall) { body.wx += rnd() * 0.5; body.wz += rnd() * 0.5; }
    return lost + meet(mover, body, c, 0.12, 0.35).impulse;
  }

  /**
   * One step: `moving` are the vehicles that may leave their lane. Call after the vehicles have
   * moved. `strike` tells what each of them receives; its contact points towards the vehicle.
   */
  step(dt: number, near: readonly Vehicle[], moving: (v: Vehicle) => boolean, strike: Strike): void {
    const tell = (v: Vehicle, c: Touch, impulse: number) => { if (impulse) strike(v, { x: c.x, z: c.z, nx: -c.nx, nz: -c.nz, depth: 0 }, impulse); };
    this.volume = [];
    const of = (v: Vehicle) => {
      let e = this.volume.find((o) => o.v === v);
      if (!e) this.volume.push((e = { v, list: volumes(v, this.city.height(v.x, v.z)) }));
      return e.list;
    };
    const still = () => [0, 0, 0] as [number, number, number], top = (axis: number, sign: number) => axis !== 1 || sign > 0;
    for (const v of near) {
      if (v.fallen || !moving(v) || Math.hypot(v.vx, v.vz) + Math.abs(v.spin) < 0.03) continue;
      for (const p of this.around(v.x, v.z, v.spec.length / 2 + 0.3)) {
        const b = this.bodyOf(p);
        if (Math.hypot(b.x - v.x, b.z - v.z) > Math.hypot(v.spec.length, v.spec.width) / 2 + Math.hypot(b.half[0], b.half[2])) continue;
        for (const vol of of(v)) {
          const c = overlap(vol, b.volume(), (x, _, z) => glide(v, x, z), still, top);
          if (!c) continue;
          tell(v, c, this.hit(v, p, c));
          break;
        }
      }
    }
    for (const o of [...this.items]) {
      const b = o.body;
      for (const v of near) {
        if (v.fallen || v === o.vehicle) continue;
        const pace = Math.hypot(v.vx, v.vz) + Math.abs(v.spin);
        if ((b.asleep && pace < 0.03) || Math.hypot(b.x - v.x, b.z - v.z) > Math.hypot(v.spec.length, v.spec.width) / 2 + b.reach) continue;
        for (const vol of of(v)) {
          const c = overlap(vol, b.volume(), (x, _, z) => glide(v, x, z), (x, y, z) => b.velocity(x - b.x, y - b.y, z - b.z), top);
          if (!c) continue;
          b.wake();
          const { impulse } = meet(v, b, c, 0.12, 0.35);
          if (impulse * v.im > 0.04) tell(v, c, impulse);
          break;
        }
      }
      if (b.asleep) { o.rest += dt; continue; }
      const fast = b.speed;
      if (fast > 1 && b.mass > 1.5)
        for (const p of this.around(b.x, b.z, b.reach)) {
          const c = overlap(b.volume(), this.bodyOf(p).volume(), (x, y, z) => b.velocity(x - b.x, y - b.y, z - b.z), still);
          if (c) this.hit(b, p, c);
        }
      for (const q of this.items) {
        if (q === o || (!q.body.asleep && this.items.indexOf(q) < this.items.indexOf(o)) || b.mass + q.body.mass < 2) continue;
        const e = q.body;
        if (Math.abs(e.x - b.x) > b.reach + e.reach || Math.abs(e.z - b.z) > b.reach + e.reach) continue;
        const c = overlap(b.volume(), e.volume(), (x, y, z) => b.velocity(x - b.x, y - b.y, z - b.z), (x, y, z) => e.velocity(x - e.x, y - e.y, z - e.z));
        if (!c) continue;
        if (e.asleep && fast > 0.3) e.wake();
        meet(b, e, { ...c, depth: c.depth * 0.3 }, 0.1, 0.4);
      }
      if (Math.hypot(b.x - o.fx, b.z - o.fz) > 0.25) { o.floor = this.city.height(b.x, b.z); o.fx = b.x; o.fz = b.z; }
      // Slowly, it is stopped by whatever stands there.
      b.step(dt, o.floor, (x, z, r) => this.city.collision.push(x, z, r, fast > 1), b.mass < 0.3 ? this.wind : undefined);
      if (o.stuff?.spill && (b.upright < 0.4 || b.speed > 4)) this.spill(o);
      o.rest = 0;
      this.draw(o);
    }
  }

  /** Once per frame: forgets what is no longer there, and has the carriageway cleared once the player is away. */
  update(x: number, z: number, all: ReadonlySet<Vehicle>): void {
    for (const o of [...this.items])
      if (o.vehicle ? !all.has(o.vehicle) : o.rest > 40 && o.floor < 0.1 && Math.hypot(o.body.x - x, o.body.z - z) > 60) this.discard(o);
  }

  /** What lies in the way of the traffic. */
  obstacles(): { x: number; z: number; r: number; soft: true }[] {
    return this.items.filter((o) => !o.vehicle && o.body.mass > 30 && o.floor < 0.1).map(({ body: b }) => ({ x: b.x, z: b.z, r: Math.min(0.9, Math.max(b.half[0], b.half[2])), soft: true }));
  }

  /** Nearest point of a body to somebody standing at (x, z), if they touch. */
  private feel(b: Body, x: number, z: number, r: number, floor: number): Touch | null {
    if (Math.hypot(b.x - x, b.z - z) > b.reach + r) return null;
    const h = Math.min(floor + 1.65, Math.max(floor + 0.15, b.y)), u = b.back(x - b.x, h - b.y, z - b.z), m = b.mid, [l, k, w] = b.half;
    const c = b.turn([Math.min(l, Math.max(-l, u[0])), Math.min(m + k, Math.max(m - k, u[1])), Math.min(w, Math.max(-w, u[2]))]);
    const px = b.x + c[0], py = b.y + c[1], pz = b.z + c[2];
    if (py > floor + 1.8 || b.top < floor + 0.3) return null;
    let nx = px - x, nz = pz - z, d = Math.hypot(nx, nz);
    if (d >= r) return null;
    const depth = r - d;
    if (d < 1e-4) { nx = b.x - x || 1; nz = b.z - z; d = Math.hypot(nx, nz); }
    return { x: px, y: py, z: pz, nx: nx / d, ny: 0, nz: nz / d, depth };
  }

  /** Keeps somebody on foot out of what lies around. */
  push(x: number, z: number, r: number): [number, number] | null {
    let px = 0, pz = 0;
    for (const o of this.items) {
      if (o.body.mass < 3) continue;
      const c = this.feel(o.body, x + px, z + pz, r, o.floor);
      if (c) { px -= c.nx * c.depth; pz -= c.nz * c.depth; }
    }
    return px || pz ? [px, pz] : null;
  }

  /** The player leans on things, or runs into them: what is light enough gives way. */
  shove(x: number, z: number, r: number, vx: number, vz: number, dt: number): void {
    const pace = Math.hypot(vx, vz);
    if (pace < 0.3) return;
    for (const p of this.around(x, z, 1.5)) {
      if (p.hold > 0 || p.stuff.mass > 60) continue;
      const c = this.feel(this.bodyOf(p), x, z, r + 0.04, p.y);
      if (c && vx * c.nx + vz * c.nz > 0.5) this.free(p, c.x, c.y, c.z, pace);
    }
    for (const { body: b, floor } of this.items) {
      const c = this.feel(b, x, z, r + 0.04, floor);
      if (!c) continue;
      const v = b.velocity(c.x - b.x, c.y - b.y, c.z - b.z), n = (vx - v[0]) * c.nx + (vz - v[2]) * c.nz;
      if (n <= 0) continue;
      const dx = c.x - b.x, dy = c.y - b.y, dz = c.z - b.z, j = Math.min(n / b.ease(dx, dy, dz, c.nx, 0, c.nz), ARMS * (pace > 4 ? 3 : 1) * dt);
      b.wake();
      b.impulse(dx, dy, dz, c.nx * j, 0, c.nz * j);
    }
  }

  /** Something flying hits somebody of 75 kg: their new speed, and how hard it was. */
  knock(x: number, z: number, r: number, vx: number, vz: number): { vx: number; vz: number; speed: number } | null {
    for (const { body: b, floor } of this.items) {
      if (b.asleep || b.speed < 1.5 || b.mass < 0.4 || Math.abs(b.x - x) > b.reach + r || Math.abs(b.z - z) > b.reach + r) continue;
      const c = this.feel(b, x, z, r, floor);
      if (!c) continue;
      const me: Solid = { x, z, vx, vz, spin: 0, im: 1 / 75, ii: 0 }, { impulse } = meet(me, b, { ...c, depth: 0 }, 0.1, 0.2);
      if (impulse) return { vx: me.vx, vz: me.vz, speed: impulse / 75 };
    }
    return null;
  }
}

const touched = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, from: number, count: number) => {
  const b = a as THREE.BufferAttribute;
  b.addUpdateRange(from * b.itemSize, count * b.itemSize);
  b.needsUpdate = true;
};

/** Carbon on some vertices, which also sink towards `floor` when the thing melts. */
function blacken(g: THREE.BufferGeometry, from: number, count: number, k: number, floor = 0, sink = 1): void {
  const c = g.attributes.color as THREE.BufferAttribute, s = g.attributes.aSurf as THREE.BufferAttribute | undefined, p = g.attributes.position as THREE.BufferAttribute;
  for (let i = from; i < from + count; i++) {
    if (c) { const n = 0.012 + 0.03 * Math.abs(Math.sin(i * 12.9898) * 43.7 % 1); c.setXYZ(i, c.getX(i) + (n - c.getX(i)) * k, c.getY(i) + (n - c.getY(i)) * k, c.getZ(i) + (n - c.getZ(i)) * k); }
    if (s) s.setXYZ(i, s.getX(i) + (0.92 - s.getX(i)) * k, s.getY(i) * (1 - k), 0);
    if (sink < 1) p.setY(i, floor + (p.getY(i) - floor) * sink);
  }
  if (c) touched(c, from, count);
  if (s) touched(s, from, count);
  if (sink < 1) touched(p, from, count);
}

/** The same for one copy of an instanced mesh: bark turns black, leaves are gone half way. */
function tarnish(mesh: THREE.InstancedMesh, i: number, k: number, level: number): void {
  const leaves = !!mesh.geometry.attributes.aShade, m = new THREE.Matrix4(), c = new THREE.Color();
  if (mesh.instanceColor) { mesh.getColorAt(i, c); mesh.setColorAt(i, c.lerp(new THREE.Color(0.03, 0.026, 0.022), k)); mesh.instanceColor.needsUpdate = true; }
  if (!leaves || level < 0.5) return;
  mesh.getMatrixAt(i, m);
  mesh.setMatrixAt(i, m.multiply(new THREE.Matrix4().makeScale(0, 0, 0)));
  mesh.instanceMatrix.needsUpdate = true;
}

/** Folds vertices of a merged mesh into a point, which draws nothing. */
function hide({ slot, from, count }: Piece): void {
  const p = slot.geometry?.attributes.position;
  if (!p || !count) return;
  for (let i = from; i < from + count; i++) p.setXYZ(i, p.getX(from), -5, p.getZ(from));
  touched(p, from, count);
}

/** Takes a piece out of a merged mesh. The result is drawn around (u, cog, v) in the frame of the thing. */
function lift(piece: Piece, x: number, y: number, z: number, a: number, u: number, cog: number, v: number, dark: boolean): THREE.Mesh | null {
  const { slot, from, count } = piece, g = slot.geometry;
  if (!g || !slot.material || !count) return null;
  const c = Math.cos(a), s = Math.sin(a), res = new THREE.BufferGeometry();
  for (const [name, at] of Object.entries(g.attributes)) res.setAttribute(name, new THREE.BufferAttribute((at.array as Float32Array).slice(from * at.itemSize, (from + count) * at.itemSize), at.itemSize));
  const p = res.attributes.position, n = res.attributes.normal, f = res.attributes.aSurf;
  for (let i = 0; i < count; i++) {
    const dx = p.getX(i) - x, dz = p.getZ(i) - z, nx = n.getX(i), nz = n.getZ(i);
    p.setXYZ(i, c * dx + s * dz - u, p.getY(i) - y - cog, -s * dx + c * dz - v);
    n.setXYZ(i, c * nx + s * nz, n.getY(i), -s * nx + c * nz);
    if (dark && f) f.setZ(i, 0);
  }
  // What moved by itself stops once it is on the ground.
  (res.attributes.aMove?.array as Float32Array | undefined)?.fill(0);
  hide(piece);
  return new THREE.Mesh(res, slot.material);
}

/** Takes one tree out of a forest. */
function pick({ mesh, index }: Copy, x: number, y: number, z: number): THREE.Object3D | null {
  const m = new THREE.Matrix4(), c = new THREE.Color();
  mesh.getMatrixAt(index, m);
  mesh.getColorAt(index, c);
  const one = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1);
  one.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-x, -y, -z).multiply(m));
  one.setColorAt(0, c);
  mesh.setMatrixAt(index, m.makeScale(0, 0, 0));
  mesh.instanceMatrix.needsUpdate = true;
  return mesh.userData.far ? null : one;
}

/** A post that holds is left leaning. */
function bend(p: Prop, nx: number, nz: number, angle: number): void {
  const [l, h, w] = p.stuff.size;
  if (h < 3 * Math.max(l, w) || (p.bent ?? 0) + angle > 0.3) return;
  p.bent = (p.bent ?? 0) + angle;
  const x = p.x - p.ox, z = p.z - p.oz, c = Math.cos(angle), s = Math.sin(angle);
  for (const { slot, from, count } of p.pieces) {
    const at = slot.geometry?.attributes.position, n = slot.geometry?.attributes.normal;
    if (!at || !n) continue;
    for (let i = from; i < from + count; i++) {
      for (const [b, ox, oy, oz] of [[at, x, p.y, z], [n, 0, 0, 0]] as const) {
        const dx = b.getX(i) - ox, dy = b.getY(i) - oy, dz = b.getZ(i) - oz, f = dx * nx + dz * nz, k = c * f + s * dy - f;
        b.setXYZ(i, ox + dx + nx * k, oy + c * dy - s * f, oz + dz + nz * k);
      }
    }
    touched(at, from, count);
    touched(n, from, count);
  }
}
