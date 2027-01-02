import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { bikeSide, bikeWidth, RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';
import { type Cyclist, Cyclists, rideable } from '../src/vehicles/cyclists';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import { along, StreetGraph } from '../src/vehicles/graph';
import { type Obstacle, Traffic } from '../src/vehicles/traffic';
import { CollisionWorld } from '../src/world/collision';
import type { City } from '../src/world/city';
import { signalState } from '../src/world/sky';

const read = (f: string) => JSON.parse(readFileSync(`public/map/almagro/${f}`, 'utf8'));
const index: MapIndex = read('index.json'), net = new RoadNetwork(read('roads.json'));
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
  const traffic = new Traffic(graph, fleet, dice(seed));
  traffic.target = cars;
  const cyclists = new Cyclists(graph, fleet, traffic, dice(seed + 1));
  // A corner of two cycle lanes in the middle of the map
  const corner = graph.nodes.filter((n) => n.out.filter((e) => e.road.bike).length > 2).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
  return { graph, fleet, traffic, cyclists, corner };
}
type Town = ReturnType<typeof town>;

function run({ fleet, traffic, cyclists, corner }: Town, seconds: number, people: Obstacle[] = [], each: (time: number) => void = () => {}) {
  for (let n = 0; n < seconds / DT; n++) {
    traffic.update(DT, n * DT, corner.x, corner.z, people);
    cyclists.update(DT, n * DT, corner.x, corner.z, people);
    fleet.update(corner.x, corner.z);
    fleet.simulate(null, DT / 2);
    fleet.simulate(null, DT / 2);
    each(n * DT);
  }
}
const legOf = (c: Cyclist) => c.legs.find((l) => c.at <= l.to)!;
/** Long stretch of lane near the corner. */
const stretch = (t: Town) => t.graph.edges.filter((e) => e.road.bike && e.length > 90).sort((a, b) => Math.hypot(a.pts[0] - t.corner.x, a.pts[1] - t.corner.z) - Math.hypot(b.pts[0] - t.corner.x, b.pts[1] - t.corner.z))[0];

describe('cyclists', () => {
  it.each([1, 3, 6])('ride on the lanes, both ways, and stop at red lights (%i)', (seed) => {
    const t = town(seed), ways = new Set<string>(), was = new Map<Cyclist, number>();
    let out = 0, samples = 0, red = 0, crossings = 0, falls = 0, moving = 0, longest = 0, jump = 0;
    const last = new Map<Cyclist, [number, number]>();
    t.cyclists.onOff = () => { falls++; };
    run(t, 120, [], (time) => {
      for (const c of t.cyclists.list) {
        const l = legOf(c), p = last.get(c), step = p ? Math.hypot(c.v.x - p[0], c.v.z - p[1]) : 0;
        last.set(c, [c.v.x, c.v.z]);
        jump = Math.max(jump, step);
        samples++;
        if (c.v.speed > 1) moving++;
        longest = Math.max(longest, c.driver.waited);
        if (l.edge) {
          const r = l.edge.road, q = along(l.edge.pts, c.driver.s, 0), side = (-(c.v.x - q.x) * Math.sin(q.angle) + (c.v.z - q.z) * Math.cos(q.angle)) * (l.edge.reversed ? -1 : 1) * bikeSide(r);
          if (side < r.width / 2 - bikeWidth(r) + 0.25 || side > r.width / 2) out++;
          ways.add(`${Math.round(q.x / 90)},${Math.round(q.z / 90)},${l.edge.reversed}`);
          was.set(c, l.to);
        } else if (l.node >= 0 && was.delete(c) && t.graph.nodes[l.node].signal) { crossings++; if (signalState(time, l.group) === 2) red++; }
      }
    });
    expect(t.cyclists.list.length).toBeGreaterThan(8);
    expect(out / samples).toBeLessThan(0.002);
    expect(crossings).toBeGreaterThan(5);
    expect(red).toBe(0);
    expect(falls).toBeLessThan(2); // now and then a bus cuts a corner
    expect(longest).toBeLessThan(45);
    expect(jump).toBeLessThan(0.25);
    expect(moving / samples).toBeGreaterThan(0.5);
    expect([...ways].some((w) => w.endsWith('true') && ways.has(w.replace('true', 'false')))).toBe(true);
  }, 20000);

  it('have the left lane of Corrientes and Córdoba for themselves, one way', () => {
    for (const [name, west] of [['Avenida Corrientes', false], ['Avenida Córdoba', true]] as const) {
      const roads = net.roads.filter((r) => r.name === name && r.cls === 'primary' && r.oneway !== 0), long = (l: typeof roads) => l.reduce((a, r) => a + r.length, 0);
      expect(long(roads.filter((r) => r.bike && !r.bikeBoth))).toBeGreaterThan(long(roads) * 0.99);
      const t = town(11), mid = roads.sort((a, b) => Math.abs(a.pts[0]) - Math.abs(b.pts[0]))[0];
      Object.assign(t.corner, { x: mid.pts[0], z: mid.pts[1] });
      let riders = 0, wrong = 0, cars = 0, inside = 0;
      run(t, 60, [], () => {
        for (const c of t.cyclists.list) { const l = legOf(c); if (l.edge?.road.name === name) { riders++; if (Math.cos(c.v.heading) < 0 !== west) wrong++; } }
        for (const v of t.traffic.cars) {
          const d = v.driver!, e = d.edge;
          if (e.road.name !== name || !e.road.bike || d.s < 20 || d.s > e.length - 20) continue;
          const q = along(e.pts, d.s, 0), off = -(v.x - q.x) * Math.sin(q.angle) + (v.z - q.z) * Math.cos(q.angle);
          cars++;
          if (off - v.spec.width / 2 < -e.road.width / 2 + bikeWidth(e.road) - 0.3) inside++;
        }
      });
      expect(riders).toBeGreaterThan(3000);
      expect(wrong).toBe(0);
      expect(cars).toBeGreaterThan(3000);
      expect(inside / cars).toBeLessThan(0.02);
    }
  }, 20000);

  it('pass somebody who stands in the lane of an avenue', () => {
    const t = town(12, 0), e = t.graph.edges.filter((o) => rideable(o) && !o.road.bikeBoth && o.length > 120)[0], c = t.cyclists.launch(e, 15)!;
    Object.assign(t.corner, { x: e.pts[0], z: e.pts[1] });
    t.cyclists.target = 0;
    const way = c.dist.findIndex((d) => d > 35) * 2, me = { x: c.pts[way], z: c.pts[way + 1], r: 0.32 };
    let closest = Infinity;
    run(t, 20, [me], () => { closest = Math.min(closest, c.v.distance(me.x, me.z)); });
    expect(closest).toBeGreaterThan(0.33); // no contact
    expect(c.driver.edge !== e || c.driver.s > 60).toBe(true);
  });

  it('do not hold up the cars', () => {
    const pace = (bikes: number) => { const t = town(5); let sum = 0, n = 0; t.cyclists.target = bikes; run(t, 90, [], () => { for (const v of t.traffic.cars) { sum += v.speed; n++; } }); return sum / n; };
    const without = pace(0), with_ = pace(18);
    expect(with_).toBeGreaterThan(without * 0.85);
  }, 20000);

  it('stop for somebody in the lane, ring, and go back when they stay', () => {
    const t = town(7, 0), e = stretch(t), c = t.cyclists.launch(e, 15)!;
    let bells = 0, closest = Infinity, gone = 0;
    t.cyclists.target = 0;
    t.cyclists.onBell = () => { bells++; };
    const way = (c.dist.findIndex((d) => d > 35)) * 2, me = { x: c.pts[way], z: c.pts[way + 1], r: 0.32 };
    run(t, 25, [me], () => { closest = Math.min(closest, c.v.distance(me.x, me.z)); gone = Math.hypot(c.v.x - me.x, c.v.z - me.z); });
    expect(closest).toBeGreaterThan(0.35);
    expect(bells).toBeGreaterThan(0);
    expect(gone).toBeGreaterThan(10);
  });

  it('fall when a car hits them, and leave the bicycle to whoever takes it', () => {
    const t = town(8, 0), e = stretch(t), off: [number, number][] = [], calm: unknown[] = [];
    t.cyclists.onOff = (_, thrown) => { if (thrown) off.push(thrown); else calm.push(0); };
    t.cyclists.target = 0;
    t.corner.x = e.pts[0]; t.corner.z = e.pts[1];
    const c = t.cyclists.launch(e, 20)!, a = c.v.heading, car = t.fleet.add(new Vehicle('auto', 0, c.v.x - Math.cos(a) * 5, c.v.z - Math.sin(a) * 5, a));
    car.speed = 12;
    t.fleet.driven = car;
    for (let n = 0; n < 60; n++) { car.x += car.vx * DT; car.z += car.vz * DT; t.fleet.update(car.x, car.z); t.fleet.simulate(null, DT); t.cyclists.update(DT, 0, car.x, car.z, []); }
    expect(off.length).toBe(1);
    expect(Math.hypot(...off[0])).toBeGreaterThan(5);
    expect(t.cyclists.list.length).toBe(0);
    const other = t.cyclists.launch(e, 60)!;
    other.v.driver = null;
    t.cyclists.update(DT, 0, car.x, car.z, []);
    expect(calm.length).toBe(1);
    expect(t.fleet.all.has(other.v)).toBe(true);
  });
});
