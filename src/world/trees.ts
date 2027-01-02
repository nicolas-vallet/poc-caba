import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2 } from '../map/geo';
import type { TileData } from '../map/types';
import { materials } from './materials';
import type { Copy } from './props';
import { type Stuff, treeStuff } from './stuff';

type Shape = 'broad' | 'palm' | 'cone';
interface Species { shape: Shape; leaf: number[]; /** Crown diameter and height, as shares of the tree's height. */ wide: number; tall: number; bark: number }

/** Index = kind written by tools/build_map.py from the census' scientific name. */
const SPECIES: Species[] = [
  { shape: 'broad', leaf: [0x5f8238, 0x6d8c40, 0x55762f], wide: 0.72, tall: 0.62, bark: 0x6b5a49 },   // others
  { shape: 'broad', leaf: [0x6f8f3e, 0x7c9a48, 0x668438], wide: 0.72, tall: 0.68, bark: 0xa79c83 },   // plane tree
  { shape: 'broad', leaf: [0x6b8f3a, 0x7d9c40, 0x5d8034], wide: 0.68, tall: 0.62, bark: 0x6e6254 },   // ash
  { shape: 'broad', leaf: [0x8d78c2, 0x7f6ab8, 0x9a86cc], wide: 0.85, tall: 0.55, bark: 0x66584a },   // jacaranda, in flower
  { shape: 'broad', leaf: [0x7f9a3c, 0x8fa544, 0x728d36], wide: 1.0, tall: 0.5, bark: 0x4a3d33 },     // tipa
  { shape: 'broad', leaf: [0x39602c, 0x426a30, 0x335627], wide: 0.75, tall: 0.7, bark: 0x857a6b },    // ficus and other evergreens
  { shape: 'palm', leaf: [0x5d7a35, 0x6a8540], wide: 0.55, tall: 0.4, bark: 0x7a6a55 },
  { shape: 'cone', leaf: [0x35532f, 0x3f5d35], wide: 0.36, tall: 0.88, bark: 0x5b4636 },
  { shape: 'broad', leaf: [0x5b8036, 0x68893c], wide: 0.62, tall: 0.72, bark: 0x574a40 },             // lime
  { shape: 'broad', leaf: [0x55792f, 0x648636], wide: 0.85, tall: 0.55, bark: 0x5a4a3e },             // paraíso
  { shape: 'broad', leaf: [0x5f8c35, 0x77963a], wide: 0.5, tall: 0.78, bark: 0x6c5c4c },              // liquidambar
  { shape: 'broad', leaf: [0xc25c86, 0xb64c78, 0x6d8b42], wide: 0.75, tall: 0.6, bark: 0xa08c74 },    // crape myrtle, in flower
  { shape: 'broad', leaf: [0x6d8c42, 0xc07a95, 0x7b9648], wide: 0.75, tall: 0.55, bark: 0x7e8466 },   // palo borracho
  { shape: 'broad', leaf: [0x6a8a3f, 0xb96a92], wide: 0.7, tall: 0.58, bark: 0x6a5b4c },              // lapacho and orchid tree
];

let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function leafTexture(draw: (c: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas'), s = (el.width = el.height = 512);
  const c = el.getContext('2d')!;
  draw(c, s);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function leaf(c: CanvasRenderingContext2D, x: number, y: number, a: number, l: number, w: number, v: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  const g = c.createLinearGradient(0, -w, 0, w);
  g.addColorStop(0, `rgb(${v * 1.08},${v * 1.1},${v})`);
  g.addColorStop(0.5, `rgb(${v * 0.8},${v * 0.82},${v * 0.74})`);
  g.addColorStop(1, `rgb(${v * 0.96},${v * 0.98},${v * 0.9})`);
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(l * 0.3, -w, l * 0.75, -w * 0.8, l, 0);
  c.bezierCurveTo(l * 0.75, w * 0.8, l * 0.3, w, 0, 0);
  c.fill();
  c.restore();
}

/** A spray of some 260 leaves around a few twigs. */
const drawCluster = (c: CanvasRenderingContext2D, s: number) => {
  c.fillStyle = 'rgba(120,125,105,0)';
  c.fillRect(0, 0, s, s);
  c.strokeStyle = '#6b6552';
  for (let pass = 0; pass < 3; pass++)
    for (let t = 0; t < 11; t++) {
      const a = (t / 11) * 6.283 + pass * 0.2 + rand() * 0.3, len = s * (0.25 + 0.2 * rand());
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(s / 2, s / 2);
      c.lineTo(s / 2 + Math.cos(a) * len, s / 2 + Math.sin(a) * len);
      c.stroke();
      for (let i = 2; i < 10; i++) {
        const d = (i / 10) * len, side = i % 2 ? 1 : -1;
        leaf(c, s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, a + side * (0.6 + rand() * 0.5), s * (0.065 + 0.035 * rand()), s * 0.022, 150 + pass * 32 + rand() * 38);
      }
    }
};
const drawFrond = (c: CanvasRenderingContext2D, s: number) => {
  c.strokeStyle = '#a9a577';
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(0, s / 2);
  c.lineTo(s, s / 2);
  c.stroke();
  for (let i = 0; i < 60; i++)
    for (const side of [-1, 1]) {
      const x = (i / 60) * s, l = s * 0.46 * Math.sin(Math.min(1, 0.25 + i / 45) * 1.6) * (i > 48 ? (60 - i) / 12 : 1);
      leaf(c, x, s / 2, side * (1.05 - i * 0.008), l + 8, 6.5, 165 + rand() * 60);
    }
};

interface Kit { crown: THREE.BufferGeometry; far: THREE.BufferGeometry; trunk: THREE.BufferGeometry; pole: THREE.BufferGeometry; leaves: THREE.Material }
let kits: Record<Shape, Kit> | null = null;

/** Crown made of leafy cards, unit radius, centred on the origin. */
function crown(cards: number, size: number, shape: Shape): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], shade: number[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const y = 1 - (2 * (i + 0.5)) / cards, a = i * 2.39996, r = Math.sqrt(1 - y * y);
    const k = 0.5 + 0.42 * Math.sqrt(rand());
    const p = new THREE.Vector3(Math.cos(a) * r * k, y * k, Math.sin(a) * r * k);
    let sz = size * (0.8 + rand() * 0.45);
    if (shape === 'cone') {
      const t = (i + 0.5) / cards, w = (1 - t) * 0.85 + 0.06;
      p.set(Math.cos(a) * w * (0.55 + 0.45 * rand()), t * 2 - 1, Math.sin(a) * w * (0.55 + 0.45 * rand()));
      sz *= 0.55 + 0.6 * (1 - t);
    } else if (p.y < -0.2) p.y *= 0.72; // flatter underneath
    q.setFromEuler(e.set(rand() * 6.3, rand() * 6.3, rand() * 6.3));
    const s = Math.min(1, 0.42 + 0.34 * p.length() + 0.3 * Math.max(0, p.y));
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      v.set(cx * sz, cy * sz, 0).applyQuaternion(q).add(p);
      pos.push(v.x, v.y, v.z);
      n.copy(v).add(new THREE.Vector3(0, 0.25, 0)).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push((cx + 1) / 2, (cy + 1) / 2);
      shade.push(s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 1));
  return g;
}

function palmCrown(fronds: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < fronds; i++) {
    const g = new THREE.PlaneGeometry(1, 0.34, 5, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    const p = g.attributes.position, lift = 0.75 - (i / fronds) * 1.25;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      p.setXYZ(k, x * 0.95, lift * x - x * x * 0.75, p.getZ(k) * (1 - 0.2 * x));
    }
    g.rotateY(i * 2.4);
    g.computeVertexNormals();
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(new Array(p.count).fill(0.65 + 0.35 * (1 - i / fronds)), 1));
    parts.push(g.toNonIndexed());
  }
  return mergeGeometries(parts);
}

/** Unit-height trunk; branches reach into the crown, which starts at 1. */
function trunk(shape: Shape, far = false): THREE.BufferGeometry {
  const t = (r0: number, r1: number, h: number) => new THREE.CylinderGeometry(r1, r0, h, far ? 5 : 9, far ? 1 : 3).translate(0, h / 2, 0);
  if (far) return t(1, 0.6, 1.02);
  if (shape !== 'broad') return t(1, shape === 'palm' ? 0.75 : 0.5, 1.02);
  const parts = [t(1, 0.66, 1.04)];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.CylinderGeometry(0.16, 0.44, 0.62, 6).translate(0, 0.31, 0);
    // x and z are in trunk radii, y in trunk heights: lean by shearing.
    const p = g.attributes.position, a = i * 1.257 + 0.4, lean = 5.2 + (i % 2) * 1.8;
    for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) + Math.cos(a) * lean * p.getY(k), 0.9 + p.getY(k), p.getZ(k) + Math.sin(a) * lean * p.getY(k));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function kit(): Record<Shape, Kit> {
  if (kits) return kits;
  materials.leaves.map = leafTexture(drawCluster);
  const frond = materials.leaves.clone();
  frond.onBeforeCompile = materials.leaves.onBeforeCompile;
  frond.customProgramCacheKey = materials.leaves.customProgramCacheKey;
  frond.map = leafTexture(drawFrond);
  return (kits = {
    broad: { crown: crown(110, 0.36, 'broad'), far: crown(26, 0.62, 'broad'), trunk: trunk('broad'), pole: trunk('broad', true), leaves: materials.leaves },
    cone: { crown: crown(90, 0.36, 'cone'), far: crown(24, 0.6, 'cone'), trunk: trunk('cone'), pole: trunk('cone', true), leaves: materials.leaves },
    palm: { crown: palmCrown(22), far: palmCrown(11), trunk: trunk('palm'), pole: trunk('palm', true), leaves: frond },
  });
}

export interface Trees { near: THREE.Object3D[]; far: THREE.Object3D[] }

export function buildTrees(d: TileData, ground: number, block: (x: number, z: number, r: number, stuff: Stuff, copies: Copy[]) => void): Trees {
  const res: Trees = { near: [], far: [] };
  const all = kit(), list = d.t ?? [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  for (const shape of ['broad', 'palm', 'cone'] as Shape[]) {
    const mine = list.filter((t) => (SPECIES[t[3]] ?? SPECIES[0]).shape === shape);
    if (!mine.length) continue;
    const k = all[shape];
    const wood = new THREE.InstancedMesh(k.trunk, materials.trunk, mine.length);
    const pole = new THREE.InstancedMesh(k.pole, materials.trunk, mine.length);
    const near = new THREE.InstancedMesh(k.crown, k.leaves, mine.length);
    const far = new THREE.InstancedMesh(k.far, k.leaves, mine.length);
    mine.forEach(([x, z, dm, kind], i) => {
      const sp = SPECIES[kind] ?? SPECIES[0], h = dm / 10, r = hash2(x, z), r2 = hash2(z, x);
      const px = x / 100, pz = z / 100;
      const tall = shape === 'palm' ? 1.9 : (h * sp.tall * (0.9 + 0.2 * r)) / 2;
      const wide = shape === 'palm' ? 1.9 + r * 0.5 : Math.min(6.5, (h * sp.wide * (0.85 + 0.3 * r2)) / 2);
      const stem = shape === 'palm' ? Math.max(1.5, h - 1) : shape === 'cone' ? h : Math.max(1.9, h - 2 * tall + tall * 0.25);
      const girth = Math.min(0.42, 0.055 + h * 0.016);
      q.setFromAxisAngle(up, r * 6.28);
      wood.setMatrixAt(i, m.compose(p.set(px, ground, pz), q, s.set(girth, shape === 'cone' ? h * 0.9 : stem, girth)));
      wood.setColorAt(i, c.setHex(sp.bark).multiplyScalar(1.5 + 0.5 * r2));
      pole.setMatrixAt(i, m);
      pole.setColorAt(i, c);
      const cy = shape === 'palm' ? ground + stem : Math.max(ground + stem + tall * 0.72, ground + h - tall);
      m.compose(p.set(px, cy, pz), q, s.set(wide, tall, wide));
      c.setHex(sp.leaf[Math.floor(r * 97) % sp.leaf.length]).offsetHSL((r2 - 0.5) * 0.025, 0, (r - 0.5) * 0.05).multiplyScalar(1.35);
      for (const o of [near, far]) { o.setMatrixAt(i, m); o.setColorAt(i, c); }
      block(px, pz, Math.max(0.16, girth), treeStuff(girth, h, wide), [wood, pole, near, far].map((mesh) => ({ mesh, index: i })));
    });
    for (const o of [pole, far]) o.userData.far = true;
    for (const o of [wood, pole, near, far]) { o.castShadow = o.receiveShadow = true; }
    res.near.push(near, wood);
    res.far.push(far, pole);
  }
  return res;
}

let bladeGeo: THREE.BufferGeometry | null = null;

/** Tufts of grass on the lawns of a tile. */
export function buildGrass(spots: number[], ground: number): THREE.InstancedMesh | null {
  if (!spots.length) return null;
  if (!bladeGeo) {
    materials.grassBlades.map = leafTexture((c, s) => {
      for (let i = 0; i < 46; i++) leaf(c, s * (0.1 + 0.8 * rand()), s, -Math.PI / 2 + (rand() - 0.5) * 0.9, s * (0.45 + 0.5 * rand()), 9, 120 + rand() * 110);
    });
    const one = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    bladeGeo = mergeGeometries([one, one.clone().rotateY(1.05), one.clone().rotateY(2.1)]);
    const n = bladeGeo.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  }
  const o = new THREE.InstancedMesh(bladeGeo, materials.grassBlades, spots.length / 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  for (let i = 0; i < spots.length; i += 2) {
    const r = hash2(spots[i] * 100, spots[i + 1] * 100), h = 0.1 + 0.17 * r;
    o.setMatrixAt(i / 2, m.compose(new THREE.Vector3(spots[i], ground, spots[i + 1]), q.setFromAxisAngle(up, r * 6.3), new THREE.Vector3(0.36, h, 0.36)));
    o.setColorAt(i / 2, c.setHex(0x6f8a3a).offsetHSL((r - 0.5) * 0.06, 0, (r - 0.5) * 0.1));
  }
  o.receiveShadow = true;
  return o;
}
