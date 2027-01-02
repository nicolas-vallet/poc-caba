import * as THREE from 'three';
import type { VehicleKind } from '../vehicles/specs';
import { ball, type Finish, type Kit, pad, type P3, pipe, place, rod, slab, turned } from './kit';

const CHROME: Finish = [0.16, 0.95], GOLD: Finish = [0.25, 0.9], GLOSS: Finish = [0.25, 0], MATT: Finish = [0.85, 0];

/** Something that hangs in a vehicle. The string is tied at the origin, y is up and +z looks at the driver. Sizes in metres. */
export interface Charm {
  name: string;
  /** From the knot to the middle of the weight, and half its thickness. */
  long: number;
  thick: number;
  /** `tone`, 0 … 1, changes the colours. */
  make: (k: Kit, tone: number) => void;
}

const pick = (list: number[], tone: number) => list[Math.min(list.length - 1, Math.floor(tone * list.length))];
const string = (k: Kit, to: number, hex = 0xdddddd, r = 0.0013) => k.add('fabric', rod([0, 0, 0], [0, -to, 0], r, r, 5), hex);
/** A flat shape cut out of a board, centred in depth. */
const cut = (pts: [number, number][], deep: number, y = 0, bevel = 0) =>
  new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b + y))), { depth: deep, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }).translate(0, 0, -deep / 2);
const circle = (r: number, n: number, x = 0, y = 0): [number, number][] => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, y + Math.sin((i / n) * Math.PI * 2) * r]);
const hoop = (r: number, t: number, y: number, n = 32) => new THREE.TorusGeometry(r, t, 8, n).translate(0, y, 0);
/** The same on both faces. */
const both = (k: Kit, fn: () => void) => { k.at(new THREE.Matrix4(), fn); k.at(place(0, 0, 0, 0, Math.PI), fn); };

export const CHARMS: Charm[] = [
  { name: 'sapin parfumé', long: 0.085, thick: 0.004, make: (k, t) => {
    string(k, 0.045);
    const half: [number, number][] = [[0, 0.042], [0.013, 0.022], [0.008, 0.022], [0.02, 0.002], [0.012, 0.002], [0.027, -0.022], [0.005, -0.022], [0.005, -0.033]];
    k.add('soft', cut([...half, ...half.slice(1).reverse().map(([x, y]): [number, number] => [-x, y])], 0.002, -0.085), pick([0x1f7a3c, 0x2456a8, 0xc9a21a, 0x9c2a5a, 0x1b1c1e], t));
    both(k, () => k.add('plain', slab(0.022, 0.007, 0.0008, 0.0003, 0, -0.096, 0.0014), 0xf4f3ec, MATT));
  } },
  { name: 'chapelet', long: 0.09, thick: 0.006, make: (k, t) => {
    const hex = pick([0x5b8fd0, 0x6b3a22, 0xe9e6dc, 0x8a1f2a], t);
    for (let i = 0; i < 27; i++) { const a = (i / 27) * Math.PI * 2; k.add('plain', ball([0.0026, 0.0026, 0.0026], Math.sin(a) * 0.017, -0.045 + Math.cos(a) * 0.045, 0), hex, [0.15, 0]); }
    for (let i = 0; i < 4; i++) k.add('plain', ball([0.0026, 0.0026, 0.0026], 0, -0.097 - i * 0.007, 0), 0xf0f0ec, [0.15, 0]);
    k.add('plain', slab(0.004, 0.026, 0.0025, 0.001, 0, -0.137, 0), 0xd8dde0, CHROME);
    k.add('plain', slab(0.016, 0.004, 0.0025, 0.001, 0, -0.131, 0), 0xd8dde0, CHROME);
  } },
  { name: 'dés', long: 0.08, thick: 0.02, make: (k, t) => {
    const body = pick([0xf1f1ee, 0xc02222, 0x15161a], t), dot = body === 0xf1f1ee ? 0x111111 : 0xf4f4f0;
    for (const s of [-1, 1]) {
      const y = -0.077 - s * 0.014;
      k.add('fabric', rod([0, 0, 0], [s * 0.017, y + 0.015, 0], 0.0013, 0.0013, 5), 0xdddddd);
      k.at(place(s * 0.019, y, 0, 0.2, 0.5 * s, 0.15 * s), () => {
        k.add('soft', slab(0.03, 0.03, 0.03, 0.005), body);
        const spots: [number, number][][] = [[[-1, -1], [1, 1], [0, 0], [1, -1], [-1, 1]], [[-1, -1], [1, 1], [0, 0]], [[0, 0]], [[-1, 1], [1, -1]]];
        spots.forEach((f, i) => k.at(new THREE.Matrix4().makeRotationY((i * Math.PI) / 2), () => { for (const [a, b] of f) k.add('plain', ball([0.0028, 0.0028, 0.0008], a * 0.008, b * 0.008, 0.015), dot, [0.4, 0]); }));
      });
    }
  } },
  { name: 'mate', long: 0.078, thick: 0.018, make: (k, t) => {
    string(k, 0.052, 0x8a6a42, 0.001);
    k.at(new THREE.Matrix4().makeTranslation(0, -0.08, 0), () => {
      k.add('leather', turned([[0.0005, -0.021], [0.011, -0.02], [0.018, -0.008], [0.0175, 0.004], [0.0125, 0.015], [0.0135, 0.018]], 24).rotateX(-Math.PI / 2), pick([0x6b3a1e, 0x2a1b14, 0x8a5a2c], t));
      k.add('plain', turned([[0.0125, 0.0145], [0.0142, 0.016], [0.0142, 0.02], [0.012, 0.02], [0.0118, 0.016]], 24).rotateX(-Math.PI / 2), 0xc9ced2, CHROME);
      k.add('rubber', ball([0.0118, 0.002, 0.0118], 0, 0.0165, 0), 0x5d7a2e);
      k.add('plain', pipe([[0.003, 0.012, 0], [0.009, 0.03, 0], [0.019, 0.042, 0]], 0.0011, 12, 6), 0xd4d8db, CHROME);
    });
    for (const s of [-1, 1]) k.add('fabric', rod([0, -0.05, 0], [s * 0.0135, -0.063, 0], 0.0013, 0.0013, 5), 0x8a6a42);
  } },
  { name: 'ballon de football', long: 0.08, thick: 0.021, make: (k) => {
    string(k, 0.06);
    k.add('leather', ball([0.02, 0.02, 0.02], 0, -0.08, 0), 0xf2f1ec);
    const f = (1 + Math.sqrt(5)) / 2;
    for (const a of [-1, 1]) for (const b of [-f, f]) for (const p of [[0, a, b], [a, b, 0], [b, 0, a]] as P3[]) {
      const d = new THREE.Vector3(...p).normalize();
      k.add('leather', new THREE.CylinderGeometry(0.0066, 0.0072, 0.0012, 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d)).translate(d.x * 0.0195, d.y * 0.0195 - 0.08, d.z * 0.0195), 0x131416);
    }
  } },
  { name: 'maillot rayé', long: 0.08, thick: 0.005, make: (k, t) => {
    string(k, 0.05);
    k.add('plain', pipe([[-0.02, -0.056, 0], [0, -0.049, 0], [0.02, -0.056, 0]], 0.001, 12, 6), 0x2b2e31, GLOSS);
    const tone = pick([0x75aadb, 0xb01c24, 0x1c3f94, 0x1b6b3a], t);
    for (let i = 0; i < 5; i++) k.add('fabric', slab(0.0074, 0.044, 0.005, 0.001, (i - 2) * 0.0072, -0.08, 0), i % 2 ? tone : 0xf5f5f2);
    for (const s of [-1, 1]) k.at(place(s * 0.0235, -0.065, 0, 0, 0, s * 0.6), () => k.add('fabric', slab(0.014, 0.014, 0.005, 0.001), tone));
    both(k, () => k.print(0.02, 0.018, 0, -0.08, 0.0029, (c, w, h) => { c.fillStyle = '#15171a'; c.font = `800 ${h}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('10', w / 2, h * 0.55); }, 0, 4000, 0.9));
  } },
  { name: 'chaussures à crampons', long: 0.082, thick: 0.02, make: (k, t) => {
    const hex = pick([0x16171a, 0xd8d8d2, 0xd3541c], t);
    for (const s of [-1, 1]) {
      const y = -0.08 - s * 0.007;
      k.add('fabric', rod([0, 0, 0], [s * 0.011, y + 0.01, -0.006], 0.0013, 0.0013, 5), 0xf0f0ec);
      k.at(place(s * 0.013, y, 0, 0.35, 0.25 * s), () => {
        k.add('leather', pad(0.016, 0.012, 0.04, 2.6), hex);
        k.add('leather', pad(0.0145, 0.02, 0.018, 3).translate(0, 0.005, -0.01), hex);
        k.add('plain', pad(0.0165, 0.003, 0.041, 3).translate(0, -0.006, 0), 0xf2f2ee, GLOSS);
        for (const z of [-0.014, -0.006, 0.006, 0.014]) for (const x of [-0.005, 0.005]) k.add('plain', rod([x, -0.0065, z], [x, -0.0115, z], 0.0019, 0.0012, 6), 0xd0d3d6, GLOSS);
        for (let i = 0; i < 3; i++) k.add('fabric', slab(0.009, 0.001, 0.0012, 0.0004, 0, 0.007 - i * 0.0012, 0.002 + i * 0.004), 0xffffff);
      });
    }
  } },
  { name: 'bandonéon', long: 0.078, thick: 0.014, make: (k) => {
    for (const s of [-1, 1]) k.add('fabric', rod([0, 0, 0], [s * 0.022, -0.064, 0], 0.0013, 0.0013, 5), 0x3a2a20);
    for (const s of [-1, 1]) {
      k.add('wood', slab(0.011, 0.027, 0.027, 0.002, s * 0.0235, -0.078, 0), 0x6a3318);
      k.add('plain', slab(0.0015, 0.021, 0.021, 0.0005, s * 0.0295, -0.078, 0), 0xc9a24a, GOLD);
      for (let i = 0; i < 9; i++) k.add('plain', ball([0.0012, 0.0016, 0.0016], s * 0.0305, -0.071 - Math.floor(i / 3) * 0.006, ((i % 3) - 1) * 0.006), 0xf3f0e6, GLOSS);
    }
    for (let i = 0; i < 9; i++) k.add('soft', slab(0.0022, i % 2 ? 0.025 : 0.0205, i % 2 ? 0.025 : 0.0205, 0.0005, (i - 4) * 0.0041, -0.078, 0), i % 2 ? 0x8c1f22 : 0x1a1517);
  } },
  { name: 'obélisque', long: 0.09, thick: 0.009, make: (k, t) => {
    string(k, 0.052);
    const hex = pick([0xe9e6dd, 0xc9a24a, 0xc9ced2], t), fin: Finish = t < 0.34 ? MATT : CHROME;
    k.add('plain', new THREE.CylinderGeometry(0.0062, 0.0092, 0.062, 4).rotateY(Math.PI / 4).translate(0, -0.093, 0), hex, fin);
    k.add('plain', new THREE.ConeGeometry(0.0062, 0.01, 4).rotateY(Math.PI / 4).translate(0, -0.057, 0), hex, fin);
    k.add('plain', slab(0.02, 0.005, 0.02, 0.001, 0, -0.126, 0), hex, fin);
    for (let i = 0; i < 4; i++) k.at(new THREE.Matrix4().makeRotationY((i * Math.PI) / 2), () => k.add('plain', slab(0.0014, 0.004, 0.001, 0.0003, 0, -0.065, 0.0046), 0x22262b, MATT));
  } },
  { name: 'soleil de mai', long: 0.08, thick: 0.004, make: (k) => {
    string(k, 0.05);
    k.add('plain', cut(Array.from({ length: 64 }, (_, i): [number, number] => { const a = (i / 64) * Math.PI * 2, r = i % 4 === 0 ? 0.029 : i % 2 ? 0.0165 : 0.022; return [Math.sin(a) * r, Math.cos(a) * r]; }), 0.0018, -0.08), 0xe0a51c, GOLD);
    both(k, () => {
      k.add('plain', ball([0.0135, 0.0135, 0.0032], 0, -0.08, 0.0008), 0xe9b53a, GOLD);
      for (const s of [-1, 1]) k.add('plain', ball([0.0016, 0.001, 0.0008], s * 0.0046, -0.077, 0.0037), 0x6a430c, MATT);
      k.add('plain', slab(0.0016, 0.006, 0.0014, 0.0005, 0, -0.0805, 0.0042), 0xd09a22, GOLD);
      k.add('plain', pipe([[-0.004, -0.0855, 0.0036], [0, -0.0868, 0.0038], [0.004, -0.0855, 0.0036]], 0.0006, 8, 5), 0x6a430c, MATT);
    });
  } },
  { name: 'fer à cheval', long: 0.08, thick: 0.004, make: (k, t) => {
    string(k, 0.056, 0xa02020, 0.0011);
    const arc = (r: number, a0: number, a1: number): [number, number][] => Array.from({ length: 20 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / 19; return [Math.cos(a) * r, Math.sin(a) * r * 1.15]; });
    k.add('brushed', cut([...arc(0.024, -1, Math.PI + 1), ...arc(0.0155, Math.PI + 0.9, -0.9)], 0.0035, -0.084, 0.0006), pick([0x9a9da0, 0x6e5238, 0xc9a24a], t), [0, 0.9]);
    for (const a of [-0.5, 0.15, 0.8, 2.34, 2.99, 3.64]) both(k, () => k.add('plain', ball([0.0013, 0.0013, 0.0008], Math.cos(a) * 0.0197, Math.sin(a) * 0.0197 * 1.15 - 0.084, 0.0023), 0x1b1c1e, MATT));
  } },
  { name: 'ruban rouge', long: 0.07, thick: 0.004, make: (k) => {
    string(k, 0.03, 0xc01822, 0.0014);
    for (const s of [-1, 1]) {
      k.add('fabric', pipe([[0, -0.031, 0], [s * 0.014, -0.021, 0.002], [s * 0.021, -0.031, 0], [s * 0.013, -0.038, -0.002], [0, -0.032, 0]], 0.0021, 30, 6), 0xc8141f);
      k.at(place(0, -0.033, 0, 0, 0.25 * s, 0.13 * s), () => k.add('fabric', cut([[-0.004, 0], [0.004, 0], [0.0055, -0.072], [0, -0.065], [-0.0055, -0.072]], 0.0009), s > 0 ? 0xc8141f : 0xb0101b));
    }
    k.add('fabric', ball([0.0045, 0.0045, 0.0035], 0, -0.032, 0.001), 0xd51a26);
  } },
  { name: 'gants de boxe', long: 0.08, thick: 0.017, make: (k, t) => {
    const hex = pick([0xb3161c, 0x1d4fa0, 0x17181b], t);
    for (const s of [-1, 1]) {
      const y = -0.076 - s * 0.008;
      k.add('fabric', rod([0, 0, 0], [s * 0.012, y + 0.017, 0], 0.0009, 0.0009, 5), 0xf0f0ec);
      k.at(place(s * 0.0155, y, 0, 0, 0, 0.12 * s), () => {
        k.add('leather', ball([0.0145, 0.0165, 0.014], 0, -0.008, 0), hex);
        k.add('leather', ball([0.0058, 0.0105, 0.006], -s * 0.0125, -0.003, 0.006), hex);
        k.add('leather', turned([[0.0098, 0.004], [0.0112, 0.008], [0.0108, 0.018], [0.0085, 0.018]], 18).rotateX(-Math.PI / 2), hex);
        k.add('fabric', turned([[0.0113, 0.0135], [0.0117, 0.0145], [0.0113, 0.0178]], 18).rotateX(-Math.PI / 2), 0xf1f1ee);
      });
    }
  } },
  { name: 'attrape-rêves', long: 0.08, thick: 0.004, make: (k, t) => {
    string(k, 0.032, 0x8a6a42);
    const hex = pick([0x8a5a32, 0x3f7f86, 0xd9d0bd], t), y = -0.056;
    k.add('leather', hoop(0.024, 0.0016, y), hex);
    for (const [r, n, off] of [[0.0235, 9, 0], [0.0165, 9, 0.35]] as const) for (let i = 0; i < n; i++) {
      const at = (q: number, e: number): P3 => { const a = off + (q / n) * Math.PI * 2; return [Math.cos(a) * e, Math.sin(a) * e + y, 0]; };
      k.add('fabric', rod(at(i, r), at(i + 1, r * 0.72), 0.0004, 0.0004, 4), 0xe9e4d6);
      k.add('fabric', rod(at(i, r), at(i - 1, r * 0.72), 0.0004, 0.0004, 4), 0xe9e4d6);
    }
    k.add('plain', ball([0.0028, 0.0028, 0.0028], 0.003, y + 0.002, 0), 0x2f8f9a, GLOSS);
    for (const [x, l] of [[-0.016, 0.02], [0, 0.026], [0.016, 0.02]]) {
      const top = y - Math.sqrt(0.024 ** 2 - x * x);
      k.add('fabric', rod([x, top, 0], [x, top - l * 0.5, 0], 0.0005, 0.0005, 4), 0x8a6a42);
      k.add('plain', ball([0.002, 0.002, 0.002], x, top - l * 0.5, 0), hex, GLOSS);
      k.add('fabric', cut([[0, 0], [0.0036, -0.009], [0.003, -0.02], [0, -0.027], [-0.003, -0.02], [-0.0036, -0.009]], 0.0008, 0).translate(x, top - l * 0.5, 0), x ? 0xf0ece0 : hex);
    }
  } },
  { name: 'CD', long: 0.085, thick: 0.002, make: (k) => {
    string(k, 0.045);
    const disc = new THREE.Shape(circle(0.036, 48).map(([a, b]) => new THREE.Vector2(a, b)));
    disc.holes.push(new THREE.Path(circle(0.0055, 20).map(([a, b]) => new THREE.Vector2(a, b))));
    k.add('plain', new THREE.ExtrudeGeometry(disc, { depth: 0.001, bevelEnabled: false, curveSegments: 4 }).translate(0, -0.085, -0.0005), 0xd5dae0, [0.1, 1]);
    both(k, () => k.print(0.07, 0.07, 0, -0.085, 0.0008, (c, w) => {
      const g = c.createConicGradient(0.6, w / 2, w / 2), col = ['#ff6a6a', '#ffd76a', '#7dffa0', '#6ad4ff', '#b58aff'];
      for (let i = 0; i <= 20; i++) g.addColorStop(i / 20, i % 4 === 2 ? col[(i >> 2) % 5] : '#c9ced6');
      c.globalAlpha = 0.75; c.fillStyle = g; c.beginPath(); c.arc(w / 2, w / 2, w * 0.49, 0, 7); c.arc(w / 2, w / 2, w * 0.2, 0, 7, true); c.fill();
    }, 0, 2600, 0.12));
  } },
  { name: 'fanion', long: 0.085, thick: 0.003, make: (k, t) => {
    const hex = pick([0x1d4fa0, 0x8c1f22, 0x1b6b3a, 0x2b2e31], t);
    for (const s of [-1, 1]) k.add('fabric', rod([0, 0, 0], [s * 0.024, -0.045, 0], 0.0013, 0.0013, 5), 0xe0c070);
    k.add('wood', rod([-0.027, -0.045, 0], [0.027, -0.045, 0], 0.0018, 0.0018, 8), 0xb98a52);
    k.add('fabric', cut([[-0.0235, 0], [0.0235, 0], [0.0235, -0.045], [0, -0.078], [-0.0235, -0.045]], 0.0012, -0.046), hex);
    both(k, () => k.print(0.042, 0.03, 0, -0.07, 0.001, (c, w, h) => { c.fillStyle = '#f5f3ea'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 ${h * 0.3}px system-ui, sans-serif`; c.fillText('ALMAGRO', w / 2, h * 0.35); c.font = `600 ${h * 0.2}px system-ui, sans-serif`; c.fillText('Buenos Aires', w / 2, h * 0.72); }, 0, 4000, 0.9));
    for (let i = 0; i < 5; i++) k.add('fabric', rod([(i - 2) * 0.0015, -0.123, 0], [(i - 2) * 0.0026, -0.136, 0], 0.0007, 0.0005, 4), 0xe0c070);
  } },
  { name: 'chausson de bébé', long: 0.075, thick: 0.014, make: (k, t) => {
    string(k, 0.055);
    const hex = pick([0xf0b8c4, 0xa9cdea, 0xf3ead2], t);
    k.at(place(0, -0.078, 0, 0.2, 0.6), () => {
      k.add('knit', pad(0.022, 0.016, 0.044, 2.5), hex);
      k.add('knit', turned([[0.0105, 0.002], [0.0112, 0.012], [0.0104, 0.0195], [0.0085, 0.0195]], 20).rotateX(-Math.PI / 2).translate(0, 0, -0.01), hex);
      k.add('fabric', hoop(0.0112, 0.0017, 0).rotateX(Math.PI / 2).translate(0, 0.0195, -0.01), 0xffffff);
      for (const s of [-1, 1]) k.add('fabric', pipe([[0, 0.009, 0.004], [s * 0.007, 0.0135, 0.005], [s * 0.008, 0.0075, 0.006], [0, 0.009, 0.004]], 0.0009, 16, 5), 0xffffff);
    });
  } },
  { name: 'ourson', long: 0.082, thick: 0.014, make: (k, t) => {
    string(k, 0.05);
    const fur = pick([0x9a6a3c, 0xd9c19a, 0x5a3a26], t), pale = 0xe9d6b4;
    k.add('carpet', ball([0.0135, 0.0125, 0.012], 0, -0.062, 0), fur);
    k.add('carpet', ball([0.0135, 0.016, 0.0115], 0, -0.086, 0), fur);
    k.add('carpet', ball([0.0055, 0.0045, 0.0045], 0, -0.065, 0.0105), pale);
    k.add('plain', ball([0.0021, 0.0016, 0.0014], 0, -0.0632, 0.0146), 0x141414, GLOSS);
    for (const s of [-1, 1]) {
      k.add('carpet', ball([0.005, 0.005, 0.003], s * 0.0105, -0.052, 0), fur);
      k.add('plain', ball([0.0015, 0.0015, 0.001], s * 0.005, -0.0592, 0.0109), 0x0c0c0c, [0.1, 0]);
      k.add('carpet', pad(0.008, 0.019, 0.008, 2.2).applyMatrix4(place(s * 0.0155, -0.083, 0.002, 0, 0, s * 0.5)), fur);
      k.add('carpet', ball([0.0062, 0.0062, 0.011], s * 0.0085, -0.1, 0.007), fur);
      k.add('carpet', ball([0.004, 0.004, 0.0015], s * 0.0085, -0.1, 0.0172), pale);
      k.add('fabric', ball([0.005, 0.0032, 0.0018], s * 0.005, -0.0745, 0.0112), 0xc01822);
    }
  } },
  { name: 'grelots', long: 0.07, thick: 0.011, make: (k, t) => {
    const hex = pick([0xd9a928, 0xc9ced2, 0xb3161c], t);
    for (const [x, y, z] of [[-0.01, -0.06, 0], [0.011, -0.07, 0.003], [-0.001, -0.086, -0.002]] as P3[]) {
      k.add('fabric', rod([0, 0, 0], [x, y + 0.01, z], 0.0009, 0.0009, 5), 0xa02020);
      k.add('plain', ball([0.0095, 0.0095, 0.0095], x, y, z), hex, GOLD);
      k.add('plain', new THREE.TorusGeometry(0.0096, 0.0007, 6, 26).rotateX(Math.PI / 2).translate(x, y, z), hex, CHROME);
      k.at(new THREE.Matrix4().makeTranslation(x, y, z), () => { k.add('plain', slab(0.0016, 0.0016, 0.0188, 0.0005, 0, -0.0035, 0), 0x0a0a0a, MATT); k.add('plain', hoop(0.0022, 0.0006, 0.011, 12), hex, GOLD); });
    }
  } },
  { name: 'petit colectivo', long: 0.078, thick: 0.014, make: (k, t) => {
    const hex = pick([0xc8202a, 0x1d4fa0, 0x1b7a46, 0xe08a1c], t);
    for (const s of [-1, 1]) k.add('fabric', rod([0, 0, 0], [s * 0.02, -0.064, 0], 0.0013, 0.0013, 5), 0xdddddd);
    k.add('plain', slab(0.058, 0.012, 0.018, 0.003, 0, -0.084, 0), hex, GLOSS);
    k.add('plain', slab(0.056, 0.011, 0.0165, 0.003, 0, -0.0745, 0), 0xf3f1ea, GLOSS);
    for (let i = 0; i < 5; i++) k.add('plain', slab(0.0085, 0.0062, 0.0172, 0.001, (i - 2) * 0.0102, -0.0752, 0), 0x12171c, [0.08, 0]);
    k.add('plain', slab(0.0572, 0.007, 0.0135, 0.001, 0, -0.0755, 0), 0x12171c, [0.08, 0]);
    for (const x of [-0.018, 0.017]) { k.add('rubber', new THREE.CylinderGeometry(0.0055, 0.0055, 0.0192, 18).rotateX(Math.PI / 2).translate(x, -0.0902, 0), 0x131416); k.add('plain', new THREE.CylinderGeometry(0.0027, 0.0027, 0.0197, 14).rotateX(Math.PI / 2).translate(x, -0.0902, 0), 0xc9ced2, CHROME); }
  } },
  { name: 'boule à facettes', long: 0.08, thick: 0.02, make: (k) => {
    string(k, 0.06, 0xb9bec2);
    k.add('plain', new THREE.CylinderGeometry(0.004, 0.005, 0.004, 12).translate(0, -0.0605, 0), 0xc9ced2, CHROME);
    // Without smoothing each square shines by itself.
    const g = new THREE.SphereGeometry(0.019, 22, 14).toNonIndexed();
    g.computeVertexNormals();
    k.add('plain', g.translate(0, -0.08, 0), 0xe4e9ee, [0.06, 1]);
  } },
  { name: 'guitare', long: 0.085, thick: 0.006, make: (k, t) => {
    string(k, 0.035);
    k.at(place(0, -0.085, 0), () => {
      const side: [number, number][] = [[0, 0.004], [0.008, 0.003], [0.0125, -0.003], [0.0105, -0.0105], [0.012, -0.016], [0.0165, -0.023], [0.0155, -0.032], [0.008, -0.037], [0, -0.038]];
      const curve = new THREE.SplineCurve(side.map(([a, b]) => new THREE.Vector2(a, b))).getPoints(26).map((p): [number, number] => [p.x, p.y]);
      const hex = pick([0xc98a45, 0x7a3a1c, 0x1a1516], t);
      k.add('wood', cut([...curve, ...curve.slice(1, -1).reverse().map(([a, b]): [number, number] => [-a, b])], 0.008), hex);
      k.add('wood', slab(0.0048, 0.044, 0.003, 0.0008, 0, 0.018, 0.0042), 0x2b1a12);
      k.add('wood', slab(0.0078, 0.012, 0.003, 0.001, 0, 0.044, 0.0036), 0x4a2a18);
      k.add('plain', ball([0.0048, 0.0048, 0.0006], 0, -0.0125, 0.0042), 0x0d0a08, MATT);
      k.add('wood', slab(0.012, 0.0022, 0.002, 0.0005, 0, -0.027, 0.0048), 0x2b1a12);
      for (let i = 0; i < 6; i++) k.add('plain', rod([(i - 2.5) * 0.0007, 0.039, 0.0061], [(i - 2.5) * 0.0011, -0.027, 0.006], 0.00014, 0.00014, 3), 0xe0e3e6, CHROME);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.add('plain', ball([0.0016, 0.0011, 0.0011], s * 0.0049, 0.0405 + i * 0.0034, 0.0036), 0xe9e4d6, GLOSS);
    });
  } },
];

/** Share of the vehicles that have something hanging. Invented. */
const SHARE = 0.72;

/** What hangs in a vehicle with this seed (0 … 1), always the same, or nothing. Crews on duty hang nothing. */
export function charmOf(kind: VehicleKind, seed: number): { charm: Charm; tone: number } | null {
  if (!['auto', 'taxi', 'camion', 'colectivo'].includes(kind) || seed >= SHARE) return null;
  const n = (seed / SHARE) * CHARMS.length, i = Math.min(CHARMS.length - 1, Math.floor(n));
  return { charm: CHARMS[i], tone: n - i };
}
