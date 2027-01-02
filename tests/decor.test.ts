import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { inPoly } from '../src/map/geo';
import { bikeSide, RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';
import { along, StreetGraph } from '../src/vehicles/graph';
import { laneOffset } from '../src/vehicles/traffic';
import { CollisionWorld } from '../src/world/collision';
import { placeDecor, railings } from '../src/world/decor';
import { Kit } from '../src/world/kit';

const dir = 'public/map/almagro';
const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const index: MapIndex = read('index.json');
const net = new RoadNetwork(read('roads.json'));
const tiles = index.tiles.map(([i, j]) => ({ i, j, d: read(`tiles/${i}_${j}.json`) as TileData }));
const items = tiles.flatMap(({ i, j, d }) => (d.d ?? []).map((v) => ({ x: i * index.tile + v[0] / 100, z: j * index.tile + v[1] / 100, kind: v[3], info: v[4], syn: v[5], d, v })));

/** All the obstacles of the scenery, as the game sets them. */
const world = new CollisionWorld();
beforeAll(() => {
  // The pictures are not looked at here.
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {} })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
  for (const { i, j, d } of tiles) {
    const ox = i * index.tile, oz = j * index.tile, kit = new Kit();
    placeDecor(d, 0.15, kit, () => kit, (x, z, r) => world.addPost('', ox + x, oz + z, r));
    railings(d, 0.15, () => kit, (ax, az, bx, bz) => world.addWall('', ox + ax, oz + az, ox + bx, oz + bz, 1.6));
    for (const a of [kit.solid, kit.art, kit.moving]) {
      expect(a.pos.every(Number.isFinite)).toBe(true);
      expect(a.surf.length).toBe(a.pos.length);
      expect(a.col.length).toBe(a.pos.length);
      expect(a.uv.length * 3).toBe(a.pos.length * 2);
    }
  }
}, 60000);

describe('scenery', () => {
  it('has the underground entrances of the lines A and B', () => {
    const names = new Set(items.filter((v) => v.kind === 'subte').map((v) => v.info));
    for (const n of ['A|Loria', 'A|Castro Barros', 'A|Rio de Janeiro', 'B|Carlos Gardel', 'B|Almagro - Medrano', 'B|Angel Gallardo'])
      expect(names, n).toContain(n);
  });

  it('says what is invented', () => {
    for (const k of ['table', 'post', 'mural', 'bollard', 'cabinet', 'basket', 'swing', 'blade', 'skip', 'scaffold', 'mailbox', 'works', 'bags', 'cart', 'shrine', 'neon']) expect(items.filter((v) => v.kind === k).every((v) => v.syn === 1), k).toBe(true);
    for (const k of ['ramp', 'drain', 'bell', 'subte', 'taxi', 'poster']) expect(items.filter((v) => v.kind === k && !v.syn).length, k).toBeGreaterThan(3);
  });

  it('puts nothing inside a building, and only containers on the carriageway', () => {
    for (const v of items) {
      if (['blade', 'cross', 'mural', 'hospital', 'ward', 'helipad', 'barber', 'neon', 'bulbs', 'scaffold', 'shrine'].includes(v.kind)) continue;
      expect(v.d.b?.some((b) => inPoly(b.p, v.v[0], v.v[1])) ?? false, `${v.kind} ${v.x} ${v.z}`).toBe(false);
      if (!['bell', 'dump', 'skip', 'ramp', 'drain', 'bay'].includes(v.kind)) expect(v.d.r?.some((p) => inPoly(p, v.v[0], v.v[1])) ?? false, `${v.kind} ${v.x} ${v.z}`).toBe(false);
    }
  });

  it('marks the real cycle lanes, and only where they fit', () => {
    const names = new Set(net.roads.filter((r) => r.bike).map((r) => r.name));
    for (const n of ['Bulnes', 'Billinghurst', 'Humahuaca', 'Don Bosco']) expect([...names].some((m) => m.includes(n)), n).toBe(true);
    for (const r of net.roads) if (r.bike) { expect(r.width).toBeGreaterThanOrEqual(7); expect(bikeSide(r)).toBe(r.oneway === -1 ? 1 : -1); }
  });

  it('leaves the lanes of the traffic free', () => {
    const hit: string[] = [];
    for (const e of new StreetGraph(net).edges) {
      if (!e.drivable) continue;
      for (const [bus, pick] of [[false, 0], [true, 0], [false, 0.99]] as const)
        for (let s = 2; s < e.length - 1; s += 1.5) {
          const p = along(e.pts, s, laneOffset(e, bus, pick));
          if (index.limit.length && world.push(p.x, p.z, e.road.width > 10 ? 1.1 : 0.92)) hit.push(`${e.road.name} ${e.road.width} ${p.x.toFixed(0)},${p.z.toFixed(0)}`);
        }
    }
    expect(hit).toEqual([]);
  }, 30000);

  it('leaves room to walk along the pavements', () => {
    let all = 0, shut = 0;
    for (const e of new StreetGraph(net).edges) for (let s = 12; s < e.length - 12; s += 2) { const p = along(e.pts, s, e.road.width / 2 + 1.75); all++; if (world.push(p.x, p.z, 0.28)) shut++; }
    expect(shut / all).toBeLessThan(0.03);
  });
});
