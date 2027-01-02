import { beforeAll, describe, expect, it } from 'vitest';
import type { CareJob, Case } from '../src/duty/care';
import { shift } from './shift';
import { page } from './town';

beforeAll(page);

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
    s.wait(0.5);
    expect([w.wound!.dead, s.purse.cash]).toEqual([true, 0]);
  }, 120000);
});
