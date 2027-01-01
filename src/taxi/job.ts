import type { People, Walker } from '../player/people';
import type { RoadNetwork } from '../map/roads';
import type { Vehicle } from '../vehicles/fleet';
import { along, type Edge, progress, type StreetGraph } from '../vehicles/graph';
import { Meter, pesos } from './fare';

/** Well-known places of the map that passengers ask for; positions come from the map data. */
const PLACES: [name: string, x: number, z: number][] = [
  ['Subte Carlos Gardel', 953, -564], ['Subte Castro Barros', 24, 282], ['Subte Loria', 569, 186],
  ['Subte Medrano', 85, -662], ['Subte Río de Janeiro', -706, 677], ['Subte Ángel Gallardo', -861, -777],
  ['Abasto Shopping', 980, -692], ['Hospital Italiano', -208, -209], ['Sanatorio Güemes', -52, -1349],
  ['Facultad de Psicología', 845, 346], ['Basílica María Auxiliadora', -112, 599], ['IMPA', -446, 222],
];
const CLIENTS = 2, CALL = 7, NEAR = 16;

export interface Trip { name: string; x: number; z: number; edge: Edge; s: number; /** Length of the way planned at the start, m. */ planned: number }
type Stage = 'free' | 'boarding' | 'ride' | 'refused';

/** Working as a taxi driver: people who hail, the ride, the meter, the money. */
export class TaxiJob {
  /** The taxi the player drives, null on foot or in anything else. */
  taxi: Vehicle | null = null;
  /** False once the player switches the "LIBRE" sign off. */
  on = true;
  stage: Stage = 'free';
  client: Walker | null = null;
  clients: Walker[] = [];
  trip: Trip | null = null;
  meter: Meter | null = null;
  /** 1 content … 0 wants to get out. */
  mood = 1;
  /** Way to follow, as a line, and what is left of it in metres. */
  way: number[] = [];
  left = 0;
  cash = 0;
  rides = 0;
  onSay: (text: string, ms: number) => void = () => {};
  /** A passenger sits down in the taxi, or gets out (null). */
  onSeat: (w: Walker | null, side: -1 | 1) => void = () => {};
  onPaid: () => void = () => {};
  private plan: Edge[] = [];
  private timer = 0;
  private look = 0;
  private still = 0;
  private shaken = 0;
  private corners: { name: string; x: number; z: number }[] = [];

  constructor(private graph: StreetGraph, private net: RoadNetwork, private people: People, private vehicles: () => Iterable<Vehicle>,
    private inside: (x: number, z: number) => boolean = () => true, private random: () => number = Math.random) {
    for (const n of graph.nodes) {
      const names = [...new Set(n.out.map((e) => e.road.name).filter(Boolean))];
      if (names.length >= 2) this.corners.push({ name: `${names[0]} y ${names[1]}`, x: n.x, z: n.z });
    }
  }

  get busy(): boolean { return this.stage === 'ride' || this.stage === 'refused'; }

  /** The player takes the wheel of a taxi, or leaves it. A passenger left behind does not pay. */
  drive(v: Vehicle | null): void {
    if (v === this.taxi) return;
    this.quit();
    this.taxi = v;
  }

  toggle(): void {
    if (this.on) this.quit();
    this.on = !this.on;
    this.onSay(this.on ? 'LIBRE : des clients vont vous faire signe' : 'Hors service', 3000);
  }

  private quit(): void {
    if (this.busy) { this.alight(); this.onSay('Course abandonnée, le client part sans payer', 4000); }
    for (const w of this.clients) this.people.release(w);
    this.clients = [];
    this.reset();
  }

  private reset(): void {
    this.stage = 'free';
    this.client = this.trip = this.meter = null;
    this.way = [];
    this.plan = [];
    this.left = this.still = this.timer = 0;
  }

  /** A shock felt in the taxi, m/s. */
  shock(dv: number): void {
    if (this.stage !== 'ride' || dv < 1 || this.shaken > 0) return;
    this.shaken = 1; // one blow is felt once, however many contacts it is made of
    this.mood -= Math.min(0.6, dv * 0.07);
    if (this.mood > 0) this.onSay('¡Cuidado! Le client s\'inquiète', 2500);
  }

  update(dt: number, hour: number): void {
    const v = this.taxi;
    if (!v || !this.on) return;
    const speed = Math.hypot(v.vx, v.vz);
    if (v.damage.health <= 0 && this.busy) { this.alight(); this.onSay('Taxi en panne : le client descend sans payer', 5000); this.reset(); return; }
    this.look -= dt;
    this.shaken -= dt;
    if (this.stage === 'free') this.wait(v, speed);
    else if (this.stage === 'boarding') this.board(v, speed, dt, hour);
    else this.carry(v, speed, dt, hour);
  }

  /** Keeps a few people hailing around, and sees whether the taxi stops for one. */
  private wait(v: Vehicle, speed: number): void {
    this.clients = this.clients.filter((w) => {
      if (!this.people.has(w)) return false;
      if (w.down <= 0) return true;
      this.people.release(w);
      return false;
    });
    if (this.look <= 0 && this.clients.length < CLIENTS) {
      this.look = 1.2;
      const w = this.people.hail((e, s, x, z) => this.score(v, e, s, x, z));
      if (w) this.clients.push(w);
    }
    if (speed > 0.8) return;
    const w = this.clients.filter((o) => o.task!.there && v.distance(o.x, o.z) < CALL).sort((a, b) => v.distance(a.x, a.z) - v.distance(b.x, b.z))[0];
    if (!w) return;
    this.client = w;
    this.stage = 'boarding';
    this.timer = 0;
  }

  /** How good a kerb is to wait for this taxi; 0 is out of the question. */
  private score(v: Vehicle, e: Edge, s: number, x: number, z: number): number {
    const d = Math.hypot(x - v.x, z - v.z);
    if (d < 25 || !this.inside(x, z) || s < 16 || s > e.length - 16) return 0;
    if (this.clients.some((w) => Math.hypot(w.x - x, w.z - z) < 30)) return 0;
    // Room for the taxi along the kerb.
    for (const o of this.vehicles()) if (!o.driver && o !== v && Math.abs(o.x - x) < 9 && Math.abs(o.z - z) < 9 && o.distance(x, z) < 4) return 0;
    const ahead = ((x - v.x) * Math.cos(v.heading) + (z - v.z) * Math.sin(v.heading)) / d;
    return 1 + Math.max(0, ahead) * 4 + (e.road.width > 8 ? 1 : 0);
  }

  private door(v: Vehicle, side: number, out: number): { x: number; z: number } {
    const c = Math.cos(v.heading), s = Math.sin(v.heading), a = -0.55, b = side * (v.spec.width / 2 + out);
    return { x: v.x + c * a - s * b, z: v.z + s * a + c * b };
  }

  private board(v: Vehicle, speed: number, dt: number, hour: number): void {
    const w = this.client!;
    this.timer += dt;
    if (!this.people.has(w) || w.down > 0 || speed > 2 || v.distance(w.x, w.z) > CALL + 3) {
      if (this.people.has(w) && w.down <= 0) this.people.wave(w);
      this.stage = 'free';
      this.client = null;
      return;
    }
    const side = v.local(w.x, w.z)[1] > 0 ? 1 : -1, d = this.door(v, side, 0.36);
    w.task!.x = d.x;
    w.task!.z = d.z;
    w.task!.hail = false;
    // Something may bar the way to the door: after a while being close is enough.
    if (Math.hypot(w.x - d.x, w.z - d.z) > 0.55 && !(this.timer > 7 && v.distance(w.x, w.z) < 3.5)) return;
    const trip = this.choose(v);
    if (!trip) { this.people.release(w); this.clients = this.clients.filter((o) => o !== w); this.reset(); return; }
    this.people.remove(w);
    for (const o of this.clients) if (o !== w) this.people.release(o);
    this.clients = [];
    this.trip = trip;
    this.meter = new Meter(hour);
    this.mood = 1;
    this.still = 0;
    this.stage = 'ride';
    this.onSeat(w, side);
    this.onSay(`« Buenas, a ${trip.name}, por favor. »`, 6000);
  }

  /** A real place far enough to be worth a taxi, which can be reached by car. */
  private choose(v: Vehicle): Trip | null {
    for (let n = 0; n < 40; n++) {
      const list = this.random() < 0.35 ? PLACES.map(([name, x, z]) => ({ name, x, z })) : this.corners;
      const p = list[Math.floor(this.random() * list.length)], d = Math.hypot(p.x - v.x, p.z - v.z);
      if (d < 500 || d > 2400 || !this.inside(p.x, p.z)) continue;
      const there = this.graph.closest(p.x, p.z);
      if (!there || there.edge.length < 30) continue;
      const s = Math.min(there.edge.length - 14, Math.max(14, there.s)), at = along(there.edge.pts, s, 0);
      if (!this.inside(at.x, at.z)) continue;
      const trip: Trip = { name: p.name, x: at.x, z: at.z, edge: there.edge, s, planned: 0 };
      if (!this.guide(v, trip) || this.left < 500 || this.left > 4500) continue;
      trip.planned = this.left;
      return trip;
    }
    return null;
  }

  /** Works out the way from the taxi to the destination, if it is not on it already. */
  private guide(v: Vehicle, t: Trip): boolean {
    const here = this.graph.closest(v.x, v.z, v.heading);
    if (!here) return false;
    const k = this.plan.indexOf(here.edge);
    if (k >= 0 && this.plan[this.plan.length - 1] === t.edge && (k < this.plan.length - 1 || here.s < t.s + NEAR)) this.plan = this.plan.slice(k);
    else {
      const plan = this.graph.route(here, t);
      if (!plan) return false;
      this.plan = plan;
    }
    this.way = [v.x, v.z];
    this.left = 0;
    this.plan.forEach((e, i) => {
      const from = i ? 0 : here.s, to = i === this.plan.length - 1 ? t.s : e.length;
      this.left += Math.max(0, to - from);
      const a = along(e.pts, from, 0);
      if (i) this.way.push(a.x, a.z);
      for (let q = 2; q < e.pts.length - 2; q += 2) { const s = progress(e.pts, e.pts[q], e.pts[q + 1]); if (s > from && s < to) this.way.push(e.pts[q], e.pts[q + 1]); }
      if (i === this.plan.length - 1) this.way.push(t.x, t.z);
      else this.way.push(e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]);
    });
    return true;
  }

  private carry(v: Vehicle, speed: number, dt: number, hour: number): void {
    const t = this.trip!, m = this.meter!;
    this.still = speed < 0.6 ? this.still + dt : 0;
    if (this.stage === 'refused') {
      if (this.still < 0.4) return;
      this.alight();
      this.onSay('Le client descend sans payer', 4000);
      this.reset();
      return;
    }
    m.step(speed * dt, dt, hour);
    if (this.look <= 0) { this.look = 0.3; this.guide(v, t); }
    // Going round in circles to make the meter run does not go unnoticed.
    if (m.driven > t.planned * 1.6 + 400) this.mood -= dt * 0.015;
    if (this.mood <= 0) {
      this.mood = 0;
      this.stage = 'refused';
      this.way = [];
      this.onSay('« ¡Pare acá! » Le client veut descendre : arrêtez-vous', 6000);
      return;
    }
    if (this.still < 0.5 || Math.hypot(v.x - t.x, v.z - t.z) > Math.max(NEAR, t.edge.road.width / 2 + 6)) return;
    this.cash += m.total;
    this.rides++;
    this.alight();
    this.onSay(`${t.name} : ${pesos(m.total)} (${m.fichas} fichas, ${(m.driven / 1000).toFixed(1).replace('.', ',')} km). ¡Gracias!`, 7000);
    this.reset();
    this.look = 5;
    this.onPaid();
  }

  /** Puts the passenger back on the pavement side of the taxi. */
  private alight(): void {
    const v = this.taxi!, w = this.client;
    this.onSeat(null, 1);
    if (!w) return;
    const hit = this.net.nearest(v.x, v.z, (r) => r.cls !== 'service'), l = hit ? v.local(hit.x, hit.z)[1] : -1, kerb = l > 0 ? -1 : 1;
    const free = [kerb, -kerb].map((s) => this.door(v, s, 0.4)).find((p) => ![...this.vehicles()].some((o) => o !== v && o.distance(p.x, p.z) < 0.35));
    const p = free ?? this.door(v, kerb, 0.4);
    this.people.add(w, p.x, p.z, v.heading + (kerb * Math.PI) / 2);
  }
}
