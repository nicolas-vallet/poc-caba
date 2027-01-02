import type { VehicleSpec } from './specs';

const G = 9.81;
/** How fast the front wheels turn, rad/s: towards the wanted angle, and back to straight. */
const TURN = 6.5, BACK = 9.5;
/** The body answers the wheel more readily than its true inertia would allow. */
const NIMBLE = 2.6;
/** Extra grip along the tyre, for braking and for pulling away. */
const BITE = 1.18;
/** What braking or accelerating flat out leaves for turning, as a share of the grip: the wheel always answers. */
const KEEP = 0.7;

export interface VehicleState {
  /** Centre of the vehicle. */
  x: number;
  z: number;
  /** atan2(dz, dx): 0 faces east, PI/2 faces south. */
  heading: number;
  /** Velocity over the ground, m/s. */
  vx: number;
  vz: number;
  /** Turning rate, rad/s, positive to the right. */
  spin: number;
  /** Current angle of the front wheels, rad. */
  steer: number;
  /** Acceleration felt along and across the body, m/s²: moves the load and the suspension. */
  pull: number;
  sway: number;
  /** How much the tyres slide, 0 … 1. */
  skid: number;
}

export interface Controls {
  /** -1 … 1 */
  throttle: number;
  /** -1 left … 1 right */
  steer: number;
  handbrake: boolean;
}

/** What damage has done to the machine. */
export interface Condition {
  /** Share of the engine's force that is left. */
  power: number;
  /** Bent steering: the front wheels point this way by themselves, rad. */
  bend: number;
}
const SOUND: Condition = { power: 1, bend: 0 };

/** What the weather does: share of the grip that is left, and the wind over the ground, m/s. */
export interface Air { grip: number; windX: number; windZ: number }
export const CALM: Air = { grip: 1, windX: 0, windZ: 0 };

/** Push of the wind on the body, m/s²: along, then across. Still air is already in the top speed. */
export function windPush(s: VehicleState, spec: VehicleSpec, air: Air): [number, number] {
  const c = Math.cos(s.heading), q = Math.sin(s.heading), f = s.vx * c + s.vz * q;
  // Houses halve what is measured above the roofs; a vehicle at rest stays put.
  const k = 0.5 * Math.min(1, Math.abs(f) / 5), wa = (air.windX * c + air.windZ * q) * k, wc = (-air.windX * q + air.windZ * c) * k;
  const rel = f - wa, body = (0.5 * 1.2 * spec.height) / spec.mass;
  return [body * 0.4 * spec.width * (f * Math.abs(f) - rel * Math.abs(rel)), body * spec.length * wc * Math.hypot(rel, wc)];
}

export const resting = (x: number, z: number, heading: number): VehicleState =>
  ({ x, z, heading, vx: 0, vz: 0, spin: 0, steer: 0, pull: 0, sway: 0, skid: 0 });

export const forward = (s: VehicleState): number => s.vx * Math.cos(s.heading) + s.vz * Math.sin(s.heading);

/** Square of the radius of gyration, m². */
export const gyration = (spec: VehicleSpec): number => (spec.length ** 2 + spec.width ** 2) / 12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Share of a tyre's grip used sideways at a slip angle: climbs, peaks near 10°, then slides. */
const cornering = (slip: number) => -Math.sin(1.45 * Math.atan(11 * slip));

/** Grip left for turning once `along` is spent on the engine or the brakes. */
const left = (n: number, along: number) => n * Math.sqrt(Math.max(KEEP * KEEP, 1 - (along / (n * BITE)) ** 2));

/**
 * One step of a two-axle model with real tyres: grip follows the load on each axle, and what
 * is spent on braking or accelerating is lost for turning. Keep dt at 1/60 s or less.
 */
export function stepVehicle(s: VehicleState, spec: VehicleSpec, c: Controls, dt: number, cond: Condition = SOUND, air: Air = CALM): void {
  const cos = Math.cos(s.heading), sin = Math.sin(s.heading), L = spec.wheelbase;
  const f = s.vx * cos + s.vz * sin, r = -s.vx * sin + s.vz * cos, v = Math.abs(f), grip = spec.grip * air.grip;

  // The faster it goes, the less the driver turns the wheel.
  const limit = Math.min(spec.lock, (spec.grip * L) / Math.max(v * v, 0.01) + 0.07);
  const target = clamp(c.steer, -1, 1) * limit + cond.bend * Math.min(1, v / 4), rate = (c.steer === 0 ? BACK : TURN) * dt;
  s.steer = clamp(s.steer + clamp(target - s.steer, -rate, rate), -limit - 0.1, limit + 0.1);

  // Load on the axles, as a share of the weight: braking dips the nose.
  const shift = clamp((s.pull * spec.cog) / (G * L), -0.35, 0.35);
  const load = clamp(spec.front - shift, 0.08, 0.92), nf = grip * load, nr = grip * (1 - load);

  // Engine and brakes, in m/s².
  let lf = 0, lr = 0;
  const stop = (want: number, share: number) => {
    const b = Math.min(want, v / dt) * -Math.sign(f);
    lf += clamp(b * share, -nf * BITE, nf * BITE);
    lr += clamp(b * (1 - share), -nr * BITE, nr * BITE);
  };
  if (c.throttle !== 0 && v > 0.3 && Math.sign(c.throttle) !== Math.sign(f)) stop(spec.brake * Math.abs(c.throttle), load);
  else if (c.throttle !== 0) {
    const top = c.throttle > 0 ? spec.topSpeed : spec.reverseSpeed;
    const push = spec.accel * c.throttle * cond.power * Math.max(0, 1 - (v / top) ** 2);
    if (spec.drive === 'front') lf += clamp(push, -nf * BITE, nf * BITE); else lr += clamp(push, -nr * BITE, nr * BITE);
  } else stop(0.45 + 0.03 * v, 0.5);
  let hold = 1;
  if (c.handbrake) {
    lr = clamp(-Math.sign(f) * Math.min(nr, v / dt), -nr, nr) * 0.85;
    hold = v > 2 ? 0.5 : 1;
  }

  // Sideways forces, from the direction in which each axle really moves.
  const a = L * (1 - spec.front), b = L * spec.front, cs = Math.cos(s.steer), sn = Math.sin(s.steer);
  const side = r + s.spin * a, lat = -sn * f + cs * side, lon = cs * f + sn * side;
  const sf = Math.atan2(lat, Math.max(Math.abs(lon), 3)), sr = Math.atan2(r - s.spin * b, Math.max(v, 3));
  const yf = cornering(sf) * left(nf, lf);
  const yr = cornering(sr) * left(nr, lr) * hold * 1.06;
  const [pushed, blown] = air.windX || air.windZ ? windPush(s, spec, air) : [0, 0];
  const ahead = lf * cs - yf * sn + lr + pushed, front = yf * cs + lf * sn, across = front + yr + blown;

  s.pull += (ahead - s.pull) * Math.min(1, dt * 9);
  s.sway += (across - s.sway) * Math.min(1, dt * 9);
  s.skid = clamp((Math.max(Math.abs(sf), Math.abs(sr)) - 0.16) * 4, 0, 1) * Math.min(1, v / 4);
  if (c.handbrake && v > 3) s.skid = Math.max(s.skid, 0.6);
  s.vx += (cos * ahead - sin * across) * dt;
  s.vz += (sin * ahead + cos * across) * dt;
  s.spin += ((a * front - b * yr) / gyration(spec)) * NIMBLE * dt;
  s.spin *= Math.exp(-dt * 0.6);
  s.x += s.vx * dt;
  s.z += s.vz * dt;
  s.heading += s.spin * dt;
}

/** Anything that can be shoved: a vehicle, or a person. */
export interface Solid { x: number; z: number; vx: number; vz: number; spin: number; /** 1 / mass */ im: number; /** 1 / inertia */ ii: number }

/** A point where two things touch. The normal points from b towards a. */
export interface Contact { x: number; z: number; nx: number; nz: number; depth: number }

/**
 * Bounce and friction at a contact (b is null for walls, trees and posts), then pulls the two
 * apart according to their weight. Returns the impulse, kg·m/s, and the speed of the impact.
 */
export function resolve(a: Solid, b: Solid | null, c: Contact, bounce = 0.22, friction = 0.45): { impulse: number; speed: number } {
  const ax = c.x - a.x, az = c.z - a.z, bx = b ? c.x - b.x : 0, bz = b ? c.z - b.z : 0;
  const bm = b?.im ?? 0, bi = b?.ii ?? 0;
  // Velocity of a seen from b, at the contact. A turn to the right moves (x, z) towards (-z, x).
  const ux = a.vx - a.spin * az - (b ? b.vx - b.spin * bz : 0), uz = a.vz + a.spin * ax - (b ? b.vz + b.spin * bx : 0);
  const vn = ux * c.nx + uz * c.nz, total = a.im + bm;
  let impulse = 0;
  if (vn < 0) {
    const ra = ax * c.nz - az * c.nx, rb = bx * c.nz - bz * c.nx;
    impulse = (-(1 + (vn < -1 ? bounce : 0)) * vn) / (total + ra * ra * a.ii + rb * rb * bi);
    const tx = -c.nz, tz = c.nx, vt = ux * tx + uz * tz, ta = ax * tz - az * tx, tb = bx * tz - bz * tx;
    const jt = clamp(-vt / (total + ta * ta * a.ii + tb * tb * bi), -friction * impulse, friction * impulse);
    const jx = c.nx * impulse + tx * jt, jz = c.nz * impulse + tz * jt;
    a.vx += jx * a.im;
    a.vz += jz * a.im;
    a.spin += (ax * jz - az * jx) * a.ii;
    if (b) {
      b.vx -= jx * b.im;
      b.vz -= jz * b.im;
      b.spin -= (bx * jz - bz * jx) * b.ii;
    }
  }
  if (total > 0) {
    a.x += c.nx * c.depth * (a.im / total);
    a.z += c.nz * c.depth * (a.im / total);
    if (b) {
      b.x -= c.nx * c.depth * (bm / total);
      b.z -= c.nz * c.depth * (bm / total);
    }
  }
  return { impulse, speed: Math.max(0, -vn) };
}

interface Box { x: number; z: number; heading: number; spec: { length: number; width: number } }

/** Contact between two vehicles seen as rectangles, or null. */
export function touch(a: Box, b: Box): Contact | null {
  const dx = a.x - b.x, dz = a.z - b.z, reach = (Math.hypot(a.spec.length, a.spec.width) + Math.hypot(b.spec.length, b.spec.width)) / 2;
  if (dx * dx + dz * dz > reach * reach) return null;
  const axes = [a, b].flatMap((o) => [[Math.cos(o.heading), Math.sin(o.heading)], [-Math.sin(o.heading), Math.cos(o.heading)]]);
  const half = (o: Box, i: number, x: number, z: number) =>
    (o.spec.length / 2) * Math.abs(axes[i][0] * x + axes[i][1] * z) + (o.spec.width / 2) * Math.abs(axes[i + 1][0] * x + axes[i + 1][1] * z);
  let depth = Infinity, nx = 0, nz = 0;
  for (const [x, z] of axes) {
    const d = dx * x + dz * z, over = half(a, 0, x, z) + half(b, 2, x, z) - Math.abs(d);
    if (over <= 0) return null;
    if (over < depth) { depth = over; nx = d < 0 ? -x : x; nz = d < 0 ? -z : z; }
  }
  // Where: the corners of one that are inside the other.
  let px = 0, pz = 0, n = 0;
  for (const [o, q, i, j] of [[a, b, 0, 2], [b, a, 2, 0]] as [Box, Box, number, number][])
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const x = o.x + (axes[i][0] * s * o.spec.length + axes[i + 1][0] * t * o.spec.width) / 2;
      const z = o.z + (axes[i][1] * s * o.spec.length + axes[i + 1][1] * t * o.spec.width) / 2;
      const u = (x - q.x) * axes[j][0] + (z - q.z) * axes[j][1], w = (x - q.x) * axes[j + 1][0] + (z - q.z) * axes[j + 1][1];
      if (Math.abs(u) <= q.spec.length / 2 + 0.02 && Math.abs(w) <= q.spec.width / 2 + 0.02) { px += x; pz += z; n++; }
    }
  return n ? { x: px / n, z: pz / n, nx, nz, depth } : { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, nx, nz, depth };
}

/** Contact of a circle (the first body) with a vehicle, or null. */
export function touchCircle(x: number, z: number, r: number, b: Box): Contact | null {
  const c = Math.cos(b.heading), s = Math.sin(b.heading), dx = x - b.x, dz = z - b.z, l = b.spec.length / 2, w = b.spec.width / 2;
  const u = dx * c + dz * s, v = -dx * s + dz * c;
  if (Math.abs(u) >= l + r || Math.abs(v) >= w + r) return null;
  let pu = clamp(u, -l, l), pv = clamp(v, -w, w), nu = u - pu, nv = v - pv, d = Math.hypot(nu, nv), depth = r - d;
  if (d < 1e-6) {
    // Centre inside the body: out by the closest side.
    const eu = l - Math.abs(u), ev = w - Math.abs(v);
    if (eu < ev) { nu = Math.sign(u) || 1; nv = 0; depth = eu + r; pu = nu * l; } else { nu = 0; nv = Math.sign(v) || 1; depth = ev + r; pv = nv * w; }
    d = 1;
  } else if (depth <= 0) return null;
  nu /= d;
  nv /= d;
  return { x: b.x + c * pu - s * pv, z: b.z + s * pu + c * pv, nx: c * nu - s * nv, nz: s * nu + c * nv, depth };
}

export type PushOut = (x: number, z: number, r: number) => [number, number] | null;

/** Circles that stand for the body against walls: [along, across, radius]. */
export function hull(spec: { length: number; width: number }): [number, number, number][] {
  const r = spec.width / 2, reach = spec.length / 2 - r, n = Math.max(2, Math.ceil(reach / (r * 0.4)) + 1), k = Math.min(0.22, r * 0.5);
  const res = Array.from({ length: n }, (_, i): [number, number, number] => [-reach + (2 * reach * i) / (n - 1), 0, r]);
  for (const s of [-1, 1]) for (const t of [-1, 1]) res.push([s * (spec.length / 2 - k), t * (r - k), k]);
  return res;
}

/** Contacts with walls, trees and posts, one by one as they are solved. */
export function collideWalls(s: VehicleState & Solid, spec: VehicleSpec, push: PushOut, hit: (c: Contact, impulse: number, speed: number) => void): void {
  for (const [o, t, r] of hull(spec)) {
    const c = Math.cos(s.heading), q = Math.sin(s.heading), x = s.x + c * o - q * t, z = s.z + q * o + c * t, d = push(x, z, r);
    if (!d) continue;
    const depth = Math.hypot(d[0], d[1]);
    if (depth < 1e-6) continue;
    const at = { x: x - (d[0] / depth) * r, z: z - (d[1] / depth) * r, nx: d[0] / depth, nz: d[1] / depth, depth };
    const { impulse, speed } = resolve(s, null, at, 0.18, 0.5);
    if (impulse) hit(at, impulse, speed);
  }
}
