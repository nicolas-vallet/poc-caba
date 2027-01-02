import * as THREE from 'three';
import type { Station } from '../map/types';
import { Part } from '../player/body';
import { Figure, type Look } from '../player/player';
import type { Fleet, Vehicle } from '../vehicles/fleet';
import { along, type Edge, type StreetGraph } from '../vehicles/graph';
import { disc, finish, STEEL, tube } from '../vehicles/shapes';
import type { Traffic } from '../vehicles/traffic';
import { materials } from '../world/materials';
import type { Fire, Fires } from './fires';
import { reach } from './fuels';

/** Turnout coat with reflecting bands, over dark trousers. The real outfit was not checked: this one is invented. */
const COAT: Look = { [Part.Top]: [0x1b2029, 0.9], [Part.Bottom]: [0x1b2029, 0.9], [Part.Skin]: [0xc08a68, 0.6], [Part.Hair]: [0x18110d, 0.6], [Part.Shoe]: [0x0c0c0d, 0.5] };
const BAND: [number, number, number] = [0.35, 0, 0];

function gear(): THREE.BufferGeometry[] {
  const band = (y: number, r: number, hex: number) => finish(new THREE.CylinderGeometry(r, r, 0.045, 20, 1, true).scale(0.7, 1, 1).translate(0, y, 0), hex, BAND);
  return [
    band(1.02, 0.176, 0xe7d21a), band(1.3, 0.176, 0xe7d21a),
    // Helmet with its brim and visor, air bottle on the back
    finish(new THREE.SphereGeometry(0.132, 20, 12, 0, Math.PI * 2, 0, 1.75).scale(1.08, 1, 0.95).translate(0.012, 1.66, 0), 0xa5120f, [0.25, 0.1, 0]),
    finish(new THREE.CylinderGeometry(0.172, 0.19, 0.022, 24).scale(1.12, 1, 0.92).translate(-0.01, 1.645, 0), 0xa5120f, [0.25, 0.1, 0]),
    finish(new THREE.BoxGeometry(0.02, 0.1, 0.1).translate(0.15, 1.73, 0), 0xe7d21a, BAND),
    finish(new THREE.CapsuleGeometry(0.075, 0.36, 4, 12).translate(-0.19, 1.24, 0), 0xd8c21a, [0.35, 0.2, 0]),
  ];
}

class Firefighter extends Figure {
  private nozzle = new THREE.Group();

  constructor() {
    super(COAT, gear());
    for (const g of [tube([0, 0, 0], [0.55, 0, 0], 0.035, 0x1a1b1d), tube([0.5, 0, 0], [0.72, 0, 0], 0.045, 0xb9bdc0, STEEL, 0.03), disc(0.3, -0.07, 0, 0.03, 0.05, 0xa5120f)]) this.nozzle.add(new THREE.Mesh(g, materials.solid));
    this.nozzle.position.set(0.28, 1.06, -0.02);
    this.nozzle.visible = false;
    this.group.add(this.nozzle);
  }

  /** Braced behind the hose, which pushes back; `up` is where it points, rad. */
  aim(up: number, t: number): void {
    this.torso.rotation.z = -0.16;
    [0, 1].forEach((i) => {
      this.legs[i].rotation.z = i ? -0.34 : 0.34;
      this.knees[i].rotation.z = i ? -0.1 : -0.3;
      this.arms[i].rotation.z = 1.02 + 0.03 * Math.sin(t * 9 + i) + up * 0.3;
    });
    this.nozzle.rotation.z = up;
    this.nozzle.visible = true;
  }

  rest(): void { this.nozzle.visible = false; }
}

/** One jet of water, from the nozzle to where it falls. */
export interface Jet { x: number; y: number; z: number; tx: number; ty: number; tz: number }
interface Crew { figure: Firefighter; x: number; z: number; heading: number; speed: number; phase: number; lance: boolean; trail: number[]; hose: THREE.Mesh | null; drawn: number; goal: [number, number] | null; think: number; stuck: number; dodge: number; jet: Jet | null; target: Fire | null; home: boolean }
export interface Engine { v: Vehicle; station: Station; phase: 'road' | 'work' | 'pack'; stuck: number; idle: number; crew: Crew[] }
/** A place that burns, as the brigade knows it. */
export interface Alarm { x: number; z: number; wait: number; station: Station | null; engines: number; quiet: number; /** When the next engine gets there. */ eta: number; plan: Edge[] | null; told: boolean }

interface Streets { push: (x: number, z: number, r: number) => [number, number] | null; height: (x: number, z: number) => number; sight: (ax: number, az: number, bx: number, bz: number) => boolean }

/** A hose line gives about 475 L/min, as in full-scale tests of car fires. */
const FLOW = 475 / 60;
/** Length of hose they lay, and how far the water goes, m. */
const HOSE = 58, THROW = 17;

/** Engines that come from the real stations, and crews that put fires out. */
export class Brigade {
  readonly group = new THREE.Group();
  readonly alarms: Alarm[] = [];
  readonly engines: Engine[] = [];
  jets: Jet[] = [];
  private clock = 0;
  onCall: (a: Alarm) => void = () => {};
  onDone: (a: Alarm) => void = () => {};

  constructor(private graph: StreetGraph, private fleet: Fleet, private traffic: Traffic, private stations: Station[], private fires: Fires, private streets: Streets, private random: () => number = Math.random) {}

  private near(x: number, z: number, r = 42): Fire[] {
    return this.fires.list.filter((f) => { const o = f.fuel.at(); return Math.hypot(o.x - x, o.z - z) < r; });
  }

  /** Somebody always ends up calling 100. */
  private listen(dt: number): void {
    for (const f of this.fires.list) {
      if (f.power < 90 || f.age < 4) continue;
      const o = f.fuel.at();
      if (this.alarms.some((a) => Math.hypot(a.x - o.x, a.z - o.z) < 42)) continue;
      this.alarms.push({ x: o.x, z: o.z, wait: 7 + this.random() * 7, station: null, engines: 0, quiet: 0, eta: 0, plan: null, told: false });
    }
    for (const a of [...this.alarms]) {
      const list = this.near(a.x, a.z), power = list.reduce((s, f) => s + f.power, 0);
      const at = this.engines.filter((e) => e.phase !== 'pack' && Math.hypot(this.goalOf(e, a).x - a.x, this.goalOf(e, a).z - a.z) < 1).length;
      if (!list.length) {
        if ((a.quiet += dt) > 5) { this.alarms.splice(this.alarms.indexOf(a), 1); if (a.told) this.onDone(a); }
        continue;
      }
      a.quiet = 0;
      const top = list.reduce((b, f) => (f.power > b.power ? f : b)).fuel.at();
      if (!at) { a.x = top.x; a.z = top.z; }
      if ((a.wait -= dt) > 0) continue;
      // A second engine for a big fire, a bus or a shop.
      if (at + (a.plan ? 1 : 0) < (power > 9000 ? 2 : 1)) this.dispatch(a);
      if (a.plan && (a.eta -= dt) <= 0) this.arrive(a);
    }
  }

  private works = new Map<Engine, Alarm>();
  private goalOf(e: Engine, _: Alarm): { x: number; z: number } { return this.works.get(e) ?? { x: Infinity, z: 0 }; }

  /** The way from a station to a fire, entering the zone at the street closest to the station. */
  private dispatch(a: Alarm): void {
    const there = this.graph.closest(a.x, a.z);
    if (!there) { a.wait = 20; return; }
    const d = (s: Station) => Math.hypot(s.x - a.x, s.z - a.z), order = [...this.stations].sort((p, q) => d(p) - d(q)), station = order[Math.min(order.length - 1, a.engines % 2)];
    const gates = this.graph.edges.filter((e) => e.drivable && e.length > 25 && e.road.cls !== 'residential').map((e) => ({ e, d: Math.hypot(e.pts[0] - station.x, e.pts[1] - station.z) })).sort((p, q) => p.d - q.d);
    for (const { e, d: off } of gates.slice(0, 6)) {
      const plan = this.graph.path(e, there.edge);
      if (!plan) continue;
      a.station = station;
      a.plan = plan;
      // Real minutes, shortened like the fire itself.
      const long = off + plan.reduce((s, o) => s + o.length, 0);
      a.eta = Math.min(28, Math.max(0, long - 170) / 30);
      if (!a.told) { a.told = true; this.onCall(a); }
      return;
    }
    a.wait = 20;
  }

  /** Puts the engine on its way, some 150 m before the fire. */
  private arrive(a: Alarm): void {
    const there = this.graph.closest(a.x, a.z)!, plan = a.plan!;
    let left = there.s;
    for (let k = plan.length - 1; k >= 0; k--) {
      const e = plan[k], end = k === plan.length - 1 ? there.s : e.length;
      for (let s = end - 12; s > 12; s -= 18) {
        const way = left - (k === plan.length - 1 ? there.s - s : e.length - s);
        if (k < plan.length - 1 ? way < 120 : there.s - s < 120) continue;
        const p = along(e.pts, s, 0);
        if (Math.hypot(p.x - this.at.x, p.z - this.at.z) < 75) continue;
        const v = this.traffic.launch('autobomba', 0, e, s);
        if (!v) continue;
        if (!this.traffic.hire(v, a.x, a.z)) { this.traffic.free(v); continue; }
        const d = v.driver!;
        d.goal = Math.max(8, d.goal! - 15);
        v.siren = true;
        const engine: Engine = { v, station: a.station!, phase: 'road', stuck: 0, idle: 0, crew: [] };
        this.engines.push(engine);
        this.works.set(engine, a);
        a.engines++;
        a.plan = null;
        a.wait = 14;
        return;
      }
      if (k < plan.length - 1) left += e.length;
      if (left > 420) break;
    }
    a.eta = 2; // no room in the street: a moment later
  }

  private at = { x: 0, z: 0 };

  // --- At work ---

  private deploy(e: Engine): void {
    const { v } = e, c = Math.cos(v.heading), s = Math.sin(v.heading), a = this.works.get(e)!;
    e.phase = 'work';
    if (v.driver) v.driver.hold = true;
    const open = (side: number) => !this.streets.push(v.x + c * 1 - s * side * 2, v.z + s * 1 + c * side * 2, 0.3) && !this.fleet.push(v.x + c * 1 - s * side * 2, v.z + s * 1 + c * side * 2, 0.3);
    const fireSide = -s * (a.x - v.x) + c * (a.z - v.z) > 0 ? 1 : -1, side = open(fireSide) ? fireSide : -fireSide;
    for (let i = 0; i < 3; i++) {
      const u = [2.1, 1.1, -v.spec.length / 2 + 0.2][i], w = side * (v.spec.width / 2 + 0.5), x = v.x + c * u - s * w, z = v.z + s * u + c * w;
      const figure = new Firefighter();
      this.group.add(figure.group);
      const back = v.spec.length / 2 + 0.05;
      e.crew.push({ figure, x, z, heading: v.heading, speed: 0, phase: i, lance: i < 2, trail: i < 2 ? [v.x - c * back - s * (i ? 0.55 : -0.55), v.z - s * back + c * (i ? 0.55 : -0.55)] : [], hose: null, drawn: 0, goal: i < 2 ? null : [v.x - c * back - c * 0.8, v.z - s * back - s * 0.8], think: i * 0.8, stuck: 0, dodge: 0, jet: null, target: null, home: false });
    }
  }

  /** Where to stand: in sight of the fire, out of its heat, not under its smoke. */
  private stand(e: Engine, m: Crew, f: Fire): [number, number] | null {
    const o = f.fuel.at(), safe = Math.min(13, Math.max(f.fuel.r + 3.4, reach(this.fires.sources.filter((s) => Math.hypot(s.x - o.x, s.z - o.z) < 6).reduce((p, s) => p + s.power, 0), 3.6))), { wind } = this.fires, w = Math.hypot(wind.x, wind.z) || 1;
    let best: [number, number] | null = null, top = Infinity;
    for (let i = 0; i < 20; i++)
      for (const r of [safe, safe + 2.5]) {
        const a = (i / 20) * Math.PI * 2, x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
        if (this.streets.push(x, z, 0.35) || this.fleet.push(x, z, 0.35) || !this.streets.sight(x, z, o.x + Math.cos(a) * (f.fuel.r + 0.4), o.z + Math.sin(a) * (f.fuel.r + 0.4))) continue;
        const mates = this.engines.flatMap((q) => q.crew).some((q) => q !== m && q.goal && Math.hypot(q.goal[0] - x, q.goal[1] - z) < 2);
        const score = Math.hypot(x - m.x, z - m.z) + Math.max(0, (Math.cos(a) * wind.x + Math.sin(a) * wind.z) / w) * Math.min(9, w) + (mates ? 8 : 0) + Math.max(0, this.fires.flux(x, z) - 4) * 4 + (Math.hypot(x - e.v.x, z - e.v.z) > HOSE ? 200 : 0) + (r > safe ? 1.5 : 0);
        if (score < top) { top = score; best = [x, z]; }
      }
    return best;
  }

  private walk(m: Crew, dt: number, pace: number): boolean {
    // Whatever rolls up to them pushes them aside, standing or not.
    for (const p of [this.fleet.push(m.x, m.z, 0.3), this.streets.push(m.x, m.z, 0.3)]) if (p) { m.x += p[0]; m.z += p[1]; }
    if (!m.goal) { m.speed = 0; return true; }
    const dx = m.goal[0] - m.x, dz = m.goal[1] - m.z, d = Math.hypot(dx, dz);
    if (d < 0.35) { m.speed = 0; return true; }
    m.dodge = Math.abs(m.dodge) < dt ? 0 : m.dodge - Math.sign(m.dodge) * dt;
    const a = Math.atan2(dz, dx) + (m.dodge ? Math.sign(m.dodge) * 1.35 : 0) - m.heading;
    m.heading += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 9);
    m.speed += (Math.min(pace, d * 3 + 0.4) - m.speed) * Math.min(1, dt * 6);
    const ox = m.x, oz = m.z;
    m.x += Math.cos(m.heading) * m.speed * dt;
    m.z += Math.sin(m.heading) * m.speed * dt;
    for (const p of [this.streets.push(m.x, m.z, 0.3), this.fleet.push(m.x, m.z, 0.3)]) if (p) { m.x += p[0]; m.z += p[1]; }
    // Held by a car or a tree: goes round it, on one side then on the other.
    m.stuck = Math.hypot(m.x - ox, m.z - oz) < m.speed * dt * 0.4 ? m.stuck + dt : Math.max(0, m.stuck - dt);
    if (m.stuck > 0.35) { m.stuck = 0; m.dodge = (this.random() < 0.5 ? -1 : 1) * (0.7 + this.random() * 0.9); }
    m.phase += m.speed * dt * 2.6;
    if (m.lance && !m.home) { const n = m.trail.length; if (Math.hypot(m.trail[n - 2] - m.x, m.trail[n - 1] - m.z) > 0.9) m.trail.push(m.x, m.z); }
    return false;
  }

  private hose(m: Crew, now: number, done: boolean): void {
    if (now - m.drawn < (done ? 1.5 : 0.25) || m.trail.length < 4) return;
    m.drawn = now;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < m.trail.length; i += 2) pts.push(new THREE.Vector3(m.trail[i], i ? this.streets.height(m.trail[i], m.trail[i + 1]) + 0.04 : 0.8, m.trail[i + 1]));
    const c = Math.cos(m.heading), s = Math.sin(m.heading);
    pts.push(new THREE.Vector3(m.x - c * 0.5, this.streets.height(m.x, m.z) + 0.1, m.z - s * 0.5), new THREE.Vector3(m.x + c * 0.28 + s * 0.02, this.streets.height(m.x, m.z) + 1.06, m.z + s * 0.28 - c * 0.02));
    const g = finish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), Math.min(160, pts.length * 4), 0.035, 6), 0x9c2b1c, [0.8, 0, 0]);
    if (!m.hose) { m.hose = new THREE.Mesh(g, materials.solid); m.hose.castShadow = true; m.hose.frustumCulled = false; this.group.add(m.hose); } else { m.hose.geometry.dispose(); m.hose.geometry = g; }
  }

  private fight(e: Engine, dt: number, now: number): void {
    const a = this.works.get(e)!, list = this.near(a.x, a.z, 45);
    e.idle = list.length ? 0 : e.idle + dt;
    for (const m of e.crew) {
      m.jet = null;
      m.think -= dt;
      if (m.lance && list.length && (m.think < 0 || (m.target && m.target.out))) {
        m.think = 2.5;
        // Each takes what is strongest near them, and the second one cools the other side.
        const score = (f: Fire) => { const o = f.fuel.at(); return (f.power + 250) / (30 + Math.hypot(o.x - m.x, o.z - m.z)) * (f === m.target ? 1.25 : 1) * (e.crew.some((q) => q !== m && q.target === f) && list.length > 1 ? 0.55 : 1); };
        const was = m.target, next = list.reduce((b, f) => (score(f) > score(b) ? f : b));
        m.target = next;
        const o = next.fuel.at(), far = Math.hypot(o.x - m.x, o.z - m.z);
        // Moves only if the place is no longer good: too hot, too far, or the fire has shrunk.
        if (next !== was || !m.goal || this.fires.flux(m.x, m.z) > 6 || far > THROW - 2 || (far > next.fuel.r + 7 && next.power < 1200)) m.goal = this.stand(e, m, next) ?? m.goal;
      }
      const there = this.walk(m, dt, 3.4), f = m.target, o = f && !f.out ? f.fuel.at() : null;
      if (m.lance && o && list.length) {
        const d = Math.hypot(o.x - m.x, o.z - m.z), sees = d < THROW && this.streets.sight(m.x, m.z, o.x + ((m.x - o.x) / d) * (f!.fuel.r + 0.4), o.z + ((m.z - o.z) / d) * (f!.fuel.r + 0.4));
        if (sees && (there || (m.stuck > 0.2 && d < 12))) {
          m.speed = 0;
          const turn = Math.atan2(o.z - m.z, o.x - m.x) - m.heading;
          m.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 6);
          // Sweeps over what burns.
          const v = f!.fuel.vehicle, [p, q] = v ? this.fires.extent(f!) : [-f!.fuel.r * 0.6, f!.fuel.r * 0.6], u = (p + q) / 2 + ((q - p) / 2) * Math.sin(now * 1.1 + m.phase), h = v ? v.heading : m.heading + Math.PI / 2;
          const tx = o.x + Math.cos(h) * u, tz = o.z + Math.sin(h) * u, floor = this.streets.height(m.x, m.z), low = f!.fuel.stock.low ?? 0, ty = o.y + low + Math.min(f!.fuel.high * 0.55, 1.6);
          m.jet = { x: m.x + Math.cos(m.heading) * 0.95, y: floor + 1.1, z: m.z + Math.sin(m.heading) * 0.95, tx, ty, tz };
          this.fires.douse(tx, tz, FLOW * dt, dt);
        }
      } else if (m.lance && there && !m.home) m.goal = null;
      this.pose(m, now);
      if (m.lance) this.hose(m, now, there);
    }
    if (e.idle > 4) this.pack(e);
  }

  private pose(m: Crew, now: number): void {
    const g = m.figure.group, j = m.jet;
    g.position.set(m.x, this.streets.height(m.x, m.z), m.z);
    g.rotation.y = -m.heading;
    if (j) m.figure.aim(Math.atan2(j.ty - j.y + 0.06 * Math.hypot(j.tx - j.x, j.tz - j.z), Math.hypot(j.tx - j.x, j.tz - j.z)), now);
    else { m.figure.rest(); m.figure.walk(m.phase, Math.min(1, m.speed / 3.4), false); }
  }

  private pack(e: Engine): void {
    const { v } = e, c = Math.cos(v.heading), s = Math.sin(v.heading);
    e.phase = 'pack';
    e.idle = 0;
    for (const m of e.crew) {
      const side = -s * (m.x - v.x) + c * (m.z - v.z) > 0 ? 1 : -1;
      m.home = true;
      m.goal = [v.x + c * 1.4 - s * side * (v.spec.width / 2 + 0.45), v.z + s * 1.4 + c * side * (v.spec.width / 2 + 0.45)];
      if (m.hose) { this.group.remove(m.hose); m.hose.geometry.dispose(); m.hose = null; }
    }
  }

  private dismiss(e: Engine): void {
    for (const m of e.crew) {
      this.group.remove(m.figure.group);
      m.figure.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      if (m.hose) { this.group.remove(m.hose); m.hose.geometry.dispose(); }
    }
    e.crew = [];
    this.engines.splice(this.engines.indexOf(e), 1);
    this.works.delete(e);
  }

  update(dt: number, x: number, z: number): void {
    if (dt <= 0) return;
    this.at = { x, z };
    this.clock += dt;
    this.listen(dt);
    for (const e of [...this.engines]) {
      const { v } = e, d = v.driver, a = this.works.get(e)!;
      // Taken by the player, lost, or burnt itself.
      if (!d || !this.fleet.all.has(v) || v.damage.health < 0.15) { if (!v.rig) v.siren = false; this.dismiss(e); continue; }
      if (e.phase === 'road') {
        const far = Math.hypot(v.x - a.x, v.z - a.z);
        e.stuck = Math.abs(v.speed) < 0.4 ? e.stuck + dt : 0;
        if (!this.near(a.x, a.z).length) { v.siren = false; this.traffic.free(v); this.dismiss(e); } else if (d.arrived || (e.stuck > 2.5 && far < 24) || (e.stuck > 6 && far < HOSE)) this.deploy(e);
        else if (e.stuck > 40) { v.siren = false; this.traffic.free(v); this.dismiss(e); }
      } else if (e.phase === 'work') this.fight(e, dt, this.clock);
      else {
        e.idle += dt;
        let ready = true;
        for (const m of e.crew) { m.jet = null; if (!this.walk(m, dt, 2)) ready = false; this.pose(m, this.clock); }
        // It started again behind their back.
        if (this.near(a.x, a.z).some((f) => f.power > 150)) { e.phase = 'work'; e.idle = 0; for (const m of e.crew) { m.home = false; m.goal = null; m.trail = m.trail.slice(0, 2); m.think = 0; } } else if (ready || e.idle > 25) { v.siren = false; d.hold = false; this.traffic.free(v); this.dismiss(e); }
      }
    }
    this.jets = this.engines.flatMap((e) => e.crew).flatMap((m) => (m.jet ? [m.jet] : []));
  }

  /** People at work, whom nobody runs over. */
  people(): { x: number; z: number; r: number }[] { return this.engines.flatMap((e) => e.crew.map((m) => ({ x: m.x, z: m.z, r: 0.35 }))); }
}
