import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cabOf, hides } from '../src/interior/cab';
import { Law } from '../src/law/law';
import { RoadNetwork } from '../src/map/roads';
import { People, shows } from '../src/player/people';
import { occupants, specOf } from '../src/vehicles/models';
import type { VehicleKind } from '../src/vehicles/specs';
import { StreetGraph } from '../src/vehicles/graph';
import { dice } from './town';

const CABINS: VehicleKind[] = ['auto', 'taxi', 'ambulancia', 'camion', 'autobomba', 'colectivo'];

describe('the cabin', () => {
  it('holds the eyes, the wheel and the dashboard inside the body of every vehicle and every model of car', () => {
    for (const kind of CABINS) for (let paint = 0; paint < 40; paint++) {
      const spec = specOf(kind, paint), c = cabOf(kind, paint, spec), [x, y, z] = c.eye, what = `${kind} ${paint}`;
      expect(y, what).toBeGreaterThan(c.belt + 0.1);
      expect(y, what).toBeLessThan(c.roof - 0.05);
      expect(Math.abs(z), what).toBeLessThan(c.top);
      expect(x, what).toBeGreaterThan(c.back);
      expect(c.wheel.x, what).toBeGreaterThan(x + 0.3);
      expect(c.dash[0], what).toBeGreaterThan(c.wheel.x);
      expect(c.front[0], what).toBeGreaterThan(c.dash[0]);
      expect(c.front[0], what).toBeLessThan(spec.length / 2);
      expect(c.roof, what).toBeLessThan(spec.height);
      // One looks over the steering wheel, not through it.
      expect(y, what).toBeGreaterThan(c.wheel.y + c.wheel.r * Math.cos(c.wheel.tilt));
    }
  });

  it('opens the body around the driver, and keeps the bonnet and the outside mirrors in view', () => {
    for (const kind of ['auto', 'taxi', 'ambulancia'] as const) {
      const spec = specOf(kind, 0), c = cabOf(kind, 0, spec);
      expect(hides(c, c.eye[0], spec.height, 0)).toBe(true);
      expect(hides(c, c.eye[0], c.eye[1], -c.base)).toBe(true);
      expect(hides(c, spec.length / 2 - 0.2, 0.7, 0)).toBe(false);
      expect(hides(c, c.mirrors[0], c.mirrors[1], c.mirrors[2])).toBe(false);
    }
  });
});

describe('the mirrors', () => {
  it('show who is behind, not who is ahead, beside or far', () => {
    for (const heading of [0, 1, -2.5]) {
      const c = Math.cos(heading), s = Math.sin(heading), at = (ahead: number, right: number) => shows({ x: 50, z: 80, heading }, 50 + c * ahead - s * right, 80 + s * ahead + c * right);
      expect([at(-20, 0), at(-20, 8), at(-20, -8), at(-3, 3)]).toEqual([true, true, true, true]);
      expect([at(10, 0), at(0, 12), at(-70, 0), at(-10, 20)]).toEqual([false, false, false, false]);
    }
  });
});

describe('the people in a vehicle', () => {
  it('has one driver, sometimes passengers, all inside', () => {
    for (const kind of CABINS) for (let paint = 0; paint < 40; paint++) {
      const all = occupants(kind, paint, '8'), spec = specOf(kind, paint);
      expect(all.filter((o) => o.driver).length, kind).toBe(1);
      expect(all[0].driver).toBe(true);
      for (const o of all) { expect(Math.abs(o.x)).toBeLessThan(spec.length / 2); expect(Math.abs(o.z)).toBeLessThan(spec.width / 2); }
    }
    const cars = Array.from({ length: 40 }, (_, i) => occupants('auto', i).length);
    expect(Math.min(...cars)).toBe(1);
    expect(Math.max(...cars)).toBeGreaterThan(2);
    expect(occupants('colectivo', 0, '8').length).toBeGreaterThan(5);
    expect(occupants('taxi', 0).length).toBe(1);
  });

  it('call the police when they are thrown out, without any other witness', () => {
    const graph = new StreetGraph(new RoadNetwork(JSON.parse(readFileSync('public/map/almagro/roads.json', 'utf8'))));
    const people = new People(graph, dice(1)), law = new Law(people, () => false), told: string[] = [];
    people.target = 0;
    law.onReport = (c, level) => told.push(`${c.deed} ${level}`);
    const crime = law.commit('theft', 0, 300, null);
    for (const o of occupants('auto', 1)) law.victim(crime, people.escape(o.x, 300 + o.z * 3, 0));
    const me = { x: 200, z: 300, vehicle: null };
    for (let i = 0; i < 20 * 20; i++) { law.update(1 / 20, me); people.update(1 / 20, 0, 300, null, []); }
    expect(told).toEqual(['theft 1']);
  });
});
