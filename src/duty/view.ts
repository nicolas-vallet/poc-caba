import * as THREE from 'three';
import type { Overlay } from '../ui/map';
import { type Duty, NAMES } from './duty';
import { COLOUR, shield } from './shield';
import type { Job } from './site';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const put = (id: string, t: string) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
const distance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);
const SEEN = 110;

/** What the player sees of the service: posts, arrow, ring, panel, and the darkness of a flat one visits. */
export class DutyView {
  readonly group = new THREE.Group();
  private arrow: THREE.Mesh;
  private ring: THREE.Mesh;
  private shaft: THREE.Mesh;
  private posts: { o: THREE.Group; i: number }[] = [];
  private clock = 0;

  constructor(private duty: Duty) {
    const paint = (opacity: number) => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide });
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 4).rotateX(Math.PI), paint(1));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), paint(0.85));
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 9, 64, 1, true).translate(0, 4.5, 0), paint(0.15));
    this.group.add(this.arrow, this.ring, this.shaft);
    duty.posts.forEach((p, i) => {
      const el = document.createElement('canvas');
      el.width = el.height = 128;
      shield(el.getContext('2d')!, p.role, 64, 58, 46);
      const map = new THREE.CanvasTexture(el), o = new THREE.Group(), s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, color: 0xd8d8d8 }));
      map.colorSpace = THREE.SRGBColorSpace;
      s.scale.setScalar(0.9);
      s.position.y = 2.8;
      o.add(s, new THREE.Mesh(new THREE.RingGeometry(1.1, 1.2, 48).rotateX(-Math.PI / 2).translate(0, 0.03, 0), new THREE.MeshBasicMaterial({ color: COLOUR[p.role], transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })));
      this.group.add(o);
      this.posts.push({ o, i });
    });
    duty.onJob = (j) => this.show(j);
  }

  private shown: THREE.Object3D | null = null;
  /** The hose or the stretcher of the job. */
  private show(j: Job | null): void {
    if (this.shown) this.group.remove(this.shown);
    this.shown = j && 'group' in j ? (j.group as THREE.Object3D) : null;
    if (this.shown) this.group.add(this.shown);
  }

  /** Every frame. */
  update(dt: number, x: number, z: number, height: (x: number, z: number) => number): void {
    const { duty } = this, j = duty.job, g = j?.goal ?? null, colour = duty.role ? COLOUR[duty.role] : '#ffffff';
    this.clock += dt;
    for (const { o, i } of this.posts) {
      const p = duty.posts[i];
      o.visible = !j && p.role !== duty.role && Math.hypot(p.x - x, p.z - z) < SEEN;
      if (o.visible) o.position.set(p.x, height(p.x, p.z), p.z);
    }
    this.arrow.visible = !!g && !g.r && Math.hypot(g.x - x, g.z - z) > 2.5;
    if (g) this.arrow.position.set(g.x, 3.1 + Math.sin(this.clock * 4) * 0.08, g.z);
    this.arrow.rotation.y = this.clock * 2;
    this.ring.visible = this.shaft.visible = !!g?.r;
    if (g?.r) for (const o of [this.ring, this.shaft]) { o.position.set(g.x, o === this.ring ? 0.17 : 0, g.z); o.scale.set(g.r, 1, g.r); }
    for (const o of [this.arrow, this.ring, this.shaft]) (o.material as THREE.MeshBasicMaterial).color.set(colour);
    $('dark').hidden = !this.away;
  }

  /** Inside a building, where nothing is drawn. */
  get away(): boolean { const j = this.duty.job; return !!j && 'away' in j && (j.away as number) > 0; }

  /** A few times per second. */
  hud(x: number, z: number): void {
    const { duty } = this, { role, job: j, guide } = duty;
    $('duty').hidden = !role;
    if (!role) return;
    $('duty').style.borderLeftColor = COLOUR[role];
    put('duty-title', j ? j.title : `Service : ${NAMES[role]}`);
    put('duty-order', j ? j.order : 'En attente d\'un appel, au volant');
    const s = duty.limit ?? j?.time ?? null, t = s === null ? '' : `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
    const d = j?.goal ? distance(guide.left > 30 ? guide.left : Math.hypot(j.goal.x - x, j.goal.z - z)) : '';
    put('duty-left', [d, t && (duty.limit !== null ? `${t} pour arriver` : `perdu de vue dans ${t}`)].filter(Boolean).join(', '));
    $('duty-left').className = s !== null && (duty.limit === null || s < 20) ? 'short' : '';
    $('duty-gauge').hidden = !j?.gauge;
    if (!j?.gauge) return;
    put('duty-label', j.gauge.label);
    ($('duty-meter') as HTMLMeterElement).value = j.gauge.value;
  }

  overlay(): Overlay | null {
    const { duty } = this, g = duty.job?.goal;
    return duty.role ? { way: duty.guide.way, goal: g ? { x: g.x, z: g.z } : null, dots: [] } : null;
  }
}
