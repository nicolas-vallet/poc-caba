import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex } from '../src/map/types';
import { People } from '../src/player/people';
import { ficha, Meter, pesos } from '../src/taxi/fare';
import { TaxiJob } from '../src/taxi/job';
import { Vehicle } from '../src/vehicles/fleet';
import { along, StreetGraph } from '../src/vehicles/graph';

const read = (f: string) => JSON.parse(readFileSync(`public/map/almagro/${f}`, 'utf8'));
const index: MapIndex = read('index.json');
const net = new RoadNetwork(read('roads.json')), graph = new StreetGraph(net);
const JANUARY = new Date('2027-01-15T15:00:00Z'), DT = 1 / 20;

describe('official fares', () => {
  it('change at ten at night, and on the date of the decree in Buenos Aires', () => {
    expect([ficha(12, JANUARY), ficha(22, JANUARY), ficha(5.9, JANUARY), ficha(6, JANUARY)]).toEqual([255, 306, 306, 255]);
    expect(ficha(12, new Date('2027-02-01T02:59:00Z'))).toBe(255);
    expect(ficha(12, new Date('2027-02-01T03:01:00Z'))).toBe(310);
  });
  it('give the prices published for 3 and 5 km, and for ten minutes of waiting', () => {
    const ride = (km: number, hour: number) => { const m = new Meter(hour, JANUARY); for (let i = 0; i < km * 100; i++) m.step(10, 1, hour); return m.total; };
    expect([ride(3, 12), ride(5, 12), ride(3, 23)]).toEqual([6375, 8925, 7650]);
    const m = new Meter(12, JANUARY);
    expect(m.total).toBe(2550);
    for (let i = 0; i < 600; i++) m.step(0, 1, 12);
    expect(m.total - 2550).toBe(2550);
  });
  it('are written the Argentine way', () => expect([pesos(6375), pesos(950), pesos(1234567)]).toEqual(['$ 6.375', '$ 950', '$ 1.234.567']));
});

/** A taxi put where the test wants it, among real pedestrians. */
function shift() {
  let seed = 11;
  const dice = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const [x, z] = index.spawn, here = graph.closest(x, z)!, p = along(here.edge.pts, here.s, 0);
  const taxi = new Vehicle('taxi', 0, p.x, p.z, p.angle), people = new People(graph, dice);
  const job = new TaxiJob(graph, net, people, () => [taxi], () => true, dice), said: string[] = [];
  job.onSay = (t) => said.push(t);
  job.drive(taxi);
  const run = (seconds: number, until = () => false) => {
    for (let n = 0; n < seconds / DT && !until(); n++) { people.update(DT, taxi.x, taxi.z, null, [taxi]); people.contacts([taxi]); job.update(DT, 12); }
  };
  const put = (e: typeof here.edge, s: number, lane: number) => { const q = along(e.pts, s, lane); Object.assign(taxi, { x: q.x, z: q.z, heading: q.angle }); taxi.speed = 0; };
  /** Picks up the first client. */
  const pickUp = () => {
    run(60, () => job.clients.some((w) => w.task!.there));
    const w = job.clients.find((o) => o.task!.there)!;
    put(w.edge, w.s, w.side * (w.edge.road.width / 2 - 1.3));
    const was = people.count;
    run(20, () => job.stage === 'ride');
    return { w, was };
  };
  return { taxi, people, job, said, run, put, pickUp };
}

describe('a taxi driver at work', () => {
  it('takes a client where they ask, along streets that allow it, and is paid what the meter shows', () => {
    const { taxi, people, job, said, run, put, pickUp } = shift(), { w } = pickUp();
    expect(job.stage).toBe('ride');
    expect(people.has(w)).toBe(false);
    const trip = job.trip!;
    expect(said.at(-1)).toContain(trip.name);
    expect(trip.planned).toBeGreaterThan(500);
    const plan = graph.route(graph.closest(taxi.x, taxi.z, taxi.heading)!, trip)!;
    for (const e of plan) expect(e.drivable).toBe(true);
    let first = true;
    for (const e of plan) {
      const end = e === plan.at(-1) ? trip.s : e.length;
      for (let s = first ? graph.closest(taxi.x, taxi.z, taxi.heading)!.s : 0; s < end; s += 9 * DT) { put(e, s, 0); taxi.speed = 9; job.update(DT, 12); }
      first = false;
    }
    taxi.speed = 0;
    const m = job.meter!;
    expect(m.driven).toBeGreaterThan(trip.planned * 0.9);
    expect(m.driven).toBeLessThan(trip.planned * 1.1 + 30);
    run(3, () => job.rides > 0);
    expect(job.cash).toBe(m.total);
    expect(job.stage).toBe('free');
    expect(people.has(w)).toBe(true);
    run(15);
    // Back on the pavement, not in the street.
    expect(Math.abs(Math.hypot(net.nearest(w.x, w.z)!.x - w.x, net.nearest(w.x, w.z)!.z - w.z))).toBeGreaterThan(net.nearest(w.x, w.z)!.road.width / 2 - 0.5);
  }, 30000);

  it('loses the fare by driving into things or by walking away', () => {
    const a = shift();
    a.pickUp();
    a.job.shock(9);
    a.job.shock(9);
    expect(a.job.mood).toBeCloseTo(0.4);
    a.taxi.speed = 3;
    a.run(1.2);
    a.job.shock(9);
    a.taxi.speed = 0;
    a.run(3);
    expect([a.job.stage, a.job.cash, a.said.at(-1)]).toEqual(['free', 0, 'Le client descend sans payer']);
    const b = shift(), { w } = b.pickUp();
    b.job.drive(null);
    expect([b.job.cash, b.people.has(w)]).toEqual([0, true]);
  }, 30000);

  it('is left alone when out of service', () => {
    const { job, run } = shift();
    job.toggle();
    run(10);
    expect(job.clients.length).toBe(0);
  });
});
