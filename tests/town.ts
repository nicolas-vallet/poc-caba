import { readFileSync } from 'node:fs';
import { type Obstacle, Traffic } from '../src/vehicles/traffic';
import { City } from '../src/world/city';
import { Ambulances } from '../src/vehicles/ambulances';
import { BusNetwork } from '../src/vehicles/buses';
import { Cyclists } from '../src/vehicles/cyclists';
import { Fleet, type Vehicle } from '../src/vehicles/fleet';
import { StreetGraph } from '../src/vehicles/graph';
import { People } from '../src/player/people';
import { Rescue } from '../src/player/rescue';

/** Always the same "random" numbers. */
export function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Enough of a page for the code that paints textures. */
export function page(): void {
  const ctx: Record<string, unknown> = new Proxy({}, { get: (o: Record<string, unknown>, k: string) => o[k] ?? (() => ({ addColorStop() {}, width: 10, data: new Uint8ClampedArray(4 << 20) })) });
  Object.assign(globalThis, {
    DOMMatrix: class {},
    Path2D: class { moveTo() {} lineTo() {} closePath() {} addPath() {} arc() {} rect() {} },
    document: { createElement: () => ({ getContext: () => ctx, style: {} }) },
    fetch: async (f: string) => ({ ok: true, json: async () => JSON.parse(readFileSync(f, 'utf8')) }),
  });
}

/** The real streets, houses and street furniture, with everybody in them, as in the high quality of the game. Nobody plays. */
export async function town(seed: number, at?: [number, number], full = { cars: 56, people: 160, bikes: 18 }) {
  const city = await City.load('public/map/almagro'), [x, z] = at ?? city.index.spawn, random = dice(seed);
  const graph = new StreetGraph(city.net), fleet = new Fleet(city), network = new BusNetwork(city.buses, graph);
  const traffic = new Traffic(graph, fleet, random, network), people = new People(graph, random), cyclists = new Cyclists(graph, fleet, traffic, random);
  const ambulances = new Ambulances(graph, fleet, traffic, city.index.hospitals, random);
  city.onSignal = (a, b) => graph.addSignal(a, b);
  city.onZebra = (a, b) => graph.addZebra(a, b);
  fleet.keepClear = (a, b) => network.stops.some((s) => Math.hypot(s.x - a, s.z - b) < 15);
  people.height = cyclists.height = (a, b) => city.height(a, b);
  people.push = (a, b, r) => {
    const p = city.collision.push(a, b, r), q = city.props.push(a + (p?.[0] ?? 0), b + (p?.[1] ?? 0), r);
    return p && q ? [p[0] + q[0], p[1] + q[1]] : p ?? q;
  };
  cyclists.onOff = (c, thrown) => { people.dismount(c.kind, c.tint, c.v.x, c.v.z, c.v.heading, thrown); if (thrown) fleet.settle(c.v); };
  fleet.onStep = (near: readonly Vehicle[]) => people.contacts(near);
  while (!city.ready(x, z, 300) || city.busy) { city.update(x, z); await new Promise((r) => setImmediate(r)); }
  Object.assign(traffic, { target: full.cars, buses: Math.round(full.cars / 5) });
  people.target = full.people;
  cyclists.target = full.bikes;
  const rescue = new Rescue(graph, fleet, traffic, ambulances, people, { push: (a, b, r) => city.collision.push(a, b, r), height: (a, b) => city.height(a, b) }, random);
  let time = 0;
  const step = (dt: number, extra: Obstacle[] = []) => {
    time += dt;
    fleet.update(x, z);
    fleet.simulate(null, dt / 2);
    fleet.simulate(null, dt / 2);
    const around = [...people.obstacles(), ...city.props.obstacles(), ...rescue.crews(), ...extra];
    traffic.update(dt, time, x, z, around);
    cyclists.update(dt, time, x, z, around);
    ambulances.update(dt, x, z);
    rescue.update(dt, x, z);
    people.time = time;
    people.update(dt, x, z, null, fleet.close, [...traffic.cars, ...cyclists.list.map((c) => c.v)]);
  };
  return { city, graph, fleet, traffic, people, cyclists, ambulances, rescue, network, x, z, step, get time() { return time; } };
}
