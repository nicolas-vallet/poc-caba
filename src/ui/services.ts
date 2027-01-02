import * as THREE from 'three';
import type { Service } from '../map/types';
import type { Progress } from '../save';
import { coatPrice, NOTE, type Services } from '../services';
import { pesos } from '../taxi/fare';
import { alike, COATS } from '../vehicles/coats';
import type { Vehicle } from '../vehicles/fleet';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const COLOUR = { garage: '#e08a1e', bank: '#2fa36b' };
const SEEN = 90, MOST = 4;

/** A spanner on orange, or a peso sign on green. */
export function badge(c: CanvasRenderingContext2D, kind: Service['kind'], x: number, y: number, s: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.arc(0, 0, s, 0, 7);
  c.fillStyle = COLOUR[kind];
  c.strokeStyle = '#ffffff';
  c.lineWidth = s * 0.2;
  c.fill();
  c.stroke();
  if (kind === 'bank') {
    c.fillStyle = '#ffffff';
    c.font = `800 ${s * 1.5}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('$', 0, s * 0.08);
  } else {
    c.rotate(Math.PI / 4);
    c.lineCap = 'round';
    c.lineWidth = s * 0.26;
    c.beginPath();
    c.moveTo(0, s * 0.58);
    c.lineTo(0, -s * 0.1);
    c.stroke();
    c.lineCap = 'butt';
    c.lineWidth = s * 0.24;
    c.beginPath();
    c.arc(0, -s * 0.34, s * 0.25, -Math.PI * 0.28, Math.PI * 1.28);
    c.stroke();
  }
  c.restore();
}

/** What the player sees of the banks and workshops: a ring and a badge in the street, the counter of the bank. */
export class ServiceView {
  readonly group = new THREE.Group();
  private spots: Record<Service['kind'], { o: THREE.Group }[]>;

  constructor(private services: Services, private purse: Progress) {
    const make = (kind: Service['kind'], r: number, high: number) => {
      const el = document.createElement('canvas');
      el.width = el.height = 128;
      badge(el.getContext('2d')!, kind, 64, 64, 54);
      const map = new THREE.CanvasTexture(el);
      map.colorSpace = THREE.SRGBColorSpace;
      const ring = new THREE.RingGeometry(r - 0.09, r, 56).rotateX(-Math.PI / 2).translate(0, 0.02, 0);
      const paint = new THREE.MeshBasicMaterial({ color: COLOUR[kind], transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
      const sign = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, color: 0xd8d8d8 });
      return Array.from({ length: MOST }, () => {
        const o = new THREE.Group(), s = new THREE.Sprite(sign);
        s.scale.setScalar(0.9);
        s.position.y = high;
        o.add(new THREE.Mesh(ring, paint), s);
        o.visible = false;
        this.group.add(o);
        return { o };
      });
    };
    this.spots = { garage: make('garage', 2.6, 3.1), bank: make('bank', 1.1, 2.7) };
    const act = (id: string, f: () => void) => $(id).addEventListener('click', (e) => { f(); (e.currentTarget as HTMLElement).blur(); });
    act('bank-in', () => this.choose(1));
    act('bank-out', () => this.choose(2));
    act('bank-all', () => this.choose(3));
    act('bank-close', () => this.open(null));
    COATS.forEach((c, i) => {
      const b = document.createElement('button'), k = document.createElement('kbd'), dot = document.createElement('i');
      k.textContent = String(i + 1);
      dot.style.background = `#${c.hex.toString(16).padStart(6, '0')}`;
      b.append(k, dot, c.name[0].toUpperCase() + c.name.slice(1));
      b.addEventListener('click', () => { b.blur(); this.spray(i); });
      $('paint-close').before(b);
    });
    act('paint-close', () => this.show(null));
  }

  /** Opens the colours of a workshop for this vehicle, or closes them. `helps`: the police is looking for the player. */
  show(booth: { v: Vehicle; at: Service } | null, helps = false): void {
    this.services.booth = booth;
    if (!booth) return;
    document.exitPointerLock?.();
    COATS.forEach((_, i) => { ($('coats').children[i] as HTMLButtonElement).disabled = alike(booth.v, i); });
    $('paint-note').textContent = `${helps ? 'Une autre couleur fera baisser l\'alerte d\'un niveau. ' : ''}${booth.v.damage.dents.length ? 'La peinture ne redresse pas la tôle : les bosses restent.' : ''}`;
  }

  /** Picks a colour, from 0. */
  spray(coat: number): void {
    const { booth } = this.services;
    if (!booth || !COATS[coat]) return;
    const no = this.services.paint(booth.v, booth.at, coat);
    if (no) $('paint-note').textContent = no === 'poor' ? `Il faut ${pesos(coatPrice(booth.v))}.` : no === 'same' ? 'Il est déjà de cette couleur.' : 'Impossible de le peindre maintenant.';
  }

  open(at: Service | null): void {
    this.services.counter = at;
    if (at) { document.exitPointerLock?.(); $('bank-note').textContent = 'L\'argent déposé reste à vous, même si vous finissez à l\'hôpital.'; }
  }

  /** 1 puts everything in, 2 takes some out, 3 takes everything out. */
  choose(n: 1 | 2 | 3): void {
    if (!this.services.counter) return;
    const p = this.purse, moved = n === 1 ? p.deposit() : p.withdraw(n === 2 ? NOTE : undefined);
    p.save();
    $('bank-note').textContent = moved ? `${pesos(moved)} ${n === 1 ? 'déposés' : 'retirés'}.` : n === 1 ? 'Vous n\'avez rien en poche.' : 'Le compte est vide.';
  }

  /** Every frame. `height` is the level of the ground. */
  update(x: number, z: number, height: (x: number, z: number) => number): void {
    for (const kind of ['garage', 'bank'] as const) {
      const close = this.services.list.filter((s) => s.kind === kind && Math.abs(s.x - x) < SEEN && Math.abs(s.z - z) < SEEN).slice(0, MOST);
      this.spots[kind].forEach(({ o }, i) => {
        const s = close[i];
        o.visible = !!s;
        if (s) o.position.set(s.x, height(s.x, s.z) + 0.03, s.z);
      });
    }
    const at = this.services.counter, { booth } = this.services;
    const put = (id: string, t: string) => { const e = $(id); if (e.textContent !== t) e.textContent = t; };
    $('paint').hidden = !booth;
    if (booth) {
      put('paint-name', booth.at.name);
      put('paint-sums', `Peinture ${pesos(coatPrice(booth.v))}. En poche ${pesos(this.purse.cash)}, sur le compte ${pesos(this.purse.bank)}`);
    }
    $('bank').hidden = !at;
    if (!at) return;
    put('bank-name', at.name);
    put('bank-sums', `En poche ${pesos(this.purse.cash)}, sur le compte ${pesos(this.purse.bank)}`);
  }
}
