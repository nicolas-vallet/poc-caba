const EARTH = 6378137;
const RAD = Math.PI / 180;

export function toWorld(origin: [number, number], lon: number, lat: number): [number, number] {
  return [
    (lon - origin[0]) * RAD * EARTH * Math.cos(origin[1] * RAD),
    -(lat - origin[1]) * RAD * EARTH,
  ];
}

export function toLonLat(origin: [number, number], x: number, z: number): [number, number] {
  return [
    origin[0] + x / (RAD * EARTH * Math.cos(origin[1] * RAD)),
    origin[1] - z / (RAD * EARTH),
  ];
}

/** Even-odd test on a flat ring [x0, z0, x1, z1, …]. */
export function inRing(ring: ArrayLike<number>, x: number, z: number): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const zi = ring[i + 1], zj = ring[j + 1];
    if (zi > z !== zj > z && x < ((ring[j] - ring[i]) * (z - zi)) / (zj - zi) + ring[i]) inside = !inside;
  }
  return inside;
}

export function inPoly(poly: ArrayLike<number>[], x: number, z: number): boolean {
  if (!poly.length || !inRing(poly[0], x, z)) return false;
  for (let i = 1; i < poly.length; i++) if (inRing(poly[i], x, z)) return false;
  return true;
}

/** Deterministic number in [0, 1) from two integers. */
export function hash2(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
