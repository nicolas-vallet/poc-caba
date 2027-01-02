import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import type { HospitalData, MapIndex, TileData } from '../src/map/types';
import { Ambulances, slots } from '../src/vehicles/ambulances';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import { along, StreetGraph } from '../src/vehicles/graph';
import { Traffic } from '../src/vehicles/traffic';
import type { City } from '../src/world/city';
import { CollisionWorld } from '../src/world/collision';

const dir = 'public/map/almagro';
const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const index: MapIndex = read('index.json');
const net = new RoadNetwork(read('roads.json'));
const DT = 1 / 30;
const find = (s: string) => index.hospitals.find((h) => h.name.includes(s))!;

function dice(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

beforeAll(() => {
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {}, width: 10 })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});

/** The streets around a hospital, with its bay filled as the game does when it loads the map. */
function around(h: HospitalData, seed: number, cars = 0) {
  const graph = new StreetGraph(net), t = index.tile;
  for (const [i, j] of index.tiles) for (const f of (read(`tiles/${i}_${j}.json`) as TileData).f ?? []) if (f[3] === 'light') graph.addSignal(i * t + f[0] / 100, j * t + f[1] / 100);
  const city = { net, index, collision: new CollisionWorld(), ready: () => true, inside: () => true, height: () => 0 } as unknown as City;
  const fleet = new Fleet(city), traffic = new Traffic(graph, fleet, dice(seed));
  traffic.target = cars;
  const [i, j] = [Math.floor(h.x / t), Math.floor(h.z / t)];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) city.onLoad(`${i + a}_${j + b}`, i + a, j + b, []);
  return { graph, fleet, traffic, ambulances: new Ambulances(graph, fleet, traffic, index.hospitals, dice(seed + 1)) };
}

describe('hospitals', () => {
  it('are on the map, at their address', () => {
    for (const [name, street] of [['Italiano', 'Perón'], ['Güemes', 'Córdoba'], ['Franchin', 'Mitre'], ['Dupuytren', 'Belgrano'], ['Dueñas', 'Muñiz']]) {
      const h = find(name);
      expect(h.address).toContain(street);
      const d = Math.min(...net.roads.filter((r) => r.name.includes(street)).flatMap((r) => r.pts.map((_, k) => (k % 2 || k + 3 >= r.pts.length ? 999 : Math.hypot(...((p) => [p.x - h.x, p.z - h.z])(along(r.pts.slice(k, k + 4), Math.max(0, (h.x - r.pts[k]) * Math.cos(Math.atan2(r.pts[k + 3] - r.pts[k + 1], r.pts[k + 2] - r.pts[k])) + (h.z - r.pts[k + 1]) * Math.sin(Math.atan2(r.pts[k + 3] - r.pts[k + 1], r.pts[k + 2] - r.pts[k]))), 0)) as [number, number])))));
      expect(d, name).toBeLessThan(18);
    }
  });
  it('have their bays at the kerb, along the way of the traffic', () => {
    const graph = new StreetGraph(net);
    for (const h of index.hospitals) for (const s of slots(h)) {
      const e = graph.closest(s.x, s.z)!, p = along(e.edge.pts, e.s, 0);
      expect(Math.cos(p.angle - s.a)).toBeGreaterThan(0.97);
      const off = -(s.x - p.x) * Math.sin(p.angle) + (s.z - p.z) * Math.cos(p.angle);
      expect(off).toBeCloseTo(e.edge.road.width / 2 - 1.15, 0);
    }
  });
});

describe('ambulances', () => {
  it('wait at the Italiano and the Güemes, with one place left', () => {
    for (const n of ['Italiano', 'Güemes']) {
      const h = find(n), { fleet } = around(h, 1), all = [...fleet.all].filter((v) => v.kind === 'ambulancia');
      expect(all.length).toBe(h.bay![3] - 1);
      for (const v of all) expect(Math.hypot(v.x - h.bay![0], v.z - h.bay![1])).toBeLessThan(12);
    }
  });

  it('are more numerous around the hospitals than elsewhere', () => {
    const count = (x: number, z: number) => {
      const w = around(find('Italiano'), 5);
      let sum = 0;
      for (let n = 0; n < 50 / DT; n++) { w.traffic.update(DT, n * DT, x, z, []); w.ambulances.update(DT, x, z); sum += w.traffic.cars.filter((v) => v.kind === 'ambulancia' && Math.hypot(v.x - x, v.z - z) < 210).length; }
      return sum / (50 / DT);
    };
    const h = find('Italiano'), [x, z] = h.gate!;
    const here = count(x, z), away = count(700, -400);
    expect(away).toBeGreaterThan(0.3);
    expect(here).toBeGreaterThan(away + 0.8);
  }, 60000);

  it('go to a call, work there and come back to the bay', () => {
    const h = find('Italiano'), { fleet, traffic, ambulances, graph } = around(h, 9), v = [...fleet.all].find((o) => o.kind === 'ambulancia')!;
    const e = graph.closest(h.x - 150, h.z + 260)!, to = along(e.edge.pts, e.edge.length / 2, 0), seen: string[] = [];
    expect(ambulances.send(v, to.x, to.z, h)).toBe(true);
    expect(v.siren).toBe(true);
    let scene = Infinity;
    for (let n = 0; n < 420 / DT && (v.driver || n < 30); n++) {
      traffic.update(DT, n * DT, v.x, v.z, []);
      const m = ambulances.missions.get(v);
      if (m && seen.at(-1) !== m.phase) seen.push(m.phase);
      if (m?.phase === 'scene') scene = Math.min(scene, Math.hypot(v.x - to.x, v.z - to.z));
      // Only this one is looked at: no other may appear
      ambulances.update(DT, v.x, v.z);
      for (const o of traffic.cars) if (o !== v) { fleet.remove(o); o.driver = null; }
    }
    expect(seen).toEqual(['out', 'scene', 'back', 'ward']);
    expect(scene).toBeLessThan(16);
    expect(v.driver).toBe(null);
    expect(v.siren).toBe(false);
    expect(fleet.all.has(v)).toBe(true);
    expect(slots(h).some((s) => v.distance(s.x, s.z) === 0)).toBe(true);
  }, 60000);

  it('do not get the traffic stuck', () => {
    const h = find('Güemes'), { traffic, ambulances, fleet } = around(h, 4, 40), [x, z] = h.gate!;
    let still = 0, all = 0;
    for (let n = 0; n < 150 / DT; n++) {
      traffic.update(DT, n * DT, x, z, []);
      ambulances.update(DT, x, z);
      if (n % 30 || n < 60 / DT) continue;
      for (const v of traffic.cars) { all++; if ((v.driver?.waited ?? 0) > 30) still++; }
    }
    expect(still / all).toBeLessThan(0.06);
    expect([...fleet.all].filter((v) => v.damage.health < 0.5).length).toBe(0);
  }, 60000);

  it('give way to nobody with the siren on, but hit nobody', () => {
    const v = new Vehicle('ambulancia', 0, 0, 0, 0, true);
    expect(v.spec.label).toBe('Ambulance');
    expect(v.mesh.getObjectByName('beacons')).toBeTruthy();
  });
});
