import { hash2 } from '../map/geo';
import { type Cell, picture } from './art';
import { MeshBuilder, type Motion } from './geometry';

/** Painted solids, and pictures that share the sheet of art.ts. */
export class Kit {
  /** Where the separate things of a model begin: the chairs around a table. */
  readonly marks: { kind: string; x: number; z: number; solid: number; art: number; moving: number }[] = [];
  constructor(readonly solid = new MeshBuilder(), readonly art = new MeshBuilder(), readonly moving = new MeshBuilder()) {}
  mark(kind: string, x: number, z: number): void { this.marks.push({ kind, x, z, solid: this.solid.size, art: this.art.size, moving: this.moving.size }); }
  /** Something that moves by itself: `solid` is painted in plain colours, `art` carries pictures. */
  anim(m: Motion, solid?: (b: MeshBuilder) => void, art?: (b: MeshBuilder) => void): void {
    const b = this.moving, from = b.size;
    solid?.(b);
    const [u0, v0, u1, v1] = picture('plain'), mid = [(u0 + u1) / 2, (v0 + v1) / 2];
    for (let i = from * 2; i < b.uv.length; i += 2) [b.uv[i], b.uv[i + 1]] = mid;
    // No metal nor light code here: aSurf is that of the pictures.
    for (let i = from * 3; i < b.surf.length; i += 3) b.surf[i + 1] = b.surf[i + 2] = 0;
    art?.(b);
    b.motion(from, m);
  }
  /** Puts a copy of another one down. */
  stamp(o: Kit, x: number, y: number, z: number, a: number, size = 1): void {
    this.solid.stamp(o.solid, x, y, z, a, size);
    this.art.stamp(o.art, x, y, z, a, size);
    this.moving.stamp(o.moving, x, y, z, a, size);
  }
}

export interface Model {
  draw: (k: Kit, n: number) => void;
  /** Number of different versions. */
  versions?: number;
  /** Obstacles: along, towards the street, radius. */
  solid?: [number, number, number][];
  /** Small things are drawn only around the player. */
  small?: boolean;
  /** Lies on the ground: does not follow the height of the pavement. */
  flat?: boolean;
}

/** Upright picture centred on (x, z) in the frame of the model, facing `turn` from +z. */
export function panel(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, turn: number, cell: Cell, glow = 0, flap: [number, number] = [0, 0], rough = 0.6): void {
  const nx = Math.sin(turn), nz = Math.cos(turn), rx = (nz * w) / 2, rz = (-nx * w) / 2, [u0, v0, u1, v1] = cell;
  for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
    b.pos.push(x + rx * s, y + h * t, z + rz * s);
    b.nor.push(nx, 0, nz);
    b.uv.push(s < 0 ? u0 : u1, t ? v1 : v0);
    b.col.push(1, 1, 1);
    b.surf.push(rough, s < 0 ? flap[0] : flap[1], glow);
  }
}

export const METAL = 0x3a3f43, STEEL = 0x8f979b, WOOD = 0x8a6138, STONE = 0xb9b2a4, BRONZE = 0x5b5238, MARBLE = 0xd9d4c8;
export const GREENS = [0x3f6b2c, 0x527d35, 0x2f5a2a, 0x6a8a3a];

/** Clump of leaves and flowers. */
export function plant(b: MeshBuilder, x: number, y: number, z: number, r: number, h: number, n: number, bloom = 0): void {
  b.mat(0.8);
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + n, d = i ? r * 0.55 : 0, s = r * (0.5 + 0.25 * hash2(i, n)), t = y + h * (0.35 + 0.4 * hash2(n, i));
    b.lathe(x + Math.cos(a) * d, z + Math.sin(a) * d, [[s * 0.3, t - s], [s, t - s * 0.2], [s * 0.7, t + s * 0.6], [0.001, t + s]], 5, GREENS[(i + n) % 4]);
    if (bloom) b.box(x + Math.cos(a + 1) * d * 1.3, z + Math.sin(a + 1) * d * 1.3, a, 0, t + s * 0.55, 0, r * 0.3, r * 0.24, r * 0.3, bloom);
  }
}

export const wheel = (b: MeshBuilder, x: number, z: number, r: number) => { b.mat(0.8).box(0, 0, 0, x, 0.02, z, r * 2, r * 2, 0.07, 0x1b1b1c); };
export const chair = (b: MeshBuilder, x: number, z: number, back: number, hex: number) => {
  b.mat(0.6);
  for (const u of [-0.17, 0.17]) for (const v of [-0.17, 0.17]) b.box(0, 0, 0, x + u, 0, z + v, 0.03, 0.44, 0.03, 0x2b2b2b);
  b.box(0, 0, 0, x, 0.44, z, 0.4, 0.035, 0.4, hex);
  b.box(0, 0, 0, x + back * 0.19, 0.47, z, 0.03, 0.42, 0.4, hex);
};
