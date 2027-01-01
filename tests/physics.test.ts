import { describe, expect, it } from 'vitest';
import { collideVehicle, stepVehicle, type VehicleState } from '../src/vehicles/physics';
import { SPECS, type VehicleKind } from '../src/vehicles/specs';
import { CollisionWorld } from '../src/world/collision';

const DT = 1 / 120;
const start = (): VehicleState => ({ x: 0, z: 0, heading: 0, speed: 0, steer: 0 });
const go = { throttle: 1, steer: 0, handbrake: false };

describe.each(Object.keys(SPECS) as VehicleKind[])('%s', (kind) => {
  const spec = SPECS[kind];

  it('accelerates towards its top speed and never exceeds it', () => {
    const s = start();
    for (let i = 0; i < 120 * 90; i++) stepVehicle(s, spec, go, DT);
    expect(s.speed).toBeLessThanOrEqual(spec.topSpeed);
    expect(s.speed).toBeGreaterThan(spec.topSpeed * 0.9);
    expect(s.z).toBeCloseTo(0);
  });

  it('brakes to a stop, then reverses', () => {
    const s = { ...start(), speed: spec.topSpeed };
    const back = { ...go, throttle: -1 };
    let steps = 0;
    while (s.speed > 0 && steps++ < 120 * 30) stepVehicle(s, spec, back, DT);
    expect(steps / 120).toBeLessThan(spec.topSpeed / spec.brake + 0.1);
    for (let i = 0; i < 240; i++) stepVehicle(s, spec, back, DT);
    expect(s.speed).toBeLessThan(0);
  });

  it('turns right with positive steering and stays within its grip', () => {
    const s = { ...start(), speed: spec.topSpeed * 0.6 };
    for (let i = 0; i < 60; i++) {
      const h = s.heading;
      stepVehicle(s, spec, { ...go, steer: 1 }, DT);
      expect(((s.heading - h) / DT) * s.speed).toBeLessThan(spec.grip * 1.05);
    }
    expect(s.heading).toBeGreaterThan(0);
    expect(s.z).toBeGreaterThan(0);
  });

  it('cannot drive through a wall at full speed', () => {
    const world = new CollisionWorld();
    world.addRing('t', [20, -50, 30, -50, 30, 50, 20, 50], 9);
    const s = { ...start(), speed: spec.topSpeed };
    for (let i = 0; i < 480; i++) {
      stepVehicle(s, spec, go, DT);
      collideVehicle(s, spec, (x, z, r) => world.push(x, z, r));
      expect(s.x).toBeLessThan(20);
    }
  });
});
