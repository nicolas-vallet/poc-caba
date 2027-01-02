import * as THREE from 'three';
import { ball, face, type Kit, pad, type P3, pipe, place, rod, slab, turned } from './kit';
import type { Needle } from './parts';
import { LIVE, stitches } from './parts';
import { dial, FROM, SWEEP, text } from './prints';

const CHROME: [number, number] = [0.16, 0.95], ALU: [number, number] = [0.3, 0.9];

/** Handlebars with all that hangs on them, turning around the y axis through the origin. */
export function handlebars(k: Kit, moto: boolean): { dials: Needle[]; grips: [-1 | 1, THREE.Matrix4][]; mirrors: [number, THREE.Matrix4][] } {
  const dials: Needle[] = [], grips: [-1 | 1, THREE.Matrix4][] = [], mirrors: [number, THREE.Matrix4][] = [], sides = [-1, 1] as const;
  const y = moto ? 1.0 : 0.99, end = moto ? 0.375 : 0.3, back = moto ? -0.06 : -0.035, r = moto ? 0.0112 : 0.0125;
  const bar = (s: number): P3[] => (moto ? [[0, y + 0.01, 0], [0, y + 0.012, s * 0.07], [-0.005, y + 0.055, s * 0.15], [-0.035, y + 0.06, s * 0.22], [back - 0.02, y + 0.052, s * end]] : [[0, y, 0], [0.004, y + 0.002, s * 0.05], [-0.006, y + 0.012, s * 0.16], [back, y + 0.014, s * end]]);
  for (const s of sides) {
    const pts = bar(s), [gx, gy] = [pts[pts.length - 1][0], pts[pts.length - 1][1]], gz = end - 0.062;
    k.add('plain', pipe(pts, r, 50, 14), moto ? 0xc4c9cd : 0x1a1b1d, moto ? CHROME : [0.3, 0.5]);
    // Grip with its ribs, and the plug at the end
    k.add('rubber', rod([gx + 0.004, gy + 0.001, s * (gz - 0.064)], [gx, gy, s * (end + 0.003)], moto ? 0.0165 : 0.0152, undefined, 24), 0x17181a);
    for (let i = 0; i < 18; i++) k.add('rubber', new THREE.TorusGeometry(moto ? 0.0165 : 0.0152, 0.0012, 6, 24).translate(gx + 0.002, gy, s * (gz - 0.058 + i * 0.0068)), 0x1d1e20);
    k.add('plain', rod([gx, gy, s * (end + 0.003)], [gx, gy, s * (end + (moto ? 0.03 : 0.008))], moto ? 0.016 : 0.0155, moto ? 0.013 : 0.0155, 24), 0xb4babe, ALU);
    // Lever, its clamp, its cable
    const lx = gx + 0.03;
    k.add('plain', rod([gx + 0.006, gy, s * (gz - 0.078)], [gx + 0.006, gy, s * (gz - 0.098)], 0.0185, undefined, 24), 0x1b1d1f, [0.4, 0.3]);
    k.add('plain', pipe([[lx - 0.004, gy - 0.006, s * (gz - 0.09)], [lx + 0.03, gy - 0.014, s * (gz - 0.06)], [lx + 0.034, gy - 0.016, s * (gz + 0.01)], [lx + 0.026, gy - 0.014, s * (gz + 0.072)]], 0.0055, 30, 10), 0xc4c9cd, ALU);
    k.add('plain', ball([0.0085, 0.0085, 0.0085], lx + 0.026, gy - 0.014, s * (gz + 0.074)), 0xc4c9cd, ALU);
    k.add('rubber', pipe([[lx, gy - 0.004, s * (gz - 0.1)], [lx + 0.04, gy + 0.004, s * (gz - 0.15)], [lx + 0.055, gy - 0.03, s * 0.06], [0.04, gy - 0.2, s * 0.03], [0.05, gy - 0.4, s * 0.02]], 0.0032, 50, 8), s > 0 || !moto ? 0x0f1011 : 0x1f2022);
    // The hand closes on it with the palm above and behind
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(-0.5, 0.866, 0).multiplyScalar(s), new THREE.Vector3(0, 0, -s), new THREE.Vector3(-0.866, -0.5, 0)).setPosition(gx + 0.001, gy, s * (gz - 0.008));
    grips.push([s, m]);
    if (!moto) continue;
    // Switches, mirror, indicator
    k.add('soft', slab(0.036, 0.034, 0.034, 0.007, gx, gy, s * (gz - 0.118)), 0x1a1c1e);
    k.add('plain', slab(0.006, 0.009, 0.016, 0.002, gx - 0.02, gy + 0.007, s * (gz - 0.118)), s > 0 ? 0xc22a1c : 0xd8a21a, [0.35, 0]);
    k.add('plain', slab(0.006, 0.007, 0.013, 0.002, gx - 0.02, gy - 0.008, s * (gz - 0.118)), 0x3a3d40, [0.35, 0]);
    k.add('plain', pipe([[gx + 0.012, gy + 0.01, s * (gz - 0.1)], [gx + 0.02, gy + 0.08, s * (gz - 0.08)], [-0.085, 1.235, s * 0.315]], 0.0052, 24, 10), 0x141517, [0.35, 0.3]);
    k.add('soft', pad(0.03, 0.084, 0.13, 3).translate(-0.06, 1.245, s * 0.33), 0x16181a);
    mirrors.push([s, face(-0.0765, 1.245, s * 0.33, 0, 0)]);
    k.add('plain', rod([0.03, y - 0.05, s * 0.05], [0.03, y - 0.05, s * 0.15], 0.006), 0x141517, [0.4, 0.3]);
    k.add('plain', pad(0.045, 0.045, 0.06, 2.6).translate(0.03, y - 0.05, s * 0.17), 0xe07a18, [0.15, 0]);
    // Brake fluid on the right
    if (s > 0) { k.add('soft', slab(0.04, 0.03, 0.05, 0.005, gx + 0.014, gy + 0.03, gz - 0.085), 0x202326); k.add('plain', slab(0.041, 0.005, 0.051, 0.002, gx + 0.014, gy + 0.047, gz - 0.085), 0x111214, [0.4, 0]); }
  }
  if (moto) {
    // Top yoke, two dials in a pod, keys, and the lamp in front
    k.add('plain', pad(0.11, 0.022, 0.21, 5).translate(0.015, y - 0.02, 0), 0x8d9397, ALU);
    for (const s of sides) { k.add('plain', rod([0.02, y - 0.04, s * 0.075], [0.02, y + 0.002, s * 0.075], 0.021, undefined, 28), 0xc4c9cd, CHROME); k.add('plain', rod([0.02, y + 0.002, s * 0.075], [0.02, y + 0.006, s * 0.075], 0.012, undefined, 6), 0x2c2f32, [0.35, 0.8]); k.add('plain', slab(0.035, 0.035, 0.026, 0.006, 0, y + 0.012, s * 0.035), 0x9aa0a4, ALU); }
    const m = face(0.085, y + 0.085, 0, 0.78);
    k.at(m, () => {
      k.add('soft', pad(0.045, 0.125, 0.25, 4).rotateY(Math.PI / 2).translate(0, 0, -0.024), 0x17191b);
      for (const [x, what] of [[-0.058, 'speed'], [0.058, 'revs']] as const) {
        const R = 0.049, max = what === 'speed' ? 180 : 11;
        k.print(R * 2, R * 2, x, 0.004, 0.0035, dial(what === 'speed' ? { max, step: 20, minor: 2, title: 'km/h' } : { max, step: 1, minor: 2, red: 9, title: 'r/min x1000' }), 0.85, 4200);
        k.add('plain', turned([[R, 0.002], [R * 1.01, 0.011], [R * 1.07, 0.011], [R * 1.1, -0.008]], 56).translate(x, 0.004, 0), 0xc4c9cd, CHROME);
        k.add('plain', turned([[0, 0.0105], [R * 0.13, 0.01], [R * 0.14, 0.004]], 24).translate(x, 0.004, 0), 0x101113);
        dials.push({ at: m.clone().multiply(place(x, 0.004, 0.0075)), dial: { x, y: 0, r: R, from: FROM, sweep: SWEEP, max, what } });
      }
      k.screen(0.045, 0.015, 0, -0.045, 0.0008, LIVE.trip);
    });
    k.at(face(0.0, y + 0.0, 0, 1.3), () => {
      k.add('plain', turned([[0.02, -0.01], [0.02, 0.006], [0.012, 0.009], [0, 0.009]], 30), 0x24272a, [0.35, 0.4]);
      k.print(0.03, 0.006, 0, 0.0135, 0.0075, text('ON  OFF', '#dfe5ea', 0.9, 700), 0, 4200);
      k.add('plain', slab(0.0045, 0.02, 0.026, 0.002, 0, 0, 0.02), 0x0f1012, [0.4, 0]);
      k.add('leather', slab(0.02, 0.05, 0.003, 0.003, 0.002, -0.04, 0.022), 0x6aa6dd);
    });
    k.add('plain', new THREE.SphereGeometry(0.095, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(Math.PI / 2).scale(1.1, 1, 1).translate(0.16, y - 0.05, 0), 0x16181a, [0.12, 0]);
    k.add('plain', new THREE.TorusGeometry(0.095, 0.006, 10, 50).rotateY(Math.PI / 2).translate(0.165, y - 0.05, 0), 0xc4c9cd, CHROME);
  } else {
    // Stem, bell, lamp, and the telephone that shows the way
    k.add('plain', pad(0.1, 0.03, 0.035, 4).rotateZ(0.05).translate(-0.02, y, 0), 0x1b1d1f, [0.35, 0.3]);
    k.add('plain', rod([-0.045, y - 0.03, 0], [-0.045, y + 0.022, 0], 0.0175, undefined, 24), 0x1b1d1f, [0.35, 0.3]);
    k.add('plain', rod([0, y, -0.03], [0, y, 0.03], 0.018, undefined, 24), 0x26292c, [0.35, 0.3]);
    k.add('plain', new THREE.SphereGeometry(0.027, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1).translate(-0.002, y + 0.026, -0.135), 0xcdd2d6, CHROME);
    k.add('plain', rod([-0.002, y + 0.008, -0.135], [-0.002, y + 0.027, -0.135], 0.014, undefined, 20), 0x1a1b1d, [0.5, 0]);
    k.add('plain', rod([-0.03, y + 0.02, -0.12], [-0.045, y + 0.022, -0.108], 0.004), 0xcdd2d6, CHROME);
    k.at(face(-0.005, y + 0.06, 0.0, 0.85), () => {
      k.add('plain', slab(0.146, 0.074, 0.0085, 0.008), 0x0a0a0b, [0.14, 0]);
      k.screen(0.137, 0.0665, 0, 0, 0.0046, [0.02, 1 - 365 / 512, 0.605, 1 - 42 / 512]);
      k.add('rubber', slab(0.05, 0.05, 0.016, 0.006, 0, 0, -0.012), 0x17181a);
      for (const a of [-1, 1]) for (const b of [-1, 1]) k.add('rubber', pipe([[0, 0, -0.008], [a * 0.06, b * 0.032, -0.004], [a * 0.071, b * 0.0355, 0.005]], 0.0028, 14, 8), 0xc8321f);
    });
    k.add('soft', pad(0.06, 0.04, 0.045, 3).translate(0.05, y + 0.03, 0.075), 0x17191b);
    k.add('leather', pipe([[-0.0, y + 0.006, 0.05], [-0.006, y + 0.014, 0.1]], 0.0165, 12, 14), 0x6b3d20);
    stitches(k, [[-0.0, y + 0.0235, 0.055], [-0.006, y + 0.031, 0.098]], 0xe0b98c);
  }
  return { dials, grips, mirrors };
}
