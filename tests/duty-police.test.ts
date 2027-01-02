import { beforeAll, describe, expect, it } from 'vitest';
import type { ChaseJob } from '../src/duty/chase';
import { gap } from '../src/duty/site';
import { DT, shift } from './shift';
import { page } from './town';

beforeAll(page);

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
    expect(top).toBeGreaterThan(10.5);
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
    s.van.siren = true;
    s.put(v.x - 15, v.z);
    expect(s.wait(3, () => j.stage === 'car')).toBe(true);
    s.put(v.x + 400, v.z);
    expect(s.wait(40, () => !s.duty.job)).toBe(true);
    expect(s.purse.cash).toBe(0);
    expect(v.driver?.flight ?? 0).toBe(0);
  }, 120000);
});
