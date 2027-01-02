import * as THREE from 'three';
import type { Poly } from '../map/types';

/** The mesh that came out of a builder, for those who change a part of it later. */
export interface Slot { geometry: THREE.BufferGeometry | null; material: THREE.Material | null }

/** How a part moves: turns around an axis through `at`, in the frame of its model. */
export interface Motion {
  at: [number, number, number];
  axis: [number, number, number];
  /** Largest angle of a swing, rad. None: it keeps turning. */
  swing?: number;
  /** rad/s. */
  speed: number;
  phase?: number;
  /** 0 moves by itself … 1 moves with the wind. */
  wind?: number;
  /** Rises and falls by as much, m. */
  bob?: number;
}

/** Collects coloured triangles and turns them into one BufferGeometry. */
export class MeshBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly wall: number[] = [];
  readonly seed: number[] = [];
  readonly surf: number[] = [];
  /** Pivot (3), axis and bob (4), then swing, speed, phase and wind (4). See materials.moving. */
  readonly pivot: number[] = [];
  readonly axis: number[] = [];
  readonly move: number[] = [];
  readonly slot: Slot = { geometry: null, material: null };
  private s: [number, number, number] = [0.85, 0, 0];
  private c = new THREE.Color();

  get empty(): boolean { return this.pos.length === 0; }
  /** Number of vertices so far. */
  get size(): number { return this.pos.length / 3; }
  /** What has been added since there were `from` vertices. */
  since(from: number): { slot: Slot; from: number; count: number } { return { slot: this.slot, from, count: this.size - from }; }

  /** Everything since there were `from` vertices moves like this. */
  motion(from: number, m: Motion): void {
    for (let i = from; i < this.size; i++) {
      this.pivot.push(...m.at);
      this.axis.push(...m.axis, m.bob ?? 0);
      this.move.push(m.swing ?? 0, m.speed, m.phase ?? 0, m.wind ?? 0);
    }
  }

  /** Roughness, metalness and EMIT code of what is added next. */
  mat(roughness = 0.85, metalness = 0, emit = 0): this {
    this.s = [roughness, metalness, emit];
    return this;
  }

  /** Flat face through four points, seen from the side where they turn anticlockwise. */
  quad(p: [number, number, number][], hex: number): void {
    const [a, b, c] = p.map((v) => new THREE.Vector3(...v));
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[i]);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(0, 0);
    }
    this.color(hex, 6);
  }

  /** Colour and surface of the last n points pushed by hand. */
  tint(hex: number, n: number): void { this.color(hex, n); }

  private color(hex: number, n: number): void {
    this.c.setHex(hex);
    for (let i = 0; i < n; i++) { this.col.push(this.c.r, this.c.g, this.c.b); this.surf.push(...this.s); }
  }

  /** Flat polygon in tile centimetres, at height y, facing up. */
  flat(poly: Poly, y: number, hex: number, uvScale = 1): void {
    const rings = poly.map((r) => {
      const v: THREE.Vector2[] = [];
      for (let i = 0; i < r.length; i += 2) v.push(new THREE.Vector2(r[i] / 100, r[i + 1] / 100));
      return v;
    });
    const all = rings.flat();
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
      const A = all[a], B = all[b], C = all[c];
      const up = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y) > 0;
      for (const p of up ? [A, B, C] : [A, C, B]) {
        this.pos.push(p.x, y, p.y);
        this.nor.push(0, 1, 0);
        this.uv.push(p.x / uvScale, p.y / uvScale);
      }
      this.color(hex, 3);
    }
  }

  /** Vertical quad from (ax,az) to (bx,bz); its normal points to the right of that direction. */
  upright(ax: number, az: number, bx: number, bz: number, y0: number, y1: number, hex: number): number {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const nx = (bz - az) / l, nz = -(bx - ax) / l;
    this.pos.push(ax, y0, az, ax, y1, az, bx, y1, bz, ax, y0, az, bx, y1, bz, bx, y0, bz);
    this.uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
    for (let i = 0; i < 6; i++) this.nor.push(nx, 0, nz);
    this.color(hex, 6);
    return l;
  }

  /** Flat rectangle on the ground, `along` metres in direction `angle` and `across` wide. */
  slab(x: number, z: number, y: number, angle: number, along: number, across: number, hex: number): void {
    const cx = (Math.cos(angle) * along) / 2, cz = (Math.sin(angle) * along) / 2;
    const sx = (-Math.sin(angle) * across) / 2, sz = (Math.cos(angle) * across) / 2;
    const p = [[x - cx - sx, z - cz - sz], [x + cx - sx, z + cz - sz], [x + cx + sx, z + cz + sz], [x - cx + sx, z - cz + sz]];
    for (const i of [0, 2, 1, 0, 3, 2]) {
      this.pos.push(p[i][0], y, p[i][1]);
      this.nor.push(0, 1, 0);
      this.uv.push(0, 0);
    }
    this.color(hex, 6);
  }

  /** Box centred on (x, z), standing on y, turned by `angle`; offsets are in its own frame. */
  box(x: number, z: number, angle: number, ox: number, y: number, oz: number, l: number, h: number, w: number, hex: number): this {
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = (dx: number, dz: number): [number, number] => [x + c * (ox + dx) - s * (oz + dz), z + s * (ox + dx) + c * (oz + dz)];
    const q = [at(-l / 2, -w / 2), at(l / 2, -w / 2), at(l / 2, w / 2), at(-l / 2, w / 2)];
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      this.upright(a[0], a[1], b[0], b[1], y, y + h, hex);
    }
    this.slab(x + c * ox - s * oz, z + s * ox + c * oz, y + h, angle, l, w, hex);
    return this;
  }

  /** Solid of revolution around (ox, oz): profile of [radius, height], from the bottom up. */
  lathe(ox: number, oz: number, profile: [number, number][], sides: number, hex: number): this {
    for (let k = 1; k < profile.length; k++) {
      const [r0, y0] = profile[k - 1], [r1, y1] = profile[k], l = Math.hypot(r1 - r0, y1 - y0) || 1;
      const out = (y1 - y0) / l, up = -(r1 - r0) / l;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * 2 * Math.PI, b = ((i + 1) / sides) * 2 * Math.PI;
        for (const [r, y, t] of [[r0, y0, a], [r1, y1, a], [r1, y1, b], [r0, y0, a], [r1, y1, b], [r0, y0, b]]) {
          this.pos.push(ox + Math.cos(t) * r, y, oz + Math.sin(t) * r);
          this.nor.push(Math.cos(t) * out, up, Math.sin(t) * out);
          this.uv.push(0, 0);
        }
      }
      this.color(hex, sides * 6);
    }
    return this;
  }

  /** Round post with a flat top. */
  tube(ox: number, oz: number, y: number, h: number, r: number, hex: number, sides = 7, top = r): this {
    return this.lathe(ox, oz, [[r, y], [top, y + h], [0.001, y + h]], sides, hex);
  }

  /** Copy of a model drawn around the origin, turned by `angle` and put down at (x, y, z). */
  stamp(m: MeshBuilder, x: number, y: number, z: number, angle: number, size = 1): void {
    const c = Math.cos(angle), s = Math.sin(angle);
    for (let i = 0; i < m.pos.length; i += 3) {
      const px = m.pos[i] * size, pz = m.pos[i + 2] * size, nx = m.nor[i], nz = m.nor[i + 2];
      this.pos.push(x + c * px - s * pz, y + m.pos[i + 1] * size, z + s * px + c * pz);
      this.nor.push(c * nx - s * nz, m.nor[i + 1], s * nx + c * nz);
    }
    for (const v of m.col) this.col.push(v);
    for (const v of m.uv) this.uv.push(v);
    for (const v of m.surf) this.surf.push(v);
    // Two neighbours do not swing together, but the parts of one thing do.
    const late = (x * 1.7 + z * 2.3) % 6.283;
    for (let i = 0; i < m.pivot.length; i += 3) {
      const px = m.pivot[i] * size, pz = m.pivot[i + 2] * size, k = (i / 3) * 4, ax = m.axis[k], az = m.axis[k + 2];
      this.pivot.push(x + c * px - s * pz, y + m.pivot[i + 1] * size, z + s * px + c * pz);
      this.axis.push(c * ax - s * az, m.axis[k + 1], s * ax + c * az, m.axis[k + 3]);
      this.move.push(m.move[k], m.move[k + 1], m.move[k + 2] + late, m.move[k + 3]);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const set = (name: string, a: number[], n: number) => {
      if (a.length) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    };
    set('position', this.pos, 3);
    set('normal', this.nor, 3);
    set('color', this.col, 3);
    set('uv', this.uv, 2);
    set('aSurf', this.surf, 3);
    set('aWall', this.wall, 4);
    set('aSeed', this.seed, 1);
    set('aPivot', this.pivot, 3);
    set('aAxis', this.axis, 4);
    set('aMove', this.move, 4);
    this.slot.geometry = g;
    return g;
  }
}
