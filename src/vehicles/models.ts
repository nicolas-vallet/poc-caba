import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { materials } from '../world/materials';
import { SPECS, type VehicleKind } from './specs';

/** All models face +x, stand on y = 0 and are centred on the origin. */

const PAINT: Record<VehicleKind, number[]> = {
  auto: [0xd8d9da, 0x8f9498, 0x1f2326, 0xa32020, 0x27476e, 0xf0f0ee, 0x5f6b62],
  taxi: [0x141414],
  bici: [0xc0392b, 0x2471a3, 0x1e8449, 0x222222],
  moto: [0xb71c1c, 0x1a1a1a, 0x1f4e8c],
  camion: [0xe8e8e4, 0x2e5d8a, 0xb03a2e],
  colectivo: [0xb3261e, 0x1f5aa6, 0x1e7a46],
};
const GLASS = 0x1c2830, RUBBER = 0x17181a, CHROME = 0xb9bdc0, LAMP = 0xfff3cf, TAIL = 0xb01515;

function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const r = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex), n = r.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  r.setAttribute('color', new THREE.BufferAttribute(a, 3));
  r.deleteAttribute('uv');
  return r;
}

const box = (x: number, y: number, z: number, l: number, h: number, w: number, hex: number) =>
  tint(new THREE.BoxGeometry(l, h, w).translate(x, y, z), hex);

/** Side profile [x, y] extruded across the width, with softened edges. */
function profile(pts: [number, number][], width: number, hex: number, bevel = 0.05): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, {
    depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2,
  });
  return tint(g.translate(0, 0, -width / 2 + bevel), hex);
}

function tube(a: [number, number, number], b: [number, number, number], r: number, hex: number): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return tint(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex);
}

interface Wheel { x: number; z: number; r: number; w: number; front: boolean; thin?: boolean }

function wheelGeometry(w: Wheel): THREE.BufferGeometry {
  if (w.thin) {
    const parts = [tint(new THREE.TorusGeometry(w.r - w.w / 2, w.w / 2, 6, 24), RUBBER)];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 6, c = Math.cos(a) * (w.r - 0.04), s = Math.sin(a) * (w.r - 0.04);
      parts.push(tube([-c, -s, 0], [c, s, 0], 0.006 + w.w * 0.05, CHROME));
    }
    return mergeGeometries(parts);
  }
  const tyre = tint(new THREE.CylinderGeometry(w.r, w.r, w.w, 20).rotateX(Math.PI / 2), RUBBER);
  const hub = tint(new THREE.CylinderGeometry(w.r * 0.6, w.r * 0.6, w.w + 0.02, 8).rotateX(Math.PI / 2), CHROME);
  return mergeGeometries([tyre, hub]);
}

function wheels(kind: VehicleKind): Wheel[] {
  const s = SPECS[kind], h = s.wheelbase / 2;
  if (kind === 'bici') return [1, -1].map((d) => ({ x: d * h, z: 0, r: 0.34, w: 0.04, front: d > 0, thin: true }));
  if (kind === 'moto') return [1, -1].map((d) => ({ x: d * h, z: 0, r: 0.31, w: 0.13, front: d > 0, thin: true }));
  const big = kind === 'camion' || kind === 'colectivo';
  const r = big ? 0.5 : 0.32, w = big ? 0.3 : 0.2;
  return [1, -1].flatMap((d) => [1, -1].map((z) => ({ x: d * h, z: z * (s.width / 2 - w / 2 - 0.01), r, w, front: d > 0 })));
}

function body(kind: VehicleKind, paint: number): THREE.BufferGeometry {
  const { length: L, width: W } = SPECS[kind], f = L / 2;
  const p: THREE.BufferGeometry[] = [];
  if (kind === 'auto' || kind === 'taxi') {
    const boot = kind === 'taxi';
    p.push(profile([[-f + .05, .3], [f - .05, .3], [f, .55], [f - .1, .74], [f - 1.15, .92], [-f + (boot ? .9 : .25), .95], [-f + .05, .9], [-f, .6]], W, paint));
    p.push(profile([[f - 1.25, .88], [f - 1.95, 1.4], [-f + (boot ? 1.25 : .75), 1.42], [-f + (boot ? .6 : .2), .92]], W - .14, GLASS, .08));
    const roof = boot ? 0xf2c200 : paint;
    p.push(profile([[f - 1.85, 1.4], [f - 2.05, 1.47], [-f + (boot ? 1.3 : .85), 1.47], [-f + (boot ? 1.15 : .7), 1.4]], W - .2, roof, .03));
    for (const z of [-1, 1]) {
      p.push(box(f - .03, .62, z * (W / 2 - .28), .1, .14, .34, LAMP), box(-f + .03, .74, z * (W / 2 - .25), .1, .16, .3, TAIL));
      p.push(box(f - 1.5, .98, z * (W / 2 + .07), .14, .12, .16, paint));
      p.push(box(-.15, 1.15, z * (W / 2 - .1), .09, .5, .06, roof));
      if (boot) p.push(box(-.1, .72, z * (W / 2), 1.5, .2, .03, 0xf2c200));
    }
    if (boot) p.push(box(-.1, 1.56, 0, .2, .16, .6, 0xfafafa));
  } else if (kind === 'colectivo') {
    p.push(box(0, .85, 0, L, 1.0, W, paint), box(0, 1.42, 0, L + .01, .16, W + .01, 0xf4efe2));
    p.push(box(0, 1.98, 0, L - .06, .98, W - .05, GLASS), box(0, 2.75, 0, L, .6, W, paint), box(0, 3.08, 0, L - .5, .1, W - .4, 0xe6e6e6));
    for (let i = 0; i <= 7; i++) for (const z of [-1, 1]) p.push(box(-f + .1 + (i * (L - .2)) / 7, 1.98, z * (W / 2 - .03), .12, 1, .06, paint));
    for (const z of [-1, 1]) {
      p.push(box(f, .75, z * .9, .06, .22, .36, LAMP), box(-f, .9, z * 1, .06, .4, .22, TAIL));
      p.push(box(f - .1, 2.1, z * (W / 2 + .2), .1, .45, .22, 0x222222));
      p.push(box(0, 2.72, z * (W / 2), L - .4, .07, .03, 0xe8c04a));
    }
    p.push(box(f, 2.72, 0, .05, .36, 1.7, 0x101010), box(f + .03, 2.72, 0, .02, .2, 1.3, 0xffa42e));
    for (const x of [f - .85, -.9]) p.push(box(x, 1.45, W / 2, 1, 2.1, .04, 0x2a3338));
  } else if (kind === 'camion') {
    p.push(box(-.1, .72, 0, L - .3, .22, 1, 0x26282b));
    p.push(profile([[f - 2, .55], [f, .55], [f, 1.45], [f - .25, 2.5], [f - 2, 2.55]], W - .1, paint));
    p.push(box(f - .1, 1.9, 0, .22, .7, W - .35, GLASS), box(f - 1, 1.95, 0, .9, .6, W - .06, GLASS));
    p.push(box(-1.05, 2.05, 0, L - 2.2, 2.4, W, 0xdcdad3), box(f + .02, .75, 0, .1, .3, W - .2, 0x35383b));
    for (const z of [-1, 1]) p.push(box(f + .02, 1.05, z * .9, .08, .2, .34, LAMP), box(-f + .04, .85, z * 1, .06, .16, .3, TAIL));
  } else if (kind === 'moto') {
    p.push(tube([.66, .32, 0], [.42, .95, 0], .04, CHROME), tube([.42, 1, -.34], [.42, 1, .34], .022, 0x222222));
    p.push(profile([[.45, .62], [.35, .92], [-.05, .88], [-.1, .66]], .3, paint), profile([[-.05, .72], [-.05, .84], [-.8, .9], [-.75, .76]], .26, 0x1b1b1b, .03));
    p.push(box(.1, .45, 0, .5, .34, .26, 0x5a5d60), tube([.1, .32, .17], [-.75, .36, .17], .045, CHROME));
    p.push(box(.56, .9, 0, .12, .18, .2, LAMP), box(-.84, .84, 0, .06, .1, .16, TAIL), tube([-.05, .45, 0], [-.675, .31, 0], .035, 0x333333));
  } else {
    const r = .018, h = SPECS.bici.wheelbase / 2;
    p.push(tube([-h, .34, 0], [-.1, .3, 0], r, paint), tube([-.1, .3, 0], [-.22, .82, 0], r, paint), tube([-h, .34, 0], [-.19, .7, 0], r, paint));
    p.push(tube([-.1, .3, 0], [.36, .76, 0], r, paint), tube([-.19, .7, 0], [.34, .8, 0], r, paint), tube([h, .34, 0], [.33, .95, 0], r, CHROME));
    p.push(tube([.35, .97, -.27], [.35, .97, .27], .015, 0x222222), box(-.24, .86, 0, .26, .06, .15, 0x1b1b1b), box(-.1, .3, 0, .16, .16, .1, 0x444444));
  }
  return mergeGeometries(p.map((g) => (g.index ? g.toNonIndexed() : g)));
}

const parkedCache = new Map<string, THREE.BufferGeometry>();

export const paintCount = (kind: VehicleKind) => PAINT[kind].length;

/** One merged mesh: what a parked vehicle costs is a single draw call. */
export function parkedMesh(kind: VehicleKind, paint: number): THREE.Mesh {
  const key = `${kind}${paint}`;
  let g = parkedCache.get(key);
  if (!g) {
    g = mergeGeometries([body(kind, PAINT[kind][paint]), ...wheels(kind).map((w) => wheelGeometry(w).translate(w.x, w.r, w.z))]);
    parkedCache.set(key, g);
  }
  const m = new THREE.Mesh(g, materials.vehicle);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** The driven vehicle: separate wheels that spin and steer. */
export class Rig {
  readonly group = new THREE.Group();
  private tilt = new THREE.Group();
  private wheels: { steer: THREE.Group; spin: THREE.Mesh; w: Wheel }[] = [];
  private angle = 0;
  private lean = 0;

  constructor(private kind: VehicleKind, paint: number) {
    const b = new THREE.Mesh(body(kind, PAINT[kind][paint]), materials.vehicle);
    b.castShadow = b.receiveShadow = true;
    this.tilt.add(b);
    this.group.add(this.tilt);
    for (const w of wheels(kind)) {
      const spin = new THREE.Mesh(wheelGeometry(w), materials.vehicle), steer = new THREE.Group();
      spin.castShadow = true;
      steer.position.set(w.x, w.r, w.z);
      steer.add(spin);
      this.tilt.add(steer);
      this.wheels.push({ steer, spin, w });
    }
  }

  /** Put a rider on a two-wheeler; it leans with the machine. */
  seat(o: THREE.Object3D): void {
    o.position.set(this.kind === 'moto' ? -0.35 : -0.24, this.kind === 'moto' ? 0.02 : 0.03, 0);
    o.rotation.set(0, 0, 0);
    this.tilt.add(o);
  }

  update(speed: number, steer: number, dt: number): void {
    const s = SPECS[this.kind];
    this.angle -= speed * dt;
    const bend = Math.atan((speed * speed * Math.tan(steer)) / s.wheelbase / 9.81);
    const target = s.leans ? bend * 0.9 : -bend * 0.07;
    this.lean += (target - this.lean) * Math.min(1, dt * 7);
    this.tilt.rotation.x = this.lean;
    for (const { steer: g, spin, w } of this.wheels) {
      if (w.front) g.rotation.y = -steer;
      spin.rotation.z = this.angle / w.r;
    }
  }

  dispose(): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material === materials.vehicle && !o.userData.keep) o.geometry.dispose(); });
  }
}
