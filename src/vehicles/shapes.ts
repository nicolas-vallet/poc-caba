import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type P3 = [number, number, number];
export type Surf = [roughness: number, metalness: number, emit: number];
export const LACQUER: Surf = [0.38, 0.25, 0], SHINY: Surf = [0.05, 0.1, 0], PLASTIC: Surf = [0.6, 0, 0], STEEL: Surf = [0.28, 0.9, 0], TYRE: Surf = [0.88, 0, 0], CLOTH: Surf = [0.95, 0, 0];
export const GLASS = 0x0a0d10, RUBBER = 0x0c0c0d, CHROME = 0xb9bdc0, LAMP = 0xe9ecec, TAIL = 0x6d0808, BLACK = 0x101113;

/** Gives a geometry one colour and one finish. */
export function finish(g: THREE.BufferGeometry, hex: number, surf: Surf = PLASTIC): THREE.BufferGeometry {
  const r = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex), n = r.attributes.position.count;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c.toArray(a, i * 3); b.set(surf, i * 3); }
  r.setAttribute('color', new THREE.BufferAttribute(a, 3));
  r.setAttribute('aSurf', new THREE.BufferAttribute(b, 3));
  r.deleteAttribute('uv');
  return r;
}

/** While `on` is true, shapes are built with few faces, for vehicles seen from afar. */
export const coarse = { on: false };
export const sides = (n: number) => (coarse.on ? Math.max(5, Math.round(n / 2.8)) : n);

export const box = (x: number, y: number, z: number, l: number, h: number, w: number, hex: number, surf?: Surf) =>
  finish(new THREE.BoxGeometry(l, h, w).translate(x, y, z), hex, surf);
export const round = (x: number, y: number, z: number, l: number, h: number, w: number, r: number, hex: number, surf?: Surf) =>
  finish((coarse.on ? new THREE.BoxGeometry(l, h, w) : new RoundedBoxGeometry(l, h, w, 3, r)).translate(x, y, z), hex, surf);
/** A box whose faces are cut small enough to crumple. */
export function panel(x: number, y: number, z: number, l: number, h: number, w: number, hex: number, surf?: Surf): THREE.BufferGeometry {
  const n = (v: number) => (coarse.on ? 1 : Math.max(1, Math.round(v / 0.32)));
  return finish(new THREE.BoxGeometry(l, h, w, n(l), n(h), n(w)).translate(x, y, z), hex, surf);
}

export function tube(a: P3, b: P3, r: number, hex: number, surf?: Surf, r2 = r): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), sides(8));
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return finish(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex, surf);
}

export const disc = (x: number, y: number, z: number, r: number, w: number, hex: number, surf?: Surf, n = 20) =>
  finish(new THREE.CylinderGeometry(r, r, w, sides(n)).rotateX(Math.PI / 2).translate(x, y, z), hex, surf);
export const ring = (x: number, y: number, z: number, r: number, t: number, hex: number, surf?: Surf, arc = Math.PI * 2) =>
  finish(new THREE.TorusGeometry(r, t, sides(7), sides(30), arc).translate(x, y, z), hex, surf);

export type Line = [number, number][];
/** Smooth reading of a broken line [x, value]. */
function read(line: Line, x: number): number {
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++)
    if (x <= line[i][0]) {
      const t = (x - line[i - 1][0]) / (line[i][0] - line[i - 1][0]);
      return line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t;
    }
  return line[line.length - 1][1];
}

export interface Shell {
  top: Line;
  bottom: Line;
  /** Half width. */
  half: Line;
  /** 2 is an ellipse, 10 nearly a box. */
  power: number;
  /** Same for the lower half; the flanks of a car go down almost straight. */
  low?: number;
  /** Rounding of both ends. */
  bevel?: number;
  /** How much narrower the top is. */
  taper?: number;
  /** Folded line along the flank. */
  crease?: number;
  /** Round openings for the wheels: centre x, centre y, radius. */
  arches?: P3[];
  /** The openings for the wheels go this deep only, not from one side to the other. */
  deep?: number;
  /** No roof between these two x, except this close to the sides. */
  open?: [x0: number, x1: number, rim: number];
  /** Number of sections and of points on each. */
  cuts?: [number, number];
}

const soft = (l: Line, x: number) => (read(l, x - 0.07) + 2 * read(l, x) + read(l, x + 0.07)) / 4;

/** Limits of a shell at x: floor, ceiling, half width. */
function section(s: Shell, x: number): [number, number, number] {
  let b = soft(s.bottom, x);
  const t = soft(s.top, x);
  for (const [cx, cy, r] of s.arches ?? []) if (Math.abs(x - cx) < r) b = Math.max(b, cy + Math.sqrt(r * r - (x - cx) ** 2));
  return [b, Math.max(t, b + 0.01), soft(s.half, x)];
}
/** Width of a section at the height y (0 … 1), before rounding. */
const flank = (s: Shell, y: number) => 1 - (s.taper ?? 0) * y * y - 0.05 * (1 - y) ** 3 * (s.crease ? 1 : 0) + (s.crease ?? 0) * Math.exp(-(((y - 0.72) / 0.1) ** 2));

/** Where the flank is at (x, y): to lay lines, handles and trims on it. */
export function skin(s: Shell, x: number, y: number): number {
  const [b, t, w] = section(s, x), q = Math.min(1, Math.max(0, (y - b) / (t - b)));
  const e = q < 0.5 ? s.low ?? s.power : s.power;
  return w * flank(s, q) * Math.max(0, 1 - Math.abs(2 * q - 1) ** e) ** (1 / e);
}

/** Skin stretched over rounded cross-sections: the way a car body is drawn. */
export function loft(s: Shell, hex: number, surf: Surf): THREE.BufferGeometry {
  const [N0, M0] = s.cuts ?? [34, 32], N = sides(N0), M = sides(M0), bev = s.bevel ?? 0, x0 = s.top[0][0] + bev, x1 = s.top[s.top.length - 1][0] - bev;
  const xs: number[] = [];
  for (let i = 0; i <= N; i++) { const u = i / N; xs.push(x0 + (x1 - x0) * (0.55 * (0.5 - 0.5 * Math.cos(Math.PI * u)) + 0.45 * u)); }
  for (const [cx, , r] of s.arches ?? []) {
    const k = sides(14);
    for (let i = 0; i <= k; i++) xs.push(cx - r * 0.9995 * Math.cos((Math.PI * i) / k));
    xs.push(cx - r - 0.004, cx + r + 0.004);
  }
  xs.sort((a, b) => a - b);
  const list = xs.filter((x, i) => !i || x - xs[i - 1] > 0.0015);
  // Points at even distances around the section, so that flat sides have some too.
  const mid = section({ ...s, arches: [] }, (x0 + x1) / 2), hh = (mid[1] - mid[0]) / 2, around: [number, number][] = [];
  {
    const fine: [number, number, number][] = [];
    let len = 0;
    for (let i = 0; i <= 720; i++) {
      const a = (i / 720) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
      const e = q < 0 ? s.low ?? s.power : s.power, y = Math.sign(q) * Math.abs(q) ** (2 / e), z = Math.sign(c) * Math.abs(c) ** (2 / e);
      if (i) len += Math.hypot((y - fine[i - 1][0]) * hh, (z - fine[i - 1][1]) * mid[2]);
      fine.push([y, z, len]);
    }
    for (let k = 0, i = 0; k < M; k++) {
      const want = (len * (k + 0.5)) / M;
      while (fine[i][2] < want) i++;
      around.push([fine[i][0] * 0.5 + 0.5, fine[i][1]]);
    }
  }
  const pos: number[] = [], idx: number[] = [];
  list.forEach((x, i) => {
    const [b, t, w] = section(s, x);
    for (const [y, z] of around) pos.push(x, b + y * (t - b), z * w * flank(s, y));
    if (!i) return;
    for (let k = 0; k < M; k++) {
      const p = (i - 1) * M + k, q = (i - 1) * M + ((k + 1) % M), l = (k + 1) % M;
      if (s.deep && around[k][0] < 0.1 && around[l][0] < 0.1 && Math.max(Math.abs(around[k][1]), Math.abs(around[l][1])) * w < w - s.deep && s.arches?.some(([cx, , r]) => Math.abs((x + list[i - 1]) / 2 - cx) < r)) continue;
      if (s.open && x > s.open[0] && list[i - 1] < s.open[1] && around[k][0] > 0.9 && around[(k + 1) % M][0] > 0.9 && Math.max(Math.abs(around[k][1]), Math.abs(around[(k + 1) % M][1])) * w < w - s.open[2]) continue;
      idx.push(p, p + M, q, q, p + M, q + M);
    }
  });
  for (const end of [0, list.length - 1]) {
    let y = 0, last = end * M;
    for (let k = 0; k < M; k++) y += pos[(end * M + k) * 3 + 1] / M;
    const join = (p: number, q: number) => {
      for (let k = 0; k < M; k++) {
        const o = (k + 1) % M;
        if (end) idx.push(p + k, q + k, p + o, p + o, q + k, q + o); else idx.push(p + k, p + o, q + k, p + o, q + o, q + k);
      }
    };
    const turns = bev ? (coarse.on ? 1 : 4) : 0;
    for (let n = 1; n <= turns; n++) {
      const t = (n / turns) * (Math.PI / 2), out = bev * Math.sin(t), cut = bev * (1 - Math.cos(t)), from = pos.length / 3;
      for (let k = 0; k < M; k++) {
        const o = (end * M + k) * 3, py = pos[o + 1] - y, pz = pos[o + 2], l = Math.hypot(py, pz) || 1, m = Math.max(0, 1 - cut / l);
        pos.push(list[end] + (end ? out : -out), y + py * m, pz * m);
      }
      join(last, from);
      last = from;
    }
    // The flat face has its own points, so that its edge stays crisp.
    const from = pos.length / 3;
    for (let k = 0; k < M; k++) pos.push(pos[(last + k) * 3], pos[(last + k) * 3 + 1], pos[(last + k) * 3 + 2]);
    const c = pos.length / 3;
    pos.push(pos[from * 3], y, 0);
    for (let k = 0; k < M; k++) { const p = from + k, q = from + ((k + 1) % M); if (end) idx.push(c, q, p); else idx.push(c, p, q); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return finish(g, hex, surf);
}

/** Thin dark line laid on both flanks of a shell: the gap around a door. */
export function seam(s: Shell, path: [number, number][], r = 0.005, hex = 0x060607): THREE.BufferGeometry[] {
  const res: THREE.BufferGeometry[] = [];
  if (coarse.on) return res;
  for (const side of [-1, 1])
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1], [bx, by] = path[i], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 0.16));
      for (let k = 0; k < n; k++) {
        const at = (t: number): P3 => { const x = ax + (bx - ax) * t, y = ay + (by - ay) * t; return [x, y, side * (skin(s, x, y) - 0.001)]; };
        res.push(tube(at(k / n), at((k + 1) / n), r, hex, TYRE));
      }
    }
  return res;
}

/** A sheet through a grid of points, seen from both sides of its edge but facing out. */
function sheet(rows: P3[][], out: P3, hex: number, surf: Surf): THREE.BufferGeometry {
  const pos = rows.flat(2), idx: number[] = [], n = rows[0].length;
  for (let i = 1; i < rows.length; i++) for (let k = 1; k < n; k++) { const a = (i - 1) * n + k - 1, b = i * n + k - 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = g.attributes.normal, k = Math.floor(m.count / 2);
  if (m.getX(k) * out[0] + m.getY(k) * out[1] + m.getZ(k) * out[2] < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return finish(g, hex, surf);
}

/** Part of a flank, laid just over the shell: x limits given for each height. side is -1 or 1. */
export function strip(s: Shell, side: number, y0: number, y1: number, at: (y: number) => [number, number], off: number, hex: number, surf: Surf): THREE.BufferGeometry {
  const rows: P3[][] = [], n = coarse.on ? 3 : 10, len = Math.abs(at(y0)[1] - at(y0)[0]), m = coarse.on ? 2 : Math.max(3, Math.ceil(len / 0.12));
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n, [a, b] = at(y);
    rows.push(Array.from({ length: m + 1 }, (_, k): P3 => { const x = a + ((b - a) * k) / m; return [x, y, side * (skin(s, x, y) + off)]; }));
  }
  return sheet(rows, [0, 0, side], hex, surf);
}

/**
 * Something that wraps around a corner of the body, such as a lamp: from `back` metres along the
 * flank to `inner` metres from the middle of the end face. end: 1 front, -1 rear.
 */
export function corner(s: Shell, end: number, side: number, back: number, inner: number, y: (t: number) => [number, number], off: number, hex: number, surf: Surf): THREE.BufferGeometry {
  const line = end > 0 ? s.top[s.top.length - 1][0] : s.top[0][0], bev = s.bevel ?? 0, x1 = line - end * bev, mid = (y(0.5)[0] + y(0.5)[1]) / 2, edge = skin(s, x1, mid) - bev;
  const a = Math.max(0.001, back - bev), c = Math.max(0.001, edge - inner), turn = (bev * Math.PI) / 2, total = a + turn + c, n = coarse.on ? 6 : 26, m = coarse.on ? 1 : 5, rows: P3[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, l = t * total, [lo, hi] = y(t);
    rows.push(Array.from({ length: m + 1 }, (_, k): P3 => {
      const h = lo + ((hi - lo) * k) / m;
      if (l < a) { const x = x1 - end * (a - l); return [x, h, side * (skin(s, x, h) + off)]; }
      const z0 = skin(s, x1, h) - bev;
      if (l < a + turn) { const q = (l - a) / (bev || 1); return [x1 + end * (bev + off) * Math.sin(q), h, side * (z0 + (bev + off) * Math.cos(q))]; }
      const k2 = (l - a - turn) / c;
      return [line + end * off, h, side * (z0 + (inner - z0) * k2)];
    }));
  }
  return sheet(rows, [end, 0, side], hex, surf);
}

const STROKES: Record<string, [number, number, number, number][]> = {
  T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]], A: [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.2, 0.35, 0.8, 0.35]], X: [[0, 0, 1, 1], [0, 1, 1, 0]], I: [[0.5, 0, 0.5, 1]],
};
/** TAXI in relief on a face perpendicular to x (dir ±1). */
export function taxi(x: number, y: number, z: number, h: number, dir: number, hex: number): THREE.BufferGeometry[] {
  if (coarse.on) return [];
  return [...'TAXI'].flatMap((c, i) => STROKES[c].map(([a, b, d, e]) => {
    const at = (u: number, v: number): P3 => [x, y + (v - 0.5) * h, z + dir * ((i - 1.5) * h * 0.95 + (u - 0.5) * h * 0.62)];
    return tube(at(a, b), at(d, e), h * 0.085, hex, PLASTIC);
  }));
}
