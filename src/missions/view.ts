import * as THREE from 'three';
import { pesos } from '../taxi/fare';
import type { Overlay } from '../ui/map';
import type { Missions } from './missions';

const RED = 0xe2492f;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Writes only what changes: the page is laid out again otherwise. */
const put = (id: string, t: string) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
const distance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);

/** What the player sees of a mission: arrows and a ring in the street, orders, words, marks on the maps. */
export class MissionView {
  readonly group = new THREE.Group();
  private arrow: THREE.Mesh;
  private ring: THREE.Mesh;
  private shaft: THREE.Mesh;
  private clock = 0;

  constructor(private missions: Missions) {
    const paint = (opacity: number) => new THREE.MeshBasicMaterial({ color: RED, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide });
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 4).rotateX(Math.PI), paint(1));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), paint(0.85));
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 9, 64, 1, true).translate(0, 4.5, 0), paint(0.15));
    this.group.add(this.arrow, this.ring, this.shaft);
  }

  /** Every frame. */
  update(dt: number, x: number, z: number): void {
    const m = this.missions, g = m.goal;
    this.clock += dt;
    const over = m.phase === 'idle' ? m.contacts().find((c) => Math.hypot(c.x - x, c.z - z) < 120) : g && !g.r ? g : null;
    this.arrow.visible = !!over;
    if (over) {
      const s = m.current;
      this.arrow.position.set(over.x, (s?.type === 'tail' ? 3 : s && s.type !== 'talk' ? 4.1 : 2.4) + Math.sin(this.clock * 4) * 0.08, over.z);
      this.arrow.rotation.y = this.clock * 2;
    }
    this.ring.visible = this.shaft.visible = !!g?.r;
    if (g?.r) for (const o of [this.ring, this.shaft]) { o.position.set(g.x, o === this.ring ? 0.17 : 0, g.z); o.scale.set(g.r, 1, g.r); }
    const line = m.speech;
    $('speech').hidden = !line;
    if (line) {
      put('speaker', m.phone && line.who !== 'yo' ? `${m.name(line.who)}, au téléphone` : m.name(line.who));
      put('es', line.es);
      put('fr', line.fr);
      $('yes').hidden = $('no').hidden = !m.asks;
      $('more').hidden = m.asks || !m.talking;
    }
    $('failed').hidden = m.phase !== 'failed';
    if (m.phase === 'failed') put('why', m.reason);
  }

  /** A few times per second: title, order, what is left of the time and of the load. */
  hud(x: number, z: number): void {
    const m = this.missions, a = m.active, s = m.current;
    $('mission').hidden = !a || !s;
    if (!a || !s) return;
    const g = m.goal;
    put('title', a.title);
    put('order-now', m.order);
    const t = m.time === null ? '' : `${Math.floor(Math.max(0, m.time) / 60)}:${String(Math.floor(Math.max(0, m.time) % 60)).padStart(2, '0')}`;
    const d = g ? distance(m.aboard && m.guide.left > 30 ? m.guide.left : Math.hypot(g.x - x, g.z - z)) : '';
    put('left', m.away !== null ? `Trop loin : ${Math.ceil(m.away)} s` : [d, t && `${t} restantes`].filter(Boolean).join(', '));
    $('left').className = m.away !== null || (m.time !== null && m.time < 60) ? 'short' : '';
    $('load').hidden = !a.cargo;
    $('notice').hidden = s.type !== 'tail';
    ($('doubt') as HTMLMeterElement).value = m.doubt;
    ($('cargo') as HTMLMeterElement).value = m.cargo;
  }

  overlay(): Overlay {
    const m = this.missions, g = m.goal;
    return { way: m.guide.way, goal: g, dots: [], jobs: m.phase === 'idle' ? m.contacts().map((c) => ({ x: c.x, z: c.z, letter: m.name(c.mission.contact, c.mission)[0] })) : [] };
  }

  /** Words for the end of a mission. */
  static paid(title: string, pay: number, cash: number): string { return `${title} : ${pesos(pay)} de plus. En poche ${pesos(cash)}`; }
}
