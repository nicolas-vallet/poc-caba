import * as THREE from 'three';
import { signalGroup, signalState } from '../world/sky';
import { night } from '../world/materials';
import { type Fleet, REACH, Vehicle } from './fleet';
import { resolve, touch } from './physics';
import type { BusNetwork, BusRoute, BusStop } from './buses';
import { BIKE_LANE, laneCount, type Road } from '../map/roads';
import { along, type Edge, progress, type StreetGraph } from './graph';
import { paintCount } from './models';
import type { VehicleKind } from './specs';

const NEAR = 75, FAR = 210, DROP = 260;
/** How far ahead a horn is obeyed, m. */
const EARSHOT = 32;
/** Speed limits of the City, which nobody exceeds because of a horn: avenues, streets, m/s. */
const LIMIT = [60 / 3.6, 40 / 3.6];

/** What a moving vehicle is up to. */
export interface Driver {
  edge: Edge;
  next: Edge | null;
  s: number;
  lane: number;
  nextLane: number;
  waited: number;
  /** Seconds to stay put after a collision. */
  stun: number;
  temper: number;
  /** Seconds left to back away from what blocks it. */
  back: number;
  /** Knocked off its lane: watch out for walls until it is back on it. */
  astray: boolean;
  /** Streets to follow, for a bus or a taxi with a passenger. */
  plan: Edge[] | null;
  leg: number;
  bus: Service | null;
  /** Where the taxi takes its passenger: distance along the last street. */
  goal: number | null;
  arrived: boolean;
  /** Someone is getting in or out: stay put. */
  hold: boolean;
  /** Seconds left of hurry, after a horn behind. */
  urge: number;
  /** What keeps it from moving on: a light, a full street beyond the crossing, or what stands in front. */
  stop: 'light' | 'exit' | 'ahead' | null;
  /** The vehicle in front of it, when that is what stops it. */
  ahead: Vehicle | null;
  /** Seconds before it may use its horn again, and how often it did without result. */
  hush: number;
  honks: number;
  /** Seconds left to push slowly what has fallen on the road. */
  nudge: number;
  /** Seconds before it may change lanes again. */
  settled: number;
  /** Goes through red lights once the crossing is clear. */
  bold?: boolean;
  /** The street whose light it has decided to ignore. */
  dash?: Edge;
}

/** A driver who has just set off. */
export const newDriver = (edge: Edge, next: Edge | null, s: number, lane: number, temper: number, hush: number): Driver => ({
  edge, next, s, lane, nextLane: 0, waited: 0, stun: 0, back: 0, astray: false, temper,
  plan: null, leg: 0, bus: null, goal: null, arrived: false, hold: false,
  urge: 0, stop: null, ahead: null, hush, honks: 0, settled: 0, nudge: 0,
});

/** A bus at work: its route, the next stop, and how long it still waits there. */
export interface Service { route: BusRoute; call: number; dwell: number; /** True while the doors are open at a stop. */ open: boolean }

/** Something traffic must not run over: x, z, radius. */
export type Obstacle = { x: number; z: number; r: number; /** A thing, which can be pushed aside. */ soft?: boolean };

/** Lanes that the traffic has in one direction: the left one may belong to the bicycles. */
const mineOf = (r: Road) => (r.oneway === 0 ? Math.floor(laneCount(r) / 2) : Math.max(1, laneCount(r) - (r.bike && !r.bikeBoth ? 1 : 0)));

/** Distance from the axis of the street, to the right of travel. */
export function laneOffset(e: Edge, bus: boolean, pick: number): number {
  const { width: w, oneway, cls } = e.road;
  if (cls === 'residential' || cls === 'living_street') {
    if (oneway === 0) return w / 4;
    // Cycle lane on the left, parked cars on the right: the middle of what is left.
    if (e.road.bike) return (BIKE_LANE - 2.1) / 2;
    // Cars are parked on one side only where the street is under 9 m.
    return w >= 7 && w < 9 ? (e.reversed ? 0.95 : -0.95) : 0;
  }
  const step = w / laneCount(e.road), mine = mineOf(e.road);
  const k = bus ? 0 : Math.min(mine - 1, Math.floor(pick * mine));
  return w / 2 - step * (k + 0.5) - (k === 0 ? 0.1 : 0);
}

/** Lanes that go the same way as the street is travelled, from the right-hand kerb. */
function lanesOf(e: Edge): number[] {
  const { cls } = e.road, mine = mineOf(e.road);
  if (cls === 'residential' || cls === 'living_street') return [];
  return Array.from({ length: mine }, (_, k) => laneOffset(e, false, (k + 0.5) / mine));
}

export class Traffic {
  readonly group = new THREE.Group();
  readonly cars: Vehicle[] = [];
  target = 46;
  /** How many of them are buses on their line. */
  buses = 9;
  /** The vehicle that carries the player: never taken off the streets. */
  keep: Vehicle | null = null;
  /** Vehicles that somebody follows: never taken off the streets either, whatever the distance. */
  readonly watched = new Set<Vehicle>();
  /** 1 on a dry road, less in the rain: slower, and further apart. */
  pace = 1;
  private beams: THREE.InstancedMesh;
  private owner = new Map<number, { v: Vehicle; until: number }>();
  /** Who goes first when two vehicles meet. */
  private rank = new Map<Vehicle, number>();
  /** Who is in each street. */
  private inside = new Map<Edge, Vehicle[]>();
  /** Streets cut by a fire: nobody turns into them if there is another way, and nobody disappears in front of them. */
  closed = new Set<Edge>();
  /** Somebody sounds the horn; `long` for an angry one. */
  onHonk: (v: Vehicle, long: boolean) => void = () => {};
  /** When the last horns of the drivers were heard. */
  private heard: number[] = [];
  private clock = 0;
  private started = false;
  private was = { x: 0, z: 0 };

  constructor(private graph: StreetGraph, private fleet: Fleet, private random: () => number = Math.random, readonly network: BusNetwork | null = null) {
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), beamMaterial(), 90);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.group.add(this.beams);
  }

  private choose(e: Edge): Edge | null {
    const ways = this.graph.nodes[e.to].out.filter((o) => o.drivable && o.to !== e.from), open = ways.filter((o) => !this.closed.has(o)), out = open.length ? open : ways;
    if (!out.length) return null;
    const a = along(e.pts, e.length, 0).angle;
    const weight = (o: Edge) => 0.25 + Math.max(0, Math.cos(along(o.pts, 0, 0).angle - a)) * 3 + o.road.width * 0.06;
    let r = this.random() * out.reduce((s, o) => s + weight(o), 0);
    for (const o of out) if ((r -= weight(o)) <= 0) return o;
    return out[0];
  }

  private spawn(x: number, z: number): void {
    for (let n = 0; n < 24; n++) {
      const e = this.graph.edges[Math.floor(this.random() * this.graph.edges.length)];
      if (!e.drivable || e.length < 24) continue;
      // Avenues carry most of the traffic.
      if (e.road.cls === 'residential' && this.random() < 0.62) continue;
      const s = 8 + this.random() * (e.length - 20), big = e.road.width > 10.5, r = this.random();
      const kind: VehicleKind = big && r < 0.13 && !this.network ? 'colectivo' : r < 0.17 && e.road.width > 8 ? 'camion' : r < 0.37 ? 'taxi' : 'auto';
      const pick = this.random(), lane = laneOffset(e, kind === 'colectivo', pick), p = along(e.pts, s, lane);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > FAR || d < (this.started ? NEAR : 16)) continue;
      if (this.taken(p.x, p.z, 9)) continue;
      const v = new Vehicle(kind, Math.floor(this.random() * paintCount(kind)), p.x, p.z, p.angle, true);
      this.start(v, e, s, lane, this.choose(e));
      return;
    }
  }

  /** Puts a vehicle on the move at a given place of a street, if there is room. */
  launch(kind: VehicleKind, paint: number, e: Edge, s: number): Vehicle | null {
    const lane = laneOffset(e, false, this.random()), p = along(e.pts, s, lane);
    if (this.taken(p.x, p.z, 11)) return null;
    const v = new Vehicle(kind, paint, p.x, p.z, p.angle, true);
    this.start(v, e, s, lane, this.choose(e));
    return v;
  }

  private taken(x: number, z: number, gap: number): boolean {
    return [...this.fleet.all].some((v) => Math.abs(v.x - x) < 16 && Math.abs(v.z - z) < 16 && v.distance(x, z) < (v.driver ? gap : 1.6));
  }

  private start(v: Vehicle, edge: Edge, s: number, lane: number, next: Edge | null): Driver {
    const d = v.driver = newDriver(edge, next, s, lane, 0.85 + this.random() * 0.3, 2 + this.random() * 4);
    if (next) d.nextLane = laneOffset(next, v.kind === 'colectivo', this.random());
    if (!this.fleet.all.has(v)) { this.fleet.add(v); v.speed = 5; }
    this.cars.push(v);
    return d;
  }

  /** Puts a bus on its line. */
  private serve(route: BusRoute, leg: number, s: number): Vehicle | null {
    const e = route.edges[leg], lane = laneOffset(e, true, 0), p = along(e.pts, s, lane);
    if (this.taken(p.x, p.z, 13)) return null;
    const v = new Vehicle('colectivo', 0, p.x, p.z, p.angle, true, route.line);
    const d = this.start(v, e, s, lane, route.edges[leg + 1] ?? null);
    d.plan = route.edges;
    d.leg = leg;
    const call = route.calls.findIndex((c) => c.leg > leg || (c.leg === leg && c.s > s + 12));
    d.bus = { route, call: call < 0 ? route.calls.length : call, dwell: 0, open: false };
    return v;
  }

  private spawnBus(x: number, z: number): void {
    const list = this.network!.routes.filter((r) => r.edges.length);
    for (let n = 0; n < 24; n++) {
      // The busiest lines come most often, as in the timetable.
      let pick = this.random() * list.reduce((a, r) => a + r.trips, 0);
      const r = list.find((o) => (pick -= o.trips) <= 0) ?? list[0];
      const leg = Math.floor(this.random() * Math.max(1, r.edges.length - 1)), e = r.edges[leg];
      if (e.length < 30) continue;
      const s = 10 + this.random() * (e.length - 24), p = along(e.pts, s, 0), d = Math.hypot(p.x - x, p.z - z);
      if (d > FAR || d < (this.started ? NEAR : 20)) continue;
      if (this.serve(r, leg, s)) return;
    }
  }

  /** Makes sure that a bus is on its way to a stop where the player waits. */
  summon(stop: BusStop, x: number, z: number): void {
    if (!stop.routes.length) return;
    const due = this.cars.some((v) => {
      const b = v.driver?.bus;
      return b && b.route.calls.some((c, i) => c.stop === stop && i >= b.call) && Math.hypot(v.x - x, v.z - z) < 260;
    });
    if (due) return;
    const r = stop.routes[Math.floor(this.random() * stop.routes.length)], call = r.calls.find((c) => c.stop === stop)!;
    let left = 110 + this.random() * 60, leg = call.leg, s = call.s - left;
    while (s < 8 && leg > 0) s += r.edges[--leg].length;
    left = s;
    if (left < 8) return;
    const p = along(r.edges[leg].pts, s, 0);
    if (Math.hypot(p.x - x, p.z - z) > 55) this.serve(r, leg, Math.min(s, r.edges[leg].length - 12));
  }

  /** Sends a taxi to a place. False when there is no way to it. */
  hire(v: Vehicle, x: number, z: number): boolean {
    const here = v.driver ? { edge: v.driver.edge, s: v.driver.s } : this.graph.closest(v.x, v.z, v.heading), there = this.graph.closest(x, z);
    if (!here || !there) return false;
    const plan = this.graph.route(here, there);
    if (!plan) return false;
    const d = v.driver ?? this.start(v, here.edge, here.s, laneOffset(here.edge, false, 1), null);
    Object.assign(d, { plan, leg: 0, next: plan[1] ?? null, goal: Math.min(there.edge.length - 8, Math.max(8, there.s)), arrived: false, hold: false, waited: 0 });
    d.nextLane = d.next ? laneOffset(d.next, false, this.random()) : 0;
    return true;
  }

  /** A hurried driver, who respects the speed limits better than the lights, takes this vehicle to a place, in view of somebody who follows. False when there is no way. */
  depart(v: Vehicle, x: number, z: number): boolean {
    if (!this.hire(v, x, z)) return false;
    Object.assign(v.driver!, { temper: 1.25, bold: true });
    this.watched.add(v);
    return true;
  }

  /** Nobody follows it any more; `gone` when it leaves the streets for good. */
  forget(v: Vehicle, gone: boolean): void {
    this.watched.delete(v);
    if (!gone) return this.free(v);
    v.driver = null;
    const i = this.cars.indexOf(v);
    if (i >= 0) this.cars.splice(i, 1);
  }

  /** The passenger leaves: the vehicle goes back to its business. */
  free(v: Vehicle): void {
    const d = v.driver;
    if (!d) return;
    d.hold = false;
    if (d.bus) return;
    Object.assign(d, { plan: null, goal: null, arrived: false, bold: false });
    d.next = this.choose(d.edge);
    d.nextLane = d.next ? laneOffset(d.next, false, this.random()) : 0;
  }

  /**
   * A horn: those in front, going the same way, hurry for a few seconds. They drive faster (never
   * above the limit), follow closer, start sooner and pass what blocks their lane. They still stop
   * at red lights and for people, and never enter a crossing they cannot leave.
   */
  honk(v: Vehicle, seconds = 4): void {
    const c = Math.cos(v.heading), s = Math.sin(v.heading), reach = EARSHOT * (v.spec.mass > 5000 ? 1.3 : v.kind === 'bici' ? 0.35 : 1);
    for (const o of this.cars) {
      const dx = o.x - v.x, dz = o.z - v.z, f = dx * c + dz * s, l = Math.abs(-dx * s + dz * c);
      if (o === v || !o.driver || f < 0 || f > reach || l > 2.5 + f * 0.25 || Math.cos(o.heading - v.heading) < 0.3) continue;
      o.driver.urge = Math.max(o.driver.urge, seconds);
    }
  }

  /** Does the queue in front of a driver wait for a good reason? Returns how long that queue is, 0 if patience is due. */
  private complaint(v: Vehicle, time: number): number {
    let d = v.driver!;
    for (let n = 1; n < 9; n++) {
      if (d.stop !== 'ahead') return 0;
      const o = d.ahead;
      if (!o) return n; // somebody on foot
      if (o.driver) {
        if (o.driver.hold || o.driver.arrived || o.driver.bus?.open || o.damage.health < 0.15) return n;
        d = o.driver;
        continue;
      }
      // The player, or an abandoned vehicle. At a red light it is right to wait.
      const node = this.graph.nodes[d.edge.to];
      return node.signal && signalState(time, signalGroup(along(d.edge.pts, d.s, 0).angle)) > 0 && d.edge.length - progress(d.edge.pts, o.x, o.z) < 45 ? 0 : n;
    }
    return 0; // a long queue: one more horn would not help
  }

  /** Drivers lose patience too, a few at a time. */
  private grumble(v: Vehicle, d: Driver, dt: number, time: number): void {
    d.hush -= dt;
    if (v.speed > 2) d.honks = 0;
    if (d.hush > 0 || d.honks > 2 || v.siren || d.waited < 3 * d.temper) return;
    this.heard = this.heard.filter((t) => this.clock - t < 10);
    if (this.heard.length > 3 || this.clock - (this.heard[this.heard.length - 1] ?? -9) < 1.3) { d.hush = 0.5 + this.random(); return; }
    const n = this.complaint(v, time);
    // Only the first ones behind the obstacle see what it is about.
    if (!n || n > 2) { d.hush = 2; return; }
    d.hush = 5 + this.random() * 7;
    d.honks++;
    this.heard.push(this.clock);
    this.honk(v, 3);
    this.onHonk(v, d.honks > 1);
  }

  /** Moves over when its lane is blocked and the next one is free. */
  private pass(v: Vehicle, d: Driver, solid: Vehicle[]): boolean {
    const lanes = lanesOf(d.edge), a = along(d.edge.pts, d.s, 0).angle, c = Math.cos(a), s = Math.sin(a);
    const free = lanes.filter((l) => Math.abs(l - d.lane) > 1.5 && Math.abs(l - d.lane) < 4.6).find((l) => solid.every((o) => {
      if (o === v) return true;
      const dx = o.x - v.x, dz = o.z - v.z, f = dx * c + dz * s, side = -dx * s + dz * c - (l - d.lane), same = Math.abs(Math.cos(o.heading - a));
      const long = (o.spec.length * same + o.spec.width * (1 - same) + v.spec.length) / 2, wide = (o.spec.width * same + o.spec.length * (1 - same) + v.spec.width) / 2;
      return Math.abs(side) > wide + 0.3 || f > long + 9 || f < -long - 3 - Math.max(0, o.speed) * 2;
    }));
    if (free === undefined) return false;
    d.lane = free;
    d.settled = 6;
    return true;
  }

  /** Somebody else on the road wants to go through a crossing without lights: true when it is their turn. */
  claim(node: number, v: Vehicle, seconds: number): boolean {
    const o = this.owner.get(node);
    if (o && o.v !== v && o.until > this.clock && o.v.driver && o.v.driver.edge !== v.driver?.edge) return false;
    this.owner.set(node, { v, until: this.clock + seconds });
    return true;
  }

  private retire(v: Vehicle): void {
    v.driver = null;
    this.fleet.remove(v);
  }

  update(dt: number, time: number, x: number, z: number, people: Obstacle[]): void {
    this.clock += dt;
    // Carried far away by the map: fill the streets again at once.
    if (Math.hypot(x - this.was.x, z - this.was.z) > 60) this.started = false;
    this.was = { x, z };
    if (this.network) {
      let on = this.cars.filter((v) => v.driver?.bus).length;
      for (let n = 0; on < this.buses && n < (this.started ? 1 : 40); n++) { this.spawnBus(x, z); on = this.cars.filter((v) => v.driver?.bus).length; }
    }
    for (let n = 0; this.cars.length < this.target && n < (this.started ? 2 : 200); n++) this.spawn(x, z);
    this.started = true;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.cars[i];
      if (!v.driver) this.cars.splice(i, 1); // taken by the player
      else if (v === this.keep || this.watched.has(v)) continue;
      else if (Math.hypot(v.x - x, v.z - z) > DROP || v.driver.waited > 45 && (v.driver.goal === null || v.kind === 'ambulancia') && !v.driver.hold && !(this.closed.size && Math.hypot(v.x - x, v.z - z) < 90)) { this.retire(v); this.cars.splice(i, 1); }
    }
    const solid = [...this.fleet.all].filter((v) => Math.hypot(v.x - x, v.z - z) < DROP + 20);
    // Everybody gives way to a siren.
    this.rank = new Map(this.cars.map((v, i) => [v, v.siren ? i - 1000 : i]));
    this.inside.clear();
    for (const v of this.cars) { const e = v.driver!.edge, l = this.inside.get(e); if (l) l.push(v); else this.inside.set(e, [v]); }
    for (const v of this.cars) this.step(v, v.driver!, dt, time, solid, people);
    // Close to the player the physics takes care of contacts; further away this is enough.
    for (const v of this.cars)
      for (const o of solid) {
        if (o.id <= v.id || Math.abs(o.x - v.x) > 14 || Math.abs(o.z - v.z) > 14 || Math.hypot(v.x - x, v.z - z) < REACH) continue;
        const c = touch(v, o);
        if (c) { resolve(v, o, c, 0); v.place(); o.place(); }
      }
    this.light();
  }

  private step(v: Vehicle, d: Driver, dt: number, time: number, solid: Vehicle[], people: Obstacle[]): void {
    if (d.stun > 0) {
      d.stun -= dt;
      d.astray = true;
      if (d.stun <= 0) v.speed = Math.max(0, v.speed);
      return;
    }
    if (v.damage.health < 0.15) { v.speed = 0; d.waited += dt; return; } // wrecked
    d.s = progress(d.edge.pts, v.x, v.z);
    d.urge -= dt;
    d.settled -= dt;
    if (d.next && this.closed.has(d.next) && !d.plan && d.edge.length - d.s > 14) {
      const other = this.choose(d.edge);
      if (other && other !== d.next && !this.closed.has(other)) { d.next = other; d.nextLane = laneOffset(other, false, this.random()); }
    }
    const hurry = d.urge > 0;
    const half = v.spec.length / 2, left = d.edge.length - d.s, node = this.graph.nodes[d.edge.to];
    const cls = d.edge.road.cls;
    let want = (cls === 'residential' || cls === 'living_street' ? 8.3 : 13) * d.temper * (v.siren ? 1.3 : v.kind === 'auto' || v.kind === 'taxi' ? 1 : 0.8) * this.pace;

    if (hurry) want = Math.max(want, Math.min(want * 1.3, LIMIT[cls === 'residential' || cls === 'living_street' ? 1 : 0] * this.pace));

    // Slow down for the bend that comes.
    const a = along(d.edge.pts, d.s, 0).angle, b = d.next ? along(d.next.pts, 0, 0).angle : a;
    const bend = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    if (bend > 0.5) want = Math.min(want, Math.sqrt(4.2 ** 2 + 2 * 2.2 * Math.max(0, left - 6)));
    if (!d.next && d.goal === null) want = Math.min(want, Math.sqrt(4 * Math.max(0, left - 12)));
    let kerb = 0;
    if (d.hold) want = 0;
    if (d.goal !== null && d.leg === d.plan!.length - 1) {
      const to = d.goal - d.s;
      want = Math.min(want, Math.sqrt(2 * 1.8 * Math.max(0, to - 0.3)));
      if (to < 28) kerb = 1;
      if (to < 1.2) { d.arrived = true; want = 0; }
    }
    if (d.bus) {
      const call = d.bus.route.calls[d.bus.call];
      if (d.bus.open) {
        want = 0;
        kerb = 1;
        d.waited = 0;
        if ((d.bus.dwell -= hurry && v !== this.keep ? dt * 2 : dt) <= 0) { d.bus.open = false; d.bus.call++; }
      } else if (call?.leg === d.leg) {
        // The front door stops in front of the pole.
        const to = Math.max(6, call.s - half + 1.2) - d.s;
        if (to < 32) kerb = 1;
        want = Math.min(want, Math.sqrt(2 * 1.5 * Math.max(0, to - 0.1)));
        if (to < 0.5 && v.speed < 0.6) { d.bus.open = true; d.bus.dwell = 6 + this.random() * 4; }
      } else if (call && call.leg < d.leg) d.bus.call++;
    }

    // Lights, or the first to come at the other crossings.
    const line = left - node.half - 3.2 - half;
    let hold = false, full = false;
    if (node.out.length > 2 && line > -2.5) {
      if (node.signal) {
        const st = signalState(time, signalGroup(a));
        hold = st === 2 || (st === 1 && line > v.speed * 1.1);
      }
      // Nobody enters a crossing without room to leave it: that is how a jam spreads.
      if (!hold && d.next && line > -1 && line < 14) {
        const room = v.spec.length + node.half + 2;
        full = this.inside.get(d.next)?.some((o) => o !== v && o.speed < 1.5 && o.driver!.s - o.spec.length / 2 < room && Math.abs(o.driver!.lane - d.nextLane) < 2.2) ?? false;
        hold = full;
      }
      if (!node.signal && !hold && line < 12) {
        const o = this.owner.get(d.edge.to);
        if (o && o.v !== v && o.until > this.clock && o.v.driver && o.v.driver.edge !== d.edge) hold = d.waited < (hurry ? 2.5 : 5);
        if (!hold) this.owner.set(d.edge.to, { v, until: this.clock + 2.6 });
      }
    }
    if (d.bold && hold && !full && d.waited > 1.5) d.dash = d.edge;
    if (hold && (v.siren || (d.dash === d.edge && !full))) {
      // A siren goes through the red light, slowly, once nobody crosses; so does a driver without patience.
      hold = solid.some((o) => o !== v && Math.hypot(o.vx, o.vz) > 1.5 && Math.abs(Math.cos(o.heading - v.heading)) < 0.7 && Math.hypot(o.x - node.x, o.z - node.z) < node.half + 9);
      want = Math.min(want, 4.5);
    }
    if (hold) want = Math.min(want, Math.sqrt(2 * 3 * Math.max(0, line - 0.4)));

    // Whatever stands in the way.
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    let gap = Infinity, front: Vehicle | null = null;
    const look = (ox: number, oz: number, reach: number, wide: number, o: Vehicle | null = null) => {
      const dx = ox - v.x, dz = oz - v.z, f = dx * c + dz * s, l = Math.abs(-dx * s + dz * c);
      if (f > 0 && f < 34 && l < v.spec.width / 2 + wide) { const g = f - half - reach; if (g < gap) { gap = g; front = o; } }
    };
    const mine = this.rank.get(v) ?? 0;
    for (const o of solid) {
      if (o === v || Math.abs(o.x - v.x) > 36 || Math.abs(o.z - v.z) > 36) continue;
      const along_ = Math.abs(Math.cos(o.heading - v.heading));
      // Vehicles coming the other way pass by, parked ones only matter if they stick out.
      const same = Math.cos(o.heading - v.heading);
      if (o.driver && same < -0.7) continue;
      const urgent = o.siren && !o.driver;
      // Bicycles on the move go first: they come from a lane of their own.
      const first = o.kind === 'bici' || (this.rank.get(o) ?? 1e9) < mine;
      const reach = (o.spec.length * along_ + o.spec.width * (1 - along_)) / 2, wide = (o.spec.width * along_ + o.spec.length * (1 - along_)) / 2;
      look(o.x, o.z, reach, wide + (o.driver ? 0.15 : 0.02), o);
      // Give way to what will be there in a moment.
      if ((o.driver && first || urgent) && same < 0.97 && o.speed > 0.5)
        for (const t of [0.6, 1.2]) look(o.x + Math.cos(o.heading) * o.speed * t, o.z + Math.sin(o.heading) * o.speed * t, reach, wide + 0.2, o);
    }
    d.nudge -= dt;
    for (const p of people) {
      if (!p.soft) { look(p.x, p.z, p.r, p.r + 0.35); continue; }
      if (Math.abs(p.x - v.x) > 36 || Math.abs(p.z - v.z) > 36) continue;
      const was = gap;
      look(p.x, p.z, p.r, p.r);
      if (gap === was) continue;
      if (d.nudge <= 0 && d.waited > 5) d.nudge = 5;
      if (d.nudge > 0) { gap = was; want = Math.min(want, 2); }
    }
    if (gap < 34) want = Math.min(want, Math.sqrt(2 * 3.4 * this.pace ** 2 * Math.max(0, gap - (hurry ? 1.6 : 2.1))));
    const blocked = gap < 3 && !hold && !d.hold && !d.arrived && !d.bus?.open;
    d.waited = v.speed < 0.3 && !d.hold && !d.arrived ? d.waited + dt : 0;
    d.stop = hold ? (full ? 'exit' : 'light') : gap < 4 && v.speed < 0.6 ? 'ahead' : null;
    d.ahead = d.stop === 'ahead' ? front : null;
    // A parked car, a bus at its stop, a wreck: go round it when there is another lane.
    const block = front as Vehicle | null, stuck = block && gap < 12 && (!block.driver || block.driver.hold || block.driver.arrived || block.driver.bus?.open || block.damage.health < 0.15) && Math.abs(block.speed) < 0.5;
    if (stuck && !hold && !kerb && !d.hold && d.settled <= 0 && line > 9 && v.speed < 4 && (hurry || d.waited > 2.5)) {
      if (!this.pass(v, d, solid)) d.settled = 1;
      else if (gap < 4.5) d.back = 1.5;
    }
    this.grumble(v, d, dt, time);
    // In a queue one waits; there is nothing to go round.
    const queue = block?.driver && Math.cos(block.heading - v.heading) > 0.8 && block.driver.ahead !== v && block.damage.health >= 0.15;
    // Face to face with something that does not move: back off and try again. Not everybody at once.
    if (blocked && !queue && d.waited > 7 + Math.abs(mine % 5) * 1.5 && gap < 2.3) d.back = 1.6;

    // Aim at a point further along the path.
    const side = (lane: number, e: Edge) => (kerb ? e.road.width / 2 - v.spec.width / 2 - 0.28 : lane);
    const pace = Math.max(0, v.speed), ahead = v.spec.wheelbase * 1.35 + pace * 0.45, at = d.s + ahead;
    const t = at <= d.edge.length || !d.next ? along(d.edge.pts, Math.min(at, d.edge.length), side(d.lane, d.edge)) : along(d.next.pts, at - d.edge.length, d.nextLane);
    const turn = Math.atan2(t.z - v.z, t.x - v.x) - v.heading, err = Math.atan2(Math.sin(turn), Math.cos(turn));
    const axis = along(d.edge.pts, d.s, side(d.lane, d.edge)), off = -(v.x - axis.x) * Math.sin(axis.angle) + (v.z - axis.z) * Math.cos(axis.angle);
    if (d.astray && Math.abs(off) < 0.7 && Math.abs(err) < 0.3) d.astray = false;
    let speed = v.speed;
    if (d.back > 0) {
      // Room behind?
      const rear = solid.some((o) => o !== v && o.distance(v.x - c * (half + 1.2), v.z - s * (half + 1.2)) < v.spec.width / 2);
      d.back -= dt;
      speed = rear ? 0 : Math.max(-1.6, speed - 2.5 * dt);
      v.heading += Math.max(-0.5, Math.min(0.5, err)) * -speed * 0.35 * dt;
      if (d.back <= 0) d.waited = 0;
    } else {
      speed += Math.max(-7.5 * dt, Math.min((v.kind === 'auto' || v.kind === 'taxi' || v.siren ? 2.6 : 1.5) * (hurry ? 1.4 : 1) * v.damage.power * dt, want - speed));
      if (Math.abs(speed) < 0.05 && want < 0.05) speed = 0;
      const max = (pace / v.spec.wheelbase) * Math.tan(v.spec.lock), rate = Math.max(-max, Math.min(max, (2 * pace * Math.sin(err)) / ahead));
      v.steer += (Math.atan((rate * v.spec.wheelbase) / Math.max(pace, 1)) - v.steer) * Math.min(1, dt * 6);
      v.heading += rate * dt;
      v.sway = rate * pace;
    }
    v.pull = (speed - v.speed) / dt;
    v.speed = speed;
    v.x += v.vx * dt;
    v.z += v.vz * dt;
    // A parked taxi leaves the kerb by easing sideways into its lane.
    if (Math.abs(off) > 0.5 && pace < 2.5 && want > 0 && !kerb && Math.abs(err) < 1.2 && gap < 9) {
      const k = Math.sign(-off) * Math.min(1, Math.abs(off)) * 0.9 * dt;
      v.x -= Math.sin(axis.angle) * k;
      v.z += Math.cos(axis.angle) * k;
    }
    v.place();
    if (left < Math.max(1.5, bend > 0.5 ? 3 : 1.5) && d.next) {
      const e = d.next;
      d.leg++;
      Object.assign(d, { edge: e, next: d.plan ? d.plan[d.leg + 1] ?? null : this.choose(e), lane: d.nextLane });
      d.nextLane = d.next ? laneOffset(d.next, v.kind === 'colectivo', d.next.road === e.road ? 0.5 : this.random()) : 0;
    } else if (!d.next && d.goal === null && left < 14 + half) d.waited = 99; // end of the line, or dead end
  }

  /** Pools of light in front of the headlights. */
  private light(): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    if (night.value > 0.02)
      for (const v of this.cars) {
        if (n >= 90) break;
        const f = v.spec.length / 2, c = Math.cos(v.heading), s = Math.sin(v.heading);
        this.beams.setMatrixAt(n++, m.compose(new THREE.Vector3(v.x + c * f, 0.06, v.z + s * f), q.setFromAxisAngle(up, -v.heading), new THREE.Vector3(13, 1, 5.5)));
      }
    this.beams.count = n;
    this.beams.instanceMatrix.needsUpdate = true;
    (this.beams.material as THREE.MeshBasicMaterial).opacity = 0.34 * night.value;
  }
}

function beamMaterial(): THREE.Material {
  const el = document.createElement('canvas');
  el.width = el.height = 128;
  const c = el.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 128, 128);
  c.globalCompositeOperation = 'lighter';
  for (const y of [46, 82]) {
    const g = c.createRadialGradient(18, y, 2, 46, y, 62);
    g.addColorStop(0, 'rgb(210,196,160)');
    g.addColorStop(0.4, 'rgb(100,92,74)');
    g.addColorStop(1, 'rgb(0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(el), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
}
