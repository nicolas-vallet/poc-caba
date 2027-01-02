import { hash2, inPoly } from '../map/geo';
import { bikeSide, bikeWidth, type Road, type RoadNetwork, walkLine } from '../map/roads';
import type { TileData } from '../map/types';
import { crowdGeometry } from '../player/body';
import { banner, type Cell, label, picture } from './art';
import { EXTRAS, extra, parasol, sized, struts } from './extras';
import { MeshBuilder } from './geometry';
import { EMIT } from './materials';
import type { Piece } from './props';
import { BRONZE, chair, Kit, MARBLE, METAL, type Model, panel, plant, STEEL, STONE, wheel, WOOD } from './kit';
import { STUFF } from './stuff';

/** An obstacle: x, z, radius. */
type Block = (x: number, z: number, r: number) => void;
/** Something that can be knocked over: kind (see stuff.ts), place, angle, what draws it, its obstacles for people on foot. */
export type Put = (kind: string, x: number, y: number, z: number, a: number, pieces: Piece[], rounds: [number, number, number][], wires?: Piece[]) => void;
type Scenery = NonNullable<TileData['d']>[number];

/** A standing figure cut in stone or bronze, or only its head and shoulders. */
function figure(b: MeshBuilder, y: number, size: number, hex: number, bust: boolean, rough: number, metal: number): void {
  const g = crowdGeometry(false, hex === MARBLE), p = g.attributes.position.array, n = g.attributes.normal.array;
  const one = new MeshBuilder();
  const from = bust ? 1.27 : 0;
  one.mat(rough, metal);
  for (let i = 0; i < p.length; i += 9) {
    if (bust && Math.min(p[i + 1], p[i + 4], p[i + 7]) < from) continue;
    for (let k = i; k < i + 9; k += 3) {
      // People look towards +x, models towards +z.
      one.pos.push(-p[k + 2] * size, y + (p[k + 1] - from) * size, p[k] * size);
      one.nor.push(-n[k + 2], n[k + 1], n[k]);
      one.uv.push(0, 0);
    }
    one.tint(hex, 3);
  }
  b.stamp(one, 0, 0, 0, 0);
  g.dispose();
}

const MODELS: Record<string, Model> = {
  ...EXTRAS,
  /** Green igloo of the recycling scheme, emptied by crane. */
  bell: {
    versions: 2, solid: [[-0.45, 0, 0.55], [0.45, 0, 0.55]],
    draw: (k, n) => {
      const { solid: b, art } = k;
      b.mat(0.55).box(0, 0, 0, 0, 0.08, 0, 1.75, 1.15, 1.1, 0x2c8a4b);
      b.box(0, 0, 0, 0, 1.23, 0, 1.6, 0.2, 0.95, 0x257a41);
      b.box(0, 0, 0, 0, 1.43, 0, 1.2, 0.1, 0.6, 0x1e6636);
      b.box(0, 0, 0, 0, 0, 0, 1.5, 0.1, 0.9, 0x222222);
      for (const s of [-1, 1]) b.box(0, 0, 0, s * 0.3, 1.24, 0.56, 0.3, 0.16, 0.05, 0x111111);
      for (const t of [0, Math.PI]) panel(art, 0, 0.18, t ? -0.56 : 0.56, 0.95, 0.95, t, picture('recycle'));
      if (n) { const c = Math.cos(0.5), s = Math.sin(0.5), x = 0.3 + c * 0.9 - s * 0.1, z = 0.1 + s * 0.9 + c * 0.1; k.mark('carton', x, z); b.mat(0.9).box(x, z, 0.5, 0, 0, 0, 0.42, 0.3, 0.36, 0xa9814f); }
    },
  },
  /** Grey container for household waste, with what did not fit. */
  dump: {
    versions: 3, solid: [[-0.45, 0, 0.55], [0.45, 0, 0.55]],
    draw: (k, n) => {
      const b = k.solid;
      b.mat(0.5).box(0, 0, 0, 0, 0.18, 0, 1.7, 0.95, 1.05, 0x3d4548);
      for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) b.box(0, 0, 0, i * 0.25, 0.22, s * 0.54, 0.05, 0.85, 0.04, 0x343b3e);
      b.box(0, 0, 0, 0, 1.13, 0, 1.78, 0.07, 1.13, 0x22282a);
      b.lathe(0, 0, [[0.6, 1.2], [0.45, 1.33], [0.001, 1.38]], 10, 0x22282a);
      b.box(0, 0, 0, 0, 1, 0.56, 1.1, 0.1, 0.06, 0xf0b400);
      for (const u of [-0.7, 0.7]) for (const v of [-0.4, 0.4]) wheel(b, u, v, 0.09);
      for (let i = 0; i < n * 2; i++) {
        const x = 1.05 + 0.33 * (i % 2), z = -0.25 + 0.4 * (i >> 1), r = 0.2 + 0.05 * hash2(i, n);
        k.mark('bag', x, z);
        b.mat(0.35).lathe(x, z, [[r * 0.8, 0], [r, r * 0.7], [r * 0.7, r * 1.5], [r * 0.15, r * 1.9], [r * 0.3, r * 2.2]], 7, [0x15171a, 0x2a2d30, 0xdfe2e0][(i + n) % 3]);
      }
    },
  },
  basket: {
    small: true, solid: [[0, 0, 0.2]],
    draw: ({ solid: b }) => {
      b.mat(0.5, 0.5).tube(0, 0, 0, 1.15, 0.035, METAL);
      b.mat(0.55).lathe(0, 0.2, [[0.13, 0.42], [0.18, 0.92], [0.2, 0.94], [0.16, 0.94], [0.12, 0.6], [0.001, 0.6]], 9, 0x2f8a4c);
    },
  },
  ramp: {
    small: true, flat: true,
    draw: ({ solid: b }) => {
      // The pavement falls away from z = 0, the kerb, towards -z.
      b.mat(0.9).quad([[-0.6, 0.02, 0.28], [0.6, 0.02, 0.28], [0.6, 0.172, -0.1], [-0.6, 0.172, -0.1]], 0xb5b0a4);
      b.slab(0, -0.62, 0.166, 0, 1.2, 1.1, 0xc9c2b2);
      b.slab(0, -1.02, 0.17, 0, 1.2, 0.34, 0xd6a928);
      for (let i = 0; i < 7; i++) b.slab(-0.48 + i * 0.16, -1.02, 0.173, 0, 0.05, 0.28, 0xb88d18);
    },
  },
  drain: {
    small: true, flat: true,
    draw: ({ solid: b }) => {
      b.mat(0.8, 0.3).slab(0, 0.28, 0.012, 0, 0.9, 0.46, 0x0b0b0b);
      b.mat(0.6, 0.6);
      for (let i = 0; i < 9; i++) b.slab(-0.4 + i * 0.1, 0.28, 0.018, 0, 0.05, 0.42, 0x54504a);
      for (const z of [0.06, 0.5]) b.slab(0, z, 0.019, 0, 0.94, 0.05, 0x54504a);
      b.mat(0.9).box(0, 0, 0, 0, 0.02, 0.004, 0.85, 0.1, 0.02, 0x080808);
    },
  },
  poster: {
    versions: 8, solid: [[-0.7, 0, 0.12], [0, 0, 0.12], [0.7, 0, 0.12]],
    draw: ({ solid: b, art }, n) => {
      b.mat(0.45, 0.5);
      for (const s of [-1, 1]) b.box(0, 0, 0, s * 0.72, 0, 0, 0.07, 2.35, 0.09, METAL);
      b.box(0, 0, 0, 0, 0.55, 0, 1.5, 1.8, 0.06, 0x50575b);
      for (const t of [0, Math.PI]) panel(art, 0, 0.62, t ? -0.036 : 0.036, 1.34, 1.66, t, picture('poster', n + (t ? 3 : 0)));
    },
  },
  screen: {
    versions: 8, solid: [[-0.45, 0, 0.14], [0, 0, 0.14], [0.45, 0, 0.14]],
    draw: ({ solid: b, art }, n) => {
      b.mat(0.35, 0.6).box(0, 0, 0, 0, 0, 0, 0.9, 0.35, 0.2, 0x2a2f33);
      b.box(0, 0, 0, 0, 0.35, 0, 1.32, 2, 0.2, 0x2a2f33);
      b.box(0, 0, 0, 0, 2.35, 0, 1.38, 0.08, 0.26, STEEL);
      for (const t of [0, Math.PI]) panel(art, 0, 0.45, t ? -0.105 : 0.105, 1.18, 1.78, t, picture('poster', n + (t ? 5 : 1)), 1.1, [0, 0], 0.15);
    },
  },
  hpost: {
    solid: [[0, 0, 0.1]],
    draw: ({ solid: b, art }) => {
      b.mat(0.45, 0.5).tube(0, 0, 0, 2.95, 0.04, 0x8f979b);
      b.mat(0.5).box(0, 0, 0, 0, 2.3, 0, 0.64, 0.64, 0.04, 0xdfe3e4);
      for (const t of [0, Math.PI]) panel(art, 0, 2.32, t ? -0.025 : 0.025, 0.6, 0.6, t, picture('hospital'), 0.1);
    },
  },
  taxi: {
    solid: [[0, 0, 0.1]],
    draw: ({ solid: b, art }) => {
      b.mat(0.45, 0.5).tube(0, 0, 0, 2.7, 0.045, 0x1f2224);
      b.mat(0.5).box(0, 0, 0, 0, 2.2, 0, 0.66, 0.5, 0.05, 0x111111);
      for (const t of [0, Math.PI]) panel(art, 0, 2.23, t ? -0.03 : 0.03, 0.6, 0.44, t, picture('taxi'), 0.5);
    },
  },
  subte: {
    solid: [-1.5, -0.9, -0.3, 0.3, 0.9, 1.5].map((x) => [x, 0, 0.85] as [number, number, number]),
    draw: ({ solid: b }) => {
      b.mat(0.9);
      for (const s of [-0.9, 0.9]) b.box(0, 0, 0, 0.05, 0, s, 3.5, 0.32, 0.14, STONE);
      b.box(0, 0, 0, 1.75, 0, 0, 0.14, 0.32, 1.94, STONE);
      b.mat(0.5, 0.3);
      for (const s of [-0.9, 0.9]) { for (let i = 0; i <= 15; i++) b.box(0, 0, 0, -1.65 + i * 0.225, 0.32, s, 0.03, 0.66, 0.03, 0x1f5a40); b.box(0, 0, 0, 0.05, 0.98, s, 3.5, 0.06, 0.07, 0x1f5a40); }
      for (let i = 0; i <= 7; i++) b.box(0, 0, 0, 1.75, 0.32, -0.8 + i * 0.228, 0.03, 0.66, 0.03, 0x1f5a40);
      b.box(0, 0, 0, 1.75, 0.98, 0, 0.07, 0.06, 1.86, 0x1f5a40);
      const steps = [0x8b867c, 0x736f67, 0x5c5953, 0x47443f, 0x35332f, 0x262422, 0x1a1917, 0x100f0e, 0x080808, 0x040404];
      steps.forEach((hex, i) => b.mat(0.9).box(0, 0, 0, -1.5 + i * 0.32, 0.006 + 0.003 * (10 - i), 0, 0.33, 0.004, 1.66, hex));
    },
  },
  lift: {
    solid: [[0, 0, 0.9]],
    draw: ({ solid: b }) => {
      b.mat(0.1, 0.2).box(0, 0, 0, 0, 0.1, 0, 1.55, 2.3, 1.55, 0x5d7278);
      b.mat(0.4, 0.5);
      for (const x of [-0.78, 0.78]) for (const z of [-0.78, 0.78]) b.box(0, 0, 0, x, 0, z, 0.08, 2.5, 0.08, STEEL);
      b.box(0, 0, 0, 0, 2.45, 0, 1.75, 0.12, 1.75, STEEL);
      b.box(0, 0, 0, 0.79, 0.1, 0, 0.03, 2.1, 0.9, 0x9fb0b6);
    },
  },
  /** Newspaper stall, open towards the pavement. */
  news: {
    versions: 2, solid: [[-1, 0, 0.72], [0, 0, 0.72], [1, 0, 0.72]],
    draw: ({ solid: b, art }, n) => {
      const hex = n ? 0x2d5b46 : 0x33465a;
      b.mat(0.5, 0.2).box(0, 0, 0, 0, 0, 0.1, 2.9, 2.5, 1.15, hex);
      b.box(0, 0, 0, 0, 2.5, -0.1, 3.2, 0.14, 1.9, 0x20272b);
      for (const s of [-1, 1]) b.box(0, 0, 0, s * 1.42, 0.5, -0.72, 0.06, 1.8, 0.5, hex);
      b.mat(0.7).box(0, 0, 0, 0, 0.45, -0.72, 2.78, 0.1, 0.46, 0xa9a49a);
      for (const x of [-0.7, 0.7]) panel(art, x, 0.62, -0.485, 1.36, 1.5, Math.PI, picture('magazines'), 0.55);
      for (let i = 0; i < 6; i++) b.box(0, 0, 0, -1.1 + i * 0.44, 0.55, -0.74, 0.3, 0.05 + 0.05 * ((i * 7) % 3), 0.36, [0xe9e6dc, 0xd4cfbf, 0xc8102e, 0xf2b705][i % 4]);
      panel(art, 0, 2.2, -0.49, 2.7, 0.28, Math.PI, label('DIARIOS Y REVISTAS', '#f2b705', '#14181a'), 0.7);
      panel(art, 0, 0.35, 0.68, 2.6, 1.9, 0, picture('graffiti'));
    },
  },
  flowers: {
    solid: [[-1, 0, 0.72], [0, 0, 0.72], [1, 0, 0.72]],
    draw: ({ solid: b, art }) => {
      b.mat(0.5, 0.2).box(0, 0, 0, 0, 0, 0.45, 2.8, 2.35, 0.4, 0x2f6b46);
      b.box(0, 0, 0, 0, 2.35, 0, 3.1, 0.1, 1.5, 0x245437);
      for (const s of [-1, 1]) b.box(0, 0, 0, s * 1.4, 0, -0.6, 0.05, 2.35, 0.05, 0x245437);
      panel(art, 0, 2.02, 0.24, 2.6, 0.28, Math.PI, label('FLORES', '#2f6b46', '#fff6d8'), 0.6);
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 7; i++) {
          const x = -1.2 + i * 0.4, z = 0.05 - row * 0.33, y = 0.6 - row * 0.25;
          b.mat(0.6).lathe(x, z, [[0.1, 0], [0.1, y], [0.14, y + 0.26]], 7, 0x33383b);
          plant(b, x, y + 0.2, z, 0.17, 0.3, i + row * 7, [0xe23b4e, 0xf7f3ea, 0xf2b705, 0xd86aa8, 0x8a5cc2, 0xf08030][(i * 2 + row) % 6]);
        }
    },
  },
  cabinet: {
    versions: 2, solid: [[0, 0, 0.35]],
    draw: ({ solid: b, art }, n) => {
      b.mat(0.6, 0.2).box(0, 0, 0, 0, 0, 0, 0.84, 1.3, 0.42, n ? 0x767c7e : 0x9aa19c);
      b.box(0, 0, 0, 0, 1.3, 0, 0.9, 0.05, 0.48, 0x5d6365);
      b.box(0, 0, 0, 0, 0.1, -0.213, 0.015, 1.1, 0.01, 0x333333);
      if (n) panel(art, 0, 0.1, -0.22, 0.8, 1.1, Math.PI, picture('graffiti'));
    },
  },
  planter: {
    versions: 3, solid: [[-0.3, 0, 0.35], [0.3, 0, 0.35]],
    draw: ({ solid: b }, n) => {
      b.mat(0.9).box(0, 0, 0, 0, 0, 0, 1.2, 0.55, 0.7, 0xa8a297);
      b.slab(0, 0, 0.56, 0, 1.06, 0.56, 0x3b2c20);
      for (const x of [-0.32, 0.05, 0.38]) plant(b, x, 0.5, 0, 0.26, 0.5, n + x * 10 | 0, [0, 0xe23b4e, 0xf2b705][n]);
    },
  },
  rack: {
    small: true, solid: [[-0.6, 0, 0.1], [0, 0, 0.1], [0.6, 0, 0.1]],
    draw: ({ solid: b }) => {
      b.mat(0.35, 0.8);
      for (const x of [-0.65, 0, 0.65]) { for (const z of [-0.33, 0.33]) b.tube(x, z, 0, 0.78, 0.025, STEEL, 6); b.box(0, 0, 0, x, 0.76, 0, 0.05, 0.05, 0.7, STEEL); }
    },
  },
  bollard: {
    small: true, solid: [[0, 0, 0.12]],
    draw: ({ solid: b }) => { b.mat(0.6, 0.3).lathe(0, 0, [[0.1, 0], [0.085, 0.12], [0.07, 0.68], [0.1, 0.72], [0.1, 0.78], [0.07, 0.86], [0.001, 0.9]], 8, 0x2b2f31).box(0, 0, 0, 0, 0.56, 0, 0.145, 0.07, 0.145, 0xe9e7df); },
  },
  post: {
    solid: [[0, 0, 0.15]],
    draw: ({ solid: b }) => {
      b.mat(0.95).tube(0, 0, 0, 8.2, 0.13, 0x5d4c3b, 7, 0.09);
      b.box(0, 0, 0, 0, 7.4, 0, 0.09, 0.09, 1.1, 0x4d3f31);
      b.mat(0.5, 0.2).box(0, 0, 0, 0, 6.6, 0.16, 0.3, 0.42, 0.16, 0x2d3133);
    },
  },
  table: {
    versions: 3, solid: [[0, 0, 0.33]], small: true, // and three more, under a parasol
    draw: (k, n) => {
      const b = k.solid;
      const hex = [0x7a4a26, 0xb3322b, 0x2c6b4c][n % 3];
      b.mat(0.5, 0.3).tube(0, 0, 0, 0.72, 0.03, 0x222222);
      b.tube(0, 0, 0, 0.03, 0.22, 0x222222, 9);
      b.mat(0.5).tube(0, 0, 0.72, 0.03, 0.33, [0x8a5a30, 0xe6e2d8, 0x8a5a30][n % 3], 12);
      b.mat(0.3).tube(0.1, 0.05, 0.75, 0.09, 0.035, 0xf2f2ee, 8);
      b.tube(-0.12, -0.08, 0.75, 0.2, 0.03, 0x27502f, 7, 0.012);
      for (const s of [-1, 1]) { k.mark('chair', s * 0.58, 0); chair(b, s * 0.58, 0, s, hex); }
      if (n > 2) { k.mark('parasol', 0, 0); parasol(k, n); }
    },
  },
  board: {
    small: true, solid: [[0, 0, 0.3]],
    draw: ({ solid: b, art }) => {
      for (const s of [-1, 1]) b.mat(0.7).quad([[-0.3 * s, 0, s * 0.24], [0.3 * s, 0, s * 0.24], [0.3 * s, 1, s * 0.03], [-0.3 * s, 1, s * 0.03]], WOOD);
      for (const t of [0, Math.PI]) lean(art, 0.52, 0.86, 0.06, t ? -1 : 1, picture('menu'));
    },
  },
  crates: {
    small: true, versions: 2, solid: [],
    draw: (k, n) => {
      const b = k.solid;
      const fruit = [[0xd9822b, 0xc8201e, 0x6c9a35, 0xe0c040], [0xf0c030, 0x5d8a34, 0xb5372a, 0x8a4f8f]][n];
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < 2; i++) {
          const x = -0.33 + i * 0.66, z = -0.12 + row * 0.42, y = 0.55 - row * 0.28;
          k.mark('crate', x, z);
          b.mat(0.85).box(0, 0, 0, x, 0, z, 0.58, y, 0.38, 0x7d5d38);
          b.box(0, 0, 0, x, y, z, 0.62, 0.14, 0.4, 0xb08a55);
          b.mat(0.5);
          for (let q = 0; q < 15; q++) { const fx = x - 0.24 + (q % 5) * 0.12, fz = z - 0.12 + Math.floor(q / 5) * 0.12; b.lathe(fx, fz, [[0.03, y + 0.12], [0.062, y + 0.17], [0.001, y + 0.235]], 6, fruit[row * 2 + i]); }
        }
    },
  },
  pots: {
    small: true, solid: [],
    draw: (k) => { const b = k.solid; for (let i = 0; i < 6; i++) { const x = -0.4 + (i % 3) * 0.4, z = i < 3 ? -0.15 : 0.2; k.mark('pot', x, z); b.mat(0.8).lathe(x, z, [[0.09, 0], [0.13, 0.24]], 8, 0xa4563a); plant(b, x, 0.2, z, 0.18, 0.45, i, [0xe23b4e, 0xf2b705, 0xf7f3ea][i % 3]); } },
  },
  /** Lit green cross of the pharmacies, square to the wall. */
  cross: {
    draw: (k) => {
      const b = k.solid;
      b.mat(0.4, 0.5).box(0, 0, 0, 0, 3.95, 0.2, 0.05, 0.05, 0.4, METAL);
      b.box(0, 0, 0, 0, 3.6, 0.72, 0.1, 0.76, 0.76, 0x1b2420);
      k.anim({ at: [0, 0, 0], axis: [0, 1, 0], speed: 0 }, undefined, (m) => { for (const t of [-1, 1]) panel(m, t * 0.055, 3.64, 0.72, 0.68, 0.68, (t * Math.PI) / 2, picture('cross'), -2.4); });
    },
  },
  mast: {
    solid: [[0, 0, 0.8]],
    draw: ({ solid: b, art }) => {
      b.mat(0.9).box(0, 0, 0, 0, 0, 0, 2, 0.25, 2, STONE).box(0, 0, 0, 0, 0.25, 0, 1.3, 0.5, 1.3, 0xa39c8f);
      b.mat(0.4, 0.5).tube(0, 0, 0.75, 9.5, 0.07, 0xe3e3df, 8, 0.04).tube(0, 0, 10.25, 0.16, 0.09, 0xd6a928, 8);
      const [u0, v0, u1, v1] = picture('flag'), N = 7, W = 2.2;
      for (let i = 0; i < N; i++) {
        const a = i / N, c = (i + 1) / N, x = 0.05 + (a + 0.5 / N) * W;
        panel(art, x, 8.6, 0, W / N, 1.4, 0, [u0 + (u1 - u0) * a, v0, u0 + (u1 - u0) * c, v1], 0, [a, c], 0.9);
        panel(art, x, 8.6, 0, W / N, 1.4, Math.PI, [u0 + (u1 - u0) * c, v0, u0 + (u1 - u0) * a, v1], 0, [-c, -a], 0.9);
      }
    },
  },
  vase: { solid: [[0, 0, 0.5]], draw: ({ solid: b }) => { b.mat(0.85).box(0, 0, 0, 0, 0, 0, 0.8, 0.8, 0.8, STONE); b.lathe(0, 0, [[0.28, 0.8], [0.12, 0.95], [0.3, 1.2], [0.44, 1.5], [0.34, 1.68], [0.46, 1.78], [0.3, 1.76], [0.001, 1.6]], 14, MARBLE); } },
  fountain: {
    solid: [[0, 0, 2.3]],
    draw: (k) => {
      const b = k.solid;
      b.mat(0.85).lathe(0, 0, [[2.3, 0], [2.3, 0.5], [2.35, 0.58], [2.05, 0.58], [2.05, 0.3]], 24, STONE);
      b.mat(0.05, 0.1).tube(0, 0, 0.3, 0.12, 2.06, 0x35565a, 24);
      b.mat(0.85).lathe(0, 0, [[0.5, 0.3], [0.24, 0.6], [0.2, 1.3], [1, 1.6], [1.05, 1.68], [0.9, 1.62], [0.001, 1.5]], 18, MARBLE);
      b.lathe(0, 0, [[0.16, 1.5], [0.1, 2.1], [0.45, 2.3], [0.001, 2.22]], 14, MARBLE);
      // Jets in two crowns that turn against each other: the water seems to run.
      for (const [speed, r0, r1, y0, y1, n] of [[1.1, 0.06, 0.5, 2.25, 2.85, 7], [-0.9, 1.0, 1.55, 1.62, 0.34, 14], [1.3, 0.42, 0.8, 2.28, 1.66, 10]] as const)
        k.anim({ at: [0, 0, 0], axis: [0, 1, 0], speed, bob: 0.02 }, (m) => {
          m.mat(0.08);
          for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) {
            const a = (i / n) * 6.2832, at = (t: number): [number, number, number] => [Math.cos(a) * (r0 + (r1 - r0) * t), y0 + (y1 - y0) * t * t + 0.25 * t * (1 - t) * 4, Math.sin(a) * (r0 + (r1 - r0) * t)], p = at(q / 4), o = at((q + 1) / 4), w = 0.022;
            m.quad([[p[0] - Math.sin(a) * w, p[1], p[2] + Math.cos(a) * w], [p[0] + Math.sin(a) * w, p[1], p[2] - Math.cos(a) * w], [o[0] + Math.sin(a) * w, o[1], o[2] - Math.cos(a) * w], [o[0] - Math.sin(a) * w, o[1], o[2] + Math.cos(a) * w]], 0xdcebf0);
          }
        });
    },
  },
  monument: {
    solid: [[0, 0, 1.9]],
    draw: ({ solid: b }) => {
      b.mat(0.85).box(0, 0, 0, 0, 0, 0, 3.6, 0.25, 3.6, STONE).box(0, 0, 0, 0, 0.25, 0, 2.6, 0.25, 2.6, 0xa8a193).box(0, 0, 0, 0, 0.5, 0, 1.5, 2.6, 1.1, MARBLE).box(0, 0, 0, 0, 3.1, 0, 1.75, 0.18, 1.35, STONE);
      figure(b, 3.28, 1.35, BRONZE, false, 0.45, 0.7);
    },
  },
  plaque: { solid: [[0, 0, 0.4]], draw: ({ solid: b }) => { b.mat(0.9).box(0, 0, 0, 0, 0, 0, 0.75, 0.95, 0.5, 0x9d968a); b.mat(0.4, 0.7).box(0, 0, 0, 0, 0.4, 0.255, 0.56, 0.38, 0.015, 0x6a5a32); } },
  statue: { versions: 2, solid: [[0, 0, 0.6]], draw: ({ solid: b }, n) => { b.mat(0.88).box(0, 0, 0, 0, 0, 0, 1.15, 0.2, 1.15, STONE).box(0, 0, 0, 0, 0.2, 0, 0.85, 1.1, 0.85, 0xa8a193); if (n) figure(b, 1.3, 1.15, MARBLE, false, 0.7, 0); else figure(b, 1.3, 1.15, BRONZE, false, 0.45, 0.7); } },
  /** Abstract work: its real shape is not in the data. */
  sculpture: {
    versions: 3, solid: [[0, 0, 0.6]],
    draw: ({ solid: b }, n) => {
      b.mat(0.88).box(0, 0, 0, 0, 0, 0, 1.15, 0.2, 1.15, STONE).box(0, 0, 0, 0, 0.2, 0, 0.85, 0.9, 0.85, 0xa8a193);
      if (n === 0) { b.mat(0.45, 0.6); for (let i = 0; i < 9; i++) b.box(0, 0, i * 0.17, 0, 1.1 + i * 0.19, 0, 0.62 - i * 0.04, 0.2, 0.3, BRONZE); }
      else if (n === 1) { b.mat(0.7).box(0, 0, 0, -0.27, 1.1, 0, 0.17, 1.5, 0.3, MARBLE).box(0, 0, 0, 0.27, 1.1, 0, 0.17, 1.2, 0.3, MARBLE).box(0, 0, 0.12, 0, 2.45, 0, 0.95, 0.17, 0.34, MARBLE); }
      else b.mat(0.6).lathe(0, 0, [[0.2, 1.1], [0.36, 1.5], [0.14, 1.9], [0.3, 2.3], [0.05, 2.75], [0.001, 2.8]], 14, MARBLE);
    },
  },
  bust: { versions: 2, solid: [[0, 0, 0.4]], draw: ({ solid: b }, n) => { b.mat(0.88).box(0, 0, 0, 0, 0, 0, 0.8, 0.15, 0.8, STONE).box(0, 0, 0, 0, 0.15, 0, 0.5, 1.35, 0.45, 0xa8a193); if (n) figure(b, 1.5, 1.5, MARBLE, true, 0.7, 0); else figure(b, 1.5, 1.5, BRONZE, true, 0.45, 0.7); } },
  /** "Punto verde": staffed container where the neighbours bring their recyclables. */
  green: {
    solid: [-2.4, -1.2, 0, 1.2, 2.4].map((x) => [x, 0, 1.15] as [number, number, number]),
    draw: ({ solid: b, art }) => {
      b.mat(0.55).box(0, 0, 0, 0, 0.12, 0, 6, 2.5, 2.3, 0x3aa055).box(0, 0, 0, 0, 2.62, 0, 6.3, 0.12, 2.6, 0x23713a);
      b.mat(0.3).box(0, 0, 0, 1.3, 1, 1.16, 2.2, 1.1, 0.04, 0x1a2422);
      b.mat(0.5).box(0, 0, 0, 1.3, 0.92, 1.35, 2.3, 0.06, 0.42, STEEL);
      panel(art, -1.5, 0.45, 1.16, 1.9, 1.9, 0, picture('recycle'));
      panel(art, 1.3, 2.2, 1.165, 2.4, 0.34, 0, label('PUNTO VERDE', '#23713a', '#ffffff'), 0.5);
    },
  },
  seat: {
    solid: [[-0.5, 0, 0.3], [0.5, 0, 0.3]],
    draw: ({ solid: b }) => {
      for (const z of [-0.17, 0, 0.17]) b.mat(0.7).box(0, 0, 0, 0, 0.42, z, 1.7, 0.05, 0.14, WOOD);
      for (const y of [0.6, 0.78]) b.box(0, 0, 0, 0, y, -0.28, 1.7, 0.12, 0.04, WOOD);
      for (const x of [-0.65, 0.65]) b.mat(0.5, 0.5).box(0, 0, 0, x, 0, 0, 0.06, 0.42, 0.42, 0x23282a).box(0, 0, 0, x, 0.4, -0.25, 0.05, 0.52, 0.05, 0x23282a);
    },
  },
  globe: { solid: [[0, 0, 0.1]], draw: ({ solid: b }) => { b.mat(0.5, 0.5).lathe(0, 0, [[0.16, 0], [0.12, 0.3], [0.05, 0.4], [0.04, 3.4], [0.1, 3.5]], 8, 0x1f2a25); b.mat(0.4, 0, EMIT.lamp).lathe(0, 0, [[0.1, 3.5], [0.22, 3.68], [0.2, 3.86], [0.001, 3.95]], 10, 0xfff2da); } },
  swing: {
    solid: [[-1.5, -0.6, 0.1], [-1.5, 0.6, 0.1], [1.5, -0.6, 0.1], [1.5, 0.6, 0.1], [-0.65, 0, 0.3], [0.65, 0, 0.3]],
    draw: (k) => {
      const b = k.solid;
      b.mat(0.4, 0.2);
      // Slanted legs, seen from both sides
      for (const x of [-1.5, 1.5]) for (const z of [-1, 1]) {
        const foot = z * 0.75, u = 0.035, at = (o: number, t: number, w: number): [number, number, number] => [x + o * u, t * 2.28, foot * (1 - t) + w * u];
        for (const f of [[at(-1, 0, -1), at(-1, 0, 1), at(-1, 1, 1), at(-1, 1, -1)], [at(1, 0, 1), at(1, 0, -1), at(1, 1, -1), at(1, 1, 1)], [at(-1, 0, 1), at(1, 0, 1), at(1, 1, 1), at(-1, 1, 1)], [at(1, 0, -1), at(-1, 0, -1), at(-1, 1, -1), at(1, 1, -1)]]) { b.quad(f, 0xc8102e); b.quad([...f].reverse(), 0xc8102e); }
      }
      b.box(0, 0, 0, 0, 2.25, 0, 3.15, 0.08, 0.08, 0xf2b705);
      for (const x of [-0.65, 0.65]) k.anim({ at: [x, 2.25, 0], axis: [1, 0, 0], swing: x < 0 ? 0.42 : 0.1, speed: 2.1, phase: x }, (m) => { m.mat(0.5); for (const o of [-0.2, 0.2]) m.box(0, 0, 0, x + o, 0.5, 0, 0.015, 1.76, 0.015, 0x999999); m.box(0, 0, 0, x, 0.46, 0, 0.46, 0.04, 0.2, 0x1b1b1c); });
    },
  },
  slide: {
    solid: [[-1.1, 0, 0.45], [-0.3, 0, 0.3], [0.5, 0, 0.3], [1.3, 0, 0.3]],
    draw: ({ solid: b }) => {
      b.mat(0.45);
      for (const x of [-1.5, -0.7]) for (const z of [-0.35, 0.35]) b.box(0, 0, 0, x, 0, z, 0.08, 2.2, 0.08, 0x23406a);
      b.box(0, 0, 0, -1.1, 1.35, 0, 0.9, 0.06, 0.8, 0xf2b705);
      b.box(0, 0, 0, -1.1, 2.2, 0, 1.1, 0.08, 1, 0xc8102e);
      for (let i = 0; i < 5; i++) b.box(0, 0, 0, -1.62, 0.2 + i * 0.26, 0, 0.08, 0.04, 0.66, 0xc8102e);
      b.quad([[-0.66, 1.38, 0.3], [1.5, 0.3, 0.3], [1.5, 0.3, -0.3], [-0.66, 1.38, -0.3]], 0x3aa76d);
      b.quad([[-0.66, 1.34, -0.3], [1.5, 0.26, -0.3], [1.5, 0.26, 0.3], [-0.66, 1.34, 0.3]], 0x2a7d50);
      for (const s of [-1, 1]) { const q: [number, number, number][] = [[-0.66, 1.34, s * 0.31], [1.5, 0.26, s * 0.31], [1.5, 0.48, s * 0.31], [-0.66, 1.56, s * 0.31]]; b.quad(q, 0x3aa76d); b.quad([...q].reverse(), 0x3aa76d); }
      b.box(0, 0, 0, 1.45, 0, 0, 0.08, 0.3, 0.5, 0x23406a);
    },
  },
  seesaw: { solid: [[-1, 0, 0.25], [0, 0, 0.25], [1, 0, 0.25]], draw: (k) => { k.solid.mat(0.5).tube(0, 0, 0, 0.5, 0.16, 0x23406a, 8, 0.08); k.anim({ at: [0, 0.5, 0], axis: [0, 0, 1], swing: 0.13, speed: 1.2 }, (b) => { b.mat(0.5).box(0, 0, 0, 0, 0.5, 0, 2.9, 0.07, 0.2, 0xf2b705); for (const s of [-1, 1]) { b.box(0, 0, 0, s * 1.25, 0.57, 0, 0.34, 0.05, 0.3, 0xc8102e).box(0, 0, 0, s * 0.98, 0.57, 0, 0.04, 0.26, 0.3, 0x333333); } }); } },
  spin: { solid: [[0, 0, 1]], draw: (k) => k.anim({ at: [0, 0, 0], axis: [0, 1, 0], speed: 0.5 }, (b) => { b.mat(0.5).tube(0, 0, 0.15, 0.08, 1.05, 0x3aa76d, 16).tube(0, 0, 0, 0.95, 0.06, STEEL); for (let i = 0; i < 6; i++) { const a = i * 1.047; b.tube(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.23, 0.7, 0.025, 0xc8102e, 6).box(0, 0, a, 0.45, 0.9, 0, 0.9, 0.04, 0.04, 0xf2b705); } }) },
  /** Flowerpots of a balcony. */
  balcony: { versions: 4, small: true, draw: ({ solid: b }, n) => { for (let i = 0; i < 3; i++) { const x = -0.5 + i * 0.5; b.mat(0.8).box(0, 0, 0, x, 0, 0, 0.3, 0.2, 0.2, 0xa4563a); plant(b, x, 0.12, 0, 0.19, 0.45, n * 3 + i, [0, 0xe23b4e, 0, 0xd86aa8][n]); } } },
  /** Washing hung out to dry. */
  washing: { versions: 2, small: true, draw: (k, n) => { k.solid.mat(0.9).box(0, 0, 0, 0, 1.5, 0, 1.7, 0.015, 0.015, 0xdddddd); for (let i = 0; i < 4; i++) k.anim({ at: [0, 1.5, 0], axis: [1, 0, 0], swing: 0.22, speed: 2.4, phase: i * 0.8, wind: 1 }, (b) => b.mat(0.9).box(0, 0, 0, -0.62 + i * 0.41, 0.98 + 0.12 * ((i + n) % 2), 0, 0.3, 0.52 - 0.12 * ((i + n) % 2), 0.02, [0xf2f2ee, 0x3b6ea8, 0xc8433a, 0x6f8f5a, 0xe8d9a8][(i + n * 2) % 5])); } },
  /** Satellite dish and television aerial. */
  dish: { small: true, draw: ({ solid: b }) => { b.mat(0.4, 0.5).tube(0, 0, 0, 1.1, 0.03, STEEL, 6).lathe(0.1, 0, [[0.05, 1.05], [0.34, 1.16], [0.4, 1.28], [0.3, 1.18], [0.001, 1.09]], 12, 0xdadada).tube(0.9, 0, 0, 2.6, 0.02, STEEL, 5); for (let i = 0; i < 5; i++) b.box(0, 0, 0, 0.9, 2.05 + i * 0.12, 0, 0.02, 0.015, 0.9 - i * 0.12, STEEL); } },
};

/** Picture on a board that leans back. */
function lean(b: MeshBuilder, w: number, h: number, y: number, side: number, [u0, v0, u1, v1]: Cell): void {
  const z = (t: number) => side * (0.245 - 0.21 * (y + t * h)), nz = side * 0.98;
  for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
    b.pos.push((side * s * w) / 2, y + h * t, z(t));
    b.nor.push(0, 0.2, nz);
    b.uv.push(s < 0 ? u0 : u1, t ? v1 : v0);
    b.col.push(1, 1, 1);
    b.surf.push(0.8, 0, 0);
  }
}

const drawn = new Map<string, Kit>();
function model(kind: string, n: number): Kit {
  const key = `${kind}${n}`;
  let k = drawn.get(key);
  if (!k) { k = new Kit(); MODELS[kind].draw(k, n); drawn.set(key, k); }
  return k;
}

const LINE: Record<string, string> = { A: '#00a9d8', B: '#e1251b', C: '#0055a5', D: '#00875a', E: '#6c3a97', H: '#ffcd00' };
/** Cable hanging between two points. */
function cable(b: MeshBuilder, ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number): void {
  const N = 6, at = (t: number) => [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t], l = Math.hypot(bx - ax, bz - az) || 1;
  const nx = (-(bz - az) / l) * 0.012, nz = ((bx - ax) / l) * 0.012;
  b.mat(0.8);
  for (let i = 0; i < N; i++) {
    const p = at(i / N), q = at((i + 1) / N);
    const side: [number, number, number][] = [[p[0], p[1], p[2]], [q[0], q[1], q[2]], [q[0], q[1] + 0.024, q[2]], [p[0], p[1] + 0.024, p[2]]];
    b.quad(side, 0x151515);
    b.quad([...side].reverse(), 0x151515);
    b.quad([[p[0] - nx, p[1], p[2] - nz], [q[0] - nx, q[1], q[2] - nz], [q[0] + nx, q[1], q[2] + nz], [p[0] + nx, p[1], p[2] + nz]], 0x151515);
  }
}

/** Kinds that need more than a copy of their model. */
function special(k: Kit, item: Scenery, x: number, y: number, z: number, a: number): boolean {
  const [, , , kind, info] = item, c = Math.cos(a), s = Math.sin(a);
  const one = new Kit();
  if (sized(one, kind, String(info), Math.round(x * 7))) { k.stamp(one, x, y, z, a); return true; }
  if (kind === 'subte' || kind === 'lift') {
    const [line, name] = String(info).split('|'), bg = LINE[line] ?? '#333333', fg = line === 'H' ? '#111111' : '#ffffff';
    const px = kind === 'subte' ? -1.72 : 0.95, b = one.solid;
    b.mat(0.5, 0.4).box(0, 0, 0, px, 0, 0.9, 0.09, 3.3, 0.09, 0x23282a);
    b.mat(0.5).box(0, 0, 0, px, 2.62, 0.2, 0.1, 0.66, 1.5, 0x15181a);
    for (const t of [-1, 1]) {
      panel(one.art, px + t * 0.055, 2.94, 0.2, 1.44, 0.3, (t * Math.PI) / 2, label(`SUBTE  ${line}`, bg, fg), 1);
      panel(one.art, px + t * 0.055, 2.66, 0.2, 1.44, 0.26, (t * Math.PI) / 2, label(name, '#15181a', '#ffffff'), 1);
    }
  } else if (kind === 'post') {
    const b = k.solid, r = hash2(Math.round(x * 10), Math.round(z * 10));
    if (info) {
      const [dx, dz] = String(info).split('|').map((v) => Number(v) / 100);
      for (const [o, h] of [[-0.45, 7.5], [0.45, 7.5], [0, 6.9]]) cable(b, x - s * o, y + h, z + c * o, x + dx - s * o, y + h, z + dz + c * o, 0.5 + 0.25 * r);
    }
    // To the houses behind
    if (info && r > 0.94) { const [dx, dz] = String(info).split('|').map((v) => Number(v) / 200); k.stamp(extra('shoes', 0), x + dx + s * 0.45, y + 7.5 - 4 * 0.25 * (0.5 + 0.25 * r), z + dz - c * 0.45, a); }
    for (const u of [-5 * r - 1, 6 * r + 1]) cable(b, x, y + 7.1, z, x + c * u + s * 4.2, y + 4.3, z + s * u - c * 4.2, 0.25);
  } else if (kind === 'mural') {
    const [w, y0, h, n] = String(info).split('|').map(Number), b = one;
    panel(b.art, 0, y0, 0.06, w, h, 0, n % 3 === 2 ? picture('poster', n) : picture('mural', n), 0, [0, 0], 0.9);
    if (n % 3 === 2) b.solid.mat(0.6).box(0, 0, 0, 0, y0 - 0.1, 0.02, w + 0.3, h + 0.2, 0.06, 0x2d3133);
  } else if (kind === 'hospital') {
    // Name over the main door, and an H square to the wall
    const [name, width] = String(info).split('|'), W = Math.min(8, Number(width)), h = Math.max(0.5, W / 8), b = one.solid;
    b.mat(0.5).box(0, 0, 0, 0, 3.02, 0.17, W + 0.16, h + 0.14, 0.34, 0xdfe3e4);
    panel(one.art, 0, 3.09, 0.35, W, h, 0, banner(name, '#ffffff', '#1457a8'), 0.9);
    b.mat(0.4, 0.4).box(0, 0, 0, W / 2 - 0.2, 4.6, 0.3, 0.06, 0.06, 0.6, METAL);
    b.mat(0.5).box(0, 0, 0, W / 2 - 0.2, 4.35, 1, 0.14, 1.1, 1.1, 0xdfe3e4);
    for (const t of [-1, 1]) panel(one.art, W / 2 - 0.2 + t * 0.08, 4.4, 1, 1, 1, (t * Math.PI) / 2, picture('hospital'), 1.2);
    // Glass doors under it
    b.mat(0.08, 0.2).box(0, 0, 0, 0, 0, 0.05, 2.6, 2.6, 0.08, 0x26343a);
    b.mat(0.4, 0.5);
    for (const u of [-1.32, 0, 1.32]) b.box(0, 0, 0, u, 0, 0.1, 0.07, 2.66, 0.06, 0xb9c0c3);
    b.box(0, 0, 0, 0, 2.6, 0.1, 2.7, 0.09, 0.08, 0xb9c0c3);
  } else if (kind === 'ward') {
    // Emergency door under its canopy
    const W = Number(info), b = one.solid, H = W / 8;
    b.mat(0.5).box(0, 0, 0, 0, 3.0, 1.1, W, 0.16, 2.2, 0xe4e6e4);
    b.box(0, 0, 0, 0, 2.94, 2.16, W + 0.06, H + 0.14, 0.1, 0xa3151a);
    panel(one.art, 0, 3.01, 2.215, W, H, 0, banner('GUARDIA  ·  AMBULANCIAS', '#b3161b', '#ffffff'), 1.1);
    b.mat(0.4, 0, EMIT.sign).box(0, 0, 0, 0, 2.95, 1.1, W - 1, 0.05, 0.24, 0xf4f6f4);
    b.mat(0.08, 0.2).box(0, 0, 0, 0, 0, 0.05, Math.min(3.6, W - 0.6), 2.7, 0.08, 0x2b3a40);
    b.mat(0.4, 0.5);
    for (const u of [-1, 0, 1]) b.box(0, 0, 0, u * Math.min(1.8, W / 2 - 0.3), 0, 0.1, 0.08, 2.75, 0.06, 0xb9c0c3);
  } else if (kind === 'bay') {
    // Yellow lines and hatching along the kerb
    const n = Number(info), L = n * 7.6, b = one.solid, yellow = 0xe0b020;
    b.mat(0.75);
    for (const q of [-1, 1]) b.slab(0, q * 1.1, 0.018, 0, L, 0.12, yellow);
    for (let i = 0; i <= n; i++) b.slab(-L / 2 + i * 7.6, 0, 0.018, Math.PI / 2, 2.2, 0.12, yellow);
    for (let i = 0; i < n; i++) for (const u of [-0.5, 0.5]) b.slab(-L / 2 + i * 7.6 + (u < 0 ? 0.55 : 7.05), 0, 0.017, 1.1, 2.1, 0.12, yellow);
  } else if (kind === 'helipad') {
    const [top, r] = String(info).split('|').map(Number), b = one.solid, white = 0xf0f0ea;
    y = top;
    b.mat(0.8).lathe(0, 0, [[r, 0], [r, 1.1], [0.001, 1.1]], 28, 0x4f5a5c);
    for (let i = 0; i < 28; i++) { const t = (i / 28) * Math.PI * 2, q = r - 0.7; b.slab(Math.cos(t) * q, Math.sin(t) * q, 1.115, t + Math.PI / 2, q * 0.235, 0.3, white); }
    for (const u of [-1, 1]) b.slab(u * r * 0.2, 0, 1.12, Math.PI / 2, r * 0.8, 0.45, white);
    b.slab(0, 0, 1.12, 0, r * 0.4, 0.45, white);
    b.mat(0.4, 0, EMIT.lamp);
    for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; b.box(Math.cos(t) * (r - 0.15), Math.sin(t) * (r - 0.15), t, 0, 1.1, 0, 0.14, 0.14, 0.14, 0x7fe0a0); }
  } else if (kind === 'pitch') {
    const [l, w, type] = String(info).split('|'), L = Number(l), W = Number(w), b = one.solid, white = 0xe9e7df;
    b.mat(0.7);
    for (const q of [-1, 1]) {
      b.slab(0, (q * W) / 2, 0.19, 0, L, 0.08, white);
      b.slab((q * L) / 2, 0, 0.19, Math.PI / 2, W, 0.08, white);
      b.mat(0.4, 0.3);
      const g = (q * L) / 2;
      if (type === 'goal') { for (const v of [-1.5, 1.5]) b.box(0, 0, 0, g, 0.15, v, 0.09, 2, 0.09, 0xf2f2f2); b.box(0, 0, 0, g, 2.1, 0, 0.09, 0.09, 3.09, 0xf2f2f2); }
      else { b.tube(g, 0, 0.15, 3.1, 0.07, 0x4d5356); b.box(0, 0, 0, g - q * 0.35, 2.9, 0, 0.05, 1, 1.5, 0xf2f2ee); b.lathe(g - q * 0.65, 0, [[0.23, 3.02], [0.23, 3.06]], 12, 0xe8632b); }
    }
    b.mat(0.7).slab(0, 0, 0.19, Math.PI / 2, W, 0.08, white);
  } else return false;
  if (kind === 'pitch' || kind === 'bay') y = 0;
  k.solid.stamp(one.solid, x, kind === 'mural' ? 0.15 : y, z, a);
  k.art.stamp(one.art, x, kind === 'mural' ? 0.15 : y, z, a);
  return true;
}

/** Signs on a post all fall the same way. */
const SAME: Record<string, string> = { hpost: 'sign', taxi: 'sign' };

/**
 * Puts the scenery of a tile down. `far` can be seen from anywhere, `near` only from close by.
 * With `put`, whatever can move is handed over to it instead of being an obstacle for ever.
 */
export function placeDecor(d: TileData, kerb: number, far: Kit, close: (x: number, z: number) => Kit, block: Block, put?: Put): void {
  /** Cables by the posts they hang from. */
  const wires = new Map<string, Piece[]>(), posts: (() => void)[] = [];
  const hang = (x: number, z: number, p: Piece) => { const k = `${Math.round(x * 2)}_${Math.round(z * 2)}`; (wires.get(k) ?? wires.set(k, []).get(k)!).push(p); };
  for (const item of d.d ?? []) {
    const [cx, cz, deg, kind, info] = item, x = cx / 100, z = cz / 100, a = (deg * Math.PI) / 180, m = MODELS[kind];
    const r = hash2(cx, cz);
    // Containers stand on the carriageway where there is room.
    const y = m?.flat || ((kind === 'dump' || kind === 'bell' || kind === 'skip') && (d.r ?? []).some((p) => inPoly(p, cx, cz))) ? 0 : kerb;
    const near = close(x, z), before = near.solid.size;
    // The steel of a scaffolding is seen from afar, its nets only from close by.
    special(kind === 'post' || kind === 'bulbs' ? near : kind === 'scaffold' ? new Kit(far.solid, far.art, near.moving) : far, item, x, y, z, a);
    if (kind === 'scaffold') for (const u of struts(String(info))) {
      const px = x + Math.cos(a) * u - Math.sin(a) * 1.25, pz = z + Math.sin(a) * u + Math.cos(a) * 1.25, from = near.solid.size;
      near.solid.mat(0.4, 0.6).box(px, pz, a, 0, y, 0, 0.05, 2.05, 0.05, 0xa9b0b2).box(px, pz, a, 0, y, 0, 0.18, 0.03, 0.18, 0x8a6a3e);
      if (put) put('strut', px, y, pz, a, [near.solid.since(from)], [[px, pz, 0.06]]); else block(px, pz, 0.06);
    }
    if (kind === 'post') {
      const cables = near.solid.since(before), [dx, dz] = info ? String(info).split('|').map((v) => Number(v) / 100) : [0, 0];
      hang(x, z, cables);
      if (info) hang(x + dx, z + dz, cables);
    }
    if (!m) continue;
    const stone = typeof info === 'string' && info.endsWith('|m');
    const k = m.small ? near : far, n = kind === 'neon' ? Number(info) : kind === 'statue' || kind === 'bust' ? Number(stone) : Math.floor(r * 977) % (m.versions ?? 1) + (kind === 'table' && r > 0.55 ? 3 : 0), one = model(kind, n);
    const s0 = k.solid.size, a0 = k.art.size, m0 = k.moving.size, at = (u: number, v: number): [number, number] => [x + Math.cos(a) * u - Math.sin(a) * v, z + Math.sin(a) * u + Math.cos(a) * v];
    k.stamp(one, x, y, z, a);
    const own = (m.solid ?? []).map(([u, v, q]): [number, number, number] => [...at(u, v), q]), name = SAME[kind] ?? kind, plates: Piece[] = [];
    // The thing itself, then those that stand around it.
    const list = [{ kind: name, x: 0, z: 0, solid: 0, art: 0, moving: 0 }, ...one.marks];
    list.forEach((o, i) => {
      const next = list[i + 1] ?? { solid: one.solid.size, art: one.art.size, moving: one.moving.size }, [px, pz] = i ? at(o.x, o.z) : [x, z];
      const rounds = i ? [[px, pz, STUFF[o.kind].foot!] as [number, number, number]] : own;
      if (next.solid === o.solid && next.art === o.art && next.moving === o.moving) { if (!i) for (const q of rounds) block(...q); return; }
      if (!put || !STUFF[o.kind]) { for (const q of rounds) block(...q); return; }
      const pieces = [{ slot: k.solid.slot, from: s0 + o.solid, count: next.solid - o.solid }, { slot: k.art.slot, from: a0 + o.art, count: next.art - o.art }, { slot: k.moving.slot, from: m0 + o.moving, count: next.moving - o.moving }].filter((p) => p.count);
      const go = () => put(o.kind, px, y, pz, a, i ? pieces : [...pieces, ...plates], rounds, kind === 'post' ? wires.get(`${Math.round(x * 2)}_${Math.round(z * 2)}`) : undefined);
      posts.push(go);
    });
    if ((kind === 'statue' || kind === 'sculpture' || kind === 'bust' || kind === 'plaque') && typeof info === 'string' && info.length > 2) {
      const t = new MeshBuilder();
      if (kind === 'plaque') panel(t, 0, 0.5, 0.266, 0.54, 0.14, 0, label(info.slice(0, -2), '#5b4d2a', '#f0e6c0'));
      else panel(t, 0, 0.8, kind === 'bust' ? 0.23 : 0.43, kind === 'bust' ? 0.46 : 0.8, kind === 'bust' ? 0.1 : 0.16, 0, label(info.slice(0, -2), '#5b4d2a', '#f0e6c0'));
      const from = near.art.size;
      near.art.stamp(t, x, y, z, a);
      plates.push(near.art.since(from));
    }
  }
  for (const go of posts) go();
}

/** What people hang on their balconies and keep on their roofs: all invented. */
export function dressBuildings(balconies: { x: number; y: number; z: number; nx: number; nz: number }[], d: TileData, kerb: number, near: (x: number, z: number) => Kit): void {
  for (const p of balconies) {
    const r = hash2(Math.round(p.x * 100), Math.round((p.z + p.y * 7) * 100)), n = Math.floor(r * 4000), a = Math.atan2(-p.nx, p.nz);
    const hang = (kind: string, k: number, out: number, size = 1) => near(p.x, p.z).stamp(model(kind, k), p.x + p.nx * out, p.y, p.z + p.nz * out, a, size);
    if (r < 0.24) hang('balcony', n % 4, 0.45, 0.9);
    else if (r < 0.34) hang('washing', n % 2, 0.45, 0.9);
    else if (r < 0.375) hang('colours', n % 4, 0.9);
    else if (r < 0.4) hang('notice', n % 4, 0.9);
  }
  for (const b of d.b ?? []) {
    const g = b.p[0], n = g.length;
    if (b.c % 5 < 2 && n >= 8) {
      // Two metres in from the first corner
      const i = (b.c % (n / 2)) * 2;
      let x = 0, z = 0;
      for (let k = 0; k < n; k += 2) { x += (g[k] * 2) / n; z += (g[k + 1] * 2) / n; }
      const l = Math.hypot(g[i] - x, g[i + 1] - z), t = Math.max(0, 1 - 160 / l), px = x + (g[i] - x) * t, pz = z + (g[i + 1] - z) * t;
      if (inPoly(b.p, px, pz)) near(px / 100, pz / 100).stamp(model(b.c % 7 < 3 ? 'turbine' : 'dish', 0), px / 100, b.h + kerb, pz / 100, b.c);
      continue;
    }
    // Along the front, where it shows from the street
    const r = hash2(b.c, n);
    if (r > 0.42) continue;
    for (let i = 0; i < n; i += 2) {
      const ax = g[i], az = g[i + 1], bx = g[(i + 2) % n], bz = g[(i + 3) % n], l = Math.hypot(bx - ax, bz - az);
      if (b.e[i / 2] !== '2' || l < 480) continue;
      const ux = (bx - ax) / l, uz = (bz - az) / l, at = (u: number, v: number): [number, number] => [(ax + bx) / 2 + ux * u - uz * v, (az + bz) / 2 + uz * u + ux * v];
      if (![[-190, 40], [190, 40], [-190, 270], [190, 270]].every(([u, v]) => inPoly(b.p, ...at(u, v)))) break;
      const [x, z] = at(0, 155), kind = r < 0.16 ? 'line' : r < 0.26 ? 'terrace' : r < 0.33 ? 'heater' : 'grill';
      near(x / 100, z / 100).stamp(model(kind, b.c % (MODELS[kind].versions ?? 1)), x / 100, b.h + kerb, z / 100, Math.atan2(uz, ux) + Math.PI);
      break;
    }
  }
}

/** Manhole covers, patches of fresh asphalt, plates of the water and gas companies: all invented. */
export function groundDetails(roads: Road[], size: number, ox: number, oz: number, kerb: number, clear: (r: Road, x: number, z: number, margin: number) => boolean, near: (x: number, z: number) => Kit): void {
  for (const r of roads) {
    if (r.cls === 'service' || r.width < 5) continue;
    walkLine(r.pts, r.length, 7, 9, 5, (cx, cz, a) => {
      if (cx < ox || cz < oz || cx >= ox + size || cz >= oz + size || !clear(r, cx, cz, 4)) return;
      const q = hash2(Math.round(cx * 10), Math.round(cz * 10)), t = hash2(Math.round(cz * 10), Math.round(cx * 7)), at = (o: number, s = 0): [number, number] => [cx - Math.sin(a) * o + Math.cos(a) * s - ox, cz + Math.cos(a) * o + Math.sin(a) * s - oz];
      const b = near(cx - ox, cz - oz).solid, side = (t - 0.5) * (r.width - 3.4);
      if (q < 0.3) {
        // Round cover in its ring
        const [x, z] = at(side);
        b.mat(0.7, 0.5).lathe(x, z, [[0.4, 0.008], [0.33, 0.014], [0.001, 0.014]], 12, 0x3b3a38);
        for (let i = -2; i <= 2; i++) b.slab(...at(side + i * 0.11), 0.017, a, 0.52 - Math.abs(i) * 0.09, 0.035, 0x5a5854);
      } else if (q < 0.62) {
        // Trench filled again, along or across the street
        const along_ = t > 0.3, l = along_ ? 1.5 + 5 * t : r.width * 0.8;
        b.mat(0.93).slab(...at(along_ ? side : 0), 0.007, a + (along_ ? 0 : Math.PI / 2), l, 0.7 + 0.5 * t, [0x2c2c2d, 0x3a3a3b, 0x56544f][Math.floor(q * 100) % 3]);
      }
      // Plates in the pavement, towards the houses
      const o = (r.width / 2 + 1.1 + 0.9 * t) * (q < 0.5 ? 1 : -1), [x, z] = at(o, 3 * t);
      if (t < 0.75) { b.mat(0.55, 0.6).slab(x, z, kerb + 0.006, a, 0.36 + 0.3 * q, 0.34, 0x4a4b4a); b.slab(x, z, kerb + 0.009, a, 0.28 + 0.3 * q, 0.26, [0x6b6c69, 0x2f5f9a, 0x7a7466][Math.floor(t * 90) % 3]); }
    });
  }
}

/** Square of earth left open in the pavement around each street tree. */
export function treePits(d: TileData, ox: number, oz: number, kerb: number, net: RoadNetwork, near: (x: number, z: number) => Kit): void {
  for (const [cx, cz, , kind] of d.t ?? []) {
    const x = cx / 100, z = cz / 100, hit = net.nearest(ox + x, oz + z, (r) => r.cls !== 'service');
    if (!hit || hit.distance > hit.road.width / 2 + 1.6) continue;
    const b = near(x, z).solid, r = hash2(cx, cz);
    b.mat(0.95).slab(x, z, kerb + 0.012, hit.angle, 1, 0.9, 0x3a2c21);
    // Petals and dead leaves around the trunk; some neighbours plant flowers there.
    const fallen = kind === 3 ? [0x8d78c2, 0xa08ad0] : kind === 11 || kind === 13 ? [0xc06a90, 0xd08aa8] : [0xb08a3c, 0x8a6a30, 0x7f8f3a];
    b.mat(0.9);
    for (let i = 0; i < (kind === 3 ? 22 : 11); i++) { const t = i * 2.4 + r * 6, q = 0.25 + 0.95 * hash2(i, cx), u = Math.cos(t) * q * 1.3, v = Math.sin(t) * q * 0.62, c = Math.cos(hit.angle), s = Math.sin(hit.angle); b.slab(x + c * u - s * v, z + s * u + c * v, kerb + 0.066 + 0.0006 * i, t, 0.1, 0.055, fallen[i % fallen.length]); }
    if (r < 0.16) for (const s of [-0.36, 0.36]) plant(b, x + Math.cos(hit.angle) * s, kerb, z + Math.sin(hit.angle) * s, 0.15, 0.3, cx + (s > 0 ? 1 : 0), [0, 0xe23b4e, 0xf2b705, 0xf7f3ea][Math.abs(cx) % 4]);
    for (const s of [-1, 1]) {
      b.mat(0.9).box(x, z, hit.angle, 0, kerb - 0.02, s * 0.5, 1.16, 0.06, 0.1, 0xa39d92);
      b.box(x, z, hit.angle, s * 0.53, kerb - 0.02, 0, 0.1, 0.06, 0.9, 0xa39d92);
    }
  }
}

/** Railings of the squares. */
export function railings(d: TileData, kerb: number, near: (x: number, z: number) => Kit, wall: (ax: number, az: number, bx: number, bz: number, piece: Piece) => void): void {
  for (const l of d.v ?? [])
    for (let i = 2; i < l.length; i += 2) {
      const ax = l[i - 2] / 100, az = l[i - 1] / 100, bx = l[i] / 100, bz = l[i + 1] / 100, n = Math.hypot(bx - ax, bz - az), a = Math.atan2(bz - az, bx - ax);
      if (n < 0.05) continue;
      const b = near((ax + bx) / 2, (az + bz) / 2).solid;
      b.mat(0.5, 0.4);
      // One panel after the other: each can be torn down by itself.
      const count = Math.max(1, Math.round(n / 2.5)), w = n / count;
      for (let k = 0; k < count; k++) {
        const from = b.size, at = (s: number): [number, number] => [ax + Math.cos(a) * s, az + Math.sin(a) * s];
        for (const y of [0.15, 1.35]) b.box(ax, az, a, (k + 0.5) * w, kerb + y, 0, w, 0.05, 0.05, 0x1f3a2c);
        for (let s = 0.14; s < w - 0.05; s += 0.14) b.box(ax, az, a, k * w + s, kerb, 0, 0.02, 1.55, 0.02, 0x1f3a2c);
        b.box(ax, az, a, k * w, kerb, 0, 0.08, 1.65, 0.08, 0x1f3a2c);
        wall(...at(k * w), ...at((k + 1) * w), b.since(from));
      }
    }
}

/** Protected cycle lanes: their streets are real, the width and the drawing are typical.
 * On the avenues they take the left lane, and stay green all the way through the crossings. */
export function cycleLanes(roads: Road[], size: number, ox: number, oz: number, clear: (r: Road, x: number, z: number, margin: number) => boolean, paint: MeshBuilder, solid: MeshBuilder): void {
  for (const r of roads) {
    const side = bikeSide(r);
    if (!side) continue;
    const wide = bikeWidth(r), inner = (r.width / 2 - wide) * side, mid = (r.width / 2 - (wide - 0.25) / 2) * side;
    let n = 0;
    walkLine(r.pts, r.length, 1, 2, 0.5, (cx, cz, a) => {
      const at = (o: number): [number, number] => [cx - Math.sin(a) * o - ox, cz + Math.cos(a) * o - oz];
      const k = n++;
      if (cx < ox || cz < oz || cx >= ox + size || cz >= oz + size || (r.bikeBoth && !clear(r, cx, cz, 1.5))) return;
      const inside = clear(r, cx, cz, 7);
      if (!inside) { paint.slab(...at(mid), 0.012, a, 2.02, wide - 0.35, 0x3d7d55); return; }
      solid.mat(0.85).box(...at(inner + side * 0.14), a, 0, 0, 0, 1.55, 0.13, 0.24, k % 2 ? 0xa9a59b : 0xd0a92c);
      if (k % 2 && r.bikeBoth) paint.slab(...at(mid), 0.014, a, 1.1, 0.09, 0xe2b33c);
      if (k % 12 === 4) {
        // Bicycle painted on the ground
        const [x, z] = at(mid - (r.bikeBoth ? side * 0.55 : 0)), w = 0xe9e7df;
        for (const o of [-0.42, 0.42]) for (let i = 0; i < 8; i++) { const t = (i / 8) * 6.283; paint.slab(x + Math.cos(a) * (o + Math.cos(t) * 0.27) - Math.sin(a) * Math.sin(t) * 0.27, z + Math.sin(a) * (o + Math.cos(t) * 0.27) + Math.cos(a) * Math.sin(t) * 0.27, 0.016, a + t + Math.PI / 2, 0.22, 0.06, w); }
        paint.slab(x, z, 0.016, a + 0.5, 0.8, 0.06, w);
        paint.slab(x, z, 0.016, a - 0.5, 0.8, 0.06, w);
      }
    });
  }
}
