import * as THREE from 'three';
import { pesos } from './fare';
import type { TaxiJob } from './job';
import type { Overlay } from '../ui/map';

const SAVE = 'gta-caba:taxi', YELLOW = 0xf6b40e;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** What the driver sees of the job: meter, arrows over the clients, ring at the destination. */
export class TaxiView {
  readonly group = new THREE.Group();
  private arrows: THREE.Mesh[] = [];
  private ring: THREE.Mesh;
  private shaft: THREE.Mesh;
  private time = 0;

  constructor(private job: TaxiJob) {
    const paint = (opacity: number) => new THREE.MeshBasicMaterial({ color: YELLOW, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide });
    for (let i = 0; i < 2; i++) this.arrows.push(new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 4).rotateX(Math.PI), paint(1)));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(3.1, 3.6, 48).rotateX(-Math.PI / 2), paint(0.85));
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.35, 9, 48, 1, true).translate(0, 4.5, 0), paint(0.16));
    this.group.add(...this.arrows, this.ring, this.shaft);
    this.load();
    job.onPaid = () => this.save();
  }

  // The takings stay in this browser; without storage they last as long as the page.
  private load(): void {
    try {
      const d = JSON.parse(localStorage.getItem(SAVE) ?? '{}');
      if (Number.isFinite(d.cash) && Number.isFinite(d.rides)) { this.job.cash = d.cash; this.job.rides = d.rides; }
    } catch { /* no storage */ }
  }

  private save(): void {
    try { localStorage.setItem(SAVE, JSON.stringify({ cash: this.job.cash, rides: this.job.rides })); } catch { /* no storage */ }
  }

  /** Every frame: the marks in the street. */
  update(dt: number): void {
    const j = this.job, on = !!j.taxi && j.on;
    this.time += dt;
    this.arrows.forEach((a, i) => {
      const w = on ? j.clients[i] : undefined;
      a.visible = !!w;
      if (w) { a.position.set(w.x, 2.35 + Math.sin(this.time * 4) * 0.08, w.z); a.rotation.y = this.time * 2; }
    });
    this.ring.visible = this.shaft.visible = on && j.stage === 'ride';
    if (j.trip) { this.ring.position.set(j.trip.x, 0.09, j.trip.z); this.shaft.position.set(j.trip.x, 0, j.trip.z); }
  }

  /** A few times per second: the meter. */
  hud(night: boolean): void {
    const j = this.job, m = j.meter;
    $('taxi').hidden = !j.taxi;
    if (!j.taxi) return;
    $('fare').textContent = m ? pesos(m.total) : j.on ? 'LIBRE' : 'FUERA DE SERVICIO';
    $('fare').className = m || !j.on ? '' : 'free';
    $('fichas').textContent = m ? `${m.fichas} fichas, tarif de ${night ? 'nuit' : 'jour'}` : j.on ? (j.stage === 'boarding' ? 'Le client monte' : 'Arrêtez-vous près d\'un client qui lève le bras') : 'L : reprendre le service';
    $('dest').textContent = j.trip ? `${j.trip.name}, ${j.left >= 1000 ? `${(j.left / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(j.left / 10) * 10} m`}` : '';
    $('mood').hidden = !j.trip;
    ($('mood') as HTMLMeterElement).value = j.mood;
    $('cash').textContent = `Caisse ${pesos(j.cash)}, ${j.rides} course${j.rides > 1 ? 's' : ''}`;
  }

  overlay(): Overlay | undefined {
    const j = this.job;
    if (!j.taxi || !j.on) return undefined;
    return { way: j.way, goal: j.stage === 'ride' ? j.trip : null, dots: j.stage === 'ride' ? [] : j.clients };
  }
}
