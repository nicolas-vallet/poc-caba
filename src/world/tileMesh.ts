import * as THREE from 'three';
import { hash2, inPoly } from '../map/geo';
import { bikeSide, bikeWidth, type Road, type RoadNetwork, walkLine } from '../map/roads';
import type { FurnitureKind, TileData } from '../map/types';
import type { CollisionWorld } from './collision';
import { cycleLanes, dressBuildings, groundDetails, placeDecor, type Put, railings, treePits } from './decor';
import { MeshBuilder } from './geometry';
import { Kit } from './kit';
import type { Piece as Cut, Props } from './props';
import { STUFF } from './stuff';
import { type Lamp, lampsOf } from './lamps';
import { EMIT, materials, signMaterial } from './materials';
import { signalGroup } from './sky';
import { buildGrass, buildTrees } from './trees';

export const KERB = 0.15;
/** Squares along the side of a tile. */
const PARTS = 5;
/** Scenery that leaves room for a lamp post. */
const OVERHEAD = new Set(['hospital', 'ward', 'bay', 'helipad', 'blade', 'mural', 'cross', 'ramp', 'drain', 'pitch', 'barber', 'neon', 'bulbs', 'shrine']);

const WALLS = [0xe3d8c2, 0xd9cbb0, 0xece6d8, 0xcfc7ba, 0xc9b79a, 0xdcc9a8, 0xb9b4ab, 0xe8dcc8,
  0xb5694c, 0xd8b98e, 0xc98f74, 0xd5d9d0, 0xa9b3a4, 0xe6d3b8, 0xbfae98, 0xa8a29a];
/** These two paints are bare brickwork. */
const BRICK = [0xb5694c, 0xc98f74];
const ROOFS = [0x9a7264, 0x8d8a85, 0xa39d94, 0x7e7b78, 0xa6563f, 0xb0aaa0];
const COVER: Record<string, number> = { pitch: 0x6fa070, play: 0xd8a06a, rail: 0x8f8780, path: 0xd9c9ab, water: 0x3c5a62 };

/** A balcony one metre wide, along x, that sticks out towards +z. */
function balcony(bars: boolean): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.mat(0.9).box(0, 0, 0, 0, -0.14, 0.42, 1, 0.14, 0.95, 0xcfc8ba);
  if (bars) {
    b.mat(0.5, 0.5);
    b.box(0, 0, 0, 0, 0.96, 0.86, 1, 0.045, 0.045, 0xffffff);
    b.box(0, 0, 0, 0, 0.06, 0.86, 1, 0.025, 0.025, 0xffffff);
    for (const x of [-0.49, 0.49]) { b.box(0, 0, 0, x, 0.96, 0.42, 0.02, 0.045, 0.9, 0xffffff); for (let i = 0; i < 4; i++) b.box(0, 0, 0, x, 0, 0.12 + i * 0.21, 0.008, 0.96, 0.016, 0xffffff); }
    for (let i = 0; i <= 12; i++) b.box(0, 0, 0, -0.49 + (i * 0.98) / 12, 0, 0.86, 0.008, 0.96, 0.016, 0xffffff);
  } else {
    b.box(0, 0, 0, 0, 0, 0.84, 1, 0.88, 0.1, 0xffffff);
    for (const x of [-0.475, 0.475]) b.box(0, 0, 0, x, 0, 0.42, 0.05, 0.88, 0.84, 0xffffff);
  }
  return b.build();
}

/** Air conditioner on its bracket. */
function cooler(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.mat(0.55).box(0, 0, 0, 0, 0, 0.22, 0.8, 0.55, 0.28, 0xffffff);
  b.mat(0.6).box(0, 0, 0, -0.12, 0.06, 0.365, 0.44, 0.43, 0.01, 0x2a2c2e);
  for (let i = 0; i < 5; i++) b.box(0, 0, 0, -0.12, 0.1 + i * 0.085, 0.375, 0.44, 0.012, 0.01, 0xb9bbb9);
  for (const x of [-0.3, 0.3]) b.box(0, 0, 0, x, -0.05, 0.16, 0.04, 0.05, 0.4, 0x555555);
  return b.build();
}
let parts: { bars: THREE.BufferGeometry; solid: THREE.BufferGeometry; cooler: THREE.BufferGeometry } | null = null;

interface Piece { x: number; y: number; z: number; nx: number; nz: number; w: number; hex: number }
interface Details { bars: Piece[]; solid: Piece[]; cooler: Piece[] }

/** Main colour of a front, from the random number of its building; hospitals are pale. */
export const houseColour = (b: { c: number; k?: 1 }): number => (b.k ? [0xe9ebe6, 0xe2e0d6, 0xdfe5e4][b.c % 3] : WALLS[b.c % WALLS.length]);

/** Is this point of a street clear of every crossing street? */
export function clearOfCrossings(net: RoadNetwork, road: Road, x: number, z: number, margin: number): boolean {
  const o = net.nearest(x, z, (r) => r !== road && r.name !== road.name && r.cls !== 'service');
  return !o || o.distance > o.road.width / 2 + margin;
}

function buildings(d: TileData, walls: MeshBuilder, solid: MeshBuilder, extra: Details): void {
  const shops = (d.s ?? []).map((s) => [s[0] / 100, s[1] / 100]);
  for (const b of d.b ?? []) {
    const colour = houseColour(b);
    const top = b.h + 0.9 + KERB, seed = b.c / 1000, style = (seed * 13) % 1;
    const railing = (seed * 31) % 1 > 0.35 ? 0x17181a : 0xd9d6cc;
    b.p.forEach((ring, hole) => {
      const n = ring.length;
      for (let i = 0; i < n; i += 2) {
        const ax = ring[i] / 100, az = ring[i + 1] / 100, bx = ring[(i + 2) % n] / 100, bz = ring[(i + 3) % n] / 100;
        const len = walls.upright(ax, az, bx, bz, 0, top, colour);
        let kind = hole ? 1 : Number(b.e[i / 2]);
        const ux = (bx - ax) / len, uz = (bz - az) / len, nx = uz, nz = -ux;
        if (kind === 2 && len > 2.4 && shops.some(([sx, sz]) => {
          const t = (sx - ax) * ux + (sz - az) * uz;
          return t > 0 && t < len && Math.abs((sx - ax) * nx + (sz - az) * nz) < 0.3;
        })) kind = 3;
        for (const u of [0, 0, len, 0, len, len]) {
          walls.wall.push(u, len, b.h, kind);
          walls.seed.push(seed + (BRICK.includes(colour) ? 1 : 0));
        }
        if (kind < 1 || len < 1.6) continue;
        // Same layout as the facade shader: see FACADE_BODY in materials.ts.
        const cells = Math.max(1, Math.floor(len / 3.1)), cw = len / cells, hw = Math.min(cw * 0.36, 0.95);
        for (let fl = 0; 3.9 + fl * 2.8 + 2.3 < b.h + 0.4; fl++)
          for (let c = 0; c < cells; c++) {
            const u = (c + 0.5) * cw, r = hash2(b.c * 91 + c * 7 + i, fl * 13 + c);
            const at = (o: number, y: number, w: number, hex: number): Piece => ({ x: ax + ux * (u + o), y: 3.9 + KERB + fl * 2.8 + y, z: az + uz * (u + o), nx, nz, w, hex });
            if (kind >= 2 && style > 0.35) (style > 0.72 ? extra.solid : extra.bars).push(at(0, 0.13, 2 * hw + 0.55, style > 0.72 ? colour : railing));
            else if (r < 0.2 && cw > 2.9) extra.cooler.push(at(hw + 0.42, 0.35, 1, 0xe4e2dc));
          }
        if (kind >= 2 && len > 2.5) {
          const a = Math.atan2(uz, ux), mx = (ax + bx) / 2 + nx * 0.16, mz = (az + bz) / 2 + nz * 0.16;
          solid.mat(0.9);
          solid.box(mx, mz, a, 0, b.h + KERB - 0.12, 0, len, 0.28, 0.34, colour);
          if (style < 0.55) {
            solid.box(mx, mz, a, 0, b.h + KERB + 0.72, 0, len, 0.16, 0.26, colour);
            if (b.n > 1) solid.box(mx - nx * 0.06, mz - nz * 0.06, a, 0, 3.72 + KERB, 0, len, 0.16, 0.2, colour);
          }
        }
      }
    });
    solid.mat(0.95).flat(b.p, b.h + KERB, ROOFS[(b.c >> 3) % ROOFS.length]);
    const r = b.p[0];
    let x = 0, z = 0, near = Infinity;
    for (let i = 0; i < r.length; i += 2) { x += r[i] / 50 / r.length; z += r[i + 1] / 50 / r.length; }
    for (let i = 0; i < r.length; i += 2) near = Math.min(near, Math.hypot(r[i] / 100 - x, r[i + 1] / 100 - z));
    const a = Math.atan2(r[3] - r[1], r[2] - r[0]);
    if (b.n >= 5 && near > 3) {
      // Lift room, water tanks and aerials
      solid.mat(0.9).box(x, z, a, 0, b.h, 0, 3, 3.2, 2.6, 0xc5bcae);
      solid.box(x, z, a, -2.3, b.h, 0.4, 1.1, 1.8, 1.1, 0xa9b0b4);
      solid.mat(0.5, 0.6).box(x, z, a, 1, b.h + 3, 0.6, 0.05, 2.8, 0.05, 0x777777);
    } else if (near > 2.4 && b.c % 3 === 0) {
      // The blue or grey plastic tank of the low houses
      solid.mat(0.55).box(x, z, a, 0, b.h, 0, 1, 0.9, 1, 0x8f8d88);
      solid.box(x, z, a, 0, b.h + 0.9, 0, 0.95, 1.1, 0.95, b.c % 2 ? 0x2f5f9a : 0x9a9c9c);
    }
  }
}

function pieces(geo: THREE.BufferGeometry, list: Piece[]): THREE.InstancedMesh | null {
  if (!list.length) return null;
  const o = new THREE.InstancedMesh(geo, materials.solid, list.length);
  const m = new THREE.Matrix4(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((p, i) => {
    m.makeBasis(new THREE.Vector3(p.nz, 0, -p.nx).multiplyScalar(p.w), up, new THREE.Vector3(p.nx, 0, p.nz)).setPosition(p.x, p.y, p.z);
    o.setMatrixAt(i, m);
    o.setColorAt(i, c.setHex(p.hex));
  });
  o.castShadow = o.receiveShadow = true;
  return o;
}

function streetLights(lamps: Lamp[], ox: number, oz: number, m: MeshBuilder, put: (x: number, z: number, piece: Cut, lamp: Lamp) => void): void {
  for (const l of lamps) {
    const from = m.size;
    const x = l.x - ox, z = l.z - oz;
    if (l.hung) {
      // A lantern on a cable from house to house, as in most side streets.
      m.mat(0.6).box(x, z, l.angle, 0, 8.35, 0, 0.025, 0.025, l.width + 6, 0x1a1a1a);
      m.mat(0.5, 0.3).box(x, z, l.angle, 0, 7.95, 0, 0.5, 0.36, 0.3, 0x8c9092);
      m.mat(0.4, 0, EMIT.lamp).box(x, z, l.angle, 0, 7.9, 0, 0.42, 0.06, 0.24, 0xfff2da);
    } else {
      m.mat(0.45, 0.6).box(x, z, l.angle, 0, 0, 0, 0.3, 0.9, 0.3, 0x4d5356);
      m.box(x, z, l.angle, 0, 0.9, 0, 0.15, 7.9, 0.15, 0x697074);
      m.box(x, z, l.angle, 0, 8.7, -0.95 * l.side, 0.09, 0.09, 2, 0x697074);
      m.box(x, z, l.angle, 0, 8.62, -1.95 * l.side, 0.3, 0.12, 0.75, 0x3c4144);
      m.mat(0.4, 0, EMIT.lamp).box(x, z, l.angle, 0, 8.57, -1.95 * l.side, 0.24, 0.05, 0.62, 0xfff2da);
      put(x, z, m.since(from), l);
    }
  }
}

function furniture(d: TileData, m: MeshBuilder, put: Put): void {
  const make: Record<FurnitureKind, (x: number, z: number, a: number) => void> = {
    light: (x, z, a) => {
      const g = signalGroup(a);
      m.mat(0.5, 0.3).box(x, z, a, 0, KERB, 0, 0.13, 3.6, 0.13, 0xd9a400);
      m.mat(0.6).box(x, z, a, 0, 2.55, 0, 0.3, 1.02, 0.3, 0x141414);
      // Lamps towards both directions of each street; the crossing street has the other phase.
      for (const [k, y] of [[0, 3.24], [1, 2.94], [2, 2.64]]) {
        const code = (group: 0 | 1) => (group ? EMIT.redB : EMIT.redA) + k;
        const hex = [0x701510, 0x6a4a10, 0x0f5a2c][k];
        m.mat(0.3, 0, code(g));
        for (const s of [-1, 1]) m.box(x, z, a, s * 0.155, y, 0, 0.02, 0.21, 0.21, hex);
        m.mat(0.3, 0, code(g ? 0 : 1));
        for (const s of [-1, 1]) m.box(x, z, a, 0, y, s * 0.155, 0.21, 0.21, 0.02, hex);
        m.mat(0.6);
        for (const s of [-1, 1]) m.box(x, z, a, s * 0.24, y + 0.21, 0, 0.18, 0.02, 0.25, 0x141414);
      }
      block(x, z, 0.1);
    },
    bus: (x, z, a) => {
      // Shelter: the pavement side is -z, the street +z.
      m.mat(0.4, 0.5);
      for (const o of [-1.7, 1.7]) m.box(x, z, a, o, KERB, -0.85, 0.08, 2.45, 0.08, 0x3a3f45);
      m.mat(0.5).box(x, z, a, 0, 2.58, -0.45, 3.8, 0.09, 1.35, 0x30363b);
      m.mat(0.08, 0.1).box(x, z, a, 0.35, 0.55, -0.87, 2.6, 1.9, 0.02, 0x6d7f84);
      m.mat(0.6).box(x, z, a, 0.4, 0.58, -0.6, 2, 0.06, 0.36, 0x9aa0a3);
      m.mat(0.4, 0, EMIT.sign).box(x, z, a, -1.72, 0.55, -0.45, 0.1, 1.8, 1.05, 0xbfd3df);
      m.mat(0.5, 0.4).box(x, z, a, 1.9, KERB, 0.1, 0.07, 2.7, 0.07, 0x3a3f45);
      m.mat(0.5).box(x, z, a, 1.9, 2.15, 0.1, 0.05, 0.62, 0.5, 0x1d5fa8);
      m.box(x, z, a, 1.9, 2.3, 0.1, 0.07, 0.3, 0.36, 0xf2f2f2);
      for (const o of [-1.5, 0, 1.5]) block(x + Math.cos(a) * o + Math.sin(a) * 0.8, z + Math.sin(a) * o - Math.cos(a) * 0.8, 0.2);
    },
    // Plain pole, where the City has not put a shelter up
    stop: (x, z, a) => {
      m.mat(0.5, 0.4).box(x, z, a, 0, KERB, 0, 0.07, 2.75, 0.07, 0x3a3f45);
      m.mat(0.5).box(x, z, a, 0.33, 2.3, 0, 0.6, 0.6, 0.04, 0x1d5fa8);
      block(x, z, 0.08);
    },
    bench: (x, z, a) => {
      for (const o of [-0.15, 0, 0.15]) m.mat(0.7).box(x, z, a, 0, KERB + 0.4, o, 1.7, 0.05, 0.12, 0x8a6138);
      for (const y of [0.62, 0.8]) m.box(x, z, a, 0, KERB + y, -0.26, 1.7, 0.12, 0.04, 0x8a6138);
      for (const o of [-0.65, 0.65]) { m.mat(0.5, 0.5).box(x, z, a, o, KERB, 0, 0.07, 0.4, 0.4, 0x2b2d2f); m.box(x, z, a, o, KERB, -0.25, 0.06, 0.95, 0.05, 0x2b2d2f); }
      block(x, z, 0.4);
    },
    bin: (x, z, a) => {
      m.mat(0.55).box(x, z, a, 0, KERB + 0.25, 0, 0.4, 0.62, 0.34, 0x2f6b46);
      m.box(x, z, a, 0, KERB + 0.87, 0, 0.44, 0.05, 0.38, 0x1e4630);
      m.mat(0.5, 0.5).box(x, z, a, 0, KERB, -0.2, 0.06, 1.05, 0.06, 0x3b3f42);
      block(x, z, 0.25);
    },
    ecobici: (x, z, a) => {
      const at = (o: number): [number, number] => [x + Math.cos(a) * o, z + Math.sin(a) * o], one = (kind: string, o: number, from: number) => { const p = at(o); put(kind, p[0], KERB, p[1], a, [m.since(from)], [[...p, STUFF[kind].foot!]]); };
      for (let i = -4; i <= 4; i++) {
        let from = m.size;
        m.mat(0.5).box(x, z, a, i * 0.75, KERB, -0.4, 0.14, 0.85, 0.3, 0xf0b400);
        one('dock', i * 0.75, from);
        if ((i * 7 + 30) % 3) {
          from = m.size;
          m.mat(0.5).box(x, z, a, i * 0.75, KERB + 0.55, 0.35, 0.05, 0.06, 1.1, 0xf2c230);
          m.mat(0.8);
          for (const o of [-0.15, 0.85]) m.box(x, z, a, i * 0.75, KERB + 0.02, o, 0.04, 0.6, 0.6, 0x1d1e20);
          m.box(x, z, a, i * 0.75, KERB + 0.9, 0.1, 0.5, 0.04, 0.05, 0x222222);
          one('ecobike', i * 0.75, from);
        }
      }
      const from = m.size;
      m.mat(0.4, 0, EMIT.sign).box(x, z, a, 3.9, KERB, -0.4, 0.55, 2, 0.16, 0xe8b020);
      one('terminal', 3.9, from);
    },
    lamp: (x, z, a) => {
      m.mat(0.5, 0.5).box(x, z, a, 0, KERB, 0, 0.12, 3.9, 0.12, 0x23282a);
      m.mat(0.4, 0, EMIT.lamp).box(x, z, a, 0, 4, 0, 0.34, 0.34, 0.34, 0xfff2da);
      block(x, z, 0.1);
    },
  };
  const NAME: Partial<Record<FurnitureKind, string>> = { light: 'light', bus: 'shelter', stop: 'sign', bench: 'bench', bin: 'bin', lamp: 'lamp' };
  let rounds: [number, number, number][] = [];
  const block = (x: number, z: number, r: number) => { rounds.push([x, z, r]); };
  for (const [cx, cz, deg, kind] of d.f ?? []) {
    const from = m.size, x = cx / 100, z = cz / 100, a = (deg * Math.PI) / 180;
    rounds = [];
    make[kind](x, z, a);
    if (NAME[kind]) put(NAME[kind], x, KERB, z, a, [m.since(from)], rounds);
  }
}

function markings(d: TileData, size: number, ox: number, oz: number, net: RoadNetwork, roads: Road[], m: MeshBuilder): void {
  const white = 0xe9e7df, yellow = 0xe2b33c;
  for (const [cx, cz, deg, w] of d.x ?? []) {
    const a = (deg * Math.PI) / 180, width = w / 100;
    const n = Math.floor((width - 0.6) / 1);
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 1;
      m.slab(cx / 100 - Math.sin(a) * o, cz / 100 + Math.cos(a) * o, 0.02, a, 3, 0.5, white);
    }
  }
  for (const r of roads) {
    if (r.cls === 'service' || r.width < 7) continue;
    const lanes = Math.max(2, Math.round(r.width / 3.3));
    const two = r.oneway === 0;
    if (!two && r.cls === 'residential') continue;
    walkLine(r.pts, r.length, 9, 7.5, 7, (x, z, a) => {
      if (x < ox || z < oz || x >= ox + size || z >= oz + size) return;
      if (!clearOfCrossings(net, r, x, z, 7)) return;
      for (let l = 1; l < lanes; l++) {
        const o = (l / lanes - 0.5) * r.width;
        if (o * bikeSide(r) > r.width / 2 - bikeWidth(r) - 0.1) continue; // the separator of the cycle lane is there
        const mid = two && Math.abs(o) < 0.1;
        m.slab(x - ox - Math.sin(a) * o, z - oz + Math.cos(a) * o, 0.015, a, mid ? 7.5 : 3, 0.13, mid ? yellow : white);
      }
    });
  }
}

/** Shop signs and street name plates share one texture per tile. */
function signs(d: TileData, solid: MeshBuilder, put: Put, hang: (x: number, z: number, piece: Cut) => void): THREE.Mesh | null {
  const shops = d.s ?? [], corners = d.c ?? [], stops = (d.f ?? []).filter((f) => (f[3] === 'bus' || f[3] === 'stop') && f[4]);
  const total = shops.length + corners.length * 2 + stops.length;
  if (!total) return null;
  const COLS = 3, W = 340, H = 44;
  const rows = Math.ceil(total / COLS);
  const el = document.createElement('canvas');
  el.width = COLS * W;
  el.height = rows * H;
  const c = el.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const palette = ['#8e1b1b', '#14315c', '#1d4d36', '#222222', '#f2ead8', '#b8860b', '#5b2a5e', '#f5f5f5', '#c2410c'];
  const b = new MeshBuilder();
  let n = 0;
  const cell = (text: string, bg: string, fg: string, plate = false) => {
    const x = (n % COLS) * W, y = Math.floor(n / COLS) * H;
    n++;
    c.fillStyle = bg;
    c.fillRect(x, y, W, H);
    c.fillStyle = fg;
    c.font = `700 ${plate ? 27 : 30}px "Helvetica Neue", Arial, sans-serif`;
    c.fillText(text, x + W / 2, y + H / 2 + 1, W - 20);
    return [x / el.width, 1 - (y + H) / el.height, (x + W) / el.width, 1 - y / el.height];
  };
  const face = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, t: number[]) => {
    const at = b.uv.length;
    b.upright(ax, az, bx, bz, y0, y1, 0xffffff);
    // Seen from outside, the wall runs right to left.
    for (let i = at; i < b.uv.length; i += 2) {
      b.uv[i] = b.uv[i] ? t[0] : t[2];
      b.uv[i + 1] = b.uv[i + 1] ? t[3] : t[1];
    }
  };
  const cells = new Map<string, number[]>();
  shops.forEach(([x, z, deg, w, text], i) => {
    const bg = palette[Math.floor(hash2(x + i, z) * palette.length)];
    const t = cell(text, bg, bg.startsWith('#f') ? '#1c1c1c' : '#fff7e6');
    cells.set(text, t);
    const a = (deg * Math.PI) / 180, l = w / 200, cx = x / 100 + Math.sin(a) * 0.12, cz = z / 100 - Math.cos(a) * 0.12;
    face(cx - Math.cos(a) * l, cz - Math.sin(a) * l, cx + Math.cos(a) * l, cz + Math.sin(a) * l, 2.95, 3.65, t);
    // Box of the sign, and an awning over some windows
    const nx = Math.sin(a), nz = -Math.cos(a), r = hash2(z, x + i);
    solid.mat(0.6).box(x / 100 + nx * 0.05, z / 100 + nz * 0.05, a, 0, 2.93, 0, w / 100 + 0.04, 0.74, 0.1, 0x222222);
    if (r < 0.45) {
      const hex = [0x7a2020, 0x1f4a35, 0x23406a, 0xcfc4a8, 0x8a5a20][Math.floor(r * 11)];
      const at = (s: number, o: number, y: number): [number, number, number] => [x / 100 + Math.cos(a) * l * s + nx * o, y, z / 100 + Math.sin(a) * l * s + nz * o];
      solid.mat(0.9);
      solid.quad([at(-1, 0.1, 2.9), at(1, 0.1, 2.9), at(1, 1.25, 2.45), at(-1, 1.25, 2.45)].reverse(), hex);
      solid.quad([at(-1, 0.1, 2.89), at(1, 0.1, 2.89), at(1, 1.25, 2.44), at(-1, 1.25, 2.44)], hex);
      solid.quad([at(-1, 1.25, 2.45), at(1, 1.25, 2.45), at(1, 1.25, 2.22), at(-1, 1.25, 2.22)].reverse(), hex);
      solid.quad([at(-1, 1.24, 2.45), at(1, 1.24, 2.45), at(1, 1.24, 2.22), at(-1, 1.24, 2.22)], hex);
    }
  });
  // The same name again on a sign square to the wall
  for (const [x, z, deg, kind, text] of d.d ?? []) {
    const t = kind === 'blade' && cells.get(text as string);
    if (!t) continue;
    const a = (deg * Math.PI) / 180, nx = -Math.sin(a), nz = Math.cos(a), at = (o: number, s: number): [number, number] => [x / 100 + nx * o + Math.cos(a) * 0.045 * s, z / 100 + nz * o + Math.sin(a) * 0.045 * s];
    solid.mat(0.5).box(x / 100, z / 100, a, 0, 3.78, 0.72, 0.08, 0.42, 1.24, 0x1d2022);
    face(...at(1.32, 1), ...at(0.12, 1), 3.81, 4.17, t);
    face(...at(0.12, -1), ...at(1.32, -1), 3.81, 4.17, t);
  }
  for (const [x, z, n1, a1, n2, a2] of corners) {
    const px = x / 100, pz = z / 100, post = solid.size, from = b.size;
    solid.mat(0.5, 0.4).box(px, pz, 0, 0, KERB, 0, 0.07, 2.9, 0.07, 0x2b2b2b);
    [[n1, a1, 2.75], [n2, a2, 2.45]].forEach(([name, deg, y]) => {
      const t = cell((name as string).replace('Avenida', 'Av.'), '#101418', '#ffffff', true);
      const a = ((deg as number) * Math.PI) / 180, dx = Math.cos(a) * 0.85, dz = Math.sin(a) * 0.85;
      const nx = Math.sin(a) * 0.04, nz = -Math.cos(a) * 0.04, h = y as number;
      face(px - dx + nx, pz - dz + nz, px + dx + nx, pz + dz + nz, h, h + 0.25, t);
      face(px + dx - nx, pz + dz - nz, px - dx - nx, pz - dz - nz, h, h + 0.25, t);
    });
    put('corner', px, KERB, pz, 0, [solid.since(post), b.since(from)], []);
  }
  // Numbers of the lines, along the edge of the shelter
  for (const [x, z, deg, kind, lines] of stops) {
    const t = cell(`Colectivo ${(lines as string).split(' ').join(' · ')}`, '#1d5fa8', '#ffffff');
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), from = b.size, board = solid.size;
    if (kind === 'stop') {
      for (const q of [-1, 1]) {
        const mx = x / 100 + c * 0.33 - s * 0.03 * q, mz = z / 100 + s * 0.33 + c * 0.03 * q;
        face(mx + c * 0.29 * q, mz + s * 0.29 * q, mx - c * 0.29 * q, mz - s * 0.29 * q, 2.56, 2.74, t);
      }
      hang(x / 100, z / 100, b.since(from));
      continue;
    }
    const px = x / 100 - s * 0.24, pz = z / 100 + c * 0.24;
    solid.mat(0.5).box(x / 100, z / 100, a, 0, 2.6, 0.2, 3, 0.4, 0.06, 0x1a2b3c);
    face(px + c * 1.45, pz + s * 1.45, px - c * 1.45, pz - s * 1.45, 2.61, 2.985, t);
    face(px - c * 1.45 + s * 0.09, pz - s * 1.45 - c * 0.09, px + c * 1.45 + s * 0.09, pz + s * 1.45 - c * 0.09, 2.61, 2.985, t);
    hang(x / 100, z / 100, b.since(from));
    hang(x / 100, z / 100, solid.since(board));
  }
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(b.build(), signMaterial(map));
  b.slot.material = mesh.material;
  mesh.userData.sign = true;
  return mesh;
}

/** Random spots for tufts of grass on the lawns. */
function lawn(d: TileData): number[] {
  const res: number[] = [];
  for (const p of d.l?.park ?? []) {
    const r = p[0];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
    for (let x = x0; x < x1; x += 52)
      for (let z = z0; z < z1; z += 52) {
        const a = hash2(x, z), b = hash2(z, x), px = x + a * 52, pz = z + b * 52;
        if (a + b > 0.5 && res.length < 40000 && inPoly(p, px, pz)) res.push(px / 100, pz / 100);
      }
  }
  return res;
}

/** Scenery of one square, and the middle of that square. */
export interface Small { object: THREE.Object3D; x: number; z: number }

export interface TileMesh {
  group: THREE.Group;
  /** Drawn only around the player, square by square; half the side of a square. */
  small: Small[];
  reach: number;
  /** Shown only close to the player, and what stands in for them further away. */
  near: THREE.Object3D[];
  far: THREE.Object3D[];
  lamps: Lamp[];
  shops: [number, number][];
}

/** Everything visible in one tile, and its obstacles in the collision world. */
export function buildTile(
  key: string, i: number, j: number, size: number, d: TileData,
  net: RoadNetwork, roads: Road[], col: CollisionWorld, props: Props,
): TileMesh {
  const ox = i * size, oz = j * size;
  const block = (x: number, z: number, r: number) => col.addPost(key, ox + x, oz + z, r);
  const put: Put = (kind, x, y, z, a, pieces, rounds, wires) => {
    const stuff = STUFF[kind];
    props.add(key, { kind, stuff, x: ox + x, y, z: oz + z, a, ox, oz, pieces, wires, hold: stuff.hold ?? 0, blocks: rounds.map(([u, v, r]) => col.addPost(key, ox + u, oz + v, r, true)) });
  };
  const walls = new MeshBuilder(), solid = new MeshBuilder(), road = new MeshBuilder();
  const pavement = new MeshBuilder(), cover = new MeshBuilder(), grass = new MeshBuilder(), paint = new MeshBuilder();
  const extra: Details = { bars: [], solid: [], cooler: [] };

  buildings(d, walls, solid, extra);
  for (const b of d.b ?? [])
    for (const ring of b.p) col.addRing(key, ring.map((v, k) => v / 100 + (k % 2 ? oz : ox)), b.h + 1);
  solid.mat(0.9);
  for (const p of d.r ?? []) {
    road.flat(p, 0, 0xffffff);
    for (const ring of p)
      for (let k = 0; k < ring.length; k += 2) {
        const [ax, az, bx, bz] = [ring[k], ring[k + 1], ring[(k + 2) % ring.length], ring[(k + 3) % ring.length]];
        const edge = (ax === bx && (ax === 0 || ax === size * 100)) || (az === bz && (az === 0 || az === size * 100));
        if (edge) continue;
        // Granite kerb: a face towards the street and a band on top.
        const l = Math.hypot(bx - ax, bz - az) || 1, nx = ((bz - az) / l) * 0.16, nz = (-(bx - ax) / l) * 0.16;
        solid.upright(bx / 100, bz / 100, ax / 100, az / 100, 0, KERB, 0x8f8c85);
        const y = KERB + 0.006, A = [ax / 100, az / 100], B = [bx / 100, bz / 100];
        solid.quad([[A[0], y, A[1]], [A[0] + nx, y, A[1] + nz], [B[0] + nx, y, B[1] + nz], [B[0], y, B[1]]].reverse() as [number, number, number][], 0x9a978f);
      }
  }
  for (const p of d.g ?? []) pavement.flat(p, KERB, 0xffffff);
  for (const [k, list] of Object.entries(d.l ?? {}))
    for (const p of list) if (k === 'park') grass.flat(p, KERB + 0.02, 0xffffff); else cover.flat(p, KERB + 0.025, COVER[k] ?? 0xaaaaaa);
  for (const r of d.m ?? [])
    for (let k = 2; k < r.length; k += 2) {
      const a = Math.atan2(r[k + 1] - r[k - 1], r[k] - r[k - 2]);
      const l = Math.hypot(r[k] - r[k - 2], r[k + 1] - r[k - 1]) / 100;
      const x = (r[k] + r[k - 2]) / 200, z = (r[k + 1] + r[k - 1]) / 200;
      solid.mat(0.35, 0.8);
      for (const o of [-0.84, 0.84]) solid.box(x, z, a, 0, KERB + 0.1, o, l, 0.14, 0.07, 0x8b8782);
      solid.mat(0.95);
      for (let t = -l / 2 + 0.3; t < l / 2; t += 0.65) solid.box(x, z, a, t, KERB, 0, 0.22, 0.12, 2.6, 0x6b5f52);
    }
  furniture(d, solid, put);
  // Small things go by squares, so that only those around the player, and in view, are drawn.
  const kits = new Map<string, { kit: Kit; x: number; z: number }>(), cell = (v: number) => Math.min(PARTS - 1, Math.max(0, Math.floor((v / size) * PARTS)));
  const close = (x: number, z: number): Kit => {
    const a = cell(x), b = cell(z), k = `${a}_${b}`;
    return (kits.get(k) ?? kits.set(k, { kit: new Kit(), x: a, z: b }).get(k)!).kit;
  };
  const distant = new Kit(solid);
  placeDecor(d, KERB, distant, close, block, put);
  dressBuildings([...extra.bars, ...extra.solid], d, KERB, close);
  treePits(d, ox, oz, KERB, net, close);
  groundDetails(roads, size, ox, oz, KERB, (r, x, z, margin) => clearOfCrossings(net, r, x, z, margin), close);
  railings(d, KERB, close, (ax, az, bx, bz, piece) => {
    const w = Math.hypot(bx - ax, bz - az), stuff = { ...STUFF.railing, size: [w, 1.65, 0.1] as [number, number, number], mass: 38 * w };
    props.add(key, { kind: 'railing', stuff, x: ox + (ax + bx) / 2, y: KERB, z: oz + (az + bz) / 2, a: Math.atan2(bz - az, bx - ax), ox, oz, pieces: [piece], hold: stuff.hold!, blocks: [col.addWall(key, ox + ax, oz + az, ox + bx, oz + bz, 1.6, true)] });
  });
  cycleLanes(roads, size, ox, oz, (r, x, z, margin) => clearOfCrossings(net, r, x, z, margin), paint, solid);
  markings(d, size, ox, oz, net, roads, paint);
  const lamps = lampsOf(net, roads, ox, oz, size, (r, x, z) => clearOfCrossings(net, r, x, z, r.width < 10.5 ? 2 : 1)
    && (r.width < 10.5 || (d.t ?? []).every((t) => Math.hypot(t[0] / 100 + ox - x, t[1] / 100 + oz - z) > 1.2)
      && (d.d ?? []).every((t) => OVERHEAD.has(t[3]) || Math.hypot(t[0] / 100 + ox - x, t[1] / 100 + oz - z) > 1.3)));
  streetLights(lamps, ox, oz, solid, (x, z, piece, lamp) => {
    const stuff = STUFF.streetlight;
    props.add(key, { kind: 'streetlight', stuff, x: ox + x, y: KERB, z: oz + z, a: lamp.angle, ox, oz, pieces: [piece], lamp, hold: stuff.hold!, blocks: [col.addPost(key, ox + x, oz + z, 0.16, true)] });
  });

  const g = new THREE.Group();
  g.position.set(ox, 0, oz);
  const sign = signs(d, solid, put, (x, z, piece) => {
    props.around(ox + x, oz + z, 0.3).find((p) => (p.kind === 'sign' || p.kind === 'shelter') && Math.hypot(p.x - ox - x, p.z - oz - z) < 0.05)?.pieces.push(piece);
  });
  const add = (b: MeshBuilder, mat: THREE.Material, cast: boolean) => {
    if (b.empty) return;
    b.slot.material = mat;
    const mesh = new THREE.Mesh(b.build(), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  add(walls, materials.facade, true);
  add(solid, materials.solid, true);
  add(road, materials.asphalt, false);
  add(pavement, materials.pavement, false);
  add(cover, materials.cover, false);
  add(grass, materials.grass, false);
  add(paint, materials.paint, false);
  add(distant.art, materials.art, false);
  add(distant.moving, materials.moving, false);
  if (sign) g.add(sign);

  parts ??= { bars: balcony(true), solid: balcony(false), cooler: cooler() };
  const near: THREE.Object3D[] = [], small: Small[] = [], side = size / PARTS;
  for (const k of ['bars', 'solid', 'cooler'] as const) {
    const by = new Map<number, Piece[]>();
    for (const p of extra[k]) { const n = cell(p.x) * PARTS + cell(p.z); (by.get(n) ?? by.set(n, []).get(n)!).push(p); }
    for (const [n, list] of by) small.push({ object: pieces(parts[k], list)!, x: ox + (Math.floor(n / PARTS) + 0.5) * side, z: oz + ((n % PARTS) + 0.5) * side });
  }
  for (const { kit, x, z } of kits.values())
    for (const [b, mat] of [[kit.solid, materials.solid], [kit.art, materials.art], [kit.moving, materials.moving]] as const) {
      if (b.empty) continue;
      b.slot.material = mat;
      const object = new THREE.Mesh(b.build(), mat);
      object.castShadow = mat === materials.solid;
      object.receiveShadow = true;
      small.push({ object, x: ox + (x + 0.5) * side, z: oz + (z + 0.5) * side });
    }
  const blades = buildGrass(lawn(d), KERB + 0.02);
  if (blades) near.push(blades);
  const trees = buildTrees(d, KERB, (x, z, r, stuff, copies) => {
    props.add(key, { kind: 'tree', stuff, x: ox + x, y: KERB, z: oz + z, a: 0, ox, oz, pieces: [], copies, hold: stuff.hold!, blocks: [col.addPost(key, ox + x, oz + z, r, true)] });
  });
  near.push(...trees.near);
  for (const o of [...near, ...trees.far, ...small.map((v) => v.object)]) g.add(o);
  g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return { group: g, small, reach: side / 2, near, far: trees.far, lamps, shops: (d.s ?? []).map((s) => {
    const a = (s[2] * Math.PI) / 180;
    return [ox + s[0] / 100 + Math.sin(a) * 1.5, oz + s[1] / 100 - Math.cos(a) * 1.5];
  }) };
}

export function disposeTile(g: THREE.Group): void {
  g.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    else if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      if (o.userData.sign) { o.material.map?.dispose(); o.material.dispose(); }
    }
  });
}
