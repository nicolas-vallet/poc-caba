import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Which garment a part belongs to; the walking shader turns it into a colour. */
export enum Part { Top, Bottom, Skin, Hair, Shoe }
export const HIP = 0.9, KNEE = 0.48, SHOULDER = 1.42, ELBOW = 1.13;

/** Sides of the turned trunk. */
export const SEGMENTS = 24;

type P = [number, number, number];

/** Lower for the crowd than for the player. */
let fine = true;

/** Rounded limb between two points, with a radius at each end; `deep` flattens it front to back. */
function limb(a: P, b: P, r0: number, r1: number, deep = 1): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length();
  const pts: THREE.Vector2[] = [], caps = fine ? 4 : 2;
  for (let i = 0; i <= caps; i++) { const t = (-Math.PI / 2) + (i / caps) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(t) * r0), Math.sin(t) * r0)); }
  for (let i = 0; i <= caps; i++) { const t = (i / caps) * (Math.PI / 2); pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(t) * r1), l + Math.sin(t) * r1)); }
  const g = new THREE.LatheGeometry(pts, fine ? 12 : 7).scale(deep, 1, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(A.x, A.y, A.z);
}
const ball = (c: P, r: P) => new THREE.SphereGeometry(1, fine ? 18 : 9, fine ? 14 : 7).scale(...r).translate(...c);

export interface Piece { geo: THREE.BufferGeometry; part: Part; /** 0 trunk, 1 leg, 2 arm */ limb: 0 | 1 | 2; side: -1 | 1 }

/** A person of 1.72 m facing +x, feet at y = 0. */
export function bodyPieces(long: boolean, skirt: boolean): Piece[] {
  const res: Piece[] = [];
  const add = (geo: THREE.BufferGeometry, part: Part, limb_: 0 | 1 | 2 = 0, side: -1 | 1 = 1) => res.push({ geo, part, limb: limb_, side });
  // Trunk, turned like a vase and flattened
  const turned = (t: number[][], deep: number) => new THREE.LatheGeometry(t.map(([r, y]) => new THREE.Vector2(r, y)), fine ? SEGMENTS : 14).scale(deep, 1, 1);
  const waist = skirt ? 0.13 : 0.15;
  add(turned([[0.001, 0.93], [0.172, 0.93], [0.17, 0.99], [waist, 1.1], [0.158, 1.22], [0.17, 1.32], [0.168, 1.39], [0.135, 1.445], [0.07, 1.485], [0.001, 1.49]], 0.68), Part.Top);
  add(turned([[0.001, 0.82], [0.09, 0.825], [0.15, 0.86], [0.166, 0.93], [0.15, 0.99]], 0.72), Part.Bottom);
  if (skirt) add(turned([[0.001, 0.57], [0.215, 0.56], [0.19, 0.8], [0.168, 0.94]], 0.8), Part.Bottom);
  add(limb([0, 1.46, 0], [0.012, 1.55, 0], 0.056, 0.05), Part.Skin);
  add(ball([0.022, 1.625, 0], [0.088, 0.112, 0.076]), Part.Skin);
  add(ball([0.055, 1.575, 0], [0.05, 0.045, 0.045]), Part.Skin);
  add(ball([0.112, 1.612, 0], [0.018, 0.022, 0.013]), Part.Skin);
  for (const s of [-1, 1] as const) add(ball([0.015, 1.615, s * 0.077], [0.02, 0.03, 0.01]), Part.Skin);
  const hair = new THREE.SphereGeometry(1, fine ? 64 : 11, fine ? 30 : 7, 0, Math.PI * 2, 0, 1.9);
  const at = hair.attributes.position;
  for (let i = 0; i < at.count; i++) {
    // Locks that run down from the crown, with an uneven edge
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), a = Math.atan2(z, x), down = 1 - y;
    const k = 1 + (0.035 * Math.sin(a * 11 + y * 3) + 0.022 * Math.sin(a * 27 - y * 5)) * Math.min(1, down * 2) + 0.02;
    at.setXYZ(i, x * k, y * k - 0.07 * Math.max(0, down - 0.8) * Math.sin(a * 9), z * k);
  }
  hair.scale(0.1, 0.118, 0.087).rotateZ(0.5).translate(0.008, 1.645, 0);
  hair.computeVertexNormals();
  if (fine) for (const s of [-1, 1]) {
    add(ball([0.096, 1.64, s * 0.03], [0.012, 0.008, 0.013]), Part.Top);
    add(ball([0.105, 1.64, s * 0.029], [0.0055, 0.006, 0.006]), Part.Hair);
    add(limb([0.104, 1.658, s * 0.016], [0.096, 1.66, s * 0.044], 0.005, 0.004), Part.Hair);
  }
  if (fine) add(limb([0.098, 1.575, -0.02], [0.098, 1.575, 0.02], 0.005, 0.005), Part.Bottom);
  add(hair, Part.Hair);
  if (long) add(limb([-0.05, 1.64, 0], [-0.075, 1.42, 0], 0.08, 0.05, 0.7), Part.Hair);
  for (const s of [-1, 1] as const) {
    add(limb([0, HIP, s * 0.085], [0.005, KNEE, s * 0.09], 0.088, 0.058), skirt ? Part.Skin : Part.Bottom, 1, s);
    add(limb([0.005, KNEE - 0.005, s * 0.09], [-0.01, 0.09, s * 0.09], 0.057, 0.04), skirt ? Part.Skin : Part.Bottom, 1, s);
    add(ball([0.04, 0.045, s * 0.09], [0.125, 0.047, 0.045]), Part.Shoe, 1, s);
    add(limb([0, SHOULDER - 0.045, s * 0.165], [0, 1.2, s * 0.205], 0.056, 0.046), Part.Top, 2, s);
    add(limb([0, 1.22, s * 0.204], [0, ELBOW, s * 0.218], 0.04, 0.037), Part.Skin, 2, s);
    add(limb([0, ELBOW, s * 0.218], [0.01, 0.9, s * 0.228], 0.037, 0.027), Part.Skin, 2, s);
    add(ball([0.015, 0.845, s * 0.228], [0.032, 0.055, 0.018]), Part.Skin, 2, s);
  }
  return res;
}

/** The whole figure in one geometry, with what the walking shader needs at each vertex. */
export function crowdGeometry(long: boolean, skirt: boolean): THREE.BufferGeometry {
  fine = false;
  const g = mergeGeometries(bodyPieces(long, skirt).map(({ geo, part, limb: l, side }) => {
    const r = geo.index ? geo.toNonIndexed() : geo, n = r.attributes.position.count;
    const joint = new Float32Array(n * 4), id = new Float32Array(n).fill(part);
    for (let i = 0; i < n; i++) joint.set([l === 1 ? HIP : SHOULDER, l === 1 ? KNEE : ELBOW, l === 2 ? -side : side, l], i * 4);
    r.setAttribute('aJoint', new THREE.BufferAttribute(joint, 4));
    r.setAttribute('aPart', new THREE.BufferAttribute(id, 1));
    r.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    r.deleteAttribute('uv');
    return r;
  }));
  fine = true;
  return g;
}
