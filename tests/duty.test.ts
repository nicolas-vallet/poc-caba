import { beforeAll, describe, expect, it } from 'vitest';
import type { Case } from '../src/duty/care';
import { CareJob } from '../src/duty/care';
import { ChaseJob } from '../src/duty/chase';
import { Duty } from '../src/duty/duty';
import { DRIVES, gap, kerb, type Me, park, type Role } from '../src/duty/site';
import { Fires } from '../src/fire/fires';
import { Brigade } from '../src/fire/brigade';
import { Progress } from '../src/save';
import type { Vehicle } from '../src/vehicles/fleet';
import { along } from '../src/vehicles/graph';
import { dice, page, town } from './town';

const DT = 1 / 30;
beforeAll(page);

/** A town with somebody on duty, 100 m from the place of a call. */
async function shift(seed: number, role: Role) {
  const t = await town(seed), random = dice(seed + 9), { city } = t;
  const fires = new Fires({ vehicles: () => t.fleet.all, props: city.props, shops: (x, z, r) => city.shops(x, z, r), height: () => 0 });
  const brigade = new Brigade(t.graph, t.fleet, t.traffic, city.stations, fires, { push: (x, z, r) => city.collision.push(x, z, r), height: () => 0, sight: () => true });
  const me: Me = { x: t.x, z: t.z, heading: 0, speed: 0, vehicle: null, driving: false, up: true, uses: false, sprays: false };
  const purse = new Progress(null), said: string[] = [];
  let aim = { x: 0, y: 0, z: 0 };
  const duty = new Duty({
    graph: t.graph, fleet: t.fleet, traffic: t.traffic, people: t.people, fires, ambulances: t.ambulances, random,
    push: (x, z, r) => t.people.push(x, z, r), height: () => 0, inside: (x, z) => city.inside(x, z), ready: (x, z, r) => city.ready(x, z, r),
    sight: (ax, az, bx, bz) => city.collision.sight(ax, 1.5, az, bx, 1.3, bz) === 1, address: (x, z) => city.net.address(x, z), aim: () => aim,
  }, purse, city.stations, city.police);
  duty.onSay = (s) => said.push(s);
  t.rescue.reserved = (w) => duty.cares(w);
  brigade.reserved = (x, z) => duty.owns(x, z);
  for (let n = 0; n < 5 / DT; n++) t.step(DT);
  const spots = t.graph.edges.filter((e) => e.drivable && e.length > 90 && e.road.cls !== 'service').map((edge) => ({ ...along(edge.pts, edge.length / 2, 0), edge, s: edge.length / 2 }));
  const at = spots.filter((p) => gap(p, t) > 60 && gap(p, t) < 130)[seed % 3], base = spots.filter((p) => gap(p, t) < 90 && p.edge !== at.edge && p.edge !== at.edge.twin).map((p) => kerb({ ...t, push: t.people.push } as never, p.edge, p.s, DRIVES[role])).find((p) => p)!;
  const van = park({ fleet: t.fleet } as never, DRIVES[role], 0, base);
  const drive = (on: boolean) => { me.vehicle = on ? van : null; me.driving = on; if (on) { van.driver = null; t.fleet.enter(van); } else t.fleet.leave(van); };
  const put = (x: number, z: number) => { if (me.vehicle) { van.x = x; van.z = z; van.vx = van.vz = van.speed = 0; } me.x = x; me.z = z; };
  const step = () => { if (me.vehicle) { me.x = van.x; me.z = van.z; me.heading = van.heading; } t.step(DT); fires.update(DT); brigade.update(DT, me.x, me.z); duty.update(DT, me); };
  const wait = (s: number, until: () => unknown = () => false) => { for (let n = 0; n < s / DT; n++) { if (until()) return true; step(); } return !!until(); };
  /** On foot, towards something, at a given speed. */
  const walk = (to: { x: number; z: number }, pace: number, close = 0.4) => {
    const d = gap(me, to);
    me.speed = 0;
    if (d < close) return;
    me.heading = Math.atan2(to.z - me.z, to.x - me.x);
    me.speed = Math.min(pace, (d - close) / DT);
    me.x += Math.cos(me.heading) * me.speed * DT;
    me.z += Math.sin(me.heading) * me.speed * DT;
    const p = city.collision.push(me.x, me.z, 0.3);
    if (p) { me.x += p[0]; me.z += p[1]; }
  };
  const look = (p: { x: number; y: number; z: number }) => { aim = p; };
  drive(true);
  duty.start(role);
  return { ...t, fires, brigade, me, duty, purse, said, at, van, drive, put, step, wait, walk, look };
}

describe('the services', () => {
  it('have posts in the zone: the nearest street to the fire station, the police station, the emergency wards', async () => {
    const s = await shift(1, 'policia'), by = (r: Role) => s.duty.posts.filter((p) => p.role === r);
    expect([by('bombero').length, by('policia').length]).toEqual([1, 1]);
    expect(by('medico').length).toBe(s.ambulances.wards.length);
    expect(by('policia')[0].name).toContain('5');
    for (const p of s.duty.posts) expect(s.city.inside(p.x, p.z)).toBe(true);
  }, 60000);

  it('send a call by themselves, at a fair distance, and want to hear twice that one leaves', async () => {
    const s = await shift(2, 'bombero');
    expect(s.wait(25, () => s.duty.job)).toBe(true);
    const g = s.duty.job!.goal!;
    expect(gap(g, s.van)).toBeGreaterThan(150);
    expect(s.duty.limit).toBeGreaterThan(60);
    s.duty.toggle(s.me, 1000);
    expect(s.duty.job).toBeTruthy();
    s.duty.toggle(s.me, 3000);
    expect([s.duty.job, s.duty.role]).toEqual([null, null]);
    expect(s.purse.cash).toBe(0);
  }, 60000);

  it('do not wait for ever', async () => {
    const s = await shift(2, 'medico');
    s.duty.call(s.van, 'ill');
    s.duty.limit = 1;
    expect(s.wait(3, () => !s.duty.job)).toBe(true);
    expect([s.purse.cash, s.purse.calls.medico, s.duty.role]).toEqual([0, 0, 'medico']);
  }, 60000);
});

describe('a firefighter', () => {
  it.each([1, 2, 3])('puts a fire out with the hose, without the others (%i)', async (seed) => {
    const s = await shift(seed, 'bombero');
    s.duty.call(s.van, undefined, s.at);
    expect(s.wait(5, () => s.fires.list.length)).toBe(true);
    s.wait(12);
    const f = s.fires.list[0].fuel.at(), a = s.at.angle;
    s.put(f.x + Math.cos(a) * 16, f.z + Math.sin(a) * 16);
    s.step();
    s.drive(false);
    s.put(s.van.x - Math.cos(s.van.heading) * (s.van.spec.length / 2 + 0.7), s.van.z - Math.sin(s.van.heading) * (s.van.spec.length / 2 + 0.7));
    s.step();
    expect(s.duty.act).toContain('prendre la lance');
    s.duty.press(s.me);
    expect(s.duty.job!.busy).toBe(true);
    let t = 0;
    const done = s.wait(150, () => {
      t += DT;
      const top = s.fires.sources.filter((o) => gap(o, f) < 30).sort((p, q) => q.power - p.power)[0] ?? f;
      s.walk(top, 1.6, 8);
      s.look({ x: top.x, y: 0.5, z: top.z });
      s.me.sprays = gap(s.me, top) < 14;
      return !s.duty.job;
    });
    expect(done).toBe(true);
    expect(s.purse.calls.bombero).toBe(1);
    expect(s.purse.cash).toBeGreaterThan(30000);
    expect(t).toBeGreaterThan(5);
    expect(s.brigade.engines.length).toBe(0);
  }, 120000);
});

describe('a paramedic', () => {
  it.each([['hit', 1], ['crash', 2], ['ill', 3], ['home', 1], ['home', 2]] as [Case, number][])('takes a patient to the hospital: %s', async (kind, seed) => {
    const s = await shift(seed, 'medico');
    s.duty.call(s.van, kind, s.at);
    s.wait(1);
    const j = s.duty.job as CareJob;
    expect(j.stage).toBe('care');
    s.put(s.at.x, s.at.z);
    s.step();
    s.drive(false);
    s.put(j.goal!.x + 0.9, j.goal!.z);
    s.step();
    if (kind === 'home') { expect(s.duty.act).toContain('immeuble'); s.duty.press(s.me); expect(j.away).toBeGreaterThan(0); }
    else s.me.uses = true;
    expect(s.wait(9, () => j.stage === 'carry')).toBe(true);
    s.me.uses = false;
    expect(s.wait(40, () => { s.walk(j.goal!, 2, 0.5); return s.duty.act?.includes('charger'); })).toBe(true);
    const w = j.patient!;
    expect(w.wound!.lift).toBeGreaterThan(0);
    s.duty.press(s.me);
    expect(s.people.has(w)).toBe(false);
    s.drive(true);
    s.wait(1);
    const before = j.state;
    s.duty.shock(s.van, 6);
    expect(j.state).toBeLessThan(before);
    s.put(j.goal!.x, j.goal!.z);
    expect(s.wait(3, () => !s.duty.job)).toBe(true);
    expect(s.purse.calls.medico).toBe(1);
    expect(s.purse.cash).toBeGreaterThan(30000);
  }, 120000);

  it('comes too late for somebody left alone', async () => {
    const s = await shift(1, 'medico');
    s.duty.call(s.van, 'hit', s.at);
    s.wait(1);
    s.duty.limit = null;
    const w = (s.duty.job as CareJob).patient!;
    expect(s.wait(140, () => !s.duty.job)).toBe(true);
    expect([w.wound!.dead, s.purse.cash]).toEqual([true, 0]);
  }, 120000);
});

describe('a police officer', () => {
  const deliver = (s: Awaited<ReturnType<typeof shift>>, j: ChaseJob) => {
    expect(s.wait(60, () => { s.walk(s.van, 4, 1.9); return s.duty.act?.includes('monter'); })).toBe(true);
    s.duty.press(s.me);
    expect([j.stage, s.people.has(j.who!)]).toEqual(['ride', false]);
    s.drive(true);
    s.wait(0.5);
    s.put(j.goal!.x, j.goal!.z);
    expect(s.wait(3, () => !s.duty.job)).toBe(true);
    expect(s.purse.calls.policia).toBe(1);
  };

  it.each([1, 2, 3, 4])('runs after a thief and brings them in (%i)', async (seed) => {
    const s = await shift(seed, 'policia');
    s.duty.call(s.van, 'foot', s.at);
    s.wait(1);
    const j = s.duty.job as ChaseJob;
    expect(j.stage).toBe('spot');
    s.drive(false);
    s.put(j.who!.x + Math.cos(s.at.angle) * 22, j.who!.z + Math.sin(s.at.angle) * 22);
    expect(s.wait(3, () => j.stage === 'run')).toBe(true);
    const from = { x: j.who!.x, z: j.who!.z };
    let t = 0;
    expect(s.wait(70, () => { t += DT; s.walk(j.who!, 6.2, 1); return s.duty.act; })).toBe(true);
    expect(gap(from, j.who!)).toBeGreaterThan(20);
    expect(t).toBeGreaterThan(5);
    s.duty.press(s.me);
    expect(j.stage).toBe('held');
    s.van.x = s.me.x + 12; s.van.z = s.me.z;
    deliver(s, j);
    expect(s.purse.cash).toBeGreaterThan(20000);
  }, 120000);

  it.each([1, 2, 3, 4])('stops a stolen car, then its driver on foot (%i)', async (seed) => {
    const s = await shift(seed, 'policia');
    s.duty.call(s.van, 'car', s.at);
    s.wait(1);
    const j = s.duty.job as ChaseJob, v = j.car!;
    expect(j.stage).toBe('spot');
    s.put(v.x - Math.cos(v.heading) * 20, v.z - Math.sin(v.heading) * 20);
    expect(s.wait(3, () => j.stage === 'car')).toBe(true);
    // Stays 15 m behind for a while: how fast does one flee?
    let top = 0, far = 0;
    s.wait(25, () => { top = Math.max(top, v.speed); far = Math.max(far, gap(v, s.at)); s.put(v.x - Math.cos(v.heading) * 15, v.z - Math.sin(v.heading) * 15); return j.stage !== 'car'; });
    expect(far).toBeGreaterThan(60);
    expect(top).toBeGreaterThan(12);
    for (let n = 0; n < 8 && j.stage === 'car'; n++) { s.put(v.x - Math.cos(v.heading) * 5, v.z - Math.sin(v.heading) * 5); s.duty.shock(v, 3); s.wait(1); }
    expect(j.stage).toBe('run');
    expect(s.people.has(j.who!)).toBe(true);
    s.drive(false);
    expect(s.wait(60, () => { s.walk(j.who!, 6.2, 1); return s.duty.act; })).toBe(true);
    s.duty.press(s.me);
    s.van.x = s.me.x + 12; s.van.z = s.me.z;
    deliver(s, j);
    expect([...s.traffic.watched]).not.toContain(v);
  }, 120000);

  it('loses somebody who gets too far', async () => {
    const s = await shift(3, 'policia');
    s.duty.call(s.van, 'car', s.at);
    s.wait(1);
    const j = s.duty.job as ChaseJob, v = j.car!;
    s.put(v.x - 15, v.z);
    s.wait(3, () => j.stage === 'car');
    s.put(v.x + 400, v.z);
    expect(s.wait(40, () => !s.duty.job)).toBe(true);
    expect(s.purse.cash).toBe(0);
    expect(v.driver?.flight ?? 0).toBe(0);
  }, 120000);
});
