import { BUS, carLines, styleOf } from '../vehicles/models';
import { type VehicleKind, type VehicleSpec } from '../vehicles/specs';

/** Measures of the place where the driver sits, in the frame of the vehicle: x forward, y up, z right. */
export interface Cab {
  kind: 'car' | 'van' | 'heavy' | 'bus' | 'moto' | 'bici';
  floor: number;
  /** Lower edge of the side windows, and the ceiling. */
  belt: number;
  roof: number;
  /** Where the cabin ends behind: a wall, a rear window, or nothing. */
  back: number;
  behind: 'window' | 'wall' | 'open';
  /** Windscreen: its lower and its upper edge, x and y. */
  front: [number, number];
  head: [number, number];
  /** Half width at the belt and under the roof. */
  base: number;
  top: number;
  /** The eyes of the driver, and how much lower than the horizon they rest. */
  eye: [number, number, number];
  rest: number;
  /** Rear face of the dashboard, and its height. */
  dash: [number, number];
  /** Centre of the steering wheel, its radius, and its slope: 0 upright, 90° flat. */
  wheel: { x: number; y: number; r: number; tilt: number };
  /** Top of the seat cushion, and the row behind. */
  seat: [number, number];
  rear: number | null;
  /** Half width of the body outside. */
  skin: number;
  /** Where the ceiling ends behind. */
  tail: number;
  /** Glass of the side mirrors: x, y, distance from the middle, width, height. */
  mirrors: [number, number, number, number, number];
}

const rad = (d: number) => (d * Math.PI) / 180;

export function cabOf(kind: VehicleKind, paint: number, spec: VehicleSpec): Cab {
  const f = spec.length / 2, w = spec.width / 2;
  if (kind === 'auto' || kind === 'taxi' || kind === 'patrullero') {
    const style = styleOf(kind, paint), { lift, belt, a, ra, b, rb } = carLines(style, spec), H = spec.height, wall = style === 'pickup' || style === 'van';
    const sx = b - 1.28, eye: [number, number, number] = [sx + 0.05, Math.min(H - 0.2, belt + 0.34), -0.36];
    return {
      kind: 'car', floor: 0.3 + lift, belt, roof: H - 0.09, back: style === 'pickup' ? -0.48 : style === 'van' ? sx - 0.62 : a + 0.06, behind: style === 'van' ? 'wall' : 'window',
      front: [b - 0.02, belt - 0.005], head: [rb + 0.02, H - 0.1], base: w - 0.105, top: (w - 0.12) * 0.84, eye, rest: 0.1,
      dash: [eye[0] + 0.7, belt - 0.035], wheel: { x: eye[0] + 0.5, y: belt - 0.075, r: 0.183, tilt: rad(24) }, seat: [sx - 0.02, belt - 0.42], rear: wall ? null : Math.max(a + 0.62, sx - 0.86), skin: w,
      tail: wall ? sx - 0.62 : ra, mirrors: [b - 0.273, belt + 0.11, w + 0.075, 0.19, 0.145],
    };
  }
  if (kind === 'ambulancia') return {
    kind: 'van', floor: 0.68, belt: 1.34, roof: 2.33, back: f - 2.72, behind: 'wall', front: [f - 1.0, 1.41], head: [f - 1.75, 2.28], base: w - 0.1, top: w - 0.17,
    eye: [f - 2.2, 1.82, -0.48], rest: 0.13, dash: [f - 1.44, 1.37], wheel: { x: f - 1.66, y: 1.3, r: 0.2, tilt: rad(36) }, seat: [f - 2.28, 1.02], rear: null, skin: w,
    tail: f - 2.72, mirrors: [f - 1.175, 1.6, w + 0.16, 0.17, 0.3],
  };
  if (kind === 'camion' || kind === 'autobomba') {
    const fire = kind === 'autobomba', e = f - (fire ? 1.2 : 1.24);
    return {
      kind: 'heavy', floor: 1.05, belt: fire ? 1.53 : 1.5, roof: fire ? 2.54 : 2.44, back: fire ? f - 2.9 : f - 1.72, behind: 'wall', front: [f - (fire ? 0.08 : 0.1), fire ? 1.55 : 1.52], head: [f - (fire ? 0.18 : 0.27), fire ? 2.42 : 2.32],
      base: w - 0.13, top: w - 0.15, eye: [e, fire ? 2.06 : 2.02, fire ? -0.62 : -0.56], rest: 0.17, dash: [e + 0.72, fire ? 1.6 : 1.56], wheel: { x: e + 0.47, y: 1.5, r: 0.225, tilt: rad(50) },
      seat: [e - 0.08, 1.38], rear: fire ? f - 2.45 : null, skin: w,
      tail: fire ? f - 2.9 : f - 1.72, mirrors: [f + (fire ? 0.044 : 0.004), fire ? 2.05 : 1.95, w + 0.1, 0.165, 0.44],
    };
  }
  if (kind === 'colectivo') return {
    kind: 'bus', floor: BUS.floor + 0.12, belt: BUS.sill, roof: BUS.head + 0.02, back: f - 1.66, behind: 'open', front: [f - 0.05, BUS.sill + 0.03], head: [f - 0.13, BUS.head - 0.02], base: w - 0.1, top: w - 0.1,
    eye: [f - 1.22, 1.76, -0.72], rest: 0.15, dash: [f - 0.5, 1.27], wheel: { x: f - 0.72, y: 1.19, r: 0.235, tilt: rad(56) }, seat: [f - 1.3, 0.98], rear: null, skin: w,
    tail: f - 1.66, mirrors: [f + 0.1, 2.24, w + 0.13, 0.18, 0.38],
  };
  const moto = kind === 'moto';
  return {
    kind: moto ? 'moto' : 'bici', floor: 0, belt: 0, roof: 0, back: 0, behind: 'open', front: [0, 0], head: [0, 0], base: 0, top: 0,
    eye: moto ? [-0.13, 1.5, 0] : [-0.1, 1.5, 0], rest: moto ? 0.24 : 0.3, dash: [0, 0], wheel: moto ? { x: 0.42, y: 1, r: 0.34, tilt: 0 } : { x: 0.35, y: 0.99, r: 0.27, tilt: 0 }, seat: [-0.35, 0.8], rear: null, skin: w,
    tail: 0, mirrors: [0.335, 1.24, 0.33, 0.115, 0.065],
  };
}

/** Is this bit of the body, as seen from outside, in the way once one sits inside? */
export function hides(c: Cab, x: number, y: number, z: number): boolean {
  if (c.kind === 'moto') return x > 0.3 && y > 0.94;
  if (c.kind === 'bici') return x > 0.3 && y > 0.94;
  if (Math.abs(z) > c.skin + 0.035) return false; // mirrors and their arms
  if (c.kind === 'bus') return x > c.back && x < c.front[0] + 0.12;
  if (c.kind === 'heavy') return x > c.back - 0.2 && x < c.front[0] + 0.16 && y > c.floor - 0.3;
  return x > c.back - (c.behind === 'wall' ? 0.25 : 0) && x < c.front[0] + 0.01;
}
