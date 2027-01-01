import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { inPoly } from '../src/map/geo';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';
import { People } from '../src/player/people';
import { Fleet, type Vehicle } from '../src/vehicles/fleet';
import { along, progress, StreetGraph } from '../src/vehicles/graph';
import { Traffic } from '../src/vehicles/traffic';
import { CollisionWorld } from '../src/world/collision';
import type { City } from '../src/world/city';
import { signalGroup, signalState } from '../src/world/sky';

const dir = 'public/map/almagro';
const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const index: MapIndex = read('index.json');
const net = new RoadNetwork(read('roads.json'));
const DT = 1 / 30;

/** Always the same "random" numbers. */
function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeAll(() => {
  // The traffic paints one small texture, which nothing looks at here.
  const ctx = { fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }) };
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});

function city() {
  const graph = new StreetGraph(net), t = index.tile;
  const tiles = index.tiles.map(([i, j]) => ({ i, j, d: read(`tiles/${i}_${j}.json`) as TileData }));
  for (const { i, j, d } of tiles) for (const f of d.f ?? []) if (f[3] === 'light') graph.addSignal(i * t + f[0] / 100, j * t + f[1] / 100);
  return { graph, tiles, fleet: new Fleet({ net, index } as unknown as City) };
}

describe('traffic lights', () => {
  it('never give green or amber to both streets', () => {
    for (let t = 0; t < 90; t += 0.25) expect(signalState(t, 0) < 2 && signalState(t, 1) < 2).toBe(false);
  });
  it('treat both directions of a street alike', () => {
    for (const a of [0, 0.5, 1.4, 2.9]) expect(signalGroup(a)).toBe(signalGroup(a + Math.PI));
  });
});

describe('street graph', () => {
  const { graph } = city();
  it('respects one-way streets and marks the mapped lights', () => {
    for (const e of graph.edges) if (e.road.oneway) expect(e.drivable).toBe(e.reversed === (e.road.oneway === -1));
    expect(graph.nodes.filter((n) => n.signal).length).toBeGreaterThan(100);
  });
  it('measures along a line both ways', () => {
    const line = [0, 0, 10, 0, 10, 10], p = along(line, 14, 2);
    expect([p.x, p.z]).toEqual([expect.closeTo(8), expect.closeTo(4)]);
    expect(progress(line, p.x, p.z)).toBeCloseTo(14);
  });
});

describe('two minutes of traffic', () => {
  const s = { red: 0, crossed: 0, touch: 0, off: 0, seen: 0, top: 0, moved: 0, wrong: 0 };
  beforeAll(() => {
    const { graph, fleet } = city(), [x, z] = index.spawn, cars = new Traffic(graph, fleet, dice(4));
    const was = new Map<Vehicle, { edge: unknown; line: number }>();
    for (let n = 0; n < 120 / DT; n++) {
      const t = n * DT;
      cars.update(DT, t, x, z, []);
      for (const v of cars.cars) {
        const d = v.driver!, node = graph.nodes[d.edge.to], line = d.edge.length - d.s - node.half - 3.2 - v.spec.length / 2, b = was.get(v);
        if (b && b.edge === d.edge && b.line > 0 && line <= 0 && node.signal && node.out.length > 2) {
          s.crossed++;
          if (signalState(t, signalGroup(along(d.edge.pts, d.s, 0).angle)) === 2) s.red++;
        }
        was.set(v, { edge: d.edge, line });
        if (!d.edge.drivable) s.wrong++;
        s.moved += v.speed * DT;
        s.top = Math.max(s.top, v.speed);
        if (n % 15) continue;
        s.seen++;
        const hit = net.nearest(v.x, v.z);
        if (!hit || Math.hypot(hit.x - v.x, hit.z - v.z) > hit.road.width / 2 + 0.5) s.off++;
        const c = Math.cos(v.heading), q = Math.sin(v.heading), l = v.spec.length / 2 - 0.3;
        if (cars.cars.some((o) => o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 14 && [-l, 0, l].some((k) => o.distance(v.x + c * k, v.z + q * k) < 0.3))) s.touch++;
      }
    }
    console.log(JSON.stringify(s));
  }, 60000);

  it('keeps moving', () => expect(s.moved / (s.seen * 15 * DT)).toBeGreaterThan(2.5));
  it('stops at red lights', () => { expect(s.crossed).toBeGreaterThan(20); expect(s.red / s.crossed).toBeLessThan(0.05); });
  it('stays on the carriageway, the right way', () => { expect(s.wrong).toBe(0); expect(s.off / s.seen).toBeLessThan(0.01); });
  it('keeps to a town speed', () => expect(s.top * 3.6).toBeLessThan(62));
  it('hardly ever touches another vehicle', () => expect(s.touch / s.seen).toBeLessThan(0.02));
});

describe('a minute of pedestrians', () => {
  it('walks on the pavements, out of the buildings', () => {
    const { graph, tiles } = city(), [x, z] = index.spawn, people = new People(graph, dice(7));
    const t = index.tile, near = tiles.filter(({ i, j }) => Math.hypot((i + 0.5) * t - x, (j + 0.5) * t - z) < 420);
    const walls = new CollisionWorld();
    for (const { i, j, d } of near) for (const b of d.b ?? []) for (const r of b.p) walls.addRing('', r.map((v, k) => v / 100 + (k % 2 ? j : i) * t), 9);
    people.push = (px, pz, r) => walls.push(px, pz, r);
    const from = new Map<object, { x: number; z: number }>();
    let seen = 0, inside = 0, road = 0;
    for (let n = 0; n < 60 / DT; n++) {
      people.update(DT, x, z, null, []);
      if (n % 60) continue;
      for (const p of people.positions()) {
        seen++;
        if (!from.has(p)) from.set(p, { x: p.x, z: p.z });
        const hit = net.nearest(p.x, p.z);
        if (hit && Math.hypot(hit.x - p.x, hit.z - p.z) < hit.road.width / 2 - 0.3) road++;
        for (const { i, j, d } of near) {
          const px = (p.x - i * t) * 100, pz = (p.z - j * t) * 100;
          if (px < -6000 || pz < -6000 || px > t * 100 + 6000 || pz > t * 100 + 6000) continue;
          if (d.b?.some((b) => inPoly(b.p, px, pz))) { inside++; break; }
        }
      }
    }
    const old = people.positions().filter((p) => from.has(p)), gone = old.filter((p) => Math.hypot(p.x - from.get(p)!.x, p.z - from.get(p)!.z) > 15).length / old.length;
    console.log(JSON.stringify({ seen, inside, road, gone }));
    expect(gone).toBeGreaterThan(0.6);
    expect(seen).toBeGreaterThan(1500);
    expect(inside / seen).toBeLessThan(0.02);
    expect(road / seen).toBeLessThan(0.25);
  }, 60000);
});
