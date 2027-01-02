import { BIKE_LANE, laneCount, type Road } from '../map/roads';
import { along, type Edge } from './graph';

/** Lanes that the traffic has in one direction: the left one may belong to the bicycles. */
const mineOf = (r: Road) => (r.oneway === 0 ? Math.floor(laneCount(r) / 2) : Math.max(1, laneCount(r) - (r.bike && !r.bikeBoth ? 1 : 0)));
const small = (r: Road) => r.cls === 'residential' || r.cls === 'living_street';

/** Distance from the axis of the street, to the right of travel. */
export function laneOffset(e: Edge, bus: boolean, pick: number): number {
  const { width: w, oneway } = e.road;
  if (e.busway && oneway) return 0;
  if (small(e.road)) {
    if (oneway === 0) return w / 4;
    // Cycle lane on the left, parked cars on the right: the middle of what is left.
    if (e.road.bike) return (BIKE_LANE - 2.1) / 2;
    // Cars are parked on one side only where the street is under 9 m.
    return w >= 7 && w < 9 ? (e.reversed ? 0.95 : -0.95) : 0;
  }
  const step = w / laneCount(e.road), mine = mineOf(e.road);
  const k = bus ? 0 : Math.min(mine - 1, Math.floor(pick * mine));
  return w / 2 - step * (k + 0.5) - (k === 0 ? 0.1 : 0);
}

/** Lanes that go the same way as the street is travelled, from the right-hand kerb. */
export function lanesOf(e: Edge): readonly number[] {
  let lanes = known.get(e);
  if (!lanes) {
    const mine = small(e.road) || (e.busway && e.road.oneway) ? 1 : mineOf(e.road), all = Array.from({ length: mine }, (_, k) => laneOffset(e, false, (k + 0.5) / mine));
    known.set(e, (lanes = e.lost ? all.filter((l, k) => !k || l - 1 > e.lost - e.road.width / 2) : all));
  }
  return lanes;
}
const known = new WeakMap<Edge, readonly number[]>();

/** Number of the lane closest to an offset, from the right-hand kerb. */
export const laneAt = (lanes: readonly number[], offset: number): number => lanes.reduce((b, l, k) => (Math.abs(l - offset) < Math.abs(lanes[b] - offset) ? k : b), 0);

/** How far to the left and right of the axis a body of this width may go without leaving its side of the street. */
export function room(e: Edge, width: number): [number, number] {
  const w = e.road.width / 2 - width / 2 - 0.25, bikes = e.road.bike ? (e.road.bikeBoth ? BIKE_LANE : e.road.width / laneCount(e.road)) : 0;
  return [-w + Math.max(bikes, e.lost), w];
}

/** -1 left, 0 straight on, 1 right. */
export type Side = -1 | 0 | 1;
const bend = (a: Edge, b: Edge) => { const t = along(b.pts, 0, 0).angle - along(a.pts, a.length, 0).angle; return Math.atan2(Math.sin(t), Math.cos(t)); };
export const sideOf = (a: Edge, b: Edge): Side => { const t = bend(a, b); return t > 0.6 ? 1 : t < -0.6 ? -1 : 0; };

/** How the lanes of a street go on in another one. */
export interface Flow {
  /** Number of the lane where each one leads. */
  to: number[];
  /** Where several lanes lead to the same one, or not there at all: the lane to be in. */
  over: number[];
  /** Lanes that lead there. */
  from: number[];
  /** Lanes that may be taken in the next street. */
  into: number[];
}

/** Shares `n` lanes between branches, from the right, as they are wide. */
function share(n: number, branches: number[], k: number): [number, number] {
  const all = branches.reduce((s, b) => s + b, 0);
  if (n < branches.length) return [0, n];
  const cut = (i: number) => Math.min(n - branches.length + i, Math.max(i, Math.round((branches.slice(0, i).reduce((s, b) => s + b, 0) * n) / all)));
  return [cut(k), cut(k + 1)];
}

/**
 * Which lane leads where, straight on. Where a street forks each branch has its lanes, where two
 * meet too, so that nobody cuts across anybody; where there are fewer lanes after than before,
 * those in between go on and the others merge.
 */
export class Lanes {
  private known = new Map<Edge, Map<Edge, Flow>>();
  private open = new Map<Edge, number[]>();

  constructor(private nodes: readonly { out: Edge[] }[]) {}

  /** Lanes of a short street that do not end at the end of it. */
  private lasting(e: Edge): number[] {
    const old = this.open.get(e), all = lanesOf(e).map((_, k) => k);
    if (old) return old;
    this.open.set(e, all);
    if (e.length > 90 || all.length < 2) return all;
    const on = this.nodes[e.to].out.filter((o) => o.drivable && o !== e.twin && !sideOf(e, o)).map((o) => this.flow(e, o));
    const good = on.length ? all.filter((k) => on.some((f) => f.over[k] === k)) : all;
    if (good.length) this.open.set(e, good);
    return this.open.get(e)!;
  }

  /** Lanes to enter a street by, when one turns into it. */
  enter(e: Edge): number[] {
    return this.lasting(e);
  }

  flow(a: Edge, b: Edge): Flow {
    let m = this.known.get(a);
    if (!m) this.known.set(a, (m = new Map()));
    const old = m.get(b);
    if (old) return old;
    const from = lanesOf(a), next = lanesOf(b), { out } = this.nodes[a.to], right = (x: [Edge, number], y: [Edge, number]) => y[1] - x[1];
    const outs = out.filter((o) => o.drivable && o !== a.twin && !sideOf(a, o)).map((o): [Edge, number] => [o, bend(a, o)]).sort(right).map(([o]) => o);
    // Who comes from the right turns right to join it.
    const ins = out.map((o) => o.twin).filter((i) => (i.drivable || i.busway) && i !== b.twin && !sideOf(i, b)).map((i): [Edge, number] => [i, bend(i, b)]).sort(right).map(([i]) => i);
    const size = (l: Edge[]) => l.map((e) => lanesOf(e).length);
    const [f0, f1] = outs.includes(b) ? share(from.length, size(outs), outs.indexOf(b)) : [0, from.length], last = this.lasting(b);
    const mine = from.map((_, k) => k).slice(f0, f1), into = ins.includes(a) ? last.slice(...share(last.length, size(ins), ins.indexOf(a))) : last;
    const o = along(b.pts, 0, 0), s = Math.sin(o.angle), c = Math.cos(o.angle), off = from.map((l) => { const p = along(a.pts, a.length, l); return -(p.x - o.x) * s + (p.z - o.z) * c; });
    const gap = (k: number, t: number) => Math.abs(off[k] - next[t]), to: number[] = [], over: number[] = [];
    if (mine.length <= into.length) {
      let best = 0, least = Infinity;
      for (let n = 0; n <= into.length - mine.length; n++) { const sum = mine.reduce((q, k, i) => q + gap(k, into[i + n]), 0); if (sum < least - 0.01) { least = sum; best = n; } }
      mine.forEach((k, i) => { to[k] = into[i + best]; over[k] = k; });
    } else {
      for (const k of mine) to[k] = into.reduce((q, t) => (gap(k, t) < gap(k, q) ? t : q), into[0]);
      for (const k of mine) over[k] = mine.filter((i) => to[i] === to[k]).reduce((q, i) => (gap(i, to[k]) < gap(q, to[k]) ? i : q));
    }
    from.forEach((_, k) => { if (k < f0 || k >= f1) { const q = k < f0 ? f0 : f1 - 1; over[k] = over[q]; to[k] = to[q]; } });
    const flow = { to, over, from: mine, into };
    m.set(b, flow);
    return flow;
  }
}

/** The way from a lane to another through a crossing. */
export interface Turn {
  side: Side;
  /** Where it leaves the first street, and where it enters the second, m. */
  out: number;
  in: number;
  pts: number[];
  length: number;
  /** Speed that it allows, m/s. */
  speed: number;
}

/** Draws the curve that a driver follows between two lanes. `size` is the length of the vehicle. */
export function turnBetween(a: Edge, la: number, b: Edge, lb: number, size: number): Turn {
  const end = along(a.pts, a.length, la), start = along(b.pts, 0, lb), side = sideOf(a, b);
  const ax = Math.cos(end.angle), az = Math.sin(end.angle), bx = Math.cos(start.angle), bz = Math.sin(start.angle), cross = ax * bz - az * bx;
  let out = a.length, into = 0;
  if (side && Math.abs(cross) > 0.3) {
    // Both lanes meet at a point: the curve begins and ends at the same distance from it.
    const dx = start.x - end.x, dz = start.z - end.z, u = (dx * bz - dz * bx) / cross, v = (dx * az - dz * ax) / cross;
    const r = (side > 0 ? 5.2 : 7.5) + Math.max(0, size - 5) * 0.55;
    out = a.length + u - r;
    into = v + r;
  } else {
    // Straight on: lanes of different widths join over the whole crossing.
    const r = Math.max(4, Math.min(14, Math.abs(la - lb) * 3 + 4));
    out = a.length - r;
    into = r;
  }
  out = Math.min(a.length, Math.max(a.length * (a.inner ? 0.05 : 0.35), out));
  into = Math.max(0, Math.min(b.length * (b.inner ? 0.95 : 0.6), into));
  const p = along(a.pts, out, la), q = along(b.pts, into, lb), pts = [p.x, p.z], far = Math.hypot(q.x - p.x, q.z - p.z);
  const px = Math.cos(p.angle), pz = Math.sin(p.angle), qx = Math.cos(q.angle), qz = Math.sin(q.angle), c = px * qz - pz * qx;
  let m = far * 0.36, n = m;
  if (Math.abs(c) > 0.35) {
    const u = ((q.x - p.x) * qz - (q.z - p.z) * qx) / c, v = ((q.x - p.x) * pz - (q.z - p.z) * px) / c;
    if (u > 0.3 && v < -0.3) { m = u * 0.6; n = -v * 0.6; }
  }
  let length = 0, sharp = 0, last = p.angle;
  const steps = Math.max(6, Math.ceil(far / 1.2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, s = 1 - t, k0 = s * s * s, k1 = 3 * s * s * t, k2 = 3 * s * t * t, k3 = t * t * t;
    const x = k0 * p.x + k1 * (p.x + px * m) + k2 * (q.x - qx * n) + k3 * q.x, z = k0 * p.z + k1 * (p.z + pz * m) + k2 * (q.z - qz * n) + k3 * q.z;
    const h = pts.length, l = Math.hypot(x - pts[h - 2], z - pts[h - 1]), d = Math.atan2(z - pts[h - 1], x - pts[h - 2]);
    if (l > 1e-3) { sharp = Math.max(sharp, Math.abs(Math.atan2(Math.sin(d - last), Math.cos(d - last))) / l); last = d; }
    length += l;
    pts.push(x, z);
  }
  return { side, out, in: into, pts, length, speed: Math.min(15, Math.max(2.6, Math.sqrt(2.5 / Math.max(sharp, 1e-3)))) };
}
