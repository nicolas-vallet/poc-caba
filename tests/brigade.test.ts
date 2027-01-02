import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Brigade } from '../src/fire/brigade';
import { Fires } from '../src/fire/fires';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex, Station } from '../src/map/types';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import { along, StreetGraph } from '../src/vehicles/graph';
import { Traffic } from '../src/vehicles/traffic';
import type { City } from '../src/world/city';
import { CollisionWorld } from '../src/world/collision';

const dir = 'public/map/almagro', read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const index: MapIndex = read('index.json'), stations: Station[] = read('stations.json');
const net = new RoadNetwork(read('roads.json'));
const DT = 1 / 30, dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

beforeAll(() => {
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {}, width: 10 })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});

function street(name: string, seed: number, cars: number, off = 1) {
  const graph = new StreetGraph(net), city = { net, index, stations, collision: new CollisionWorld(), ready: () => true, inside: () => true, height: () => 0 } as unknown as City;
  const fleet = new Fleet(city), traffic = new Traffic(graph, fleet, dice(seed));
  traffic.target = cars;
  const e = graph.edges.filter((o) => o.drivable && o.length > 90 && o.road.name.includes(name))[0], p = along(e.pts, e.length * 0.55, (e.road.width / 2 - 1.1) * off);
  const fires = new Fires({ vehicles: () => fleet.all, props: null, shops: () => [], height: () => 0 }, dice(seed + 1));
  const brigade = new Brigade(graph, fleet, traffic, stations, fires, { push: () => null, height: () => 0, sight: () => true }, dice(seed + 2));
  const car = fleet.add(new Vehicle('auto', 1, p.x, p.z, p.angle));
  for (const o of graph.edges) if (Math.hypot(...((q) => [q.x - p.x, q.z - p.z])(along(o.pts, o.length * 0.5, 0)) as [number, number]) < o.length * 0.6 && o.road === e.road) traffic.closed.add(o);
  return { graph, fleet, traffic, fires, brigade, car, at: p };
}

describe('the fire brigade', () => {
  it('knows the real stations around Almagro', () => {
    expect(stations[0]).toMatchObject({ name: 'Destacamento Miserere' });
    expect(stations.map((s) => s.name)).toContain('Estación VI Villa Crespo');
    expect(Math.hypot(stations[0].x, stations[0].z)).toBeLessThan(1400);
  });

  for (const [name, cars, seed] of [['Medrano', 0, 3], ['Rivadavia', 24, 4], ['Gascón', 14, 5]] as const)
    it(`comes, puts out a car in ${name} with ${cars} vehicles around, and leaves`, () => {
      const s = street(name, seed, cars), f = s.fires.light(s.fires.ofVehicle(s.car))!;
      const log: Record<string, number> = {};
      let heat = 0, gap = Infinity;
      s.brigade.onCall = (a) => { log.call = t; expect(a.station).toBeTruthy(); };
      s.brigade.onDone = () => { log.done = t; };
      let t = 0;
      for (; t < 240 && !log.gone; t += DT) {
        s.fires.update(DT);
        s.brigade.update(DT, s.at.x + 30, s.at.z);
        s.traffic.update(DT, t, s.at.x + 30, s.at.z, [...s.fires.obstacles(), ...s.brigade.people()]);
        const e = s.brigade.engines[0];
        if (e && !log.road) { log.road = t; log.from = Math.hypot(e.v.x - s.at.x, e.v.z - s.at.z); }
        if (e?.phase === 'work' && !log.work) { log.work = t; log.at = Math.hypot(e.v.x - s.at.x, e.v.z - s.at.z); }
        if (s.brigade.jets.length && !log.water) { log.water = t; log.power = f.power; }
        if (f.out && !log.out) log.out = t;
        if (log.out && !s.brigade.engines.length) log.gone = t;
        for (const m of e?.crew ?? []) { heat = Math.max(heat, s.fires.flux(m.x, m.z)); if (m.jet) gap = Math.min(gap, Math.hypot(m.x - s.at.x, m.z - s.at.z)); }
      }
      expect(f.out).toBe('drowned');
      expect(log.at).toBeLessThan(58);
      expect(gap).toBeGreaterThan(3);
      expect(heat).toBeLessThan(14);
      expect(log.gone).toBeLessThan(240);
      expect(s.brigade.group.children).toHaveLength(0);
    }, 60000);
});
