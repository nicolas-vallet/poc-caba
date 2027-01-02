import * as THREE from 'three';
import { inPoly, inRing } from '../map/geo';
import { type Road, RoadNetwork } from '../map/roads';
import type { MapIndex, RoadTuple, Service, Station, TileData } from '../map/types';
import type { BusData } from '../vehicles/buses';
import { CollisionWorld } from './collision';
import { type Prop, Props } from './props';
import { LampMap } from './lamps';
import { StreetMap } from './streetMap';
import { buildTile, disposeTile, KERB, type TileMesh } from './tileMesh';

const LOAD = 520, DROP = 700, PARALLEL = 6;
/** Small scenery is drawn at least that far, m. */
const SMALL = 40;

interface Tile { i: number; j: number; data: TileData; mesh: TileMesh }

/** Streams the map around the player, so its size has no effect on the frame rate. */
export class City {
  readonly group = new THREE.Group();
  readonly collision = new CollisionWorld();
  readonly props = new Props(this);
  onLoad: (key: string, i: number, j: number, roads: Road[]) => void = () => {};
  onSignal: (x: number, z: number) => void = () => {};
  onZebra: (x: number, z: number) => void = () => {};
  onDrop: (key: string) => void = () => {};
  private tiles = new Map<string, Tile>();
  private known: Set<string>;
  private pending = new Set<string>();
  private queue: { key: string; i: number; j: number; data: TileData }[] = [];
  private lampMap = new LampMap();
  private streetMap: StreetMap;
  /** Distance up to which tiles show balconies, full trees and grass. */
  detail = 60;
  private roadsIn = new Map<string, Road[]>();

  private constructor(readonly index: MapIndex, readonly net: RoadNetwork, readonly buses: BusData, readonly stations: Station[], readonly services: Service[], readonly police: Station[], private base: string) {
    this.streetMap = new StreetMap(index.tile);
    this.known = new Set(index.tiles.map(([i, j]) => `${i}_${j}`));
    for (const r of net.roads) {
      const keys = new Set<string>();
      for (let k = 2; k < r.pts.length; k += 2) {
        const n = Math.ceil(Math.hypot(r.pts[k] - r.pts[k - 2], r.pts[k + 1] - r.pts[k - 1]) / 20) || 1;
        for (let s = 0; s <= n; s++)
          keys.add(this.key(r.pts[k - 2] + ((r.pts[k] - r.pts[k - 2]) * s) / n, r.pts[k - 1] + ((r.pts[k + 1] - r.pts[k - 1]) * s) / n));
      }
      for (const k of keys) this.roadsIn.set(k, [...(this.roadsIn.get(k) ?? []), r]);
    }
    // In small squares: with two huge triangles the depth is so coarse that it covers the streets from some angles.
    const base0 = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000, 60, 60), new THREE.MeshStandardMaterial({ color: 0x5f5b54, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 }));
    base0.rotation.x = -Math.PI / 2;
    base0.position.y = -0.3;
    this.group.add(base0);
  }

  /** Plain shapes for a small picture seen from (x, z), such as a mirror: no grass, simple trees, little furniture. Returns what puts all back. */
  thin(x: number, z: number): () => void {
    const turned: THREE.Object3D[] = [], set = (o: THREE.Object3D, on: boolean) => { if (o.visible !== on) { o.visible = on; turned.push(o); } };
    for (const t of this.tiles.values()) {
      for (const o of t.mesh.near) set(o, false);
      for (const o of t.mesh.far) set(o, true);
      for (const o of t.mesh.small) if (Math.hypot(o.x - x, o.z - z) > t.mesh.reach + 22) set(o.object, false);
    }
    return () => { for (const o of turned) o.visible = !o.visible; };
  }

  static async load(base: string): Promise<City> {
    const get = async (f: string) => {
      const r = await fetch(`${base}/${f}`);
      if (!r.ok) throw new Error(`${f} : ${r.status}`);
      return r.json();
    };
    const [index, roads, buses, stations, services, police] = await Promise.all([get('index.json') as Promise<MapIndex>, get('roads.json') as Promise<RoadTuple[]>, get('buses.json') as Promise<BusData>, get('stations.json') as Promise<Station[]>, get('services.json') as Promise<Service[]>, get('police.json') as Promise<Station[]>]);
    return new City(index, new RoadNetwork(roads), buses, stations, services, police, base);
  }

  private key(x: number, z: number): string {
    return `${Math.floor(x / this.index.tile)}_${Math.floor(z / this.index.tile)}`;
  }

  private distance(i: number, j: number, x: number, z: number): number {
    const s = this.index.tile;
    return Math.hypot(Math.max(i * s - x, 0, x - (i + 1) * s), Math.max(j * s - z, 0, z - (j + 1) * s));
  }

  /** Call once per frame: starts downloads, builds at most one tile, drops far ones. */
  update(x: number, z: number): void {
    const wanted = this.index.tiles
      .map(([i, j]) => ({ i, j, key: `${i}_${j}`, d: this.distance(i, j, x, z) }))
      .filter((t) => t.d < LOAD && !this.tiles.has(t.key) && !this.pending.has(t.key))
      .sort((a, b) => a.d - b.d);
    for (const t of wanted) {
      if (this.pending.size - this.queue.length >= PARALLEL) break;
      this.pending.add(t.key);
      fetch(`${this.base}/tiles/${t.key}.json`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${t.key} : ${r.status}`))))
        .then((data: TileData) => this.queue.push({ key: t.key, i: t.i, j: t.j, data }))
        .catch((e) => {
          console.warn('Tuile indisponible, nouvel essai', e);
          setTimeout(() => this.pending.delete(t.key), 3000);
        });
    }
    this.queue.sort((a, b) => this.distance(a.i, a.j, x, z) - this.distance(b.i, b.j, x, z));
    const next = this.queue.shift();
    if (next) {
      const { key, i, j, data } = next;
      this.pending.delete(key);
      const roads = this.roadsIn.get(key) ?? [];
      const mesh = buildTile(key, i, j, this.index.tile, data, this.net, roads, this.collision, this.props);
      this.group.add(mesh.group);
      this.tiles.set(key, { i, j, data, mesh });
      this.lampMap.dirty = this.streetMap.dirty = true;
      this.onLoad(key, i, j, roads);
      for (const f of data.f ?? []) if (f[3] === 'light') this.onSignal(i * this.index.tile + f[0] / 100, j * this.index.tile + f[1] / 100);
      for (const [a, b] of data.x ?? []) this.onZebra(i * this.index.tile + a / 100, j * this.index.tile + b / 100);
    }
    for (const t of this.tiles.values()) {
      const close = this.distance(t.i, t.j, x, z) < this.detail;
      for (const o of t.mesh.near) o.visible = close;
      for (const o of t.mesh.far) o.visible = !close;
      const r = t.mesh.reach, far = Math.max(SMALL, this.detail * 0.85);
      for (const o of t.mesh.small) o.object.visible = Math.hypot(Math.max(0, Math.abs(x - o.x) - r), Math.max(0, Math.abs(z - o.z) - r)) < far;
    }
    const near = [...this.tiles.values()].filter((t) => this.distance(t.i, t.j, x, z) < 320);
    this.lampMap.update(x, z, near.flatMap((t) => t.mesh.lamps), near.flatMap((t) => t.mesh.shops));
    this.streetMap.update(x, z, near);
    for (const [key, t] of this.tiles)
      if (this.distance(t.i, t.j, x, z) > DROP) {
        this.group.remove(t.mesh.group);
        disposeTile(t.mesh.group);
        this.collision.remove(key);
        this.props.drop(key);
        this.tiles.delete(key);
        this.onDrop(key);
      }
  }

  /** Fronts of the shops within r metres: the same objects each time. */
  shops(x: number, z: number, r: number): [number, number][] {
    const res: [number, number][] = [];
    for (const t of this.tiles.values()) if (this.distance(t.i, t.j, x, z) < r) for (const s of t.mesh.shops) if (Math.hypot(s[0] - x, s[1] - z) < r) res.push(s);
    return res;
  }

  /** A street lamp that has fallen lights nothing any more. */
  putOut(p: Prop): void {
    if (!p.lamp) return;
    for (const t of this.tiles.values()) { const i = (t.mesh.lamps as object[]).indexOf(p.lamp); if (i >= 0) t.mesh.lamps.splice(i, 1); }
    this.lampMap.dirty = true;
  }

  /** True once every tile within `r` metres is built. */
  ready(x: number, z: number, r = 20): boolean {
    for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r]]) {
      const k = this.key(x + dx, z + dz);
      if (this.known.has(k) && !this.tiles.has(k)) return false;
    }
    return true;
  }

  get loaded(): number { return this.tiles.size; }
  get busy(): boolean { return this.pending.size > 0; }

  inside(x: number, z: number): boolean {
    return this.index.limit.some((r) => inRing(r, x, z));
  }

  onRoad(x: number, z: number): boolean {
    const t = this.tiles.get(this.key(x, z));
    if (!t) return false;
    const s = this.index.tile;
    return (t.data.r ?? []).some((p) => inPoly(p, (x - t.i * s) * 100, (z - t.j * s) * 100));
  }

  height(x: number, z: number): number {
    return this.onRoad(x, z) ? 0 : KERB;
  }
}
