import * as THREE from 'three';
import type { Poly, TileData } from '../map/types';
import { world } from './materials';
import { houseColour } from './tileMesh';

const PX = 1024, SPAN = 240, TALLEST = 45;
/** Distances from the kerb at which the gutter map steps down, m. */
const SHORE = [0.25, 0.45, 0.7, 0.95, 1.25, 1.6];

interface Shapes { kerbs: Path2D; houses: { path: Path2D; colour: string; height: string }[] }

/** What the ground needs to know of its surroundings to hold water and to mirror houses. */
export class StreetMap {
  private canvases = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = c.height = PX; return c; });
  private textures: THREE.CanvasTexture[];
  private shapes = new WeakMap<TileData, Shapes>();
  private at = { x: Infinity, z: Infinity };
  dirty = true;

  constructor(private size: number) {
    this.textures = this.canvases.map((c) => {
      const t = new THREE.CanvasTexture(c);
      t.flipY = t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      return t;
    });
    world.uReliefMap.value = this.textures[0];
    world.uHouseMap.value = this.textures[1];
  }

  /** Outlines in metres from the corner of the tile; worked out once. */
  private of(d: TileData): Shapes {
    let s = this.shapes.get(d);
    if (s) return s;
    const end = this.size * 100, fill = (p: Poly) => {
      const path = new Path2D();
      for (const r of p) { for (let k = 0; k < r.length; k += 2) path.lineTo(r[k] / 100, r[k + 1] / 100); path.closePath(); }
      return path;
    };
    const kerbs = new Path2D();
    for (const ring of (d.r ?? []).flat())
      for (let k = 0, n = ring.length; k < n; k += 2) {
        const ax = ring[k], az = ring[k + 1], bx = ring[(k + 2) % n], bz = ring[(k + 3) % n];
        // Where a street is cut by the edge of the tile there is no kerb.
        if ((ax === bx && (ax === 0 || ax === end)) || (az === bz && (az === 0 || az === end))) continue;
        kerbs.moveTo(ax / 100, az / 100);
        kerbs.lineTo(bx / 100, bz / 100);
      }
    s = { kerbs, houses: (d.b ?? []).map((b) => ({
      path: fill(b.p), colour: `#${houseColour(b.c).toString(16).padStart(6, '0')}`,
      height: `rgb(0,${Math.round((Math.min(TALLEST, b.h + 1) / TALLEST) * 255)},0)`,
    })) };
    this.shapes.set(d, s);
    return s;
  }

  update(x: number, z: number, tiles: Iterable<{ i: number; j: number; data: TileData }>): void {
    if (!this.dirty && Math.hypot(x - this.at.x, z - this.at.z) < 25) return;
    this.dirty = false;
    this.at = { x, z };
    const k = PX / SPAN, [relief, house] = this.canvases.map((c) => c.getContext('2d')!), half = SPAN / 2;
    for (const c of [relief, house]) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = '#000';
      c.fillRect(0, 0, PX, PX);
    }
    relief.globalCompositeOperation = 'lighter';
    relief.lineCap = 'round';
    const kerbs = new Path2D();
    for (const t of tiles) {
      const ox = t.i * this.size, oz = t.j * this.size;
      if (ox > x + half || oz > z + half || ox + this.size < x - half || oz + this.size < z - half) continue;
      const s = this.of(t.data);
      for (const c of [relief, house]) c.setTransform(k, 0, 0, k, (ox - x + half) * k, (oz - z + half) * k);
      kerbs.addPath(s.kerbs, new DOMMatrix([1, 0, 0, 1, ox, oz]));
      for (const b of s.houses) {
        relief.fillStyle = b.height;
        relief.fill(b.path, 'evenodd');
        house.fillStyle = b.colour;
        house.fill(b.path, 'evenodd');
      }
    }
    relief.setTransform(k, 0, 0, k, (half - x) * k, (half - z) * k);
    relief.strokeStyle = `rgb(${Math.floor(255 / SHORE.length)},0,0)`;
    for (const d of SHORE) { relief.lineWidth = d * 2; relief.stroke(kerbs); }
    for (const t of this.textures) t.needsUpdate = true;
    world.uStreetArea.value.set(x, z, SPAN);
  }
}
