import { beforeAll, describe, expect, it } from 'vitest';
import { gap, type Role } from '../src/duty/site';
import type { Fire } from '../src/fire/fires';
import { Progress } from '../src/save';
import { DT, shift } from './shift';
import { page } from './town';

beforeAll(page);

describe('the services', () => {
  it('are counted in the saved game, and older ones without them still open', () => {
    const a = new Progress(null), b = new Progress(null);
    a.calls.medico = 3;
    expect(b.import(a.export())).toBeNull();
    expect(b.calls).toEqual({ bombero: 0, medico: 3, policia: 0 });
    const old = JSON.parse(a.export());
    delete old.calls;
    expect(b.import(JSON.stringify(old))).toBeNull();
    expect(b.calls.medico).toBe(0);
  });

  it('have posts in the zone: the nearest street to the fire station, the police station, the emergency wards', async () => {
    const s = await shift(1, 'policia'), by = (r: Role) => s.duty.posts.filter((p) => p.role === r);
    expect([by('bombero').length, by('policia').length]).toEqual([1, 1]);
    expect(by('medico').length).toBe(s.ambulances.wards.length);
    expect(by('policia')[0].name).toContain('5');
    for (const p of s.duty.posts) expect(s.city.inside(p.x, p.z)).toBe(true);
  }, 60000);

  it('send a call by themselves, at a fair distance', async () => {
    const s = await shift(2, 'bombero');
    expect(s.wait(25, () => s.duty.job)).toBe(true);
    const g = s.duty.job!.goal!;
    expect(gap(g, s.van)).toBeGreaterThan(150);
    expect(s.duty.limit).toBeGreaterThan(60);
    s.duty.toggle(s.me);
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
    let t = 0, hold = 0, target: Fire | undefined;
    const done = s.wait(150, () => {
      t += DT;
      // The strongest flames first, without running from one to the other all the time.
      if ((hold -= DT) < 0) { hold = 6; target = s.fires.sources.filter((o) => gap(o, f) < 38).sort((p, q) => q.power - p.power)[0]?.fire ?? undefined; }
      const top = s.fires.sources.filter((o) => o.fire === target && target).sort((p, q) => q.power - p.power)[0] ?? target?.fuel.at() ?? s.fires.list[0]?.fuel.at() ?? f;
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
