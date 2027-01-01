import * as THREE from 'three';
import { hash2 } from '../map/geo';
import { type Road, type RoadNetwork, walkLine } from '../map/roads';
import type { City } from '../world/city';
import { clearOfCrossings } from '../world/tileMesh';
import { paintCount, parkedMesh, Rig } from './models';
import { collideVehicle, type Controls, hull, stepVehicle, type VehicleState } from './physics';
import { SPECS, type VehicleKind } from './specs';
import type { Driver } from './traffic';

const SHOW = 190;

export class Vehicle implements VehicleState {
  speed = 0;
  steer = 0;
  rig: Rig | null = null;
  /** Set while the computer drives. */
  driver: Driver | null = null;
  readonly mesh: THREE.Mesh;
  readonly spec;

  constructor(readonly kind: VehicleKind, readonly paint: number, public x: number, public z: number, public heading: number, lit = false) {
    this.spec = SPECS[kind];
    this.mesh = parkedMesh(kind, paint, lit);
    this.place();
  }

  place(y = 0): void {
    const o = this.rig?.group ?? this.mesh;
    o.position.set(this.x, y, this.z);
    o.rotation.y = -this.heading;
  }

  /** Distance from a point to the body. */
  distance(x: number, z: number): number {
    const dx = x - this.x, dz = z - this.z, c = Math.cos(this.heading), s = Math.sin(this.heading);
    const u = Math.abs(dx * c + dz * s) - this.spec.length / 2, v = Math.abs(-dx * s + dz * c) - this.spec.width / 2;
    return Math.hypot(Math.max(u, 0), Math.max(v, 0));
  }
}

/** Every vehicle of the city: parked along the streets, or driven by the player. */
export class Fleet {
  readonly group = new THREE.Group();
  readonly all = new Set<Vehicle>();
  private byTile = new Map<string, Vehicle[]>();
  private near: Vehicle[] = [];

  constructor(private city: City) {
    city.onLoad = (key, i, j, roads) => this.park(key, i, j, roads, city.net);
    city.onDrop = (key) => {
      for (const v of this.byTile.get(key) ?? []) if (!v.rig) this.remove(v);
      this.byTile.delete(key);
    };
  }

  add(v: Vehicle): Vehicle {
    this.all.add(v);
    this.group.add(v.mesh);
    return v;
  }

  remove(v: Vehicle): void {
    this.all.delete(v);
    this.group.remove(v.mesh);
  }

  /** Cars parked at the kerb, always the same ones at the same place. */
  private park(key: string, i: number, j: number, roads: Road[], net: RoadNetwork): void {
    const s = this.city.index.tile, list: Vehicle[] = [];
    for (const r of roads) {
      if (r.cls !== 'residential' || r.width < 7) continue;
      for (const side of r.width >= (r.oneway === 0 ? 11 : 9) ? [1, -1] : [1])
        walkLine(r.pts, r.length, 12, 6.2, 10, (cx, cz, a) => {
          const o = (r.width / 2 - 1.05) * side;
          const x = cx - Math.sin(a) * o, z = cz + Math.cos(a) * o;
          if (Math.floor(x / s) !== i || Math.floor(z / s) !== j) return;
          const h = hash2(Math.round(x * 10), Math.round(z * 10));
          if (h > 0.5 || !clearOfCrossings(net, r, x, z, 6)) return;
          const k = h * 2;
          const kind: VehicleKind = k < 0.8 ? 'auto' : k < 0.86 ? 'taxi' : k < 0.93 ? 'moto' : 'bici';
          const along = r.oneway === -1 || (r.oneway === 0 && side < 0) ? a + Math.PI : a;
          if ([...this.all].some((v) => Math.abs(v.x - x) < 12 && v.distance(x, z) < 4)) return;
          list.push(this.add(new Vehicle(kind, Math.floor(h * 9973) % paintCount(kind), x, z, along)));
        });
    }
    this.byTile.set(key, list);
  }

  /** One of each kind, along the kerb closest to the starting point. */
  spawnShowcase(x: number, z: number): void {
    const hit = this.city.net.nearest(x, z, (r) => r.cls !== 'service' && r.width >= 9);
    if (!hit) return;
    const { road: r } = hit;
    const side = (x - hit.x) * -Math.sin(hit.angle) + (z - hit.z) * Math.cos(hit.angle) > 0 ? 1 : -1;
    const spots: { x: number; z: number; a: number; d: number }[] = [];
    for (const road of this.city.net.roads)
      if (road.name === r.name)
        walkLine(road.pts, road.length, 1, 1, 1, (cx, cz, a) => {
          const same = Math.cos(a - hit.angle) > 0 ? side : -side;
          const o = (road.width / 2 - 1.5) * same;
          const px = cx - Math.sin(a) * o, pz = cz + Math.cos(a) * o, d = Math.hypot(px - x, pz - z);
          if (d < 110 && clearOfCrossings(this.city.net, road, px, pz, 2))
            spots.push({ x: px, z: pz, a: road.oneway === -1 || (road.oneway === 0 && same < 0) ? a + Math.PI : a, d });
        });
    spots.sort((a, b) => a.d - b.d);
    const placed: Vehicle[] = [];
    for (const kind of ['taxi', 'moto', 'bici', 'auto', 'colectivo', 'camion'] as VehicleKind[]) {
      const need = SPECS[kind].length / 2 + 1;
      const p = spots.find((s) => s.d > 3.5 && placed.every((v) => Math.hypot(v.x - s.x, v.z - s.z) > v.spec.length / 2 + need)
        && spots.some((e) => Math.hypot(e.x - s.x - Math.cos(s.a) * need, e.z - s.z - Math.sin(s.a) * need) < 1)
        && spots.some((e) => Math.hypot(e.x - s.x + Math.cos(s.a) * need, e.z - s.z + Math.sin(s.a) * need) < 1));
      if (p) placed.push(this.add(new Vehicle(kind, 0, p.x, p.z, p.a)));
    }
  }

  /** Vehicles within reach of the player, as of the last update. */
  get close(): readonly Vehicle[] { return this.near; }

  nearest(x: number, z: number, within: number): Vehicle | null {
    let best: Vehicle | null = null, d = within;
    for (const v of this.near) {
      const e = v.distance(x, z);
      if (e < d) { d = e; best = v; }
    }
    return best;
  }

  /** Call once per frame: hides what is far and keeps the list used for contacts. */
  update(x: number, z: number): void {
    this.near = [];
    for (const v of this.all) {
      const d = Math.hypot(v.x - x, v.z - z);
      v.mesh.visible = !v.rig && d < SHOW;
      v.mesh.geometry = v.mesh.userData[d < 38 ? 'near' : 'far'];
      v.mesh.castShadow = d < 95;
      if (d < 30) this.near.push(v);
    }
  }

  /** Pushes a circle out of the vehicles around, nudging light ones along. */
  push(x: number, z: number, r: number, self: Vehicle | null, mass: number): [number, number] | null {
    let px = x, pz = z;
    for (const v of this.near) {
      if (v === self || Math.hypot(v.x - px, v.z - pz) > v.spec.length / 2 + r + 1) continue;
      const c = Math.cos(v.heading), s = Math.sin(v.heading);
      for (const [o, vr] of hull(v.spec)) {
        const qx = v.x + c * o, qz = v.z + s * o, d = Math.hypot(px - qx, pz - qz);
        if (d >= r + vr || d < 1e-6) continue;
        const over = r + vr - d, nx = (px - qx) / d, nz = (pz - qz) / d;
        const give = self ? (mass / (mass + v.spec.mass)) * 0.8 : 0;
        px += nx * over * (1 - give);
        pz += nz * over * (1 - give);
        if (give) {
          if (v.driver) v.driver.stun = 2.5;
          v.x -= nx * over * give;
          v.z -= nz * over * give;
          for (const [o2, r2] of hull(v.spec)) {
            const w = this.city.collision.push(v.x + c * o2, v.z + s * o2, r2);
            if (w) { v.x += w[0]; v.z += w[1]; }
          }
          v.place(this.city.height(v.x, v.z));
        }
      }
    }
    return px !== x || pz !== z ? [px - x, pz - z] : null;
  }

  drive(v: Vehicle, c: Controls, dt: number): number {
    const { x, z } = v;
    stepVehicle(v, v.spec, c, dt);
    const hit = collideVehicle(v, v.spec, (px, pz, r) => {
      const a = this.city.collision.push(px, pz, r);
      const b = this.push(px + (a?.[0] ?? 0), pz + (a?.[1] ?? 0), r, v, v.spec.mass);
      return a || b ? [(a?.[0] ?? 0) + (b?.[0] ?? 0), (a?.[1] ?? 0) + (b?.[1] ?? 0)] : null;
    });
    if (!this.city.ready(v.x, v.z) || !this.city.inside(v.x, v.z)) {
      v.x = x;
      v.z = z;
      v.speed = 0;
    }
    return hit;
  }

  enter(v: Vehicle): Rig {
    v.driver = null;
    v.rig = new Rig(v.kind, v.paint);
    this.group.add(v.rig.group);
    v.mesh.visible = false;
    return v.rig;
  }

  leave(v: Vehicle): void {
    if (!v.rig) return;
    this.group.remove(v.rig.group);
    v.rig.dispose();
    v.rig = null;
    v.speed = v.steer = 0;
    v.place(this.city.height(v.x, v.z));
  }
}
