import * as THREE from 'three';
import { world } from '../world/materials';
import type { Fires } from './fires';
import { poolRadius } from './fires';

const PX = 512, SPAN = 170, MOST = 200;
/** Height that full green stands for, m: same number in materials.ts. */
const TALL = 14;

interface Site { x: number; z: number; r: number; k: number; h: number; wide: number }

/** Scorched ground and blackened walls, painted on one small picture seen from above that the materials read. */
export class Soot {
  private el = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private sites: Site[] = [];
  private of = new WeakMap<object, Site>();
  private at = { x: Infinity, z: Infinity };
  private next = 0;
  private dirty = false;
  private spots: HTMLCanvasElement[];

  constructor() {
    this.el.width = this.el.height = PX;
    this.tex = new THREE.CanvasTexture(this.el);
    this.tex.flipY = this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.spots = [(v: number) => `rgba(255,0,0,${v})`, (v: number) => `rgba(0,255,0,${v})`].map((rgb) => {
      const c = document.createElement('canvas'), q = c.getContext('2d')!, g = (c.width = c.height = 64, q.createRadialGradient(32, 32, 0, 32, 32, 32));
      for (const [a, v] of [[0, 1], [0.55, 0.92], [0.8, 0.45], [1, 0]]) g.addColorStop(a, rgb(v));
      q.fillStyle = g;
      q.fillRect(0, 0, 64, 64);
      return c;
    });
  }

  private mark(id: object, x: number, z: number, r: number, k: number, h: number, wide: number): void {
    let s = this.of.get(id);
    if (!s || Math.hypot(s.x - x, s.z - z) > 1.2) {
      s = { x, z, r: 0, k: 0, h: 0, wide: 0 };
      this.of.set(id, s);
      this.sites.push(s);
      if (this.sites.length > MOST) this.sites.shift();
    }
    if (r > s.r + 0.05 || k > s.k + 0.02 || h > s.h + 0.1) { Object.assign(s, { r: Math.max(r, s.r), k: Math.max(k, s.k), h: Math.max(h, s.h), wide: Math.max(wide, s.wide) }); this.dirty = true; }
  }

  update(dt: number, fires: Fires, x: number, z: number): void {
    if ((this.next -= dt) < 0) {
      this.next = 0.5;
      for (const s of fires.sources) {
        const id = s.fire ? (fires.sources.filter((o) => o.fire === s.fire).length > 1 ? s : s.fire.fuel.id) : null;
        if (!id || !s.fire) continue;
        const f = s.fire, v = f.fuel.vehicle;
        // A long vehicle leaves one mark along its length, in pieces.
        const key = v ? this.piece(v, Math.round(v.local(s.x, s.z)[0] / 2)) : id;
        this.mark(key, s.x, s.z, (v ? 1.3 : 0.7) + f.fuel.r * 0.8 * Math.sqrt(f.most), Math.min(0.95, 0.35 + f.most * 1.1), Math.min(13, s.y + s.tall * 1.25), s.r + 1.6 + s.tall * 0.22);
      }
      for (const p of fires.pools) if (p.lit) this.mark(p, p.x, p.z, poolRadius(p.litres) * 1.15 + 0.1, 0.75, 1.2, poolRadius(p.litres) + 0.6);
      if (Math.hypot(x - this.at.x, z - this.at.z) > 35 && this.sites.length) this.dirty = true;
      if (this.dirty) this.paint(x, z);
    }
  }

  private pieces = new WeakMap<object, Map<number, object>>();
  private piece(v: object, n: number): object {
    let m = this.pieces.get(v);
    if (!m) this.pieces.set(v, (m = new Map()));
    return m.get(n) ?? m.set(n, {}).get(n)!;
  }

  private paint(x: number, z: number): void {
    const c = this.el.getContext('2d')!, k = PX / SPAN;
    this.dirty = false;
    this.at = { x, z };
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, PX, PX);
    c.globalCompositeOperation = 'lighten';
    for (const s of this.sites) {
      const px = (s.x - x) * k + PX / 2, pz = (s.z - z) * k + PX / 2;
      for (const [img, r, a] of [[this.spots[0], s.r * 1.35, s.k], [this.spots[1], s.wide * 1.3, s.h / TALL]] as const) {
        c.globalAlpha = Math.min(1, a);
        c.drawImage(img, px - r * k, pz - r * k, 2 * r * k, 2 * r * k);
      }
    }
    this.tex.needsUpdate = true;
    world.uSootMap.value = this.tex;
    world.uSootArea.value.set(x, z, SPAN);
  }
}
