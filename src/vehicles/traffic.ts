import * as THREE from 'three';
import { signalGroup, signalState } from '../world/sky';
import { night } from '../world/materials';
import { type Fleet, Vehicle } from './fleet';
import { along, type Edge, progress, type StreetGraph } from './graph';
import { paintCount } from './models';
import type { VehicleKind } from './specs';

const NEAR = 75, FAR = 210, DROP = 260;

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
  /** Seconds left to squeeze past the vehicle that blocks it. */
  push: number;
}

/** Something traffic must not run over: x, z, radius. */
export type Obstacle = { x: number; z: number; r: number };

/** Distance from the axis of the street, to the right of travel. */
export function laneOffset(e: Edge, bus: boolean, pick: number): number {
  const { width: w, oneway, cls } = e.road;
  if (cls === 'residential' || cls === 'living_street') {
    if (oneway === 0) return w / 4;
    // Cars are parked on one side only where the street is under 9 m.
    return w >= 7 && w < 9 ? (e.reversed ? 0.95 : -0.95) : 0;
  }
  const lanes = Math.max(oneway === 0 ? 2 : 1, Math.round(w / 3.3)), step = w / lanes;
  const mine = oneway === 0 ? Math.floor(lanes / 2) : lanes;
  const k = bus ? 0 : Math.min(mine - 1, Math.floor(pick * mine));
  return w / 2 - step * (k + 0.5) - (k === 0 ? 0.1 : 0);
}

export class Traffic {
  readonly group = new THREE.Group();
  readonly cars: Vehicle[] = [];
  target = 46;
  private beams: THREE.InstancedMesh;
  private owner = new Map<number, { v: Vehicle; until: number }>();
  /** Who goes first when two vehicles meet. */
  private rank = new Map<Vehicle, number>();
  private clock = 0;
  private started = false;
  private was = { x: 0, z: 0 };

  constructor(private graph: StreetGraph, private fleet: Fleet, private random: () => number = Math.random) {
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), beamMaterial(), 90);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.group.add(this.beams);
  }

  private choose(e: Edge): Edge | null {
    const out = this.graph.nodes[e.to].out.filter((o) => o.drivable && o.to !== e.from);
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
      const kind: VehicleKind = big && r < 0.13 ? 'colectivo' : r < 0.17 && e.road.width > 8 ? 'camion' : r < 0.37 ? 'taxi' : 'auto';
      const pick = this.random(), lane = laneOffset(e, kind === 'colectivo', pick), p = along(e.pts, s, lane);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > FAR || d < (this.started ? NEAR : 16)) continue;
      if ([...this.fleet.all].some((v) => Math.abs(v.x - p.x) < 14 && Math.abs(v.z - p.z) < 14 && v.distance(p.x, p.z) < (v.driver ? 9 : 1.6))) continue;
      const v = new Vehicle(kind, Math.floor(this.random() * paintCount(kind)), p.x, p.z, p.angle, true);
      v.speed = 5;
      v.driver = { edge: e, next: this.choose(e), s, lane, nextLane: 0, waited: 0, stun: 0, push: 0, temper: 0.85 + this.random() * 0.3 };
      if (v.driver.next) v.driver.nextLane = laneOffset(v.driver.next, kind === 'colectivo', this.random());
      this.fleet.add(v);
      this.cars.push(v);
      return;
    }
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
    for (let n = 0; this.cars.length < this.target && n < (this.started ? 2 : 200); n++) this.spawn(x, z);
    this.started = true;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.cars[i];
      if (!v.driver) this.cars.splice(i, 1); // taken by the player
      else if (Math.hypot(v.x - x, v.z - z) > DROP || v.driver.waited > 45) { this.retire(v); this.cars.splice(i, 1); }
    }
    const solid = [...this.fleet.all].filter((v) => Math.hypot(v.x - x, v.z - z) < DROP + 20);
    this.rank = new Map(this.cars.map((v, i) => [v, i]));
    for (const v of this.cars) this.step(v, v.driver!, dt, time, solid, people);
    this.light();
  }

  private step(v: Vehicle, d: Driver, dt: number, time: number, solid: Vehicle[], people: Obstacle[]): void {
    if ((d.stun -= dt) > 0) { v.speed = Math.max(0, v.speed - 9 * dt); return; }
    d.s = progress(d.edge.pts, v.x, v.z);
    const half = v.spec.length / 2, left = d.edge.length - d.s, node = this.graph.nodes[d.edge.to];
    const cls = d.edge.road.cls;
    let want = (cls === 'residential' || cls === 'living_street' ? 8.3 : 13) * d.temper * (v.kind === 'auto' || v.kind === 'taxi' ? 1 : 0.8);

    // Slow down for the bend that comes.
    const a = along(d.edge.pts, d.s, 0).angle, b = d.next ? along(d.next.pts, 0, 0).angle : a;
    const bend = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    if (bend > 0.5) want = Math.min(want, Math.sqrt(4.2 ** 2 + 2 * 2.2 * Math.max(0, left - 6)));
    if (!d.next) want = Math.min(want, Math.sqrt(4 * Math.max(0, left - 12)));

    // Lights, or the first to come at the other crossings.
    const line = left - node.half - 3.2 - half;
    let hold = false;
    if (node.out.length > 2 && line > -2.5) {
      if (node.signal) {
        const st = signalState(time, signalGroup(a));
        hold = st === 2 || (st === 1 && line > v.speed * 1.1);
      } else if (line < 12) {
        const o = this.owner.get(d.edge.to);
        if (o && o.v !== v && o.until > this.clock && o.v.driver && o.v.driver.edge !== d.edge) hold = d.waited < 5;
        if (!hold) this.owner.set(d.edge.to, { v, until: this.clock + 2.6 });
      }
    }
    if (hold) want = Math.min(want, Math.sqrt(2 * 3 * Math.max(0, line - 0.4)));

    // Whatever stands in the way.
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    let gap = Infinity;
    const look = (ox: number, oz: number, reach: number, wide: number) => {
      const dx = ox - v.x, dz = oz - v.z, f = dx * c + dz * s, l = Math.abs(-dx * s + dz * c);
      if (f > 0 && f < 34 && l < v.spec.width / 2 + wide) gap = Math.min(gap, f - half - reach);
    };
    if (d.waited > 3.5) d.push = 3.5;
    d.push -= dt;
    const mine = this.rank.get(v) ?? 0;
    for (const o of solid) {
      if (o === v || Math.abs(o.x - v.x) > 36 || Math.abs(o.z - v.z) > 36) continue;
      const along_ = Math.abs(Math.cos(o.heading - v.heading));
      // Vehicles coming the other way pass by, parked ones only matter if they stick out.
      const same = Math.cos(o.heading - v.heading);
      if (o.driver && same < -0.7) continue;
      const first = (this.rank.get(o) ?? 1e9) < mine;
      // Two that block each other: after a while the older one squeezes through.
      if (o.driver && !first && d.push > 0 && same < 0.95) continue;
      const reach = (o.spec.length * along_ + o.spec.width * (1 - along_)) / 2, wide = (o.spec.width * along_ + o.spec.length * (1 - along_)) / 2;
      look(o.x, o.z, reach, wide + (o.driver ? 0.15 : 0.02));
      // Give way to what will be there in a moment.
      if (o.driver && first && same < 0.97 && o.speed > 0.5)
        for (const t of [0.6, 1.2]) look(o.x + Math.cos(o.heading) * o.speed * t, o.z + Math.sin(o.heading) * o.speed * t, reach, wide + 0.2);
    }
    for (const p of people) look(p.x, p.z, p.r, p.r + 0.35);
    if (gap < 34) want = Math.min(want, Math.sqrt(2 * 3.4 * Math.max(0, gap - 2.1)));
    d.waited = v.speed < 0.3 ? d.waited + dt : 0;
    // Two vehicles that wait for each other: one gives up waiting.
    if (d.waited > 14 && gap > 0.5 && !hold) want = Math.max(want, 1.5);

    v.speed += Math.max(-7.5 * dt, Math.min((v.kind === 'auto' || v.kind === 'taxi' ? 2.6 : 1.5) * dt, want - v.speed));
    if (v.speed < 0.05) v.speed = 0;

    // Aim at a point further along the path.
    const ahead = v.spec.wheelbase * 1.35 + v.speed * 0.45, at = d.s + ahead;
    const t = at <= d.edge.length || !d.next ? along(d.edge.pts, Math.min(at, d.edge.length), d.lane) : along(d.next.pts, at - d.edge.length, d.nextLane);
    const turn = Math.atan2(t.z - v.z, t.x - v.x) - v.heading, err = Math.atan2(Math.sin(turn), Math.cos(turn));
    const max = (v.speed / v.spec.wheelbase) * Math.tan(v.spec.lock);
    v.heading += Math.max(-max, Math.min(max, (2 * v.speed * Math.sin(err)) / ahead)) * dt;
    v.x += Math.cos(v.heading) * v.speed * dt;
    v.z += Math.sin(v.heading) * v.speed * dt;
    v.place();
    if (left < Math.max(1.5, bend > 0.5 ? 3 : 1.5) && d.next) {
      const e = d.next;
      Object.assign(d, { edge: e, next: this.choose(e), lane: d.nextLane });
      d.nextLane = d.next ? laneOffset(d.next, v.kind === 'colectivo', d.next.road === e.road ? 0.5 : this.random()) : 0;
    } else if (!d.next && left < 14 + half) d.waited = 99; // dead end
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
