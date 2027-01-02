import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { inPoly } from '../src/map/geo';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex, TileData } from '../src/map/types';
import { People } from '../src/player/people';
import { BusNetwork } from '../src/vehicles/buses';
import { touch } from '../src/vehicles/physics';
import type { VehicleKind } from '../src/vehicles/specs';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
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
  const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => ({ addColorStop() {}, width: 10 })) });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
});

function city() {
  const graph = new StreetGraph(net), t = index.tile;
  const tiles = index.tiles.map(([i, j]) => ({ i, j, d: read(`tiles/${i}_${j}.json`) as TileData }));
  for (const { i, j, d } of tiles) for (const f of d.f ?? []) if (f[3] === 'light') graph.addSignal(i * t + f[0] / 100, j * t + f[1] / 100);
  const walls = new CollisionWorld(), city = { net, index, collision: walls, ready: () => true, inside: () => true, height: () => 0 };
  return { graph, tiles, walls, fleet: new Fleet(city as unknown as City) };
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
    for (const e of graph.edges) if (e.road.oneway) expect(e.drivable || e.busway).toBe(e.reversed === (e.road.oneway === -1));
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
        const d = v.driver!, node = graph.nodes[d.edge.to], line = graph.line(d.edge) + 1 - progress(d.edge.pts, v.x, v.z) - v.spec.length / 2, b = was.get(v);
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

describe('bus lines', () => {
  const { graph, fleet } = city(), network = new BusNetwork(read('buses.json'), graph);
  it('follow real streets in the right direction, and serve their stops in order', () => {
    expect(network.routes.length).toBeGreaterThan(70);
    for (const r of network.routes) {
      expect(r.sign.length).toBeGreaterThan(2);
      expect(r.edges.length).toBeGreaterThan(0);
      r.edges.forEach((e, i) => { expect(e.drivable || e.busway).toBe(true); if (i) expect(e.from).toBe(r.edges[i - 1].to); });
    }
    for (const s of network.stops) expect(s.name).not.toMatch(/\?/);
    expect(network.stops.filter((s) => s.lines.length).length / network.stops.length).toBeGreaterThan(0.95);
  });

  it('have buses that stop at the pole and stay on their route', () => {
    const [x, z] = index.spawn, cars = new Traffic(graph, fleet, dice(9), network), open = new Set<string>();
    let off = 0, far = 0;
    for (let n = 0; n < 240 / DT; n++) {
      cars.update(DT, n * DT, x, z, []);
      for (const v of cars.cars) {
        const b = v.driver?.bus;
        if (!b) continue;
        expect(v.line).toBe(b.route.line);
        if (b.route.edges[v.driver!.leg] !== v.driver!.edge) off++;
        if (!b.open) continue;
        const stop = b.route.calls[b.call].stop, key = `${v.id}:${b.call}`;
        if (open.has(key)) continue;
        open.add(key);
        if (v.distance(stop.x, stop.z) > 3) far++;
      }
    }
    console.log(JSON.stringify({ calls: open.size, far, off }));
    expect(off).toBe(0);
    expect(open.size).toBeGreaterThan(12);
    expect(far / open.size).toBeLessThan(0.15);
  }, 60000);

  it('send a bus to a stop where somebody waits', () => {
    const cars = new Traffic(graph, fleet, dice(2), network), stop = network.stops.find((s) => s.routes.length > 1 && Math.hypot(s.x, s.z) < 500)!;
    cars.buses = cars.target = 0;
    cars.summon(stop, stop.x, stop.z);
    expect(cars.cars.length).toBe(1);
    let came = false;
    for (let n = 0; n < 120 / DT && !came; n++) {
      cars.update(DT, n * DT, stop.x, stop.z, []);
      const v = cars.cars[0], b = v?.driver?.bus;
      came = !!b?.open && b.route.calls[b.call].stop === stop;
      if (came) expect(stop.lines).toContain(v.line);
    }
    expect(came).toBe(true);
  }, 30000);
});

describe('a taxi ride', () => {
  it('goes where it is told', () => {
    const { graph, fleet } = city(), cars = new Traffic(graph, fleet, dice(3)), [x, z] = index.spawn;
    cars.target = 0;
    const e = graph.closest(x, z)!, p = along(e.edge.pts, e.s, 0), taxi = fleet.add(new Vehicle('taxi', 0, p.x, p.z, p.angle));
    const to = graph.closest(x + 300, z + 200)!, goal = along(to.edge.pts, to.s, 0);
    expect(cars.hire(taxi, goal.x, goal.z)).toBe(true);
    for (let n = 0; n < 240 / DT && !taxi.driver!.arrived; n++) cars.update(DT, n * DT, taxi.x, taxi.z, []);
    expect(taxi.driver!.arrived).toBe(true);
    expect(Math.hypot(taxi.x - goal.x, taxi.z - goal.z)).toBeLessThan(14);
  }, 30000);
});

describe('nothing can be driven through', () => {
  const S = 1 / 120, full = { throttle: 1, steer: 0, handbrake: false };
  const ride = (kind: VehicleKind, speed: number) => {
    const { fleet, walls } = city(), me = fleet.add(new Vehicle(kind, 0, 0, 0, 0));
    fleet.driven = me;
    me.speed = speed;
    return { fleet, walls, me };
  };
  it('pushes a parked car, dents both and loses speed', () => {
    const { fleet, me } = ride('auto', 15), other = fleet.add(new Vehicle('auto', 1, 9, 0.3, Math.PI / 2));
    fleet.update(0, 0);
    for (let n = 0; n < 240; n++) { fleet.simulate(full, S); expect(touch(me, other)?.depth ?? 0).toBeLessThan(0.15); }
    expect(Math.hypot(other.x - 9, other.z)).toBeGreaterThan(1);
    expect(me.damage.health).toBeLessThan(0.95);
    expect(other.damage.health).toBeLessThan(0.95);
    expect(other.damage.dents.length).toBeGreaterThan(0);
  });
  it('is stopped by a tree, and a bus hardly notices a bicycle', () => {
    const a = ride('auto', 14);
    a.walls.addRing('t', [10, -0.2, 10.4, -0.2, 10.4, 0.2, 10, 0.2], 6);
    a.fleet.update(0, 0);
    for (let n = 0; n < 120; n++) a.fleet.simulate(full, S);
    expect(a.me.x).toBeLessThan(10);
    expect(a.me.damage.health).toBeLessThan(0.8);
    const b = ride('colectivo', 10), bike = b.fleet.add(new Vehicle('bici', 0, 9, 0, Math.PI / 2));
    b.fleet.update(0, 0);
    for (let n = 0; n < 120; n++) b.fleet.simulate(full, S);
    expect(b.me.speed).toBeGreaterThan(8);
    expect(bike.x).toBeGreaterThan(b.me.x + b.me.spec.length / 2 - 0.1);
  });
  it('takes many crashes at 50 km/h before the engine dies', () => {
    const { fleet, walls, me } = ride('auto', 0);
    walls.addRing('w', [10, -5, 11, -5, 11, 5, 10, 5], 6);
    fleet.update(0, 0);
    let n = 0;
    for (; me.damage.health > 0 && n < 50; n++) {
      Object.assign(me, { x: 0, z: 0, heading: 0, vx: 50 / 3.6, vz: 0, spin: 0 });
      for (let k = 0; k < 120; k++) fleet.simulate({ throttle: 0, steer: 0, handbrake: false }, S);
    }
    expect(n).toBeGreaterThanOrEqual(4);
  });
  it('throws pedestrians instead of passing through them', () => {
    const { graph } = city(), [x, z] = index.spawn, people = new People(graph, dice(5));
    for (let n = 0; n < 30; n++) people.update(DT, x, z, null, []);
    const p = people.positions().find((o) => Math.hypot(o.x - x, o.z - z) < 90)!, { fleet, me } = ride('auto', 12);
    me.x = p.x - 5;
    me.z = p.z;
    fleet.update(p.x, p.z);
    fleet.onStep = (near) => people.contacts(near);
    const at = p.x;
    for (let n = 0; n < 120; n++) {
      fleet.simulate(full, S);
      for (const o of people.positions()) expect(me.distance(o.x, o.z)).toBeGreaterThan(0.1);
    }
    expect(people.positions().some((o) => Math.hypot(o.x - at, o.z - p.z) < 40)).toBe(true);
    expect(me.speed).toBeGreaterThan(5);
  });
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
