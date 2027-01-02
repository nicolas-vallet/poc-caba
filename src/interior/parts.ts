import * as THREE from 'three';
import type { Cab } from './cab';
import { ball, face, type Finish, type Kit, pad, type P3, pipe, place, rod, sheet, slab, type Stuff, turned } from './kit';
import { dial, type Dial, fileteado, FROM, gears, grille, type Sign, sign, SWEEP, text } from './prints';

/** Colours and materials of an interior. */
export interface Trim { dash: number; low: number; seat: number; seatStuff: Stuff; bolster: number; stitch: number; roof: number; carpet: number; strip: Stuff; stripHex: number }
export const TRIMS: Trim[] = [
  { dash: 0x25272a, low: 0x37393c, seat: 0x4a4d52, seatStuff: 'fabric', bolster: 0x2a2c2f, stitch: 0x9aa0a6, roof: 0xb9b5aa, carpet: 0x2b2c2e, strip: 'brushed', stripHex: 0xb4b9bd },
  { dash: 0x2b2622, low: 0xa48d6c, seat: 0xb59b76, seatStuff: 'leather', bolster: 0x9c835f, stitch: 0xe8dcc4, roof: 0xd6cdbb, carpet: 0x6d5d48, strip: 'wood', stripHex: 0xffffff },
  { dash: 0x1d1e20, low: 0x242527, seat: 0x2c2d30, seatStuff: 'leather', bolster: 0x1f2022, stitch: 0xd0342a, roof: 0x3a3b3d, carpet: 0x1c1d1e, strip: 'plain', stripHex: 0x0b0c0d },
  { dash: 0x33363a, low: 0x8b8e90, seat: 0x5d6b7c, seatStuff: 'fabric', bolster: 0x6a6e73, stitch: 0xd5d8da, roof: 0xc6c6c1, carpet: 0x46494d, strip: 'brushed', stripHex: 0x9fa4a8 },
  { dash: 0x241d19, low: 0x3a2a20, seat: 0x7c4526, seatStuff: 'leather', bolster: 0x653620, stitch: 0xe0b98c, roof: 0xc2b9a8, carpet: 0x2c231d, strip: 'wood', stripHex: 0xffffff },
];
const TAXI: Trim = { dash: 0x222427, low: 0x2e3033, seat: 0x3a3d42, seatStuff: 'fabric', bolster: 0x26282b, stitch: 0xe0a800, roof: 0xbdb9ae, carpet: 0x232426, strip: 'plain', stripHex: 0x101113 };
const WORK: Trim = { dash: 0x3a3d41, low: 0x6f7478, seat: 0x394a5e, seatStuff: 'fabric', bolster: 0x2b2e32, stitch: 0xc9ced2, roof: 0xc3c2bb, carpet: 0x2a2b2c, strip: 'brushed', stripHex: 0xa7acb0 };
const FIRE: Trim = { ...WORK, dash: 0x2a2c2f, low: 0x4b4e52, seat: 0x7a1714, seatStuff: 'leather', bolster: 0x222326 };
const BUS_TRIM: Trim = { ...WORK, dash: 0x2d3034, low: 0x565b60, seat: 0x1f3f78 };
export const trimOf = (kind: string, paint: number): Trim => (kind === 'taxi' ? TAXI : kind === 'auto' ? TRIMS[(paint * 7 + (paint >> 2)) % TRIMS.length] : kind === 'autobomba' ? FIRE : kind === 'colectivo' ? BUS_TRIM : WORK);

const CHROME: Finish = [0.16, 0.95], BLACK: Finish = [0.14, 0], SATIN: Finish = [0.38, 0.85];

/** Small stitches along a line. */
export function stitches(k: Kit, pts: P3[], hex: number, closed = false, gap = 0.0085, size = 0.0011): void {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n = Math.round(c.getLength() / gap);
  const list = c.getSpacedPoints(n * 2);
  for (let i = 0; i + 1 < list.length; i += 2) k.add('fabric', rod(list[i].toArray() as P3, list[i + 1].toArray() as P3, size, size, 4, true), hex, [-0.2, 0]);
}

/** Air vent in the plane z = 0. */
function vent(k: Kit, w: number, h: number): void {
  k.add('plain', slab(w, h, 0.004, 0.004, 0, 0, -0.012), 0x030303, [0.9, 0]);
  for (const s of [-1, 1]) { k.add('brushed', slab(w + 0.008, 0.005, 0.014, 0.002, 0, (s * (h + 0.003)) / 2, 0), 0xaab0b4, [0, 0.9]); k.add('brushed', slab(0.005, h + 0.008, 0.014, 0.002, (s * (w + 0.003)) / 2, 0, 0), 0xaab0b4, [0, 0.9]); }
  const n = Math.max(3, Math.round(h / 0.0115));
  for (let i = 0; i < n; i++) k.at(place(0, h * ((i + 0.5) / n - 0.5), -0.002, 0.45), () => k.add('soft', slab(w - 0.003, 0.0022, 0.013, 0.001), 0x1a1b1d));
  for (let i = 1; i < 5; i++) k.add('soft', slab(0.0018, h - 0.003, 0.008, 0.0008, w * (i / 5 - 0.5), 0, -0.007), 0x141517);
  k.add('plain', slab(0.011, 0.009, 0.009, 0.002, 0, 0, 0.006), 0xbfc4c8, SATIN);
}

/** A turning knob with a knurled edge and a mark. */
function knob(k: Kit, x: number, y: number, r: number, mark: Sign | null, turn = 0): void {
  k.at(place(x, y, 0), () => {
    k.add('plain', turned([[r * 1.28, 0], [r * 1.28, 0.002], [r * 1.16, 0.003]]), 0x0d0e10, BLACK);
    k.add('soft', turned([[r, 0], [r, 0.014], [r * 0.93, 0.017], [0, 0.0172]], 40), 0x232528);
    for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; k.add('soft', rod([Math.cos(a) * r, Math.sin(a) * r, 0.002], [Math.cos(a) * r, Math.sin(a) * r, 0.014], 0.0009, 0.0009, 4, true), 0x34373a); }
    k.add('plain', turned([[r * 0.9, 0.0168], [r * 0.97, 0.0172], [r * 0.97, 0.018], [r * 0.9, 0.018]], 40), 0xb9bec2, CHROME);
    k.at(place(0, 0, 0, 0, 0, turn), () => k.add('plain', slab(0.0016, r * 0.6, 0.001, 0.0004, 0, r * 0.5, 0.0178), 0xff7a2a, [0.4, 0], 0.2));
    if (mark) k.print(0.012, 0.012, 0, r * 1.28 + 0.009, 0.0012, sign(mark), 0.8, 4000);
  });
}

const button = (k: Kit, x: number, y: number, w: number, h: number, mark: Sign | null, colour?: string, lit = 0.8): void => {
  k.add('soft', slab(w, h, 0.007, 0.0022, x, y, 0.001), 0x1c1e20, [-0.1, 0]);
  if (mark) k.print(Math.min(w, h) * 0.72, Math.min(w, h) * 0.72, x, y, 0.0049, sign(mark, colour), lit, 4200);
};
/** A switch one tips, with its lamp, as in trucks and buses. */
function rocker(k: Kit, x: number, y: number, mark: Sign, colour?: string, on = false): void {
  k.add('plain', slab(0.0245, 0.043, 0.004, 0.002, x, y, 0), 0x08090a, [0.6, 0]);
  k.at(place(x, y, 0.004, on ? 0.16 : -0.16), () => {
    k.add('soft', slab(0.0205, 0.039, 0.009, 0.002), 0x232629, [-0.1, 0]);
    k.print(0.014, 0.014, 0, 0.008, 0.0048, sign(mark, colour), 0.7, 4200);
    k.add('plain', slab(0.008, 0.003, 0.001, 0.0004, 0, -0.012, 0.0048), on ? 0x38e06a : 0x1b3a24, [0.3, 0], on ? 2 : 0);
  });
}

export interface Needle { at: THREE.Matrix4; dial: Dial }

/** Regions of the live picture, u0 v0 u1 v1: see display.ts. */
export const LIVE: Record<'nav' | 'trip' | 'meter' | 'clock', [number, number, number, number]> = { nav: [0, 1 - 400 / 512, 640 / 1024, 1], trip: [640 / 1024, 0.75, 1, 1], meter: [640 / 1024, 0.5, 1, 0.75], clock: [640 / 1024, 0.25, 1, 0.5] };

/** The instruments, under their hood. Returns what the needles turn on. */
function cluster(k: Kit, c: Cab, t: Trim, top: number, max: number): Needle[] {
  const [dx, dy] = c.dash, zd = c.eye[2], big = c.kind === 'heavy' || c.kind === 'bus', w = big ? 0.43 : 0.345, h = big ? 0.15 : 0.122, needles: Needle[] = [];
  const cy = dy - (big ? 0.03 : 0.022), m = face(dx - 0.03, cy, zd, big ? 0.32 : 0.28);
  k.at(m, () => {
    k.add('plain', slab(w, h, 0.02, 0.022, 0, 0, -0.014), 0x060708, [0.5, 0]);
    const put = (x: number, y: number, r: number, what: Dial['what'], scale: Parameters<typeof dial>[0], from = FROM, sweep = SWEEP) => {
      k.print(r * 2, r * 2, x, y, -0.0033, dial(scale, from, sweep), 0.85, r > 0.03 ? 4200 : 5200);
      k.add('plain', turned([[r * 1.0, -0.004], [r * 1.01, 0.004], [r * 1.06, 0.004], [r * 1.09, -0.004]], 56), 0xc4c9cd, CHROME);
      k.add('plain', turned([[0, 0.007], [r * 0.13, 0.0065], [r * 0.14, 0.001]], 24), 0x101113, [0.3, 0]);
      needles.push({ at: m.clone().multiply(place(x, y, 0.0035)), dial: { x, y, r, from, sweep, max: scale.max, what } });
    };
    const R = big ? 0.06 : 0.0505, X = big ? 0.082 : 0.083, kmh = { max: top, step: top > 190 ? 20 : top > 100 ? 20 : 10, minor: 4, title: 'km/h' };
    put(-X, 0, R, 'revs', { max, step: big ? 5 : 1, minor: big ? 5 : 4, red: big ? 25 : max - 1.5, title: big ? 'r/min x100' : 'r/min x1000' });
    put(X, 0, R, 'speed', kmh);
    const small = big ? 0.026 : 0.021, half = (210 * Math.PI) / 180, arc = (240 * Math.PI) / 180;
    const sx = big ? 0.178 : 0.151;
    put(-sx, big ? 0.032 : -0.018, small, 'heat', { max: 1, step: 0.25, minor: 1, red: 0.85, names: ['C', 'H'], title: '°C' }, half, arc);
    put(sx, big ? 0.032 : -0.018, small, 'fuel', { max: 1, step: 0.25, minor: 1, names: ['E', 'F'], title: 'nafta' }, half, arc);
    if (big) { put(-sx, -0.035, small, 'air', { max: 12, step: 3, minor: 3, names: ['0', '12'], title: 'bar' }, half, arc); put(sx, -0.035, small, 'air', { max: 12, step: 3, minor: 3, names: ['0', '12'], title: 'bar' }, half, arc); }
    k.screen(0.056, 0.0187, 0, big ? -0.03 : -0.034, -0.0032, LIVE.trip);
  });
  // The hood over it: an arch that comes towards the driver
  const arch = (out: number, lift: number) => (u: number, v: number): P3 => {
    const a = Math.PI * u, half = w / 2 + 0.018 + out, q = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.42, s = Math.abs(Math.sin(a)) ** 0.5;
    return [dx + 0.13 - v * (0.215 - 0.05 * (1 - s)), cy - h / 2 + (h + 0.016 + out + lift) * s * (0.93 + 0.07 * (1 - q * q)) - 0.03 * (1 - v) * s, zd - q * half * (1 - 0.06 * v)];
  };
  k.add('leather', sheet(44, 8, arch(0.012, 0)), t.dash);
  k.add('soft', sheet(44, 8, arch(0, 0)), 0x141517);
  const edge: P3[] = Array.from({ length: 30 }, (_, i) => { const a = arch(0.006, 0)(i / 29, 1); return [a[0], a[1], a[2]]; });
  k.add('leather', pipe(edge, 0.0078, 60, 10), t.dash);
  stitches(k, edge.map(([x, y, z]) => [x + 0.016, y + 0.0075, z] as P3).slice(3, -3), t.stitch);
  return needles;
}

/** Outline of the dashboard from the windscreen back to the driver and down. */
function dashLine(c: Cab): THREE.SplineCurve {
  const [fx, fy] = c.front, [dx, dy] = c.dash, low = Math.max(0.3, Math.min(0.42, dy - c.floor - 0.3));
  const van = c.kind === 'van';
  const pts = [[fx - 0.005, fy + (van ? 0.01 : -0.02)], [fx - 0.07, van ? fy + 0.022 : Math.min(fy, dy) + 0.004], [dx + 0.16, dy + 0.012], [dx + 0.045, dy + 0.008], [dx + 0.004, dy - 0.022], [dx + 0.004, dy - 0.075], [dx + 0.03, dy - 0.14], [dx + 0.036, dy - 0.24], [dx + 0.07, dy - low + 0.05], [dx + 0.2, dy - low]];
  return new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
}

/** Dashboard, instruments, controls. */
export function dashboard(k: Kit, c: Cab, t: Trim, kind: string, top: number): Needle[] {
  const [dx, dy] = c.dash, zd = c.eye[2], line = dashLine(c), pts = line.getSpacedPoints(70), half = c.base - 0.01, big = c.kind === 'heavy' || c.kind === 'bus';
  const at = (u: number, v: number, lift = 0): P3 => {
    const i = v * 70, a = pts[Math.min(70, Math.floor(i))], b = pts[Math.min(70, Math.floor(i) + 1)], f = i % 1, s = 2 * u - 1, wrap = Math.abs(s) ** 6 * 0.05;
    const nx = b.y - a.y, ny = a.x - b.x, l = Math.hypot(nx, ny) || 1;
    return [a.x + (b.x - a.x) * f - wrap * (v > 0.3 ? 1 : 0) + (nx / l) * lift, a.y + (b.y - a.y) * f + (ny / l) * lift, s * half];
  };
  const cut = 0.56; // where the soft top ends and the lower part begins
  k.add(t.strip === 'wood' || t.seatStuff === 'leather' ? 'leather' : 'soft', sheet(60, 56, (u, v) => at(u, v * cut)), t.dash);
  k.add('soft', sheet(60, 24, (u, v) => at(u, cut + v * (1 - cut))), t.low);
  k.add('soft', pipe(Array.from({ length: 20 }, (_, i) => at(i / 19, cut)), 0.003, 40, 6), 0x0a0b0c);
  stitches(k, Array.from({ length: 24 }, (_, i) => at(0.02 + (i / 23) * 0.96, 0.455, 0.0012)), t.stitch);
  // Strip of wood, metal or lacquer across the passenger side
  const mid = big ? zd + 0.44 : 0, su = (mid + (big ? 0.2 : 0.14) + half) / (2 * half);
  k.add(t.strip, sheet(30, 8, (u, v) => at(su + (0.985 - su) * u, 0.505 + v * 0.045, 0.004 * Math.sin(Math.PI * Math.min(1, Math.max(0, v))) + 0.001)), t.stripHex, t.strip === 'plain' ? BLACK : t.strip === 'brushed' ? [0, 0.9] : [0, 0]);
  // Defrosting slot along the glass
  k.add('plain', sheet(40, 2, (u, v) => at(0.12 + u * 0.76, 0.06 + v * 0.018, 0.0015)), 0x040404, [0.9, 0]);
  for (let i = 0; i < 60; i++) k.add('soft', rod(at(0.12 + (i / 59) * 0.76, 0.058, 0.002), at(0.12 + (i / 59) * 0.76, 0.08, 0.002), 0.001, 0.001, 4), 0x202224);
  if (c.kind === 'car' || c.kind === 'van') {
    // Plastic panel under the wipers: it covers the cut edge of the bonnet
    const [cx, cy] = c.front, y = (v: number) => Math.max(dy, cy) + (c.kind === 'van' ? 0.028 : 0.002) + 0.014 * v;
    k.add('soft', sheet(24, 4, (u, v) => { const s = 2 * u - 1; return [cx + 0.085 - v * 0.15 - 0.03 * s ** 4, y(1 - v), s * (c.base + 0.03)]; }), 0x17181a);
    for (let i = 0; i < 3; i++) k.add('plain', slab(0.005, 0.002, half * 1.5, 0.0005, cx + 0.05 - i * 0.02, y(0.8 - i * 0.13) + 0.001, 0), 0x050506);
  }
  const needles = cluster(k, c, t, top, big ? 30 : 8);

  // Vents at both ends
  for (const s of [-1, 1]) k.at(face(dx - 0.012, dy - 0.055, s * (half - 0.085), 0.12, -s * 0.3), () => vent(k, 0.095, 0.05));

  // Glove box
  const gz0 = mid + (big ? 0.24 : 0.17), gz1 = half - 0.045, gm = (gz0 + gz1) / 2, gw = gz1 - gz0;
  if (gw > 0.15) k.at(face(dx + 0.024, dy - 0.2, gm, -0.03), () => {
    k.add('soft', slab(gw, 0.155, 0.014, 0.012), t.low);
    k.add('plain', slab(0.085, 0.021, 0.008, 0.004, 0, 0.05, 0.007), 0x131416, [0.45, 0]);
    k.add('plain', slab(0.07, 0.007, 0.006, 0.002, 0, 0.046, 0.011), 0xb9bec2, SATIN);
    k.add('plain', turned([[0, 0.0015], [0.005, 0.0015], [0.0055, 0]], 16).translate(gw * 0.36, 0.05, 0.008), 0xc4c9cd, CHROME);
  });

  // Middle: screen or radio, vents, climate
  k.at(face(dx - 0.006, dy - 0.155, mid, 0.1, big ? -0.25 : -0.1), () => {
    k.add('plain', slab(0.235, 0.225, 0.022, 0.014, 0, 0, -0.006), 0x0b0c0e, BLACK);
    k.add('brushed', slab(0.243, 0.233, 0.012, 0.016, 0, 0, -0.006), 0x9ea4a8, [0, 0.9]);
    for (const s of [-1, 1]) k.at(place(s * 0.056, 0.083, 0.006), () => vent(k, 0.094, 0.036));
    button(k, 0, 0.046, 0.03, 0.019, 'hazard', undefined, 1);
    for (const [i, n] of (['lock', 'defrost'] as Sign[]).entries()) button(k, (i ? 1 : -1) * 0.041, 0.046, 0.03, 0.016, n);
    for (const [i, n] of (['light', 'wiper'] as Sign[]).entries()) button(k, (i ? 1 : -1) * 0.079, 0.046, 0.03, 0.016, n);
    k.at(place(0, 0, 0.005), () => {
      // Radio
      k.add('plain', slab(0.184, 0.05, 0.006, 0.003, 0, 0.005, 0), 0x131518, [0.3, 0]);
      k.screen(0.094, 0.0313, 0, 0.01, 0.0034, LIVE.clock);
      for (let i = 0; i < 6; i++) { k.add('soft', slab(0.0145, 0.008, 0.004, 0.0015, -0.04 + i * 0.016, -0.0135, 0.003), 0x272a2d); k.print(0.01, 0.0065, -0.04 + i * 0.016, -0.0135, 0.0053, text(String(i + 1), '#dfe5ea', 0.95), 0.8, 4200); }
      knob(k, -0.072, 0.007, 0.0125, null, 0.7);
      knob(k, 0.072, 0.007, 0.0125, null, -0.3);
      for (const [i, n] of ([null, 'fan', null] as const).entries()) knob(k, (i - 1) * 0.07, -0.062, 0.0185, n, [-0.9, 0.35, 1.3][i]);
      k.print(0.05, 0.009, -0.07, -0.0345, 0.0009, text('FRÍO   CALOR', '#9fd0ff', 0.9, 700), 0.8, 4200);
      k.print(0.05, 0.009, 0.07, -0.0345, 0.0009, text('0  1  2  3  4', '#e8ecef', 0.9, 700), 0.8, 4200);
      k.add('plain', turned([[0.0105, 0], [0.0105, 0.003], [0.008, 0.0034], [0.0078, -0.01], [0, -0.01]], 24).translate(-0.02, -0.097, 0), 0x1b1d1f, [0.5, 0]);
      k.add('plain', slab(0.015, 0.008, 0.003, 0.001, 0.02, -0.097, 0), 0x2b2e31, [0.4, 0]);
      k.add('plain', slab(0.011, 0.0045, 0.0034, 0.0005, 0.02, -0.097, 0), 0x3f8fe0, [0.4, 0], 0.15);
    });
  });
  if (kind === 'auto' || kind === 'ambulancia' || kind === 'autobomba') {
    // A large screen stands on top of the middle
    k.at(face(dx - 0.02, dy + 0.033, mid, 0.09, big ? -0.35 : -0.2), () => {
      k.add('plain', slab(0.214, 0.139, 0.013, 0.011), 0x08090a, BLACK);
      k.add('brushed', slab(0.2155, 0.1405, 0.007, 0.0115, 0, 0, -0.002), 0xa4aaae, [0, 0.9]);
      k.screen(0.2, 0.125, 0, 0, 0.0069, LIVE.nav);
    });
    k.add('soft', slab(0.05, 0.1, 0.12, 0.015, dx + 0.035, dy - 0.005, mid), t.dash);
  } else {
    // A telephone in a holder gives the way
    k.at(face(dx - 0.005, dy + 0.075, mid + 0.01, 0.12, -0.3), () => {
      k.add('plain', slab(0.152, 0.077, 0.0085, 0.008), 0x0a0a0b, BLACK);
      k.screen(0.143, 0.0695, 0, 0, 0.0046, [0.02, 1 - 365 / 512, 0.605, 1 - 42 / 512]);
      for (const s of [-1, 1]) k.add('rubber', slab(0.011, 0.045, 0.016, 0.003, s * 0.079, 0, -0.001), 0x17181a);
      k.add('soft', slab(0.15, 0.045, 0.008, 0.004, 0, 0, -0.01), 0x1d1f22);
      k.add('soft', ball([0.013, 0.013, 0.013], 0, 0, -0.021), 0x26282b);
      k.add('soft', pipe([[0, 0, -0.02], [0, -0.02, -0.05], [0, -0.075, -0.05]], 0.0065), 0x1a1b1d);
      k.add('plain', pipe([[0.076, -0.015, 0], [0.1, -0.06, -0.01], [0.06, -0.12, -0.03], [0.03, -0.2, 0.014], [0.02, -0.255, 0.012]], 0.0017, 40, 6), 0xe9e9e6, [0.5, 0]);
    });
  }
  return needles;
}

/** What only some vehicles have on the dashboard. */
export function extras(k: Kit, c: Cab, kind: string): void {
  const [dx, dy] = c.dash, zd = c.eye[2], big = c.kind === 'heavy' || c.kind === 'bus';
  if (kind === 'taxi') {
    // The meter: "reloj", and the licence of the driver on the passenger side
    k.at(face(dx + 0.005, dy + 0.043, 0.21, 0.1, -0.4), () => {
      k.add('plain', slab(0.142, 0.064, 0.05, 0.006, 0, 0, -0.02), 0x15171a, [0.45, 0]);
      k.screen(0.118, 0.0393, 0, 0.006, 0.0056, LIVE.meter);
      for (let i = 0; i < 5; i++) k.add('soft', slab(0.016, 0.0065, 0.004, 0.0015, -0.046 + i * 0.023, -0.0235, 0.005), [0xb5241c, 0x2c2f33, 0x2c2f33, 0x2c2f33, 0x2f9a4c][i]);
    });
    k.at(face(dx + 0.02, dy + 0.066, 0.43, 0.25, -0.35), () => {
      k.add('plain', slab(0.115, 0.082, 0.004, 0.003), 0xd9dde0, [0.1, 0]);
      k.print(0.106, 0.074, 0, 0, 0.0023, (g, w, h) => {
        g.fillStyle = '#f5d24a'; g.fillRect(0, 0, w, h); g.fillStyle = '#16181b'; g.fillRect(0, 0, w, h * 0.2);
        g.fillStyle = '#f5d24a'; g.font = `800 ${h * 0.13}px Arial`; g.textAlign = 'center'; g.fillText('TAXI', w / 2, h * 0.15);
        g.fillStyle = '#c7b592'; g.fillRect(w * 0.06, h * 0.28, w * 0.28, h * 0.5); g.fillStyle = '#33261d'; g.beginPath(); g.arc(w * 0.2, h * 0.47, h * 0.11, 0, 7); g.fill(); g.fillRect(w * 0.1, h * 0.62, w * 0.2, h * 0.16);
        g.fillStyle = '#1b1d20'; for (let i = 0; i < 5; i++) g.fillRect(w * 0.41, h * (0.3 + i * 0.1), w * (0.5 - (i % 3) * 0.1), h * 0.035);
        for (let i = 0; i < 40; i++) g.fillRect(w * (0.08 + i * 0.021), h * 0.85, w * (i % 3 ? 0.006 : 0.012), h * 0.1);
      }, 0, 3600);
    });
  }
  if (kind === 'ambulancia' || kind === 'autobomba' || kind === 'patrullero') k.at(face(dx - 0.014, dy - 0.045, zd + (big ? 0.72 : 0.72), 0.1, -0.35), () => {
    // Siren and beacons, and a radio with its microphone
    k.add('plain', slab(0.2, 0.06, 0.05, 0.005, 0, 0, -0.02), 0x1a1c1f, [0.45, 0]);
    for (let i = 0; i < 5; i++) rocker(k, -0.076 + i * 0.03, 0, (['siren', 'horn', 'light', 'lamp', 'fan'] as Sign[])[i], i ? '#e8ecef' : undefined, i === 0);
    knob(k, 0.078, -0.004, 0.011, null, 0.5);
    k.at(place(0.01, -0.085, 0), () => {
      k.add('plain', slab(0.17, 0.045, 0.05, 0.004, 0, 0, -0.02), 0x0f1113, [0.5, 0]);
      k.print(0.05, 0.018, -0.03, 0.006, 0.0056, text('CANAL 04', '#1d2b12', 0.6, 800, '#9fd05a'), -0.7, 3600);
      knob(k, 0.06, 0.004, 0.01, null, 1);
      k.add('soft', pad(0.03, 0.065, 0.045, 5).rotateY(Math.PI / 2).translate(-0.12, -0.02, 0.01), 0x1b1d1f);
      const coil: P3[] = Array.from({ length: 90 }, (_, i) => { const s = i / 89; return [-0.12 + s * 0.07 + Math.cos(i * 1.1) * 0.006, -0.055 - Math.sin(s * Math.PI) * 0.12 + s * 0.03, 0.012 + Math.sin(i * 1.1) * 0.006]; });
      k.add('rubber', pipe(coil, 0.002, 260, 6), 0x121315);
    });
  });
  if (big) {
    // Row of switches left and right of the instruments, and the parking brake
    for (const s of [-1, 1]) k.at(face(dx - 0.008, dy - 0.15, zd + s * 0.235, 0.05, -s * 0.25), () => {
      k.add('plain', slab(0.125, 0.11, 0.01, 0.006, 0, 0, -0.004), 0x0d0f11, [0.5, 0]);
      const names: Sign[] = s < 0 ? ['lamp', 'light', 'wiper', 'fan', 'horn', 'defrost', 'lock', 'air'] : kind === 'colectivo' ? ['door', 'door', 'light', 'light', 'fan', 'note', 'hazard', 'air'] : ['hazard', 'light', 'fan', 'defrost', 'lock', 'note', 'horn', 'air'];
      names.forEach((n, i) => rocker(k, -0.0435 + (i % 4) * 0.029, i < 4 ? 0.026 : -0.026, n, undefined, i === 0));
    });
    k.at(face(dx - 0.03, dy - 0.25, zd + 0.24, 0.5), () => {
      k.add('plain', turned([[0.022, -0.01], [0.022, 0.006], [0.012, 0.01], [0.009, 0.03]], 28), 0x15171a, [0.4, 0]);
      k.add('plain', pad(0.02, 0.05, 0.05, 2.5).rotateY(Math.PI / 2).translate(0, 0, 0.042), 0xd8b012, [0.35, 0]);
      k.print(0.03, 0.03, 0, 0, 0.0535, sign('brake', '#101010'), 0, 3600);
    });
    // Small fan on the post of the windscreen
    const q: P3 = [c.front[0] - 0.14, c.front[1] + 0.13, zd - (c.base + zd) + 0.12];
    k.at(face(q[0], q[1], q[2], 0, 0.55), () => {
      for (const r of [0.065, 0.045, 0.024]) for (const z of [-0.018, 0.018]) k.add('plain', new THREE.TorusGeometry(r, 0.0011, 6, 40).translate(0, 0, z), 0xb9bec2, CHROME);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); k.add('plain', pipe([[x * 0.012, y * 0.012, 0.02], [x * 0.06, y * 0.06, 0.019], [x * 0.066, y * 0.066, 0], [x * 0.06, y * 0.06, -0.019]], 0.0009, 12, 5), 0xb9bec2, CHROME); }
      for (let i = 0; i < 4; i++) k.at(place(0, 0, 0, 0, 0, (i * Math.PI) / 2), () => k.add('plain', pad(0.005, 0.045, 0.03, 2.5).rotateY(Math.PI / 2 + 0.5).translate(0, 0.032, 0), 0x3c6fa0, [0.3, 0]));
      k.add('soft', rod([0, 0, 0.012], [0, 0, -0.045], 0.014), 0x202326);
      k.add('soft', pipe([[0, 0, -0.035], [0, -0.06, -0.04], [0, -0.12, -0.02]], 0.006), 0x202326);
    });
  }
  if (kind === 'colectivo' || kind === 'camion') {
    // Painted board above the windscreen, with a fringe
    const wide = (c.top - 0.06) * 2, h = kind === 'colectivo' ? 0.17 : 0.13, x = c.head[0] - 0.05, y = c.head[1] - h / 2 + 0.03;
    k.at(face(x, y, 0, -0.12), () => {
      k.add('plain', slab(wide, h, 0.016, 0.004, 0, 0, -0.01), 0x0c1a40, BLACK);
      k.print(wide * 0.985, h * 0.94, 0, 0, 0.0005, fileteado(kind === 'colectivo' ? 'Almagro mío' : 'El Porteño'), 0.12, 900, 0.25);
      for (let i = 0; i < wide / 0.014; i++) k.add('fabric', rod([-wide / 2 + 0.007 + i * 0.014, -h / 2, -0.004], [-wide / 2 + 0.007 + i * 0.014, -h / 2 - 0.032, -0.002], 0.0032, 0.0045, 6), i % 2 ? 0xe0ac28 : 0x8f1a16, [-0.2, 0]);
      k.add('fabric', rod([-wide / 2, -h / 2 - 0.002, -0.003], [wide / 2, -h / 2 - 0.002, -0.003], 0.0055), 0xe0ac28);
    });
  }
}

/** Steering wheel in the plane z = 0, for a hand-made rim of radius R. */
export function wheel(k: Kit, c: Cab, t: Trim): void {
  const R = c.wheel.r, big = R > 0.21, r = big ? 0.0155 : 0.0165;
  k.add('leather', new THREE.TorusGeometry(R, r, 18, 110), 0x1e1f21);
  if (!big) for (const a of [0, Math.PI]) k.add('leather', new THREE.TorusGeometry(R, r * 1.1, 18, 24, 0.75).rotateZ(a - 0.28), 0x17181a, [-0.08, 0]);
  const ringAt = (q: number, z: number, n = 60): P3[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * q, Math.sin(a) * q, z]; });
  if (!big) stitches(k, ringAt(R - r * 0.94, r * 0.38), t.stitch, true, 0.0075);
  else for (let i = 0; i < 20; i++) k.add('leather', ball([0.006, 0.008, 0.006], Math.cos((i / 20) * 6.283) * (R + 0.001), Math.sin((i / 20) * 6.283) * (R + 0.001), -0.0125), 0x1e1f21);
  // Spokes and hub
  const arms = big ? [0.2, Math.PI - 0.2, Math.PI + 0.75, -0.75] : [0, Math.PI, -Math.PI / 2], sink = -0.022;
  for (const a of arms) k.at(place(0, 0, 0, 0, 0, a), () => {
    const wide = big ? 0.03 : a === -Math.PI / 2 ? 0.034 : 0.042;
    k.add('soft', sheet(14, 8, (u, v) => { const x = 0.05 + u * (R - 0.05), q = (v - 0.5) * wide * (1 - 0.35 * Math.sin(Math.PI * u)); return [x, q, sink * (1 - u * u) + 0.004 * Math.cos((v - 0.5) * Math.PI)]; }), 0x1d1f21);
    k.add('soft', sheet(14, 4, (u, v) => { const x = 0.05 + u * (R - 0.05), q = (v - 0.5) * wide * (1 - 0.35 * Math.sin(Math.PI * u)); return [x, q, sink * (1 - u * u) - 0.008]; }), 0x1d1f21);
    k.add('brushed', slab(R * 0.36, 0.005, 0.005, 0.002, R * 0.72, big ? 0 : -wide * 0.3, sink * 0.45 + 0.003), 0xb9bec2, [0, 0.9]);
  });
  if (big) { k.add('soft', turned([[0.075, -0.045], [0.078, -0.012], [0.066, 0.002], [0.03, 0.006], [0, 0.0065]], 48), 0x202225); k.add('brushed', new THREE.TorusGeometry(0.07, 0.0028, 8, 60).translate(0, 0, 0), 0xb9bec2, [0, 0.9]); }
  else { k.add('leather', pad(0.055, 0.118, 0.155, 3.2).rotateY(Math.PI / 2).translate(0, -0.006, -0.018), 0x202225, [-0.05, 0]); k.add('soft', pipe([[-0.06, 0.018, 0.0062], [-0.03, 0.032, 0.0075], [0, 0.036, 0.008], [0.03, 0.032, 0.0075], [0.06, 0.018, 0.0062]], 0.0012, 30, 6), 0x060607); k.print(0.032, 0.0075, 0.045, -0.042, 0.0073, text('AIRBAG', '#8b9197', 0.9, 700), 0, 4200); }
  k.at(place(0, big ? 0 : 0.002, big ? 0.006 : 0.0095), () => {
    k.add('plain', turned([[0.021, 0], [0.021, 0.002], [0.0185, 0.0035]], 40), 0xc9ced2, CHROME);
    k.add('plain', turned([[0.0185, 0.003], [0, 0.0034]], 40), 0x101317, BLACK);
    // A small sun, badge of no real make
    k.add('plain', turned([[0.0062, 0.0036], [0.0055, 0.0048], [0, 0.0056]], 24), 0xd5dade, CHROME);
    for (let i = 0; i < 12; i++) k.at(place(0, 0, 0.0038, 0, 0, (i * Math.PI) / 6), () => k.add('plain', slab(0.0016, i % 2 ? 0.0045 : 0.0065, 0.0012, 0.0005, 0, i % 2 ? 0.0105 : 0.0115, 0), 0xd5dade, CHROME));
  });
  if (!big) {
    for (const s of [-1, 1]) {
      const names: Sign[] = s < 0 ? ['plus', 'minus', 'note'] : ['plus', 'minus', 'phone'];
      k.at(place(s * 0.104, 0.001, -0.008), () => {
        k.add('plain', slab(0.036, 0.034, 0.008, 0.007), 0x0d0e10, BLACK);
        names.forEach((n, i) => button(k, i < 2 ? 0 : 0, i < 2 ? (i ? -0.0095 : 0.0095) : 0, i < 2 ? 0.026 : 0.012, i < 2 ? 0.0085 : 0.0085, n, undefined, 1));
      });
    }
  }
}

/** Column, stalks and key: what does not turn. In the plane of the wheel. */
export function column(k: Kit, c: Cab, t: Trim): void {
  const big = c.wheel.r > 0.21;
  k.add('soft', pad(0.17, 0.1, 0.095, 4).rotateY(Math.PI / 2).translate(0, -0.006, -0.135), t.dash);
  k.add('soft', pad(0.28, 0.085, 0.085, 5).rotateY(Math.PI / 2).translate(0, -0.008, -0.24), t.dash);
  for (const s of [-1, 1]) {
    k.add('soft', pipe([[s * 0.04, 0.012, -0.085], [s * 0.085, 0.016, -0.072], [s * 0.15, 0.024, -0.058]], 0.0062, 20, 10), 0x1a1c1e);
    k.add('soft', pad(0.02, 0.019, 0.045, 3).translate(s * 0.158, 0.025, -0.056), 0x1f2124);
    k.add('plain', new THREE.TorusGeometry(0.0085, 0.0009, 6, 24).rotateY(Math.PI / 2).translate(s * 0.14, 0.022, -0.06), 0xb9bec2, CHROME);
    k.print(0.013, 0.013, s * 0.158, 0.025, -0.0455, sign(s < 0 ? 'lamp' : 'wiper', '#e8ecef'), 0.8, 4200);
  }
  // Key, with its fob hanging
  k.at(place(big ? 0.055 : 0.052, -0.03, -0.1, 0, 1.1), () => {
    k.add('plain', turned([[0.014, -0.01], [0.014, 0], [0.0095, 0.002], [0, 0.002]], 24), 0xaeb4b8, SATIN);
    k.add('plain', slab(0.022, 0.03, 0.007, 0.003, 0, 0, 0.018), 0x0f1012, [0.4, 0]);
    k.add('plain', new THREE.TorusGeometry(0.009, 0.0011, 6, 24).translate(0, -0.022, 0.018), 0xc4c9cd, CHROME);
    k.add('leather', slab(0.02, 0.046, 0.004, 0.003, 0.002, -0.054, 0.018), 0x6aa6dd);
    k.add('leather', slab(0.0205, 0.0155, 0.0046, 0.002, 0.002, -0.054, 0.018), 0xf2f2ee);
  });
}

/** One seat, its cushion centred on (x, z), top at y. */
export function seat(k: Kit, x: number, y: number, z: number, t: Trim, wide = 0.5, lean = 0.2, head = true): void {
  const s = t.seatStuff, lines = s === 'leather' ? 7 : 4, cw = wide - 0.17;
  const block = (long: number, thick: number) => {
    // Lying block: long along x, face up. The middle, its seams, and the swollen sides
    k.add(s, pad(long - 0.01, thick, cw + 0.02, 5), t.seat);
    for (let i = 1; i < lines; i++) { const u = (i / lines - 0.5) * (long - 0.06); k.add(s, pipe([[u, thick / 2 - 0.001, -cw / 2 + 0.008], [u, thick / 2 + 0.0015, 0], [u, thick / 2 - 0.001, cw / 2 - 0.008]], 0.0024, 12, 6), t.bolster); }
    for (const e of [-1, 1]) {
      k.add('leather', pad(long, thick + 0.035, 0.1, 3.1).rotateX(-e * 0.14).translate(0, 0.006, e * (cw / 2 + 0.042)), t.bolster);
      const seam: P3[] = [[-long / 2 + 0.03, thick / 2 + 0.001, e * (cw / 2 - 0.001)], [0, thick / 2 + 0.006, e * (cw / 2 - 0.001)], [long / 2 - 0.03, thick / 2 + 0.001, e * (cw / 2 - 0.001)]];
      k.add('leather', pipe(seam, 0.0032, 24, 7), t.stitch === 0xd0342a ? t.stitch : t.bolster);
      stitches(k, seam.map(([a, b, d]) => [a, b + 0.0045, d + e * 0.009] as P3), t.stitch);
    }
  };
  k.at(place(x, y - 0.055, z, 0, 0, 0.07), () => block(0.5, 0.12));
  k.at(place(x - 0.235, y + 0.02, z, 0, 0, lean), () => {
    k.at(place(-0.035, 0.3, 0, 0, 0, -Math.PI / 2), () => block(0.6, 0.12));
    k.add('soft', pad(0.025, 0.56, wide - 0.05, 6).translate(-0.095, 0.3, 0), t.low);
    if (!head) return;
    for (const e of [-1, 1]) k.add('plain', rod([-0.05, 0.55, e * 0.055], [-0.05, 0.68, e * 0.055], 0.0065), 0xbfc4c8, CHROME);
    k.add(s, pad(0.1, 0.17, 0.265, 3.4).translate(-0.045, 0.735, 0), t.seat);
    k.add('leather', pipe([[0.004, 0.735, -0.1], [0.0065, 0.735, 0], [0.004, 0.735, 0.1]], 0.002, 14, 6), t.bolster);
  });
  // Rails, height wheel, buckle
  for (const e of [-1, 1]) k.add('plain', slab(0.5, 0.02, 0.03, 0.003, x, y - 0.16, z + e * 0.17), 0x3a3d40, SATIN);
}

/** Inner face of a door and of the side of the cabin. side -1 is the left one. */
export function door(k: Kit, c: Cab, t: Trim, side: -1 | 1, x0: number, x1: number, first: boolean): void {
  const { belt, floor, base } = c, tall = belt - floor, z = (d: number) => side * (base - d), L = x1 - x0, cx = (x0 + x1) / 2;
  const line = new THREE.SplineCurve([[-0.085, belt - 0.012], [-0.03, belt + 0.004], [0.022, belt - 0.004], [0.034, belt - 0.05], [0.026, belt - tall * 0.3], [0.03, belt - tall * 0.52], [0.05, belt - tall * 0.62], [0.05, floor + 0.07], [0.055, floor - 0.02]].map(([a, b]) => new THREE.Vector2(a, b)));
  const pts = line.getSpacedPoints(48), at = (u: number, v: number, lift = 0): P3 => { const p = pts[Math.round(v * 48)]; return [x0 + 0.006 + u * (L - 0.012), p.y, z(p.x + lift)]; };
  k.add('soft', sheet(20, 14, (u, v) => at(u, (v * 14) / 48)), t.dash);
  k.add(t.seatStuff === 'leather' ? 'leather' : 'fabric', sheet(20, 12, (u, v) => at(u, (14 + v * 12) / 48)), t.seat);
  k.add('soft', sheet(20, 22, (u, v) => at(u, (26 + v * 22) / 48)), t.low);
  for (const v of [14, 26]) k.add('soft', pipe([at(0, v / 48), at(0.5, v / 48, 0.001), at(1, v / 48)], 0.0028, 16, 6), 0x0b0c0d);
  stitches(k, [at(0.01, 11.5 / 48, 0.0015), at(0.5, 11.5 / 48, 0.0015), at(0.99, 11.5 / 48, 0.0015)], t.stitch);
  k.add(t.strip, sheet(16, 4, (u, v) => at(0.12 + u * 0.85, (15 + v * 3) / 48, 0.003)), t.stripHex, t.strip === 'plain' ? BLACK : t.strip === 'brushed' ? [0, 0.9] : [0, 0]);
  k.add('rubber', slab(L, 0.012, 0.014, 0.003, cx, belt + 0.004, z(0.016)), 0x121314);
  for (const x of [x0, x1]) k.add('rubber', pipe([[x, belt, z(0.01)], [x, belt - 0.05, z(0.02)], [x, floor + 0.04, z(0.035)]], 0.008, 20, 8), 0x101112);
  // Arm rest, grip, handle, window buttons
  const ay = belt - tall * 0.36, ax = cx - L * 0.02, al = Math.min(0.46, L * 0.62);
  k.add('leather', pad(al, 0.05, 0.075, 4).translate(ax, ay, z(0.06)), t.bolster);
  stitches(k, [[ax - al / 2 + 0.03, ay + 0.0235, z(0.083)], [ax, ay + 0.0255, z(0.083)], [ax + al / 2 - 0.03, ay + 0.0235, z(0.083)]], t.stitch);
  k.add('soft', pipe([[ax + al * 0.3, ay, z(0.06)], [ax + al * 0.5 + 0.05, ay + 0.045, z(0.066)], [ax + al * 0.5 + 0.09, ay + 0.12, z(0.05)]], 0.013, 20, 12), t.dash);
  k.at(new THREE.Matrix4().makeTranslation(ax + al * 0.24, ay + 0.026, z(0.06)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2)), () => {
    k.add('plain', slab(0.045, 0.1, 0.006, 0.005, 0, 0, 0), 0x0d0e10, BLACK);
    for (let i = 0; i < (first && side < 0 ? 4 : 1); i++) button(k, first && side < 0 ? (i % 2 ? 0.0105 : -0.0105) : 0, 0.022 - Math.floor(i / 2) * 0.034, 0.017, 0.026, 'window');
  });
  k.at(new THREE.Matrix4().makeTranslation(x1 - L * 0.2, belt - 0.095, z(0.042)).multiply(new THREE.Matrix4().makeRotationY(side < 0 ? 0 : Math.PI)), () => {
    k.add('plain', slab(0.11, 0.042, 0.008, 0.014, 0, 0, 0), 0x0b0c0d, [0.4, 0]);
    k.add('plain', slab(0.082, 0.014, 0.011, 0.005, 0.004, 0.002, 0.012), 0xc4c9cd, CHROME);
  });
  // Loudspeaker and pocket
  const sy = floor + tall * 0.2;
  k.at(new THREE.Matrix4().makeTranslation(x1 - 0.13, sy + 0.02, z(0.058)).multiply(new THREE.Matrix4().makeRotationY(side < 0 ? 0 : Math.PI)), () => {
    k.add('plain', turned([[0.075, -0.004], [0.075, 0.004], [0.07, 0.006], [0.068, 0.001], [0, 0.003]], 48), 0x26292c, [0.55, 0]);
    k.print(0.132, 0.132, 0, 0, 0.0045, grille, 0, 2200);
  });
  const pl = Math.max(0.16, L * 0.5), px = x0 + pl / 2 + 0.05;
  k.add('soft', pad(pl, tall * 0.2, 0.055, 7).translate(px, sy - 0.02, z(0.085)), t.low);
  k.add('plain', slab(pl - 0.04, 0.004, 0.03, 0.002, px, sy - 0.02 + tall * 0.1, z(0.086)), 0x060607, [0.9, 0]);
}

/** Floor, mats, pedals and the tunnel with its levers. */
export function ground(k: Kit, c: Cab, t: Trim): void {
  const { floor, base, back } = c, [dx, dy] = c.dash, zd = c.eye[2], work = c.kind === 'heavy' || c.kind === 'bus' || c.kind === 'van', s: Stuff = work ? 'rubber' : 'carpet', end = c.front[0] - 0.02;
  k.add(s, sheet(30, 30, (u, v) => { const x = back + (end - back) * u, rise = Math.max(0, x - (dx + 0.16)) ** 1.3 * 1.7; return [x, Math.min(floor + rise, dy - 0.15), (v * 2 - 1) * (base - 0.01)]; }), work ? 0x3a3c3e : t.carpet);
  for (const m of c.kind === 'bus' ? [-1] : [-1, 1]) {
    const mz = m < 0 ? zd : -zd, mx = c.seat[0] + 0.55;
    k.add('rubber', slab(0.5, 0.012, 0.42, 0.005, mx, floor + 0.007, mz), 0x1a1b1d);
    k.add('leather', pipe([[mx - 0.25, floor + 0.01, mz - 0.21], [mx + 0.25, floor + 0.01, mz - 0.21], [mx + 0.25, floor + 0.01, mz + 0.21], [mx - 0.25, floor + 0.01, mz + 0.21]], 0.005, 60, 6, true), 0x2c2e31);
  }
  // Clutch, brake, accelerator
  [[-0.13, 0.055, 0.06], [-0.015, 0.06, 0.06], [0.105, 0.045, 0.12]].forEach(([z, w, h], i) => k.at(face(dx + 0.17, floor + 0.13, zd + z, i === 2 ? 0.75 : 0.5), () => {
    k.add('brushed', slab(w, h, 0.007, 0.004), 0xaab0b4, [0.05, 0.9]);
    for (let n = 0; n < 4; n++) k.add('rubber', slab(w * 0.82, 0.006, 0.005, 0.002, 0, h * (n / 3.6 - 0.415), 0.005), 0x131416);
    k.add('plain', pipe([[0, 0, -0.004], [0, 0.06, -0.05], [0, 0.2, -0.05]], 0.0075, 14, 8), 0x26292c, [0.5, 0.5]);
  }));
  const sy = c.seat[1], sx = c.seat[0], hump = c.kind === 'car' ? 0 : zd + 0.38, top = c.kind === 'car' ? sy - 0.05 : Math.min(sy - 0.08, floor + 0.28), x0 = sx - 0.24, x1 = dx + 0.07, h = top - floor;
  // Tunnel, with a tray, two holes for cups, and the levers
  k.add('soft', pad(x1 - x0, h * 2, 0.2, 9).translate((x0 + x1) / 2, floor, hump), t.low);
  k.add('plain', slab((x1 - x0) * 0.86, 0.008, 0.15, 0.006, (x0 + x1) / 2 - 0.02, top, hump), 0x0d0e10, BLACK);
  for (const e of [-1, 1]) k.add('brushed', slab((x1 - x0) * 0.86, 0.005, 0.004, 0.002, (x0 + x1) / 2 - 0.02, top + 0.004, hump + e * 0.073), 0xaab0b4, [0, 0.9]);
  const gx = Math.min(sx + 0.4, dx - 0.2);
  k.at(place(gx, top + 0.004, hump, 0, 0, 0.12), () => {
    // Pleated boot
    k.add('leather', sheet(56, 14, (u, v) => { const a = u * Math.PI * 2, r = (0.052 * (1 - v) ** 1.15 + 0.011) * (1 + 0.06 * Math.sin(v * 26) * (1 - v) + 0.05 * Math.cos(a * 4)); return [Math.cos(a) * r, v * 0.085, Math.sin(a) * r]; }), t.bolster);
    k.add('plain', new THREE.TorusGeometry(0.058, 0.004, 8, 40).rotateX(Math.PI / 2), 0xb9bec2, CHROME);
    k.add('plain', rod([0, 0.07, 0], [0, 0.15, 0], 0.0065), 0xc4c9cd, CHROME);
    k.add('plain', rod([0, 0.128, 0], [0, 0.136, 0], 0.0125), 0xc4c9cd, CHROME);
    k.add('leather', ball([0.0245, 0.03, 0.0245], 0, 0.162, 0), 0x17181a, [-0.1, 0]);
    k.at(place(-0.0035, 0.1915, 0, -Math.PI / 2, 0, 0), () => k.at(place(0, 0, 0, 0, 0, -Math.PI / 2), () => k.print(0.027, 0.027, 0, 0, 0.0006, gears, 0.5, 4200)));
  });
  if (c.kind !== 'car') return;
  k.at(place(sx + 0.06, top + 0.01, 0.045, 0, 0, 0.16), () => {
    k.add('soft', pad(0.09, 0.03, 0.035, 4).translate(-0.02, 0, 0), t.dash);
    k.add('plain', rod([0, 0.006, 0], [0.16, 0.03, 0], 0.0085), 0x2a2c2f, [0.4, 0.4]);
    k.add('leather', rod([0.06, 0.016, 0], [0.18, 0.033, 0], 0.0155, 0.0145, 18), 0x1a1b1d);
    k.add('plain', rod([0.18, 0.033, 0], [0.19, 0.0345, 0], 0.008), 0xc4c9cd, CHROME);
  });
  // A mate in the cup holder, as it should be
  k.at(place(gx - 0.16, top + 0.006, -0.03), () => {
    k.add('plain', new THREE.TorusGeometry(0.04, 0.0025, 8, 40).rotateX(Math.PI / 2), 0xb9bec2, CHROME);
    k.add('leather', turned([[0.02, -0.03], [0.034, -0.012], [0.0385, 0.012], [0.035, 0.036], [0.0285, 0.05]], 40).rotateX(-Math.PI / 2), 0x6b3d20, [-0.15, 0]);
    k.add('plain', turned([[0.0285, 0.048], [0.0305, 0.053], [0.029, 0.058], [0.026, 0.057], [0.026, 0.05]], 40).rotateX(-Math.PI / 2), 0xcdd2d6, CHROME);
    k.add('carpet', turned([[0.0262, 0.0505], [0.012, 0.053], [0, 0.0525]], 30).rotateX(-Math.PI / 2), 0x6d7a2c);
    k.add('plain', pipe([[0.008, 0.045, 0], [-0.012, 0.085, 0.004], [-0.034, 0.118, 0.008], [-0.046, 0.123, 0.01]], 0.0032, 24, 10), 0xd5dade, CHROME);
    k.add('plain', ball([0.0075, 0.003, 0.0055], -0.049, 0.1235, 0.0105), 0xd9b24a, CHROME);
  });
}

/** Posts, ceiling, visors, lamp, handles, belts. */
export function shellOf(k: Kit, c: Cab, t: Trim): void {
  const { base, top, belt, roof, tail, back } = c, [hx, hy] = c.head, [fx, fy] = c.front, side = roof - 0.055;
  k.add('knit', sheet(24, 30, (u, v) => { const s = v * 2 - 1, q = Math.abs(s) ** 5; return [hx + 0.015 + (tail - hx - 0.015) * u, side + (roof - side) * (1 - q) - 0.02 * (1 - u) ** 6, s * (top + 0.012)]; }), t.roof);
  // Rail above the windscreen and the windows
  k.add('knit', pipe([[hx + 0.005, hy - 0.004, -top], [hx + 0.012, hy + 0.004, 0], [hx + 0.005, hy - 0.004, top]], 0.026, 30, 10), t.roof);
  const post = (a: P3, b: P3, w0: number, w1: number, hex: number, s: Stuff = 'knit', bulge = 0.02) => {
    // A band w wide along x, between the belt and the roof, rounded towards the inside
    const n = Math.sign(a[2]);
    k.add(s, sheet(14, 12, (u, v) => { const q = v * 2 - 1, w = w0 + (w1 - w0) * u; return [a[0] + (b[0] - a[0]) * u + (q * w) / 2, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - n * bulge * (1 - q * q * q * q) + n * 0.012]; }), hex);
  };
  for (const s of [-1, 1]) {
    k.add('knit', pipe([[hx, side + 0.004, s * (top + 0.006)], [(hx + tail) / 2, side + 0.008, s * (top + 0.006)], [tail, side + 0.004, s * (top + 0.006)]], 0.02, 30, 10), t.roof);
    k.add('rubber', pipe([[hx, side - 0.014, s * (top + 0.012)], [tail, side - 0.014, s * (top + 0.012)]], 0.006, 10, 6), 0x111213);
    // Front post: a rounded tube flattened along the glass
    const a: P3 = [fx - 0.02, fy - 0.03, s * (base - 0.004)], b: P3 = [hx - 0.005, hy + 0.01, s * (top + 0.004)];
    k.add(c.kind === 'car' ? 'knit' : 'soft', sheet(20, 16, (u, v) => { const g = v * Math.PI * 2, r = 0.034 - 0.006 * Math.sin(Math.PI * u); return [a[0] + (b[0] - a[0]) * u - Math.cos(g) * r, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + Math.sin(g) * r * 0.8]; }), c.kind === 'car' ? t.roof : t.dash);
    if (c.kind === 'car') { const m = Math.max(c.seat[0] - 0.24, back + 0.1); post([m, belt - 0.02, s * base], [m - 0.06, side, s * (top + 0.006)], 0.13, 0.09, t.roof); }
    // Visor and handle
    const vx = hx - 0.085, vz = s < 0 ? c.eye[2] : Math.min(top - 0.17, -c.eye[2]), vy = roof - 0.019;
    k.at(place(vx, vy, vz, 0, 0, 0.03), () => { k.add('knit', pad(0.13, 0.014, Math.min(0.34, top * 0.62), 7), t.roof); k.add('soft', slab(0.055, 0.002, 0.1, 0.001, -0.01, -0.009, 0), 0x2b2e31); });
    k.add('plain', rod([vx + 0.05, vy, vz - 0.19], [vx + 0.05, vy, vz + 0.19], 0.004), 0xd0d0cb, [0.4, 0]);
    if (s > 0 || c.kind !== 'car') { const gx = c.seat[0] + 0.12; k.add('soft', pipe([[gx - 0.09, side + 0.012, s * (top - 0.012)], [gx - 0.07, side - 0.012, s * (top - 0.045)], [gx + 0.07, side - 0.012, s * (top - 0.045)], [gx + 0.09, side + 0.012, s * (top - 0.012)]], 0.0085, 24, 10), t.roof); }
    // Belt
    if (c.kind !== 'bus') {
      const bx = Math.max(c.seat[0] - 0.24, back + 0.06), y1 = Math.min(side - 0.1, c.eye[1] + 0.05), z1 = s * (base - 0.035);
      k.add('fabric', sheet(20, 2, (u, v) => [bx + (v - 0.5) * 0.046, y1 + (c.floor + 0.14 - y1) * u, z1 - s * 0.02 * Math.sin(u * 3.1)]), 0x17181a, [-0.25, 0]);
      k.add('soft', slab(0.06, 0.045, 0.02, 0.008, bx, y1, z1), 0x2a2c2f);
      k.add('plain', slab(0.05, 0.035, 0.006, 0.003, bx, c.seat[1] + 0.1, z1 - s * 0.018), 0xb9bec2, SATIN);
      k.add('plain', slab(0.03, 0.055, 0.024, 0.005, c.seat[0] - 0.14, c.seat[1] - 0.01, s * 0.125 + (c.kind === 'car' ? 0 : s * 0.1)), 0x141517, [0.45, 0]);
      k.add('plain', slab(0.018, 0.006, 0.016, 0.002, c.seat[0] - 0.14, c.seat[1] + 0.018, s * 0.125 + (c.kind === 'car' ? 0 : s * 0.1)), 0xd02018, [0.4, 0]);
    }
  }
  // Lamp in the ceiling
  k.at(new THREE.Matrix4().makeTranslation(hx - 0.2, roof - 0.004, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), () => {
    k.add('soft', slab(0.1, 0.17, 0.018, 0.012), t.roof);
    for (const e of [-1, 1]) { k.add('plain', slab(0.05, 0.045, 0.006, 0.006, 0.005, e * 0.045, 0.009), 0xf0efe6, [0.2, 0], 0.1); k.add('soft', slab(0.016, 0.016, 0.006, 0.003, -0.034, e * 0.045, 0.01), 0x2b2e31); }
  });
}

/** What closes the cabin behind: a wall, or the shelf under the rear window. */
export function behind(k: Kit, c: Cab, t: Trim): void {
  const { base, top, belt, roof, back, tail, floor } = c, side = roof - 0.055;
  if (c.behind === 'wall') {
    k.add('knit', sheet(12, 20, (u, v) => { const y = floor + (roof - floor) * u, w = y > belt ? base + ((top - base) * (y - belt)) / (roof - belt) : base; return [back, y, (v * 2 - 1) * (w + 0.02)]; }), t.low);
    for (const z of [-0.5, 0, 0.5]) k.add('soft', slab(0.02, roof - floor - 0.3, 0.035, 0.008, back + 0.012, (roof + floor) / 2, z * base), t.dash);
    for (const s of [-1, 1]) {
      // Panel between the door and the wall
      const x = Math.max(back + 0.02, c.seat[0] - 0.24);
      if (x - back > 0.05) k.add('knit', sheet(8, 8, (u, v) => [back + (x - back) * v, belt - 0.02 + (side - belt + 0.04) * u, s * (base + (top - base) * u)]), t.roof);
    }
    return;
  }
  if (c.behind === 'open') return;
  const shelf = belt - 0.03, sx = c.rear === null ? back : c.rear - 0.3;
  if (c.rear !== null && sx > back) { k.add('carpet', slab(sx - back, 0.02, base * 1.9, 0.006, (sx + back) / 2, shelf, 0), t.carpet); for (const s of [-1, 1]) k.at(new THREE.Matrix4().makeTranslation((sx + back) / 2, shelf + 0.012, s * base * 0.6).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), () => { k.add('plain', turned([[0.075, 0], [0.072, 0.008], [0.066, 0.004], [0, 0.006]], 40), 0x1b1d1f, [0.55, 0]); k.print(0.128, 0.128, 0, 0, 0.0072, grille, 0, 1500); }); }
  k.add('carpet', sheet(6, 12, (u, v) => [back + 0.004, floor + (shelf - floor) * u, (v * 2 - 1) * base]), t.carpet);
  for (const s of [-1, 1]) {
    // Rear post, as wide as the slope of the window asks for
    const wide = Math.min(0.3, 0.1 + (tail - back) * 0.5);
    k.add('knit', sheet(14, 10, (u, v) => { const x = back + (tail - back) * u, e = Math.min(wide, (c.rear ?? c.seat[0]) - back) * (1 - 0.35 * u); return [x - 0.02 + v * e, belt - 0.03 + (side + 0.02 - belt + 0.03) * u, s * (base + (top - base) * u + 0.008 - 0.02 * Math.sin(Math.PI * v))]; }), t.roof);
    k.add('rubber', pipe([[back + 0.01, belt - 0.02, s * (base - 0.03)], [tail - 0.01, side, s * (top - 0.02)]], 0.008, 10, 6), 0x111213);
  }
  k.add('knit', pipe([[tail, side + 0.02, -top], [tail - 0.004, roof - 0.012, 0], [tail, side + 0.02, top]], 0.02, 24, 8), t.roof);
}

/** Things that hang, and the housing of the mirror. Returns where its glass goes. */
export function hanging(k: Kit, c: Cab, kind: string, paint: number): THREE.Matrix4 | null {
  if (c.kind === 'bus') return null;
  const x = c.head[0] + (c.kind === 'car' ? 0.1 : -0.08), y = c.head[1] - (c.kind === 'car' ? 0.065 : 0.2), m = face(x, y, 0.005, -0.08, -0.42);
  if (c.kind !== 'car') return null;
  k.at(m, () => {
    k.add('soft', pad(0.034, 0.072, 0.245, 5).rotateY(Math.PI / 2).translate(0, 0, -0.016), 0x17181a);
    k.add('plain', slab(0.02, 0.008, 0.01, 0.003, 0, -0.038, -0.008), 0x25282b, [0.4, 0]);
    k.add('soft', ball([0.014, 0.014, 0.014], 0, 0.006, -0.038), 0x1c1e20);
  });
  k.add('soft', pipe([[x + 0.035, y + 0.005, 0.005], [x + 0.06, y + 0.045, 0.002], [x + 0.03, y + 0.1, 0]], 0.009, 16, 10), 0x1c1e20);
  // Something swings under it: pine tree, rosary, or a pair of dice
  const pick = kind === 'taxi' ? 1 : paint % 4, hx = x - 0.012, hy = y - 0.036, hz = 0.0;
  if (pick === 0) {
    k.add('fabric', rod([hx, hy, hz], [hx, hy - 0.05, hz], 0.0008, 0.0008, 5), 0xdddddd);
    k.at(face(hx, hy - 0.088, hz, 0, -0.3), () => { for (let i = 0; i < 3; i++) k.add('soft', new THREE.ConeGeometry(0.022 - i * 0.004, 0.032, 3).scale(1, 1, 0.1).translate(0, -0.014 + i * 0.019, 0), 0x1f7a3c); k.add('soft', slab(0.007, 0.014, 0.002, 0.0005, 0, -0.036, 0), 0x6b4a2a); });
  } else if (pick === 1) {
    const loop: P3[] = Array.from({ length: 27 }, (_, i) => { const a = (i / 27) * Math.PI * 2; return [hx, hy - 0.045 + Math.cos(a) * 0.045, hz + Math.sin(a) * 0.017]; });
    for (const p of loop) k.add('plain', ball([0.0026, 0.0026, 0.0026], ...p), 0x5b8fd0, [0.15, 0]);
    for (let i = 0; i < 4; i++) k.add('plain', ball([0.0026, 0.0026, 0.0026], hx, hy - 0.097 - i * 0.007, hz), 0xf0f0ec, [0.15, 0]);
    k.add('plain', slab(0.0025, 0.026, 0.004, 0.001, hx, hy - 0.137, hz), 0xd8dde0, CHROME); k.add('plain', slab(0.0025, 0.004, 0.016, 0.001, hx, hy - 0.131, hz), 0xd8dde0, CHROME);
  } else if (pick === 2) {
    for (const s of [-1, 1]) { k.add('fabric', rod([hx, hy, hz], [hx, hy - 0.06 - s * 0.012, hz + s * 0.014], 0.0008, 0.0008, 5), 0xdddddd); k.at(place(hx, hy - 0.077 - s * 0.012, hz + s * 0.016, 0.3 * s, 0.6, 0.2), () => { k.add('soft', slab(0.03, 0.03, 0.03, 0.005), 0xf1f1ee); for (const [a, b] of [[-1, -1], [1, 1], [0, 0], [1, -1], [-1, 1]]) { k.add('plain', ball([0.0008, 0.0026, 0.0026], -0.015, a * 0.008, b * 0.008), 0x111111, [0.4, 0]); k.add('plain', ball([0.0026, 0.0026, 0.0008], a * 0.008, b * 0.008, 0.015), 0x111111, [0.4, 0]); } }); }
  }
  return m;
}

/** The wiper and its arm in the plane of the glass: pivot at the origin, lying along +x, outside is -z. */
export function blade(k: Kit, long: number): void {
  k.add('plain', rod([0, 0, -0.026], [0, 0, 0.0], 0.011), 0x141517, [0.5, 0]);
  k.add('plain', pipe([[0, 0, -0.022], [long * 0.3, 0.004, -0.024], [long * 0.62, 0, -0.016]], 0.005, 20, 8), 0x141517, [0.5, 0.2]);
  k.add('plain', slab(long * 0.86, 0.008, 0.006, 0.002, long * 0.57, 0, -0.0125), 0x17181a, [0.5, 0]);
  k.add('rubber', slab(long * 0.86, 0.004, 0.009, 0.001, long * 0.57, 0, -0.005), 0x0d0e0f);
}

/** Door of the bus beside the driver, ticket machine, low partition. */
export function platform(k: Kit, c: Cab, doorAt: number): void {
  const { floor, base } = c, z = base + 0.045, tall = 2.0;
  for (const o of [-0.28, 0.28]) {
    for (const [dx, dy, w, h] of [[0, -tall / 2 + 0.05, 0.5, 0.1], [0, tall / 2 - 0.03, 0.5, 0.06], [-0.235, 0, 0.035, tall], [0.235, 0, 0.035, tall], [0, -0.3, 0.5, 0.05]]) k.add('soft', slab(w, h, 0.035, 0.006, doorAt + o + dx, 1.38 + dy, z), 0x8a8f93);
    k.add('plain', rod([doorAt + o * 0.5, 0.75, z - 0.05], [doorAt + o * 0.5, 1.75, z - 0.05], 0.014), 0xe0a800, [0.3, 0.1]);
    for (const y of [0.78, 1.72]) k.add('plain', rod([doorAt + o * 0.5, y, z - 0.05], [doorAt + o * 0.5, y, z], 0.01), 0x8a8f93, SATIN);
  }
  k.add('rubber', slab(1.16, 0.02, 0.5, 0.005, doorAt, floor - 0.07, base - 0.22), 0x2c2e30);
  // Reader of the SUBE card on its post
  const rx = c.seat[0] + 0.3, rz = c.eye[2] + 0.66;
  k.add('plain', rod([rx, floor, rz], [rx, 1.15, rz], 0.022), 0xe0a800, [0.3, 0.1]);
  k.at(new THREE.Matrix4().makeTranslation(rx, 1.28, rz).multiply(new THREE.Matrix4().makeRotationY(0.5)).multiply(new THREE.Matrix4().makeRotationX(-0.35)), () => {
    k.add('soft', slab(0.19, 0.27, 0.08, 0.02), 0x2b5fb0);
    k.add('plain', slab(0.15, 0.08, 0.01, 0.005, 0, 0.065, 0.038), 0x0c0d0f, BLACK);
    k.print(0.135, 0.06, 0, 0.065, 0.0445, text('Apoye\nsu tarjeta', '#0e2a10', 0.72, 700, '#a8d86a'), -0.8, 2400);
    k.print(0.13, 0.1, 0, -0.055, 0.0412, (g, w, h) => { g.fillStyle = '#f4f6f8'; g.beginPath(); g.roundRect(0, 0, w, h, h * 0.12); g.fill(); g.strokeStyle = '#2b5fb0'; g.lineWidth = h * 0.05; for (let i = 1; i < 4; i++) { g.beginPath(); g.arc(w * 0.3, h * 0.5, h * 0.11 * i, -0.8, 0.8); g.stroke(); } g.fillStyle = '#2b5fb0'; g.fillRect(w * 0.6, h * 0.28, w * 0.28, h * 0.44); }, 0.2, 2400);
  });
  // Panel behind the driver, with a pane above
  k.add('soft', slab(0.03, 0.85, 0.95, 0.01, c.back + 0.03, floor + 0.43, c.eye[2]), 0x8f9699);
  k.add('plain', rod([c.back + 0.03, floor + 0.86, c.eye[2] + 0.48], [c.back + 0.03, c.roof, c.eye[2] + 0.48], 0.017), 0xe0a800, [0.3, 0.1]);
}
