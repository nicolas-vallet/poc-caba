import * as THREE from 'three';
import { signalGroup, signalState } from '../world/sky';
import { night } from '../world/materials';
import { type Fleet, REACH, Vehicle } from './fleet';
import { resolve, touch } from './physics';
import type { BusNetwork, BusRoute, BusStop } from './buses';
import { along, type Edge, progress, type StreetGraph } from './graph';
import { laneAt, laneOffset, Lanes, lanesOf, room, sideOf, type Turn, turnBetween } from './lanes';
import { paintCount } from './models';
import type { VehicleKind } from './specs';

const NEAR = 75, FAR = 210, DROP = 260;
/** How far ahead a horn is obeyed, m. */
const EARSHOT = 32;
/** Speed limits of the City, which nobody exceeds because of a horn: avenues, streets, m/s. */
const LIMIT = [60 / 3.6, 40 / 3.6];

/** A street that comes next, the lane to take in it, and the curve that leads there. */
export interface Leg { edge: Edge; lane: number; turn: Turn }

/** What a moving vehicle is up to. */
export interface Driver {
  edge: Edge;
  /** Metres along the street, and distance of its lane from the axis, to the right. */
  s: number;
  lane: number;
  /** The streets that follow, far enough to see where it goes. */
  way: Leg[];
  /** Metres along the curve that leads to the next street, -1 while still in this one. */
  on: number;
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
  /** What keeps it from moving on: a light, a crossing that is not free, or what stands in front. */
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
  /** Metres to the right of its lane, to go round something, and how far it still has to go like that. */
  dodge: number;
  past: number;
  /** The crossing it may go through, or -1; when it got that right, and whether it has used it. */
  hub: number;
  grant: number;
  inside: boolean;
  /** Its way through the crossing, one point every TRAIL metres, and how far along it is. */
  trail: number[];
  gone: number;
  exit: Leg | null;
  /** When it came to the crossing. */
  since: number;
  /** Where it was when it last got anywhere, and when. */
  rest: { x: number; z: number; since: number };
  /** Goes through red lights once the crossing is clear. */
  bold?: boolean;
  /** Runs away from somebody: how much faster than usual. */
  flight?: number;
  /** The street whose light it has decided to ignore. */
  dash?: Edge;
}

/** A driver who has just set off. */
export const newDriver = (edge: Edge, s: number, lane: number, temper: number, hush: number): Driver => ({
  edge, s, lane, way: [], on: -1, waited: 0, stun: 0, back: 0, astray: false, temper,
  plan: null, leg: 0, bus: null, goal: null, arrived: false, hold: false,
  urge: 0, stop: null, ahead: null, hush, honks: 0, settled: 0, nudge: 0, dodge: 0, past: 0,
  hub: -1, grant: 0, inside: false, trail: [], gone: 0, exit: null, since: Infinity, rest: { x: Infinity, z: 0, since: Infinity },
});

/** A bus at work: its route, the next stop, and how long it still waits there. */
export interface Service { route: BusRoute; call: number; dwell: number; /** True while the doors are open at a stop. */ open: boolean }

/** Something traffic must not run over: where, radius, velocity. */
export type Obstacle = { x: number; z: number; r: number; vx?: number; vz?: number; /** A thing, which can be pushed aside. */ soft?: boolean };

/** Distance between the points of a way through a crossing, and between those where a driver looks, m. */
const TRAIL = 1.5, LOOK = 1.5;
/** How a driver keeps its distance: metres once stopped, seconds behind the one in front, comfortable braking. */
const CLOSE = 1.9, BEHIND = 1.15, GENTLE = 2.4;
/** Streets that go first at a crossing without lights. */
const MAJOR: Record<string, number> = { primary: 3, secondary: 2, tertiary: 1 };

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
  /** Who is in each crossing or about to enter it, and who comes to it. */
  private boxes = new Map<number, Vehicle[]>();
  private coming = new Map<number, Vehicle[]>();
  /** Can the player see this place? Nobody vanishes there. */
  seen: (x: number, z: number) => boolean = () => false;
  /** Points ahead of the driver who is looking: place and direction. */
  private px = new Float64Array(64);
  private pz = new Float64Array(64);
  private pc = new Float64Array(64);
  private ps = new Float64Array(64);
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
  private lanes: Lanes;
  private started = false;
  private was = { x: 0, z: 0 };

  constructor(private graph: StreetGraph, private fleet: Fleet, private random: () => number = Math.random, readonly network: BusNetwork | null = null) {
    this.lanes = new Lanes(graph.nodes);
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), beamMaterial(), 90);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.group.add(this.beams);
  }

  /** The next street, for somebody who is out for a drive. `k`, when it is given, is the lane it cannot leave any more. */
  private choose(e: Edge, lane: number, k?: number, not?: Edge): Edge | null {
    const ways = this.graph.nodes[e.to].out.filter((o) => o.drivable && o !== e.twin && o.to !== e.from && o !== not), open = ways.filter((o) => !this.closed.has(o)), out = open.length ? open : ways;
    if (!out.length) return null;
    const lanes = lanesOf(e), at = k ?? laneAt(lanes, lane), last = lanes.length - 1;
    const weight = (o: Edge) => {
      const side = sideOf(e, o);
      // As in the real city, nobody turns left from an avenue that goes both ways.
      if (side < 0 && e.road.oneway === 0 && last + e.road.width > 9) return 0;
      const wrong = (side > 0 && at > 0) || (side < 0 && at < last) || (!side && !this.lanes.flow(e, o).from.includes(at));
      if (wrong && (k !== undefined || e.length < 90)) return 0;
      return (side ? 0.8 : 3) * (wrong ? 0.4 : 1) * (0.6 + o.road.width * 0.05) * (this.crowded(o) ? 0.12 : 1);
    };
    let total = out.reduce((s, o) => s + weight(o), 0);
    if (!total) return k === undefined ? out[Math.floor(this.random() * out.length)] : null;
    total *= this.random();
    return out.find((o) => (total -= weight(o)) <= 0) ?? out[0];
  }

  /** A street where the queue leaves little room: better go elsewhere. */
  private crowded(e: Edge): boolean {
    let used = 0;
    for (const v of this.inside.get(e) ?? []) if (v.speed < 1.5) used += v.spec.length + 2;
    return used > e.length * lanesOf(e).length * 0.5;
  }

  /** The lane to take in the next street. */
  private into(v: Vehicle, e: Edge, lane: number, next: Edge): number {
    const from = lanesOf(e), to = lanesOf(next), side = sideOf(e, next), { bus } = v.driver!;
    if (side) { const l = this.lanes.enter(next); return to[side > 0 || bus ? l[0] : l[l.length - 1]]; }
    const flow = this.lanes.flow(e, next);
    if (from.length > 1) return to[flow.to[laneAt(from, lane)]];
    return to[bus ? flow.into[0] : flow.into[Math.floor(this.random() * flow.into.length)]];
  }

  /** Makes up its mind about the streets that come, far enough ahead to drive smoothly. */
  private extend(v: Vehicle, d: Driver): void {
    for (;;) {
      const last = d.way[d.way.length - 1], e = last?.edge ?? d.edge, lane = last?.lane ?? d.lane;
      let left = d.edge.length - d.s;
      for (const l of d.way) left += l.edge.length;
      if (d.way.length > 5 || (left > 55 && d.way.length && !e.inner)) return;
      const next = d.plan ? d.plan[d.leg + d.way.length + 1] : this.choose(e, lane);
      if (!next) return;
      const l = this.into(v, e, lane, next);
      d.way.push({ edge: next, lane: l, turn: turnBetween(e, lane, next, l, v.spec.length) });
    }
  }

  /** Forgets what comes next, after a change of lane or of mind. */
  private rethink(v: Vehicle, d: Driver): void {
    if (d.on >= 0 || d.hub >= 0) return;
    const next = d.plan ? undefined : d.way[0]?.edge;
    d.way.length = 0;
    if (next) { const l = this.into(v, d.edge, d.lane, next); d.way.push({ edge: next, lane: l, turn: turnBetween(d.edge, d.lane, next, l, v.spec.length) }); }
    this.extend(v, d);
  }

  private spawn(x: number, z: number): void {
    for (let n = 0; n < 24; n++) {
      const e = this.graph.edges[Math.floor(this.random() * this.graph.edges.length)];
      if (!e.drivable || e.length < 24) continue;
      // Avenues carry most of the traffic.
      if (e.road.cls === 'residential' && this.random() < 0.62) continue;
      const s = 8 + this.random() * (e.length - 20), big = e.road.width > 10.5, r = this.random();
      const kind: VehicleKind = big && r < 0.13 && !this.network ? 'colectivo' : r < 0.17 && e.road.width > 8 ? 'camion' : r < 0.37 ? 'taxi' : 'auto';
      const lanes = lanesOf(e), lane = lanes[kind === 'colectivo' ? 0 : Math.floor(this.random() * lanes.length)], p = along(e.pts, s, lane);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > FAR || d < (this.started ? NEAR : 16)) continue;
      if (this.taken(p.x, p.z, 9) || (this.started && this.seen(p.x, p.z))) continue;
      const v = new Vehicle(kind, Math.floor(this.random() * paintCount(kind)), p.x, p.z, p.angle, true);
      this.start(v, e, s, lane);
      return;
    }
  }

  /** Puts a vehicle on the move at a given place of a street, if there is room. */
  launch(kind: VehicleKind, paint: number, e: Edge, s: number): Vehicle | null {
    const lanes = lanesOf(e), lane = lanes[Math.floor(this.random() * lanes.length)], p = along(e.pts, s, lane);
    if (this.taken(p.x, p.z, 11)) return null;
    const v = new Vehicle(kind, paint, p.x, p.z, p.angle, true);
    this.start(v, e, s, lane);
    return v;
  }

  private taken(x: number, z: number, gap: number): boolean {
    return [...this.fleet.all].some((v) => Math.abs(v.x - x) < 16 && Math.abs(v.z - z) < 16 && v.distance(x, z) < (v.driver ? gap : 1.6));
  }

  private start(v: Vehicle, edge: Edge, s: number, lane: number): Driver {
    const d = v.driver = newDriver(edge, s, lane, 0.85 + this.random() * 0.3, 2 + this.random() * 4);
    if (!this.fleet.all.has(v)) { this.fleet.add(v); v.speed = 5; }
    this.cars.push(v);
    return d;
  }

  /** Puts a bus on its line. */
  private serve(route: BusRoute, leg: number, s: number): Vehicle | null {
    const e = route.edges[leg], lane = laneOffset(e, true, 0), p = along(e.pts, s, lane);
    if (this.taken(p.x, p.z, 13)) return null;
    const v = new Vehicle('colectivo', 0, p.x, p.z, p.angle, true, route.line);
    const d = this.start(v, e, s, lane);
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
      if (d > FAR || d < (this.started ? NEAR : 20) || (this.started && this.seen(p.x, p.z))) continue;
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
    const was = v.driver, leg = was && was.on >= 0 ? was.way[0] : null, there = this.graph.closest(x, z);
    // In the middle of a turn, one finishes it first.
    const here = leg ? { edge: leg.edge, s: leg.turn.in } : was ? { edge: was.edge, s: was.s } : this.graph.closest(v.x, v.z, v.heading);
    if (!here || !there) return false;
    const plan = this.graph.route(here, there);
    if (!plan) return false;
    const d = was ?? this.start(v, here.edge, here.s, laneOffset(here.edge, false, 0));
    if (leg) plan.unshift(d.edge);
    Object.assign(d, { plan, leg: 0, goal: Math.min(there.edge.length - 8, Math.max(8, there.s)), arrived: false, hold: false, waited: 0 });
    d.way.length = leg ? 1 : 0;
    this.extend(v, d);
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
    Object.assign(d, { plan: null, goal: null, arrived: false, bold: false, flight: undefined });
    d.way.length = Math.min(1, d.way.length);
    this.extend(v, d);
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
    if (d.hush > 0 || d.honks > 2 || v.siren || d.flight || d.waited < 3 * d.temper) return;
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

  /** Is there room next to it, in another lane of its street, without anybody having to brake? */
  private clear(v: Vehicle, d: Driver, lane: number, solid: Vehicle[]): boolean {
    const a = along(d.edge.pts, d.s, 0), c = Math.cos(a.angle), s = Math.sin(a.angle), off = lane - (-(v.x - a.x) * s + (v.z - a.z) * c);
    return solid.every((o) => {
      if (o === v || Math.abs(o.x - v.x) > 45 || Math.abs(o.z - v.z) > 45) return true;
      const dx = o.x - v.x, dz = o.z - v.z, f = dx * c + dz * s, side = -dx * s + dz * c - off, same = Math.abs(Math.cos(o.heading - a.angle));
      const long = (o.spec.length * same + o.spec.width * (1 - same) + v.spec.length) / 2, wide = (o.spec.width * same + o.spec.length * (1 - same) + v.spec.width) / 2, by = o.speed - v.speed;
      return Math.abs(side) > wide + 0.3 || f > long + 3 + Math.max(0, -by) * 2.5 || f < -long - 1.5 - Math.max(0, by) * 2.5;
    });
  }

  /** The lane that the next turn, a stop or the end of the ride asks for; null when any will do. */
  private need(d: Driver): number | null {
    const side = d.way[0]?.turn.side ?? 0, lanes = lanesOf(d.edge), last = lanes.length - 1;
    if (d.goal !== null && d.leg >= d.plan!.length - 1) return 0;
    const stops = d.bus && d.bus.route.calls[d.bus.call]?.leg === d.leg;
    if (side) return side < 0 && !stops ? last : 0;
    if (stops || !d.way[0]) return d.bus ? 0 : null;
    // Fewer lanes ahead: those that end merge into the others.
    const k = laneAt(lanes, d.lane), over = this.lanes.flow(d.edge, d.way[0].edge).over[k];
    return over !== k ? over : d.bus && d.edge.length - d.s > 60 ? 0 : null;
  }

  /** Changes lanes in time for what comes, or to leave a slow one. */
  private shift(v: Vehicle, d: Driver, solid: Vehicle[], slow: boolean, line: number): void {
    const lanes = lanesOf(d.edge);
    if (lanes.length < 2 || d.settled > 0 || d.on >= 0 || d.hub >= 0 || d.dodge) return;
    const k = laneAt(lanes, d.lane), need = this.need(d);
    if (need !== null && need !== k) {
      const to = lanes[k + Math.sign(need - k)];
      if (line > 9 && this.clear(v, d, to, solid)) { d.lane = to; d.settled = 1.5; this.rethink(v, d); }
      else if (line < 22 && !d.plan) {
        // Too late: goes where its lane leads.
        const next = this.choose(d.edge, d.lane, k);
        if (next) { const l = this.into(v, d.edge, d.lane, next); d.way.length = 0; d.way.push({ edge: next, lane: l, turn: turnBetween(d.edge, d.lane, next, l, v.spec.length) }); this.extend(v, d); }
        d.settled = 1;
      }
    } else if (slow && need === null && line > 25) {
      const to = [k - 1, k + 1].filter((i) => lanes[i] !== undefined).find((i) => this.clear(v, d, lanes[i], solid));
      if (to === undefined) { d.settled = 1; return; }
      d.lane = lanes[to];
      d.settled = 6;
      this.rethink(v, d);
    }
  }

  /** Looks for a way round what stands still in front, `to` metres ahead, without leaving the carriageway. */
  private detour(v: Vehicle, d: Driver, solid: Vehicle[], people: Obstacle[], to: number): boolean {
    const e = d.edge, half = v.spec.length / 2, near = solid.filter((o) => o !== v && Math.abs(o.x - v.x) < 50 && Math.abs(o.z - v.z) < 50), a = along(e.pts, d.s, 0).angle;
    let [lo, hi] = room(e, v.spec.width);
    if (e.road.oneway === 0) {
      // The other half of the street, if nobody comes.
      if (near.some((o) => o.driver && Math.cos(o.heading - a) < -0.5)) lo = v.spec.width / 2 + 0.2;
    } else if (e.road.bike && !near.some((o) => o.kind === 'bici' && o.driver)) lo = -e.road.width / 2 + v.spec.width / 2 + 0.25;
    // Somebody who has waited for a while makes do with less room.
    const tight = d.waited > 2.5 ? 0.2 : 0;
    lo -= tight;
    hi += tight;
    const folk = people.filter((p) => !p.soft && Math.abs(p.x - v.x) < 50 && Math.abs(p.z - v.z) < 50);
    const free = (o: number) => {
      for (let k = half * 0.6; k < to; k += 1.2) {
        const p = along(e.pts, Math.min(e.length, d.s + k), o);
        if (near.some((b) => b.distance(p.x, p.z) < v.spec.width / 2 + 0.22 - tight / 2) || folk.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < b.r + v.spec.width / 2 + 0.25)) return false;
      }
      return true;
    };
    for (let n = 1; n < 24; n++) {
      const o = d.lane + (n % 2 ? -1 : 1) * Math.ceil(n / 2) * 0.35;
      if (o < lo || o > hi || !free(o)) continue;
      d.dodge = o - d.lane;
      d.past = to;
      return true;
    }
    return false;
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
      else if (Math.hypot(v.x - x, v.z - z) > DROP || (v.driver.waited > 45 || this.clock - v.driver.rest.since > 75) && (v.driver.goal === null || v.kind === 'ambulancia') && !v.driver.hold && !this.seen(v.x, v.z) && !(this.closed.size && Math.hypot(v.x - x, v.z - z) < 90)) { this.retire(v); this.cars.splice(i, 1); }
    }
    const solid = [...this.fleet.all].filter((v) => Math.hypot(v.x - x, v.z - z) < DROP + 20);
    // Everybody gives way to a siren.
    this.rank = new Map(this.cars.map((v, i) => [v, v.siren || v.driver!.flight ? i - 1000 : i]));
    this.inside.clear();
    for (const v of this.cars) { const e = v.driver!.edge, l = this.inside.get(e); if (l) l.push(v); else this.inside.set(e, [v]); }
    this.boxes.clear();
    this.coming.clear();
    for (const v of this.cars) {
      const d = v.driver!, { edge: e } = d, hub = this.graph.nodes[e.to].hub;
      const note = (m: Map<number, Vehicle[]>, k: number) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
      if (d.hub >= 0) note(this.boxes, d.hub);
      else if (e.twin.gate && e.length - d.s < 75) note(this.coming, hub);
    }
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

  /** Point of its way k metres ahead. `side` is where it drives in the street it is in. */
  private spot(d: Driver, k: number, side: number): { x: number; z: number; angle: number } {
    let e = d.edge, s = d.s, lane = side, i = 0;
    if (d.on >= 0 && d.way[0]) {
      const { turn, edge } = d.way[0], rest = turn.length - d.on;
      if (k < rest) return along(turn.pts, d.on + k, 0);
      k -= rest;
      e = edge;
      s = turn.in;
      lane = d.way[0].lane;
      i = 1;
    }
    for (;; i++) {
      const l = d.way[i];
      if (!l || s + k <= l.turn.out) return along(e.pts, Math.min(s + k, e.length), lane);
      k -= Math.max(0, l.turn.out - s);
      if (k < l.turn.length) return along(l.turn.pts, k, 0);
      k -= l.turn.length;
      e = l.edge;
      s = l.turn.in;
      lane = l.lane;
    }
  }

  /** Writes down the way through the crossing ahead, until its tail leaves it. */
  private chart(v: Vehicle, d: Driver, side: number): { trail: number[]; exit: Leg | null } {
    let length = -d.s, i = 0;
    while (d.way[i]?.edge.inner) i++;
    const exit = d.way[i] ?? null;
    for (let k = 0; k <= i && d.way[k]; k++) length += d.way[k].turn.out + d.way[k].turn.length - (k ? d.way[k - 1].turn.in : 0);
    if (exit) length += Math.max(0, exit.edge.gate + v.spec.length / 2 - exit.turn.in);
    const trail: number[] = [];
    for (let k = 0; k <= length; k += TRAIL) { const p = this.spot(d, k, side); trail.push(p.x, p.z); }
    return { trail, exit };
  }

  /** Do two ways through a crossing meet? The first `from` points of the other are behind it. */
  private meet(a: number[], b: number[], from: number, wide: number): boolean {
    for (let j = from * 2; j < b.length; j += 2)
      for (let i = 0; i < a.length; i += 2) { const dx = a[i] - b[j], dz = a[i + 1] - b[j + 1]; if (dx * dx + dz * dz < wide * wide) return true; }
    return false;
  }

  /** May it go through the crossing ahead? Says what it has to wait for. */
  private ask(v: Vehicle, d: Driver, line: number, time: number, side: number, gap: number, lead: number): 'light' | 'exit' | null {
    const e = d.edge, hub = this.graph.nodes[e.to].hub, lit = this.graph.lit(e.to), rush = v.siren || !!d.flight || d.dash === e, a = along(e.pts, e.length, 0).angle;
    if (lit && !rush) {
      const st = signalState(time, signalGroup(a));
      if (st === 2 || (st === 1 && line > (v.speed * v.speed) / 7)) return 'light';
    }
    let { trail, exit } = this.chart(v, d, side);
    // Nobody enters a crossing without room to leave it: that is how a jam spreads.
    const reach = trail.length / 2 * TRAIL + v.spec.length / 2;
    if (lead < 1 && gap > line && gap + v.spec.length / 2 < reach + 1 && d.waited < 25) return 'exit';
    if (exit) {
      const open = (l: number) => {
        let free = exit!.edge.length;
        for (const o of this.inside.get(exit!.edge) ?? []) if (o !== v && o.speed < 2 && Math.abs(o.driver!.lane + o.driver!.dodge - l) < 2.2) free = Math.min(free, o.driver!.s - o.spec.length / 2);
        for (const o of this.boxes.get(hub) ?? []) if (o !== v && o.driver!.exit?.edge === exit!.edge && o.driver!.edge !== exit!.edge && Math.abs(o.driver!.exit.lane - l) < 2.2) free -= o.spec.length + 2;
        return free - exit!.edge.gate > v.spec.length + 1.5;
      };
      if (!open(exit.lane)) {
        // Another lane may do. Otherwise, after a while, another street.
        const other = exit === d.way[0] && !d.bus && !exit.turn.side ? lanesOf(exit.edge).find((l) => Math.abs(l - exit!.lane) < 4 && open(l)) : undefined;
        if (other === undefined) {
          if (d.waited > 9 && !d.plan && d.settled <= 0) {
            d.settled = 3;
            const lanes = lanesOf(e), next = this.choose(e, d.lane, laneAt(lanes, d.lane), d.way[0].edge);
            if (next && !this.crowded(next)) { const l = this.into(v, e, d.lane, next); d.way.length = 0; d.way.push({ edge: next, lane: l, turn: turnBetween(e, d.lane, next, l, v.spec.length) }); this.extend(v, d); }
          }
          return 'exit';
        }
        d.way.length = 0;
        d.way.push({ edge: exit.edge, lane: other, turn: turnBetween(e, d.lane, exit.edge, other, v.spec.length) });
        this.extend(v, d);
        ({ trail, exit } = this.chart(v, d, side));
      }
    }
    const wide = (o: Vehicle) => (v.spec.width + o.spec.width) / 2 + 0.35 + (Math.max(v.spec.length, o.spec.length) > 8 ? 0.3 : 0);
    // Those who are in it finish first.
    for (const o of this.boxes.get(hub) ?? []) {
      const q = o.driver!;
      if (o === v || q.edge === e) continue; // same street, same light: one follows the other
      if (this.meet(trail, q.trail, Math.max(0, Math.floor((q.gone - o.spec.length / 2) / TRAIL)), wide(o))) return 'exit';
    }
    if (d.waited < 15) {
      const mine = MAJOR[e.road.cls] ?? 0, turn = d.way[0].turn.side;
      for (const o of this.coming.get(hub) ?? []) {
        const q = o.driver!;
        if (o === v || q.edge === e || q.hub >= 0 || !q.way.length || q.stop === 'exit' || q.hold || q.bus?.open) continue;
        const far = this.graph.line(q.edge) - q.s - o.spec.length / 2, eta = Math.max(0, far) / Math.max(o.speed, 2.5), safe = far > (o.speed * o.speed) / (2 * GENTLE) + 3;
        let first: boolean;
        if (lit) {
          // Same light, other way: who turns left lets the others through.
          first = !rush && turn < 0 && q.way[0].turn.side >= 0 && eta < 3.5 && signalState(time, signalGroup(along(q.edge.pts, q.edge.length, 0).angle)) < 2;
        } else {
          const his = MAJOR[q.edge.road.cls] ?? 0;
          first = his > mine ? eta < 4 && (d.waited < 8 || !safe) : his === mine && q.since < d.since && far < 7;
        }
        if (first && this.meet(trail, this.chart(o, q, q.lane).trail, 0, wide(o))) return 'exit';
      }
      // A bicycle that had its turn.
      const b = this.owner.get(e.to);
      if (!lit && b && b.v !== v && b.v.kind === 'bici' && b.until > this.clock && b.v.driver) return 'exit';
    }
    Object.assign(d, { hub, grant: this.clock, inside: false, trail, gone: 0, exit });
    const box = this.boxes.get(hub);
    if (box) box.push(v); else this.boxes.set(hub, [v]);
    return null;
  }

  private step(v: Vehicle, d: Driver, dt: number, time: number, solid: Vehicle[], people: Obstacle[]): void {
    if (d.stun > 0) {
      d.stun -= dt;
      d.astray = true;
      if (d.stun <= 0) v.speed = Math.max(0, v.speed);
      return;
    }
    if (v.damage.health < 0.15) { v.speed = 0; d.waited += dt; return; } // wrecked
    const half = v.spec.length / 2, wide = v.spec.width / 2, { graph } = this;
    this.extend(v, d);
    if (d.on >= 0) {
      const t = d.way[0].turn;
      d.on = progress(t.pts, v.x, v.z);
      d.s = t.out + (d.edge.length - t.out) * Math.min(1, d.on / t.length);
    } else d.s = progress(d.edge.pts, v.x, v.z);
    d.urge -= dt;
    d.settled -= dt;
    if (Math.hypot(v.x - d.rest.x, v.z - d.rest.z) > 10 || d.hold || d.arrived || d.bus?.open) d.rest = { x: v.x, z: v.z, since: this.clock };
    if (d.way[0] && d.on < 0 && d.hub < 0 && this.closed.has(d.way[0].edge) && !d.plan && d.edge.length - d.s > 14) { d.way.length = 0; this.extend(v, d); }
    const hurry = d.urge > 0, e = d.edge, { cls } = e.road, quiet = cls === 'residential' || cls === 'living_street', light_ = v.kind === 'auto' || v.kind === 'taxi' || v.siren, flight = d.flight ?? 1;
    const left = e.length - d.s, next = d.way[0];
    let want = (quiet ? 8.3 : 13) * d.temper * (v.siren ? 1.3 : v.kind === 'auto' || v.kind === 'taxi' ? 1 : 0.8) * this.pace * flight;
    if (hurry) want = Math.max(want, Math.min(want * 1.3, LIMIT[quiet ? 1 : 0] * this.pace));

    // Slow down for the bends that come.
    const until = (speed: number, far: number, brake = 2) => { want = Math.min(want, Math.sqrt(speed * speed + 2 * brake * Math.max(0, far))); };
    if (d.on >= 0) want = Math.min(want, next.turn.speed * Math.min(1.3, flight));
    for (let i = d.on < 0 ? 0 : 1, far = d.on < 0 ? -d.s : next.turn.length - d.on - next.turn.in; i < d.way.length && far < 50; i++) {
      const { turn } = d.way[i];
      until(turn.speed * Math.min(1.3, flight), far + turn.out, flight > 1 ? 4.5 : 2);
      far += turn.out + turn.length - turn.in;
    }
    if (!next && d.goal === null) until(0, left - 12);

    // Stops of its own: a passenger, a bus stop.
    let kerb = false;
    if (d.hold) want = 0;
    if (d.goal !== null && d.leg >= d.plan!.length - 1) {
      const to = d.goal - d.s;
      until(0, to - 0.3, 1.8);
      if (to < 15) kerb = true;
      if (to < 1.2 || (to < 13 && d.waited > 3 && d.stop === 'ahead')) { d.arrived = true; want = 0; }
    }
    if (d.bus) {
      const call = d.bus.route.calls[d.bus.call];
      if (d.bus.open) {
        want = 0;
        kerb = true;
        d.waited = 0;
        if ((d.bus.dwell -= hurry && v !== this.keep ? dt * 2 : dt) <= 0) { d.bus.open = false; d.bus.call++; }
      } else if (call?.leg === d.leg && d.on < 0) {
        // The front door stops in front of the pole.
        const to = Math.max(6, call.s - half + 1.2) - d.s;
        if (to < 15) kerb = true;
        until(0, to - 0.1, 1.5);
        // No room at the kerb: in the middle of the street, as they do.
        if ((to < 0.5 && v.speed < 0.6) || (to < 13 && d.waited > 2.5 && d.stop === 'ahead')) { d.bus.open = true; d.bus.dwell = 6 + this.random() * 4; }
      } else if (call && call.leg < d.leg) d.bus.call++;
    }
    const side = kerb && d.on < 0 ? e.road.width / 2 - wide - 0.28 : d.lane + d.dodge;
    const axis = along(e.pts, d.s, 0), off = d.on >= 0 ? 0 : -(v.x - axis.x) * Math.sin(axis.angle) + (v.z - axis.z) * Math.cos(axis.angle) - side;

    // The way ahead, as the driver sees it, from where it is to where it wants to drive.
    const reach = Math.min(48, 11 + half + v.speed * 2.9), count = Math.ceil(reach / LOOK), { px, pz, pc, ps } = this, blend = 7 + v.speed * 1.2;
    for (let i = 0; i < count; i++) {
      const k = i * LOOK, p = this.spot(d, k, side), c = Math.cos(p.angle), s = Math.sin(p.angle), o = k < blend ? off * (1 - k / blend) : 0;
      px[i] = p.x - s * o; pz[i] = p.z + c * o; pc[i] = c; ps[i] = s;
    }
    let gap = Infinity, lead = 0, front: Vehicle | null = null, soft = false, block: { gap: number; to: number } | null = null, pull = Infinity;
    const accel = (light_ ? 2.6 : 1.5) * (hurry || flight > 1 ? 1.7 : 1) * v.damage.power, close = hurry ? 1.4 : CLOSE, behind = (hurry ? 0.8 : BEHIND) / this.pace;
    /** Follows what is `g` metres ahead and moves at `u` m/s: smooth, and it never ends in its boot. */
    const follow = (g: number, u: number) => {
      const keep = close + Math.max(0, v.speed * behind + (v.speed * (v.speed - u)) / (2 * Math.sqrt(accel * GENTLE)));
      pull = Math.min(pull, g <= 0.05 ? -7.5 : accel * (1 - (keep / g) ** 2));
    };
    /** Is this body in the way, or about to be? `long` and `broad` are half sizes along `a`. */
    const look = (x: number, z: number, a: number, long: number, broad: number, vx: number, vz: number, margin: number, moving: boolean): { gap: number; lead: number; to: number } | null => {
      let b = Infinity, i = 0;
      for (let n = 0; n < count; n++) { const dx = x - px[n], dz = z - pz[n], q = dx * dx + dz * dz; if (q < b) { b = q; i = n; } }
      const most = long + broad + wide + 7;
      if (b > most * most) return null;
      const dx = x - px[i], dz = z - pz[i], f = dx * pc[i] + dz * ps[i], l = -dx * ps[i] + dz * pc[i], t = Math.abs(Math.cos(a) * pc[i] + Math.sin(a) * ps[i]), u = Math.sqrt(Math.max(0, 1 - t * t));
      const deep = long * t + broad * u, span = wide + broad * t + long * u + margin, k = i * LOOK + f;
      if (k < half * 0.4 || (i === count - 1 && f - deep > LOOK)) return null;
      const g = k - deep - half;
      if (Math.abs(l) < span) return { gap: g, lead: Math.max(0, vx * pc[i] + vz * ps[i]), to: k + deep };
      const drift = -vx * ps[i] + vz * pc[i];
      if (!moving || Math.abs(drift) < 0.4 || drift * l > 0) return null;
      const pace = Math.max(v.speed, 2.5), t1 = (Math.abs(l) - span) / Math.abs(drift), t2 = (Math.abs(l) + span) / Math.abs(drift);
      return t1 < 4 && t1 < (g + 2 * (deep + half)) / pace + 0.4 && t2 > g / pace - 0.5 ? { gap: g, lead: 0, to: k + deep } : null;
    };
    const mine = this.rank.get(v) ?? 0;
    // Two lanes become one: who is ahead goes first, the other falls in behind.
    const after = new Set<Vehicle>();
    if (next && !next.turn.side && left < 32 && !(e.twin.gate && d.hub < 0))
      for (const o of e.twin.gate ? this.inside.get(e) ?? [] : graph.nodes[e.to].out.flatMap((i) => this.inside.get(i.twin) ?? [])) {
        const q = o.driver!, w = q.way[0];
        if (o === v || w?.edge !== next.edge || Math.abs(w.lane - next.lane) > 1 || (q.edge === e && Math.abs(q.lane - d.lane) < 1)) continue;
        const ahead = left + half - (q.edge.length - q.s) + o.spec.length / 2 - half * 2;
        if (ahead < 0 || (ahead === 0 && o.id > v.id)) { after.add(o); continue; }
        const g = ahead - o.spec.length;
        if (g > 0.5) follow(g, o.speed); else want = Math.min(want, left < 12 ? 0 : Math.max(1, o.speed - 2));
        if (g < gap) { gap = Math.max(0.5, g); lead = o.speed; front = o; }
      }
    for (const o of solid) {
      const dx = o.x - v.x, dz = o.z - v.z;
      if (o === v || dx * dx + dz * dz > (reach + 9) ** 2) continue;
      const q = o.driver, parts = o.spec.length > 7 ? 3 : 1, c = Math.cos(o.heading), s = Math.sin(o.heading), same = c * Math.cos(v.heading) + s * Math.sin(v.heading);
      if (!q && !o.rig && Math.abs(o.speed) < 0.1 && dx * Math.cos(v.heading) + dz * Math.sin(v.heading) < -2) continue;
      // Two who wait for each other: one of them dares.
      const dare = !!q && q.ahead === v && d.waited > 2 && mine < (this.rank.get(o) ?? 999);
      // In a crossing, who came first goes first. Bicycles on the move go first: they come from a lane of their own.
      const first = !q || o.kind === 'bici' || (q.hub >= 0 && (d.hub < 0 || q.grant < d.grant || (q.grant === d.grant && (this.rank.get(o) ?? 0) < mine)));
      for (let n = 0; n < parts; n++) {
        const at = ((n - (parts - 1) / 2) * o.spec.length) / parts;
        const r = look(o.x + c * at, o.z + s * at, o.heading, o.spec.length / 2 / parts, o.spec.width / 2, o.vx, o.vz, (q && same < -0.7) || after.has(o) ? -0.3 : dare ? -0.15 : q ? 0.2 : o.rig ? 0.2 : 0.08, first && same < 0.95);
        if (!r) continue;
        follow(r.gap, r.lead);
        if (r.gap < gap) {
          gap = r.gap; lead = r.lead; front = o; soft = false;
          const still = Math.abs(o.speed) < 0.5 && (!q || q.hold || q.arrived || q.bus?.open || o.damage.health < 0.15 || q.stun > 0);
          block = still ? { gap: r.gap, to: r.to } : null;
        } else if (block && front === o) block.to = Math.max(block.to, r.to);
      }
    }
    d.nudge -= dt;
    for (const p of people) {
      if (Math.abs(p.x - v.x) > reach + 3 || Math.abs(p.z - v.z) > reach + 3) continue;
      const r = look(p.x, p.z, 0, p.r, p.r, p.vx ?? 0, p.vz ?? 0, p.soft ? 0 : 0.4, !p.soft);
      if (!r) continue;
      if (p.soft) {
        if (d.nudge <= 0 && d.waited > 4) d.nudge = 5;
        if (d.nudge > 0) { want = Math.min(want, 2); continue; } // pushes it aside
      }
      follow(r.gap + 0.5, 0);
      if (r.gap < gap) { gap = r.gap; lead = 0; front = null; soft = !!p.soft; block = p.soft || d.waited > 3 ? { gap: r.gap, to: r.to } : null; }
    }

    // The crossing that comes.
    const line = !d.inside && e.twin.gate && next ? graph.line(e) - (d.on < 0 ? d.s : next.turn.out + d.on) - half : Infinity, hub = graph.nodes[e.to].hub;
    let hold: 'light' | 'exit' | null = null;
    if (line < 18 && d.since === Infinity) d.since = this.clock;
    if (d.hub >= 0 && !d.inside) {
      // Changes its mind while there is time: the light turned, or something keeps it from going.
      const far = line > (v.speed * v.speed) / 7 + 0.6 || (v.speed < 0.3 && line > -1.5), lit = graph.lit(e.to) && !v.siren && !d.flight && d.dash !== e;
      if (far && ((lit && signalState(time, signalGroup(along(e.pts, e.length, 0).angle)) > 0) || d.waited > 1.5 || gap < line)) d.hub = -1;
    }
    if (d.hub < 0 && line < (v.speed * v.speed) / (2 * GENTLE) + 5 && !(e.inner && d.inside)) {
      if (gap > line + 0.5 || line < 1.5) hold = line < -2.5 ? null : this.ask(v, d, line, time, side, gap, lead);
      if (line < -2.5 && d.hub < 0) { const { trail, exit } = this.chart(v, d, side); Object.assign(d, { hub, grant: this.clock, inside: false, trail, gone: 0, exit }); }
      if (d.bold && hold === 'light' && d.waited > 1.5) d.dash = e;
    }
    if (d.hub >= 0) {
      d.gone += Math.max(0, v.speed) * dt;
      if (!graph.lit(e.to)) this.owner.set(e.to, { v, until: this.clock + 0.5 });
      if (d.dash === e || v.siren || d.flight) want = Math.min(want, d.flight ? 10 : 5.5);
    }
    if (hold) until(0, line - 0.4, 2.8);
    else if (d.hub >= 0 && line < -1.5) d.inside = true;

    d.waited = v.speed < 0.3 && !d.hold && !d.arrived ? d.waited + dt : 0;
    d.stop = hold && line < 9 && gap > line ? hold : gap < 5 && v.speed < 0.6 ? 'ahead' : null;
    d.ahead = d.stop === 'ahead' ? front : null;

    // A parked car, a bus at its stop, a wreck: go round it. A queue is no reason to.
    if (d.dodge) {
      d.past -= Math.max(0, v.speed) * dt;
      want = Math.min(want, 5);
      if (d.past <= 0 || d.on >= 0) { if (d.on >= 0 || this.clear(v, d, d.lane, solid)) d.dodge = d.past = 0; else d.past = 2; }
    }
    const firm = block as { gap: number; to: number } | null;
    if (firm && firm.gap < 7 + v.speed * 2 && !kerb && !d.hold && d.on < 0 && d.settled <= 0 && firm.gap < line) {
      const lanes = lanesOf(e), k = laneAt(lanes, d.lane), near = [k + 1, k - 1].filter((i) => lanes[i] !== undefined), to = d.hub < 0 && line > 9 ? near.find((i) => this.clear(v, d, lanes[i], solid)) : undefined;
      if (to !== undefined) { d.lane = lanes[to]; d.dodge = 0; d.settled = 5; this.rethink(v, d); }
      else if (!this.detour(v, d, solid, people, firm.to + half + 1)) d.settled = 0.6;
      else if (firm.gap < 2.6) { d.back = 1.2; d.settled = 2; } else d.settled = 1.5;
    } else this.shift(v, d, solid, !!front && !block && gap < 16 && lead < want * 0.5 && d.stop === null && !d.bus, line);
    this.grumble(v, d, dt, time);
    // Face to face with something that does not move: back off and try again. Not everybody at once.
    const queue = (front as Vehicle | null)?.driver && Math.cos(front!.heading - v.heading) > 0.8 && front!.driver!.ahead !== v && front!.damage.health >= 0.15;
    if (gap < 2.3 && !hold && !d.hold && !d.arrived && !d.bus?.open && !queue && !soft && d.waited > 7 + Math.abs(mine % 5) * 1.5) d.back = 1.6;

    // Aim at a point further along the way.
    const pace = Math.max(0, v.speed), ahead = v.spec.wheelbase * 1.25 + pace * 0.4, t = this.spot(d, ahead, side);
    const turn = Math.atan2(t.z - v.z, t.x - v.x) - v.heading, err = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (d.astray && Math.abs(off) < 0.7 && Math.abs(err) < 0.3) d.astray = false;
    let speed = v.speed;
    if (d.back > 0) {
      // Room behind?
      const c = Math.cos(v.heading), s = Math.sin(v.heading), rear = solid.some((o) => o !== v && o.distance(v.x - c * (half + 1.2), v.z - s * (half + 1.2)) < wide) || people.some((p) => !p.soft && Math.hypot(p.x - v.x + c * (half + 1), p.z - v.z + s * (half + 1)) < wide + 0.6);
      d.back -= dt;
      speed = rear ? 0 : Math.max(-1.6, speed - 2.5 * dt);
      if (rear) d.back = 0;
      v.heading += Math.max(-0.5, Math.min(0.5, err)) * -speed * 0.35 * dt;
      if (d.back <= 0) d.waited = 0;
    } else {
      const free = Math.max(-7.5, Math.min(accel, (want - speed) * 4));
      speed = Math.max(0, speed + Math.max(-7.5, Math.min(free, pull)) * dt);
      if (speed < 0.06 && Math.min(free, pull) < 0.25) speed = 0;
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
    if (d.on < 0 && Math.abs(off) > 0.5 && pace < 2.5 && want > 0 && !kerb && Math.abs(err) < 1.2 && gap < 9 && gap > 0.6 && !hold) {
      const k = Math.sign(-off) * Math.min(1, Math.abs(off)) * 0.9 * dt;
      v.x -= Math.sin(axis.angle) * k;
      v.z += Math.cos(axis.angle) * k;
    }
    v.place();

    // From the street into the curve, from the curve into the next street.
    if (!next) { if (d.goal === null && left < 14 + half) d.waited = 99; return; } // end of the line, or dead end
    if (d.on < 0 && d.s >= next.turn.out - 0.3) { d.on = 0; d.dodge = d.past = 0; }
    else if (d.on >= 0 && d.on > next.turn.length - 0.4) {
      d.way.shift();
      d.leg++;
      Object.assign(d, { edge: next.edge, s: next.turn.in, lane: next.lane, on: -1, since: Infinity, settled: Math.max(d.settled, 0.5) });
      if (d.hub < 0) return;
      d.inside = true;
    }
    if (d.inside && d.on < 0 && ((d.edge === d.exit?.edge && d.s - half > d.edge.gate - 1) || d.gone > (d.trail.length / 2) * TRAIL + 6)) { d.hub = -1; d.inside = false; d.trail = []; d.exit = null; }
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
    (this.beams.material as THREE.MeshBasicMaterial).opacity = 0.17 * night.value;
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
