import * as THREE from 'three';
import { hash2 } from '../map/geo';
import { type Road, type RoadNetwork, walkLine } from '../map/roads';
import { world } from './materials';

export interface Lamp {
  x: number;
  z: number;
  /** Direction of the street. */
  angle: number;
  /** Pole at the kerb of an avenue, or lantern on a cable across a narrow street. */
  hung: boolean;
  /** Side of the carriageway, for poles. */
  side: 1 | -1;
  width: number;
}

/** Street lights of one tile, white as the LED lanterns the City has fitted everywhere. Their exact position is invented, their kind follows the street. */
export function lampsOf(net: RoadNetwork, roads: Road[], ox: number, oz: number, size: number, clear: (r: Road, x: number, z: number) => boolean): Lamp[] {
  const res: Lamp[] = [];
  for (const r of roads) {
    if (r.cls === 'service' || r.length < 25) continue;
    const hung = r.width < 10.5;
    let n = 0;
    walkLine(r.pts, r.length, 9, hung ? 29 : 15, 5, (cx, cz, angle) => {
      const side = n++ % 2 ? 1 : -1;
      const o = hung ? 0 : (r.width / 2 + 0.55) * side;
      const x = cx - Math.sin(angle) * o, z = cz + Math.cos(angle) * o;
      if (x < ox || z < oz || x >= ox + size || z >= oz + size || !clear(r, x, z)) return;
      if (res.some((l) => Math.hypot(l.x - x, l.z - z) < 11)) return;
      res.push({ x, z, angle, hung, side, width: r.width });
    });
  }
  void net;
  return res;
}

const PX = 1024, SPAN = 620;

/**
 * All the street lighting around the player, painted on one texture seen from above.
 * Every material reads it: hundreds of lamps for the price of one texture lookup.
 */
export class LampMap {
  private el = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private at = { x: Infinity, z: Infinity };
  private lampSpot: HTMLCanvasElement;
  private shopSpot: HTMLCanvasElement;
  dirty = true;

  constructor() {
    this.el.width = this.el.height = PX;
    this.tex = new THREE.CanvasTexture(this.el);
    this.tex.flipY = false;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    world.uLampMap.value = this.tex;
    this.lampSpot = this.spot(23, [[0, 235, 215, 182], [0.25, 178, 163, 138], [0.55, 98, 90, 77], [0.8, 38, 35, 31], [1, 0, 0, 0]]);
    this.shopSpot = this.spot(7, [[0, 135, 112, 78], [0.5, 54, 44, 30], [1, 0, 0, 0]]);
  }

  private spot(radius: number, stops: number[][]): HTMLCanvasElement {
    const c = document.createElement('canvas'), r = Math.ceil((radius * PX) / SPAN);
    c.width = c.height = r * 2;
    const g = c.getContext('2d')!, grad = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, ...rgb] of stops) grad.addColorStop(at, `rgb(${rgb.join()})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, r * 2, r * 2);
    return c;
  }

  update(x: number, z: number, lamps: Iterable<Lamp>, shops: Iterable<[number, number]>): void {
    if (!this.dirty && Math.hypot(x - this.at.x, z - this.at.z) < 60) return;
    this.dirty = false;
    this.at = { x, z };
    const c = this.el.getContext('2d')!, k = PX / SPAN;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, PX, PX);
    c.globalCompositeOperation = 'lighter';
    const put = (img: HTMLCanvasElement, px: number, pz: number) =>
      c.drawImage(img, (px - x) * k + PX / 2 - img.width / 2, (pz - z) * k + PX / 2 - img.height / 2);
    for (const l of lamps) {
      // The arm carries the lantern over the carriageway.
      const o = l.hung ? 0 : -1.9 * l.side;
      if (hash2(l.x * 10, l.z * 10) > 0.02) put(this.lampSpot, l.x - Math.sin(l.angle) * o, l.z + Math.cos(l.angle) * o);
    }
    for (const [sx, sz] of shops) put(this.shopSpot, sx, sz);
    this.tex.needsUpdate = true;
    world.uLampArea.value.set(x, z, SPAN);
  }
}
