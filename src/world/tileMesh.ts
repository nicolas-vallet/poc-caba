import * as THREE from 'three';
import { hash2 } from '../map/geo';
import { type Road, type RoadNetwork, walkLine } from '../map/roads';
import type { FurnitureKind, TileData } from '../map/types';
import type { CollisionWorld } from './collision';
import { MeshBuilder } from './geometry';
import { materials } from './materials';

export const KERB = 0.15;

const WALLS = [0xe3d8c2, 0xd9cbb0, 0xece6d8, 0xcfc7ba, 0xc9b79a, 0xdcc9a8, 0xb9b4ab, 0xe8dcc8,
  0xb5694c, 0xd8b98e, 0xc98f74, 0xd5d9d0, 0xa9b3a4, 0xe6d3b8, 0xbfae98, 0xa8a29a];
const ROOFS = [0x9a7264, 0x8d8a85, 0xa39d94, 0x7e7b78, 0xa6563f, 0xb0aaa0];
const COVER: Record<string, number> = {
  park: 0x6f8f4a, pitch: 0x4f8a5b, play: 0xb98a5c, rail: 0x77706a, path: 0xc2b59c, water: 0x4d7480,
};
const LEAVES = [0x4f7a35, 0x5d8a3c, 0x456e38, 0x6c8f45, 0x547f4a];
const JACARANDA = 0x8a70c4;

const trunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 1, 6).translate(0, 0.5, 0);
const leafGeo = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 0.86 + 0.28 * hash2(Math.round(x * 50) + Math.round(z * 50) * 7, Math.round(y * 50));
    p.setXYZ(i, x * k, y * k * 0.8, z * k);
  }
  g.computeVertexNormals();
  return g;
})();

/** Is this point of a street clear of every crossing street? */
export function clearOfCrossings(net: RoadNetwork, road: Road, x: number, z: number, margin: number): boolean {
  const o = net.nearest(x, z, (r) => r !== road && r.name !== road.name && r.cls !== 'service');
  return !o || o.distance > o.road.width / 2 + margin;
}

function buildings(d: TileData, walls: MeshBuilder, solid: MeshBuilder): void {
  for (const b of d.b ?? []) {
    const colour = WALLS[b.c % WALLS.length];
    const top = b.h + 0.9 + KERB;
    b.p.forEach((ring, hole) => {
      const n = ring.length;
      for (let i = 0; i < n; i += 2) {
        const len = walls.upright(ring[i] / 100, ring[i + 1] / 100, ring[(i + 2) % n] / 100, ring[(i + 3) % n] / 100, 0, top, colour);
        const kind = hole ? 1 : Number(b.e[i / 2]);
        for (const u of [0, 0, len, 0, len, len]) {
          walls.wall.push(u, len, b.h, kind);
          walls.seed.push(b.c / 1000);
        }
      }
    });
    solid.flat(b.p, b.h + KERB, ROOFS[(b.c >> 3) % ROOFS.length]);
    if (b.n >= 5) {
      // Water tank and lift room on the roof, if there is room around the middle.
      const r = b.p[0];
      let x = 0, z = 0, near = Infinity;
      for (let i = 0; i < r.length; i += 2) { x += r[i] / 50 / r.length; z += r[i + 1] / 50 / r.length; }
      for (let i = 0; i < r.length; i += 2) near = Math.min(near, Math.hypot(r[i] / 100 - x, r[i + 1] / 100 - z));
      if (near > 3) {
        const a = Math.atan2(r[3] - r[1], r[2] - r[0]);
        solid.box(x, z, a, 0, b.h, 0, 3, 3.2, 2.6, 0xc5bcae);
      }
    }
  }
}

function furniture(d: TileData, m: MeshBuilder, block: (x: number, z: number, r: number) => void): void {
  const make: Record<FurnitureKind, (x: number, z: number, a: number) => void> = {
    light: (x, z, a) => {
      m.box(x, z, a, 0, KERB, 0, 0.12, 3.4, 0.12, 0xd9a400);
      m.box(x, z, a, 0, 2.6, 0, 0.3, 0.95, 0.3, 0x1c1c1c);
      m.box(x, z, a, 0.02, 3.2, 0, 0.3, 0.2, 0.2, 0xd03020);
      m.box(x, z, a, 0.02, 2.92, 0, 0.3, 0.2, 0.2, 0xe0a020);
      m.box(x, z, a, 0.02, 2.64, 0, 0.3, 0.2, 0.2, 0x30b050);
      block(x, z, 0.1);
    },
    bus: (x, z, a) => {
      m.box(x, z, a, 0, KERB, 0, 0.08, 2.5, 0.08, 0x3a3f45);
      m.box(x, z, a, 0, 2, 0.2, 0.06, 0.65, 0.5, 0x1d5fa8);
      m.box(x, z, a, 0, 2.15, 0.2, 0.08, 0.3, 0.36, 0xf2f2f2);
      block(x, z, 0.08);
    },
    bench: (x, z, a) => {
      m.box(x, z, a, 0, KERB + 0.38, 0, 1.6, 0.07, 0.45, 0x8a6a45);
      for (const o of [-0.6, 0.6]) m.box(x, z, a, o, KERB, 0, 0.08, 0.38, 0.4, 0x444444);
      block(x, z, 0.4);
    },
    bin: (x, z, a) => { m.box(x, z, a, 0, KERB, 0, 0.42, 0.9, 0.42, 0x2f6b46); block(x, z, 0.25); },
    ecobici: (x, z, a) => {
      for (let i = -4; i <= 4; i++) m.box(x, z, a, i * 0.75, KERB, 0, 0.12, 0.8, 0.5, 0xf0b400);
      m.box(x, z, a, 3.8, KERB, 0, 0.5, 2, 0.25, 0x2b2f33);
      block(x, z, 0.5);
    },
    subte: (x, z, a) => {
      m.box(x, z, a, 0, KERB, -0.9, 3.2, 1, 0.12, 0x2d6e4e);
      m.box(x, z, a, 0, KERB, 0.9, 3.2, 1, 0.12, 0x2d6e4e);
      m.box(x, z, a, 0, KERB + 0.01, 0, 3, 0.02, 1.7, 0x15171a);
      m.box(x, z, a, -1.6, KERB, 0, 0.12, 3.2, 0.12, 0x333333);
      m.box(x, z, a, -1.6, 2.9, 0, 0.16, 0.75, 1.5, 0xf0c419);
      block(x, z, 0.9);
    },
    lamp: (x, z, a) => { m.box(x, z, a, 0, KERB, 0, 0.14, 6, 0.14, 0x555a5e); block(x, z, 0.1); },
  };
  for (const [x, z, a, kind] of d.f ?? []) make[kind](x / 100, z / 100, (a * Math.PI) / 180);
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
        const mid = two && Math.abs(o) < 0.1;
        m.slab(x - ox - Math.sin(a) * o, z - oz + Math.cos(a) * o, 0.015, a, mid ? 7.5 : 3, 0.13, mid ? yellow : white);
      }
    });
  }
}

/** Shop signs and street name plates share one texture per tile. */
function signs(d: TileData, solid: MeshBuilder): THREE.Mesh | null {
  const shops = d.s ?? [], corners = d.c ?? [];
  const total = shops.length + corners.length * 2;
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
  shops.forEach(([x, z, deg, w, text], i) => {
    const bg = palette[Math.floor(hash2(x + i, z) * palette.length)];
    const t = cell(text, bg, bg.startsWith('#f') ? '#1c1c1c' : '#fff7e6');
    const a = (deg * Math.PI) / 180, l = w / 200, cx = x / 100 + Math.sin(a) * 0.12, cz = z / 100 - Math.cos(a) * 0.12;
    face(cx - Math.cos(a) * l, cz - Math.sin(a) * l, cx + Math.cos(a) * l, cz + Math.sin(a) * l, 2.95, 3.65, t);
  });
  for (const [x, z, n1, a1, n2, a2] of corners) {
    const px = x / 100, pz = z / 100;
    solid.box(px, pz, 0, 0, KERB, 0, 0.07, 2.9, 0.07, 0x2b2b2b);
    [[n1, a1, 2.75], [n2, a2, 2.45]].forEach(([name, deg, y]) => {
      const t = cell((name as string).replace('Avenida', 'Av.'), '#101418', '#ffffff', true);
      const a = ((deg as number) * Math.PI) / 180, dx = Math.cos(a) * 0.85, dz = Math.sin(a) * 0.85;
      const nx = Math.sin(a) * 0.04, nz = -Math.cos(a) * 0.04, h = y as number;
      face(px - dx + nx, pz - dz + nz, px + dx + nx, pz + dz + nz, h, h + 0.25, t);
      face(px + dx - nx, pz + dz - nz, px - dx - nx, pz - dz - nz, h, h + 0.25, t);
    });
  }
  const map = new THREE.CanvasTexture(el);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mat = new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 });
  return new THREE.Mesh(b.build(), mat);
}

function trees(d: TileData, block: (x: number, z: number, r: number) => void): THREE.Object3D[] {
  const list = d.t ?? [];
  if (!list.length) return [];
  const trunk = new THREE.InstancedMesh(trunkGeo, materials.trunk, list.length);
  const crown = new THREE.InstancedMesh(leafGeo, materials.leaves, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach(([x, z, size], i) => {
    const px = x / 100, pz = z / 100, s = size / 100, r = hash2(x, z);
    q.setFromAxisAngle(up, r * 6.28);
    const h = 3.2 * s + 1.2, w = 2.5 * s;
    trunk.setMatrixAt(i, m.compose(new THREE.Vector3(px, KERB, pz), q, new THREE.Vector3(1, h, 1)));
    crown.setMatrixAt(i, m.compose(new THREE.Vector3(px, KERB + h + w * 0.55, pz), q, new THREE.Vector3(w, w * 1.1, w)));
    crown.setColorAt(i, c.setHex(r < 0.06 ? JACARANDA : LEAVES[Math.floor(r * 97) % LEAVES.length]));
    block(px, pz, 0.16);
  });
  for (const t of [trunk, crown]) { t.castShadow = true; t.receiveShadow = true; }
  return [trunk, crown];
}

/** Everything visible in one tile, and its obstacles in the collision world. */
export function buildTile(
  key: string, i: number, j: number, size: number, d: TileData,
  net: RoadNetwork, roads: Road[], col: CollisionWorld,
): THREE.Group {
  const ox = i * size, oz = j * size;
  const block = (x: number, z: number, r: number) => col.addPost(key, ox + x, oz + z, r);
  const walls = new MeshBuilder(), solid = new MeshBuilder(), road = new MeshBuilder();
  const pavement = new MeshBuilder(), cover = new MeshBuilder(), paint = new MeshBuilder();

  buildings(d, walls, solid);
  for (const b of d.b ?? [])
    for (const ring of b.p) {
      const w = ring.map((v, k) => v / 100 + (k % 2 ? oz : ox));
      col.addRing(key, w, b.h + 1);
    }
  for (const p of d.r ?? []) {
    road.flat(p, 0, 0xffffff, 6);
    for (const ring of p)
      for (let k = 0; k < ring.length; k += 2) {
        const [ax, az, bx, bz] = [ring[k], ring[k + 1], ring[(k + 2) % ring.length], ring[(k + 3) % ring.length]];
        const edge = (ax === bx && (ax === 0 || ax === size * 100)) || (az === bz && (az === 0 || az === size * 100));
        if (!edge) solid.upright(bx / 100, bz / 100, ax / 100, az / 100, 0, KERB, 0xa8a59d);
      }
  }
  for (const p of d.g ?? []) pavement.flat(p, KERB, 0xffffff, 3.2);
  for (const [k, list] of Object.entries(d.l ?? {})) for (const p of list) cover.flat(p, KERB + 0.02, COVER[k] ?? 0x888888);
  for (const r of d.m ?? [])
    for (let k = 2; k < r.length; k += 2) {
      const a = Math.atan2(r[k + 1] - r[k - 1], r[k] - r[k - 2]);
      const l = Math.hypot(r[k] - r[k - 2], r[k + 1] - r[k - 1]) / 100;
      const x = (r[k] + r[k - 2]) / 200, z = (r[k + 1] + r[k - 1]) / 200;
      for (const o of [-0.84, 0.84]) solid.box(x, z, a, 0, KERB, o, l, 0.14, 0.08, 0x8b8782);
    }
  furniture(d, solid, block);
  markings(d, size, ox, oz, net, roads, paint);

  const g = new THREE.Group();
  g.position.set(ox, 0, oz);
  const sign = signs(d, solid);
  const add = (b: MeshBuilder, mat: THREE.Material, cast: boolean) => {
    if (b.empty) return;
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
  add(paint, materials.paint, false);
  if (sign) g.add(sign);
  for (const t of trees(d, block)) g.add(t);
  g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return g;
}

export function disposeTile(g: THREE.Group): void {
  g.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    else if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      const m = o.material as THREE.MeshLambertMaterial;
      if (m.emissiveMap) { m.map?.dispose(); m.dispose(); }
    }
  });
}
