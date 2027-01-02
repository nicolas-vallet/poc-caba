import type { Vehicle } from '../vehicles/fleet';
import type { Prop, Props } from '../world/props';
import { flameHeight, PACE, POOL, poolPower, radiation, reach, SHOP, type Stock, TANK, THINGS, tree, VEHICLES } from './fuels';

/** Something that can burn, wherever it is now. */
export interface Fuel {
  /** The vehicle, the thing or the shop itself. */
  id: object;
  kind: string;
  stock: Stock;
  r: number;
  high: number;
  vehicle?: Vehicle;
  thing?: Thing;
  at: () => { x: number; z: number; y: number };
  /** Distance from a point to its surface. */
  gap: (x: number, z: number) => number;
}
/** A standing prop, or something lying around. */
export type Thing = Prop | Props['items'][number];

export interface Fire {
  fuel: Fuel;
  /** Share of it in flames, and what has burnt already, MJ. */
  spread: number;
  burnt: number;
  /** Power now, kW. */
  power: number;
  /** Seconds of play. */
  age: number;
  /** Where it started along a vehicle, and towards which side. */
  from: number;
  side: number;
  /** Largest share reached: what water has to cool down. */
  most: number;
  cooled: number;
  /** Water falling on it now, kg/s, and steam that comes out. */
  water: number;
  steam: number;
  /** Look already given to it, in steps of 1/8. */
  look: number;
  tank: boolean;
  burst: number;
  /** Seconds left of the gas jet of a taxi. */
  jet: number;
  out: 'burnt' | 'drowned' | 'rain' | null;
}

/** Fuel on the road. */
export interface Pool { x: number; z: number; y: number; litres: number; lit: boolean; diesel: boolean; age: number; power: number; /** Lights in so many seconds. */ fuse: number }

/** One place from which heat leaves. */
export interface Source { x: number; z: number; y: number; r: number; power: number; tall: number; /** Where the wind leans the flames, m. */ dx: number; dz: number; fire: Fire | null; dark: number }

export interface Surroundings {
  vehicles: () => Iterable<Vehicle>;
  props: Props | null;
  /** Shops within r metres. The same object each time for the same shop. */
  shops: (x: number, z: number, r: number) => Iterable<readonly [number, number]>;
  height: (x: number, z: number) => number;
}

/** Water that turns to steam takes 2.6 MJ/kg; about a third of a jet does so usefully. Hoses work at the pace of the crew that one sees, not of the fire. */
const WATER = 2600 * 0.35;
const TICK = 0.25;
const MOST_POOLS = 90;
export const poolRadius = (litres: number) => Math.sqrt(litres / POOL.deep / Math.PI);
const size = (v: Vehicle) => VEHICLES[v.kind].energy * (v.kind === 'auto' ? v.spec.mass / 1150 : 1);
const isItem = (t: Thing): t is Props['items'][number] => 'owner' in t;

/** Fire, from the first spark to the ashes: heat, spread, fuel spilt, water. Knows nothing of pictures. */
export class Fires {
  readonly list: Fire[] = [];
  readonly pools: Pool[] = [];
  sources: Source[] = [];
  wind = { x: 0, z: 0 };
  rain = 0;
  /** What has burnt does not burn again, and what was hit may be about to. */
  private done = new WeakSet<object>();
  private fuels = new WeakMap<object, Fuel | null>();
  private heat = new Map<object, { fuel: Fuel; dose: number; soaked: number }>();
  private hot = new Map<Vehicle, number>();
  private leaks = new Map<Vehicle, { rate: number; left: number; pool: Pool | null }>();
  private clock = 0;
  onLight: (f: Fire) => void = () => {};
  /** It has burnt a little more: `level` goes from 0 to 1. */
  onChar: (f: Fire, level: number) => void = () => {};
  onEnd: (f: Fire) => void = () => {};
  onBang: (x: number, y: number, z: number, what: 'tyre' | 'glass' | 'gas' | 'fuel') => void = () => {};

  constructor(private place: Surroundings, private random: () => number = Math.random) {}

  burning(id: object): Fire | null { return this.list.find((f) => f.fuel.id === id) ?? null; }
  /** The vehicle is as good as new: it may burn again. */
  mend(v: Vehicle): void { this.done.delete(v); this.fuels.delete(v); this.heat.delete(v); this.hot.delete(v); this.leaks.delete(v); }
  isBurnt(id: object): boolean { return this.done.has(id); }
  /** An engine about to burst into flames. */
  smoulders(v: Vehicle): boolean { return this.hot.has(v); }

  // --- What can burn ---

  ofVehicle(v: Vehicle): Fuel {
    let f = this.fuels.get(v);
    if (!f) {
      const stock = { ...VEHICLES[v.kind], energy: size(v) };
      this.fuels.set(v, (f = { id: v, kind: v.kind, stock, vehicle: v, r: v.spec.width / 2, high: v.spec.height, at: () => ({ x: v.x, z: v.z, y: this.place.height(v.x, v.z) }), gap: (x, z) => v.distance(x, z) }));
    }
    return f;
  }

  ofThing(t: Thing): Fuel | null {
    // A thing that was knocked over is still the same thing.
    const id = isItem(t) ? t.from ?? t : t;
    let f = this.fuels.get(id);
    if (f !== undefined) { if (f && isItem(t)) f.thing = t; return f; }
    const stuff = isItem(t) ? t.stuff : t.stuff, [l, h, w] = stuff?.size ?? (isItem(t) ? t.body.half.map((v) => v * 2) : [1, 1, 1]);
    const stock = t.kind === 'tree' ? tree(h / 0.85, (stuff?.crown ?? 1) / 0.45) : THINGS[t.kind];
    if (!stock || (isItem(t) && t.vehicle)) { this.fuels.set(id, null); return null; }
    const r = t.kind === 'tree' ? Math.min(2.6, (stuff?.crown ?? 1) * 1.3) : Math.min(1.6, Math.hypot(l, w) / 2);
    const res: Fuel = {
      id, kind: t.kind, stock, r, high: h, thing: t,
      at: () => { const o = res.thing!; return isItem(o) ? { x: o.body.x, z: o.body.z, y: Math.max(o.floor, o.body.y - o.body.reach) } : o; },
      gap: (x, z) => { const o = res.at(); return Math.max(0, Math.hypot(x - o.x, z - o.z) - (t.kind === 'tree' ? r : Math.min(l, w) / 2)); },
    };
    this.fuels.set(id, res);
    return res;
  }

  private ofShop(s: readonly [number, number]): Fuel {
    let f = this.fuels.get(s);
    if (!f) this.fuels.set(s, (f = { id: s, kind: 'shop', stock: SHOP, r: 1.5, high: 3.4, at: () => ({ x: s[0], z: s[1], y: 0.15 }), gap: (x, z) => Math.max(0, Math.hypot(x - s[0], z - s[1]) - 1.2) }));
    return f;
  }

  /** Everything that may burn within r metres of a point, and has not burnt yet. */
  *around(x: number, z: number, r: number): Generator<Fuel> {
    for (const v of this.place.vehicles()) if (Math.abs(v.x - x) < r + 7 && Math.abs(v.z - z) < r + 7 && !this.done.has(v) && v.distance(x, z) < r) yield this.ofVehicle(v);
    const { props } = this.place;
    if (props) {
      for (const p of props.around(x, z, r)) { const f = this.ofThing(p); if (f && !this.done.has(f.id) && f.gap(x, z) < r) yield f; }
      for (const o of props.items) {
        if (o.vehicle || Math.abs(o.body.x - x) > r + 3 || Math.abs(o.body.z - z) > r + 3) continue;
        const f = this.ofThing(o);
        if (f && !this.done.has(f.id) && f.gap(x, z) < r) yield f;
      }
    }
    for (const s of this.place.shops(x, z, r)) if (!this.done.has(s)) yield this.ofShop(s);
  }

  // --- How it starts ---

  light(fuel: Fuel, x?: number, z?: number, spread = 0.012): Fire | null {
    if (this.done.has(fuel.id) || this.burning(fuel.id)) return null;
    const v = fuel.vehicle, [u, w] = v && x !== undefined && z !== undefined ? v.local(x, z) : [v ? this.engine(v) : 0, 0];
    const half = v ? v.spec.length / 2 : 0;
    const f: Fire = {
      fuel, spread, burnt: 0, power: 0, age: 0, from: Math.max(-half, Math.min(half, u)), side: Math.sign(w), most: spread, cooled: 0, water: 0, steam: 0,
      look: 0, tank: !!v && !!TANK[v.kind], burst: 0, jet: 0, out: null,
    };
    this.list.push(f);
    this.heat.delete(fuel.id);
    if (v) this.hot.delete(v);
    this.onLight(f);
    return f;
  }

  private engine(v: Vehicle): number { return v.kind === 'colectivo' ? -v.spec.length / 2 + 0.8 : v.spec.leans ? 0.1 : v.spec.length / 2 - 0.75; }

  /** Sparks: petrol lights at once, dry rubbish sometimes. */
  spark(x: number, z: number, r: number): void {
    for (const p of this.pools) if (!p.lit && !(p.diesel && this.random() < 0.8) && Math.hypot(p.x - x, p.z - z) < r + poolRadius(p.litres)) p.fuse = Math.min(p.fuse, 0.05);
  }

  /**
   * A blow that changed the speed of a vehicle by dv, at (x, z). Real cars seldom burn after a
   * crash; here it takes a hard one, or a vehicle that is nearly wrecked.
   */
  jolt(v: Vehicle, dv: number, x: number, z: number): void {
    const tank = TANK[v.kind];
    if (!tank || this.done.has(v)) return;
    if (dv > 5 && !this.leaks.has(v) && this.random() < (dv - 4) / 16) this.leak(v, 0.05 + 0.02 * dv * this.random());
    if (dv > 3.5) this.spark(x, z, 1.2);
    if (v.damage.health > 0.35 || this.burning(v) || dv < 2.5) return;
    const risk = (0.35 - v.damage.health) * 1.5 + Math.max(0, dv - 9) * 0.04;
    if (this.random() < risk) this.smoulder(v, 3 + this.random() * 11);
  }

  /** The engine catches fire in so many seconds. */
  smoulder(v: Vehicle, seconds: number): void { if (!this.done.has(v) && !this.burning(v)) this.hot.set(v, Math.min(seconds, this.hot.get(v) ?? Infinity)); }

  /** Somebody lights petrol poured at (x, z) against something: it catches in so many seconds, and much faster than by itself. */
  torch(fuel: Fuel, x: number, z: number, seconds: number): void {
    for (const p of this.pools) if (!p.lit && Math.hypot(p.x - x, p.z - z) < 2.5) p.fuse = Math.min(p.fuse, seconds);
    this.lit.push({ fuel, x, z, left: seconds + 0.3 });
  }
  private lit: { fuel: Fuel; x: number; z: number; left: number }[] = [];

  /** As if it had never burnt around here: the game starts again from an earlier moment. */
  snuff(x: number, z: number, r: number): void {
    this.lit = [];
    for (const f of [...this.list]) { const o = f.fuel.at(); if (Math.hypot(o.x - x, o.z - z) < r) { f.most = 0; this.end(f, 'drowned'); } }
    for (let i = this.pools.length - 1; i >= 0; i--) if (Math.hypot(this.pools[i].x - x, this.pools[i].z - z) < r) this.pools.splice(i, 1);
  }

  /** The tank is pierced: litres per second of play. */
  leak(v: Vehicle, rate: number, litres = Math.min(9, (TANK[v.kind]?.litres ?? 0) * 0.35)): void {
    if (litres > 0) this.leaks.set(v, { rate, left: litres, pool: null });
  }

  /** Pours fuel on the ground; a little more joins the puddle that is there. */
  pour(x: number, z: number, litres: number, diesel = false, into: Pool | null = null): Pool {
    if (into && this.pools.includes(into) && Math.hypot(into.x - x, into.z - z) < 0.35 + poolRadius(into.litres) * 0.5) { into.litres = Math.min(7, into.litres + litres); return into; }
    if (this.pools.length >= MOST_POOLS) this.pools.shift();
    const p: Pool = { x, z, y: this.place.height(x, z), litres, lit: false, diesel, age: 0, power: 0, fuse: Infinity };
    this.pools.push(p);
    return p;
  }

  // --- Water ---

  /** Water lands at (x, z), in kg, during dt seconds. */
  douse(x: number, z: number, kg: number, dt: number): void {
    const near = this.list.filter((f) => f.fuel.gap(x, z) < 1.3);
    for (const f of near) f.water += kg / dt / near.length;
    for (const p of this.pools) if (p.lit && Math.hypot(p.x - x, p.z - z) < 1.2 + poolRadius(p.litres)) { p.litres -= kg * 0.02; }
    for (const h of this.heat.values()) if (h.fuel.gap(x, z) < 1.3) { h.dose *= Math.exp(-dt * 3); h.soaked = Math.min(1, h.soaked + dt); }
  }

  // --- What it does around ---

  /** Heat received by a small thing standing at (x, z), kW/m². */
  flux(x: number, z: number, but?: object): number {
    let q = 0;
    for (const s of this.sources) if (!but || s.fire?.fuel.id !== but) q += this.from(s, Math.hypot(x - s.x - s.dx, z - s.z - s.dz), Math.hypot(x - s.x, z - s.z), 0, 1.8);
    return q;
  }

  private from(s: Source, d: number, base: number, low: number, high: number): number {
    let q = radiation(s.power, d);
    // In the flames themselves it is much worse.
    const touch = Math.min(d, base) < s.r + s.tall * 0.14 && low < s.y + s.tall * 0.95 && high > s.y - 0.6;
    if (touch) q = Math.max(q, 30) + 12;
    return Math.min(140, q);
  }

  private gather(): void {
    this.sources = [];
    const wind = Math.hypot(this.wind.x, this.wind.z);
    const add = (x: number, z: number, y: number, r: number, power: number, fire: Fire | null, dark: number, boost = 1) => {
      const length = flameHeight(power, r) * boost, rise = 1.9 * Math.max(power, 1) ** 0.2, lean = Math.atan((0.7 * wind) / rise), tall = length * Math.cos(lean), k = wind > 0.01 ? (length * 0.5 * Math.sin(lean)) / wind : 0;
      this.sources.push({ x, z, y, r, power, tall, dx: this.wind.x * k, dz: this.wind.z * k, fire, dark });
    };
    for (const f of this.list) {
      if (f.power < 1) continue;
      const { fuel } = f, v = fuel.vehicle, o = fuel.at(), wide = fuel.r * Math.sqrt(Math.min(1, f.spread * 1.2 + 0.05));
      if (!v) { add(o.x, o.z, o.y + (fuel.stock.low ?? 0) + (fuel.kind === 'shop' ? 1 : Math.min(1.2, fuel.high * 0.5)), wide, f.power, f, fuel.stock.dark); continue; }
      const [a, b] = this.extent(f), n = Math.max(1, Math.ceil((b - a) / 2.6)), c = Math.cos(v.heading), s = Math.sin(v.heading);
      for (let i = 0; i < n; i++) {
        const u = a + ((i + 0.5) * (b - a)) / n;
        add(v.x + c * u, v.z + s * u, o.y + v.spec.height * 0.55, Math.min(wide, v.spec.width / 2), f.power / n, f, 1);
      }
      // Gas let out by the safety valve of a cylinder: a tall, clean torch.
      if (f.jet > 0) add(v.x - c * v.spec.length * 0.33, v.z - s * v.spec.length * 0.33, o.y + 1, 0.3, 7000, f, 0.1, 1.2);
    }
    for (const p of this.pools) if (p.lit && p.power > 1) add(p.x, p.z, p.y, poolRadius(p.litres), p.power, null, 0.95);
  }

  /** The part of a vehicle in flames, along it. */
  extent(f: Fire): [number, number] {
    const l = f.fuel.vehicle!.spec.length, half = l / 2, long = Math.max(0.5, l * Math.min(1, 0.12 + Math.sqrt(f.spread) * 1.15)) / 2;
    const a = Math.max(-half, f.from - long), b = Math.min(half, f.from + long), rest = 2 * long - (b - a);
    return a <= -half ? [a, Math.min(half, b + rest)] : [Math.max(-half, a - rest), b];
  }

  /** Warms up what is around, and lights what has had enough. */
  private expose(dt: number): void {
    const got = new Map<object, { fuel: Fuel; q: number; x: number; z: number; top: number }>();
    for (const s of this.sources) {
      const r = Math.max(reach(s.power, 9), s.r + s.tall * 0.25) + Math.hypot(s.dx, s.dz);
      for (const fuel of this.around(s.x + s.dx * 0.5, s.z + s.dz * 0.5, r + 0.5)) {
        if (fuel.id === s.fire?.fuel.id) continue;
        const o = fuel.at(), q = this.from(s, fuel.gap(s.x + s.dx, s.z + s.dz), fuel.gap(s.x, s.z), o.y + (fuel.stock.low ?? 0), o.y + fuel.high), e = got.get(fuel.id);
        if (!e) got.set(fuel.id, { fuel, q, x: s.x, z: s.z, top: q }); else { e.q += q; if (q > e.top) { e.top = q; e.x = s.x; e.z = s.z; } }
      }
    }
    for (const [id, e] of got) {
      if (this.burning(id)) continue;
      const { stock } = e.fuel, h = this.heat.get(id) ?? { fuel: e.fuel, dose: 0, soaked: 0 };
      this.heat.set(id, h);
      // Rain keeps what stands in the open cool, and water from the hoses even more.
      const spare = e.q - stock.crit - this.rain * stock.open * 7 - h.soaked * 12;
      h.dose += Math.max(0, spare) * dt * PACE;
      if (h.dose > stock.dose * (1 + this.rain * stock.open * 1.5)) this.light(e.fuel, e.x, e.z);
    }
    for (const [id, h] of this.heat) {
      if (got.has(id)) continue;
      h.dose *= Math.exp((-dt * PACE) / 240);
      h.soaked = Math.max(0, h.soaked - dt / 40);
      if (h.dose < 5 && h.soaked <= 0) this.heat.delete(id);
    }
    // Petrol catches from any flame next to it; fire runs along a trail at a few metres a second.
    for (const p of this.pools) {
      if (p.lit || p.fuse < Infinity) continue;
      const r = poolRadius(p.litres);
      for (const s of this.sources) {
        const d = Math.hypot(s.x - p.x, s.z - p.z) - r - s.r;
        if (d < 0.7 && (!p.diesel || s.power > 300)) { p.fuse = Math.max(0.05, d / 4) * (p.diesel ? 8 : 1); break; }
      }
    }
    // Burning scraps carried by a strong wind.
    const wind = Math.hypot(this.wind.x, this.wind.z);
    for (const s of this.sources) {
      if (s.power < 1200 || wind < 6 || this.random() > dt * 0.014 * (wind - 4) * (1 - this.rain)) continue;
      const k = (0.5 + this.random() * 1.6), x = s.x + this.wind.x * k + (this.random() - 0.5) * 4, z = s.z + this.wind.z * k + (this.random() - 0.5) * 4;
      for (const f of this.around(x, z, 1.8)) if (f.stock.tinder && this.random() < 0.6) { this.light(f); break; }
    }
  }

  // --- Time ---

  update(dt: number): void {
    if (dt <= 0) return;
    for (const t of [...this.lit]) if ((t.left -= dt) <= 0) { this.lit.splice(this.lit.indexOf(t), 1); this.light(t.fuel, t.x, t.z, 0.06); }
    for (const [v, t] of this.hot) {
      if (t <= dt) { this.hot.delete(v); this.light(this.ofVehicle(v)); } else this.hot.set(v, t - dt);
    }
    for (const [v, l] of this.leaks) {
      const n = Math.min(l.left, l.rate * dt), c = Math.cos(v.heading), s = Math.sin(v.heading), b = -v.spec.length * 0.3;
      l.pool = this.pour(v.x + c * b, v.z + s * b, n, TANK[v.kind]?.diesel, l.pool);
      if ((l.left -= n) <= 1e-4) this.leaks.delete(v);
    }
    for (const f of [...this.list]) this.burn(f, dt);
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.age += dt;
      if ((p.fuse -= dt) <= 0 && !p.lit) { p.lit = true; if (p.litres > 1.5) this.onBang(p.x, p.y, p.z, 'fuel'); }
      // Spilt fuel burns in real time: it is a matter of seconds anyway.
      if (p.lit) {
        const w = 2 * poolRadius(p.litres);
        p.power = poolPower(p.litres, w, p.diesel);
        p.litres -= ((p.power / 1000) * dt) / POOL.energy + 0.004 * dt;
      } else p.litres -= dt * (p.diesel ? 0.002 : 0.012) * (1 + this.rain * 3);
      if (p.litres < 0.03) this.pools.splice(i, 1);
    }
    this.gather();
    this.clock += dt;
    if (this.clock >= TICK) { this.expose(this.clock); this.clock = 0; }
  }

  private burn(f: Fire, dt: number): void {
    const { stock, vehicle: v } = f.fuel, t = dt * PACE, wind = Math.hypot(this.wind.x, this.wind.z), damp = this.rain * stock.open;
    f.age += dt;
    const left = Math.max(0, 1 - f.burnt / stock.energy);
    f.spread = Math.min(1, f.spread + 2 * Math.sqrt((f.spread * stock.rise) / stock.peak) * (1 + 0.04 * wind * stock.open) * (1 - 0.85 * damp) * t);
    // Heavy rain puts out what burns in the open, not what is under a roof of sheet metal.
    f.spread -= Math.max(0, damp - 0.25) * 0.003 * t;
    f.steam = 0;
    if (f.water > 0) {
      f.steam = Math.min(f.power, f.water * WATER) / 1000 + f.most * 0.4 * (1 - f.cooled);
      f.spread -= ((f.water * WATER) / stock.peak / 55) * dt;
      // Flames down, the embers inside still have to be cooled, or they start again.
      if (f.spread < 0.03) f.cooled += ((f.water * WATER) / (stock.peak * (0.15 + f.most)) / 65) * dt;
      f.water = 0;
    } else f.cooled = Math.max(0, f.cooled - dt / 30);
    if (f.spread < 0.006) {
      if (damp > 0.3 || f.cooled >= 1) { this.end(f, f.cooled >= 1 ? 'drowned' : 'rain'); return; }
      f.spread = 0.006;
    }
    f.most = Math.max(f.most, f.spread);
    f.power = stock.peak * f.spread * Math.min(1, left / 0.3) * (1 - 0.25 * damp);
    f.burnt += (f.power / 1000) * t;
    if (v) this.wreck(f, v, dt);
    const level = Math.max(f.most * 0.85, f.burnt / stock.energy), look = Math.min(8, Math.floor(level * 9));
    if (look > f.look) { f.look = look; this.onChar(f, look / 8); }
    if (left < 0.02) this.end(f, 'burnt');
  }

  private wreck(f: Fire, v: Vehicle, dt: number): void {
    v.damage.health = Math.min(v.damage.health, Math.max(0, 0.5 - f.spread * 2.6));
    const tank = TANK[v.kind], c = Math.cos(v.heading), s = Math.sin(v.heading);
    const step = [0.16, 0.3, 0.45, 0.6, 0.72].filter((k) => f.most > k).length;
    if (step > f.burst) {
      f.burst = step;
      const side = this.random() < 0.5 ? -1 : 1, u = (this.random() < 0.5 ? -1 : 1) * v.spec.wheelbase / 2;
      this.onBang(v.x + c * u - s * side * 0.8, 0.5, v.z + s * u + c * side * 0.8, step === 1 ? 'glass' : 'tyre');
    }
    // A plastic tank melts and lets its fuel go; the gas of a taxi goes through its safety valve.
    if (f.tank && f.most > 0.55) {
      f.tank = false;
      if (!this.leaks.has(v)) this.leak(v, 0.5, Math.min(5, tank!.litres * 0.15));
      if (tank!.gas) { f.jet = 7; this.onBang(v.x, 1.2, v.z, 'gas'); }
    }
    if (f.jet > 0) f.jet -= dt;
  }

  private end(f: Fire, out: Fire['out']): void {
    f.out = out;
    f.power = 0;
    this.list.splice(this.list.indexOf(f), 1);
    // Put out early enough, it can burn again one day.
    if (out === 'burnt' || f.most > 0.35) this.done.add(f.fuel.id);
    this.onEnd(f);
  }

  /** Forgets what is too far to be seen. */
  forget(x: number, z: number, r: number): void {
    for (const f of [...this.list]) { const o = f.fuel.at(); if (Math.hypot(o.x - x, o.z - z) > r) this.end(f, 'burnt'); }
    for (let i = this.pools.length - 1; i >= 0; i--) if (Math.hypot(this.pools[i].x - x, this.pools[i].z - z) > r) this.pools.splice(i, 1);
  }

  /** Where nobody drives: as far as the heat is unbearable. */
  obstacles(): { x: number; z: number; r: number }[] {
    return this.sources.filter((s) => s.power > 60).map((s) => ({ x: s.x, z: s.z, r: Math.max(s.r, Math.min(7, reach(s.power, 7))) }));
  }

  /** Power of everything that burns, kW. */
  get power(): number { return this.sources.reduce((a, s) => a + s.power, 0); }
}
