import { describe, expect, it } from 'vitest';
import { CALM, forward, resting, stepVehicle, windPush } from '../src/vehicles/physics';
import { SPECS } from '../src/vehicles/specs';
import { KINDS, REGIMES, Weather, type WeatherKind } from '../src/world/weather';

const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (w: Weather, seconds: number, each: () => void = () => {}) => { for (let i = 0; i < seconds * 10; i++) { w.update(0.1); each(); } };

describe('weather', () => {
  it('goes through every regime by itself, without jumps', () => {
    const w = new Weather(dice(7)), seen = new Set<WeatherKind>();
    let { cloud, rain } = w;
    run(w, 3600, () => {
      seen.add(w.kind);
      expect(Math.abs(w.cloud - cloud)).toBeLessThan(0.02);
      expect(Math.abs(w.rain - rain)).toBeLessThan(0.02);
      for (const v of [w.cloud, w.gloom, w.rain, w.wet, w.puddles, w.flash]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      if (w.rain > 0.02) expect(w.cloud).toBeGreaterThan(0.69);
      ({ cloud, rain } = w);
    });
    expect(seen.size).toBe(KINDS.length);
  });
  it('wets the streets, which dry afterwards', () => {
    const w = new Weather(dice(3));
    w.set('pluie', true);
    run(w, 60);
    expect(w.wet).toBe(1);
    expect(w.grip()).toBeLessThan(0.75);
    w.settle('beau');
    w.wet = w.puddles = 1;
    run(w, 110);
    expect(w.grip()).toBe(1);
  });
  it('blows from where the regime says', () => {
    for (const k of ['pampero', 'sudestada'] as const) {
      const w = new Weather(dice(5));
      w.settle(k);
      // The pampero comes from the south-west (to the north-east), the sudestada from the south-east.
      expect(w.windZ).toBeLessThan(0);
      expect(Math.sign(w.windX)).toBe(k === 'pampero' ? 1 : -1);
      expect(w.origin).toBe(k === 'pampero' ? 'SO' : 'SE');
      expect(w.wind).toBeGreaterThanOrEqual(REGIMES[k].wind - 0.01);
    }
  });
  it('strikes only in a storm, seconds apart', () => {
    const w = new Weather(dice(11));
    let strikes = 0, last = 0;
    w.settle('orage');
    run(w, 80, () => { if (w.flash === 1) strikes++; last = Math.max(last, w.flash); });
    expect(strikes).toBeGreaterThan(3);
    expect(strikes).toBeLessThan(12);
    w.settle('pluie');
    w.flash = 0;
    run(w, 60, () => expect(w.kind === 'pluie' ? w.flash : 0).toBe(0));
  });
});

describe('driving in bad weather', () => {
  const DT = 1 / 120;
  const braking = (grip: number) => {
    const s = { ...resting(0, 0, 0), vx: 14 };
    while (forward(s) > 0.3) stepVehicle(s, SPECS.auto, { throttle: -1, steer: 0, handbrake: false }, DT, undefined, { ...CALM, grip });
    return s.x;
  };
  it('takes longer to stop on a wet road', () => {
    expect(braking(0.72)).toBeGreaterThan(braking(1) * 1.2);
  });
  it('pushes a bicycle aside more than a car, and leaves parked vehicles alone', () => {
    const air = { grip: 1, windX: 0, windZ: 20 };
    const drift = (kind: 'bici' | 'auto') => {
      const s = { ...resting(0, 0, 0), vx: 7 };
      for (let i = 0; i < 240; i++) stepVehicle(s, SPECS[kind], { throttle: 0.5, steer: 0, handbrake: false }, DT, undefined, air);
      return s.z;
    };
    expect(drift('auto')).toBeGreaterThan(0);
    expect(drift('auto')).toBeLessThan(1);
    expect(drift('bici')).toBeGreaterThan(drift('auto') * 1.5);
    expect(drift('bici')).toBeLessThan(4);
    expect(windPush(resting(0, 0, 0), SPECS.moto, air).every((v) => Math.abs(v) < 1e-9)).toBe(true);
  });
  it('is slowed by a headwind and helped by a tailwind', () => {
    const s = { ...resting(0, 0, 0), vx: 20 };
    expect(windPush(s, SPECS.camion, { grip: 1, windX: -15, windZ: 0 })[0]).toBeLessThan(0);
    expect(windPush(s, SPECS.camion, { grip: 1, windX: 15, windZ: 0 })[0]).toBeGreaterThan(0);
  });
});
