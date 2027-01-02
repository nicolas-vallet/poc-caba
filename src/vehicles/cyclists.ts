import * as THREE from 'three';
import { bikeSide, bikeWidth } from '../map/roads';
import { Crowd, dress } from '../player/people';
import { signalGroup, signalState } from '../world/sky';
import { type Fleet, Vehicle } from './fleet';
import { along, type Edge, type StreetGraph } from './graph';
import { paintCount, pedal } from './models';
import { type Driver, newDriver, type Obstacle, type Traffic } from './traffic';

const NEAR = 95, FAR = 185, DROP = 215;
const ACCEL = 1, BRAKE = 2.6;
/** Distance between the two directions of a lane, m. */
const APART = 1;
/** Where a cyclist waits at a crossing: this far from the edge of the other street, as the cars do. */
const LINE = 3.4;
/** A blow that stuns a driver for longer than this, s, throws a cyclist off: about 2 m/s of change of speed. */
const TOUGH = 2.3;

/** Where a cyclist rides, to the right of the axis of the street: on the right of a two-way lane, in the middle of a one-way lane. */
export function bikeOffset(e: Edge): number {
  return (e.road.width / 2 - (bikeWidth(e.road) - 0.25) / 2) * bikeSide(e.road) * (e.reversed ? -1 : 1) + (e.road.bikeBoth ? APART / 2 : 0);
}

/** The lanes of the avenues follow the traffic, the others go both ways. */
export const rideable = (e: Edge): boolean => e.road.bike && (e.road.bikeBoth || e.drivable);

/** A part of the way: along a lane, from `s` metres in its street, or through a crossing (edge null). */
interface Leg { from: number; to: number; edge: Edge | null; s: number; /** Crossing that it goes through. */ node: number; group: 0 | 1 }

export interface Cyclist {
  v: Vehicle;
  driver: Driver;
  /** Points of the way ahead, their distance from its start, and where the cyclist is on it. */
  pts: number[];
  dist: number[];
  at: number;
  legs: Leg[];
  /** Last street of the way. */
  end: Edge;
  /** Kind of figure in People, clothes, and cruising speed, m/s. */
  kind: number;
  tint: number[];
  pace: number;
  crank: number;
  /** 1 pedalling … 0 a foot on the ground. */
  up: number;
  /** Where the way put it last, and how far contacts have moved it from there. */
  x: number; z: number; dx: number; dz: number;
  /** Seconds before it rings again. */
  hush: number;
  stop: 'light' | 'ahead' | null;
  /** The lane ends here, and nobody may ride back: waits to be out of sight. */
  last: boolean;
  /** How far to the right of its usual place it is, and wants to be, to pass somebody; seconds before it comes back. */
  lat: number; aside: number; until: number;
}

/** People on bicycles. They only ride on the protected lanes of the map, and turn back where a two-way lane ends. */
export class Cyclists {
  readonly group = new THREE.Group();
  readonly list: Cyclist[] = [];
  /** Most of them at once, and metres of lane around the player for each. */
  target = 18;
  spacing = 45;
  /** Share of them that is out: fewer at night and in the rain. */
  out = 1;
  onBell: (v: Vehicle) => void = () => {};
  /** Somebody is off their bicycle: thrown with a velocity, or on foot next to it. */
  onOff: (c: Cyclist, thrown: [number, number] | null) => void = () => {};
  height: (x: number, z: number) => number = () => 0;
  private crowds: Crowd[];
  private lanes: Edge[];
  private around: Edge[] = [];
  private metres = 0;
  private was = { x: Infinity, z: 0 };
  static readonly MAX = 24;

  constructor(private graph: StreetGraph, private fleet: Fleet, private traffic: Traffic, private random: () => number = Math.random) {
    this.lanes = graph.edges.filter(rideable);
    this.crowds = [false, true].map((long) => new Crowd(long, false, Cyclists.MAX));
    for (const c of this.crowds) this.group.add(c.mesh);
  }

  /** Half width of what crosses a street at one of its ends. */
  private cross(node: number, angle: number): number {
    return this.graph.nodes[node].out.reduce((m, o) => (Math.abs(Math.sin(along(o.pts, 0, 0).angle - angle)) > 0.5 ? Math.max(m, o.road.width / 2) : m), 0);
  }

  /** Where the lane of a street starts and stops: clear of both crossings. */
  private span(e: Edge): [number, number] {
    const clear = (node: number, a: number) => { const w = this.cross(node, a); return w ? w + LINE : 0.5; };
    return [clear(e.from, along(e.pts, 0, 0).angle), e.length - clear(e.to, along(e.pts, e.length, 0).angle)];
  }

  private back(e: Edge): Edge | null { return this.graph.nodes[e.to].out.find((o) => o.road === e.road && o.to === e.from && Math.abs(o.length - e.length) < 0.01 && rideable(o)) ?? null; }

  /** The next lane after a crossing, straight on more often than not. */
  private choose(e: Edge): Edge | null {
    const ways = this.graph.nodes[e.to].out.filter((o) => rideable(o) && o.to !== e.from && !this.traffic.closed.has(o));
    const a = along(e.pts, e.length, 0).angle, weight = (o: Edge) => 0.3 + 2.5 * Math.max(0, Math.cos(along(o.pts, 0, 0).angle - a));
    let r = this.random() * ways.reduce((s, o) => s + weight(o), 0);
    return ways.find((o) => (r -= weight(o)) <= 0) ?? ways[0] ?? null;
  }

  private put(c: Cyclist, x: number, z: number): void {
    const n = c.pts.length, l = n ? Math.hypot(x - c.pts[n - 2], z - c.pts[n - 1]) : 0;
    if (n && l < 0.02) return;
    c.dist.push(n ? c.dist[c.dist.length - 1] + l : 0);
    c.pts.push(x, z);
  }

  private follow(c: Cyclist, e: Edge, from: number, to: number): void {
    const o = bikeOffset(e), start = c.dist[c.dist.length - 1] ?? 0, n = Math.max(1, Math.ceil(to - from));
    for (let i = 0; i <= n; i++) { const p = along(e.pts, from + ((to - from) * i) / n, o); this.put(c, p.x, p.z); }
    c.legs.push({ from: start, to: c.dist[c.dist.length - 1], edge: e, s: from, node: -1, group: 0 });
    c.end = e;
  }

  /** A smooth way from the end of a lane, or from where it stands, to another place. */
  private join(c: Cyclist, a: number, to: { x: number; z: number; angle: number }, node: number, tight = false): void {
    const n = c.pts.length, x = c.pts[n - 2], z = c.pts[n - 1], dx = to.x - x, dz = to.z - z, start = c.dist[c.dist.length - 1];
    const ax = Math.cos(a), az = Math.sin(a), bx = Math.cos(to.angle), bz = Math.sin(to.angle), turn = ax * bz - az * bx, far = Math.hypot(dx, dz);
    let p = far * 0.4, q = p;
    if (ax * bx + az * bz < -0.5) p = q = tight ? 0.5 : 1.7; // turns back on the spot
    else if (Math.abs(turn) > 0.45) {
      // Keeps to the corner of both lanes, off the pavement.
      const u = (dx * bz - dz * bx) / turn, w = (dz * ax - dx * az) / -turn;
      if (u > 0.3 && w > 0.3) { p = u * 0.9; q = w * 0.9; }
    }
    const steps = Math.max(6, Math.ceil(far / 0.6));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, s = 1 - t, k0 = s * s * s, k1 = 3 * s * s * t, k2 = 3 * s * t * t, k3 = t * t * t;
      this.put(c, k0 * x + k1 * (x + ax * p) + k2 * (to.x - bx * q) + k3 * to.x, k0 * z + k1 * (z + az * p) + k2 * (to.z - bz * q) + k3 * to.z);
    }
    c.legs.push({ from: start, to: c.dist[c.dist.length - 1], edge: null, s: 0, node, group: signalGroup(a) });
  }

  /** Adds the next street to the way. */
  private extend(c: Cyclist): void {
    const from = c.end, a = along(from.pts, from.length, 0).angle;
    let e = from, next = this.choose(e);
    // Some streets are a few metres long, between two halves of the same crossing.
    for (let n = 0; next && n < 4; n++) {
      const [s, t] = this.span(next);
      if (t - s > 1) break;
      e = next;
      next = this.choose(e);
    }
    if (next) {
      const [s, t] = this.span(next);
      if (t - s > 1) {
        const crossing = this.cross(from.to, a) > 0;
        this.join(c, a, along(next.pts, s, bikeOffset(next)), crossing ? from.to : -1);
        this.follow(c, next, s, t);
        return;
      }
    }
    c.last = !this.turn(c, from, this.span(from)[1]);
  }

  /** Goes back the other way, from s metres in a street. False where that is not allowed. */
  private turn(c: Cyclist, e: Edge, s: number, tight = false): boolean {
    const o = this.back(e);
    if (!o) return false;
    const at = e.length - s, end = this.span(o)[1];
    this.join(c, along(e.pts, s, 0).angle, along(o.pts, at, bikeOffset(o)), -1, tight);
    this.follow(c, o, at, Math.max(at + 0.5, end));
    return true;
  }

  /** Point of the way, `lat` metres to its right. */
  private place(c: Cyclist, at: number, lat = 0): { x: number; z: number; angle: number } {
    const d = c.dist;
    let lo = 1, hi = d.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (d[m] < at) lo = m + 1; else hi = m; }
    const i = lo * 2, x = c.pts[i - 2], z = c.pts[i - 1], ux = c.pts[i] - x, uz = c.pts[i + 1] - z, t = Math.max(0, (at - d[lo - 1]) / (d[lo] - d[lo - 1]));
    const l = Math.hypot(ux, uz);
    return { x: x + ux * t - (uz / l) * lat, z: z + uz * t + (ux / l) * lat, angle: Math.atan2(uz, ux) };
  }

  /** Direction between both wheels, which smooths the corners of the line. */
  private heading(c: Cyclist, at: number): number {
    const a = this.place(c, Math.max(0, at - 0.5)), b = this.place(c, at + 0.5);
    return Math.atan2(b.z - a.z, b.x - a.x);
  }

  /** Puts somebody on a lane, s metres along a street. Null without room. */
  launch(e: Edge, s: number): Cyclist | null {
    const [from, to] = this.span(e), p = along(e.pts, s, bikeOffset(e));
    if (s < from || s > to - 12 || [...this.fleet.all].some((v) => Math.abs(v.x - p.x) < 9 && Math.abs(v.z - p.z) < 9 && v.distance(p.x, p.z) < (v.spec.leans ? 3 : 0.9))) return null;
    const driver = newDriver(e, s, 0, 1, 0), v = new Vehicle('bici', Math.floor(this.random() * paintCount('bici')), p.x, p.z, p.angle, true);
    v.driver = driver;
    v.mesh.rotation.order = 'YXZ';
    const c: Cyclist = {
      v, driver, pts: [], dist: [], at: 0, legs: [], end: e, kind: this.random() < 0.6 ? 0 : 2, tint: dress(this.random), pace: 3.9 + this.random() * 1.9,
      crank: this.random() * 6, up: 1, x: p.x, z: p.z, dx: 0, dz: 0, hush: 0, stop: null, last: false, lat: 0, aside: 0, until: 0,
    };
    this.follow(c, e, s, to);
    v.speed = c.pace * 0.8;
    this.fleet.add(v);
    this.list.push(c);
    return c;
  }

  private spawn(x: number, z: number, fresh: boolean): void {
    for (let n = 0; n < 20; n++) {
      const e = this.around[Math.floor(this.random() * this.around.length)], s = this.random() * e.length, p = along(e.pts, s, 0), d = Math.hypot(p.x - x, p.z - z);
      if (d < FAR && d > (fresh ? 8 : NEAR) && this.launch(e, s)) return;
    }
  }

  private retire(c: Cyclist): void {
    c.v.driver = null;
    this.fleet.remove(c.v);
  }

  update(dt: number, time: number, x: number, z: number, people: Obstacle[]): void {
    const moved = Math.hypot(x - this.was.x, z - this.was.z), fresh = moved > 60;
    if (moved > 20) {
      this.was = { x, z };
      this.around = this.lanes.filter((e) => e.length > 20 && Math.hypot((e.pts[0] + e.pts[e.pts.length - 2]) / 2 - x, (e.pts[1] + e.pts[e.pts.length - 1]) / 2 - z) < FAR + 40);
      this.metres = this.around.reduce((a, e) => a + e.length * (e.road.bikeBoth ? 0.5 : 1), 0);
    }
    const want = this.around.length ? Math.ceil(Math.min(this.target, Cyclists.MAX, this.metres / this.spacing) * this.out) : 0;
    for (let n = fresh ? want : 1; n > 0 && this.list.length < want; n--) this.spawn(x, z, fresh);
    const near = [...this.fleet.all].filter((v) => !v.fallen && Math.hypot(v.x - x, v.z - z) < DROP + 20);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i], { v } = c, d = Math.hypot(v.x - x, v.z - z);
      const off = v.driver !== c.driver, thrown = !off && (c.driver.stun > TOUGH || Math.hypot(c.dx, c.dz) > 1.2);
      if (off || thrown) {
        // Taken by the player, left because of a fire, or knocked over.
        this.list.splice(i, 1);
        v.driver = null;
        v.mesh.rotation.x = 0;
        this.onOff(c, thrown ? [v.vx, v.vz] : null);
      } else if (d > DROP || (c.driver.waited > (c.last ? 3 : 40) && d > (c.last ? 35 : 60))) { this.retire(c); this.list.splice(i, 1); } else this.step(c, dt, time, near, people);
    }
    this.draw();
  }

  private step(c: Cyclist, dt: number, time: number, near: Vehicle[], people: Obstacle[]): void {
    const { v, driver: d } = c;
    if (!c.last && c.dist[c.dist.length - 1] - c.at < 30) this.extend(c);
    while (c.legs[0].to < c.at - 3) {
      // Forget what is behind.
      const cut = c.dist.findIndex((l) => l >= c.at - 2) - 1;
      c.legs.shift();
      if (cut < 1) continue;
      const by = c.dist[cut];
      c.pts.splice(0, cut * 2);
      c.dist = c.dist.slice(cut).map((l) => l - by);
      for (const l of c.legs) { l.from -= by; l.to -= by; }
      c.at -= by;
    }
    c.dx = (c.dx + v.x - c.x) * Math.exp(-dt * 2.5);
    c.dz = (c.dz + v.z - c.z) * Math.exp(-dt * 2.5);

    d.stun -= dt;
    let want = d.hold || d.stun > 0 ? 0 : c.pace * (0.6 + 0.4 * this.traffic.pace), held = false;
    const slow = (speed: number, room: number) => { want = Math.min(want, Math.sqrt(speed * speed + 2 * (BRAKE * 0.6) * Math.max(0, room))); };
    // Bends
    for (let k = 0, a = this.heading(c, c.at); k < 9; k++) {
      const b = this.heading(c, c.at + k + 1), bend = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
      if (bend > 0.06) slow(Math.max(1.2, Math.sqrt(2.1 / bend)), k - 0.5);
      a = b;
    }
    if (c.last) slow(0, c.dist[c.dist.length - 1] - c.at - 0.3);
    // Lights, or the first to come at the other crossings
    d.urge = d.waited > 7 ? 3 : d.urge - dt; // waited long enough for a turn
    for (const l of c.legs) {
      let light = false;
      const room = l.from - c.at - v.spec.length / 2;
      if (l.node < 0 || room < (v.speed < 1.5 ? -0.85 : -0.3) || room > 16) continue;
      if (this.graph.nodes[l.node].signal) {
        const s = signalState(time, l.group);
        light = s === 2 || (s === 1 && (v.speed < 1.5 || room > v.speed ** 2 / (2 * BRAKE)));
      } else if (room < 4) light = !this.traffic.claim(l.node, v, (l.to - l.from) / Math.max(2, v.speed)) && d.urge <= 0;
      if (light) { slow(0, room - 0.2); held = true; }
    }
    // Whatever stands in the way, or will when the bicycle gets there
    let gap = Infinity, someone = false, soft = false;
    const pace = Math.max(1.5, v.speed), close = near.filter((o) => o !== v && Math.abs(o.x - v.x) < 32 && Math.abs(o.z - v.z) < 32);
    // Where two cyclists cross, always the same one goes first, and the other leaves room.
    const mate = (o: Vehicle) => o.kind === 'bici' && !!o.driver && Math.cos(o.heading - v.heading) < 0.9;
    const first = (o: Vehicle) => o.id > v.id && o.speed > 0.3 && mate(o);
    const folk = people.filter((p) => Math.abs(p.x - v.x) < 13 && Math.abs(p.z - v.z) < 13);
    const look = (k: number, lat: number) => {
      const p = this.place(c, c.at + k, lat), t = k / pace, o = close.find((e) => !first(e) && e.distance(p.x - e.vx * t, p.z - e.vz * t) < 0.36);
      return { o, q: o ? undefined : folk.find((e) => Math.hypot(e.x - p.x, e.z - p.z) < e.r + 0.42) };
    };
    let front: Vehicle | undefined;
    for (let k = 1.1; k < 11 && gap === Infinity; k += 0.6) {
      const { o, q } = look(k, c.aside);
      if (o || q) { front = o; gap = k - v.spec.length / 2; someone = !!q && !q.soft; soft = !!q?.soft || !!o && o.spec.leans && !o.driver && !o.rig; }
    }
    // A lane of an avenue is wide enough to pass somebody.
    c.until -= dt;
    const here = c.legs.find((l) => c.at <= l.to)?.edge, room = here && !here.road.bikeBoth ? (bikeWidth(here.road) - 0.25) / 2 - 0.5 : 0;
    const free = (lat: number) => { for (let k = 0; k < 9; k += 0.6) { const { o, q } = look(k, lat); if (o || q) return false; } return true; };
    if (!room) c.aside = 0;
    else if (gap < 8 && !held && c.until < 4 && (front?.kind !== 'bici' || front.speed < c.pace - 0.4)) {
      const to = [-room, room, 0].filter((l) => Math.abs(l - c.aside) > 0.4).find(free);
      if (to !== undefined) { c.aside = to; c.until = 6; gap = Infinity; someone = false; }
    } else if (c.aside && c.until < 0 && free(0)) c.aside = 0;
    d.nudge -= dt;
    if (soft && d.waited > 4) d.nudge = 4;
    if (soft && d.nudge > 0) want = Math.min(want, 1.2); // pushes it aside
    else if (gap < Infinity) slow(0, gap - 0.7);
    c.stop = held ? 'light' : gap < 3 ? 'ahead' : null;
    d.ahead = c.stop === 'ahead' ? front ?? null : null;
    c.hush -= dt;
    if (someone && gap < 6 && c.hush < 0) { c.hush = 4 + this.random() * 4; this.onBell(v); }

    d.waited = v.speed < 0.3 && !d.hold ? d.waited + dt : 0;
    const leg = c.legs.find((l) => c.at <= l.to) ?? c.legs[c.legs.length - 1];
    if (leg.node >= 0 && v.speed > 0.5) this.traffic.claim(leg.node, v, 0.6); // keeps its turn until it is through
    if (leg.edge) { d.edge = leg.edge; d.s = leg.s + c.at - leg.from; }
    if (leg.edge?.road.bikeBoth && c.stop === 'ahead' && d.waited > 9) {
      // No way through: turns back.
      const e = leg.edge, a = this.heading(c, c.at), here = this.place(c, c.at), s = d.s;
      Object.assign(c, { pts: [], dist: [], legs: [], at: 0 });
      this.put(c, here.x - Math.cos(a), here.z - Math.sin(a));
      this.put(c, here.x, here.z);
      c.at = 1;
      if (e.length - s > this.span(this.back(e)!)[1] - 1) this.extend(c); else this.turn(c, e, s, true);
      d.waited = 0;
    }

    // Stands in the way of another who waits for it, a car even: walks the bicycle backwards.
    const behind = this.place(c, c.at - 1.5);
    const yields = c.at > 2 && d.waited > 1.5 && close.some((o) => (o.id < v.id && mate(o) && o.driver!.waited > 1 && o.distance(v.x, v.z) < 2.6) || (d.waited > 3 && o === front && o.driver?.ahead === v && o.driver.waited > 2)) && close.every((o) => o.distance(behind.x, behind.z) > 0.35);
    d.back = yields ? 0.8 : d.back - dt;

    let speed = Math.max(0, v.speed);
    speed += Math.max(-BRAKE * 1.6 * dt, Math.min(ACCEL * dt, want - speed));
    if (speed < 0.06 && want < 0.06) speed = 0;
    if (d.back > 0) speed = -0.5;
    c.at = Math.max(0.6, c.at + speed * dt);
    // Moves sideways no faster than a bicycle can.
    const drift = Math.max(-1, Math.min(1, (c.aside - c.lat) * 2)) * Math.min(0.8, speed * 0.35);
    c.lat += drift * dt;
    const p = this.place(c, c.at, c.lat), h = this.heading(c, c.at) + Math.atan2(drift, Math.max(speed, 1)), rate = Math.atan2(Math.sin(h - v.heading), Math.cos(h - v.heading)) / Math.max(dt, 1e-3);
    c.x = v.x = p.x + c.dx;
    c.z = v.z = p.z + c.dz;
    v.heading = h;
    v.pull = (speed - v.speed) / Math.max(dt, 1e-3);
    v.speed = speed;
    v.sway = rate * speed;
    c.up += ((speed > 0.5 ? 1 : 0) - c.up) * Math.min(1, dt * 5);
    // Nobody pedals while braking.
    if (v.pull > -0.5) c.crank -= (speed * dt) / 0.72;
    pedal(v.mesh, speed * dt, c.crank);
    // Leans into bends, and on the left foot at a stop.
    const lean = Math.max(-0.4, Math.min(0.4, Math.atan(v.sway / 9.81))) - 0.11 * (1 - c.up);
    v.mesh.rotation.x += (lean - v.mesh.rotation.x) * Math.min(1, dt * 6);
    v.place(this.height(v.x, v.z));
  }

  private draw(): void {
    const n = [0, 0], saddle = new THREE.Matrix4().makeTranslation(-0.24, 0.0, 0), m = new THREE.Matrix4();
    for (const c of this.list) {
      const k = c.kind ? 1 : 0;
      c.v.mesh.updateMatrix();
      this.crowds[k].set(n[k]++, m.multiplyMatrices(c.v.mesh.matrix, saddle), [c.crank, c.up, 0, 10], c.tint);
    }
    this.crowds.forEach((o, k) => o.show(n[k]));
  }
}
