import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';
import { BusNetwork } from '../src/vehicles/buses';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import { along, type Edge, progress, StreetGraph } from '../src/vehicles/graph';
import { Traffic } from '../src/vehicles/traffic';
import { CollisionWorld } from '../src/world/collision';
import type { City } from '../src/world/city';
import { signalGroup, signalState } from '../src/world/sky';

const read = (f: string) => JSON.parse(readFileSync(`public/map/almagro/${f}`, 'utf8'));
const index: MapIndex = read('index.json'), net = new RoadNetwork(read('roads.json')), [X, Z] = index.spawn;
/** The frame rate of most screens: speeds must build up even in such small steps. */
const DT = 1 / 60;

function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeAll(() => {
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {}, width: 10 })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});

function town(seed: number, cars = 56) {
  const graph = new StreetGraph(net), t = index.tile;
  for (const [i, j] of index.tiles) for (const f of (read(`tiles/${i}_${j}.json`) as TileData).f ?? []) if (f[3] === 'light') graph.addSignal(i * t + f[0] / 100, j * t + f[1] / 100);
  const fleet = new Fleet({ net, index, collision: new CollisionWorld(), ready: () => true, inside: () => true, height: () => 0 } as unknown as City);
  const traffic = new Traffic(graph, fleet, dice(seed), new BusNetwork(read('buses.json'), graph));
  traffic.target = cars;
  traffic.buses = Math.round(cars / 5);
  const put = (e: Edge, s: number, lane: number, kind: 'auto' | 'colectivo' = 'auto') => { const p = along(e.pts, s, lane); return fleet.add(new Vehicle(kind, 3, p.x, p.z, p.angle)); };
  /** A wide one-way avenue close to the start. */
  const avenue = graph.edges.filter((e) => e.drivable && e.road.cls !== 'residential' && e.road.oneway !== 0 && e.length > 70 && Math.hypot(e.pts[0] - X, e.pts[1] - Z) < 130).sort((a, b) => b.road.width - a.road.width)[0];
  return { graph, fleet, traffic, put, avenue };
}

/** Two minutes of traffic around a place; `each` runs at every step. */
function run({ graph, fleet, traffic }: ReturnType<typeof town>, seconds: number, each: (n: number) => void = () => {}) {
  const s = { crossings: 0, red: 0, streets: 0, top: 0, wedged: 0, seen: 0, horns: 0 }, was = new Map<Vehicle, { edge: Edge; line: number }>();
  traffic.onHonk = () => { s.horns++; };
  for (let n = 0; n < seconds / DT; n++) {
    traffic.update(DT, n * DT, X, Z, []);
    fleet.update(X, Z);
    fleet.simulate(null, DT / 2);
    fleet.simulate(null, DT / 2);
    each(n);
    for (const v of traffic.cars) {
      const d = v.driver!, node = graph.nodes[d.edge.to], line = graph.line(d.edge) + 1 - progress(d.edge.pts, v.x, v.z) - v.spec.length / 2, b = was.get(v);
      if (b && b.edge !== d.edge) s.streets++;
      if (b && b.edge === d.edge && b.line > 0 && line <= 0 && node.signal && node.out.length > 2) {
        s.crossings++;
        if (signalState(n * DT, signalGroup(along(d.edge.pts, d.s, 0).angle)) === 2) s.red++;
      }
      was.set(v, { edge: d.edge, line });
      s.top = Math.max(s.top, v.speed);
      s.seen++;
      if (v.speed < 0.3 && node.out.length > 2 && !d.bus?.open && Math.hypot(v.x - node.x, v.z - node.z) < node.half) s.wedged++;
    }
  }
  return s;
}

describe('a horn', () => {
  it('hurries those in front that go the same way, not the others', () => {
    const t = town(1, 0), e = t.avenue, me = t.put(e, 20, 0);
    const cars = [[45, 0], [5, 0]].map(([s, l]) => { const v = t.put(e, s, l); expect(t.traffic.hire(v, X + 300, Z + 200)).toBe(true); return v; });
    const facing = t.put(e, 30, 3);
    t.traffic.hire(facing, X + 300, Z + 200);
    facing.heading += Math.PI;
    t.traffic.honk(me);
    expect(cars[0].driver!.urge).toBeGreaterThan(2);
    expect(cars[1].driver!.urge).toBe(0);
    expect(facing.driver!.urge).toBe(0);
  });

  it('never makes a jam: horns all the time, and streets flow as well, lights and limits respected', () => {
    const calm = town(5), loud = town(5);
    calm.traffic.honk = () => {};
    const a = run(calm, 120), b = run(loud, 120, (n) => { if (n % 40 === 0) for (const v of loud.traffic.cars) if (v.id % 3 === 0) loud.traffic.honk(v); });
    console.log(JSON.stringify({ a, b }));
    expect(a.streets).toBeGreaterThan(200);
    expect(b.streets).toBeGreaterThan(a.streets * 0.95);
    expect(b.red / b.crossings).toBeLessThan(0.05);
    expect(b.top * 3.6).toBeLessThan(62);
    expect(b.wedged / b.seen).toBeLessThan(0.03);
  }, 60000);
});

describe('impatient drivers', () => {
  it('honk at a vehicle left in their lane, go round it, and do not turn it into a concert', () => {
    const t = town(2);
    t.put(t.avenue, t.avenue.length * 0.55, t.avenue.road.width / 2 - 1.75);
    const s = run(t, 120);
    console.log(JSON.stringify(s));
    expect(s.horns).toBeGreaterThan(0);
    expect(s.horns).toBeLessThan(30);
  }, 60000);

  it('wait in silence at a red light', () => {
    const t = town(3, 0), e = t.graph.edges.find((o) => o.drivable && t.graph.nodes[o.to].signal && t.graph.nodes[o.to].out.length > 2 && o.length > 70)!;
    const group = signalGroup(along(e.pts, e.length - 1, 0).angle), from = Array.from({ length: 200 }, (_, k) => k / 2).find((k) => signalState(k, group) === 2 && signalState(k - 0.5, group) !== 2 && k > 1)!;
    const half = t.graph.nodes[e.to].half, me = t.put(e, e.length - half - 7, 0), behind = t.put(e, e.length - half - 24, 0);
    t.traffic.hire(behind, X, Z);
    let horns = 0;
    t.traffic.onHonk = () => { horns++; };
    for (let k = from; signalState(k, group) === 2; k += DT) t.traffic.update(DT, k, me.x, me.z, []);
    expect(behind.speed).toBeLessThan(0.5);
    expect(horns).toBe(0);
  });
});
