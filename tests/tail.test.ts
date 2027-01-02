import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';
import { type Me, Missions } from '../src/missions/missions';
import type { Mission } from '../src/missions/script';
import { People } from '../src/player/people';
import { Progress } from '../src/save';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import { StreetGraph } from '../src/vehicles/graph';
import { Traffic } from '../src/vehicles/traffic';
import type { City } from '../src/world/city';
import { CollisionWorld } from '../src/world/collision';

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const dir = 'public/map/almagro', index: MapIndex = read(`${dir}/index.json`), net = new RoadNetwork(read(`${dir}/roads.json`));
const cola: Mission = read('src/missions/files/la-cola.json');
/** Nobody burns anything, nobody calls anybody. */
const peace = { pour: () => {}, ignite: () => {}, flames: () => null, watched: () => false, alert: () => 0, forget: () => {}, dusk: () => {} };
const DT = 1 / 30;
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

beforeAll(() => {
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {}, width: 10 })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});

/** The mission in the real traffic, with its lights. The player drives in the tracks of the target, some way behind. */
function play(seed: number, cars = 46) {
  const graph = new StreetGraph(net), t = index.tile;
  for (const [i, j] of index.tiles) for (const f of (read(`${dir}/tiles/${i}_${j}.json`) as TileData).f ?? []) if (f[3] === 'light') graph.addSignal(i * t + f[0] / 100, j * t + f[1] / 100);
  const city = { net, index, collision: new CollisionWorld(), ready: () => true, inside: () => true, height: () => 0 } as unknown as City;
  const fleet = new Fleet(city), traffic = new Traffic(graph, fleet, dice(seed)), people = new People(graph);
  traffic.target = cars;
  const progress = new Progress({ getItem: () => null, setItem: () => {} }), me: Me = { x: 0, z: 0, vehicle: null, driving: false, up: true };
  const missions = new Missions([cola], graph, progress, {
    spawn: (kind, paint, at) => fleet.add(new Vehicle(kind, paint, at.x, at.z, at.angle)),
    free: () => true,
    release: (v, gone) => { if (v.driver) traffic.forget(v, gone); traffic.watched.delete(v); if (gone) fleet.remove(v); },
    has: (v) => fleet.all.has(v), send: (v, to) => traffic.depart(v, to.x, to.z), vehicles: () => fleet.all, ...peace,
    post: (at, woman, tint) => people.post(at.x, at.z, at.angle, woman, tint), around: (w) => people.has(w), dismiss: (w) => people.dismiss(w),
    put: (at) => Object.assign(me, { x: at.x, z: at.z, vehicle: null, driving: false }), say: () => {},
  });
  const spot = (n: string) => missions.spot(cola, n);
  let time = 0;
  const tick = () => { time += DT; traffic.update(DT, time, me.x, me.z, []); missions.update(DT, me); };
  const start = () => {
    Object.assign(me, { x: spot('tito').x + 1, z: spot('tito').z, vehicle: null, driving: false });
    tick();
    missions.next(me); while (!missions.asks) missions.next(me);
    missions.answer(true);
    const v = missions.vehicle('taxi')!;
    Object.assign(me, { x: v.x, z: v.z, vehicle: v, driving: true });
    tick();
    return { taxi: v, target: missions.target! };
  };
  /** Follows at `gap` metres until the step is over, or for so many seconds. */
  const follow = (gap: number, seconds: number) => {
    const taxi = missions.vehicle('taxi')!, target = missions.target!, track: [number, number, number][] = [[taxi.x, taxi.z, taxi.heading]];
    const until = time + seconds, calls = new Set<string>();
    let worst = 0;
    while (time < until && missions.current?.type === 'tail') {
      const last = track[track.length - 1];
      if (Math.hypot(target.x - last[0], target.z - last[1]) > 1) track.push([target.x, target.z, target.heading]);
      while (track.length > 1 && Math.hypot(track[1][0] - target.x, track[1][1] - target.z) > gap) track.shift();
      const [x, z, a] = track[0];
      Object.assign(taxi, { x, z, heading: a });
      Object.assign(me, { x, z });
      tick();
      if (missions.call) calls.add(missions.call.es);
      worst = Math.max(worst, missions.doubt);
    }
    return { worst, calls: calls.size, time };
  };
  return { missions, traffic, fleet, people, progress, me, tick, start, follow, time: () => time };
}

describe('La cola', () => {
  it.each(Array.from({ length: 6 }, (_, i) => i + 1))('leads to Boedo through the traffic, seed %i, and pays', (seed) => {
    const g = play(seed);
    g.start();
    const r = g.follow(45, 900);
    expect([g.missions.phase, g.missions.current?.type, r.calls]).toEqual(['talk', 'phone', 2]);
    expect(r.worst).toBeLessThan(0.5);
    expect(r.time).toBeLessThan(480);
    expect(g.missions.phone).toBe(true);
    while (g.missions.talking) g.missions.next(g.me);
    expect(g.progress.cash).toBe(150000);
    expect(g.traffic.watched.size).toBe(0);
  }, 60000);

  it('fails when the driver sees the same taxi behind him for too long', () => {
    const g = play(1, 0);
    g.start();
    g.follow(45, 15);
    expect(g.missions.doubt).toBe(0);
    g.follow(10, 60);
    expect([g.missions.phase, g.missions.reason]).toEqual(['failed', 'Il vous a repéré']);
    g.missions.answer(true);
    g.tick();
    // Everything is back where it was, and the one who got away is no longer protected.
    const v = g.missions.vehicle('camioneta')!, at = g.missions.spot(cola, 'camioneta');
    expect([g.missions.phase, g.missions.current!.type, v.driver, g.traffic.watched.size]).toEqual(['run', 'board', null, 0]);
    expect(Math.hypot(v.x - at.x, v.z - at.z)).toBeLessThan(1);
  }, 30000);

  it('is less suspicious in a queue, and even less of somebody behind another car', () => {
    const g = play(1, 0), { taxi, target } = g.start(), rise = () => { const was = g.missions.doubt; for (let i = 0; i < 3 / DT; i++) g.tick(); return g.missions.doubt - was; };
    g.follow(45, 15);
    Object.assign(target.driver!, { hold: true });
    target.speed = 0;
    Object.assign(taxi, { x: target.x - Math.cos(target.heading) * 14, z: target.z - Math.sin(target.heading) * 14 });
    Object.assign(g.me, { x: taxi.x, z: taxi.z });
    const plain = rise();
    g.fleet.add(new Vehicle('auto', 0, (taxi.x + target.x) / 2, (taxi.z + target.z) / 2, target.heading));
    expect(plain).toBeGreaterThan(0.01);
    expect(plain).toBeLessThan(0.1);
    expect(rise() / plain).toBeCloseTo(0.35);
  });

  it('fails when he is lost, but leaves the time to catch up; he never vanishes', () => {
    const g = play(2, 20), { target } = g.start();
    g.follow(45, 10);
    Object.assign(g.me, { x: target.x - 320, z: target.z });
    for (let i = 0; i < 10 / DT; i++) g.tick();
    expect([g.missions.phase, g.fleet.all.has(target)]).toEqual(['run', true]);
    expect(g.missions.away).toBeCloseTo(5, 0);
    Object.assign(g.me, { x: target.x - 60, z: target.z });
    g.tick();
    expect(g.missions.away).toBeNull();
    Object.assign(g.me, { x: target.x - 320, z: target.z });
    for (let i = 0; i < 15.2 / DT; i++) g.tick();
    expect(g.missions.reason).toBe('Vous l\'avez perdu de vue');
  }, 30000);

  it('fails for a stolen or wrecked target, and two knocks give the player away', () => {
    const g = play(3, 0);
    let { taxi, target } = g.start();
    g.follow(45, 8);
    g.me.vehicle = target;
    g.tick();
    expect(g.missions.reason).toContain('lui prendre');
    g.missions.quit();
    ({ taxi, target } = g.start());
    target.damage.health = 0.1;
    g.tick();
    expect(g.missions.reason).toBe('La voiture à suivre est détruite');
    g.missions.quit();
    ({ taxi, target } = g.start());
    g.follow(45, 8);
    g.missions.shock(target, 3); // somebody else did it
    expect(g.missions.doubt).toBe(0);
    for (let i = 0; i < 2; i++) {
      Object.assign(taxi, { x: target.x - 5, z: target.z });
      g.missions.shock(taxi, 2);
      g.missions.shock(target, 2);
      expect(g.missions.doubt).toBeGreaterThanOrEqual(0.5);
      Object.assign(taxi, { x: target.x - 50, z: target.z });
      Object.assign(g.me, { x: taxi.x, z: taxi.z });
      for (let k = 0; i === 0 && k < 1.2 / DT; k++) g.tick();
    }
    expect(g.missions.doubt).toBeGreaterThan(0.95);
  }, 30000);
});
