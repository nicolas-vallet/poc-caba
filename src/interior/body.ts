import * as THREE from 'three';
import { ball, type Kit, pad, type P3, pipe, rod } from './kit';

/** Clothes and skin of whoever sits there. */
export interface Dress { top: number; sleeve: number; bottom: number; skin: number; hair: number }
export const ME: Dress = { top: 0xf1f1ee, sleeve: 0x5b9bd5, bottom: 0x24324e, skin: 0xc99272, hair: 0x1c120c };

const UPPER = 0.29, LOWER = 0.27;

/** A hand closed on a bar of radius r that runs along y, with the palm towards +x and the driver at +z; side 1 is the right hand. */
export function hand(k: Kit, side: -1 | 1, skin: number, r = 0.0165): void {
  const at = (x: number, y: number, z: number): P3 => [x * side, y, z], R = r + 0.0105;
  const soft = (g: THREE.BufferGeometry, hex = skin) => k.add('soft', g, hex, [-0.1, 0]);
  // Back of the hand and heel, outside the rim and towards the driver
  soft(pipe([at(r + 0.03, -0.05, 0.043), at(r + 0.021, -0.022, 0.03), at(r + 0.014, 0.01, 0.018), at(r + 0.01, 0.026, 0.01)], 0.0185, 24, 16));
  soft(ball([0.0155, 0.036, 0.027], ...at(r + 0.014, -0.004, 0.016)));
  soft(ball([0.014, 0.018, 0.016], ...at(r + 0.011, 0.024, 0.01)));
  for (let i = 0; i < 4; i++) {
    const y = 0.031 - i * 0.0178, thick = [0.0079, 0.0083, 0.0079, 0.0068][i], end = [-3.3, -3.55, -3.5, -3.2][i], pts: P3[] = [];
    for (let j = 0; j <= 9; j++) { const a = 0.35 + (end - 0.35) * (j / 9), q = R + (j < 2 ? 0.002 : 0) + 0.0012 * Math.sin(j * 1.05); pts.push(at(Math.cos(a) * q, y - j * 0.0004, Math.sin(a) * q)); }
    soft(pipe(pts, thick, 26, 12));
    const tip = pts[9];
    soft(ball([thick, thick, thick], ...tip));
  }
  // Thumb resting along the rim
  soft(pipe([at(r + 0.02, -0.03, 0.036), at(r + 0.008, -0.004, 0.038), at(r - 0.004, 0.018, 0.0315), at(-0.003, 0.037, 0.0265), at(-0.004, 0.05, 0.025)], 0.0092, 28, 12));
  soft(ball([0.0125, 0.02, 0.012], ...at(r + 0.012, -0.014, 0.034)));
  soft(ball([0.0092, 0.0105, 0.0088], ...at(-0.004, 0.051, 0.025)));
  k.add('plain', ball([0.0058, 0.0078, 0.0024], ...at(-0.0045, 0.0515, 0.0325)), 0xe3b09a, [0.35, 0]);
}
/** Where the wrist is, in the frame of the hand. */
export const WRIST = (side: number, r = 0.0165): THREE.Vector3 => new THREE.Vector3((r + 0.028) * side, -0.052, 0.042);

/** Arm pieces, each along +y from its upper end. */
export const upperArm = (k: Kit, d: Dress): void => {
  k.add('knit', rod([0, -0.03, 0], [0, UPPER * 0.72, 0], 0.062, 0.052, 20), d.sleeve);
  k.add('knit', new THREE.TorusGeometry(0.0515, 0.0035, 8, 24).rotateX(Math.PI / 2).translate(0, UPPER * 0.72, 0), d.top);
  k.add('knit', ball([0.066, 0.06, 0.066], 0, -0.01, 0), d.sleeve);
  k.add('soft', rod([0, UPPER * 0.6, 0], [0, UPPER, 0], 0.045, 0.039, 20), d.skin, [-0.1, 0]);
};
export const foreArm = (k: Kit, d: Dress): void => {
  k.add('soft', ball([0.04, 0.042, 0.04]), d.skin, [-0.1, 0]);
  k.add('soft', rod([0, 0, 0], [0, LOWER * 0.35, 0], 0.039, 0.0415, 20), d.skin, [-0.1, 0]);
  k.add('soft', rod([0, LOWER * 0.35, 0], [0, LOWER + 0.012, 0], 0.0415, 0.0245, 20), d.skin, [-0.1, 0]);
};
export const watch = (k: Kit): void => {
  k.add('rubber', rod([0, LOWER - 0.047, 0], [0, LOWER - 0.027, 0], 0.0305, 0.0295, 24), 0x191a1c);
  k.add('plain', rod([0, LOWER - 0.037, 0.026], [0, LOWER - 0.037, 0.0365], 0.017, 0.016, 24), 0xc9ced2, [0.18, 0.95]);
  k.add('plain', rod([0, LOWER - 0.037, 0.0365], [0, LOWER - 0.037, 0.0372], 0.0138, 0.0138, 24), 0x0b1a30, [0.06, 0]);
};

const Y = new THREE.Vector3(0, 1, 0);
/** Bends an arm from the shoulder so that it ends at the wrist, elbow low and out. */
export function bend(upper: THREE.Object3D, fore: THREE.Object3D, shoulder: THREE.Vector3, wrist: THREE.Vector3, side: number): void {
  const way = wrist.clone().sub(shoulder), d = Math.min(way.length(), UPPER + LOWER - 0.004), dir = way.normalize();
  const c = (UPPER * UPPER + d * d - LOWER * LOWER) / (2 * UPPER * d), s = Math.sqrt(Math.max(0, 1 - c * c)), pole = new THREE.Vector3(-0.15, -1, side * 0.55);
  pole.addScaledVector(dir, -pole.dot(dir)).normalize();
  const arm = dir.clone().multiplyScalar(c).addScaledVector(pole, s), elbow = shoulder.clone().addScaledVector(arm, UPPER), low = wrist.clone().sub(elbow);
  upper.position.copy(shoulder);
  upper.quaternion.setFromUnitVectors(Y, arm);
  fore.position.copy(elbow);
  fore.scale.y = low.length() / LOWER;
  fore.quaternion.setFromUnitVectors(Y, low.normalize());
}

/** Trunk and legs on a seat whose cushion is at (x, y, z); `feet` is the floor, `toes` where the pedals are. */
export function sitting(k: Kit, x: number, y: number, z: number, feet: number, toes: number, d: Dress, head: boolean): void {
  const upright = y - feet > 0.34 ? 1 : 0;
  for (const s of [-1, 1]) {
    const knee: P3 = [x + 0.43, y + 0.13 + (upright ? 0.02 : 0.05), z + s * 0.15], foot: P3 = [Math.min(toes, knee[0] + 0.3), feet + 0.1, z + s * 0.11];
    k.add('fabric', pipe([[x - 0.06, y + 0.07, z + s * 0.085], [x + 0.16, y + 0.1, z + s * 0.11], knee], 0.073, 20, 16), d.bottom);
    k.add('fabric', ball([0.07, 0.066, 0.07], ...knee), d.bottom);
    k.add('fabric', pipe([knee, [(knee[0] + foot[0]) / 2 + 0.02, (knee[1] + foot[1]) / 2 + 0.01, (knee[2] + foot[2]) / 2], foot], 0.053, 18, 14), d.bottom);
    k.add('leather', pad(0.27, 0.085, 0.1, 3).rotateZ(0.25).translate(foot[0] + 0.07, foot[1] - 0.045, foot[2]), 0x2a2b2e);
    k.add('soft', pad(0.285, 0.02, 0.106, 3).rotateZ(0.25).translate(foot[0] + 0.078, foot[1] - 0.085, foot[2]), 0xdedbd2);
  }
  const back = 0.2, up = (h: number, dx = 0): P3 => [x - 0.09 - Math.sin(back) * h + dx, y + Math.cos(back) * h, z];
  const trunk = (h: number, deep: number, tall: number, wide: number, hex: number, dz = 0, dx = 0) => k.add('knit', pad(deep, tall, wide, 2.6).rotateZ(back).translate(up(h, dx)[0], up(h)[1], z + dz), hex);
  trunk(0.12, 0.24, 0.26, 0.33, d.top);
  trunk(0.33, 0.235, 0.42, 0.37, d.top);
  if (d === ME) for (const s of [-0.105, 0, 0.105]) trunk(0.33, 0.239, 0.415, 0.05, d.sleeve, s, 0.002);
  k.add('leather', pad(0.26, 0.035, 0.345, 2.6).rotateZ(back).translate(up(0.045)[0], up(0.045)[1], z), 0x2b1b12);
  k.add('plain', pad(0.012, 0.03, 0.042, 6).translate(up(0.05)[0] + 0.128, up(0.05)[1], z), 0xb9bdc0, [0.25, 0.9]);
  if (!head) return;
  const skin = (g: THREE.BufferGeometry) => k.add('soft', g, d.skin, [-0.1, 0]), h: P3 = [up(0.71)[0] + 0.045, up(0.71)[1], z];
  skin(rod(up(0.5, 0.01), [h[0] - 0.01, h[1] - 0.07, z], 0.055, 0.052, 18));
  skin(ball([0.096, 0.122, 0.078], ...h));
  skin(ball([0.055, 0.048, 0.052], h[0] + 0.04, h[1] - 0.06, z));
  skin(ball([0.02, 0.025, 0.014], h[0] + 0.097, h[1] - 0.012, z));
  for (const s of [-1, 1]) {
    skin(ball([0.02, 0.031, 0.011], h[0] - 0.004, h[1] - 0.005, z + s * 0.079));
    k.add('plain', ball([0.012, 0.008, 0.013], h[0] + 0.078, h[1] + 0.016, z + s * 0.031), 0xf2f0ea, [0.2, 0]);
    k.add('plain', ball([0.006, 0.0062, 0.0062], h[0] + 0.0865, h[1] + 0.016, z + s * 0.031), 0x22140c, [0.1, 0]);
    k.add('carpet', pipe([[h[0] + 0.088, h[1] + 0.034, z + s * 0.014], [h[0] + 0.083, h[1] + 0.038, z + s * 0.032], [h[0] + 0.07, h[1] + 0.033, z + s * 0.05]], 0.0045, 10, 6), d.hair);
  }
  k.add('soft', pad(0.02, 0.009, 0.045, 2.4).translate(h[0] + 0.083, h[1] - 0.05, z), 0x9a5646);
  const cap = new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, 1.75).scale(0.106, 0.128, 0.088).rotateZ(0.42).translate(h[0] - 0.012, h[1] + 0.014, z);
  k.add('carpet', cap, d.hair);
}
