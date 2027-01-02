import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EMIT, materials, night, signMaterial } from '../world/materials';
import { char, crumple, type Dent } from './damage';
import { livery } from './liveries';
import { BLACK, box, CHROME, CLOTH, coarse, corner, disc, finish, GLASS, LACQUER, LAMP, type Line, loft, panel, PLASTIC, ring, round, RUBBER, seam, type Shell, SHINY, sides, skin, STEEL, strip, type Surf, TAIL, taxi as taxiSign, tube, TYRE } from './shapes';
import { SPECS, type VehicleKind, type VehicleSpec } from './specs';

/** All models face +x, stand on y = 0 and are centred on the origin. */

const PAINT: Record<VehicleKind, number[]> = {
  auto: [0xb9bcbe, 0x5d6367, 0x0c0e10, 0x7a0f12, 0x14305a, 0xe4e5e2, 0x3d4a42, 0x8c8678, 0xe4e5e2, 0xa9adb0],
  taxi: [0x07080a],
  bici: [0xa02318, 0x14508a, 0x166a35, 0x151515],
  moto: [0x8f1012, 0x0d0d0f, 0x123a70],
  camion: [0xd9d9d4, 0x1c466e, 0x8e241c],
  colectivo: [0],
  ambulancia: [0, 1],
  autobomba: [0],
  patrullero: [0xeef0f0],
};

/** The cars of the city, as body shapes; the commonest come more often. */
export type Style = 'hatch' | 'sedan' | 'suv' | 'pickup' | 'van';
const STYLES: Style[] = ['hatch', 'sedan', 'suv', 'hatch', 'pickup', 'sedan', 'van'];
const STYLE: Record<Style, Partial<VehicleSpec>> = {
  hatch: { length: 3.95, width: 1.7, height: 1.47, wheelbase: 2.47, mass: 1020 },
  sedan: { label: 'Berline', length: 4.35, width: 1.72, height: 1.46, wheelbase: 2.55, mass: 1130 },
  suv: { label: 'SUV', length: 4.3, width: 1.8, height: 1.68, wheelbase: 2.6, mass: 1380, cog: 0.66 },
  pickup: { label: 'Pick-up', length: 5.25, width: 1.86, height: 1.8, wheelbase: 3.08, mass: 1950, cog: 0.72, accel: 4.2, grip: 7.2, drive: 'rear', front: 0.55 },
  van: { label: 'Utilitaire', length: 4.25, width: 1.76, height: 1.82, wheelbase: 2.7, mass: 1320, cog: 0.7, accel: 4.3, grip: 7.2 },
};
export const styleOf = (kind: VehicleKind, paint: number): Style => (kind === 'taxi' || kind === 'patrullero' ? 'sedan' : STYLES[paint % STYLES.length]);

/** Colour a vehicle leaves the factory with; taxis and buses have liveries. */
export const baseColour = (kind: VehicleKind, paint: number): number => kind === 'ambulancia' ? WHITE : kind === 'autobomba' ? RED
  : PAINT[kind][Math.floor(paint / (kind === 'auto' ? STYLES.length : 1)) % PAINT[kind].length];

export const paintCount = (kind: VehicleKind) => PAINT[kind].length * (kind === 'auto' ? STYLES.length : 1);
const specs = new Map<Style, VehicleSpec>();
/** Cars do not all have the same size and weight. */
export function specOf(kind: VehicleKind, paint: number): VehicleSpec {
  if (kind !== 'auto') return SPECS[kind];
  const s = styleOf(kind, paint);
  if (!specs.has(s)) specs.set(s, { ...SPECS.auto, ...STYLE[s] });
  return specs.get(s)!;
}

interface Wheel { x: number; z: number; r: number; w: number; front: boolean; thin?: boolean }

function wheelGeometry(w: Wheel): THREE.BufferGeometry {
  if (w.thin) {
    const parts = [finish(new THREE.TorusGeometry(w.r - w.w / 2, w.w / 2, sides(8), sides(32)), RUBBER, TYRE), finish(new THREE.TorusGeometry(w.r - w.w, w.w * 0.22, sides(6), sides(32)), CHROME, STEEL)];
    const n = w.w > 0.08 ? 5 : 12;
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI) / n, c = Math.cos(a) * (w.r - w.w), s = Math.sin(a) * (w.r - w.w);
      parts.push(tube([-c, -s, 0], [c, s, 0], n === 5 ? 0.02 : 0.0025, CHROME, STEEL));
    }
    return mergeGeometries(parts);
  }
  const h = w.w / 2, r = w.r;
  const section = [[r * 0.62, -h], [r * 0.9, -h], [r * 0.985, -h * 0.72], [r, -h * 0.3], [r, h * 0.3], [r * 0.985, h * 0.72], [r * 0.9, h], [r * 0.62, h]];
  const tyre = finish(new THREE.LatheGeometry(section.map(([a, b]) => new THREE.Vector2(a, b)), sides(28)).rotateX(Math.PI / 2), RUBBER, TYRE);
  const parts = [tyre, finish(new THREE.CylinderGeometry(r * 0.64, r * 0.64, w.w * 0.5, sides(24)).rotateX(Math.PI / 2), 0x1a1b1d, PLASTIC)];
  for (const side of [-1, 1]) {
    parts.push(finish(new THREE.TorusGeometry(r * 0.61, r * 0.035, sides(6), sides(28)).translate(0, 0, side * h * 0.92), CHROME, STEEL));
    parts.push(finish(new THREE.CylinderGeometry(r * 0.17, r * 0.17, 0.02, sides(12)).rotateX(Math.PI / 2).translate(0, 0, side * h * 0.86), CHROME, STEEL));
    for (let i = 0; i < 5; i++) parts.push(finish(new THREE.BoxGeometry(r * 0.6, r * 0.15, 0.02).translate(r * 0.32, 0, side * h * 0.8).rotateZ((i * Math.PI * 2) / 5), 0xa4a8ab, STEEL));
  }
  // Brake disc behind the spokes, nuts around the hub
  parts.push(disc(0, 0, 0, r * 0.5, w.w * 0.62, 0x6d7174, STEEL));
  if (!coarse.on) for (const side of [-1, 1]) for (let i = 0; i < 5; i++) parts.push(disc(Math.cos(i * 1.257) * r * 0.1, Math.sin(i * 1.257) * r * 0.1, side * (h * 0.86 + 0.012), 0.012, 0.012, 0x4a4d50, STEEL, 6));
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

function wheels(kind: VehicleKind, s: VehicleSpec): Wheel[] {
  const h = s.wheelbase / 2;
  if (kind === 'bici') return [1, -1].map((d) => ({ x: d * h, z: 0, r: 0.34, w: 0.04, front: d > 0, thin: true }));
  if (kind === 'moto') return [1, -1].map((d) => ({ x: d * h, z: 0, r: 0.31, w: 0.13, front: d > 0, thin: true }));
  const big = kind === 'camion' || kind === 'colectivo' || kind === 'autobomba';
  const r = big ? 0.5 : s.height > 1.6 ? 0.36 : 0.315, w = big ? 0.3 : 0.21;
  return [1, -1].flatMap((d) => [1, -1].map((z) => ({ x: d * h, z: z * (s.width / 2 - w / 2 - (big ? 0.03 : 0.055)), r, w, front: d > 0 })));
}


/** Opaque parts, and the windows one can see through. */
interface Parts { solid: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[] }
interface Look { near: THREE.BufferGeometry; far: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; own?: boolean }
export type { Look };

const lights = (lit: boolean): { HEAD: Surf; REAR: Surf; LED: Surf } =>
  ({ HEAD: [0.1, 0.2, lit ? EMIT.headlight : 0], REAR: [0.25, 0, lit ? EMIT.tail : 0], LED: [0.4, 0, lit ? EMIT.ledSign : 0] });

/** Someone on a seat, seen through the windows: hips at (x, y, z). */
function sitter(x: number, y: number, z: number, top: number, hair: number, skinTone = 0xc08a68, arms = false): THREE.BufferGeometry[] {
  if (coarse.on) return [];
  const p = [
    finish(new THREE.CapsuleGeometry(0.15, 0.3, 4, 10).scale(0.75, 1, 1.15).translate(x + 0.02, y + 0.3, z), top, CLOTH),
    finish(new THREE.SphereGeometry(0.1, 12, 10).scale(1, 1.2, 0.85).translate(x + 0.06, y + 0.73, z), skinTone, CLOTH),
    finish(new THREE.SphereGeometry(0.108, 12, 8, 0, Math.PI * 2, 0, 1.7).scale(1, 1.15, 0.9).rotateZ(0.45).translate(x + 0.045, y + 0.75, z), hair, CLOTH),
    tube([x, y + 0.5, z], [x + 0.05, y + 0.66, z], 0.045, skinTone, CLOTH),
    tube([x, y + 0.05, z - 0.1], [x + 0.42, y + 0.06, z - 0.11], 0.075, 0x1d2536, CLOTH), tube([x, y + 0.05, z + 0.1], [x + 0.42, y + 0.06, z + 0.11], 0.075, 0x1d2536, CLOTH),
    tube([x + 0.42, y + 0.06, z - 0.11], [x + 0.44, y - 0.36, z - 0.11], 0.055, 0x1d2536, CLOTH), tube([x + 0.42, y + 0.06, z + 0.11], [x + 0.44, y - 0.36, z + 0.11], 0.055, 0x1d2536, CLOTH),
  ];
  for (const s of [-1, 1]) p.push(arms
    ? tube([x + 0.02, y + 0.46, z + s * 0.17], [x + 0.42, y + 0.4, z + s * 0.13], 0.045, top, CLOTH)
    : tube([x + 0.02, y + 0.46, z + s * 0.18], [x + 0.2, y + 0.12, z + s * 0.16], 0.045, top, CLOTH));
  return p;
}

/** Somebody in a vehicle: hips at (x, y, z), and clothes, skin and hair. */
export interface Occupant { x: number; y: number; z: number; top: number; skin: number; hair: number; driver: boolean }
/** Who shows through the windows: nobody, the one at the wheel, or everybody. */
type Crew = 'none' | 'driver' | 'all';

/** Shirt of the police of the City: dark, as the City said it would be (La Política Online). Not checked in the street. */
const UNIFORM = 0x1b2433;
const TOPS = [0x8c2f2a, 0xd8d6cf, 0x2f4a6b, 0x4c5a44, 0xc7a23a, 0x22262c, 0x7fa9cf, 0x5b3a58], HAIR = [0x18110d, 0x2b1b12, 0x8b8985, 0x4a2f1c];

/** Where the cabin of a car starts and ends, along x, at the belt (a, b) and under the roof (ra, rb). */
export function carLines(style: Style, { length: L, height: H }: VehicleSpec) {
  const f = L / 2, tall = H > 1.6, lift = tall ? 0.1 : 0, belt = (tall ? 1.1 : 0.93) + (style === 'van' ? 0.02 : 0);
  const a = style === 'sedan' ? -f + 0.58 : style === 'pickup' ? -0.52 : -f + 0.1, ra = style === 'sedan' ? -f + 1.22 : style === 'pickup' ? -0.36 : -f + (style === 'hatch' ? 0.5 : 0.24);
  const b = f - (style === 'van' ? 0.72 : style === 'pickup' ? 1.42 : 1.08), rb = f - (style === 'van' ? 1.35 : style === 'pickup' ? 2.15 : tall ? 1.8 : 1.88);
  return { tall, lift, belt, a, ra, b, rb, mid: style === 'pickup' ? 0.28 : (ra + rb) / 2 - 0.02 };
}

/** The people in a vehicle on the move, the driver first. Two-wheelers carry theirs outside. */
export function occupants(kind: VehicleKind, paint: number, line: string | null = null): Occupant[] {
  const spec = specOf(kind, paint), f = spec.length / 2, skins = [0xc08a68, 0xa8704e, 0xd9a98a];
  const who = (x: number, y: number, z: number, n: number, driver = false): Occupant => ({ x, y, z, top: TOPS[n % TOPS.length], skin: driver ? skins[0] : skins[n % 3], hair: HAIR[n % 4], driver });
  if (kind === 'bici' || kind === 'moto') return [];
  if (kind === 'camion') return [{ ...who(f - 1.2, 1.62, -0.55, 0, true), top: TOPS[2] }];
  if (kind === 'ambulancia') return [{ ...who(f - 1.85, 1.0, -0.46, 0, true), top: BANDS[paint % 2][0] }];
  if (kind === 'autobomba') return [-0.65, 0.6].map((z) => ({ ...who(f - 1.32, 1.66, z, 0, z < 0), top: 0x1d2430, hair: 0x8f1713 }));
  if (kind === 'colectivo') return [{ ...who(f - 1.2, BUS.floor + 0.56, -0.72, 1, true), top: 0x9fc0dd }, ...BUS_SEATS.flatMap(([x, z], i) => {
    const seed = (i * 7 + Number(line ?? 3) * 5) % 11;
    return seed < 5 && !(x === MY_SEAT[0] && z === MY_SEAT[1]) ? [who(x - 0.06, BUS.floor + 0.5, z, seed + i)] : [];
  })];
  const style = styleOf(kind, paint), { belt, mid } = carLines(style, spec), fx = mid + (style === 'pickup' ? 0.35 : 0.3) - 0.08, y = belt - 0.33;
  const res = [{ ...who(fx, y, -0.36, paint, true), top: TOPS[(paint >> 3) % TOPS.length] }];
  // Taxis on the move are free, and one car in two carries somebody else.
  if (kind === 'patrullero') res[0].top = UNIFORM;
  if (kind === 'taxi' || kind === 'patrullero') return res;
  const n = (paint * 7 + 3) % 10;
  if (n < 5) res.push(who(fx, y, 0.36, paint + 3));
  if (n < 2 && style !== 'pickup' && style !== 'van') res.push(who(mid - 0.7, y, 0.36, paint + 5), who(mid - 0.7, y, -0.36, paint + 6));
  return res;
}
const seated = (kind: VehicleKind, paint: number, crew: Crew, line: string | null = null): THREE.BufferGeometry[] =>
  occupants(kind, paint, line).filter((o) => crew === 'all' || (crew === 'driver' && o.driver)).flatMap((o) => sitter(o.x, o.y, o.z, crew === 'driver' ? 0xf1f1ee : o.top, crew === 'driver' ? 0x1c120c : o.hair, o.skin, o.driver));

function car(style: Style, paint: number, spec: VehicleSpec, lit: boolean, taxi: boolean, police = false): Parts {
  const { length: L, width: W, height: H, wheelbase: B } = spec, f = L / 2, w = W / 2, { HEAD, REAR, LED } = lights(lit);
  const p: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  const { tall, lift, belt, a, ra, b, rb, mid } = carLines(style, spec), r = tall ? 0.36 : 0.315, hood = belt - (style === 'van' ? 0.04 : 0.02);
  // Tail of the lower body, then where the cabin starts and ends at the belt and at the roof.
  const tail: Line = style === 'sedan' ? [[-f, 0.9], [-f + 0.08, 0.95], [-f + 0.7, belt + 0.03]] : style === 'pickup' ? [[-f, 1.02], [-f + 0.05, 1.08], [-f + 0.3, 1.09]] : [[-f, belt - 0.04], [-f + 0.35, belt + 0.02]];
  const nose: Line = [[f - (style === 'van' ? 0.95 : 1.28), belt], [f - 0.62, hood - 0.05], [f - 0.26, hood - 0.13], [f - 0.05, hood - 0.25], [f, hood - 0.27]];
  const shell: Shell = {
    top: [...tail, ...nose], bottom: [[-f, 0.34 + lift], [-f + 0.25, 0.23 + lift], [f - 0.3, 0.2 + lift], [f, 0.25 + lift]],
    half: [[-f, w - 0.09], [-f + 0.3, w - 0.03], [-f + 0.8, w - 0.008], [f - 1, w - 0.008], [f - 0.35, w - 0.05], [f, w - 0.15]],
    power: 5.6, low: 11, bevel: 0.09, taper: 0.06, crease: 0.012, cuts: [44, 44],
    arches: [[-B / 2, r, r + 0.055], [B / 2, r, r + 0.055]], open: [a + 0.1, b - 0.34, 0.13],
  };
  const colour: Surf = LACQUER;
  p.push(loft(shell, paint, colour));
  // Wheel arches: a dark box behind, a lip around.
  p.push(box(0, 0.46 + lift * 0.6, 0, L - 0.9, 0.42, W - 0.56, 0x08090a, TYRE));
  for (const x of [-B / 2, B / 2]) for (const z of [-1, 1]) p.push(ring(x, r, z * (skin(shell, x, r + 0.3) - 0.012), r + 0.052, 0.012, style === 'suv' || style === 'pickup' ? BLACK : paint, style === 'suv' || style === 'pickup' ? PLASTIC : colour, Math.PI));
  // Cabin
  const cabin: Shell = { top: [[a, belt + 0.01], [ra, H - 0.045], [(ra + rb) / 2, H - 0.012], [rb, H - 0.05], [b, belt - 0.02]], bottom: [[a, belt - 0.1], [b, belt - 0.1]], half: [[a, w - 0.13], [b, w - 0.11]], power: 5.4, taper: 0.19, cuts: [22, 28] };
  glass.push(loft(cabin, GLASS, SHINY));
  const roof = taxi ? 0xe0a800 : paint, rw = (w - 0.12) * 0.82;
  const cover: Shell = { top: [[ra - 0.12, H - 0.075], [ra + 0.1, H - 0.012], [(ra + rb) / 2, H + 0.02], [rb - 0.05, H - 0.018], [rb + 0.13, H - 0.075]], bottom: [[ra - 0.12, H - 0.11], [rb + 0.13, H - 0.11]], half: [[ra - 0.12, rw], [rb + 0.13, rw]], power: 5, taper: 0.05, cuts: [14, 24] };
  p.push(loft(cover, roof, colour), box((ra + rb) / 2, H - 0.115, 0, rb - ra, 0.012, rw * 1.9, 0xb9b6ad, CLOTH));
  for (const z of [-1, 1]) {
    // Posts lie on the glass: x limits at the belt and under the roof.
    const post = (a0: number, a1: number, b0: number, b1: number, hex: number, sf: Surf, off = 0.006, hi = H - 0.085) => {
      const y0 = belt - 0.01, k = (y: number) => (y - y0) / (hi - y0);
      p.push(strip(cabin, z, y0, hi, (y) => [a0 + (b0 - a0) * k(y), a1 + (b1 - a1) * k(y)], off, hex, sf));
    };
    const slope = (H - 0.05 - belt) / (b - rb), front = (H - 0.085 - belt) / slope;
    post(b - 0.13, b - 0.03, b - front - 0.1, b - front - 0.015, roof, colour);
    const back = (ra - a) / (H - 0.055 - belt) * (H - 0.085 - belt), wide = style === 'sedan' ? 0.3 : style === 'hatch' ? 0.3 : 0.13;
    post(a + 0.004, a + 0.03 + wide * 1.5, a + back - 0.02, a + back + wide * 0.7, roof, colour);
    post(mid - 0.05, mid + 0.05, mid - 0.08, mid + 0.01, 0x0b0c0d, PLASTIC);
    if (style === 'van') post(-f + 0.3, mid - 0.95, -f + 0.34, mid - 0.95, paint, colour, 0.005);
    if (style === 'suv') post(a + 0.62, a + 0.72, a + 0.66, a + 0.75, BLACK, PLASTIC);
    // Lower edge of the windows, sill, lamps, mirror
    p.push(tube([a + 0.1, belt + 0.012, (w - 0.085) * z], [b - 0.1, belt + 0.004, (w - 0.085) * z], 0.011, tall ? BLACK : CHROME, tall ? PLASTIC : STEEL));
    p.push(box(0, 0.235 + lift, z * (w - 0.075), B - 2 * r - 0.16, 0.06, 0.1, BLACK));
    // Lamps wrap around the corners of the body.
    const ly = hood - 0.34, wing = (t: number) => Math.min(1, t * 2.6);
    p.push(corner(shell, 1, z, 0.34, 0.36, (t) => [ly - 0.075 * wing(t) + 0.055 * (1 - wing(t)), ly + 0.07 + 0.03 * (1 - wing(t))], 0.006, 0x0c0d0f, SHINY));
    p.push(corner(shell, 1, z, 0.2, 0.44, (t) => [ly - 0.045 + 0.06 * (1 - wing(t)), ly + 0.05 + 0.01 * (1 - wing(t))], 0.011, LAMP, HEAD));
    p.push(corner(shell, 1, z, 0.07, w - 0.34, () => [0.38 + lift, 0.45 + lift], 0.008, 0xc9cdd0, [0.15, 0.3, 0]));
    const ty = style === 'sedan' ? 0.79 : style === 'pickup' ? 0.86 : belt - 0.17, th = style === 'hatch' || style === 'sedan' ? 0.085 : 0.16;
    p.push(corner(shell, -1, z, style === 'sedan' ? 0.3 : 0.16, style === 'sedan' ? 0.32 : 0.55, (t) => [ty - th * (0.5 + 0.5 * wing(t)), ty + th], 0.008, TAIL, REAR));
    p.push(corner(shell, -1, z, 0.1, 0.58, () => [ty - th * 0.25, ty + th * 0.2], 0.012, 0xb9641a, [0.25, 0, 0]));
    p.push(round(b - 0.2, belt + 0.11, z * (w + 0.075), 0.12, 0.14, 0.21, 0.05, taxi ? BLACK : paint, colour), round(b - 0.265, belt + 0.11, z * (w + 0.075), 0.01, 0.11, 0.17, 0.004, 0x7c8890, SHINY), tube([b - 0.18, belt + 0.03, z * (w - 0.09)], [b - 0.19, belt + 0.07, z * (w + 0.02)], 0.022, BLACK));
    for (const x of style === 'pickup' ? [mid + 0.14, -0.28] : [mid + 0.14, mid - 0.82]) { const y = belt - 0.13; p.push(round(x, y, z * (skin(shell, x, y) + 0.008), 0.17, 0.03, 0.03, 0.01, taxi ? BLACK : paint, colour)); }
    if (style === 'suv') p.push(tube([ra + 0.1, H + 0.04, z * rw * 0.9], [rb - 0.1, H + 0.04, z * rw * 0.9], 0.016, BLACK));
  }
  const doors = style === 'pickup' ? [b - 0.42, mid + 0.02, -0.46] : style === 'van' ? [b - 0.42, mid, -f + 1.15] : [b - 0.42, mid, mid - 1];
  for (const x of doors) p.push(...seam(shell, [[x, belt - 0.01], [x + (x === doors[2] && style !== 'pickup' ? -0.05 : 0.02), 0.36 + lift]]));
  p.push(...seam(shell, [[doors[2] - 0.03, 0.36 + lift], [doors[0] + 0.02, 0.36 + lift]]));
  // Front: grille, bumper, plate. Rear: bumper, plate, exhaust.
  const gy = hood - 0.34, face = f + 0.004;
  p.push(round(f - 0.02, gy, 0, 0.05, 0.14, 0.76, 0.02, 0x070808));
  for (let i = 0; i < 4; i++) p.push(box(face, gy + 0.05 - i * 0.033, 0, 0.016, 0.009, 0.7, i ? 0x2c2f32 : CHROME, i ? PLASTIC : STEEL));
  for (const z of [-1, 1]) for (const e of [-1, 1]) p.push(corner(shell, e, z, tall ? 0.34 : 0.3, 0, () => [0.27 + lift, (e > 0 ? 0.37 : 0.41) + lift], 0.007, BLACK, PLASTIC));
  p.push(round(f - 0.02, 0.44 + lift, 0, 0.045, 0.1, W - 1.05, 0.02, 0x08090a));
  p.push(finish(new THREE.CylinderGeometry(0.05, 0.05, 0.02, sides(18)).rotateZ(Math.PI / 2).translate(f + 0.012, gy, 0), CHROME, STEEL));
  const plate = (x: number, y: number) => { p.push(box(x, y, 0, 0.012, 0.125, 0.4, 0xf1f2f2, [0.35, 0, 0]), box(x + Math.sign(x) * 0.002, y + 0.05, 0, 0.012, 0.026, 0.4, 0x123a8c, [0.35, 0, 0])); for (let i = 0; i < 7; i++) p.push(box(x + Math.sign(x) * 0.004, y - 0.012, -0.15 + i * 0.05, 0.01, 0.058, 0.028, 0x1b1d20, [0.35, 0, 0])); };
  plate(f + 0.012, 0.4 + lift);
  plate(-f - 0.006, style === 'sedan' ? 0.66 : 0.56 + lift);
  p.push(tube([-f + 0.25, 0.24 + lift, 0.45], [-f - 0.01, 0.24 + lift, 0.45], 0.026, 0x8a8e91, STEEL));
  if (style === 'sedan') p.push(tube([-f - 0.004, 0.86, -0.25], [-f - 0.004, 0.86, 0.25], 0.012, CHROME, STEEL));
  if (style === 'pickup') {
    const x0 = -f + 0.1, x1 = -0.72, y = 1.085;
    p.push(box((x0 + x1) / 2, y + 0.012, 0, x1 - x0, 0.02, W - 0.3, 0x0d0e0f, TYRE), box((x0 + x1) / 2, y + 0.02, 0.0, x1 - x0 - 0.1, 0.012, 0.02, 0x222426));
    for (const z of [-1, 1]) p.push(tube([x0, y + 0.02, z * (w - 0.1)], [x1, y + 0.02, z * (w - 0.1)], 0.025, BLACK));
    p.push(tube([x1 - 0.04, y, -w + 0.2], [x1 - 0.04, H + 0.02, -w + 0.3], 0.03, BLACK), tube([x1 - 0.04, y, w - 0.2], [x1 - 0.04, H + 0.02, w - 0.3], 0.03, BLACK), tube([x1 - 0.04, H + 0.02, -w + 0.3], [x1 - 0.04, H + 0.02, w - 0.3], 0.03, BLACK));
  }
  for (const z of [-0.42, 0.12]) p.push(tube([b - 0.08, belt + 0.02, z], [b - 0.3, belt + 0.15, z + 0.48], 0.008, BLACK));
  p.push(tube([ra + 0.2, H, 0], [ra - 0.02, H + 0.24, 0], 0.004, BLACK));
  if (taxi) p.push(round(-0.1, H + 0.095, 0, 0.2, 0.15, 0.62, 0.03, 0xf3f3f3, LED), box(-0.1, H + 0.02, 0, 0.24, 0.02, 0.66, BLACK), ...taxiSign(0.002, H + 0.095, 0, 0.1, -1, 0x0b0b0c), ...taxiSign(-0.202, H + 0.095, 0, 0.1, 1, 0x0b0b0c));
  if (police) {
    for (const z of [-1, 1]) p.push(strip(shell, z, 0.62, 0.76, () => [-f + 0.35, f - 0.5], 0.015, CELESTE, LACQUER), strip(shell, z, 0.55, 0.6, () => [-f + 0.35, f - 0.5], 0.015, BORDEAUX, LACQUER));
    p.push(box(0.05, H + 0.035, 0, 0.3, 0.03, 1.1, BLACK), round(0.05, H + 0.1, 0, 0.26, 0.11, 1.16, 0.04, 0x0a1e55, SHINY));
  }
  // Inside: seats, dashboard, steering wheel, and a driver when the car is on the move.
  if (!coarse.on) {
    const row = (x: number) => { for (const z of [-0.36, 0.36]) p.push(round(x, belt - 0.42, z, 0.5, 0.16, 0.48, 0.06, 0x24262a, CLOTH), round(x - 0.27, belt - 0.12, z, 0.14, 0.6, 0.46, 0.06, 0x24262a, CLOTH), round(x - 0.31, belt + 0.25, z, 0.09, 0.17, 0.24, 0.04, 0x1c1e21, CLOTH)); };
    const fx = style === 'pickup' ? mid + 0.35 : mid + 0.3;
    row(fx);
    if (style !== 'pickup' && style !== 'van') p.push(round(mid - 0.62, belt - 0.42, 0, 0.5, 0.16, W - 0.42, 0.06, 0x24262a, CLOTH), round(mid - 0.9, belt - 0.12, 0, 0.14, 0.6, W - 0.42, 0.06, 0x24262a, CLOTH));
    p.push(round(b - 0.42, belt - 0.05, 0, 0.3, 0.2, W - 0.32, 0.07, 0x17191b), box(0, 0.33 + lift, 0, b - a - 0.5, 0.02, W - 0.3, 0x1b1c1e, CLOTH));
    p.push(ring(0, 0, 0, 0.17, 0.014, 0x101112).rotateY(Math.PI / 2).rotateZ(0.35).translate(b - 0.62, belt + 0.03, -0.36));
  }
  return { solid: p, glass };
}

/** Shape of a city bus: where the doors are, how high the floor and the windows are. */
export const BUS = { floor: 0.36, sill: 1.24, head: 2.36, door: [0, 0] as [number, number] };
BUS.door = [SPECS.colectivo.length / 2 - 0.95, -0.7];

/** Seats of the bus: x, z. The one of the passenger is by a window on the pavement side. */
export const BUS_SEATS: [number, number][] = [];
for (let i = 0; i < 8; i++) {
  const x = 3.1 - i * 0.84;
  for (const z of [-0.98, -0.52]) BUS_SEATS.push([x, z]);
  if (Math.abs(x - BUS.door[1]) > 0.95 && x < 3) BUS_SEATS.push([x, 0.96]);
}
export const MY_SEAT: [number, number] = [BUS_SEATS.find(([x, z]) => z > 0 && x < 2.4)![0], 0.96];

function bus(line: string | null, spec: VehicleSpec, lit: boolean): Parts {
  const { length: L, width: W, wheelbase: B } = spec, f = L / 2, w = W / 2, { HEAD, REAR } = lights(lit), col = livery(line);
  const p: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], { low, band } = col;
  const rear = -B / 2 - 0.25, axle = [rear, rear + B], box4: Line = [[-f, w - 0.04], [-f + 0.12, w - 0.006], [f - 0.5, w - 0.006], [f - 0.08, w - 0.07], [f, w - 0.16]];
  const lower: Shell = { top: [[-f, BUS.sill], [f, BUS.sill]], bottom: [[-f, 0.34], [f - 0.3, 0.3], [f, 0.34]], half: box4, power: 14, arches: axle.map((x): [number, number, number] => [x, 0.5, 0.6]), deep: 0.42, open: [-f + 0.06, f - 0.06, 0.06], cuts: [44, 40] };
  p.push(loft(lower, low, LACQUER));
  for (const x of axle) for (const z of [-1, 1]) p.push(ring(x, 0.5, z * (w - 0.008), 0.6, 0.016, 0x0c0d0e, PLASTIC, Math.PI), box(x, 0.74, z * (w - 0.36), 1.26, 0.8, 0.02, 0x0b0c0d, TYRE), box(x, 1.1, z * (w - 0.18), 1.2, 0.02, 0.36, 0x0b0c0d, TYRE));
  glass.push(loft({ top: [[-f + 0.02, BUS.head], [f - 0.14, BUS.head], [f - 0.02, BUS.head]], bottom: [[-f + 0.02, BUS.sill], [f - 0.02, BUS.sill]], half: box4.map(([x, y]) => [x * 0.997, y - 0.018]), power: 14, cuts: [20, 24] }, GLASS, SHINY));
  const upper: Shell = { top: [[-f, 2.98], [-f + 0.2, 3.02], [f - 0.5, 3.02], [f - 0.1, 2.94], [f, 2.82]], bottom: [[-f, BUS.head], [f, BUS.head]], half: box4, power: 5.5, cuts: [34, 36] };
  p.push(loft(upper, band, LACQUER));
  p.push(round(-0.1, 3.0, 0, L - 0.7, 0.06, W - 0.5, 0.02, 0xdcdcd6, LACQUER));
  p.push(panel(0, BUS.head + 0.03, 0, L - 0.2, 0.02, W - 0.1, 0xd9d8d2, PLASTIC));
  for (const z of [-1, 1]) {
    // Stripe of the line, window posts
    p.push(strip(upper, z, BUS.head + 0.055, BUS.head + 0.13, () => [-f + 0.1, f - 0.45], 0.005, col.stripe, LACQUER), strip(lower, z, BUS.sill - 0.13, BUS.sill - 0.07, () => [-f + 0.1, f - 0.45], 0.005, col.belt, LACQUER));
    for (let i = 0; i <= 8; i++) p.push(box(-f + 0.1 + (i * (L - 0.45)) / 8, (BUS.sill + BUS.head) / 2, z * (w - 0.03), i % 8 ? 0.06 : 0.16, BUS.head - BUS.sill, 0.05, i % 8 ? BLACK : band, i % 8 ? SHINY : LACQUER));
    if (!coarse.on) for (let i = 0; i < 8; i++) p.push(box(-f + 0.1 + ((i + 0.5) * (L - 0.45)) / 8, 2.02, z * (w - 0.022), (L - 0.45) / 8, 0.03, 0.03, 0x17191b, PLASTIC));
    p.push(round(f - 0.05, 0.74, z * 0.86, 0.14, 0.2, 0.5, 0.06, 0x17191b, SHINY), disc(0, 0, 0, 0.088, 0.1, LAMP, HEAD).rotateY(Math.PI / 2).translate(f - 0.01, 0.75, z * 0.76), disc(0, 0, 0, 0.07, 0.1, LAMP, HEAD).rotateY(Math.PI / 2).translate(f - 0.02, 0.75, z * 0.97));
    p.push(round(-f + 0.03, 0.92, z * (w - 0.17), 0.08, 0.16, 0.16, 0.04, TAIL, REAR), round(-f + 0.03, 1.1, z * (w - 0.17), 0.08, 0.14, 0.16, 0.04, 0xb9641a, [0.25, 0, 0]), round(-f + 0.03, 2.72, z * (w - 0.24), 0.06, 0.1, 0.2, 0.03, TAIL, REAR));
    // "Orejas": the big mirrors hanging in front
    p.push(tube([f - 0.15, 2.62, z * (w - 0.1)], [f + 0.16, 2.5, z * (w + 0.12)], 0.022, BLACK), round(f + 0.17, 2.24, z * (w + 0.13), 0.11, 0.46, 0.24, 0.05, BLACK, [0.35, 0, 0]), box(f + 0.11, 2.24, z * (w + 0.13), 0.01, 0.38, 0.18, 0x7c8890, SHINY));
    for (const x of [-3.9, 0.9, 3.4]) if (z < 0 || Math.abs(x - BUS.door[1]) > 1.2) p.push(...[0, 1].map((k) => box(x + k * 0.5 - 0.25, 0.62, z * (w - 0.002), 0.012, 0.5, 0.01, 0x08090a, TYRE)));
  }
  // Front: bumper, windscreen frame, wipers, sign box
  p.push(round(f - 0.02, 0.44, 0, 0.18, 0.26, W - 0.3, 0.07, low, LACQUER), box(f + 0.04, 0.5, 0, 0.06, 0.1, W - 0.9, BLACK), box(f + 0.075, 0.5, 0, 0.012, 0.12, 0.4, 0xf1f2f2), box(f - 0.02, 1.8, 0, 0.03, 1.1, 0.035, BLACK), round(f - 0.05, 1.14, 0, 0.12, 0.24, W - 0.5, 0.04, band, LACQUER));
  for (const z of [-0.9, 0.15]) p.push(tube([f + 0.01, 1.24, z], [f + 0.015, 1.72, z + 0.62], 0.012, BLACK));
  p.push(box(f - 0.045, 2.6, 0, 0.12, 0.36, W - 0.5, 0x050505, SHINY));
  // Rear: engine grille, bumper
  for (let i = 0; i < 7; i++) p.push(box(-f - 0.005, 0.72 + i * 0.055, 0, 0.02, 0.022, 1.3, 0x111214));
  p.push(round(-f + 0.02, 0.42, 0, 0.14, 0.2, W - 0.3, 0.05, BLACK), box(-f - 0.06, 0.58, 0, 0.012, 0.12, 0.4, 0xf1f2f2), box(-f + 0.05, 1.8, 0, 0.06, 1.14, W - 0.14, band, LACQUER), box(-f + 0.012, 1.86, 0, 0.03, 0.74, 1.9, GLASS, SHINY), tube([-f + 0.3, 0.3, -0.6], [-f - 0.03, 0.3, -0.6], 0.05, 0x55585b, STEEL));
  // Doors, on the pavement side
  for (const x of BUS.door) {
    p.push(box(x, 1.37, w + 0.001, 1.16, 2.06, 0.016, low, LACQUER));
    for (const o of [-0.28, 0.28]) p.push(box(x + o, 1.4, w + 0.008, 0.47, 1.84, 0.014, 0x1a2126, SHINY), tube([x + o * 0.35, 1.0, w + 0.03], [x + o * 0.35, 1.7, w + 0.03], 0.012, 0xe0a800));
  }
  // Roof: air conditioning, hatch
  p.push(round(-1.2, 3.1, 0, 2.5, 0.2, 1.5, 0.08, 0xcfd2d2), round(2.4, 3.05, 0, 0.9, 0.1, 0.8, 0.04, 0xbfc3c4));
  p.push(...cabin(lit));
  return { solid: p, glass };
}

/** Inside of the bus: what shows through the windows, and what surrounds a passenger. */
function cabin(lit: boolean): THREE.BufferGeometry[] {
  const p: THREE.BufferGeometry[] = [], L = SPECS.colectivo.length, f = L / 2, w = SPECS.colectivo.width / 2, y = BUS.floor;
  p.push(box(0, y, 0, L - 0.3, 0.03, 2.3, 0x3c3f43, CLOTH));
  if (coarse.on) return p;
  for (const z of [-1, 1]) {
    // Lining, interrupted by the wheel boxes
    const rear = -SPECS.colectivo.wheelbase / 2 - 0.25, cuts = [-f + 0.15, rear - 0.6, rear + 0.6, rear + SPECS.colectivo.wheelbase - 0.6, rear + SPECS.colectivo.wheelbase + 0.6, f - 0.5];
    for (let i = 0; i < 6; i += 2) p.push(box((cuts[i] + cuts[i + 1]) / 2, (y + BUS.sill) / 2, z * (w - 0.05), cuts[i + 1] - cuts[i], BUS.sill - y, 0.02, 0xb9bdbb));
    for (const i of [1, 3]) p.push(box(cuts[i] + 0.6, 0.76, z * (w - 0.39), 1.3, 0.8, 0.02, 0x8d9294), box(cuts[i] + 0.6, 1.15, z * (w - 0.2), 1.2, 0.02, 0.38, 0x8d9294));
    p.push(box(0, BUS.sill + 0.015, z * (w - 0.06), L - 0.9, 0.04, 0.07, 0x2b2e31));
    p.push(box(0, BUS.head - 0.01, z * (w - 0.2), L - 0.8, 0.05, 0.3, 0xe7e6e0), box(0, BUS.head - 0.045, z * (w - 0.32), L - 1, 0.02, 0.1, 0xf6f6f0, [0.4, 0, lit ? EMIT.sign : 0]));
    p.push(tube([-f + 0.6, 2.12, z * 0.42], [f - 1.9, 2.12, z * 0.42], 0.017, 0xe0a800, [0.35, 0.1, 0]));
  }
  for (let i = 0; i < 6; i++) for (const z of [-0.3, 0.68]) { const x = 3.3 - i * 1.5; if (z < 0 || Math.abs(x - BUS.door[1]) > 0.5) p.push(tube([x, y, z], [x, BUS.head, z], 0.017, 0xe0a800, [0.35, 0.1, 0]), round(x, 1.5, z, 0.05, 0.09, 0.05, 0.015, 0xb01818)); }
  BUS_SEATS.forEach(([x, z]) => {
    p.push(round(x, y + 0.43, z, 0.42, 0.07, 0.42, 0.03, 0x1f3f78, CLOTH), round(x - 0.2, y + 0.76, z, 0.07, 0.62, 0.42, 0.03, 0x1f3f78, CLOTH), box(x - 0.245, y + 0.76, z, 0.02, 0.6, 0.41, 0x8f9699), tube([x, y, z], [x, y + 0.4, z], 0.03, 0x55595c, STEEL), tube([x - 0.23, y + 1.08, z - 0.16], [x - 0.23, y + 1.08, z + 0.16], 0.016, 0xe0a800));
  });
  // Driver, ticket reader, partition
  p.push(round(f - 1.15, y + 0.5, -0.72, 0.46, 0.1, 0.46, 0.04, 0x202225, CLOTH), round(f - 1.4, y + 0.9, -0.72, 0.1, 0.75, 0.46, 0.05, 0x202225, CLOTH), round(f - 0.35, 1.05, 0, 0.5, 0.36, 2.1, 0.08, 0x2a2d30), ring(0, 0, 0, 0.23, 0.018, 0x101112).rotateY(Math.PI / 2).rotateZ(1).translate(f - 0.68, 1.16, -0.72));
  p.push(box(f - 1.62, 1.1, -0.72, 0.03, 1.5, 0.95, 0x8f9699), round(f - 1.3, 1.2, 0.1, 0.12, 0.3, 0.2, 0.03, 0xe0a800), tube([f - 1.3, y, 0.1], [f - 1.3, 1.06, 0.1], 0.03, 0x55595c, STEEL));
  return p;
}

function truck(paint: number, spec: VehicleSpec, lit: boolean, coat: number | null): Parts {
  const { length: L, width: W, wheelbase: B } = spec, f = L / 2, w = W / 2, { HEAD, REAR } = lights(lit), p: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  const x1 = f - 1.95, low: Shell = { top: [[x1, 1.5], [f - 0.1, 1.5], [f, 1.42]], bottom: [[x1, 0.62], [f - 0.3, 0.55], [f, 0.6]], half: [[x1, w - 0.06], [f - 0.3, w - 0.06], [f, w - 0.14]], power: 9, arches: [[B / 2, 0.5, 0.62]], cuts: [22, 30], open: [x1 + 0.1, f - 0.2, 0.1] };
  p.push(loft(low, paint, LACQUER), box(-0.1, 0.74, 0, L - 0.3, 0.2, 1, 0x1a1b1d));
  p.push(loft({ top: [[x1, 2.5], [x1 + 0.3, 2.66], [f - 0.6, 2.64], [f - 0.22, 2.46]], bottom: [[x1, 2.3], [f - 0.22, 2.3]], half: [[x1, w - 0.07], [f - 0.22, w - 0.12]], power: 5, cuts: [16, 26] }, paint, LACQUER));
  glass.push(loft({ top: [[x1 + 0.35, 2.33], [f - 0.24, 2.33], [f - 0.05, 1.5]], bottom: [[x1 + 0.35, 1.46], [f - 0.05, 1.46]], half: [[x1 + 0.35, w - 0.1], [f - 0.05, w - 0.12]], power: 9, cuts: [14, 24] }, GLASS, SHINY));
  p.push(panel(x1 + 0.2, 1.9, 0, 0.36, 0.9, W - 0.16, paint, LACQUER));
  for (const z of [-1, 1]) {
    p.push(tube([f - 0.08, 1.48, z * (w - 0.13)], [f - 0.26, 2.36, z * (w - 0.15)], 0.045, paint, LACQUER), round(f + 0.01, 0.98, z * (w - 0.3), 0.1, 0.22, 0.4, 0.05, 0x17191b, SHINY), round(f + 0.04, 0.98, z * (w - 0.3), 0.08, 0.14, 0.26, 0.04, LAMP, HEAD));
    p.push(round(f + 0.06, 1.95, z * (w + 0.1), 0.1, 0.5, 0.2, 0.03, BLACK), tube([f - 0.14, 2.2, z * (w - 0.1)], [f + 0.06, 2.1, z * (w + 0.08)], 0.018, BLACK), box(-f + 0.02, 0.82, z, 0.06, 0.14, 0.34, TAIL, REAR), box(-0.4, 0.62, z * (w - 0.06), 2.2, 0.28, 0.05, 0x9fa3a5, STEEL), ring(B / 2, 0.5, z * (w - 0.07), 0.62, 0.02, BLACK, PLASTIC, Math.PI));
    p.push(...[0.35, 0.62].map((y) => box(f - 1.0, y + 0.1, z * (w - 0.12), 0.5, 0.04, 0.16, 0x55595c, STEEL)), box(-B / 2 - 0.75, 0.42, z * (w - 0.2), 0.02, 0.6, 0.34, 0x0b0c0d, TYRE));
    for (let i = 0; i < 12; i++) p.push(box(-f + 0.3 + i * 0.5, 2.08, z * (w + 0.004), 0.035, 2.3, 0.02, coat ?? 0xbdbcb6, [0.5, 0.1, 0]));
  }
  p.push(panel(-1.05, 2.08, 0, L - 2.15, 2.45, W, coat ?? 0xd7d6d0, [0.5, 0.1, 0]), round(f, 0.72, 0, 0.16, 0.34, W - 0.12, 0.05, BLACK), box(f + 0.085, 0.72, 0, 0.012, 0.12, 0.4, 0xf1f2f2), box(-f + 0.01, 2.05, 0, 0.03, 2.2, 0.03, 0x8a8a86));
  for (let i = 0; i < 5; i++) p.push(box(f - 0.005, 1.14 + i * 0.07, 0, 0.03, 0.03, 1.3, i % 2 ? CHROME : BLACK, STEEL));
  p.push(round(f - 1.25, 1.4, 0, 0.5, 0.5, W - 0.5, 0.08, 0x24262a, CLOTH), round(f - 1.5, 1.85, 0, 0.14, 0.6, W - 0.5, 0.06, 0x24262a, CLOTH));
  return { solid: p, glass };
}

const WHITE = 0xeceeeb;
/** The two colours of the police of the City. Where they go on the car is a guess. */
const CELESTE = 0x3f8fd0, BORDEAUX = 0x6d1428;
/** Bands of the two liveries: public service, private. Approximate, see the README. */
const BANDS = [[0x1d8a4a, 0xd8d21c], [0xb3161b, 0xd8d21c]];

/** High-roofed van fitted out as an ambulance, of the size of the Sprinter the City runs. */
function ambulance(paint: number, spec: VehicleSpec, lit: boolean, coat: number | null): Parts {
  const { length: L, width: W, height: H, wheelbase: B } = spec, f = L / 2, w = W / 2, { HEAD, REAR } = lights(lit), p: THREE.BufferGeometry[] = [], [band, trim] = coat === null ? BANDS[paint % 2] : [coat, coat], main = coat ?? WHITE;
  const r = 0.36, top: Line = [[-f, H - 0.16], [-f + 0.16, H - 0.06], [f - 2.3, H - 0.04], [f - 1.86, H - 0.16], [f - 0.98, 1.36], [f - 0.55, 1.2], [f - 0.14, 1.04], [f, 0.86]];
  const shell: Shell = {
    top, bottom: [[-f, 0.4], [f - 0.4, 0.3], [f, 0.36]], half: [[-f, w - 0.05], [-f + 0.2, w - 0.01], [f - 1, w - 0.01], [f - 0.35, w - 0.05], [f, w - 0.16]],
    power: 7, low: 12, taper: 0.05, bevel: 0.07, arches: [[-B / 2, r, r + 0.06], [B / 2, r, r + 0.06]], cuts: [52, 44],
  };
  p.push(loft(shell, main, LACQUER), box(0, 0.5, 0, L - 0.9, 0.44, W - 0.6, 0x08090a, TYRE));
  // Windscreen laid on the slope, between its posts
  const x0 = f - 1.8, y0 = H - 0.25, x1 = f - 1.0, y1 = 1.39, slope = Math.atan2(y1 - y0, x1 - x0), len = Math.hypot(x1 - x0, y1 - y0);
  p.push(box(0, 0, 0, len, 0.03, W - 0.36, GLASS, SHINY).rotateZ(slope).translate((x0 + x1) / 2 + 0.035, (y0 + y1) / 2 + 0.025, 0));
  for (const z of [-0.7, 0.05]) p.push(tube([x1 + 0.03, y1 + 0.05, z], [x1 - 0.22, y1 + 0.53, z + 0.5], 0.01, BLACK));
  for (const z of [-1, 1]) {
    // Cab window, its frame, the door and the sliding door
    p.push(strip(shell, z, 1.34, 1.98, (y) => [f - 2.02, f - 1.13 - (y - 1.34) * 0.5], 0.007, GLASS, SHINY));
    p.push(strip(shell, z, 0.46, 0.66, () => [-f + 0.12, f - 0.3], 0.006, 0x2a2d30, PLASTIC));
    p.push(strip(shell, z, 0.98, 1.2, () => [-f + 0.1, f - 0.62], 0.006, band, LACQUER), strip(shell, z, 0.9, 0.96, () => [-f + 0.1, f - 0.5], 0.006, trim, [0.3, 0.1, 0]));
    p.push(strip(shell, z, 2.36, 2.44, () => [-f + 0.2, f - 2.1], 0.006, band, LACQUER));
    // Frosted window of the patient's compartment
    p.push(strip(shell, z, 1.58, 2.02, () => [-0.55, 0.55], 0.007, 0xaebcc0, [0.25, 0, lit ? EMIT.sign : 0]));
    for (const q of [[[f - 1.06, 1.32], [f - 1.12, 0.66]], [[f - 2.1, 2.2], [f - 2.1, 0.5]], [[-0.72, 2.2], [-0.72, 0.5]]] as [number, number][][]) p.push(...seam(shell, q));
    p.push(box(f - 1.95, 1.27, z * (w + 0.005), 0.16, 0.035, 0.03, BLACK), box(-0.55, 1.27, z * (w + 0.005), 0.16, 0.035, 0.03, BLACK));
    for (const x of [-B / 2, B / 2]) p.push(ring(x, r, z * (skin(shell, x, r + 0.3) - 0.012), r + 0.056, 0.014, BLACK, PLASTIC, Math.PI));
    // Mirrors, headlights, tail lights up the corners
    p.push(tube([f - 1.2, 1.5, z * (w - 0.05)], [f - 1.12, 1.52, z * (w + 0.14)], 0.02, BLACK), round(f - 1.12, 1.6, z * (w + 0.16), 0.1, 0.34, 0.2, 0.04, BLACK));
    p.push(round(f - 0.1, 0.84, z * (w - 0.25), 0.16, 0.2, 0.3, 0.05, 0x17191b, SHINY), round(f - 0.05, 0.85, z * (w - 0.26), 0.12, 0.13, 0.22, 0.04, LAMP, HEAD));
    p.push(round(-f + 0.01, 1.2, z * (w - 0.09), 0.05, 0.5, 0.1, 0.02, TAIL, REAR), round(-f + 0.01, 1.52, z * (w - 0.09), 0.05, 0.12, 0.1, 0.02, 0xb9641a, [0.25, 0, 0]));
    p.push(box(-f - 0.008, 1.96, z * 0.42, 0.02, 0.5, 0.62, GLASS, SHINY), box(-f - 0.008, 1.06, z * 0.4, 0.016, 0.2, 0.74, band, LACQUER));
  }
  p.push(box(-f - 0.01, 1.3, 0, 0.014, 1.9, 0.014, 0x0b0c0d, TYRE), box(-f - 0.02, 1.25, 0.1, 0.03, 0.16, 0.05, BLACK));
  // Grille, bumpers, plates, step
  p.push(round(f - 0.03, 0.82, 0, 0.1, 0.2, 0.9, 0.03, 0x0b0c0d), round(f - 0.02, 0.48, 0, 0.16, 0.28, W - 0.34, 0.07, 0x2a2d30), box(f + 0.065, 0.5, 0, 0.012, 0.125, 0.4, 0xf1f2f2), round(-f - 0.03, 0.46, 0, 0.18, 0.12, W - 0.2, 0.03, 0x2a2d30), box(-f - 0.012, 0.68, 0.4, 0.012, 0.125, 0.4, 0xf1f2f2));
  for (let i = 0; i < 3; i++) p.push(box(f + 0.022, 0.76 + i * 0.06, 0, 0.012, 0.014, 0.8, CHROME, STEEL));
  p.push(finish(new THREE.CylinderGeometry(0.08, 0.08, 0.02, sides(18)).rotateZ(Math.PI / 2).translate(f + 0.03, 0.83, 0), CHROME, STEEL));
  // Roof: fan, and the housings of the beacons, whose light is a mesh of its own
  p.push(round(-0.6, H, 0, 0.7, 0.14, 0.8, 0.05, 0xd5d8d6));
  for (const [x, l] of [[f - 2.35, 1.5], [-f + 0.3, 1.5]]) p.push(round(x, H - 0.02, 0, 0.34, 0.06, l, 0.02, BLACK), round(x, H + 0.05, 0, 0.26, 0.1, l - 0.06, 0.03, 0x0c5a30, SHINY));
  return { solid: p, glass: [] };
}

const RED = 0xa5120f;
/** Pumper of the fire brigade: crew cab, lockers behind roller shutters, pump and ladders. */
function pumper(spec: VehicleSpec, lit: boolean, main: number): Parts {
  const { length: L, width: W, height: H, wheelbase: B } = spec, f = L / 2, w = W / 2, { HEAD, REAR } = lights(lit), p: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  const x1 = f - 3.05, ALU: Surf = [0.42, 0.7, 0], BAND: Surf = [0.3, 0.1, 0];
  const low: Shell = { top: [[x1, 1.55], [f - 0.12, 1.55], [f, 1.46]], bottom: [[x1, 0.55], [f - 0.3, 0.5], [f, 0.55]], half: [[x1, w - 0.03], [f - 0.3, w - 0.03], [f, w - 0.12]], power: 11, arches: [[B / 2, 0.5, 0.62]], cuts: [30, 30], open: [x1 + 0.1, f - 0.2, 0.1] };
  p.push(loft(low, main, LACQUER), box(-0.1, 0.72, 0, L - 0.3, 0.22, 1, 0x1a1b1d));
  p.push(loft({ top: [[x1, 2.62], [x1 + 0.25, 2.74], [f - 0.5, 2.72], [f - 0.14, 2.56]], bottom: [[x1, 2.4], [f - 0.14, 2.4]], half: [[x1, w - 0.04], [f - 0.14, w - 0.09]], power: 6, cuts: [18, 26] }, 0xeceeeb, LACQUER));
  glass.push(loft({ top: [[x1 + 0.1, 2.43], [f - 0.15, 2.43], [f - 0.04, 1.52]], bottom: [[x1 + 0.1, 1.5], [f - 0.04, 1.5]], half: [[x1 + 0.1, w - 0.07], [f - 0.04, w - 0.1]], power: 12, cuts: [16, 24] }, GLASS, SHINY));
  p.push(panel(x1 + 0.06, 2, 0, 0.12, 1, W - 0.1, main, LACQUER));
  // Body: lockers on both sides, tank in the middle
  const back = -f + 0.1, long = x1 - 0.12 - back, mid = (x1 - 0.12 + back) / 2;
  p.push(panel(mid, 1.78, 0, long, 1.9, W - 0.08, main, LACQUER), round(mid, 2.78, 0, long, 0.12, W, 0.03, ALU[1] ? 0xc2c6c8 : 0, ALU));
  for (const z of [-1, 1]) {
    for (const [a, b] of [[x1 - 0.25, x1 - 1.55], [x1 - 1.7, x1 - 3.05], [x1 - 3.2, back + 0.15]]) {
      const c = (a + b) / 2, d = a - b, y0 = Math.abs(c + B / 2) < 0.95 ? 1.32 : 0.95;
      p.push(box(c, (y0 + 2.55) / 2, z * (w - 0.03), d, 2.55 - y0, 0.03, 0xb7bbbd, ALU));
      if (!coarse.on) for (let y = y0 + 0.08; y < 2.5; y += 0.085) p.push(box(c, y, z * (w - 0.012), d - 0.04, 0.012, 0.012, 0x7d8285, ALU));
      p.push(box(c, y0 + 0.06, z * w, 0.34, 0.05, 0.04, BLACK));
    }
    p.push(box(mid, 2.63, z * (w - 0.02), long, 0.08, 0.05, 0xe7c61a, BAND), box(f - 1.6, 1.16, z * (w - 0.022), 2.7, 0.15, 0.02, 0xe7c61a, BAND), box(f - 1.6, 1.31, z * (w - 0.022), 2.7, 0.05, 0.02, 0xf2f3f1, BAND));
    p.push(box(mid + 1.25, 0.66, z * (w - 0.1), long - 2.9, 0.34, 0.06, 0x8e9294, ALU), ring(B / 2, 0.5, z * (w - 0.04), 0.62, 0.02, BLACK, PLASTIC, Math.PI), ring(-B / 2, 0.5, z * (w - 0.04), 0.62, 0.02, BLACK, PLASTIC, Math.PI), box(-B / 2, 0.98, z * (w - 0.3), 1.3, 0.36, 0.5, 0x0b0c0d, TYRE));
    // Doors, steps, mirrors, lamps
    for (const x of [f - 0.55, f - 1.72, f - 2.85]) p.push(box(x, 1.5, z * (w - 0.022), 0.012, 1.7, 0.012, 0x3a0605, TYRE));
    for (const x of [f - 1.55, f - 2.7]) p.push(box(x, 1.42, z * (w - 0.005), 0.2, 0.04, 0.04, CHROME, STEEL));
    for (const x of [f - 1.1, f - 2.3]) p.push(box(x, 2, z * (w - 0.07), 0.09, 0.95, 0.05, 0xeceeeb, LACQUER));
    p.push(box(f - 2.3, 0.44, z * (w - 0.14), 0.8, 0.05, 0.26, 0x8e9294, ALU), round(f + 0.02, 0.86, z * (w - 0.3), 0.1, 0.22, 0.42, 0.05, 0x17191b, SHINY), round(f + 0.05, 0.86, z * (w - 0.3), 0.08, 0.14, 0.28, 0.04, LAMP, HEAD));
    p.push(round(f + 0.1, 2.05, z * (w + 0.1), 0.1, 0.5, 0.2, 0.03, BLACK), tube([f - 0.1, 2.35, z * (w - 0.1)], [f + 0.1, 2.25, z * (w + 0.08)], 0.018, BLACK), box(-f + 0.06, 1.0, z * (w - 0.16), 0.06, 0.5, 0.16, TAIL, REAR));
  }
  // Pump panel and hose reel at the back, where the crew works
  p.push(box(-f + 0.08, 1.5, 0, 0.05, 1.5, 1.6, 0xaeb3b5, ALU), disc(0, 0, 0, 0.42, 0.42, 0x8c1a14, CLOTH).rotateY(Math.PI / 2).translate(-f + 0.02, 1.95, 0), disc(0, 0, 0, 0.12, 0.5, CHROME, STEEL).rotateY(Math.PI / 2).translate(-f, 1.95, 0));
  if (!coarse.on) for (let i = 0; i < 6; i++) p.push(disc(0, 0, 0, 0.055, 0.03, 0xf3f3ef, [0.3, 0, 0], 12).rotateY(Math.PI / 2).translate(-f + 0.045, 1.38 - Math.floor(i / 3) * 0.16, (i % 3 - 1) * 0.2));
  for (const z of [-0.55, 0.55]) p.push(tube([-f + 0.1, 0.85, z], [-f - 0.1, 0.82, z], 0.06, CHROME, STEEL));
  p.push(round(-f - 0.02, 0.5, 0, 0.3, 0.1, W - 0.2, 0.03, 0x8e9294, ALU), box(-f - 0.03, 0.66, 0.85, 0.012, 0.12, 0.4, 0xf1f2f2));
  // Front
  p.push(round(f + 0.06, 0.5, 0, 0.3, 0.36, W - 0.06, 0.07, 0xeceeeb, LACQUER), box(f + 0.215, 0.5, 0, 0.012, 0.12, 0.4, 0xf1f2f2), box(f + 0.005, 1.12, 0, 0.03, 0.3, 1.4, 0x0b0c0d));
  for (let i = 0; i < 4; i++) p.push(box(f + 0.025, 1.01 + i * 0.075, 0, 0.02, 0.03, 1.36, i % 2 ? CHROME : BLACK, STEEL));
  // Roof: two ladders, suction hoses, housings of the beacons
  for (const z of [-0.62, -0.28, 0.28, 0.62]) p.push(box(mid, 2.98, z, long - 0.2, 0.07, 0.035, 0xc9cdcf, ALU));
  if (!coarse.on) for (let i = 0; i < 13; i++) for (const z of [-0.45, 0.45]) p.push(box(back + 0.3 + i * 0.32, 2.98, z, 0.03, 0.03, 0.34, 0xc9cdcf, ALU));
  for (const z of [-0.95, 0.95]) p.push(tube([back + 0.3, 2.93, z], [x1 - 0.4, 2.93, z], 0.075, 0x15171a, TYRE));
  p.push(round(f - 0.62, 2.8, 0, 0.4, 0.08, W - 0.5, 0.02, BLACK), round(f - 0.62, 2.89, 0, 0.32, 0.13, W - 0.56, 0.04, 0x5c0d0b, SHINY));
  for (const x of [f - 1.35, f - 2.5]) p.push(round(x, 1.45, 0, 0.5, 0.5, W - 0.5, 0.08, 0x24262a, CLOTH), round(x - 0.28, 1.9, 0, 0.14, 0.6, W - 0.5, 0.06, 0x24262a, CLOTH));
  void H;
  return { solid: p, glass };
}

/** Words on an ambulance; the one on the bonnet reads right in a mirror. */
const plates: (THREE.Mesh | undefined)[] = [];
function words(paint: number): THREE.Mesh {
  if (!plates[paint]) {
    const el = document.createElement('canvas'), c = el.getContext('2d')!, hex = `#${BANDS[paint][0].toString(16).padStart(6, '0')}`;
    el.width = 1024;
    el.height = 256;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = hex;
    c.font = '900 104px Arial, sans-serif';
    c.fillText('AMBULANCIA', 512, 70, 1000);
    c.font = '800 92px Arial, sans-serif';
    c.fillText(paint ? 'EMERGENCIAS' : 'SAME 107', 512, 196, 1000);
    const tex = new THREE.CanvasTexture(el);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const f = SPECS.ambulancia.length / 2, w = SPECS.ambulancia.width / 2, parts: THREE.BufferGeometry[] = [];
    const put = (x: number, y: number, z: number, wide: number, tall: number, row: number, turn: number, tilt = 0, flip = false) => {
      const g = new THREE.PlaneGeometry(wide, tall), uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setXY(i, flip ? 1 - uv.getX(i) : uv.getX(i), uv.getY(i) / 2 + (row ? 0 : 0.5));
      parts.push(g.rotateX(tilt).rotateY(turn).translate(x, y, z).toNonIndexed());
    };
    put(f - 0.5, 1.212, 0, 1.3, 0.2, 0, Math.PI / 2, -1.24, true);
    put(-f - 0.022, 2.38, 0, 1.3, 0.17, 0, -Math.PI / 2);
    for (const [z, turn] of [[w + 0.006, 0], [-w - 0.006, Math.PI]]) { put(-1.75, 1.78, z, 1.75, 0.24, 0, turn, turn ? 0.03 : -0.03); put(-1.75, 1.46, z, 1.3, 0.2, 1, turn); }
    // Letters alone, stuck on the paint
    const letters = signMaterial(tex);
    letters.alphaTest = 0.4;
    plates[paint] = new THREE.Mesh(mergeGeometries(parts), letters);
  }
  const m = plates[paint]!.clone();
  m.name = 'boards';
  return m;
}

let brigade: THREE.Mesh | null = null;
function brigadeWords(): THREE.Mesh {
  if (!brigade) {
    const el = document.createElement('canvas'), c = el.getContext('2d')!;
    el.width = 1024;
    el.height = 256;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#f4f3ee';
    c.font = '900 112px Arial, sans-serif';
    c.fillText('BOMBEROS', 512, 70, 1000);
    c.fillStyle = '#a5120f';
    c.fillText('BOMBEROS 100', 512, 196, 1000);
    const tex = new THREE.CanvasTexture(el);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const f = SPECS.autobomba.length / 2, w = SPECS.autobomba.width / 2, parts: THREE.BufferGeometry[] = [];
    const put = (x: number, y: number, z: number, wide: number, tall: number, row: number, turn: number, flip = false) => {
      const g = new THREE.PlaneGeometry(wide, tall), uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setXY(i, flip ? 1 - uv.getX(i) : uv.getX(i), uv.getY(i) / 2 + (row ? 0 : 0.5));
      parts.push(g.rotateY(turn).translate(x, y, z).toNonIndexed());
    };
    put(f + 0.022, 1.4, 0, 1.5, 0.19, 0, Math.PI / 2, true);
    for (const [z, turn] of [[w - 0.004, 0], [-w + 0.004, Math.PI]]) { put(f - 2.28, 1.0, z, 1.05, 0.2, 0, turn); put(-1.4, 1.9, z + Math.sign(z) * 0.012, 2.3, 0.46, 1, turn); }
    const letters = signMaterial(tex);
    letters.alphaTest = 0.4;
    brigade = new THREE.Mesh(mergeGeometries(parts), letters);
  }
  const m = brigade.clone();
  m.name = 'boards';
  return m;
}

let police: THREE.Mesh | null = null;
function policeWords(): THREE.Mesh {
  if (!police) {
    const el = document.createElement('canvas'), c = el.getContext('2d')!;
    el.width = 1024;
    el.height = 256;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#15233f';
    c.font = '900 118px Arial, sans-serif';
    c.fillText('POLICÍA', 512, 70, 1000);
    c.font = '800 84px Arial, sans-serif';
    c.fillText('DE LA CIUDAD · 911', 512, 196, 1000);
    const tex = new THREE.CanvasTexture(el);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const w = SPECS.patrullero.width / 2, parts: THREE.BufferGeometry[] = [];
    const put = (x: number, y: number, z: number, wide: number, tall: number, row: number, turn: number) => {
      const g = new THREE.PlaneGeometry(wide, tall), uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setY(i, uv.getY(i) / 2 + (row ? 0 : 0.5));
      parts.push(g.rotateY(turn).translate(x, y, z).toNonIndexed());
    };
    for (const [z, turn] of [[w + 0.012, 0], [-w - 0.012, Math.PI]]) { put(0.1, 0.85, z, 0.95, 0.17, 0, turn); put(0.1, 0.45, z, 1.1, 0.13, 1, turn); }
    const letters = signMaterial(tex);
    letters.alphaTest = 0.4;
    police = new THREE.Mesh(mergeGeometries(parts), letters);
  }
  const m = police.clone();
  m.name = 'boards';
  return m;
}

/** Green flashing lights, as the traffic law asks of ambulances (Ley 24.449, art. 32). */
interface Lamps { left: THREE.BufferGeometry; right: THREE.BufferGeometry; pool: THREE.BufferGeometry; on: THREE.Material; glow: THREE.MeshBasicMaterial }
const lampSets: Partial<Record<VehicleKind, Lamps>> = {};
/** Red ones for the fire brigade and blue ones for the police, by the same article. */
const GLOW = {
  ambulancia: { on: [0.25, 5, 1.3], pool: ['#3fbf74', '#0f4a28'] }, autobomba: { on: [6, 0.35, 0.15], pool: ['#d23a28', '#55100a'] }, patrullero: { on: [0.3, 1.1, 7], pool: ['#2f62e0', '#0b1f5c'] },
} as const;
function beacons(kind: keyof typeof GLOW): THREE.Group {
  let lamps = lampSets[kind];
  if (!lamps) {
    const red = kind === 'autobomba', { on, pool } = GLOW[kind], f = SPECS[kind].length / 2, H = SPECS[kind].height;
    const bar = (z: number) => mergeGeometries((kind === 'patrullero' ? [[0.05, H + 0.1]] : red ? [[f - 0.62, 2.9], [-f + 0.3, 2.9]] : [[f - 2.35, H + 0.05], [-f + 0.3, H + 0.05]]).map(([x, y]) => new THREE.BoxGeometry(0.28, 0.12, red ? 0.8 : kind === 'patrullero' ? 0.5 : 0.62).translate(x, y, z * (red ? 0.52 : kind === 'patrullero' ? 0.31 : 0.38))));
    const el = document.createElement('canvas'), c = el.getContext('2d')!, g = (el.width = el.height = 64, c.createRadialGradient(32, 32, 2, 32, 32, 32));
    g.addColorStop(0, pool[0]); g.addColorStop(0.4, pool[1]); g.addColorStop(1, '#000000');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    lamps = lampSets[kind] = {
      left: bar(-1), right: bar(1), pool: new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2).translate(0, 0.08, 0),
      on: new THREE.MeshBasicMaterial({ color: new THREE.Color(...on) }),
      glow: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(el), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
    };
  }
  const o = new THREE.Group(), { left, right, pool, on, glow } = lamps;
  o.name = 'beacons';
  o.visible = false;
  o.add(new THREE.Mesh(left, on), new THREE.Mesh(right, on), new THREE.Mesh(pool, glow));
  return o;
}

/** Call each frame for an ambulance or a fire engine. */
export function flash(o: THREE.Object3D, on: boolean): void {
  const b = o.getObjectByName('beacons');
  if (!b) return;
  b.visible = on;
  if (!on) return;
  // Two short flashes on one side, then on the other
  const t = (performance.now() / 1000 + (o.id % 7) * 0.1) % 0.9, side = t < 0.45 ? 0 : 1, lit = (t % 0.45) % 0.15 < 0.09 && t % 0.45 < 0.3;
  b.children[0].visible = lit && !side;
  b.children[1].visible = lit && !!side;
  b.children[2].visible = lit;
  ((b.children[2] as THREE.Mesh).material as THREE.Material).opacity = 0.1 + 0.75 * night.value;
}

/** What is not part of the painted body: lettering and beacons. */
function fittings(kind: VehicleKind, paint: number, line: string | null, coat: number | null): THREE.Object3D[] {
  // A new coat covers the words, not the beacons.
  if (coat !== null && (kind === 'ambulancia' || kind === 'autobomba')) return [beacons(kind)];
  return line ? [lettering(line)] : kind === 'ambulancia' ? [words(paint), beacons(kind)] : kind === 'autobomba' ? [brigadeWords(), beacons(kind)] : kind === 'patrullero' ? [policeWords(), beacons(kind)] : [];
}

/** `lit` turns the lights on: parked vehicles keep theirs off. */
function body(kind: VehicleKind, paint: number, lit: boolean, line: string | null, spec: VehicleSpec, crew: Crew, coat: number | null): Parts {
  const b = shape(kind, paint, lit, line, spec, coat);
  if (crew !== 'none') b.solid.push(...seated(kind, paint, crew, line));
  return b;
}

function shape(kind: VehicleKind, paint: number, lit: boolean, line: string | null, spec: VehicleSpec, coat: number | null): Parts {
  const colour = coat ?? baseColour(kind, paint);
  if (kind === 'auto' || kind === 'taxi' || kind === 'patrullero') return car(styleOf(kind, paint), colour, spec, lit, kind === 'taxi', kind === 'patrullero');
  if (kind === 'colectivo') return bus(line, spec, lit);
  if (kind === 'ambulancia') return ambulance(paint, spec, lit, coat);
  if (kind === 'autobomba') return pumper(spec, lit, colour);
  if (kind === 'camion') return truck(colour, spec, lit, coat);
  const p: THREE.BufferGeometry[] = [], { HEAD, REAR } = lights(lit);
  if (kind === 'moto') {
    for (const z of [-.07, .07]) p.push(tube([.675, .31, z], [.44, .92, z], .024, CHROME, STEEL));
    p.push(tube([.42, 1, -.36], [.4, 1.02, 0], .016, BLACK), tube([.42, 1, .36], [.4, 1.02, 0], .016, BLACK), tube([.42, 1, -.38], [.42, 1, -.26], .024, RUBBER), tube([.42, 1, .38], [.42, 1, .26], .024, RUBBER));
    p.push(loft({ top: [[-.12, .76], [.05, .93], [.3, .94], [.46, .76]], bottom: [[-.12, .68], [.46, .68]], half: [[-.12, .07], [.15, .16], [.46, .08]], power: 2.6, taper: .2, cuts: [16, 18] }, colour, LACQUER));
    p.push(loft({ top: [[-.8, .9], [-.5, .84], [-.1, .8]], bottom: [[-.8, .8], [-.1, .7]], half: [[-.8, .09], [-.4, .15], [-.1, .1]], power: 3, taper: 0, cuts: [16, 18] }, 0x121213, PLASTIC));
    p.push(loft({ top: [[-.86, .8], [-.4, .72]], bottom: [[-.86, .72], [-.4, .62]], half: [[-.86, .05], [-.4, .11]], power: 3, taper: 0, cuts: [16, 18] }, colour, LACQUER));
    for (let i = 0; i < 6; i++) p.push(round(.2, .56 + i * .028, 0, .2, .012, .24, .004, 0x8c9093, STEEL));
    p.push(round(.1, .47, 0, .42, .3, .26, .06, 0x55585b, STEEL), tube([.08, .5, 0], [.2, .7, 0], .1, 0x7d8184, STEEL));
    p.push(tube([.1, .3, .16], [-.35, .3, .17], .03, CHROME, STEEL), tube([-.35, .3, .17], [-.85, .42, .17], .05, CHROME, STEEL));
    p.push(finish(new THREE.SphereGeometry(.1, 16, 12).scale(.7, 1, 1).translate(.55, .88, 0), LAMP, HEAD), box(-.87, .84, 0, .05, .07, .15, TAIL, REAR), tube([-.05, .42, .09], [-.675, .31, .09], .028, 0x2c2e30, STEEL));
    for (const z of [-1, 1]) p.push(tube([.4, 1.02, z * .25], [.36, 1.2, z * .31], .007, BLACK), round(.35, 1.22, z * .33, .02, .07, .12, .01, BLACK), tube([-.05, .33, z * .1], [-.05, .33, z * .27], .018, BLACK));
    p.push(finish(new THREE.TorusGeometry(.35, .035, 6, 16, 1.9).scale(1, 1, 2).rotateZ(.6).translate(.675, .31, 0), colour, LACQUER));
  } else {
    const r = .017, h = spec.wheelbase / 2, P: Surf = [.35, .3, 0];
    for (const z of [-.035, .035]) p.push(tube([-h, .34, z * 1.6], [-.1, .3, z], r * .6, colour, P), tube([-h, .34, z * 1.6], [-.19, .7, z * .4], r * .6, colour, P), tube([h, .34, z * 1.3], [.37, .74, z], r * .7, colour, P));
    p.push(tube([-.1, .3, 0], [-.22, .84, 0], r, colour, P), tube([-.1, .3, 0], [.36, .74, 0], r * 1.15, colour, P), tube([-.19, .7, 0], [.34, .82, 0], r, colour, P), tube([.38, .7, 0], [.32, .97, 0], r, colour, P));
    p.push(tube([.35, .99, -.28], [.34, .98, 0], .012, CHROME, STEEL), tube([.35, .99, .28], [.34, .98, 0], .012, CHROME, STEEL), tube([.35, .99, -.3], [.35, .99, -.18], .018, RUBBER), tube([.35, .99, .3], [.35, .99, .18], .018, RUBBER));
    p.push(loft({ top: [[-.36, .885], [-.2, .88], [-.08, .87]], bottom: [[-.36, .85], [-.08, .845]], half: [[-.36, .08], [-.25, .07], [-.08, .018]], power: 2.4, taper: 0, cuts: [16, 18] }, 0x141414, PLASTIC));
    p.push(finish(new THREE.TorusGeometry(.085, .008, 6, 24).translate(-.1, .3, .05), CHROME, STEEL));
    p.push(tube([-.1, .385, .05], [-h, .38, .05], .004, 0x333333), tube([-.1, .215, .05], [-h, .3, .05], .004, 0x333333));
    p.push(round(.4, .86, 0, .05, .05, .06, .015, LAMP, HEAD), round(-.27, .72, 0, .03, .05, .05, .01, TAIL, REAR));
  }
  return { solid: p, glass: [] };
}

/** Bottom bracket of a bicycle, and the length of its cranks. */
export const CRANK = { x: -0.1, y: 0.3, r: 0.165 };
/** Cranks and pedals around the origin, the right one pointing forward. */
const cranks = (): THREE.BufferGeometry[] => [1, -1].flatMap((s) => [
  tube([0, 0, s * .07], [s * CRANK.r, 0, s * .07], .009, CHROME, STEEL), box(s * CRANK.r, 0, s * .115, .09, .02, .085, 0x17181a, PLASTIC),
]);
/** What turns on a bicycle that somebody rides: both wheels and the cranks, which `pedal` moves. */
const turning: { wheel?: THREE.BufferGeometry; crank?: THREE.BufferGeometry } = {};
function moving(): THREE.Mesh[] {
  const pair = wheels('bici', SPECS.bici);
  turning.wheel ??= wheelGeometry(pair[0]);
  turning.crank ??= mergeGeometries(cranks().map(flat));
  const at = (g: THREE.BufferGeometry, name: string, x: number, y: number) => { const m = new THREE.Mesh(g, materials.vehicle); m.name = name; m.castShadow = true; m.position.set(x, y, 0); return m; };
  return [...pair.map((w) => at(turning.wheel!, 'wheel', w.x, w.r)), at(turning.crank, 'crank', CRANK.x, CRANK.y)];
}
/** Turns the wheels by `distance` metres and sets the angle of the cranks. */
export function pedal(o: THREE.Object3D, distance: number, crank: number): void {
  for (const c of o.children) {
    if (c.name === 'wheel') c.rotation.z -= distance / 0.34;
    else if (c.name === 'crank') c.rotation.z = crank;
  }
}

const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
/** Wheels of a bus do not sit at equal distances from its middle. */
const shift = (kind: VehicleKind) => (kind === 'colectivo' ? -0.25 : 0);

const cache = new Map<string, Look>();
function look(kind: VehicleKind, paint: number, lit: boolean, line: string | null, coat: number | null): Look {
  const key = `${kind}${paint}${lit}${line}${coat ?? ''}`, spec = specOf(kind, paint);
  let l = cache.get(key);
  if (l) return l;
  const make = (simple: boolean) => {
    coarse.on = simple;
    // A ridden bicycle has its wheels and cranks apart: see moving.
    const b = body(kind, paint, lit, line, spec, lit ? 'all' : 'none', coat), ridden = kind === 'bici' && lit;
    if (kind === 'bici' && !lit) b.solid.push(...cranks().map((g) => g.rotateZ(-0.65).translate(CRANK.x, CRANK.y, 0)));
    const on = (ridden ? [] : wheels(kind, spec)).map((w) => wheelGeometry(w).translate(w.x + shift(kind), w.r, w.z));
    coarse.on = false;
    return { solid: mergeGeometries([...b.solid, ...(simple ? b.glass : []), ...on].map(flat)), glass: b.glass.length && !simple ? mergeGeometries(b.glass.map(flat)) : null };
  };
  const near = make(false);
  cache.set(key, (l = { near: near.solid, glass: near.glass, far: make(true).solid }));
  return l;
}

/** `coat` is the colour it was repainted in, if it was. One merged mesh, and its windows: what a parked vehicle costs is one or two draw calls. */
export function parkedMesh(kind: VehicleKind, paint: number, lit = false, line: string | null = null, coat: number | null = null): THREE.Mesh {
  const l = look(kind, paint, lit, line, coat), m = new THREE.Mesh(l.near, materials.vehicle);
  m.userData = { ...l };
  m.castShadow = m.receiveShadow = true;
  if (l.glass) {
    const g = new THREE.Mesh(l.glass, materials.glass);
    g.name = 'glass';
    m.add(g);
  }
  for (const o of fittings(kind, paint, line, coat)) m.add(o);
  if (kind === 'bici' && lit) m.add(...moving());
  return m;
}

/** Number and destination boards of a bus. */
const boards = new Map<string, THREE.Mesh>();
function lettering(line: string): THREE.Mesh {
  let m = boards.get(line);
  if (!m) {
    const el = document.createElement('canvas'), c = el.getContext('2d')!, col = livery(line), hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    el.width = 512;
    el.height = 256;
    const luma = (n: number) => 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255);
    const base = col.band;
    // Left: lit number, as on the front. Right: painted number, as on the sides.
    c.fillStyle = '#050505';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = hex(base);
    c.fillRect(256, 0, 256, 256);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#ffae2b';
    c.font = '800 190px "Arial Narrow", Arial, sans-serif';
    c.fillText(line, 128, 138, 236);
    c.fillStyle = luma(base) > 125 ? '#101010' : '#ffffff';
    c.font = '900 200px Arial, sans-serif';
    c.fillText(line, 384, 138, 236);
    const tex = new THREE.CanvasTexture(el);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const f = SPECS.colectivo.length / 2, w = SPECS.colectivo.width / 2, parts: THREE.BufferGeometry[] = [];
    const put = (x: number, y: number, z: number, wide: number, tall: number, turn: number, lit: boolean) => {
      const g = new THREE.PlaneGeometry(wide, tall), uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setX(i, uv.getX(i) / 2 + (lit ? 0 : 0.5));
      parts.push(g.rotateY(turn).translate(x, y, z).toNonIndexed());
    };
    put(f + 0.022, 2.6, -0.62, 0.62, 0.34, Math.PI / 2, true);
    put(-f - 0.016, 2.62, 0, 0.5, 0.36, -Math.PI / 2, true);
    for (const [z, turn] of [[w + 0.012, 0], [-w - 0.012, Math.PI]]) for (const x of [f - 2.1, -f + 1.6]) put(x, 2.62, z, 0.5, 0.36, turn, false);
    m = new THREE.Mesh(mergeGeometries(parts), signMaterial(tex));
    boards.set(line, m);
  }
  const copy = m.clone();
  copy.name = 'boards';
  return copy;
}

/** Destination in lit letters, for the bus the player waits for or rides. */
export function destination(text: string): THREE.Mesh {
  const el = document.createElement('canvas'), c = el.getContext('2d')!;
  el.width = 512;
  el.height = 128;
  c.fillStyle = '#050505';
  c.fillRect(0, 0, 512, 128);
  c.fillStyle = '#ffae2b';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '700 78px "Arial Narrow", Arial, sans-serif';
  c.fillText(text.toUpperCase(), 256, 68, 496);
  const tex = new THREE.CanvasTexture(el);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.3).rotateY(Math.PI / 2).translate(SPECS.colectivo.length / 2 + 0.022, 2.6, 0.34), signMaterial(tex));
  m.name = 'sign';
  return m;
}

/** The driven vehicle: separate wheels that spin and steer, a body that dives and leans. */
export class Rig {
  readonly group = new THREE.Group();
  /** The body and all that moves with it. */
  readonly tilt = new THREE.Group();
  /** Painted body, without the wheels. */
  readonly hull: THREE.Mesh;
  private wheels: { steer: THREE.Group; spin: THREE.Mesh; w: Wheel }[] = [];
  private shell: THREE.BufferGeometry;
  private angle = 0;
  private lean = { x: 0, vx: 0, z: 0, vz: 0 };
  private spec: VehicleSpec;
  private guest: THREE.Mesh | null = null;

  constructor(private kind: VehicleKind, paint: number, line: string | null = null, coat: number | null = null) {
    this.spec = specOf(kind, paint);
    const b = body(kind, paint, true, line, this.spec, 'driver', coat);
    if (kind === 'bici') b.solid.push(...cranks().map((g) => g.rotateZ(-0.65).translate(CRANK.x, CRANK.y, 0)));
    this.shell = mergeGeometries(b.solid.map(flat));
    const lamps = this.shell.attributes.aSurf;
    for (let i = 0; i < lamps.count; i++) { const e = lamps.getZ(i); if (e === EMIT.headlight) lamps.setZ(i, EMIT.ownHead); else if (e === EMIT.tail) lamps.setZ(i, EMIT.ownTail); }
    const m = (this.hull = new THREE.Mesh(this.shell, materials.vehicle));
    m.castShadow = m.receiveShadow = true;
    this.tilt.add(m);
    if (b.glass.length) { const g = new THREE.Mesh(mergeGeometries(b.glass.map(flat)), materials.glass); g.name = 'glass'; this.tilt.add(g); }
    for (const o of fittings(kind, paint, line, coat)) this.tilt.add(o);
    this.group.add(this.tilt);
    for (const w of wheels(kind, this.spec)) {
      const spin = new THREE.Mesh(wheelGeometry(w), materials.vehicle), steer = new THREE.Group();
      spin.castShadow = true;
      steer.position.set(w.x + shift(kind), w.r, w.z);
      steer.add(spin);
      (this.spec.leans ? this.tilt : this.group).add(steer);
      this.wheels.push({ steer, spin, w });
    }
  }

  crumple(dents: readonly Dent[]): void { if (dents.length) crumple(this.shell, dents); }

  /** Burns the body and the tyres: see damage.ts. */
  char(from: number, reach: number, level: number): void {
    char(this.shell, from, reach, level);
    for (const { spin, w } of this.wheels) char(spin.geometry, from, reach, level, w.x);
  }

  /** Put a rider on a two-wheeler; it leans with the machine. */
  seat(o: THREE.Object3D): void {
    o.position.set(this.kind === 'moto' ? -0.35 : -0.24, this.kind === 'moto' ? 0.02 : 0.03, 0);
    o.rotation.set(0, 0, 0);
    this.tilt.add(o);
  }

  /** Somebody on the back seat, or nobody. */
  passenger(who: { side: -1 | 1; top: number; skin: number; hair: number } | null): void {
    if (this.guest) { this.tilt.remove(this.guest); this.guest.geometry.dispose(); this.guest = null; }
    if (!who) return;
    this.guest = new THREE.Mesh(mergeGeometries(sitter(-0.84, 0.6, who.side * 0.38, who.top, who.hair, who.skin).map(flat)), materials.vehicle);
    this.tilt.add(this.guest);
  }

  update(speed: number, steer: number, pull: number, sway: number, locked: boolean, dt: number): void {
    const s = this.spec, l = this.lean, soft = s.cog * 0.011;
    if (!locked) this.angle -= speed * dt;
    // Springs and dampers: the body dives, squats and leans out of bends; two-wheelers lean in.
    const spring = (x: number, v: number, to: number, k: number) => { const a = (to - x) * k * k - v * k * 1.1; return [x + (v + a * dt) * dt, v + a * dt]; };
    const k = s.mass > 5000 ? 6 : 9.5, t = Math.min(dt, 1 / 30);
    void t;
    [l.z, l.vz] = spring(l.z, l.vz, s.leans ? 0 : Math.max(-0.06, Math.min(0.06, pull * soft)), k);
    [l.x, l.vx] = s.leans ? spring(l.x, l.vx, Math.max(-0.85, Math.min(0.85, Math.atan(sway / 9.81))), 9) : spring(l.x, l.vx, Math.max(-0.09, Math.min(0.09, -sway * soft)), k);
    this.tilt.rotation.set(l.x, 0, l.z);
    for (const { steer: g, spin, w } of this.wheels) {
      if (w.front) g.rotation.y = -steer;
      spin.rotation.z = this.angle / w.r;
    }
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.name !== 'boards' && (o.material === materials.vehicle || o.material === materials.glass)) o.geometry.dispose(); });
  }
}
