import { beforeAll, describe, expect, it } from 'vitest';
import { deadly } from '../src/player/people';
import { Vehicle } from '../src/vehicles/fleet';
import { along } from '../src/vehicles/graph';
import { lanesOf } from '../src/vehicles/lanes';
import { dice, page, town } from './town';

const DT = 1 / 30;
beforeAll(page);

describe('somebody run over', () => {
  it('dies as often as in the statistics, and gets up after a light knock', () => {
    for (const [kmh, p] of [[37, 0.1], [51, 0.25], [68, 0.5], [80, 0.75]]) expect(Math.abs(deadly(kmh / 3.6) - p)).toBeLessThan(0.06);
  });

  it.each([[1, undefined], [8, [-300, -180]]] as [number, [number, number] | undefined][])('leaves in an ambulance, and the street goes on living (%i)', async (seed, at) => {
    const t = await town(seed, at), halted = new Map<Vehicle, number>();
    for (let n = 0; n < 10 / DT; n++) t.step(DT);
    const random = dice(seed), near = t.graph.edges.filter((e) => e.drivable && e.length > 60 && e.road.cls !== 'service' && Math.hypot(e.pts[0] - t.x, e.pts[1] - t.z) < 90);
    const e = near[Math.floor(random() * near.length)], p = along(e.pts, e.length * 0.5, lanesOf(e)[0]);
    t.people.dismount(0, [0, 0, 0, 0], p.x, p.z, p.angle, [Math.cos(p.angle) * 11, Math.sin(p.angle) * 11]);
    const w = t.people.wounded().at(-1)!, seen = new Set<string>();
    expect(w.wound).toBeTruthy();
    let n = 0;
    const watch = () => { t.step(DT); for (const v of t.traffic.cars) { const d = v.driver; if (d) halted.set(v, v.speed > 2 || d.bus?.open || d.hold ? 0 : (halted.get(v) ?? 0) + DT); } };
    for (let k = 0; k < 5 / DT; k++) watch();
    expect(w.down).toBeCloseTo(3); // flat on the ground, and stays there
    for (; n < 150 / DT && t.people.has(w); n++) {
      watch();
      const c = t.rescue.calls.find((o) => Math.hypot(o.x - w.x, o.z - w.z) < 45);
      if (c) seen.add(c.phase);
    }
    expect(t.people.has(w)).toBe(false);
    for (const phase of ['phone', 'road', 'reach', 'care', 'carry']) expect(seen).toContain(phase);
    // The queue that waited behind dissolves.
    for (let k = 0; k < 25 / DT; k++) watch();
    expect([t.rescue.calls.filter((c) => c.patient === w).length, t.traffic.watched.size]).toEqual([0, t.rescue.calls.filter((c) => c.v).length]);
    expect(Math.max(...t.traffic.cars.map((v) => halted.get(v) ?? 0))).toBeLessThan(60);
  }, 120000);
});
