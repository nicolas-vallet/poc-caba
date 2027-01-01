import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EMIT, materials } from '../world/materials';
import { SPECS, type VehicleKind } from './specs';

/** All models face +x, stand on y = 0 and are centred on the origin. */

const PAINT: Record<VehicleKind, number[]> = {
  auto: [0xb9bcbe, 0x5d6367, 0x0c0e10, 0x7a0f12, 0x14305a, 0xe4e5e2, 0x3d4a42, 0x8c8678],
  taxi: [0x07080a],
  bici: [0xa02318, 0x14508a, 0x166a35, 0x151515],
  moto: [0x8f1012, 0x0d0d0f, 0x123a70],
  camion: [0xd9d9d4, 0x1c466e, 0x8e241c],
  colectivo: [0x9a1611, 0x123f86, 0x0f5c33, 0xc8a21c],
};
const GLASS = 0x0a0d10, RUBBER = 0x0c0c0d, CHROME = 0xb9bdc0, LAMP = 0xe9ecec, TAIL = 0x6d0808, BLACK = 0x101113;

type Surf = [roughness: number, metalness: number, emit: number];
const LACQUER: Surf = [0.38, 0.25, 0], SHINY: Surf = [0.05, 0.1, 0], PLASTIC: Surf = [0.6, 0, 0], STEEL: Surf = [0.28, 0.9, 0], TYRE: Surf = [0.88, 0, 0];

/** Gives a geometry one colour and one finish. */
export function finish(g: THREE.BufferGeometry, hex: number, surf: Surf = PLASTIC): THREE.BufferGeometry {
  const r = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex), n = r.attributes.position.count;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c.toArray(a, i * 3); b.set(surf, i * 3); }
  r.setAttribute('color', new THREE.BufferAttribute(a, 3));
  r.setAttribute('aSurf', new THREE.BufferAttribute(b, 3));
  r.deleteAttribute('uv');
  return r;
}

/** While true, shapes are built with few faces, for vehicles seen from afar. */
let coarse = false;
const sides = (n: number) => (coarse ? Math.max(5, Math.round(n / 2.6)) : n);

const box = (x: number, y: number, z: number, l: number, h: number, w: number, hex: number, surf?: Surf) =>
  finish(new THREE.BoxGeometry(l, h, w).translate(x, y, z), hex, surf);
const round = (x: number, y: number, z: number, l: number, h: number, w: number, r: number, hex: number, surf?: Surf) =>
  finish((coarse ? new THREE.BoxGeometry(l, h, w) : new RoundedBoxGeometry(l, h, w, 3, r)).translate(x, y, z), hex, surf);

function tube(a: [number, number, number], b: [number, number, number], r: number, hex: number, surf?: Surf, r2 = r): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), sides(8));
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return finish(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), hex, surf);
}

type Line = [number, number][];
/** Smooth reading of a broken line [x, value]. */
function read(line: Line, x: number): number {
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++)
    if (x <= line[i][0]) {
      const t = (x - line[i - 1][0]) / (line[i][0] - line[i - 1][0]);
      return line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t;
    }
  return line[line.length - 1][1];
}

/** Skin stretched over rounded cross-sections: the way a car body is drawn. */
function loft(top: Line, bottom: Line, half: Line, power: number, taper: number, hex: number, surf: Surf): THREE.BufferGeometry {
  const xs = new Set<number>(), x0 = top[0][0], x1 = top[top.length - 1][0], N = sides(34), M = sides(28);
  for (let i = 0; i <= N; i++) xs.add(x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos((Math.PI * i) / N)));
  const list = [...xs].sort((a, b) => a - b), soft = (l: Line, x: number) => (read(l, x - 0.07) + 2 * read(l, x) + read(l, x + 0.07)) / 4;
  const pos: number[] = [], idx: number[] = [];
  list.forEach((x, i) => {
    const t = soft(top, x), b = soft(bottom, x), w = soft(half, x), h = Math.max(0.01, t - b);
    for (let k = 0; k < M; k++) {
      const a = ((k + 0.5) / M) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const y = Math.sign(s) * Math.abs(s) ** (2 / power) * 0.5 + 0.5;
      pos.push(x, b + y * h, Math.sign(c) * Math.abs(c) ** (2 / power) * w * (1 - taper * y));
      if (i) { const p = (i - 1) * M + k, q = (i - 1) * M + ((k + 1) % M); idx.push(p, p + M, q, q, p + M, q + M); }
    }
  });
  for (const end of [0, list.length - 1]) {
    const c = pos.length / 3;
    let y = 0;
    for (let k = 0; k < M; k++) y += pos[(end * M + k) * 3 + 1] / M;
    pos.push(list[end], y, 0);
    for (let k = 0; k < M; k++) { const p = end * M + k, q = end * M + ((k + 1) % M); if (end) idx.push(c, q, p); else idx.push(c, p, q); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return finish(g, hex, surf);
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
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

function wheels(kind: VehicleKind): Wheel[] {
  const s = SPECS[kind], h = s.wheelbase / 2;
  if (kind === 'bici') return [1, -1].map((d) => ({ x: d * h, z: 0, r: 0.34, w: 0.04, front: d > 0, thin: true }));
  if (kind === 'moto') return [1, -1].map((d) => ({ x: d * h, z: 0, r: 0.31, w: 0.13, front: d > 0, thin: true }));
  const big = kind === 'camion' || kind === 'colectivo';
  const r = big ? 0.5 : 0.32, w = big ? 0.3 : 0.21;
  return [1, -1].flatMap((d) => [1, -1].map((z) => ({ x: d * h, z: z * (s.width / 2 - w / 2 - 0.005), r, w, front: d > 0 })));
}

/** `lit` turns the lights on: parked vehicles keep theirs off. */
function body(kind: VehicleKind, paint: number, lit: boolean): THREE.BufferGeometry {
  const { length: L, width: W, wheelbase } = SPECS[kind], f = L / 2, w = W / 2;
  const HEAD: Surf = [0.1, 0.2, lit ? EMIT.headlight : 0], REAR: Surf = [0.25, 0, lit ? EMIT.tail : 0], LED: Surf = [0.4, 0, lit ? EMIT.ledSign : 0];
  const p: THREE.BufferGeometry[] = [];
  const arches = (r: number, y: number) => {
    for (const x of [-wheelbase / 2, wheelbase / 2]) for (const z of [-1, 1])
      p.push(finish(new THREE.CylinderGeometry(r, r, 0.3, 24).rotateX(Math.PI / 2).translate(x, y, z * (w - 0.145)), 0x050506, TYRE));
  };
  if (kind === 'auto' || kind === 'taxi') {
    const boot = kind === 'taxi';
    p.push(loft(
      boot ? [[-f, .66], [-f + .1, .93], [-f + .75, .99], [f - 1.35, .95], [f - .45, .83], [f - .1, .7], [f, .5]]
        : [[-f, .6], [-f + .08, .88], [-f + .4, .97], [f - 1.25, .95], [f - .4, .83], [f - .1, .7], [f, .5]],
      [[-f, .42], [-f + .2, .25], [f - .25, .22], [f, .36]], [[-f, w - .2], [-f + .25, w - .05], [-f + .9, w], [f - 1, w], [f - .25, w - .08], [f, w - .26]], 4.2, .07, paint, LACQUER));
    const a = -f + (boot ? .62 : .12), b = f - 1.12, ra = -f + (boot ? 1.3 : .62), rb = f - 1.95, H = 1.47;
    p.push(loft([[a, .95], [ra, H - .045], [(ra + rb) / 2, H - .01], [rb, H - .05], [b, .93]], [[a, .82], [b, .82]], [[a, w - .14], [b, w - .12]], 5, .2, GLASS, SHINY));
    const roof = boot ? 0xe0a800 : paint;
    p.push(loft([[ra - .1, H - .07], [ra + .1, H - .015], [(ra + rb) / 2, H + .018], [rb - .05, H - .02], [rb + .12, H - .075]], [[ra - .1, H - .12], [rb + .12, H - .12]], [[ra - .1, w * .77], [rb + .12, w * .77]], 5, .05, roof, LACQUER));
    for (const z of [-1, 1]) {
      const lo = (w - .1) * z, hi = w * .8 * z;
      p.push(tube([b - .02, .93, lo], [rb + .08, H - .07, hi], .035, roof, LACQUER), tube([a + .04, .95, lo], [ra - .05, H - .07, hi], .05, roof, LACQUER));
      p.push(tube([(ra + rb) / 2 + .1, .93, lo * 1.01], [(ra + rb) / 2 + .02, H - .06, hi], .035, BLACK, PLASTIC));
      p.push(tube([a + .1, .955, (w - .075) * z], [b - .1, .945, (w - .075) * z], .012, CHROME, STEEL));
      p.push(round(f - .16, .68, z * (w - .33), .3, .15, .4, .06, LAMP, HEAD), round(-f + .09, .78, z * (w - .26), .16, .2, .34, .05, TAIL, REAR));
      p.push(round(b - .18, 1.0, z * (w + .07), .13, .13, .2, .05, paint, LACQUER));
      for (const d of [.1, -.85]) p.push(box((ra + rb) / 2 + d, .83, z * (w - .012), .16, .028, .03, CHROME, STEEL));
      for (const d of [.56, -.36, -1.14]) p.push(box((ra + rb) / 2 + d, .62, z * (w - .008), .008, .5, .012, 0x050505, TYRE));
      p.push(box(0, .25, z * (w - .04), wheelbase - .7, .09, .06, BLACK));
      if (boot) p.push(box(-.1, .72, z * (w - .002), 1.7, .2, .012, 0xe0a800, LACQUER));
    }
    p.push(round(f - .06, .5, 0, .12, .16, W - .75, .03, BLACK), box(f - .02, .38, 0, .05, .08, W - .7, BLACK), box(f + .005, .56, 0, .01, .11, .4, 0xe8e8e8));
    p.push(box(-f + .01, .55, 0, .03, .11, .4, 0xe8e8e8), round(-f + .05, .38, 0, .12, .16, W - .45, .04, BLACK), tube([b - .14, .985, -.5], [b - .5, 1.05, -.05], .008, BLACK));
    if (boot) p.push(round(-.1, 1.56, 0, .2, .15, .62, .03, 0xf3f3f3, LED));
    arches(.375, .33);
  } else if (kind === 'colectivo') {
    p.push(round(0, .92, 0, L, 1.1, W, .09, paint, LACQUER), box(0, 1.44, 0, L - .03, .1, W + .012, 0xe8e0cc, LACQUER));
    p.push(round(0, 1.98, 0, L - .05, 1.15, W - .05, .08, GLASS, SHINY), round(0, 2.78, 0, L, .6, W, .14, paint, LACQUER));
    p.push(round(-.4, 3.1, 0, 2.6, .22, 1.5, .08, 0xcfd2d2), round(2.6, 3.08, 0, 1.2, .16, 1.1, .06, 0xcfd2d2));
    for (let i = 0; i <= 8; i++) for (const z of [-1, 1]) p.push(box(-f + .1 + (i * (L - .2)) / 8, 1.98, z * (w - .018), .09, 1.05, .04, i % 8 ? BLACK : paint, LACQUER));
    for (const z of [-1, 1]) {
      p.push(round(f - .02, .78, z * .92, .1, .2, .42, .05, LAMP, HEAD), round(-f + .02, .95, z * 1.02, .08, .42, .2, .03, TAIL, REAR));
      p.push(round(f + .12, 2.12, z * (w + .16), .1, .46, .22, .04, BLACK), tube([f - .1, 2.5, z * (w - .1)], [f + .12, 2.3, z * (w + .14)], .018, BLACK));
      p.push(box(0, 2.56, z * (w + .003), L - .4, .035, .012, 0xd9b44a, LACQUER), box(0, .46, z * (w - .01), L - .5, .1, .04, 0xd9b44a, LACQUER));
      for (let i = 0; i < 4; i++) p.push(tube([-3 + i * 1.9, 2.35, z * .55], [-2.9 + i * 1.9, 2.35, z * .55], .02, CHROME));
    }
    p.push(box(f + .004, 2.76, 0, .02, .34, 1.75, 0x050505, SHINY), box(f + .016, 2.76, .1, .01, .19, 1.1, 0x3a1d04, LED), box(f + .016, 2.76, -.68, .01, .22, .26, 0x3a1d04, LED));
    p.push(box(f + .01, .45, 0, .08, .24, W - .3, BLACK), box(f + .03, .62, 0, .01, .12, .42, 0xe8e8e8), box(f + .015, 1.98, 0, .02, 1, .05, BLACK));
    for (const x of [f - .9, -.9]) {
      p.push(box(x, 1.45, w + .002, 1.1, 2.15, .012, BLACK), box(x - .27, 1.5, w + .012, .44, 1.85, .012, GLASS, SHINY), box(x + .27, 1.5, w + .012, .44, 1.85, .012, GLASS, SHINY));
    }
    arches(.58, .5);
  } else if (kind === 'camion') {
    p.push(box(-.1, .74, 0, L - .3, .2, 1, 0x1a1b1d), round(f - 1, 1.5, 0, 2, 2, W - .1, .14, paint, LACQUER));
    p.push(round(f - .07, 1.95, 0, .2, .78, W - .32, .06, GLASS, SHINY), round(f - .85, 1.98, 0, .9, .66, W - .07, .05, GLASS, SHINY));
    p.push(round(-1.05, 2.08, 0, L - 2.15, 2.45, W, .05, 0xd7d6d0, [.5, .1, 0]), round(f, .78, 0, .16, .34, W - .12, .05, BLACK));
    for (let i = 0; i < 12; i++) for (const z of [-1, 1]) p.push(box(-f + .3 + i * .5, 2.08, z * (w + .004), .035, 2.3, .02, 0xbdbcb6, [.5, .1, 0]));
    p.push(box(f + .01, 1.32, 0, .03, .28, 1.3, BLACK), box(-f + .01, 2.05, 0, .03, 2.2, .03, 0x8a8a86), round(f - .7, 2.62, 0, 1.1, .22, W - .5, .1, paint, LACQUER));
    for (const z of [-1, 1]) {
      p.push(round(f + .02, 1.04, z * .92, .1, .2, .36, .04, LAMP, HEAD), box(-f + .02, .82, z * 1, .06, .14, .34, TAIL, REAR));
      p.push(round(f + .06, 1.95, z * (w + .1), .1, .5, .2, .03, BLACK), box(-.6, .62, z * (w - .06), 2.2, .28, .05, 0x9fa3a5, STEEL));
    }
    arches(.56, .5);
  } else if (kind === 'moto') {
    for (const z of [-.07, .07]) p.push(tube([.675, .31, z], [.44, .92, z], .024, CHROME, STEEL));
    p.push(tube([.42, 1, -.36], [.4, 1.02, 0], .016, BLACK), tube([.42, 1, .36], [.4, 1.02, 0], .016, BLACK), tube([.42, 1, -.38], [.42, 1, -.26], .024, RUBBER), tube([.42, 1, .38], [.42, 1, .26], .024, RUBBER));
    p.push(loft([[-.12, .76], [.05, .93], [.3, .94], [.46, .76]], [[-.12, .68], [.46, .68]], [[-.12, .07], [.15, .16], [.46, .08]], 2.6, .2, paint, LACQUER));
    p.push(loft([[-.8, .9], [-.5, .84], [-.1, .8]], [[-.8, .8], [-.1, .7]], [[-.8, .09], [-.4, .15], [-.1, .1]], 3, 0, 0x121213, PLASTIC));
    p.push(loft([[-.86, .8], [-.4, .72]], [[-.86, .72], [-.4, .62]], [[-.86, .05], [-.4, .11]], 3, 0, paint, LACQUER));
    p.push(round(.1, .47, 0, .42, .3, .26, .06, 0x55585b, STEEL), tube([.08, .5, 0], [.2, .7, 0], .1, 0x7d8184, STEEL));
    p.push(tube([.1, .3, .16], [-.35, .3, .17], .03, CHROME, STEEL), tube([-.35, .3, .17], [-.85, .42, .17], .05, CHROME, STEEL));
    p.push(finish(new THREE.SphereGeometry(.1, 16, 12).scale(.7, 1, 1).translate(.55, .88, 0), LAMP, HEAD), box(-.87, .84, 0, .05, .07, .15, TAIL, REAR), tube([-.05, .42, .09], [-.675, .31, .09], .028, 0x2c2e30, STEEL));
    for (const z of [-1, 1]) p.push(tube([.4, 1.02, z * .25], [.36, 1.2, z * .31], .007, BLACK), round(.35, 1.22, z * .33, .02, .07, .12, .01, BLACK), tube([-.05, .33, z * .1], [-.05, .33, z * .27], .018, BLACK));
    p.push(finish(new THREE.TorusGeometry(.35, .035, 6, 16, 1.9).scale(1, 1, 2).rotateZ(.6).translate(.675, .31, 0), paint, LACQUER));
  } else {
    const r = .017, h = SPECS.bici.wheelbase / 2, P: Surf = [.35, .3, 0];
    for (const z of [-.035, .035]) p.push(tube([-h, .34, z * 1.6], [-.1, .3, z], r * .6, paint, P), tube([-h, .34, z * 1.6], [-.19, .7, z * .4], r * .6, paint, P), tube([h, .34, z * 1.3], [.37, .74, z], r * .7, paint, P));
    p.push(tube([-.1, .3, 0], [-.22, .84, 0], r, paint, P), tube([-.1, .3, 0], [.36, .74, 0], r * 1.15, paint, P), tube([-.19, .7, 0], [.34, .82, 0], r, paint, P), tube([.38, .7, 0], [.32, .97, 0], r, paint, P));
    p.push(tube([.35, .99, -.28], [.34, .98, 0], .012, CHROME, STEEL), tube([.35, .99, .28], [.34, .98, 0], .012, CHROME, STEEL), tube([.35, .99, -.3], [.35, .99, -.18], .018, RUBBER), tube([.35, .99, .3], [.35, .99, .18], .018, RUBBER));
    p.push(loft([[-.36, .885], [-.2, .88], [-.08, .87]], [[-.36, .85], [-.08, .845]], [[-.36, .08], [-.25, .07], [-.08, .018]], 2.4, 0, 0x141414, PLASTIC));
    p.push(finish(new THREE.TorusGeometry(.085, .008, 6, 24).translate(-.1, .3, .05), CHROME, STEEL), tube([-.1, .3, .07], [.03, .2, .07], .009, CHROME, STEEL), tube([-.1, .3, -.07], [-.23, .4, -.07], .009, CHROME, STEEL));
    p.push(tube([-.1, .385, .05], [-h, .38, .05], .004, 0x333333), tube([-.1, .215, .05], [-h, .3, .05], .004, 0x333333));
    p.push(round(.4, .86, 0, .05, .05, .06, .015, LAMP, HEAD), round(-.27, .72, 0, .03, .05, .05, .01, TAIL, REAR));
  }
  return mergeGeometries(p.map((g) => (g.index ? g.toNonIndexed() : g)));
}

const parkedCache = new Map<string, THREE.BufferGeometry>();

export const paintCount = (kind: VehicleKind) => PAINT[kind].length;

/** One merged mesh: what a parked vehicle costs is a single draw call. */
export function parkedMesh(kind: VehicleKind, paint: number, lit = false): THREE.Mesh {
  const make = (simple: boolean) => {
    const key = `${kind}${paint}${lit}${simple}`;
    let g = parkedCache.get(key);
    if (!g) {
      coarse = simple;
      g = mergeGeometries([body(kind, PAINT[kind][paint], lit), ...wheels(kind).map((w) => wheelGeometry(w).translate(w.x, w.r, w.z))]);
      coarse = false;
      parkedCache.set(key, g);
    }
    return g;
  };
  const m = new THREE.Mesh(make(false), materials.vehicle);
  m.userData = { near: m.geometry, far: make(true) };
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
    const b = new THREE.Mesh(body(kind, PAINT[kind][paint], true), materials.vehicle);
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
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material === materials.vehicle) o.geometry.dispose(); });
  }
}
