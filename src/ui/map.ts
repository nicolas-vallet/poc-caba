import type { Role } from '../duty/site';
import { shield } from '../duty/shield';
import { toLonLat } from '../map/geo';
import { bikeSide, bikeWidth, walkLine } from '../map/roads';
import type { City } from '../world/city';
import { badge } from './services';

const STYLE: Record<string, string> = { primary: '#f3c04b', secondary: '#f0d488', tertiary: '#efe6cc', residential: '#c9ced3' };
/** Colour of the way the player asked for: unlike anything else on the plan. */
const GPS = '#b45cff';
const SCALE = 1; // px per metre in the pre-rendered plan

export interface Route { way: number[]; goal: { x: number; z: number } | null }

/** Drawn over the map: a way to follow, its end, people waiting. */
export interface Overlay { way: number[]; goal: { x: number; z: number } | null; dots: { x: number; z: number }[]; /** People with work to give, shown by their initial. */ jobs?: { x: number; z: number; letter: string }[]; /** The way the player asked for, and the place just clicked. */ gps?: Route | null; pin?: { x: number; z: number } | null }

/** Fires, and the engines on their way. */
export interface Blazes { fires: readonly { x: number; z: number }[]; engines: readonly { x: number; z: number }[] }

/** Round minimap and full-screen plan, both cut from one pre-rendered drawing. */
export class CityMap {
  /** Where one takes up a service, other than the hospitals. */
  posts: readonly { x: number; z: number; name: string; role: Role }[] = [];
  private plan = document.createElement('canvas');
  private x0 = Infinity;
  private z0 = Infinity;
  private x1 = -Infinity;
  private z1 = -Infinity;
  private view = { cx: 0, cz: 0, k: 1 };

  constructor(private city: City, private mini: HTMLCanvasElement, private full: HTMLCanvasElement) {
    for (const r of city.index.limit)
      for (let i = 0; i < r.length; i += 2) {
        this.x0 = Math.min(this.x0, r[i]); this.x1 = Math.max(this.x1, r[i]);
        this.z0 = Math.min(this.z0, r[i + 1]); this.z1 = Math.max(this.z1, r[i + 1]);
      }
    this.plan.width = Math.ceil((this.x1 - this.x0) * SCALE);
    this.plan.height = Math.ceil((this.z1 - this.z0) * SCALE);
    const c = this.plan.getContext('2d')!;
    c.fillStyle = '#2c3138';
    c.fillRect(0, 0, this.plan.width, this.plan.height);
    const path = (p: number[], close: boolean) => {
      c.beginPath();
      for (let i = 0; i < p.length; i += 2) c.lineTo((p[i] - this.x0) * SCALE, (p[i + 1] - this.z0) * SCALE);
      if (close) c.closePath();
    };
    c.fillStyle = '#3a4149';
    for (const r of city.index.hood) { path(r, true); c.fill(); }
    c.fillStyle = '#4f7b4a';
    for (const r of city.index.parks) { path(r, true); c.fill(); }
    c.lineCap = c.lineJoin = 'round';
    const order = ['service', 'residential', 'tertiary', 'secondary', 'primary'];
    for (const r of [...city.net.roads].sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls))) {
      c.strokeStyle = STYLE[r.cls] ?? '#8d949b';
      c.lineWidth = Math.max(3, r.width * 0.9) * SCALE;
      path(r.pts, false);
      c.stroke();
    }
    // Protected cycle lanes, on their side of the street
    c.strokeStyle = '#3fae6a';
    c.lineWidth = 5 * SCALE;
    for (const r of city.net.roads) {
      const side = bikeSide(r) * (r.width / 2 - bikeWidth(r) / 2);
      if (!side) continue;
      const line: number[] = [];
      walkLine(r.pts, r.length, 0, 4, 0, (x, z, a) => line.push(x - Math.sin(a) * side, z + Math.cos(a) * side));
      path(line, false);
      c.stroke();
    }
    c.strokeStyle = '#75aadb';
    c.lineWidth = 5;
    c.setLineDash([16, 10]);
    for (const r of city.index.hood) { path(r, true); c.stroke(); }
  }

  /** White H on blue, and a green ring where ambulances wait. */
  private hospital(c: CanvasRenderingContext2D, x: number, y: number, s: number, ward: boolean): void {
    c.beginPath();
    c.rect(x - s, y - s, 2 * s, 2 * s);
    c.fillStyle = '#1457a8';
    c.strokeStyle = ward ? '#3ddc84' : '#ffffff';
    c.lineWidth = s * 0.3;
    c.fill();
    c.stroke();
    c.fillStyle = '#ffffff';
    c.font = `800 ${s * 1.7}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('H', x, y + s * 0.1);
  }

  private arrow(c: CanvasRenderingContext2D, x: number, y: number, a: number, s: number): void {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.beginPath();
    c.moveTo(s, 0); c.lineTo(-s * 0.7, s * 0.7); c.lineTo(-s * 0.35, 0); c.lineTo(-s * 0.7, -s * 0.7);
    c.closePath();
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#10151b';
    c.lineWidth = 2;
    c.fill();
    c.stroke();
    c.restore();
  }

  /** `at` turns a place of the world into a pixel; `px` is the size of a CSS pixel. */
  private marks(c: CanvasRenderingContext2D, o: Overlay, at: (x: number, z: number) => [number, number], px: number): void {
    c.lineJoin = c.lineCap = 'round';
    for (const [way, ink] of [[o.gps?.way ?? [], GPS], [o.way, '#e2492f']] as const)
      for (const [w, col] of [[9, '#10151b'], [5.5, ink]] as const) {
        c.beginPath();
        for (let i = 0; i < way.length; i += 2) c.lineTo(...at(way[i], way[i + 1]));
        c.lineWidth = w * px;
        c.strokeStyle = col;
        c.stroke();
      }
    for (const [p, col] of [[o.gps?.goal, GPS], [o.pin, '#ffffff']] as const) {
      if (!p) continue;
      const [x, y] = at(p.x, p.z), r = 9 * px;
      c.beginPath();
      c.arc(x, y - 2.2 * r, r, Math.PI * 0.85, Math.PI * 0.15);
      c.lineTo(x, y);
      c.closePath();
      c.fillStyle = col;
      c.strokeStyle = '#10151b';
      c.lineWidth = 2.5 * px;
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(x, y - 2.2 * r, r * 0.35, 0, 7);
      c.fillStyle = '#10151b';
      c.fill();
    }
    for (const [p, r] of [...o.dots.map((d) => [d, 6] as const), ...(o.goal ? [[o.goal, 9] as const] : [])]) {
      c.beginPath();
      c.arc(...at(p.x, p.z), r * px, 0, 7);
      c.fillStyle = '#f6b40e';
      c.strokeStyle = '#10151b';
      c.lineWidth = 2.5 * px;
      c.fill();
      c.stroke();
    }
    for (const j of o.jobs ?? []) {
      const [x, y] = at(j.x, j.z);
      c.beginPath();
      c.arc(x, y, 10 * px, 0, 7);
      c.fillStyle = '#e2492f';
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2.5 * px;
      c.fill();
      c.stroke();
      c.fillStyle = '#ffffff';
      c.font = `800 ${13 * px}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(j.letter, x, y + px);
    }
  }

  private blazes(c: CanvasRenderingContext2D, b: Blazes, at: (x: number, z: number) => [number, number], px: number): void {
    for (const f of b.fires) {
      const [x, y] = at(f.x, f.z), s = 11 * px;
      c.beginPath();
      c.moveTo(x, y - s);
      c.bezierCurveTo(x + s * 0.25, y - s * 0.35, x + s * 0.85, y - s * 0.1, x + s * 0.62, y + s * 0.5);
      c.bezierCurveTo(x + s * 0.4, y + s, x - s * 0.4, y + s, x - s * 0.62, y + s * 0.5);
      c.bezierCurveTo(x - s * 0.8, y, x - s * 0.3, y - s * 0.2, x, y - s);
      c.fillStyle = '#ff6a1a';
      c.strokeStyle = '#10151b';
      c.lineWidth = 2.5 * px;
      c.fill();
      c.stroke();
    }
    for (const e of b.engines) {
      const [x, y] = at(e.x, e.z), s = 6.5 * px;
      c.beginPath();
      c.rect(x - s, y - s, 2 * s, 2 * s);
      c.fillStyle = '#d21f1a';
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2 * px;
      c.fill();
      c.stroke();
    }
  }

  drawMini(x: number, z: number, heading: number, yaw: number, zoom: number, over?: Overlay, blazes?: Blazes): void {
    const el = this.mini, c = el.getContext('2d')!, n = el.width, k = (n / 300) * zoom;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#20242a';
    c.fillRect(0, 0, n, n);
    c.translate(n / 2, n / 2);
    c.rotate(-yaw - Math.PI / 2);
    c.scale(k / SCALE, k / SCALE);
    c.drawImage(this.plan, -(x - this.x0) * SCALE, -(z - this.z0) * SCALE);
    c.setTransform(1, 0, 0, 1, 0, 0);
    const q = -yaw - Math.PI / 2;
    for (const h of this.city.index.hospitals)
      for (const [hx, hz] of h.gate ? [[h.x, h.z], h.gate] : [[h.x, h.z]]) {
        const dx = (hx - x) * k, dz = (hz - z) * k;
        if (Math.hypot(dx, dz) < n / 2 + 12) this.hospital(c, n / 2 + dx * Math.cos(q) - dz * Math.sin(q), n / 2 + dx * Math.sin(q) + dz * Math.cos(q), n * 0.03, h.gate?.[0] === hx);
      }
    for (const s of this.city.services) {
      const dx = (s.x - x) * k, dz = (s.z - z) * k;
      if (Math.hypot(dx, dz) < n / 2 + 10) badge(c, s.kind, n / 2 + dx * Math.cos(q) - dz * Math.sin(q), n / 2 + dx * Math.sin(q) + dz * Math.cos(q), n * 0.034);
    }
    for (const s of this.posts) {
      const dx = (s.x - x) * k, dz = (s.z - z) * k;
      if (Math.hypot(dx, dz) < n / 2 + 10) shield(c, s.role, n / 2 + dx * Math.cos(q) - dz * Math.sin(q), n / 2 + dx * Math.sin(q) + dz * Math.cos(q), n * 0.03);
    }
    if (over || blazes) {
      const q = Math.cos(-yaw - Math.PI / 2) * k, s = Math.sin(-yaw - Math.PI / 2) * k;
      const at = (px: number, pz: number): [number, number] => [n / 2 + (px - x) * q - (pz - z) * s, n / 2 + (px - x) * s + (pz - z) * q];
      // What is off the map shows at its rim.
      const rim = (p: { x: number; z: number }) => { const l = Math.max(1, (Math.hypot(p.x - x, p.z - z) * k) / (n / 2 - 14)); return { x: x + (p.x - x) / l, z: z + (p.z - z) / l }; };
      if (over) this.marks(c, { way: over.way, goal: over.goal && rim(over.goal), dots: over.dots.map(rim), jobs: over.jobs?.map((j) => ({ ...rim(j), letter: j.letter })), gps: over.gps && { way: over.gps.way, goal: over.gps.goal && rim(over.gps.goal) } }, at, n / 300);
      if (blazes) this.blazes(c, { fires: blazes.fires.map(rim), engines: blazes.engines.map(rim) }, at, n / 300);
    }
    this.arrow(c, n / 2, n / 2, heading - yaw - Math.PI / 2, n * 0.05);
    const a = -yaw - Math.PI / 2 - Math.PI / 2, r = n / 2 - 15;
    c.fillStyle = '#10151b';
    c.beginPath();
    c.arc(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r, 12, 0, 7);
    c.fill();
    c.fillStyle = '#fff';
    c.font = '700 15px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('N', n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r + 1);
  }

  drawFull(x: number, z: number, heading: number, stops: { x: number; z: number }[] = [], over?: Overlay, blazes?: Blazes): void {
    const el = this.full, dpr = Math.min(2, devicePixelRatio);
    el.width = el.clientWidth * dpr;
    el.height = el.clientHeight * dpr;
    const c = el.getContext('2d')!;
    const k = Math.min(el.width / (this.x1 - this.x0), el.height / (this.z1 - this.z0)) * 0.94;
    const cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2;
    this.view = { cx, cz, k };
    const px = (v: number) => el.width / 2 + (v - cx) * k, pz = (v: number) => el.height / 2 + (v - cz) * k;
    c.drawImage(this.plan, px(this.x0), pz(this.z0), (this.x1 - this.x0) * k, (this.z1 - this.z0) * k);
    c.fillStyle = '#2f7fd0';
    for (const s of stops) c.fillRect(px(s.x) - 2.5 * dpr, pz(s.z) - 2.5 * dpr, 5 * dpr, 5 * dpr);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 ${11 * dpr}px system-ui, sans-serif`;
    const longest = new Map<string, { l: number; x: number; z: number; a: number }>();
    for (const r of this.city.net.roads) {
      if (!r.name || !['primary', 'secondary', 'tertiary'].includes(r.cls)) continue;
      if ((longest.get(r.name)?.l ?? 0) >= r.length) continue;
      const i = (r.pts.length >> 2) * 2, j = i >= 2 ? i - 2 : i + 2;
      let a = Math.atan2(r.pts[i + 1] - r.pts[j + 1], r.pts[i] - r.pts[j]);
      if (Math.cos(a) < 0) a += Math.PI;
      longest.set(r.name, { l: r.length, x: (r.pts[i] + r.pts[j]) / 2, z: (r.pts[i + 1] + r.pts[j + 1]) / 2, a });
    }
    for (const [name, p] of longest) {
      c.save();
      c.translate(px(p.x), pz(p.z));
      c.rotate(p.a);
      c.lineWidth = 3.5 * dpr;
      c.strokeStyle = 'rgba(18,22,28,.9)';
      c.fillStyle = '#fff';
      c.strokeText(name.replace('Avenida', 'Av.'), 0, 0);
      c.fillText(name.replace('Avenida', 'Av.'), 0, 0);
      c.restore();
    }
    for (const h of this.city.index.hospitals) {
      this.hospital(c, px(h.x), pz(h.z), 8 * dpr, !!h.ward);
      c.font = `600 ${10.5 * dpr}px system-ui, sans-serif`;
      c.lineWidth = 3.5 * dpr;
      c.strokeStyle = 'rgba(18,22,28,.9)';
      c.fillStyle = '#a9d2ff';
      c.strokeText(h.short, px(h.x), pz(h.z) + 17 * dpr);
      c.fillText(h.short, px(h.x), pz(h.z) + 17 * dpr);
    }
    for (const s of this.city.services) badge(c, s.kind, px(s.x), pz(s.z), 7 * dpr);
    for (const s of this.posts) shield(c, s.role, px(s.x), pz(s.z), 8 * dpr);
    if (over) this.marks(c, over, (a, b) => [px(a), pz(b)], dpr);
    if (blazes) this.blazes(c, blazes, (a, b) => [px(a), pz(b)], dpr);
    this.arrow(c, px(x), pz(z), heading, 10 * dpr);
  }

  /** World position under a click on the full-screen plan. */
  pick(e: MouseEvent): { x: number; z: number; lonlat: [number, number] } {
    const r = this.full.getBoundingClientRect(), s = this.full.width / r.width;
    const x = this.view.cx + ((e.clientX - r.left) * s - this.full.width / 2) / this.view.k;
    const z = this.view.cz + ((e.clientY - r.top) * s - this.full.height / 2) / this.view.k;
    return { x, z, lonlat: toLonLat(this.city.index.origin, x, z) };
  }
}
