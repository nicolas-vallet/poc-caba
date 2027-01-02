import type { RoadTuple } from './types';

export interface Road {
  cls: string;
  name: string;
  width: number;
  oneway: -1 | 0 | 1;
  pts: number[];
  length: number;
  /** Protected cycle lane, on the left of traffic: see bikeSide. */
  bike: boolean;
  /** False when it goes one way only, with the traffic: on the avenues. */
  bikeBoth: boolean;
}

/** Width of a two-way cycle lane with its separator, m. */
export const BIKE_LANE = 2.4;
/** Lanes of an avenue, both directions and the cycle lane included. */
export const laneCount = (r: Road): number => Math.max(r.oneway === 0 ? 2 : 1, Math.round(r.width / 3.3));
/** Width of the cycle lane of a street with its separator, m: on an avenue it takes the whole left lane. */
export const bikeWidth = (r: Road): number => (r.bikeBoth ? BIKE_LANE : r.width / laneCount(r));

/** Side of the cycle lane: 1 to the right of the line's own direction, -1 to its left, 0 without one. */
export const bikeSide = (r: Road): -1 | 0 | 1 => (r.bike ? (r.oneway === -1 ? 1 : -1) : 0);

export interface RoadHit {
  road: Road;
  distance: number;
  x: number;
  z: number;
  /** Direction of the street, atan2(dz, dx). */
  angle: number;
}

const CELL = 60;

/** All streets of the area, with a grid to find the nearest one. */
export class RoadNetwork {
  readonly roads: Road[];
  private grid = new Map<string, number[]>();

  constructor(tuples: RoadTuple[]) {
    this.roads = tuples.map(([cls, name, width, oneway, pts, bike]) => {
      let length = 0;
      for (let i = 2; i < pts.length; i += 2) length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      return { cls, name, width, oneway, pts, length, bike: !!bike, bikeBoth: bike !== 2 };
    });
    this.roads.forEach((r, i) => {
      for (let k = 2; k < r.pts.length; k += 2) {
        const [x0, x1] = [r.pts[k - 2], r.pts[k]].sort((a, b) => a - b);
        const [z0, z1] = [r.pts[k - 1], r.pts[k + 1]].sort((a, b) => a - b);
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
          for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
            const key = `${cx},${cz}`;
            const list = this.grid.get(key) ?? [];
            if (!list.length) this.grid.set(key, list);
            list.push(i, k);
          }
      }
    });
  }

  nearest(x: number, z: number, accept: (r: Road) => boolean = () => true): RoadHit | null {
    let best: RoadHit | null = null;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.grid.get(`${cx + dx},${cz + dz}`);
        for (let n = 0; list && n < list.length; n += 2) {
          const road = this.roads[list[n]], k = list[n + 1];
          if (!accept(road)) continue;
          const ax = road.pts[k - 2], az = road.pts[k - 1];
          const ux = road.pts[k] - ax, uz = road.pts[k + 1] - az;
          const t = Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1)));
          const px = ax + ux * t, pz = az + uz * t;
          const distance = Math.hypot(x - px, z - pz);
          if (!best || distance < best.distance) best = { road, distance, x: px, z: pz, angle: Math.atan2(uz, ux) };
        }
      }
    return best;
  }

  /** "Avenida Medrano y Avenida Rivadavia" near a corner, otherwise just the street. */
  address(x: number, z: number): string {
    const a = this.nearest(x, z, (r) => r.name !== '');
    if (!a) return '';
    const b = this.nearest(x, z, (r) => r.name !== '' && r.name !== a.road.name);
    return b && b.distance < 28 ? `${a.road.name} y ${b.road.name}` : a.road.name;
  }
}

/** Calls fn(x, z, angle, s) every `step` metres along a line, clear of both ends. */
export function walkLine(
  pts: number[], length: number, from: number, step: number, clear: number,
  fn: (x: number, z: number, angle: number, s: number) => void,
): void {
  let at = 0, next = from;
  for (let i = 2; i < pts.length; i += 2) {
    const ux = pts[i] - pts[i - 2], uz = pts[i + 1] - pts[i - 1];
    const l = Math.hypot(ux, uz);
    while (next <= at + l && next <= length - clear) {
      const t = (next - at) / l;
      fn(pts[i - 2] + ux * t, pts[i - 1] + uz * t, Math.atan2(uz, ux), next);
      next += step;
    }
    at += l;
  }
}
