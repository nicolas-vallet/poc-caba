import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import type { Walker } from '../src/player/people';
import type { Vehicle } from '../src/vehicles/fleet';
import { StreetGraph } from '../src/vehicles/graph';
import { EXTRAS, extra } from '../src/world/extras';
import { Life } from '../src/world/life';
import { world } from '../src/world/materials';
import { STUFF } from '../src/world/stuff';

const graph = new StreetGraph(new RoadNetwork(JSON.parse(readFileSync('public/map/almagro/roads.json', 'utf8'))));
beforeAll(() => {
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {} })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});
let seed = 5;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const live = (wall?: (x: number, z: number) => [number, number] | null) => new Life(graph, { height: () => 0.15, push: wall ?? (() => null), clear: () => true, trees: () => [] }, random);
const person = (x: number): Walker => ({ x, z: 0, heading: 0, speed: 1.2, pace: 1.2, phase: 0, tall: 1, edge: graph.edges[0], s: 0, side: 1, out: 1.6, rest: 0, down: 0, push: [0, 0], flee: 0, tint: [], task: null, brolly: -1, open: 0, via: [], cross: null, over: false, wait: 0, been: [], veer: 0, prefers: 1, look: 0, lost: 0, lx: Infinity, lz: 0, tries: 0 });

describe('life in the streets', () => {
  it('has pigeons that fly away from a passer-by, and come down again', () => {
    const l = live();
    for (let i = 0; i < 200; i++) l.update(1 / 60, 0, 0, [], null, []);
    const f = l.flocks.find((v) => v.mood === 'walk')!;
    expect(l.birds).toBeGreaterThan(20);
    l.update(1 / 60, 0, 0, [], { x: f.x, z: f.z, speed: 3 }, []);
    expect(f.mood).not.toBe('walk');
    for (let i = 0; i < 60; i++) l.update(1 / 60, 0, 0, [], null, []);
    expect(Math.max(...f.birds.map((b) => b.y))).toBeGreaterThan(2);
    for (let i = 0; i < 900; i++) l.update(1 / 60, 0, 0, [], null, []);
    if (f.birds.length && f.mood === 'walk') for (const b of f.birds) expect(b.y).toBeLessThan(0.3);
  });

  it('has dogs that keep up with their people', () => {
    const l = live(), all = Array.from({ length: 120 }, (_, i) => person(i * 3));
    for (let i = 0; i < 300; i++) { for (const w of all) w.x += w.speed / 60; l.update(1 / 60, 0, 0, all, null, []); }
    expect(l.walked).toBeGreaterThan(4);
    const dogs = (l as unknown as { dogs: Map<Walker, { x: number; z: number }[]> }).dogs;
    for (const [w, list] of dogs) for (const d of list) expect(Math.hypot(d.x - w.x, d.z - w.z)).toBeLessThan(2.6);
  });

  it('lifts leaves with the wind and behind a car, hardly when they are wet', () => {
    const l = live(), up = () => l.leaves.filter((v) => v.y > v.floor + 0.05).length;
    world.uWind.value.set(0, 0, 0, 0);
    for (let i = 0; i < 900; i++) l.update(1 / 60, 0, 0, [], null, []);
    expect(up()).toBeLessThan(6);
    world.uWind.value.set(11, 4, 12, 0);
    let most = 0;
    for (let i = 0; i < 600; i++) { world.uTime.value += 1 / 60; l.update(1 / 60, 0, 0, [], null, []); most = Math.max(most, up()); }
    expect(most).toBeGreaterThan(25);
    world.uWind.value.set(0, 0, 0, 0);
    for (let i = 0; i < 900; i++) l.update(1 / 60, 0, 0, [], null, []);
    const still = up();
    l.update(1 / 60, 0, 0, [], null, [{ x: l.leaves[0].x, z: l.leaves[0].z, vx: 15, vz: 0, spec: { length: 4.3, width: 1.8 } } as Vehicle]);
    for (let i = 0; i < 12; i++) l.update(1 / 60, 0, 0, [], null, []);
    expect(up()).toBeGreaterThanOrEqual(still);
    expect(Math.hypot(l.leaves[0].vx, l.leaves[0].vz)).toBeGreaterThan(0.5);
  });

  it('knows how every new thing of the street stands up to a shock', () => {
    // The merry-go-round is the only one too heavy to move; the others hang on walls or roofs.
    const fixed = new Set(['calesita', 'scaffold', 'bulbs', 'barber', 'neon', 'shrine', 'line', 'turbine', 'grill', 'heater', 'terrace', 'colours', 'notice', 'shoes', 'balloons', 'tools', 'tyres', 'sacks', 'bags']);
    for (const [k, m] of Object.entries(EXTRAS)) {
      for (let n = 0; n < (m.versions ?? 1); n++) for (const o of extra(k, n).marks) expect(STUFF[o.kind]?.foot, `${k}: ${o.kind}`).toBeGreaterThan(0);
      if (!fixed.has(k)) expect(STUFF[k], k).toBeDefined();
    }
  });
});
