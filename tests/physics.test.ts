import { describe, expect, it } from 'vitest';
import { collideWalls, forward, gyration, resolve, resting, type Solid, stepVehicle, touch, touchCircle } from '../src/vehicles/physics';
import { SPECS, type VehicleKind } from '../src/vehicles/specs';
import { CollisionWorld } from '../src/world/collision';

const DT = 1 / 120;
const start = (speed = 0) => ({ ...resting(0, 0, 0), vx: speed });
const body = (kind: VehicleKind) => ({ im: 1 / SPECS[kind].mass, ii: 1 / SPECS[kind].mass / gyration(SPECS[kind]) });
const go = { throttle: 1, steer: 0, handbrake: false };

describe.each(Object.keys(SPECS) as VehicleKind[])('%s', (kind) => {
  const spec = SPECS[kind];

  it('accelerates towards its top speed and never exceeds it', () => {
    const s = start();
    for (let i = 0; i < 120 * 90; i++) stepVehicle(s, spec, go, DT);
    expect(forward(s)).toBeLessThanOrEqual(spec.topSpeed);
    expect(forward(s)).toBeGreaterThan(spec.topSpeed * 0.9);
    expect(s.z).toBeCloseTo(0);
  });

  it('brakes to a stop, then reverses', () => {
    const s = start(spec.topSpeed);
    const back = { ...go, throttle: -1 };
    let steps = 0;
    while (forward(s) > 0.3 && steps++ < 120 * 30) stepVehicle(s, spec, back, DT);
    expect(steps / 120).toBeLessThan(spec.topSpeed / Math.min(spec.brake, spec.grip * 0.8) + 0.2);
    for (let i = 0; i < 240; i++) stepVehicle(s, spec, back, DT);
    expect(forward(s)).toBeLessThan(0);
  });

  it('turns right with positive steering and stays within its grip', () => {
    const s = start(spec.topSpeed * 0.6);
    for (let i = 0; i < 360; i++) {
      stepVehicle(s, spec, { ...go, throttle: 0.3, steer: 1 }, DT);
      expect(Math.abs(s.sway)).toBeLessThan(spec.grip * 1.15);
      // Without the handbrake it does not spin round.
      expect(Math.abs(Math.atan2(-s.vx * Math.sin(s.heading) + s.vz * Math.cos(s.heading), forward(s)))).toBeLessThan(0.35);
    }
    expect(s.heading).toBeGreaterThan(0.3);
    expect(s.z).toBeGreaterThan(0);
  });

  it('cannot drive through a wall at full speed', () => {
    const world = new CollisionWorld();
    world.addRing('t', [20, -50, 30, -50, 30, 50, 20, 50], 9);
    const s = { ...start(spec.topSpeed), ...body(kind) };
    for (let i = 0; i < 480; i++) {
      stepVehicle(s, spec, go, DT);
      collideWalls(s, spec, (x, z, r) => world.push(x, z, r), () => {});
      expect(s.x).toBeLessThan(20);
    }
  });
});

describe('the answer of a car', () => {
  it('turns the nose within a sixth of a second', () => {
    const s = start(14);
    for (let i = 0; i < 20; i++) stepVehicle(s, SPECS.auto, { throttle: 0.2, steer: 1, handbrake: false }, DT);
    expect(s.heading * 57.3).toBeGreaterThan(4.5);
  });
  it('stops from 58 km/h within 11 m', () => {
    const s = start(16);
    for (let i = 0; i < 600 && forward(s) > 0.3; i++) stepVehicle(s, SPECS.auto, { throttle: -1, steer: 0, handbrake: false }, DT);
    expect(s.x).toBeLessThan(11);
  });
  it('reaches 50 km/h in less than two and a half seconds', () => {
    const s = start();
    for (let i = 0; i < 300; i++) stepVehicle(s, SPECS.auto, { throttle: 1, steer: 0, handbrake: false }, DT);
    expect(forward(s) * 3.6).toBeGreaterThan(50);
  });
  it('still turns while braking flat out', () => {
    const s = start(16);
    for (let i = 0; i < 90; i++) stepVehicle(s, SPECS.auto, { throttle: -1, steer: 1, handbrake: false }, DT);
    expect(s.heading).toBeGreaterThan(0.2);
  });
});

describe('contacts', () => {
  it('keep momentum between two vehicles', () => {
    const a = { ...start(10), ...body('auto') }, b = { ...resting(4, 0.5, 1), ...body('colectivo') };
    const c = touch({ ...a, spec: SPECS.auto }, { ...b, spec: SPECS.colectivo })!;
    expect(c).not.toBeNull();
    resolve(a, b, c);
    expect(a.vx / a.im + b.vx / b.im).toBeCloseTo(10 / a.im, 3);
    expect(a.vz / a.im + b.vz / b.im).toBeCloseTo(0, 3);
    expect(a.vx).toBeLessThan(10);
    expect(b.vx).toBeGreaterThan(0);
  });
  it('push a person out on the closest side', () => {
    const car = { ...resting(0, 0, 0), spec: SPECS.auto }, w = SPECS.auto.width / 2;
    expect(touchCircle(0, w + 0.2, 0.3, car)).toMatchObject({ nz: 1, depth: expect.closeTo(0.1) });
    expect(touchCircle(0, w - 0.1, 0.3, car)!.depth).toBeCloseTo(0.4);
    expect(touchCircle(0, w + 0.4, 0.3, car)).toBeNull();
  });
  it('slide with the handbrake on, and recover', () => {
    const s = start(15), slip = () => Math.abs(Math.atan2(-s.vx * Math.sin(s.heading) + s.vz * Math.cos(s.heading), forward(s)));
    let most = 0;
    for (let i = 0; i < 90; i++) { stepVehicle(s, SPECS.auto, { throttle: 0, steer: 1, handbrake: true }, DT); most = Math.max(most, slip()); }
    expect(most).toBeGreaterThan(0.2);
    for (let i = 0; i < 240; i++) stepVehicle(s, SPECS.auto, { throttle: 0.5, steer: 0, handbrake: false }, DT);
    expect(slip()).toBeLessThan(0.1);
  });
  it('do nothing between people who do not touch', () => {
    const p: Solid = { x: 0, z: 0, vx: 1, vz: 0, spin: 0, im: 1 / 75, ii: 0 };
    resolve(p, null, { x: 0.3, z: 0, nx: 1, nz: 0, depth: 0 });
    expect(p.vx).toBe(1);
  });
});
