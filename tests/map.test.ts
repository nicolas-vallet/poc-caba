import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inPoly, inRing, toLonLat, toWorld } from '../src/map/geo';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';

const dir = 'public/map/almagro';
const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const index: MapIndex = read('index.json');
const net = new RoadNetwork(read('roads.json'));
const tiles = index.tiles.map(([i, j]) => ({ i, j, d: read(`tiles/${i}_${j}.json`) as TileData }));
const at = (lon: number, lat: number) => toWorld(index.origin, lon, lat);

describe('geography', () => {
  it('converts coordinates both ways', () => {
    const [lon, lat] = toLonLat(index.origin, ...at(-58.42, -34.61));
    expect(lon).toBeCloseTo(-58.42, 9);
    expect(lat).toBeCloseTo(-34.61, 9);
  });

  it('has the real streets of Almagro', () => {
    const names = new Set(net.roads.map((r) => r.name));
    for (const n of ['Avenida Rivadavia', 'Avenida Corrientes', 'Avenida Medrano', 'Avenida Díaz Vélez',
      'Avenida Castro Barros', 'Bulnes', 'Yatay', 'Gascón', 'Quintino Bocayuva'])
      expect(names, n).toContain(n);
  });

  it('puts the café Las Violetas at Rivadavia and Medrano', () => {
    const sign = tiles.flatMap(({ i, j, d }) => (d.s ?? [])
      .filter((s) => s[4] === 'Las Violetas').map((s) => [i * index.tile + s[0] / 100, j * index.tile + s[1] / 100]));
    expect(sign).toHaveLength(1);
    const where = net.address(sign[0][0], sign[0][1]);
    expect(where).toContain('Avenida Rivadavia');
    expect(where).toContain('Avenida Medrano');
  });

  it('keeps the buildings off the carriageway', () => {
    let on = 0;
    for (const { i, j, d } of tiles)
      for (const b of d.b ?? [])
        for (let k = 0; k < b.p[0].length; k += 2) {
          const x = i * index.tile + b.p[0][k] / 100, z = j * index.tile + b.p[0][k + 1] / 100;
          const hit = net.nearest(x, z, (r) => r.cls !== 'service');
          if (hit && Math.hypot(hit.x - x, hit.z - z) < hit.road.width / 2) on++;
        }
    expect(on).toBe(0);
  });

  it('covers the whole neighbourhood', () => {
    const area = index.hood.reduce((sum, r) => {
      let a = 0;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
      return sum + Math.abs(a / 2);
    }, 0) / 1e6;
    expect(area).toBeGreaterThan(3.8); // official figure: about 4.1 km²
    expect(area).toBeLessThan(4.3);
  });
});

describe('tiles', () => {
  it('has one wall flag per wall and sane heights', () => {
    for (const { d } of tiles)
      for (const b of d.b ?? []) {
        expect(b.e.length).toBe(b.p[0].length / 2);
        expect(b.h).toBeGreaterThan(1);
        expect(b.h).toBeLessThan(200);
      }
  });

  it('gives most blocks a street front with doors and windows', () => {
    const all = tiles.flatMap(({ d }) => d.b ?? []);
    expect(all.filter((b) => b.e.includes('2')).length / all.length).toBeGreaterThan(0.3);
  });

  it('marks every invented building as such, and keeps them a minority', () => {
    const all = tiles.flatMap(({ d }) => d.b ?? []);
    const syn = all.filter((b) => b.syn).length;
    expect(syn).toBe(index.stats.invented);
    expect(syn / all.length).toBeLessThan(0.12);
  });

  it('keeps buildings off the streets', () => {
    let on = 0, all = 0;
    for (const { d } of tiles)
      for (const b of d.b ?? []) {
        all++;
        const r = b.p[0];
        let x = 0, z = 0;
        for (let i = 0; i < r.length; i += 2) { x += (r[i] * 2) / r.length; z += (r[i + 1] * 2) / r.length; }
        if (d.r?.some((p) => inPoly(p, x, z))) on++;
      }
    expect(on / all).toBeLessThan(0.005);
  });

  it('starts the player inside the neighbourhood, on foot, outside any building', () => {
    const [x, z] = index.spawn;
    expect(index.hood.some((r) => inRing(r, x, z))).toBe(true);
    const i = Math.floor(x / index.tile), j = Math.floor(z / index.tile);
    const t = tiles.find((t) => t.i === i && t.j === j)!.d;
    const lx = (x - i * index.tile) * 100, lz = (z - j * index.tile) * 100;
    expect(t.b!.some((b) => inPoly(b.p, lx, lz))).toBe(false);
    expect(t.g!.some((p) => inPoly(p, lx, lz))).toBe(true);
  });
});
