import * as THREE from 'three';
import type { People } from '../player/people';
import type { Law } from './law';

const $ = (id: string) => document.getElementById(id)!;
const WORDS = ['', 'Signalé', 'Recherché'];

/** A telephone above the head of whoever calls the police, and the state of the alert on the screen. */
export class LawView {
  readonly group = new THREE.Group();
  private signs: THREE.Sprite[];
  private clock = 0;

  constructor(private law: Law, private people: People) {
    const c = document.createElement('canvas'), k = c.getContext('2d')!;
    c.width = c.height = 128;
    k.fillStyle = '#e2492f';
    k.beginPath(); k.arc(64, 64, 60, 0, Math.PI * 2); k.fill();
    // A handset, leaning.
    k.translate(64, 64); k.rotate(-0.8); k.strokeStyle = '#fff'; k.lineCap = 'round'; k.lineWidth = 15;
    k.beginPath(); k.arc(0, 26, 44, Math.PI * 1.2, Math.PI * 1.8); k.stroke();
    k.lineWidth = 24;
    for (const s of [-1, 1]) { k.beginPath(); k.moveTo(s * 34, 0); k.lineTo(s * 38, 12); k.stroke(); }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    this.signs = Array.from({ length: 6 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, toneMapped: false, fog: false })); s.visible = false; this.group.add(s); return s; });
  }

  update(dt: number): void {
    this.clock += dt;
    const calls = this.law.calls();
    this.signs.forEach((s, i) => {
      const o = calls[i];
      s.visible = !!o;
      if (!o) return;
      s.position.set(o.who.x, this.people.height(o.who.x, o.who.z) + 2.25, o.who.z);
      // Beats faster and faster until the police knows.
      s.scale.setScalar(0.5 + 0.1 * Math.sin(this.clock * (5 + 12 * o.done)));
    });
  }

  /** A few times per second. */
  hud(): void {
    const { law } = this, calls = law.calls().length, e = $('alert');
    e.hidden = !law.level && !calls;
    if (e.hidden) return;
    e.className = law.level === 2 ? 'wanted' : '';
    $('alert-level').textContent = law.level ? WORDS[law.level] : 'Un témoin appelle le 911';
    $('alert-note').textContent = !law.level ? '' : law.cooling ? 'On vous oublie' : calls ? 'Un témoin appelle encore' : 'Quittez le quartier';
    const m = $('alert-cool') as HTMLMeterElement;
    m.hidden = !law.cooling;
    m.value = 1 - law.cooled;
  }
}
