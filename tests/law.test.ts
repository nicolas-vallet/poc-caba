import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Law } from '../src/law/law';
import { RoadNetwork } from '../src/map/roads';
import { People } from '../src/player/people';
import { Vehicle } from '../src/vehicles/fleet';
import { StreetGraph } from '../src/vehicles/graph';
import { dice } from './town';

const graph = new StreetGraph(new RoadNetwork(JSON.parse(readFileSync('public/map/almagro/roads.json', 'utf8'))));
const DT = 1 / 20;

/** An empty street with somebody at each of these distances from (0, 0), who looks towards it or away. */
function street(at: { d: number; away?: boolean }[], wall = false) {
  const people = new People(graph, dice(1)), law = new Law(people, () => !wall), told: string[] = [];
  people.target = 0;
  const crowd = at.map(({ d, away }) => { const w = people.escape(d, 300, away ? 0 : Math.PI); w.flee = 0; w.rest = 1e9; w.speed = 0; return w; });
  law.onReport = (c, level) => told.push(`${c.deed} ${level}`);
  const me = { x: 0, z: 300, vehicle: null as Vehicle | null };
  const run = (s: number, doing?: () => void) => { for (let i = 0; i < s / DT; i++) { doing?.(); law.update(DT, me); people.update(DT, 0, 300, null, []); } };
  return { people, law, told, crowd, me, run };
}

describe('witnesses', () => {
  it('tell the police when they saw it, and nobody does when the street was empty', () => {
    const a = street([{ d: 20 }]), b = street([]), c = street([{ d: 20 }], true), d = street([{ d: 60 }]);
    for (const s of [a, b, c, d]) s.run(4, () => s.law.commit('fire', 0, 300, null));
    expect(a.law.calls().length).toBe(1);
    expect(a.law.level).toBe(0); // still on the phone
    for (const s of [a, b, c, d]) s.run(8);
    expect([a, b, c, d].map((s) => s.told)).toEqual([['fire 1'], [], [], []]);
    expect(a.crowd[0].task).toBeNull();
  });

  it('see less at night, and not what goes on in silence behind their back', () => {
    const turned = street([{ d: 20, away: true }]), dark = street([{ d: 35 }]), crash = street([{ d: 20, away: true }]);
    dark.law.day = 0;
    turned.run(3, () => turned.law.commit('fire', 0, 300, null));
    dark.run(3, () => dark.law.commit('fire', 0, 300, null));
    crash.law.commit('hurt', 0, 300, null);
    for (const s of [turned, dark, crash]) s.run(10);
    expect([turned.law.level, dark.law.level, crash.law.level]).toEqual([0, 0, 1]);
  });

  it('say nothing once they are on the ground', () => {
    const s = street([{ d: 20 }]);
    s.law.commit('hurt', 0, 300, null);
    s.run(3);
    expect(s.law.calls().length).toBe(1);
    s.crowd[0].down = 99;
    s.run(12);
    expect([s.law.level, s.law.calls().length]).toEqual([0, 0]);
  });
});

describe('the alert', () => {
  it('goes up with what is done, and down away from there, faster in another car', () => {
    const wanted = () => { const s = street([{ d: 15 }, { d: 18 }]), car = new Vehicle('auto', 0, 0, 300, 0); s.law.commit('death', 0, 300, car); s.run(12); return { ...s, car }; };
    const a = wanted(), b = wanted(), stays = wanted();
    expect([a.law.level, a.told]).toEqual([2, ['death 2']]);
    stays.run(100);
    expect([stays.law.level, stays.law.cooling]).toEqual([2, false]);
    Object.assign(a.me, { x: 300, vehicle: a.car });
    Object.assign(b.me, { x: 300, vehicle: new Vehicle('auto', 1, 300, 300, 0) });
    for (const s of [a, b]) s.run(38);
    expect([a.law.level, b.law.level]).toEqual([2, 0]);
    a.run(45);
    expect(a.law.level).toBe(0);
  });

  it('goes down one level with a new coat, once, until something else is told', () => {
    const s = street([{ d: 15 }, { d: 18 }]), car = new Vehicle('auto', 0, 0, 300, 0);
    let calm = 0;
    s.law.onCalm = () => calm++;
    expect(s.law.disguise(car)).toBe(false);
    s.law.commit('death', 0, 300, car);
    s.run(12);
    expect([s.law.level, s.law.disguise(car), s.law.level, s.law.disguise(car), s.law.level]).toEqual([2, true, 1, false, 1]);
    // Nobody knows the car any more: what is left is forgotten at the pace of a fresh one.
    Object.assign(s.me, { x: 300, vehicle: car });
    s.run(18);
    expect([s.law.level, calm]).toEqual([0, 1]);
    s.law.commit('hurt', 0, 300, car);
    s.run(12);
    expect([s.law.level, s.law.disguise(car), s.law.level, calm]).toEqual([1, true, 0, 2]);
  });

  it('still rises when a witness was on the phone, but the police looks for the old colour', () => {
    const s = street([{ d: 15 }]), car = new Vehicle('auto', 0, 0, 300, 0);
    s.law.commit('hurt', 0, 300, car);
    s.run(3);
    s.law.disguise(car);
    s.run(8);
    expect(s.law.level).toBe(1);
    Object.assign(s.me, { x: 300, vehicle: car });
    s.run(18);
    expect(s.law.level).toBe(0);
  });
});
