import * as THREE from 'three';
import { hash2 } from '../map/geo';
import { bikeSide, type Road, type RoadNetwork, walkLine } from '../map/roads';
import type { City } from '../world/city';
import { clearOfCrossings } from '../world/tileMesh';
import { liveryOf, slots } from './ambulances';
import { flash, type Look, paintCount, parkedMesh, Rig, specOf } from './models';
import { COATS } from './coats';
import { char, Damage, crumple, type Dent } from './damage';
import { type Air, CALM, collideWalls, type Contact, type Controls, forward, gyration, resolve, type Solid, stepVehicle, touch, touchCircle, type VehicleState } from './physics';
import { SPECS, URGENT, type VehicleKind } from './specs';
import type { Driver } from './traffic';

const SHOW = 190;
/** Within this distance of the player every contact is worked out, m. */
export const REACH = 50;
const PARKED: Controls = { throttle: 0, steer: 0, handbrake: true };
/** Two-wheelers without their rider, kg. */
const EMPTY: Partial<Record<VehicleKind, number>> = { bici: 15, moto: 140 };
let serial = 0;
/** Colour it was repainted in, if it was. */
const hue = (v: Vehicle): number | null => (v.coat === null ? null : COATS[v.coat].hex);
/** Windows go first, then the lettering and the lamps on the roof. */
const strip = (o: THREE.Object3D, level: number): THREE.Object3D[] => {
  const res: THREE.Object3D[] = [];
  o.traverse((c) => { if ((c.name === 'glass' && level > 0.2) || (['boards', 'sign', 'beacons'].includes(c.name) && level > 0.45)) res.push(c); });
  return res;
};

export class Vehicle implements VehicleState, Solid {
  vx = 0;
  vz = 0;
  spin = 0;
  steer = 0;
  pull = 0;
  sway = 0;
  skid = 0;
  readonly id = serial++;
  /** 0 … 1, drawn from the place where it first stood: what makes it different from others of its kind, such as what hangs inside. */
  readonly seed: number;
  rig: Rig | null = null;
  /** Emergency lights on. */
  siren = false;
  /** Lies on the ground, in the hands of props.ts. */
  fallen = false;
  /** How far it has burnt, 0 … 1, and how much it has sunk on its rims. */
  burnt = 0;
  sunk = 0;
  /** Which of COATS a workshop gave it, or null as it left the factory. */
  coat: number | null = null;
  /** Metres driven by the player. */
  ran = 0;
  /** Set while the computer drives. */
  driver: Driver | null = null;
  readonly damage = new Damage();
  mesh: THREE.Mesh;
  readonly spec;

  constructor(readonly kind: VehicleKind, readonly paint: number, public x: number, public z: number, public heading: number, public lit = false, readonly line: string | null = null) {
    this.spec = specOf(kind, paint);
    this.seed = hash2(Math.round(x * 10), Math.round(z * 10));
    this.mesh = parkedMesh(kind, paint, lit, line);
    this.place();
  }

  /** 1 / mass. Nobody sits on a two-wheeler that was left there. */
  get im(): number { return 1 / (this.spec.leans && !this.rig && !this.driver ? EMPTY[this.kind] ?? this.spec.mass : this.spec.mass); }
  get ii(): number { return this.im / gyration(this.spec); }

  /** Forward speed, m/s. Setting it cancels any sliding. */
  get speed(): number { return forward(this); }
  set speed(v: number) {
    this.vx = Math.cos(this.heading) * v;
    this.vz = Math.sin(this.heading) * v;
    this.spin = 0;
  }

  /** Point of the map in the frame of the vehicle. */
  local(x: number, z: number): [number, number] {
    const dx = x - this.x, dz = z - this.z, c = Math.cos(this.heading), s = Math.sin(this.heading);
    return [dx * c + dz * s, -dx * s + dz * c];
  }

  place(y = 0): void {
    const o = this.rig?.group ?? this.mesh;
    o.position.set(this.x, y - this.sunk, this.z);
    o.rotation.y = -this.heading;
  }

  /** Distance from a point to the body. */
  distance(x: number, z: number): number {
    const dx = x - this.x, dz = z - this.z, c = Math.cos(this.heading), s = Math.sin(this.heading);
    const u = Math.abs(dx * c + dz * s) - this.spec.length / 2, v = Math.abs(-dx * s + dz * c) - this.spec.width / 2;
    return Math.hypot(Math.max(u, 0), Math.max(v, 0));
  }
}

/** Every vehicle of the city: parked along the streets, or driven by the player. */
export class Fleet {
  readonly group = new THREE.Group();
  readonly all = new Set<Vehicle>();
  private byTile = new Map<string, Vehicle[]>();
  private near: Vehicle[] = [];

  constructor(private city: City) {
    city.onLoad = (key, i, j, roads) => this.park(key, i, j, roads, city.net);
    city.onDrop = (key) => {
      for (const v of this.byTile.get(key) ?? []) if (!v.rig && !v.driver) this.remove(v);
      this.byTile.delete(key);
    };
  }

  add(v: Vehicle): Vehicle {
    this.all.add(v);
    this.group.add(v.mesh);
    return v;
  }

  remove(v: Vehicle): void {
    this.all.delete(v);
    this.group.remove(v.mesh);
  }

  /** A vehicle that came here on its own stays parked, as long as the tile does. */
  settle(v: Vehicle): void {
    const s = this.city.index.tile, key = `${Math.floor(v.x / s)}_${Math.floor(v.z / s)}`;
    for (const list of this.byTile.values()) { const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); }
    const list = this.byTile.get(key);
    if (list) list.push(v); else this.remove(v);
  }

  /** Places where nobody parks: bus stops. */
  keepClear: (x: number, z: number) => boolean = () => false;

  /** Is there a container or a post where a vehicle would stand? */
  private blocked(x: number, z: number, angle: number, half: number): boolean {
    return [-half, 0, half].some((d) => this.city.collision.push(x + Math.cos(angle) * d, z + Math.sin(angle) * d, 0.8) !== null);
  }

  /** Cars parked at the kerb, always the same ones at the same place. */
  private park(key: string, i: number, j: number, roads: Road[], net: RoadNetwork): void {
    const s = this.city.index.tile, list: Vehicle[] = [], bays = this.city.index.hospitals.flatMap(slots);
    for (const h of this.city.index.hospitals)
      slots(h).slice(0, -1).forEach((p, n) => {
        if (Math.floor(p.x / s) === i && Math.floor(p.z / s) === j) list.push(this.add(new Vehicle('ambulancia', (n + liveryOf(h)) % 2, p.x, p.z, p.a)));
      });
    for (const r of roads) {
      if (r.cls !== 'residential' || r.width < 7) continue;
      for (const side of r.bike ? [-bikeSide(r)] : r.width >= (r.oneway === 0 ? 11 : 9) ? [1, -1] : [1])
        walkLine(r.pts, r.length, 12, 6.2, 10, (cx, cz, a) => {
          const o = (r.width / 2 - 1.05) * side;
          const x = cx - Math.sin(a) * o, z = cz + Math.cos(a) * o;
          if (Math.floor(x / s) !== i || Math.floor(z / s) !== j) return;
          const h = hash2(Math.round(x * 10), Math.round(z * 10));
          if (h > 0.5 || !clearOfCrossings(net, r, x, z, 6) || this.keepClear(x, z) || bays.some((b) => Math.hypot(b.x - x, b.z - z) < 7.5) || this.blocked(x, z, a, 2.3)) return;
          const k = h * 2;
          const kind: VehicleKind = k < 0.8 ? 'auto' : k < 0.86 ? 'taxi' : k < 0.93 ? 'moto' : 'bici';
          const along = r.oneway === -1 || (r.oneway === 0 && side < 0) ? a + Math.PI : a;
          if ([...this.all].some((v) => Math.abs(v.x - x) < 12 && v.distance(x, z) < 4)) return;
          list.push(this.add(new Vehicle(kind, Math.floor(h * 9973) % paintCount(kind), x, z, along)));
        });
    }
    this.byTile.set(key, list);
  }

  /** One of each kind, along the kerb closest to the starting point. */
  spawnShowcase(x: number, z: number): void {
    const hit = this.city.net.nearest(x, z, (r) => r.cls !== 'service' && r.width >= 9);
    if (!hit) return;
    const { road: r } = hit;
    const side = (x - hit.x) * -Math.sin(hit.angle) + (z - hit.z) * Math.cos(hit.angle) > 0 ? 1 : -1;
    const spots: { x: number; z: number; a: number; d: number }[] = [];
    for (const road of this.city.net.roads)
      if (road.name === r.name)
        walkLine(road.pts, road.length, 1, 1, 1, (cx, cz, a) => {
          const same = Math.cos(a - hit.angle) > 0 ? side : -side;
          if (same === bikeSide(road)) return;
          const o = (road.width / 2 - 1.5) * same;
          const px = cx - Math.sin(a) * o, pz = cz + Math.cos(a) * o, d = Math.hypot(px - x, pz - z);
          if (d < 110 && clearOfCrossings(this.city.net, road, px, pz, 2) && !this.blocked(px, pz, a, 0))
            spots.push({ x: px, z: pz, a: road.oneway === -1 || (road.oneway === 0 && same < 0) ? a + Math.PI : a, d });
        });
    spots.sort((a, b) => a.d - b.d);
    const placed: Vehicle[] = [];
    for (const kind of ['taxi', 'moto', 'bici', 'auto', 'colectivo', 'camion'] as VehicleKind[]) {
      const need = SPECS[kind].length / 2 + 1;
      const p = spots.find((s) => s.d > 3.5 && placed.every((v) => Math.hypot(v.x - s.x, v.z - s.z) > v.spec.length / 2 + need)
        && spots.some((e) => Math.hypot(e.x - s.x - Math.cos(s.a) * need, e.z - s.z - Math.sin(s.a) * need) < 1)
        && spots.some((e) => Math.hypot(e.x - s.x + Math.cos(s.a) * need, e.z - s.z + Math.sin(s.a) * need) < 1));
      if (p) placed.push(this.add(new Vehicle(kind, 0, p.x, p.z, p.a)));
    }
  }

  /** Vehicles within reach of the player, as of the last update. */
  get close(): readonly Vehicle[] { return this.near; }

  nearest(x: number, z: number, within: number): Vehicle | null {
    let best: Vehicle | null = null, d = within;
    for (const v of this.near) {
      if ((v.fallen && v.kind !== 'bici' && v.kind !== 'moto') || v.burnt > 0.2) continue;
      const e = v.distance(x, z);
      if (e < d) { d = e; best = v; }
    }
    return best;
  }

  /** Call once per frame: hides what is far and keeps the list used for contacts. */
  update(x: number, z: number): void {
    this.near = [];
    for (const v of this.all) {
      const d = Math.hypot(v.x - x, v.z - z);
      if (v.fallen && v.driver) v.driver = null;
      v.mesh.visible = !v.rig && d < SHOW;
      const close = d < 38, glass = v.mesh.getObjectByName('glass');
      v.mesh.geometry = v.mesh.userData[close ? 'near' : 'far'];
      if (glass) glass.visible = close && !glass.userData.off;
      v.mesh.castShadow = d < 95;
      if (URGENT.has(v.kind)) flash(v.rig?.group ?? v.mesh, v.siren && v.damage.health > 0.15);
      if (d < REACH) this.near.push(v);
    }
  }

  /** Plain bodies for a small picture, such as a mirror, and none further than `far`. Returns what puts all back. */
  thin(x: number, z: number, far: number): () => void {
    const undo: (() => void)[] = [];
    for (const v of this.all) {
      const m = v.mesh;
      if (!m.visible) continue;
      if (Math.hypot(v.x - x, v.z - z) > far) { m.visible = false; undo.push(() => { m.visible = true; }); continue; }
      const was = m.geometry, glass = m.getObjectByName('glass');
      if (was === m.userData.far) continue;
      const seen = !!glass?.visible;
      m.geometry = m.userData.far;
      if (glass) glass.visible = false;
      undo.push(() => { m.geometry = was; if (glass) glass.visible = seen; });
    }
    return () => { for (const f of undo) f(); };
  }

  /** Keeps a person (a circle) out of every vehicle around. */
  push(x: number, z: number, r: number): [number, number] | null {
    let px = x, pz = z;
    for (let pass = 0; pass < 2; pass++)
      for (const v of this.near) {
        if (v.fallen) continue;
        const c = touchCircle(px, pz, r, v);
        if (c) { px += c.nx * c.depth; pz += c.nz * c.depth; }
      }
    return px !== x || pz !== z ? [px - x, pz - z] : null;
  }

  /** What happens to the vehicle hit at a contact, whose normal points towards it. */
  private blow(v: Vehicle, c: Contact, impulse: number, sign: number): void {
    const dv = impulse * v.im;
    if (v.driver && dv > 0.7) v.driver.stun = Math.max(v.driver.stun, Math.min(5, 1.5 + dv * 0.4));
    if (v !== this.driven) this.awake.add(v);
    const [x, z] = v.local(c.x, c.z), q = Math.cos(v.heading), s = Math.sin(v.heading), nx = c.nx * sign, nz = c.nz * sign;
    const dent = v.damage.hit(v.spec, x, z, nx * q + nz * s, -nx * s + nz * q, dv);
    if (!dent) return;
    this.wound(v, [dent]);
    this.onCrash(v, c.x, c.z, dv);
  }

  /** Shows how far a fire that started at `from` has gone. */
  char(v: Vehicle, from: number, level: number): void {
    const own = v.mesh.userData as Look, reach = v.spec.length * (0.12 + level);
    if (!own.own) Object.assign(own, { own: true, near: own.near.clone(), far: own.far.clone() });
    char(own.near, from, reach, level);
    char(own.far, from, reach, level);
    v.rig?.char(from, reach, level);
    v.burnt = level;
    if (level > 0.4 && !v.spec.leans) { v.sunk = Math.min(0.13, (level - 0.4) * 0.3); v.place(this.city.height(v.x, v.z)); }
    for (const o of [v.mesh, v.rig?.group])
      for (const c of o ? strip(o, level) : []) c.removeFromParent();
  }

  private remesh(v: Vehicle): void {
    const old = v.mesh;
    v.mesh = parkedMesh(v.kind, v.paint, v.lit, v.line, hue(v));
    v.mesh.visible = old.visible;
    this.group.remove(old);
    this.group.add(v.mesh);
    if ((old.userData as Look).own) { old.userData.near.dispose(); old.userData.far.dispose(); }
    v.place(this.city.height(v.x, v.z));
  }

  /** Lights on with people inside, or off and empty. A burnt body stays as it is. */
  occupy(v: Vehicle, lit: boolean): void {
    if (v.lit === lit || v.burnt) return;
    v.lit = lit;
    this.remesh(v);
    if (v.damage.dents.length) this.wound(v, v.damage.dents);
  }

  /** Makes a vehicle as good as new. What it carried inside has to get back in: see Rig.seat and Rig.passenger. */
  repair(v: Vehicle): void {
    v.damage.mend();
    v.burnt = v.sunk = 0;
    this.rebuild(v);
  }

  /** A new colour; the dents stay. As for a repair, whoever sat there has to get back in. */
  repaint(v: Vehicle, coat: number): void {
    v.coat = coat;
    this.rebuild(v);
    if (v.damage.dents.length) this.wound(v, v.damage.dents);
  }

  private rebuild(v: Vehicle): void {
    this.remesh(v);
    if (v.rig) {
      this.group.remove(v.rig.group);
      v.rig.dispose();
      v.rig = new Rig(v.kind, v.paint, v.line, hue(v));
      this.group.add(v.rig.group);
    }
    v.place(this.city.height(v.x, v.z));
  }

  /** A vehicle that has just had an accident: its front is smashed in. */
  smash(v: Vehicle, dv: number): void {
    const dents = [-0.45, 0.4].flatMap((k) => v.damage.hit(v.spec, v.spec.length / 2, k * v.spec.width, -1, k * 0.3, dv) ?? []);
    if (dents.length) this.wound(v, dents);
  }

  /** Shows new dents on the model. */
  private wound(v: Vehicle, dents: readonly Dent[]): void {
    const own = v.mesh.userData as Look;
    if (!own.own) Object.assign(own, { own: true, near: own.near.clone(), far: own.far.clone() });
    crumple(own.near, dents);
    crumple(own.far, dents);
    v.rig?.crumple(dents);
  }

  /** Called at each step, for the people among the vehicles. */
  onStep: (near: readonly Vehicle[]) => void = () => {};
  onCrash: (v: Vehicle, x: number, z: number, dv: number) => void = () => {};

  /** Vehicles set in motion by a collision, until they come to rest. */
  private awake = new Set<Vehicle>();
  driven: Vehicle | null = null;
  /** Set by the weather: wet roads and wind, for a vehicle at a speed in m/s. */
  air: (speed: number) => Air = () => CALM;

  /**
   * One step of physics for everything around the player: the driven vehicle, those that were
   * hit, and every contact with walls and between vehicles. Keep dt at 1/60 s or less.
   * Returns the change of speed the driven vehicle went through.
   */
  simulate(controls: Controls | null, dt: number): number {
    const me = this.driven;
    let felt = 0;
    if (me && controls) {
      const { x, z } = me;
      me.ran += Math.abs(me.speed) * dt;
      stepVehicle(me, me.spec, controls, dt, me.damage, this.air(Math.abs(me.speed)));
      if (!this.city.ready(me.x, me.z) || !this.city.inside(me.x, me.z)) { me.x = x; me.z = z; me.vx = me.vz = me.spin = 0; }
    }
    for (const v of this.awake) {
      if (!this.all.has(v) || v === me || v.fallen) { this.awake.delete(v); continue; }
      if (v.driver && v.driver.stun <= 0) { this.awake.delete(v); continue; }
      stepVehicle(v, v.spec, PARKED, dt, undefined, { ...CALM, grip: this.air(0).grip });
      if (Math.hypot(v.vx, v.vz) < 0.05 && Math.abs(v.spin) < 0.05) { v.vx = v.vz = v.spin = 0; if (!v.driver) this.awake.delete(v); }
    }
    const moving = this.near.filter((v) => !v.fallen && (v === me || v.driver || this.awake.has(v)));
    const free = (v: Vehicle) => v === me || this.awake.has(v) || !!v.driver?.astray, props = this.city.props;
    for (const v of moving) {
      if (free(v))
        collideWalls(v, v.spec, (x, z, r) => this.city.collision.push(x, z, r, !!props), (c, j) => { if (v === me) felt += j * v.im; this.blow(v, c, j, 1); });
      for (const o of this.near) {
        if (o === v || o.fallen || v.fallen || (moving.includes(o) && o.id < v.id)) continue;
        const c = touch(v, o);
        if (!c) continue;
        // A two-wheeler on its stand falls over, and flies if the blow is strong.
        const stand = props && [o, v].find((k) => k.spec.leans && !k.rig && !k.driver);
        if (stand) {
          const other = stand === o ? v : o, pace = Math.hypot(other.vx - stand.vx, other.vz - stand.vz);
          if (pace > 4) this.blow(stand, c, Math.min(pace * 0.8, 14) / stand.im, stand === v ? 1 : -1);
          props.topple(stand);
          continue;
        }
        const { impulse } = resolve(v, o, c);
        if (v === me || o === me) felt += impulse * (me as Vehicle).im;
        if (impulse) { this.blow(v, c, impulse, 1); this.blow(o, c, impulse, -1); } else if (o !== me) this.awake.add(o);
      }
    }
    props?.step(dt, this.near, free, (v, c, j) => { if (v === me) felt += j * v.im; this.blow(v, c, j, 1); });
    this.onStep(this.near);
    for (const v of moving) if (v !== me && !v.fallen) v.place(this.city.height(v.x, v.z));
    for (const v of this.awake) if (!v.fallen) v.place(this.city.height(v.x, v.z));
    return felt;
  }

  enter(v: Vehicle): Rig {
    if (v.fallen) this.city.props.raise(v);
    v.driver = null;
    v.rig = new Rig(v.kind, v.paint, v.line, hue(v));
    v.rig.crumple(v.damage.dents);
    this.driven = v;
    this.group.add(v.rig.group);
    v.mesh.visible = false;
    return v.rig;
  }

  leave(v: Vehicle): void {
    if (!v.rig) return;
    this.group.remove(v.rig.group);
    v.rig.dispose();
    v.rig = null;
    v.steer = 0;
    this.driven = null;
    this.awake.add(v);
    v.place(this.city.height(v.x, v.z));
  }
}
