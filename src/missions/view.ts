import * as THREE from 'three';
import type { Figure } from '../player/player';
import { pesos } from '../taxi/fare';
import { finish, STEEL, tube } from '../vehicles/shapes';
import { materials } from '../world/materials';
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
  /** The can of petrol, in the hand or on the pavement. */
  private can = new THREE.Group();

  constructor(private missions: Missions) {
    const paint = (opacity: number) => new THREE.MeshBasicMaterial({ color: RED, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide });
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 4).rotateX(Math.PI), paint(1));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), paint(0.85));
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 9, 64, 1, true).translate(0, 4.5, 0), paint(0.15));
    for (const g of [finish(new THREE.BoxGeometry(0.22, 0.3, 0.14).translate(0, 0.15, 0), 0xb3261a), tube([-0.08, 0.35, 0], [0.06, 0.35, 0], 0.014, 0xb3261a), tube([0.08, 0.29, 0], [0.15, 0.37, 0], 0.018, 0x1a1a1a, STEEL)]) { const o = new THREE.Mesh(g, materials.solid); o.castShadow = true; this.can.add(o); }
    this.group.add(this.arrow, this.ring, this.shaft);
  }

  /** Every frame. `figure` is the player, and `busy` whether the key that pours is down. */
  update(dt: number, x: number, z: number, figure: Figure, busy: boolean): void {
    const { can } = this.missions;
    if (can && can !== 'held') { figure.hold(null); this.can.position.set(can.x, 0.15, can.z); this.can.rotation.set(0, -can.angle, 0); this.group.add(this.can); }
    else if (can) { figure.hold(this.can); this.can.rotation.z = 0; if (busy && this.missions.act && this.missions.work !== null) figure.tip(this.clock); }
    else { figure.hold(null); this.can.removeFromParent(); }
    const m = this.missions, g = m.goal;
    this.clock += dt;
    const over = m.phase === 'idle' ? m.contacts().find((c) => Math.hypot(c.x - x, c.z - z) < 120) : g && !g.r ? g : null;
    this.arrow.visible = !!over;
    if (over) {
      const s = m.current;
      this.arrow.position.set(over.x, (s?.type === 'take' ? 1.1 : s?.type === 'tail' || s?.type === 'burn' ? 3 : s && s.type !== 'talk' ? 4.1 : 2.4) + Math.sin(this.clock * 4) * 0.08, over.z);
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
    put('left', m.gap ? (m.gap[0] < m.gap[1] ? `${distance(m.gap[0])} du feu, ${distance(m.gap[1])} à atteindre` : '') : m.away !== null ? `Trop loin : ${Math.ceil(m.away)} s` : [d, t && `${t} restantes`].filter(Boolean).join(', '));
    $('left').className = m.away !== null || (m.time !== null && m.time < 60) ? 'short' : '';
    $('load').hidden = !a.cargo;
    $('task').hidden = m.work === null;
    ($('work') as HTMLMeterElement).value = m.work ?? 0;
    $('notice').hidden = s.type !== 'tail';
    ($('doubt') as HTMLMeterElement).value = m.doubt;
    ($('cargo') as HTMLMeterElement).value = m.cargo;
  }

  overlay(): Overlay {
    const m = this.missions, g = m.goal;
    return { way: m.guide.way, goal: g, dots: [], jobs: m.phase === 'idle' ? m.contacts().map((c) => ({ x: c.x, z: c.z, letter: m.name(c.mission.contact, c.mission)[0] })) : [] };
  }

  /** Words for the end of a mission. */
  static paid(title: string, pay: number, cash: number, less: string[]): string { return `${title} : ${pesos(pay)} de plus. En poche ${pesos(cash)}${less.length ? `. Paie réduite : ${less.join(', ')}` : ''}`; }
}
