import * as THREE from 'three';
import { EMIT } from '../world/materials';
import type { VehicleSpec } from './specs';

/** One crumpled spot, in the frame of the vehicle (x forward, y up, z right). */
export interface Dent { x: number; y: number; z: number; /** Push direction. */ dx: number; dz: number; depth: number; size: number }

const bump = (x: number, y: number, z: number) => Math.sin(x * 17 + y * 9) * Math.sin(z * 15 - y * 13 + 1.3) * 0.5 + Math.sin(x * 31 - z * 27 + y * 23) * 0.25;

/** 0 … about 1.3: how much a point gives way. */
function weight(d: Dent, x: number, y: number, z: number): number {
  const q = Math.hypot(x - d.x, (y - d.y) * 0.75, z - d.z) / d.size;
  if (q >= 1) return 0;
  const w = (1 - q * q) ** 2;
  return w * (1 + 0.35 * bump(x, y, z));
}

/** Folds the sheet metal of a model: moves points, turns normals, scratches paint, breaks lamps and glass. */
export function crumple(g: THREE.BufferGeometry, dents: readonly Dent[]): void {
  const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, s = g.attributes.aSurf;
  const N = new THREE.Vector3(), e = 0.02;
  for (const d of dents) {
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = weight(d, x, y, z);
      if (w <= 0) continue;
      // u(p) = push · depth · w(p): the normal turns with the slope of w.
      const k = (n.getX(i) * d.dx + n.getZ(i) * d.dz) * d.depth / e;
      N.set(n.getX(i) - (weight(d, x + e, y, z) - w) * k, n.getY(i) - (weight(d, x, y + e, z) - w) * k, n.getZ(i) - (weight(d, x, y, z + e) - w) * k).normalize();
      n.setXYZ(i, N.x, N.y, N.z);
      p.setXYZ(i, x + d.dx * d.depth * w, y - Math.abs(d.depth) * 0.12 * w, z + d.dz * d.depth * w);
      if (w < 0.3) continue;
      const emit = s.getZ(i);
      if (emit === EMIT.headlight || emit === EMIT.tail || emit === EMIT.ownHead || emit === EMIT.ownTail) { s.setXYZ(i, 0.6, 0, 0); c.setXYZ(i, c.getX(i) * 0.3, c.getY(i) * 0.3, c.getZ(i) * 0.3); continue; }
      const rub = Math.min(1, (w - 0.3) * 1.6) * (0.55 + 0.45 * bump(x * 2, y * 3, z * 2));
      if (rub <= 0) continue;
      c.setXYZ(i, c.getX(i) * (1 - rub) + 0.13 * rub, c.getY(i) * (1 - rub) + 0.125 * rub, c.getZ(i) * (1 - rub) + 0.12 * rub);
      s.setX(i, Math.max(s.getX(i), 0.3 + 0.4 * rub));
    }
  }
  p.needsUpdate = n.needsUpdate = c.needsUpdate = s.needsUpdate = true;
}

/**
 * Burns the body around `from` (along the vehicle) over `reach` metres: paint blisters and turns
 * black, then goes, and bare steel is left, rust, ash and soot. `level` is 1 at the end.
 */
export function char(g: THREE.BufferGeometry, from: number, reach: number, level: number, dx = 0): void {
  const p = g.attributes.position, c = g.attributes.color, s = g.attributes.aSurf;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + dx, y = p.getY(i), z = p.getZ(i), n = bump(x * 0.35, y * 0.4, z * 0.35), d = Math.abs(x - from) / reach + n * 0.22 + (y < 0.35 ? 0.12 : 0);
    const k = Math.min(1, Math.max(0, (1.12 - d) * 3));
    if (k <= 0) continue;
    // Rust where it burnt hottest, pale ash on top, soot below
    const bare = Math.min(1, Math.max(0, (level - 0.45) * 2.2 - d * 0.35)), m = bump(x * 0.9 + 3, y * 0.7, z * 0.9 + 1), ash = Math.max(0, m) * bare, rust = Math.max(0, 0.35 - m) * bare;
    const r = 0.018 + 0.17 * rust + 0.2 * ash, h = 0.017 + 0.062 * rust + 0.19 * ash, b = 0.016 + 0.022 * rust + 0.18 * ash;
    c.setXYZ(i, c.getX(i) + (r - c.getX(i)) * k, c.getY(i) + (h - c.getY(i)) * k, c.getZ(i) + (b - c.getZ(i)) * k);
    s.setXYZ(i, s.getX(i) + (0.9 - s.getX(i)) * k, s.getY(i) * (1 - k), k > 0.3 ? 0 : s.getZ(i));
  }
  c.needsUpdate = s.needsUpdate = true;
}

/** How many times more blows a vehicle takes than a real one would: for the pleasure of driving. */
const TOUGH = 3;

/** The state of one vehicle: what it has suffered and what still works. */
export class Damage {
  /** 1 new … 0 wrecked. */
  health = 1;
  bend = 0;
  readonly dents: Dent[] = [];

  mend(): void { this.health = 1; this.bend = 0; this.dents.length = 0; }

  get power(): number { return this.health <= 0 ? 0 : 0.35 + 0.65 * Math.min(1, this.health * 1.25); }

  /**
   * A blow at (x, z) in the frame of the vehicle, pushing towards (dx, dz), that changed its
   * speed by dv. Returns the new dent, if the metal gave way.
   */
  hit(spec: VehicleSpec, x: number, z: number, dx: number, dz: number, dv: number): Dent | null {
    if (dv < 1.3) return null;
    const force = Math.min(1, (dv - 1.3) / 16);
    this.health = Math.max(0, this.health - (force * 0.85 + 0.01) / TOUGH);
    if (x > spec.length * 0.2) this.bend = Math.max(-0.07, Math.min(0.07, this.bend + Math.sign(z || 1) * force * 0.09 / TOUGH));
    // Trucks and buses are stiffer than cars: the same change of speed marks them less deeply, over a wider area.
    const big = spec.length > 6, depth = (0.05 + 0.42 * force) * (spec.leans ? 0.25 : 1), size = (big ? 1.1 : 0.7) + force * 0.75;
    const near = this.dents.find((d) => Math.hypot(d.x - x, d.z - z) < 0.35);
    if (near && near.depth > depth) return null;
    if (this.dents.length > 9) this.dents.shift();
    const dent = { x, y: Math.min(big ? 1 : 0.62, spec.height * 0.45), z, dx, dz, depth, size };
    this.dents.push(dent);
    return dent;
  }
}
