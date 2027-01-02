import { beforeAll, describe, expect, it } from 'vitest';
import type { Walker } from '../src/player/people';
import { Vehicle } from '../src/vehicles/fleet';
import { along } from '../src/vehicles/graph';
import { lanesOf } from '../src/vehicles/lanes';
import { page, town } from './town';

// The real city with everybody in it: streets have to flow, and people have to get somewhere.
const DT = 1 / 30;
beforeAll(page);

type Town = Awaited<ReturnType<typeof town>>;
const walkers = (t: Town) => (t.people as unknown as { walkers: Walker[][] }).walkers.flat();

/** Lets the town live and looks at it. */
function watch(t: Town, seconds: number) {
  const s = { metres: 0, seen: 0, worst: 0, waits: 0, touch: 0, hit: 0, crossing: 0, astray: 0, stuck: 0, walking: 0 }, halted = new Map<Vehicle, number>(), was = new Map<Walker, { x: number; z: number; t: number }>();
  const corners = t.graph.nodes.filter((n) => n.out.length > 2);
  t.people.onHit = () => { s.hit++; };
  for (let n = 0; n < seconds / DT; n++) {
    t.step(DT);
    for (const v of t.traffic.cars) {
      const d = v.driver;
      if (!d) continue;
      s.seen++;
      s.metres += v.speed * DT;
      const wait = v.speed > 2 || d.bus?.open || d.hold ? 0 : (halted.get(v) ?? 0) + DT;
      halted.set(v, wait);
      s.worst = Math.max(s.worst, wait);
      if (wait > 30) s.waits++;
    }
    if (n % 15) continue;
    const { cars } = t.traffic;
    for (const v of cars) {
      const c = Math.cos(v.heading), q = Math.sin(v.heading), l = v.spec.length / 2 - 0.3;
      if (cars.some((o) => o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 14 && [-l, 0, l].some((k) => o.distance(v.x + c * k, v.z + q * k) < 0.3))) s.touch++;
    }
    for (const w of walkers(t)) {
      if (w.down > 0 || w.flee > 0) continue;
      const at = t.city.net.nearest(w.x, w.z, (r) => r.cls !== 'service');
      // A step off the kerb to let somebody pass is no crossing.
      if (at && Math.hypot(at.x - w.x, at.z - w.z) < at.road.width / 2 - 0.8) { s.crossing++; if (!corners.some((c) => Math.hypot(c.x - w.x, c.z - w.z) < c.half + 8)) s.astray++; }
      if (w.rest > 0 || w.task || w.wait > 0) { was.delete(w); continue; }
      const p = was.get(w);
      s.walking++;
      if (!p || Math.hypot(w.x - p.x, w.z - p.z) > 1) was.set(w, { x: w.x, z: w.z, t: t.time }); else if (t.time - p.t > 6) s.stuck++;
    }
  }
  const speed = (s.metres / (s.seen * DT)) * 3.6;
  console.log(JSON.stringify({ ...s, speed: +speed.toFixed(1), metres: undefined }));
  return { ...s, speed };
}

describe('streets that flow', () => {
  // The start of the game, and the widest crossing of Belgrano, where avenues fork and meet.
  it.each([[1, undefined], [13, [154, 738]]] as [number, [number, number] | undefined][])('have no jam, and nobody on foot goes astray (%i)', async (seed, at) => {
    const t = await town(seed, at), s = watch(t, 110);
    expect(t.traffic.cars.length).toBeGreaterThan(t.traffic.target * 0.9);
    expect(s.speed).toBeGreaterThan(15);
    expect(s.worst).toBeLessThan(75);
    expect(s.waits / s.seen).toBeLessThan(0.03);
    expect(s.touch / (s.seen / 15)).toBeLessThan(0.005);
    expect(s.hit).toBeLessThan(3);
    expect(s.crossing).toBeGreaterThan(50);
    expect(s.astray / s.crossing).toBeLessThan(0.03);
    expect(s.stuck / s.walking).toBeLessThan(0.02);
  }, 90000);
});

describe('something in the way', () => {
  it('is passed by drivers, even in a street with one lane', async () => {
    const t = await town(4, undefined, { cars: 40, people: 0, bikes: 0 }), { graph, traffic, fleet, x, z } = t;
    for (let n = 0; n < 20 / DT; n++) t.step(DT);
    // An abandoned car in the lane, in the street that has the most traffic coming.
    const coming = (e: (typeof graph.edges)[number]) => traffic.cars.filter((v) => v.driver?.edge === e || v.driver?.way[0]?.edge === e).length;
    const e = graph.edges.filter((o) => o.drivable && o.road.cls === 'residential' && o.road.oneway && o.road.width > 7.5 && o.length > 80 && lanesOf(o).length === 1 && Math.hypot(o.pts[0] - x, o.pts[1] - z) < 200).sort((a, b) => coming(b) - coming(a))[0];
    const p = along(e.pts, e.length / 2, lanesOf(e)[0]), left = new Vehicle('auto', 0, p.x, p.z, p.angle, false);
    fleet.all.add(left);
    const passed = new Set<Vehicle>(), before = new Set<Vehicle>();
    let worst = 0;
    for (let n = 0; n < 100 / DT; n++) {
      t.step(DT);
      for (const v of traffic.cars) {
        const d = v.driver!;
        if (d.edge !== e) continue;
        if (d.s < e.length / 2 - 4) before.add(v); else if (before.has(v) && d.s > e.length / 2 + 6) passed.add(v);
        if (Math.abs(d.s - e.length / 2) < 30) worst = Math.max(worst, d.waited);
      }
    }
    console.log(JSON.stringify({ street: e.road.name, before: before.size, passed: passed.size, worst: +worst.toFixed(1) }));
    expect(before.size).toBeGreaterThan(1);
    expect(passed.size).toBeGreaterThanOrEqual(before.size - 1);
  }, 60000);

  it('makes people on foot go round it, or somewhere else', async () => {
    const t = await town(2, undefined, { cars: 0, people: 60, bikes: 0 }), { people } = t, push = people.push.bind(people);
    for (let n = 0; n < 3 / DT; n++) t.step(DT);
    // Scaffolding over the whole pavement, a few metres in front of twelve of them.
    const some = walkers(t).filter((w) => !w.cross && !w.via.length && w.rest <= 0 && w.s > 12 && w.edge.length - w.s > 30).slice(0, 12);
    const walls = some.map((w) => along(w.edge.pts, w.s + 7, w.side * (w.edge.road.width / 2 + 2)));
    people.push = (x, z, r) => {
      let p = push(x, z, r);
      for (const o of walls) { const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz) || 1, k = 3 + r - d; if (k > 0) p = [(p?.[0] ?? 0) + (dx / d) * k, (p?.[1] ?? 0) + (dz / d) * k]; }
      return p;
    };
    const from = some.map((w) => ({ x: w.x, z: w.z, far: 0 }));
    for (let n = 0; n < 60 / DT; n++) { t.step(DT); some.forEach((w, i) => { from[i].far = Math.max(from[i].far, Math.hypot(w.x - from[i].x, w.z - from[i].z)); }); }
    console.log(JSON.stringify(from.map((f) => Math.round(f.far))));
    expect(some.length).toBeGreaterThan(8);
    expect(from.filter((f) => f.far > 20).length).toBeGreaterThanOrEqual(some.length - 2);
  }, 60000);
});
