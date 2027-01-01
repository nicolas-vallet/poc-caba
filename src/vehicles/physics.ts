import type { VehicleSpec } from './specs';

export interface VehicleState {
  /** Centre of the vehicle. */
  x: number;
  z: number;
  /** atan2(dz, dx): 0 faces east, PI/2 faces south. */
  heading: number;
  /** Signed forward speed, m/s. */
  speed: number;
  /** Current angle of the front wheels, rad. */
  steer: number;
}

export interface Controls {
  /** -1 … 1 */
  throttle: number;
  /** -1 left … 1 right */
  steer: number;
  handbrake: boolean;
}

export type PushOut = (x: number, z: number, r: number) => [number, number] | null;

/** Circles that stand for the body: [offset along the axis, radius]. */
export function hull(spec: VehicleSpec): [number, number][] {
  const r = spec.width / 2, reach = spec.length / 2 - r;
  const n = Math.max(2, Math.ceil(spec.length / spec.width) + 1);
  return Array.from({ length: n }, (_, i) => [-reach + (2 * reach * i) / (n - 1), r]);
}

/** One step of an arcade bicycle model. Keep dt at 1/60 s or less. */
export function stepVehicle(s: VehicleState, spec: VehicleSpec, c: Controls, dt: number): void {
  const v = Math.abs(s.speed);
  const opposing = c.throttle !== 0 && s.speed !== 0 && Math.sign(c.throttle) !== Math.sign(s.speed);
  if (opposing) {
    const dv = spec.brake * Math.abs(c.throttle) * dt;
    s.speed = v <= dv ? 0 : s.speed - Math.sign(s.speed) * dv;
  } else if (c.throttle !== 0) {
    const top = c.throttle > 0 ? spec.topSpeed : spec.reverseSpeed;
    s.speed += spec.accel * c.throttle * Math.max(0, 1 - (v / top) ** 2) * dt;
  }
  const drag = (c.throttle === 0 ? 0.7 + 0.03 * v : 0) + (c.handbrake ? spec.brake * 0.9 : 0);
  s.speed = Math.sign(s.speed) * Math.max(0, Math.abs(s.speed) - drag * dt);

  // The faster it goes, the less the wheels may turn: grip limits v²/radius.
  const limit = Math.min(spec.lock, Math.atan((spec.grip * spec.wheelbase) / Math.max(v * v, 0.01)));
  const target = c.steer * limit;
  const rate = (c.steer === 0 ? 4 : 2.6) * dt;
  s.steer += Math.min(rate, Math.max(-rate, target - s.steer));
  s.steer = Math.min(limit, Math.max(-limit, s.steer));

  // The rear axle follows the heading; the centre swings around it.
  const half = spec.wheelbase / 2;
  const rx = s.x - Math.cos(s.heading) * half + Math.cos(s.heading) * s.speed * dt;
  const rz = s.z - Math.sin(s.heading) * half + Math.sin(s.heading) * s.speed * dt;
  s.heading += (s.speed / spec.wheelbase) * Math.tan(s.steer) * dt;
  s.x = rx + Math.cos(s.heading) * half;
  s.z = rz + Math.sin(s.heading) * half;
}

/** Push the vehicle out of walls; returns the speed lost in the impact, m/s. */
export function collideVehicle(s: VehicleState, spec: VehicleSpec, push: PushOut): number {
  const before = Math.abs(s.speed);
  for (const [o, r] of hull(spec)) {
    const fx = Math.cos(s.heading), fz = Math.sin(s.heading);
    const d = push(s.x + fx * o, s.z + fz * o, r);
    if (!d) continue;
    s.x += d[0];
    s.z += d[1];
    const len = Math.hypot(d[0], d[1]) || 1;
    const nx = d[0] / len, nz = d[1] / len;
    // Glancing contact scrapes along the wall, head-on contact stops.
    const into = -(fx * nx + fz * nz) * Math.sign(s.speed);
    if (into > 0) s.speed *= Math.max(0, 1 - into * into * 1.6);
    // A hit at the front or rear turns the body along the wall.
    const lever = (fx * nz - fz * nx) * o;
    s.heading += Math.max(-0.02, Math.min(0.02, lever * len * 0.25));
  }
  return before - Math.abs(s.speed);
}
