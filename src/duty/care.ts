import * as THREE from 'three';
import type { HospitalData } from '../map/types';
import { dress, type Walker } from '../player/people';
import { HIGH, litter, type Medic } from '../player/rescue';
import type { Vehicle } from '../vehicles/fleet';
import { along } from '../vehicles/graph';
import { materials } from '../world/materials';
import { free, gap, type Job, kerb, type Me, type Outcome, park, pavement, type Site, type Spot } from './site';

/** The patient is there when the player gets this close, m. */
const THERE = 105;
/** Seconds of care, and of the climb to a flat and back. */
const CARE = 5, CLIMB = 4;
/** Seconds a patient lasts before the care, and on the way to the hospital after it. */
const ALONE = [75, 130], ABOARD = 260;
/** What a blow of 1 m/s costs a patient on board. */
const JOLT = 0.035;
/** How close to the door of the hospital one stops, m. */
const DOOR = 14;
/** For coming, and for the state of the patient on arrival, pesos. Invented. */
const PAY = 30000, STATE = 30000;

export type Case = 'hit' | 'crash' | 'ill' | 'home';
const CASES: Record<Case, string> = { hit: 'Piéton renversé', crash: 'Accident de la route', ill: 'Malaise dans la rue', home: 'Malaise dans un immeuble' };

/** Somebody to help: drive there, look after them, and take them to an emergency ward. */
export class CareJob implements Job {
  title: string;
  order = '';
  act: string | null = null;
  goal: Job['goal'];
  gauge: Job['gauge'] = null;
  time: number | null = null;
  busy = false;
  jet = null;
  readonly group = new THREE.Group();
  /** Seconds left of the visit to a flat, during which nothing shows. */
  away = 0;
  stage: 'way' | 'care' | 'inside' | 'carry' | 'ride' = 'way';
  patient: Walker | null = null;
  /** 1 as well as can be … 0 dead. */
  state = 1;
  private lasts: number;
  private done = 0;
  private van: Vehicle | null = null;
  private bed: THREE.Mesh | null = null;
  private ward: HospitalData | null = null;
  private shaken = 0;
  private still = 0;
  private kneels = false;
  private clock = 0;

  constructor(private t: Site, private at: Spot, readonly kind: Case, private figure: () => Medic | null, private say: (t: string, ms: number) => void, found: Walker | null = null) {
    this.title = CASES[kind];
    this.goal = { x: at.x, z: at.z };
    this.lasts = ALONE[0] + t.random() * (ALONE[1] - ALONE[0]);
    if (found) this.take(found);
  }

  owns(): boolean { return false; }
  cares(w: Walker): boolean { return w === this.patient; }

  /** From now on this one is in our hands only. */
  private take(w: Walker): void {
    this.patient = w;
    if (w.wound) { if (w.wound.life < Infinity) this.lasts = Math.max(50, w.wound.life); w.wound.life = Infinity; }
    this.goal = { x: w.x, z: w.z };
    this.stage = 'care';
  }

  /** The place as one finds it. */
  private set(): void {
    const { t, at } = this, { random } = t;
    if (this.kind === 'home') {
      // The closest front of a building, seen from the pavement.
      let door = { x: at.x, z: at.z };
      for (const side of [1, -1]) {
        for (let out = 1; out < 9; out += 0.25) {
          const p = along(at.edge.pts, at.s, side * (at.edge.road.width / 2 + out));
          if (!t.push(p.x, p.z, 0.3)) { door = p; continue; }
          if (out > 1.5) { this.goal = door; this.stage = 'care'; return; }
          break;
        }
      }
      this.goal = door;
      this.stage = 'care';
      return;
    }
    const side = random() < 0.5 ? 1 : -1;
    let p = pavement(t, at.edge, at.s, side) ?? pavement(t, at.edge, at.s, -side as 1 | -1) ?? at;
    if (this.kind === 'crash') {
      const k = kerb(t, at.edge, at.s, 'auto');
      if (k) {
        const v = park(t, 'auto', Math.floor(random() * 60), k), c = Math.cos(k.angle), s = Math.sin(k.angle), l = v.spec.length / 2 + 1;
        t.fleet.smash(v, 13);
        p = [[0.3, v.spec.width / 2 + 1], [l, 0.4], [-l, 0.3]].map(([a, b]) => ({ ...k, x: k.x + c * a - s * b, z: k.z + s * a + c * b })).find((o) => free(t, o)) ?? p;
      }
    }
    const w = t.people.post(p.x, p.z, p.angle + (random() - 0.5), random() < 0.5, dress(random));
    w.stays = true;
    t.people.collapse(w, this.kind === 'ill' ? 0 : 0.3 + random() * 0.4);
    const was = this.lasts;
    this.take(w);
    this.lasts = was;
  }

  private load(w: Walker): void {
    this.bed = new THREE.Mesh(litter(), materials.solid);
    this.bed.castShadow = true;
    this.group.add(this.bed);
    w.wound!.lift = HIGH;
    this.busy = true;
    this.stage = 'carry';
  }

  private unload(): void {
    this.busy = false;
    if (this.bed) { this.bed.removeFromParent(); this.bed.geometry.dispose(); this.bed = null; }
    if (this.patient?.wound) this.patient.wound.lift = 0;
  }

  private doors(v: Vehicle): { x: number; z: number } { const b = v.spec.length / 2 + 0.9; return { x: v.x - Math.cos(v.heading) * b, z: v.z - Math.sin(v.heading) * b }; }
  /** Can the stretcher go in, from here? */
  private reach(me: Me): boolean { return !!this.van && gap(this.doors(this.van), me) < 2.6 && Math.abs(this.van.speed) < 1; }

  press(me: Me): void {
    if (me.vehicle) return;
    if (this.stage === 'care' && this.kind === 'home' && !this.patient && gap(me, this.goal!) < 2.4) { this.stage = 'inside'; this.away = CLIMB; return; }
    if (this.stage !== 'carry' || !this.reach(me)) return;
    const w = this.patient!;
    this.unload();
    this.t.people.remove(w);
    w.wound = null;
    this.stage = 'ride';
    this.say('Patient à bord : B pour la sirène, et conduisez en douceur', 5000);
  }

  shock(v: Vehicle, dv: number): void {
    if (this.stage !== 'ride' || v !== this.van || dv < 1 || this.shaken > 0) return;
    this.shaken = 1;
    this.state = Math.max(0, this.state - Math.min(0.4, dv * JOLT));
    if (this.state > 0) this.say('Doucement : le patient souffre à chaque choc', 2500);
  }

  update(dt: number, me: Me): Outcome | null {
    const { t } = this;
    if (me.vehicle?.kind === 'ambulancia') { this.van = me.vehicle; }
    this.shaken -= dt;
    this.act = null;
    this.kneels = false;
    if (this.stage === 'way') {
      this.order = `Allez ${t.address(this.at.x, this.at.z)}`;
      if (gap(me, this.at) > THERE || !t.ready(this.at.x, this.at.z, 45)) return null;
      this.set();
    }
    const w = this.patient;
    if (this.stage !== 'ride' && w && !t.people.has(w)) return { ok: false, pay: 0, text: 'La victime n\'est plus là' };
    const cared = this.stage === 'carry' || this.stage === 'ride';
    if (this.stage !== 'inside') this.state -= dt / (cared ? ABOARD : this.lasts);
    this.gauge = { label: this.kind === 'home' && !w && !cared ? 'État signalé' : 'État du patient', value: Math.max(0, this.state) };
    if (this.state <= 0) {
      if (w?.wound) { w.wound.life = 0; w.wound.lift = 0; }
      return { ok: false, pay: 0, text: cared ? 'Le patient est mort avant d\'arriver' : 'Vous arrivez trop tard : la victime est morte' };
    }
    if (this.stage === 'inside') {
      if ((this.away -= dt) > 0) return null;
      this.away = 0;
      const p = t.people.post(me.x, me.z, me.heading, t.random() < 0.5, dress(t.random));
      t.people.collapse(p, 0);
      this.patient = p;
      this.load(p);
      this.state = Math.min(1, this.state + 0.25);
      this.say('Le patient est sur le brancard : descendez-le jusqu\'à l\'ambulance', 5000);
      return null;
    }
    if (this.stage === 'care') {
      const g = this.goal!, d = gap(me, w ?? g);
      if (w) this.goal = { x: w.x, z: w.z };
      const near = !me.vehicle && me.up && d < (w ? 2 : 2.4);
      this.order = d > 60 ? `Allez ${t.address(g.x, g.z)}` : w ? (me.vehicle ? 'Arrêtez-vous et descendez (F)' : 'Soignez la victime') : 'On vous attend dans l\'immeuble';
      if (!near) return null;
      this.act = w ? 'Maintenez E pour soigner' : 'E : entrer dans l\'immeuble';
      if (!w) return null;
      if (!me.uses || me.speed > 0.6) return null;
      this.kneels = true;
      this.done += dt;
      this.state = Math.min(1, this.state + dt * 0.05);
      this.gauge = { label: 'Soins', value: Math.min(1, this.done / CARE) };
      if (this.done >= CARE) { this.load(w); this.say('Patient stabilisé : menez le brancard à l\'arrière de l\'ambulance', 5000); }
      return null;
    }
    if (this.stage === 'carry') {
      const p = w!, x = me.x + Math.cos(me.heading) * 1.45, z = me.z + Math.sin(me.heading) * 1.45, c = Math.cos(me.heading), s = Math.sin(me.heading);
      // On the back, feet first.
      Object.assign(p, { x: x + c * 0.85, z: z + s * 0.85, heading: me.heading, push: [0, 0] });
      this.goal = this.van ? this.doors(this.van) : null;
      const near = this.reach(me);
      this.order = this.van ? 'Menez le brancard à l\'arrière de l\'ambulance' : 'Il vous faut une ambulance';
      this.act = near ? 'E : charger le brancard' : null;
      return null;
    }
    const v = this.van;
    if (!v || !t.fleet.all.has(v) || v.burnt > 0.2) return { ok: false, pay: 0, text: 'L\'ambulance est perdue, et le patient avec elle' };
    this.ward ??= t.ambulances.closest(v.x, v.z);
    const h = this.ward!, [gx, gz] = h.gate ?? [h.x, h.z];
    this.goal = { x: gx, z: gz, r: 5 };
    this.order = me.vehicle === v ? `Conduisez le patient : ${h.short}` : 'Remontez dans l\'ambulance (F)';
    this.still = me.vehicle === v && Math.hypot(v.vx, v.vz) < 0.6 && v.distance(gx, gz) < DOOR - 4 ? this.still + dt : 0;
    if (this.still < 0.6) return null;
    return { ok: true, pay: PAY + STATE * this.state, text: `${h.short} : patient confié à la guardia, état ${Math.round(this.state * 100)} %` };
  }

  draw(dt: number, me: Me): void {
    this.clock += dt;
    const f = this.figure();
    if (this.kneels) f?.kneel(this.clock);
    if (this.stage !== 'carry' || !this.bed) return;
    f?.grasp(0.55);
    const x = me.x + Math.cos(me.heading) * 1.45, z = me.z + Math.sin(me.heading) * 1.45;
    this.bed.position.set(x, this.t.height(x, z) + HIGH + 0.02, z);
    this.bed.rotation.y = -me.heading;
  }

  end(): void {
    this.unload();
    // Whoever still lies there waits for another ambulance.
    if (this.patient) this.patient.stays = false;
    if (this.patient?.wound && !this.patient.wound.dead) this.patient.wound.life = Math.min(this.patient.wound.life, Math.max(0, this.state * this.lasts));
  }
}
