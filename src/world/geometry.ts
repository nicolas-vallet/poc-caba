import * as THREE from 'three';
import type { Poly } from '../map/types';

/** Collects coloured triangles and turns them into one BufferGeometry. */
export class MeshBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly wall: number[] = [];
  readonly seed: number[] = [];
  readonly surf: number[] = [];
  private s: [number, number, number] = [0.85, 0, 0];
  private c = new THREE.Color();

  get empty(): boolean { return this.pos.length === 0; }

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
  box(x: number, z: number, angle: number, ox: number, y: number, oz: number, l: number, h: number, w: number, hex: number): void {
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = (dx: number, dz: number): [number, number] => [x + c * (ox + dx) - s * (oz + dz), z + s * (ox + dx) + c * (oz + dz)];
    const q = [at(-l / 2, -w / 2), at(l / 2, -w / 2), at(l / 2, w / 2), at(-l / 2, w / 2)];
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      this.upright(a[0], a[1], b[0], b[1], y, y + h, hex);
    }
    this.slab(x + c * ox - s * oz, z + s * ox + c * oz, y + h, angle, l, w, hex);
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
    return g;
  }
}
