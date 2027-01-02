import { describe, expect, it } from 'vitest';
import { Fires, type Surroundings } from '../src/fire/fires';
import { flameHeight, PACE, radiation } from '../src/fire/fuels';
import { Vehicle } from '../src/vehicles/fleet';
import type { VehicleKind } from '../src/vehicles/specs';
import { type Prop, Props } from '../src/world/props';
import { CollisionWorld } from '../src/world/collision';
import { STUFF, type Stuff, treeStuff } from '../src/world/stuff';

const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function scene(seed = 7) {
  const cars: Vehicle[] = [], shops: [number, number][] = [], city = { collision: new CollisionWorld(), height: () => 0 };
  const props = new Props(city), place: Surroundings = { vehicles: () => cars, props, height: () => 0, shops: (x, z, r) => shops.filter((s) => Math.hypot(s[0] - x, s[1] - z) < r) };
  const fires = new Fires(place, dice(seed)), ended: string[] = [];
  fires.onEnd = (f) => ended.push(`${f.fuel.kind} ${f.out}`);
  return {
    fires, cars, shops, props, ended,
    car: (x: number, z: number, kind: VehicleKind = 'auto', turn = 0) => { const v = new Vehicle(kind, 1, x, z, turn); cars.push(v); return v; },
    thing: (kind: string, x: number, z: number, stuff: Stuff = STUFF[kind]): Prop => props.add('t', { kind, stuff, x, y: 0, z, a: 0, ox: 0, oz: 0, pieces: [], hold: stuff.hold ?? 0, blocks: [] }),
    /** Runs for so many minutes of a real fire. */
    run: (minutes: number, each?: (t: number) => void) => { for (let t = 0; t < (minutes * 60) / PACE; t += 1 / 30) { fires.update(1 / 30); each?.((t * PACE) / 60); } },
  };
}

describe('a burning car', () => {
  it('follows the curve of full-scale tests, and stops by itself', () => {
    const s = scene(), v = s.car(0, 0), f = s.fires.light(s.fires.ofVehicle(v))!;
    let top = 0, at = 0, half = 0;
    s.run(150, (t) => { if (f.power > top) { top = f.power; at = t; } if (!half && f.power > 1000) half = t; });
    expect(top).toBeGreaterThan(3500); expect(top).toBeLessThan(6500);
    expect(at).toBeGreaterThan(9); expect(at).toBeLessThan(40);
    expect(half).toBeGreaterThan(4);
    expect(f.burnt).toBeGreaterThan(6000); expect(f.burnt).toBeLessThan(12000);
    expect(s.ended).toEqual(['auto burnt']);
    expect(v.damage.health).toBe(0);
  });

  it('lights the next one 0.5 m away in 5 to 16 minutes, not the one across the street', () => {
    const s = scene(), a = s.car(0, 0), b = s.car(0, a.spec.width + 0.5), far = s.car(0, 9), when = new Map<object, number>();
    let now = 0;
    s.fires.onLight = (f) => when.set(f.fuel.id, now);
    s.fires.light(s.fires.ofVehicle(a));
    s.run(120, (t) => { now = t; });
    expect(when.get(b)).toBeGreaterThan(5); expect(when.get(b)).toBeLessThan(16);
    expect(when.has(far)).toBe(false);
  });

  it('spreads along a row of parked cars, further with the wind', () => {
    const row = (wind: number, gap: number) => { const s = scene(3); for (let i = 0; i < 6; i++) s.car(i * (4.35 + gap), 0); s.fires.wind.x = wind; s.fires.light(s.fires.ofVehicle(s.cars[0])); s.run(200); return s.ended.length; };
    const n = [[0, 0.7], [0, 1.7], [13, 1.7], [-13, 1.7]].map(([w, g]) => row(w, g));
    expect(n[0]).toBe(6);
    expect(n[2]).toBeGreaterThan(n[3]);
  });

  it('takes the container, the kiosk and the tree next to it, but not iron', () => {
    const s = scene(); s.car(0, 0);
    const dump = s.thing('dump', 0, 2), post = s.thing('streetlight', 2, 1.6), tree = s.thing('tree', -1, 2.2, treeStuff(0.2, 9, 4)), away = s.thing('dump', 0, 14);
    s.fires.light(s.fires.ofVehicle(s.cars[0]));
    s.run(200);
    expect(s.fires.isBurnt(dump)).toBe(true); expect(s.fires.isBurnt(tree)).toBe(true);
    expect(s.fires.isBurnt(post)).toBe(false); expect(s.fires.isBurnt(away)).toBe(false);
  });
});

describe('fuel', () => {
  it('runs along a trail of petrol and dies out in seconds', () => {
    const s = scene();
    for (let i = 0; i < 20; i++) s.fires.pour(i * 0.7, 0, 0.2);
    s.fires.spark(0, 0, 0.5);
    let end = 0, gone = 0;
    for (let t = 0; t < 60; t += 1 / 30) { s.fires.update(1 / 30); if (!end && s.fires.pools.some((p) => p.lit && p.x > 13)) end = t; if (!gone && !s.fires.pools.length) gone = t; }
    expect(end).toBeGreaterThan(0.8); expect(end).toBeLessThan(8);
    expect(gone).toBeLessThan(40);
  });

  it('keeps a fire going where there is more to burn', () => {
    const last = (more: boolean) => { const s = scene(); s.thing('bag', 0, 0); if (more) for (let i = 1; i < 6; i++) s.thing('dump', i * 1.9 - 1, 0); s.fires.light(s.fires.ofThing(s.props.around(0, 0, 0.1)[0])!); let t = 0; while (s.fires.list.length && t < 900) { s.fires.update(1 / 30); t += 1 / 30; } return t; };
    const alone = last(false), fed = last(true);
    expect(alone).toBeLessThan(120);
    expect(fed).toBeGreaterThan(alone * 2);
  });
});

describe('water', () => {
  it('two hoses put a car out in less than a minute; stopped too soon, it starts again', () => {
    const fight = (seconds: number) => {
      const s = scene(), v = s.car(0, 0), f = s.fires.light(s.fires.ofVehicle(v), 0, 0, 0.6)!;
      let t = 0;
      for (; t < 120 && !f.out; t += 1 / 30) { s.fires.update(1 / 30); if (t < seconds) for (const k of [0, 1]) s.fires.douse(k, 0, 8 / 30, 1 / 30); }
      return { t, out: f.out, power: f.power };
    };
    const a = fight(120), b = fight(7);
    expect(a.out).toBe('drowned'); expect(a.t).toBeGreaterThan(12); expect(a.t).toBeLessThan(60);
    expect(b.out).not.toBe('drowned');
  });

  it('rain puts out rubbish in the open, not a car', () => {
    const s = scene(); s.fires.rain = 1;
    const bag = s.thing('bag', 0, 0), v = s.car(30, 0);
    s.fires.light(s.fires.ofThing(bag)!); const f = s.fires.light(s.fires.ofVehicle(v))!;
    s.run(25);
    expect(s.ended).toContain('bag rain');
    expect(f.power).toBeGreaterThan(1500);
  });
});

describe('the start', () => {
  it('needs a hard blow: small ones never set a car on fire', () => {
    const tries = (dv: number, health: number) => { let n = 0; for (let i = 0; i < 200; i++) { const s = scene(i + 1), v = s.car(0, 0); v.damage.health = health; s.fires.jolt(v, dv, 2, 0); for (let t = 0; t < 16; t += 0.1) s.fires.update(0.1); if (s.fires.list.length) n++; } return n / 200; };
    const r = [tries(3, 0.9), tries(8, 0.5), tries(8, 0.1), tries(16, 0)];
    expect(r[0]).toBe(0); expect(r[1]).toBe(0);
    expect(r[2]).toBeGreaterThan(0.2); expect(r[3]).toBeGreaterThan(r[2]);
  });

  it('obeys the formulas it quotes', () => {
    expect(flameHeight(4500, 0.9)).toBeGreaterThan(4); expect(flameHeight(4500, 0.9)).toBeLessThan(6.5);
    expect(radiation(4000, 3)).toBeCloseTo(10.6, 0);
  });
});
