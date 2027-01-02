import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Atlas, Kit } from '../src/interior/kit';
import { charmOf, CHARMS } from '../src/interior/charms';
import { Felt, Run, Swing } from '../src/interior/sway';

const DT = 1 / 60;
/** Heads where it is told for some seconds; returns where the weight hangs, in the axes of the vehicle: forward, up, right. */
function drive(seconds: number, state: (t: number) => { v: number; heading: number }) {
  const s = new Swing(), f = new Felt(), mean = new THREE.Vector3();
  let n = 0, far = 0;
  for (let t = 0; t < seconds; t += DT) {
    const { v, heading: h } = state(t), c = Math.cos(h), q = Math.sin(h);
    f.update(DT, { vx: c * v, vz: q * v, heading: h });
    s.step(DT, 0.085, f.dv, f.yaw);
    const d = new THREE.Vector3(s.dir.x * c + s.dir.z * q, s.dir.y, -s.dir.x * q + s.dir.z * c);
    far = Math.max(far, Math.abs(d.x), Math.abs(d.z));
    if (t > seconds / 2) { mean.add(d); n++; }
  }
  return { mean: mean.divideScalar(n), far };
}

describe('what hangs from the mirror', () => {
  it('stays still while nothing changes', () => expect(drive(3, () => ({ v: 20, heading: 1 })).far).toBeLessThan(1e-6));
  it('leans as the forces say: forward when braking, outwards in a bend', () => {
    const brake = drive(8, (t) => ({ v: 60 - 5 * t, heading: 0.7 })).mean;
    expect(brake.x / -brake.y).toBeGreaterThan(0.4);
    expect(brake.x / -brake.y).toBeLessThan(0.6); // 5 / 9.81
    // 12 m/s turning right at 0.5 rad/s: 6 m/s² towards the right, so the weight goes left.
    const bend = drive(8, (t) => ({ v: 12, heading: 0.5 * t })).mean;
    expect(bend.z / -bend.y).toBeLessThan(-0.5);
    expect(bend.z / -bend.y).toBeGreaterThan(-0.72);
  });
  it('bounces off the glass in a crash, and comes to rest', () => {
    const s = new Swing(), glass = { n: new THREE.Vector3(0.7, 0.714, 0), d: 0.01 };
    for (let i = 0; i < 900; i++) {
      s.step(DT, 0.085, new THREE.Vector3(i ? 0 : -14, 0, 0), 0, [glass]);
      expect(s.dir.length()).toBeCloseTo(1);
      expect(s.dir.dot(glass.n) * 0.085).toBeLessThan(0.0125);
    }
    expect(s.dir.y).toBeLessThan(-0.99);
  });
});

describe('the drops on a pane', () => {
  const run = (x: number, y: number) => { const r = new Run(); for (let i = 0; i < 60; i++) r.step(DT, x, y); return r.slide; };
  it('run where the sum of the forces sends them, and the small ones hold on longer', () => {
    expect(run(0, -6.6).y).toBeLessThan(0);
    expect(run(0, -6.6).w).toBe(0);
    expect(run(9, -6.6).x).toBeGreaterThan(0.01);
    expect(run(9, -6.6).z).toBeGreaterThan(0);
    expect(run(1, 1).length()).toBe(0);
  });
});

describe('the twenty or so things that hang', () => {
  it('are all used, by some vehicles and not by others, and stay the same for a vehicle', () => {
    const seen = new Set<string>();
    let none = 0;
    for (let i = 0; i < 2000; i++) { const c = charmOf('auto', i / 2000); if (c) seen.add(c.charm.name); else none++; expect(charmOf('auto', i / 2000)?.charm).toBe(c?.charm); }
    expect(seen.size).toBe(CHARMS.length);
    expect(seen.size).toBeGreaterThanOrEqual(20);
    expect(none / 2000).toBeGreaterThan(0.15);
    expect(none / 2000).toBeLessThan(0.4);
    expect(charmOf('ambulancia', 0.1)).toBeNull();
  });
  it('hang below their knot, at the length they say', () => {
    const atlas = { put: () => [0, 0, 1, 1] } as unknown as Atlas;
    for (const c of CHARMS) for (const tone of [0, 0.5, 0.99]) {
      const k = new Kit(atlas), box = new THREE.Box3();
      c.make(k, tone);
      for (const l of (k as unknown as { parts: Map<string, THREE.BufferGeometry[]> }).parts.values()) for (const g of l) { g.computeBoundingBox(); box.union(g.boundingBox!); }
      expect(box.max.y, c.name).toBeLessThan(0.003);
      expect(box.min.y, c.name).toBeLessThan(-c.long);
      expect(box.min.y, c.name).toBeGreaterThan(-0.152);
      expect(Math.max(box.max.x, -box.min.x), c.name).toBeLessThan(0.04);
    }
  });
});
