import { hash2 } from '../map/geo';
import { type Cell, label, picture } from './art';
import type { MeshBuilder } from './geometry';
import { Kit, METAL, type Model, panel, plant, STEEL, STONE, WOOD } from './kit';

/** One square of a picture divided in n × n, counted from the top left. */
export const part = ([u0, v0, u1, v1]: Cell, i: number, n = 2): Cell => {
  const w = (u1 - u0) / n, h = (v1 - v0) / n, x = i % n, y = n - 1 - Math.floor(i / n);
  return [u0 + w * x + w * 0.01, v0 + h * y + h * 0.01, u0 + w * (x + 1) - w * 0.01, v0 + h * (y + 1) - h * 0.01];
};
/** One band of a picture cut in n from top to bottom. */
const band = ([u0, v0, u1, v1]: Cell, i: number, n: number): Cell => [u0, v1 - ((v1 - v0) * (i + 1)) / n, u1, v1 - ((v1 - v0) * i) / n];

type P3 = [number, number, number];
const X: P3 = [1, 0, 0], Y: P3 = [0, 1, 0], Z: P3 = [0, 0, 1];
/** Seen from both sides. */
const both = (b: MeshBuilder, q: P3[], hex: number) => { b.quad(q, hex); b.quad([...q].reverse(), hex); };
/** Round wheel in the plane of x and y. */
function round(b: MeshBuilder, x: number, z: number, r: number): void {
  const N = 10;
  for (const [q, hex, w] of [[r, 0x1b1b1c, 0.025], [r * 0.78, 0x9aa1a3, 0.028], [r * 0.7, 0x2c2e30, 0.03]]) {
    b.mat(0.6);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 6.2832, c = ((i + 1) / N) * 6.2832, p = [x + Math.cos(a) * q, r + Math.sin(a) * q], o = [x + Math.cos(c) * q, r + Math.sin(c) * q];
      b.quad([[x, r, z + w], [p[0], p[1], z + w], [o[0], o[1], z + w], [o[0], o[1], z + w]], hex);
      b.quad([[x, r, z - w], [o[0], o[1], z - w], [p[0], p[1], z - w], [p[0], p[1], z - w]], hex);
      if (q === r) b.quad([[p[0], p[1], z + w], [p[0], p[1], z - w], [o[0], o[1], z - w], [o[0], o[1], z + w]], hex);
    }
  }
}
const CLOTH = [0xf2f2ee, 0x3b6ea8, 0xc8433a, 0x6f8f5a, 0xe8d9a8, 0x22262c, 0xd98fa6, 0x7a5aa0];
const pick = <T>(l: readonly T[], n: number): T => l[((n % l.length) + l.length) % l.length];

/** Pleated cone of an umbrella or a marquee, in two colours. */
function canopy(b: MeshBuilder, x: number, z: number, y: number, r: number, h: number, sides: number, one: number, two: number, drop = 0.16): void {
  b.mat(0.85);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * 6.2832, c = ((i + 1) / sides) * 6.2832, hex = i % 2 ? two : one;
    const p: P3 = [x + Math.cos(a) * r, y, z + Math.sin(a) * r], q: P3 = [x + Math.cos(c) * r, y, z + Math.sin(c) * r], top: P3 = [x, y + h, z];
    b.quad([q, p, top, top], hex);
    b.quad([p, q, top, top], hex);
    both(b, [[p[0], y - drop, p[2]], [q[0], y - drop, q[2]], q, p], hex);
  }
}

/** A light garland from -w/2 to w/2, which hangs at z and swings with the wind. */
function bulbs(k: Kit, w: number, y: number, z: number, sag: number): void {
  const n = Math.max(3, Math.round(w / 0.45)), at = (t: number) => y - sag * 4 * t * (1 - t);
  k.anim({ at: [0, y, z], axis: X, swing: 0.1, speed: 1.9, wind: 1 }, (b) => {
    b.mat(0.8);
    for (let i = 0; i < n; i++) { const t = i / n, u = (i + 1) / n; b.quad([[(t - 0.5) * w, at(t), z], [(u - 0.5) * w, at(u), z], [(u - 0.5) * w, at(u) + 0.02, z], [(t - 0.5) * w, at(t) + 0.02, z]], 0x1a1a1a); }
  }, (b) => {
    const from = b.size;
    for (let i = 0; i < n; i++) for (const r of [0, Math.PI / 2]) panel(b, ((i + 0.5) / n - 0.5) * w, at((i + 0.5) / n) - 0.1, z, 0.075, 0.1, r, picture('plain'), 3.2);
    for (let i = from; i < b.size; i++) { b.col[i * 3] = 1; b.col[i * 3 + 1] = 0.74; b.col[i * 3 + 2] = 0.36; }
  });
}

/** Everything added to make the streets livelier. All of it is invented, but for the merry-go-rounds. */
export const EXTRAS: Record<string, Model> = {
  // ------------------------------------------------------------- pavements
  /** Old red pillar box. */
  mailbox: {
    solid: [[0, 0, 0.26]],
    draw: ({ solid: b, art }) => {
      b.mat(0.4, 0.2).lathe(0, 0, [[0.27, 0], [0.27, 0.16], [0.22, 0.2]], 14, 0x17181a).lathe(0, 0, [[0.22, 0.2], [0.22, 1.32], [0.27, 1.36], [0.27, 1.42], [0.2, 1.5], [0.001, 1.58]], 14, 0xb5161b);
      b.box(0, 0, 0, 0, 1.14, 0.2, 0.24, 0.06, 0.05, 0x0a0a0a);
      panel(art, 0, 0.72, 0.226, 0.24, 0.2, 0, label('CORREO', '#b5161b', '#f2e6c8'));
    },
  },
  /** Traffic signs: no parking, school, speed limit, bus stop ahead. */
  psign: {
    versions: 4, small: true, solid: [[0, 0, 0.08]],
    draw: ({ solid: b, art }, n) => {
      b.mat(0.4, 0.6).tube(0, 0, 0, 2.75, 0.03, STEEL, 6);
      for (const t of [0, 1]) panel(art, 0, 2.05, t ? -0.034 : 0.034, 0.62, 0.62, t ? Math.PI : 0, t ? part(picture('signs'), 3) : part(picture('signs'), n % 3));
      if (n === 3) panel(art, 0, 1.8, 0.034, 0.56, 0.2, 0, label('8 A 20 h', '#f5f5f5', '#111111'));
    },
  },
  /** Rubbish put out at the foot of a tree. */
  bags: {
    versions: 4, small: true,
    draw: (k, n) => {
      for (let i = 0; i < 2 + (n % 3); i++) {
        const x = -0.35 + i * 0.36, z = 0.14 * (i % 2), r = 0.18 + 0.05 * hash2(i, n);
        k.mark('bag', x, z);
        k.solid.mat(0.35).lathe(x, z, [[r * 0.8, 0], [r, r * 0.7], [r * 0.7, r * 1.5], [r * 0.15, r * 1.9], [r * 0.3, r * 2.2]], 7, pick([0x15171a, 0x3e7a48, 0xdfe2e0, 0x2a2d30], i + n));
      }
      if (n > 1) { k.mark('carton', 0.05, -0.34); k.solid.mat(0.9).box(0.05, -0.34, 0.4, 0, 0, 0, 0.46, 0.34, 0.3, 0xa9814f).slab(0.05, -0.34, 0.345, 0.4, 0.4, 0.03, 0xd8c79a); }
    },
  },
  /** Cart of those who collect cardboard. */
  barrow: {
    small: true, solid: [[-0.4, 0, 0.4], [0.4, 0, 0.4]],
    draw: ({ solid: b }) => {
      b.mat(0.5, 0.5);
      for (const s of [-1, 1]) { b.box(0, 0, 0, 0.1, 0.42, s * 0.4, 2, 0.05, 0.05, 0x4a5a66); round(b, -0.1, s * 0.48, 0.28); }
      b.mat(0.9).box(0, 0, 0, -0.15, 0.48, 0, 1.3, 0.06, 0.8, 0x6b5336);
      for (let i = 0; i < 6; i++) b.box(0, 0, 0.06 * (i % 3) - 0.06, -0.15, 0.54 + i * 0.14, 0, 1.15 - 0.05 * i, 0.12, 0.74, [0xa9814f, 0xb89260, 0x96713f][i % 3]);
      for (const x of [-0.78, 0.48]) b.mat(0.8).box(0, 0, 0, x, 0.48, 0, 0.05, 1, 0.78, 0xd8d8d2);
    },
  },
  /** Pavement being mended: barriers, cones, a heap of sand, lamps that blink. */
  works: {
    small: true, solid: [[0, 0, 0.5]],
    draw: (k) => {
      const b = k.solid;
      b.mat(0.95).slab(0, 0, 0.012, 0, 1.7, 0.95, 0x4f4032);
      b.lathe(0.2, 0.05, [[0.55, 0], [0.4, 0.2], [0.14, 0.4], [0.001, 0.44]], 9, 0xb89c6c);
      for (let i = 0; i < 5; i++) b.box(-0.55, -0.15 + 0.07 * (i % 2), i * 0.3, 0, i * 0.055, 0, 0.3, 0.05, 0.3, 0xa39d92);
      for (const x of [-1.1, 1.1]) {
        k.mark('barrier', x, 0);
        for (const z of [-0.45, 0.45]) b.mat(0.5).box(0, 0, 0, x, 0, z, 0.3, 0.05, 0.06, 0x2b2b2b).box(0, 0, 0, x, 0, z, 0.05, 1, 0.05, 0xe86a1c);
        for (let i = 0; i < 6; i++) b.box(0, 0, 0, x, 0.68, -0.42 + i * 0.168, 0.03, 0.24, 0.168, i % 2 ? 0xf4f4f0 : 0xe2531a);
        k.anim({ at: [x, 1, 0.45], axis: Y, speed: 0 }, undefined, (m) => { const f = m.size; for (const r of [0, Math.PI / 2]) panel(m, x, 1, 0.45, 0.13, 0.15, r, picture('plain'), -7); for (let i = f; i < m.size; i++) { m.col[i * 3 + 1] = 0.45; m.col[i * 3 + 2] = 0.04; } });
      }
      for (const [x, z] of [[-0.5, 0.62], [0.55, 0.62]]) {
        k.mark('cone', x, z);
        b.mat(0.55).box(0, 0, 0, x, 0, z, 0.32, 0.03, 0.32, 0xd9480f).lathe(x, z, [[0.13, 0.03], [0.085, 0.3]], 8, 0xe2531a).lathe(x, z, [[0.085, 0.3], [0.062, 0.44]], 8, 0xf4f4f0).lathe(x, z, [[0.062, 0.44], [0.03, 0.62], [0.001, 0.63]], 8, 0xe2531a);
      }
    },
  },
  /** Skip for rubble, left along the kerb where cars park. */
  skip: {
    versions: 3, solid: [[-1.1, 0, 0.8], [0, 0, 0.85], [1.1, 0, 0.8]],
    draw: ({ solid: b, art }, n) => {
      const hex = [0xe0a81c, 0xc2521d, 0x2f6a9a][n], L = 1.7, W = 0.85;
      b.mat(0.6, 0.3);
      const low = 1.2, at = (x: number, y: number, z: number): P3 => [x, y, z];
      for (const s of [-1, 1]) {
        both(b, [at(-low, 0.12, s * W), at(low, 0.12, s * W), at(L, 1.15, s * W), at(-L, 1.15, s * W)], hex);
        both(b, [at(s * low, 0.12, -W), at(s * low, 0.12, W), at(s * L, 1.15, W), at(s * L, 1.15, -W)], hex);
        b.box(0, 0, 0, 0, 1.12, s * W, 2 * L + 0.1, 0.1, 0.1, hex);
        b.box(0, 0, 0, s * L, 1.12, 0, 0.1, 0.1, 2 * W, hex);
        for (const x of [-0.7, 0.7]) b.box(0, 0, 0, x, 0.14, s * (W + 0.03), 0.1, 1, 0.06, hex);
        panel(art, 0, 0.5, s * (W + 0.02), 1.15, 0.3, s > 0 ? 0 : Math.PI, label(['VOLQUETES DEL OESTE', 'EL TANO', 'CONTENEDORES SUR'][n], ['#e0a81c', '#c2521d', '#2f6a9a'][n], n ? '#ffffff' : '#111111'));
      }
      b.mat(0.5).box(0, 0, 0, 0, 0.02, 0, 2.3, 0.1, 1.5, 0x26282a);
      b.mat(0.95).lathe(0, 0, [[0.84, 0.95], [0.6, 1.2], [0.001, 1.32]], 9, 0x8f877b);
      for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.25 + 0.9 * hash2(i, n); b.box(Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.68, a, 0, 0.95, 0, 0.3 + 0.3 * hash2(n, i), 0.14 + 0.16 * hash2(i, 3), 0.2, pick([0x9a4a30, 0xb9b2a4, 0xcfc8ba, 0x7d5d38, 0x8f877b], i)); }
      b.box(0.5, 0.1, 0.4, 0, 1.15, 0, 1.7, 0.05, 0.14, 0x8a6138);
    },
  },
  /** Sugared peanuts on a tricycle, under a parasol. */
  cart: {
    versions: 3, small: true, solid: [[-0.5, 0, 0.45], [0.5, 0, 0.45]],
    draw: (k, n) => {
      const b = k.solid, [name, bg, one] = pick([['GARRAPIÑADA', '#b5161b', 0xb5161b], ['PANCHOS', '#f2b705', 0xf2b705], ['POCHOCLO', '#1d5fa8', 0x1d5fa8]] as const, n);
      b.mat(0.45, 0.2).box(0, 0, 0, 0, 0.42, 0, 1.45, 0.55, 0.72, 0xe9e5da).box(0, 0, 0, 0, 0.97, 0, 1.55, 0.05, 0.82, STEEL);
      for (const s of [-1, 1]) { round(b, -0.45, s * 0.42, 0.25); round(b, 0.45, s * 0.42, 0.25); panel(k.art, 0, 0.56, s * 0.365, 1.3, 0.28, s > 0 ? 0 : Math.PI, label(name, bg, n === 1 ? '#111111' : '#ffffff'), 0.5); }
      b.mat(0.25, 0.7).lathe(-0.35, 0, [[0.2, 1.02], [0.26, 1.16], [0.24, 1.16], [0.001, 1.08]], 12, 0xb87333);
      b.mat(0.7); for (let i = 0; i < 9; i++) b.lathe(0.1 + (i % 3) * 0.17, -0.2 + Math.floor(i / 3) * 0.18, [[0.045, 1.02], [0.06, 1.2], [0.001, 1.22]], 5, pick([0x8a3a1a, 0xf4ead5, 0xc8102e], i));
      b.mat(0.5, 0.5).tube(0.72, 0, 0.5, 1.95, 0.02, METAL, 6);
      b.mat(0.6).box(0, 0, 0, -0.95, 0.86, 0, 0.5, 0.05, 0.05, 0x22262a);
      k.anim({ at: [0.72, 1.1, 0], axis: X, swing: 0.05, speed: 2.1, wind: 1 }, (m) => canopy(m, 0.4, 0, 2.2, 0.95, 0.35, 10, one, 0xf4f1e6));
    },
  },
  // ---------------------------------------------------------------- shops
  /** Row of lights over a terrace; its width comes with it. */
  bulbs: { small: true, draw: () => {} },
  /** Ice creams and drinks by the door of a kiosk. */
  icebox: {
    versions: 2, small: true, solid: [[0, 0, 0.36]],
    draw: ({ solid: b, art }, n) => {
      if (n) { b.mat(0.35, 0.2).box(0, 0, 0, 0, 0, 0, 0.66, 1.9, 0.6, 0xb5161b); panel(art, 0, 0.3, 0.305, 0.56, 1.25, 0, part(picture('snacks'), 0), 1.2, [0, 0], 0.1); panel(art, 0, 1.6, 0.305, 0.6, 0.22, 0, label('BIEN FRÍA', '#b5161b', '#ffffff'), 1); }
      else { b.mat(0.35).box(0, 0, 0, 0, 0.06, 0, 1.05, 0.8, 0.62, 0xf1f2ef).box(0, 0, 0, 0, 0.86, 0, 1.0, 0.04, 0.56, 0x7f9aa5); panel(art, 0, 0.14, 0.315, 0.98, 0.62, 0, part(picture('snacks'), 1), 0.4); }
    },
  },
  /** Brooms, buckets and a ladder in front of a hardware store. */
  tools: {
    small: true,
    draw: (k) => {
      const b = k.solid;
      for (let i = 0; i < 3; i++) { const x = -0.5 + i * 0.3; k.mark('pot', x, 0.16); b.mat(0.45).lathe(x, 0.16, [[0.11, 0], [0.15, 0.27], [0.14, 0.27], [0.001, 0.04]], 10, [0xc8102e, 0x1d5fa8, 0xf2b705][i]); }
      k.mark('broom', 0.25, -0.1);
      for (let i = 0; i < 4; i++) { const x = 0.15 + i * 0.13; b.mat(0.7).box(0, 0, 0, x, 0.3, -0.12, 0.025, 1.15, 0.025, WOOD).box(0, 0, 0, x, 0.05, -0.12, 0.11, 0.27, 0.06, [0xd9c16a, 0x2f8a4c, 0xc8102e, 0xd9c16a][i]); }
      k.mark('broom', 0.85, -0.14);
      b.mat(0.4, 0.6); for (const s of [-0.19, 0.19]) b.box(0, 0, 0, 0.85 + s, 0, -0.14, 0.04, 2, 0.07, 0xc9ced0); for (let i = 1; i < 7; i++) b.box(0, 0, 0, 0.85, i * 0.28, -0.14, 0.36, 0.03, 0.05, 0xc9ced0);
    },
  },
  /** Clothes on a rail. */
  rail: {
    versions: 2, small: true, solid: [[-0.4, 0, 0.14], [0.4, 0, 0.14]],
    draw: (k, n) => {
      const b = k.solid;
      b.mat(0.35, 0.8).box(0, 0, 0, 0, 1.48, 0, 1.3, 0.03, 0.03, STEEL);
      for (const s of [-0.62, 0.62]) b.box(0, 0, 0, s, 0.05, 0, 0.03, 1.45, 0.03, STEEL).box(0, 0, 0, s, 0, 0, 0.04, 0.05, 0.5, METAL);
      for (let i = 0; i < 9; i++) { const x = -0.52 + i * 0.13, h = 0.62 + 0.16 * hash2(i, n); k.anim({ at: [x, 1.49, 0], axis: [1, 0, 0], swing: 0.07, speed: 2.3, phase: i * 0.5, wind: 1 }, (m) => m.mat(0.9).box(0, 0, 0, x, 1.45 - h, 0, 0.06, h, 0.4, pick(CLOTH, i * 3 + n))); }
    },
  },
  /** Second-hand books. */
  books: {
    small: true, solid: [[-0.35, 0, 0.3], [0.35, 0, 0.3]],
    draw: ({ solid: b, art }) => {
      b.mat(0.8).box(0, 0, 0, 0, 0, 0, 1.3, 0.72, 0.55, 0x6b4a2c).box(0, 0, 0, 0, 0.72, 0, 1.36, 0.05, 0.6, 0x7d5836);
      for (let i = 0; i < 22; i++) b.box(0, 0, 0, -0.6 + i * 0.057, 0.77, -0.12, 0.05, 0.18 + 0.07 * hash2(i, 5), 0.17, pick([0x7a1f1f, 0x1f4a35, 0x23406a, 0xcfc4a8, 0x8a5a20, 0xe9e6dc, 0x3a2a4a], i * 5));
      for (let i = 0; i < 5; i++) b.box(-0.5 + i * 0.25, 0.14, 0.2 * (i % 3) - 0.2, 0, 0.77, 0, 0.17, 0.03 + 0.03 * (i % 3), 0.22, pick([0xc8433a, 0xe8d9a8, 0x3b6ea8, 0xf2f2ee], i));
      panel(art, 0, 0.3, 0.28, 0.9, 0.24, 0, label('LIBROS USADOS', '#f4ead5', '#5b2a1a'));
    },
  },
  /** Balloons by the door of a toy shop. */
  balloons: {
    versions: 2, small: true,
    draw: (k, n) => {
      k.solid.mat(0.8).box(0, 0, 0, 0, 0, 0, 0.16, 0.14, 0.16, 0x444444);
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, r = i ? 0.16 : 0, x = Math.cos(a) * r, z = Math.sin(a) * r, y = 1.5 + 0.13 * i;
        k.anim({ at: [0, 0.1, 0], axis: i % 2 ? X : Z, swing: 0.14, speed: 1.5 + i * 0.13, phase: i, wind: 0.8 }, (b) => b.mat(0.25).lathe(x, z, [[0.02, y - 0.17], [0.12, y - 0.05], [0.14, y + 0.05], [0.09, y + 0.15], [0.001, y + 0.18]], 8, pick([0xc8102e, 0xf2b705, 0x1d5fa8, 0x3aa76d, 0xd86aa8], i + n)).box(0, 0, 0, x / 2, 0.14, z / 2, 0.006, y - 0.3, 0.006, 0xeeeeee));
      }
    },
  },
  /** Turning pole of a barber. */
  barber: {
    small: true,
    draw: (k) => {
      k.solid.mat(0.3, 0.7).box(0, 0, 0, 0, 2.3, 0.1, 0.06, 0.05, 0.22, STEEL).tube(0, 0.22, 2.02, 0.08, 0.1, STEEL, 10).tube(0, 0.22, 2.72, 0.08, 0.1, STEEL, 10);
      k.anim({ at: [0, 0, 0.22], axis: Y, speed: 2.2 }, undefined, (b) => {
        const S = 9, N = 9;
        for (let j = 0; j < N; j++) for (let i = 0; i < S; i++) {
          const a = (i / S + j / N) * 6.2832, c = ((i + 1) / S + j / N) * 6.2832, e = 6.2832 / N, y = 2.1 + (j / N) * 0.62, h = 0.62 / N, r = 0.075;
          const q: P3[] = [[Math.cos(a) * r, y, 0.22 + Math.sin(a) * r], [Math.cos(c) * r, y, 0.22 + Math.sin(c) * r], [Math.cos(c + e) * r, y + h, 0.22 + Math.sin(c + e) * r], [Math.cos(a + e) * r, y + h, 0.22 + Math.sin(a + e) * r]];
          const f = b.size;
          b.mat(0.3).quad(q.reverse(), [0xc8102e, 0xf6f6f2, 0x1d4fa0][i % 3]);
          const [u0, v0, u1, v1] = picture('plain');
          for (let t = f; t < b.size; t++) { b.uv[t * 2] = (u0 + u1) / 2; b.uv[t * 2 + 1] = (v0 + v1) / 2; b.surf[t * 3 + 1] = 0; b.surf[t * 3 + 2] = 0.9; }
        }
      });
    },
  },
  /** Neon word over a door, which blinks. */
  neon: {
    versions: 4, small: true,
    draw: (k, n) => {
      const [t, bg, fg] = pick([['ABIERTO', '#0c0f14', '#ff4a3a'], ['COMIDAS', '#0c0f14', '#ffb52e'], ['OFERTAS', '#0c0f14', '#4ad4ff'], ['KIOSCO 24 h', '#0c0f14', '#7dff6a']] as const, n);
      k.solid.mat(0.5).box(0, 0, 0, 0, 1.96, 0.1, 1.3, 0.3, 0.06, 0x14161a);
      k.anim({ at: [0, 2.2, 0], axis: Y, speed: 0 }, undefined, (b) => panel(b, 0, 1.99, 0.135, 1.24, 0.24, 0, label(t, bg, fg), n % 2 ? -3.4 : 3.4));
    },
  },
  /** Worn tyres outside a garage. */
  tyres: {
    small: true,
    draw: (k) => { for (const [x, m] of [[-0.35, 4], [0.35, 3]]) { k.mark('tyre', x, 0); for (let i = 0; i < m; i++) k.solid.mat(0.9).lathe(x + 0.02 * (i % 2), 0, [[0.19, 0.02 + i * 0.2], [0.31, 0.01 + i * 0.2], [0.33, 0.1 + i * 0.2], [0.31, 0.19 + i * 0.2], [0.19, 0.18 + i * 0.2], [0.17, 0.1 + i * 0.2]], 12, i % 2 ? 0x1b1b1c : 0x242425); } },
  },
  /** Bags of food in front of a pet shop. */
  sacks: {
    small: true,
    draw: (k) => { for (let i = 0; i < 4; i++) { const x = -0.45 + i * 0.3; k.mark('sack', x, 0); k.solid.mat(0.7).box(x, 0, 0.12 * (i % 3) - 0.12, 0, 0, 0, 0.27, 0.55 + 0.06 * (i % 2), 0.16, pick([0xc8433a, 0xe8b020, 0x2f6b46, 0x3b6ea8], i)).box(x, 0, 0.12 * (i % 3) - 0.12, 0, 0.18, 0.005, 0.19, 0.2, 0.17, 0xf2efe6); } },
  },
  /** Scaffolding: its size comes with it. */
  scaffold: { draw: () => {} },
  /** Small altar in a niche of the wall, with its candle. */
  shrine: {
    small: true,
    draw: (k) => {
      const b = k.solid;
      b.mat(0.8).box(0, 0, 0, 0, 1.3, 0.1, 0.5, 0.05, 0.22, STONE).box(0, 0, 0, 0, 1.35, 0.03, 0.5, 0.68, 0.04, 0x8fc0dd);
      for (const s of [-0.25, 0.25]) b.box(0, 0, 0, s, 1.35, 0.1, 0.05, 0.68, 0.2, 0xf4f1e6);
      both(b, [[-0.32, 2.02, 0.22], [0, 2.02, 0.22], [0, 2.26, 0.22], [0, 2.26, 0.22]], 0xf4f1e6); both(b, [[0, 2.02, 0.22], [0.32, 2.02, 0.22], [0, 2.26, 0.22], [0, 2.26, 0.22]], 0xf4f1e6);
      b.mat(0.6).lathe(0, 0.1, [[0.1, 1.35], [0.07, 1.6], [0.05, 1.72], [0.001, 1.74]], 8, 0x3f7fc0).lathe(0, 0.1, [[0.035, 1.7], [0.045, 1.76], [0.001, 1.82]], 8, 0xe8c4a0);
      for (const s of [-1, 1]) plant(b, s * 0.17, 1.33, 0.14, 0.07, 0.14, s + 3, s > 0 ? 0xe23b4e : 0xf7f3ea);
      k.anim({ at: [0.1, 1.4, 0.18], axis: Y, speed: 7, swing: 0.9 }, undefined, (m) => { const f = m.size; panel(m, 0.1, 1.42, 0.18, 0.025, 0.06, 0, picture('plain'), 5); for (let i = f; i < m.size; i++) { m.col[i * 3 + 1] = 0.6; m.col[i * 3 + 2] = 0.15; } });
    },
  },
  // -------------------------------------------------------------- squares
  /** Concrete table with a chessboard, and its stools. */
  chess: {
    small: true, solid: [[0, 0, 0.42], [-0.8, 0, 0.2], [0.8, 0, 0.2]],
    draw: ({ solid: b }) => {
      b.mat(0.9).lathe(0, 0, [[0.28, 0], [0.16, 0.12], [0.16, 0.66], [0.3, 0.7]], 10, 0xa8a297).box(0, 0, 0, 0, 0.7, 0, 0.86, 0.07, 0.86, 0xb9b2a4);
      for (let i = 0; i < 64; i++) if ((i + (i >> 3)) % 2) b.slab(-0.315 + (i % 8) * 0.09, -0.315 + (i >> 3) * 0.09, 0.775, 0, 0.09, 0.09, 0x2b2b2b);
      for (const s of [-1, 1]) b.lathe(s * 0.8, 0, [[0.14, 0], [0.11, 0.38], [0.2, 0.42], [0.2, 0.47], [0.001, 0.47]], 10, 0xa8a297);
    },
  },
  /** Merry-go-round. The places are real, this one is a typical one. */
  calesita: {
    solid: [[0, 0, 3.3]],
    draw: (k) => {
      const b = k.solid, R = 3.1;
      b.mat(0.85).lathe(0, 0, [[R + 0.25, 0], [R + 0.25, 0.14], [0.001, 0.14]], 24, 0x9a948a);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832; b.mat(0.45, 0.3).tube(Math.cos(a) * (R + 0.1), Math.sin(a) * (R + 0.1), 0.14, 2.75, 0.045, i % 2 ? 0xc8102e : 0xf2b705, 7); }
      canopy(b, 0, 0, 2.9, R + 0.3, 1.25, 16, 0xc8102e, 0xf6f1de, 0.32);
      b.mat(0.3, 0.5).lathe(0, 0, [[0.05, 4.1], [0.14, 4.25], [0.001, 4.4]], 10, 0xe0b030);
      const turn = { at: [0, 0, 0] as P3, axis: Y, speed: 0.55 };
      k.anim(turn, (m) => {
        m.mat(0.7).lathe(0, 0, [[R - 0.05, 0.16], [R - 0.05, 0.34], [0.5, 0.34]], 24, 0x8a5a30).lathe(0, 0, [[0.5, 0.34], [0.5, 2.9]], 12, 0xf2e2b0);
        for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832; m.box(0, 0, a, 0.51, 1.1, 0, 0.02, 1.1, 0.18, i % 2 ? 0x1d5fa8 : 0xc8102e); }
      }, (m) => { for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832; panel(m, Math.cos(a) * (R - 0.2), 2.72, Math.sin(a) * (R - 0.2), 0.14, 0.14, Math.PI / 2 - a, picture('plain'), i % 2 ? 4 : -5); } });
      // Horses that rise and fall, and two small cars
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 6.2832, r = i % 2 ? 2.35 : 1.5, x = Math.cos(a) * r, z = Math.sin(a) * r, t = a + Math.PI / 2, hex = pick([0xf4f1e6, 0x7a4a26, 0x2a2624, 0xe8d9a8, 0xb98a5a], i), car = i === 3 || i === 8;
        k.anim({ ...turn, bob: car ? 0 : 0.12 + i * 0.001 }, (m) => {
          m.mat(0.3, 0.6).tube(x, z, 0.34, 2.4, 0.022, 0xe0b030, 6);
          m.mat(0.5);
          if (car) { m.box(x, z, t, 0, 0.42, 0, 1, 0.3, 0.5, i === 3 ? 0xc8102e : 0x1d5fa8).box(x, z, t, -0.15, 0.72, 0, 0.5, 0.2, 0.46, 0xf4f1e6); for (const u of [-0.3, 0.3]) m.box(x, z, t, u, 0.34, 0, 0.2, 0.2, 0.56, 0x1b1b1c); return; }
          m.box(x, z, t, 0, 0.88, 0, 0.72, 0.28, 0.24, hex).box(x, z, t, 0.36, 1.02, 0, 0.16, 0.42, 0.15, hex).box(x, z, t, 0.5, 1.3, 0, 0.3, 0.15, 0.13, hex).box(x, z, t, -0.4, 0.84, 0, 0.08, 0.32, 0.07, 0x2a2624).box(x, z, t, 0.27, 1.14, 0, 0.07, 0.36, 0.06, 0x2a2624).box(x, z, t, 0, 1.16, 0, 0.28, 0.05, 0.27, pick([0xc8102e, 0x1d5fa8, 0x3aa76d], i));
          for (const [u, v] of [[0.3, 0.08], [0.22, -0.08], [-0.28, 0.08], [-0.34, -0.08]]) m.box(x, z, t, u, 0.5, v, 0.07, 0.4, 0.06, hex);
        });
      }
    },
  },
  // ------------------------------------------------- roofs, walls and wires
  /** Washing on the flat roof of a low house. */
  line: {
    versions: 3, small: true,
    draw: (k, n) => {
      const W = 3.4;
      k.solid.mat(0.6, 0.4);
      for (const s of [-1, 1]) k.solid.box(0, 0, 0, (s * W) / 2, 0, 0, 0.05, 1.9, 0.05, 0x7d8487).box(0, 0, 0, (s * W) / 2, 1.86, 0, 0.05, 0.05, 0.8, 0x7d8487);
      for (const z of [-0.32, 0.32]) {
        k.solid.mat(0.9).box(0, 0, 0, 0, 1.88, z, W, 0.012, 0.012, 0xdddddd);
        for (let i = 0; i < 6; i++) { const r = hash2(i + n * 7, z * 100), big = r > 0.7, w = big ? 0.85 : 0.36, h = big ? 1.1 : 0.55 + 0.2 * r, x = -1.35 + i * 0.5; if (r < 0.2 || x + w / 2 > W / 2) continue;
          k.anim({ at: [x, 1.88, z], axis: X, swing: 0.3, speed: 2.4, phase: i * 0.7, wind: 1 }, (b) => b.mat(0.9).quad([[x - w / 2, 1.88 - h, z], [x + w / 2, 1.88 - h, z], [x + w / 2, 1.88, z], [x - w / 2, 1.88, z]], pick(CLOTH, i * 5 + n + (z > 0 ? 2 : 0)))); }
      }
    },
  },
  /** Ventilator that the wind turns. */
  turbine: {
    small: true,
    draw: (k) => {
      k.solid.mat(0.5, 0.5).tube(0, 0, 0, 0.8, 0.14, 0x9aa1a3, 8);
      k.anim({ at: [0, 0, 0], axis: Y, speed: 4.5 }, (b) => { b.mat(0.35); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.2832; b.quad([[Math.cos(a) * 0.16, 0.8, Math.sin(a) * 0.16], [Math.cos(a + 0.5) * 0.17, 0.8, Math.sin(a + 0.5) * 0.17], [Math.cos(a + 0.7) * 0.25, 1.02, Math.sin(a + 0.7) * 0.25], [Math.cos(a + 0.2) * 0.25, 1.02, Math.sin(a + 0.2) * 0.25]], i % 2 ? 0xc4cacc : 0x9ba2a5); b.quad([[Math.cos(a + 0.2) * 0.25, 1.02, Math.sin(a + 0.2) * 0.25], [Math.cos(a + 0.7) * 0.25, 1.02, Math.sin(a + 0.7) * 0.25], [0, 1.22, 0], [0, 1.22, 0]], i % 2 ? 0xc4cacc : 0x8b9295); } });
    },
  },
  /** Chimney of a grill, in brick. */
  grill: { small: true, draw: ({ solid: b }) => { b.mat(0.95).box(0, 0, 0, 0, 0, 0, 1.3, 1.9, 0.8, 0xa9573c).box(0, 0, 0, 0, 1.9, 0, 0.55, 1.5, 0.5, 0xa9573c).box(0, 0, 0, 0, 3.4, 0, 0.7, 0.1, 0.65, 0xb9b2a4).box(0, 0, 0, 0, 0.75, 0.41, 0.9, 0.75, 0.02, 0x14100e); b.mat(0.7).box(0, 0, 0, 1.5, 0.7, 0.6, 1.2, 0.05, 0.7, 0xf1f2ef); for (const s of [1, 2]) b.box(0, 0, 0, s, 0, 0.6, 0.04, 0.7, 0.6, 0xf1f2ef); } },
  /** Solar water heater. */
  heater: { small: true, draw: ({ solid: b }) => { b.mat(0.3, 0.6).box(0, 0, 0, 0, 1.25, -0.7, 1.7, 0.42, 0.42, 0xd4d8da); for (const s of [-0.75, 0.75]) b.box(0, 0, 0, s, 0, -0.7, 0.05, 1.25, 0.05, STEEL); b.mat(0.15, 0.2); both(b, [[-0.85, 0.15, 0.8], [0.85, 0.15, 0.8], [0.85, 1.25, -0.5], [-0.85, 1.25, -0.5]], 0x17202c); } },
  /** Terrace garden: chairs, pots, a small table under a parasol. */
  terrace: {
    versions: 2, small: true,
    draw: (k, n) => {
      const b = k.solid;
      for (let i = 0; i < 4; i++) { const x = -1.3 + i * 0.5; b.mat(0.8).lathe(x, -0.9, [[0.13, 0], [0.19, 0.34]], 8, 0xa4563a); plant(b, x, 0.3, -0.9, 0.26, 0.6, i + n, [0, 0xe23b4e, 0, 0xf2b705][i]); }
      for (const s of [-1, 1]) b.mat(0.5).box(0, 0, 0, s * 0.7, 0.36, 0.1, 0.48, 0.05, 0.48, 0xf1f2ef).box(0, 0, 0, s * 0.93, 0.4, 0.1, 0.05, 0.5, 0.48, 0xf1f2ef).box(0, 0, 0, s * 0.7, 0, 0.1, 0.4, 0.36, 0.4, 0xdcdedb);
      b.tube(0, 0.1, 0, 0.66, 0.05, 0xf1f2ef, 7).tube(0, 0.1, 0.66, 0.04, 0.38, 0xf1f2ef, 12).tube(0, 0.1, 0.7, 1.6, 0.022, STEEL, 6);
      canopy(b, 0, 0.1, 2.05, 1.05, 0.32, 8, n ? 0x1f7a4d : 0x1d5fa8, 0xf4f1e6);
    },
  },
  /** Flag over the railing of a balcony. */
  colours: {
    versions: 4, small: true,
    draw: (k, n) => {
      const cell = n < 2 ? picture('flag') : part(picture('stripes'), n - 2);
      const w = 1.15, N = 4, [u0, v0, u1, v1] = cell;
      // Hangs from its upper edge: the lower half is the one that moves.
      k.anim({ at: [0, 0.96, 0.06], axis: X, swing: 0.16, speed: 2.2, wind: 1 }, undefined, (b) => { for (let i = 0; i < N; i++) { const a = i / N, c = (i + 1) / N; panel(b, (a + 0.5 / N - 0.5) * w, 0.2, 0.06, w / N, 0.76, 0, [u0 + (u1 - u0) * a, v0, u0 + (u1 - u0) * c, v1], 0, [a * 0.5, c * 0.5], 0.9); } });
    },
  },
  /** Board of an estate agent. */
  notice: {
    versions: 4, small: true,
    draw: (k, n) => k.anim({ at: [0, 1, 0.07], axis: X, swing: 0.05, speed: 2.9, wind: 1 }, undefined, (b) => panel(b, 0, 0.25, 0.07, 1.15, 0.62, 0, band(picture('notices'), n, 4), 0, [0, 0], 0.7)),
  },
  /** Old shoes thrown over the cables. */
  shoes: { small: true, draw: (k) => k.anim({ at: [0, 0, 0], axis: X, swing: 0.32, speed: 1.8, wind: 1 }, (b) => { b.mat(0.8); for (const s of [-1, 1]) b.box(0, 0, 0, 0.02 * s, -0.5 - 0.06 * s, 0.05 * s, 0.01, 0.5, 0.01, 0xeeeeee).box(0, 0, 0, 0.02 * s, -0.62 - 0.06 * s, 0.05 * s + 0.04, 0.09, 0.09, 0.27, s > 0 ? 0xc8102e : 0xb01020); }) },
};

/** Kinds whose size comes with the item, drawn in the frame of the item. */
export function sized(k: Kit, kind: string, info: string, seed: number): boolean {
  if (kind === 'bulbs') {
    const w = Number(info);
    for (const s of [-1, 1]) k.solid.mat(0.5, 0.5).box(0, 0, 0, (s * w) / 2, 2.52, 0.8, 0.03, 0.03, 1.6, METAL);
    for (const z of [0.9, 1.55]) bulbs(k, w, 2.53, z, 0.16);
  } else if (kind === 'scaffold') {
    const [w, h] = info.split('|').map(Number), n = Math.max(2, Math.round(w / 2.2)), floors = Math.max(2, Math.min(6, Math.floor(h / 2))), b = k.solid, steel = 0xa9b0b2;
    b.mat(0.4, 0.6);
    for (let i = 0; i <= n; i++) { const x = (i / n - 0.5) * w; b.box(0, 0, 0, x, 2.05, 1.25, 0.05, floors * 2 - 1.05, 0.05, steel).box(0, 0, 0, x, 0, 0.25, 0.05, floors * 2 + 1, 0.05, steel); }
    for (let f = 1; f <= floors; f++) {
      for (const y of [0, 0.5, 1]) if (f * 2 + y < floors * 2 + 1.02) b.mat(0.4, 0.6).box(0, 0, 0, 0, f * 2 + y, 1.25, w, 0.04, 0.04, steel);
      b.mat(0.9).box(0, 0, 0, 0, f * 2 - 0.05, 0.75, w, 0.05, 0.9, f % 2 ? 0x9a7746 : 0x8a6a3e);
    }
    for (let i = 0; i < 5; i++) b.box(0, 0, i, ((i * 37) % 10) / 10 * w - w / 2, 2, 0.7, 0.3, 0.22, 0.25, pick([0x9a4a30, 0xb9b2a4, 0x2f6a9a], i));
    // Nets that the wind fills, one for each bay
    for (let i = 0; i < n; i++) for (let f = 1; f < floors; f++) {
      if (hash2(seed + i, f) < 0.14) continue;
      const W = w / n, x = ((i + 0.5) / n - 0.5) * w;
      k.anim({ at: [x, f * 2 + 2, 1.3], axis: X, swing: 0.04, speed: 1.6, phase: i * 0.9 + f, wind: 1 }, undefined, (m) => {
        const from = m.size;
        for (const [o, a, c] of [[-0.25, 0.08, 1.2], [0.25, 1.2, 2.4]]) panel(m, x + o * W, f * 2 + 0.02, 1.3, W / 2, 1.96, 0, picture('plain'), 0, [a, c], 0.95);
        const c = seed % 2 ? [0.025, 0.12, 0.06] : [0.035, 0.09, 0.17];
        for (let v = from; v < m.size; v++) for (let q = 0; q < 3; q++) m.col[v * 3 + q] = c[q];
      });
    }
    panel(k.art, 0, 2.2, 1.45, Math.min(3.4, w * 0.7), 0.44, 0, label('OBRA EN CONSTRUCCIÓN', '#f2b705', '#14181a'));
  } else return false;
  return true;
}
/** Posts at the foot of a scaffolding: each can be torn away. */
export const struts = (info: string): number[] => { const w = Number(info.split('|')[0]), n = Math.max(2, Math.round(w / 2.2)); return Array.from({ length: n + 1 }, (_, i) => (i / n - 0.5) * w); };

const cache = new Map<string, Kit>();
/** A parasol over a terrace table. */
export function parasol(k: Kit, n: number): void {
  const [one, two] = pick([[0xb5161b, 0xf4f1e6], [0x1f7a4d, 0x1f7a4d], [0xe8dcc0, 0xe8dcc0], [0x1d3d6a, 0xf4f1e6]] as const, n);
  k.solid.mat(0.5, 0.3).tube(0, 0, 0.72, 1.5, 0.022, 0x6b4a2c, 6);
  k.anim({ at: [0, 0.8, 0], axis: [0.6, 0, 0.8], swing: 0.035, speed: 1.7, wind: 1 }, (b) => canopy(b, 0, 0, 2.02, 0.84, 0.28, 8, one, two, 0.12));
}
/** Model kept once drawn. */
export function extra(kind: string, n: number): Kit {
  const key = `${kind}${n}`;
  let k = cache.get(key);
  if (!k) { k = new Kit(); EXTRAS[kind].draw(k, n); cache.set(key, k); }
  return k;
}
