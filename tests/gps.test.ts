import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import { Gps } from '../src/ui/gps';
import { StreetGraph } from '../src/vehicles/graph';

const graph = new StreetGraph(new RoadNetwork(JSON.parse(readFileSync('public/map/almagro/roads.json', 'utf8'))));
// Castro Barros station to Medrano station.
const from = { x: 24, z: 282, heading: 0 }, to = [85, -662] as const, crow = Math.hypot(to[0] - from.x, to[1] - from.z);
const size = (w: number[]) => { let l = 0; for (let i = 2; i < w.length; i += 2) l += Math.hypot(w[i] - w[i - 2], w[i + 1] - w[i - 1]); return l; };

describe('the GPS', () => {
  it('shows a way that ends at the place, shorter on foot than by car', () => {
    const left = [true, false].map((driving) => {
      const g = new Gps(graph);
      expect(g.set(...to, 'Medrano')).toBe(true);
      expect(g.update(0.1, from, driving)).toBe(false);
      expect(g.way.slice(-2)).toEqual([g.goal!.x, g.goal!.z]);
      expect(Math.abs(size(g.way) - g.left)).toBeLessThan(40);
      expect(g.left).toBeGreaterThan(crow * 0.95);
      return g.left;
    });
    expect(left[1]).toBeLessThanOrEqual(left[0]);
    expect(left[1]).toBeLessThan(crow * 1.5);
  });

  it('leads a walker who follows it all the way, then forgets the goal', () => {
    const g = new Gps(graph), me = { ...from };
    g.set(...to, 'Medrano');
    let there = false, before = Infinity;
    for (let n = 0; n < 4000 && !there; n++) {
      there = g.update(0.3, me, false);
      if (there) break;
      expect(g.left).toBeLessThan(before + 12);
      before = g.left;
      // One metre along the line.
      for (let i = 2, step = 1; i < g.way.length && step > 0; i += 2) {
        const dx = g.way[i] - me.x, dz = g.way[i + 1] - me.z, d = Math.hypot(dx, dz), k = d ? Math.min(1, step / d) : 1;
        me.x += dx * k; me.z += dz * k; step -= d;
      }
    }
    expect([there, g.goal, g.way.length]).toEqual([true, null, 0]);
  });

  it('refuses a place far from any street', () => expect(new Gps(graph).set(90000, 0, '')).toBe(false));
});
