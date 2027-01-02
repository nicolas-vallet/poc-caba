import type { Solid } from '../vehicles/physics';

const G = 9.81;
type Vec = [number, number, number];

/** A box in space: centre, axes (columns of a 3×3 matrix, row by row) and half sizes. */
export interface Volume { x: number; y: number; z: number; r: number[]; half: Vec; points: Vec[] }

/** Where two things touch. The normal points from the first towards the second. */
export interface Touch { x: number; y: number; z: number; nx: number; ny: number; nz: number; depth: number }

export const turned = (heading: number): number[] => { const c = Math.cos(heading), s = Math.sin(heading); return [c, 0, -s, 0, 1, 0, s, 0, c]; };

/** Points spread over the surface of a box: what is tested against other volumes. */
export function surface(half: Vec, gap = 0.4): Vec[] {
  const n = half.map((h) => Math.min(24, Math.max(1, Math.ceil((2 * h) / gap)))), res: Vec[] = [];
  for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let k = 0; k <= n[2]; k++) {
    if (i % n[0] && j % n[1] && k % n[2]) continue;
    res.push([half[0] * ((2 * i) / n[0] - 1), half[1] * ((2 * j) / n[1] - 1), half[2] * ((2 * k) / n[2] - 1)]);
  }
  return res;
}

export interface Shape {
  /** Length along x, height, width along z, m. */
  size: Vec;
  mass: number;
  /** Height of the centre of gravity, as a share of the height. */
  cog?: number;
  friction?: number;
  /** Slowed down by the air, 1/s: sheets of paper. */
  drag?: number;
  /** How much wider than the box the top is when it lies down: the crown of a tree. */
  crown?: number;
}

/** A solid that flies, tumbles, slides and comes to rest. */
export class Body {
  /** Centre of gravity. */
  x: number;
  y: number;
  z: number;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Turning, rad/s, round the axes of the world. */
  wx = 0;
  wy = 0;
  wz = 0;
  /** Quaternion x, y, z, w. */
  q: [number, number, number, number];
  r: number[];
  readonly half: Vec;
  readonly mass: number;
  readonly im: number;
  /** Height of the centre of gravity over the base, and of the middle of the box over the centre of gravity. */
  readonly cog: number;
  readonly mid: number;
  readonly points: Vec[];
  readonly reach: number;
  asleep = false;
  age = 0;
  private still = 0;
  private readonly feet: Vec[];
  private readonly inertia: Vec;
  private readonly friction: number;
  private readonly drag: number;

  /** Stands on its base at (x, y, z). */
  constructor(shape: Shape, x: number, y: number, z: number, heading: number) {
    const [l, h, w] = shape.size;
    this.half = [l / 2, h / 2, w / 2];
    this.mass = shape.mass;
    this.im = 1 / shape.mass;
    this.cog = h * (shape.cog ?? 0.45);
    this.mid = h / 2 - this.cog;
    this.friction = shape.friction ?? 0.55;
    this.drag = shape.drag ?? 0.05;
    // Most of these things are hollow: the matter is on the outside.
    const k = shape.mass / 9;
    this.inertia = [1 / (k * (h * h + w * w)), 1 / (k * (l * l + w * w)), 1 / (k * (h * h + l * l))];
    this.points = surface(this.half);
    const c = shape.crown ?? 0;
    this.feet = [];
    for (const s of [-1, 1]) for (const t of [-1, 1]) this.feet.push([(s * l) / 2, -this.cog, (t * w) / 2], c ? [s * c, h * 0.72 - this.cog, t * c] : [(s * l) / 2, h - this.cog, (t * w) / 2]);
    this.reach = Math.hypot(l, h, w) / 2 + Math.abs(this.mid);
    this.x = x;
    this.y = y + this.cog;
    this.z = z;
    this.q = [0, Math.sin(-heading / 2), 0, Math.cos(heading / 2)];
    this.r = [];
    this.axes();
  }

  private axes(): void {
    const [x, y, z, w] = this.q;
    this.r = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  }

  /** From the frame of the body to the world, as an offset from the centre of gravity. */
  turn([a, b, c]: Vec): Vec { const r = this.r; return [r[0] * a + r[1] * b + r[2] * c, r[3] * a + r[4] * b + r[5] * c, r[6] * a + r[7] * b + r[8] * c]; }
  back(a: number, b: number, c: number): Vec { const r = this.r; return [r[0] * a + r[3] * b + r[6] * c, r[1] * a + r[4] * b + r[7] * c, r[2] * a + r[5] * b + r[8] * c]; }

  /** 1 upright … 0 on its side … -1 upside down. */
  get upright(): number { return this.r[4]; }
  get heading(): number { return Math.atan2(this.r[6], this.r[0]); }
  get speed(): number { return Math.hypot(this.vx, this.vy, this.vz); }
  /** Highest point, over the ground of the world. */
  get top(): number { const r = this.r, h = this.half; return this.y + r[4] * this.mid + Math.abs(r[3]) * h[0] + Math.abs(r[4]) * h[1] + Math.abs(r[5]) * h[2]; }

  volume(): Volume { const m = this.turn([0, this.mid, 0]); return { x: this.x + m[0], y: this.y + m[1], z: this.z + m[2], r: this.r, half: this.half, points: this.points }; }

  velocity(dx: number, dy: number, dz: number): Vec {
    return [this.vx + this.wy * dz - this.wz * dy, this.vy + this.wz * dx - this.wx * dz, this.vz + this.wx * dy - this.wy * dx];
  }

  private spun(tx: number, ty: number, tz: number): Vec {
    const [a, b, c] = this.back(tx, ty, tz), i = this.inertia;
    return this.turn([a * i[0], b * i[1], c * i[2]]);
  }

  /** How easily a push along n at an offset d moves that point: 1 / effective mass. */
  ease(dx: number, dy: number, dz: number, nx: number, ny: number, nz: number): number {
    const tx = dy * nz - dz * ny, ty = dz * nx - dx * nz, tz = dx * ny - dy * nx, [a, b, c] = this.spun(tx, ty, tz);
    return this.im + a * tx + b * ty + c * tz;
  }

  impulse(dx: number, dy: number, dz: number, jx: number, jy: number, jz: number): void {
    this.vx += jx * this.im;
    this.vy += jy * this.im;
    this.vz += jz * this.im;
    const [a, b, c] = this.spun(dy * jz - dz * jy, dz * jx - dx * jz, dx * jy - dy * jx);
    this.wx += a;
    this.wy += b;
    this.wz += c;
  }

  wake(): void { this.asleep = false; this.still = 0; }

  /** One step over level ground. `wall` says how far to move a circle out of what is solid. */
  step(dt: number, ground: number, wall: (x: number, z: number, r: number) => [number, number] | null, wind: [number, number] = [0, 0]): void {
    if (this.asleep) return;
    this.age += dt;
    const slow = Math.exp(-this.drag * dt);
    this.vx = wind[0] + (this.vx - wind[0]) * slow;
    this.vz = wind[1] + (this.vz - wind[1]) * slow;
    this.vy = (this.vy - G * dt) * slow;
    const calm = Math.exp(-0.5 * dt);
    this.wx *= calm;
    this.wy *= calm;
    this.wz *= calm;

    // Corners that press on the ground: bounce, then friction within what the weight allows.
    const on: { d: Vec; aim: number; k: number; n: number; t: [number, number] }[] = [];
    for (const f of this.feet) {
      const d = this.turn(f), deep = ground - (this.y + d[1]);
      if (deep < -0.004) continue;
      const v = this.velocity(...d)[1];
      on.push({ d, aim: Math.max(Math.min(1.5, Math.max(0, deep - 0.006) * 10), v < -1.2 ? -v * 0.22 : 0), k: this.ease(...d, 0, 1, 0), n: 0, t: [0, 0] });
    }
    for (let pass = 0; pass < (on.length ? 6 : 0); pass++)
      for (const c of on) {
        const [x, y, z] = c.d, n = Math.max(0, c.n + (c.aim - this.velocity(x, y, z)[1]) / c.k);
        this.impulse(x, y, z, 0, n - c.n, 0);
        c.n = n;
        const v = this.velocity(x, y, z), s = Math.hypot(v[0], v[2]);
        if (s < 1e-6) continue;
        const k = this.ease(x, y, z, v[0] / s, 0, v[2] / s), was = c.t, most = this.friction * n;
        let tx = was[0] - v[0] / k, tz = was[1] - v[2] / k;
        const l = Math.hypot(tx, tz);
        if (l > most) { tx *= most / l; tz *= most / l; }
        this.impulse(x, y, z, tx - was[0], 0, tz - was[1]);
        c.t = [tx, tz];
      }

    // Nothing thrown by a vehicle needs to go faster than this.
    const fast = this.speed, w = Math.hypot(this.wx, this.wy, this.wz);
    if (fast > 45) { this.vx *= 45 / fast; this.vy *= 45 / fast; this.vz *= 45 / fast; }
    if (w > 25) { this.wx *= 25 / w; this.wy *= 25 / w; this.wz *= 25 / w; }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;
    const [qx, qy, qz, qw] = this.q, h = dt / 2, { wx, wy, wz } = this;
    const q = [qx + h * (wx * qw + wy * qz - wz * qy), qy + h * (wy * qw + wz * qx - wx * qz), qz + h * (wz * qw + wx * qy - wy * qx), qw - h * (wx * qx + wy * qy + wz * qz)];
    const l = Math.hypot(...q);
    this.q = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    this.axes();

    // Houses, and whatever cannot be moved: both ends and the middle.
    const long = this.half.indexOf(Math.max(...this.half)), r = Math.min(0.55, [...this.half].sort((a, b) => a - b)[1]);
    for (const e of [0, 1, -1]) {
      const at: Vec = [0, this.mid, 0];
      at[long] += e * (this.half[long] - r);
      const d = this.turn(at), p = wall(this.x + d[0], this.z + d[2], r);
      if (!p) continue;
      const depth = Math.hypot(p[0], p[1]);
      if (depth < 1e-6) continue;
      this.x += p[0];
      this.z += p[1];
      meet(null, this, { x: this.x + d[0] - (p[0] / depth) * r, y: this.y + d[1], z: this.z + d[2] - (p[1] / depth) * r, nx: p[0] / depth, ny: 0, nz: p[1] / depth, depth: 0 }, 0.2, 0.35);
    }
    this.still = on.length && this.speed < 0.09 && Math.hypot(this.wx, this.wy, this.wz) < 0.16 ? this.still + dt : 0;
    if (this.still > 0.5 || (this.age > 25 && this.speed < 0.3)) { this.asleep = true; this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0; }
  }
}

/** Overlap of two boxes, found from points of each inside the other; `va` and `vb` are their speeds there. */
export function overlap(a: Volume, b: Volume, va: (x: number, y: number, z: number) => Vec, vb: (x: number, y: number, z: number) => Vec, sides: (axis: number, sign: number) => boolean = () => true): Touch | null {
  const res = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, depth: 0 };
  let sum = 0;
  const test = (p: Volume, q: Volume, flip: number, allowed: (axis: number, sign: number) => boolean) => {
    for (const [i, j, k] of p.points) {
      const r = p.r, x = p.x + r[0] * i + r[1] * j + r[2] * k, y = p.y + r[3] * i + r[4] * j + r[5] * k, z = p.z + r[6] * i + r[7] * j + r[8] * k;
      const dx = x - q.x, dy = y - q.y, dz = z - q.z, s = q.r, u = [s[0] * dx + s[3] * dy + s[6] * dz, s[1] * dx + s[4] * dy + s[7] * dz, s[2] * dx + s[5] * dy + s[8] * dz];
      if (Math.abs(u[0]) >= q.half[0] || Math.abs(u[1]) >= q.half[1] || Math.abs(u[2]) >= q.half[2]) continue;
      // Came in through the face it would have crossed last.
      const A = va(x, y, z), B = vb(x, y, z), v = [A[0] - B[0], A[1] - B[1], A[2] - B[2]];
      let best = Infinity, n: Vec = [0, 0, 0], deep = 0;
      for (const axis of [0, 1, 2]) for (const sign of [-1, 1]) {
        if (!allowed(axis, sign)) continue;
        const o: Vec = [s[axis] * sign, s[axis + 3] * sign, s[axis + 6] * sign], d = q.half[axis] - u[axis] * sign;
        const t = d / Math.max(0.3, (v[0] * o[0] + v[1] * o[1] + v[2] * o[2]) * flip);
        if (t < best) { best = t; n = o; deep = d; }
      }
      if (best === Infinity) continue;
      const w = deep + 0.01;
      sum += w;
      res.x += x * w; res.y += y * w; res.z += z * w;
      res.nx += n[0] * flip * w; res.ny += n[1] * flip * w; res.nz += n[2] * flip * w;
      res.depth = Math.max(res.depth, deep);
    }
  };
  test(b, a, 1, sides);
  test(a, b, -1, () => true);
  if (!sum) return null;
  const l = Math.hypot(res.nx, res.ny, res.nz);
  if (l < 1e-6) return null;
  return { x: res.x / sum, y: res.y / sum, z: res.z / sum, nx: res.nx / l, ny: res.ny / l, nz: res.nz / l, depth: res.depth };
}

/** Speed at a point of a vehicle, which only moves over the ground. */
export const glide = (a: Solid, x: number, z: number): Vec => [a.vx - a.spin * (z - a.z), 0, a.vz + a.spin * (x - a.x)];

/**
 * Bounce and friction between a body and a vehicle, another body, or something fixed (null).
 * Returns the impulse, kg·m/s, and the speed of the impact.
 */
export function meet(a: Solid | Body | null, b: Body, c: Touch, bounce: number, friction: number): { impulse: number; speed: number } {
  const bx = c.x - b.x, by = c.y - b.y, bz = c.z - b.z;
  const speedOf = (): Vec => (a instanceof Body ? a.velocity(c.x - a.x, c.y - a.y, c.z - a.z) : a ? glide(a, c.x, c.z) : [0, 0, 0]);
  const easeOf = (x: number, y: number, z: number): number => {
    if (a instanceof Body) return a.ease(c.x - a.x, c.y - a.y, c.z - a.z, x, y, z);
    if (!a) return 0;
    const t = (c.x - a.x) * z - (c.z - a.z) * x;
    return a.im * (x * x + z * z) + t * t * a.ii;
  };
  const give = (jx: number, jy: number, jz: number) => {
    b.impulse(bx, by, bz, jx, jy, jz);
    if (a instanceof Body) a.impulse(c.x - a.x, c.y - a.y, c.z - a.z, -jx, -jy, -jz);
    else if (a) { a.vx -= jx * a.im; a.vz -= jz * a.im; a.spin -= ((c.x - a.x) * jz - (c.z - a.z) * jx) * a.ii; }
  };
  const u = speedOf(), w = b.velocity(bx, by, bz), v: Vec = [w[0] - u[0], w[1] - u[1], w[2] - u[2]], vn = v[0] * c.nx + v[1] * c.ny + v[2] * c.nz;
  let impulse = 0;
  if (vn < 0) {
    impulse = (-(1 + (vn < -1 ? bounce : 0)) * vn) / (easeOf(c.nx, c.ny, c.nz) + b.ease(bx, by, bz, c.nx, c.ny, c.nz));
    const t: Vec = [v[0] - vn * c.nx, v[1] - vn * c.ny, v[2] - vn * c.nz], s = Math.hypot(...t);
    let j = 0;
    if (s > 1e-5) j = -Math.min(friction * impulse, s / (easeOf(t[0] / s, t[1] / s, t[2] / s) + b.ease(bx, by, bz, t[0] / s, t[1] / s, t[2] / s))) / s;
    give(c.nx * impulse + t[0] * j, c.ny * impulse + t[1] * j, c.nz * impulse + t[2] * j);
  }
  if (c.depth > 0) {
    const im = a?.im ?? 0, all = im + b.im, d = Math.min(c.depth, 0.12);
    b.x += c.nx * d * (b.im / all);
    b.y += c.ny * d * (b.im / all);
    b.z += c.nz * d * (b.im / all);
    if (a) { a.x -= c.nx * d * (im / all); a.z -= c.nz * d * (im / all); }
  }
  return { impulse, speed: Math.max(0, -vn) };
}
