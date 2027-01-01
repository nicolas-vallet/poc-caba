import type { HospitalData } from '../map/types';
import { along, type Edge, type StreetGraph } from './graph';
import type { Fleet, Vehicle } from './fleet';
import type { Traffic } from './traffic';

/** Room for one ambulance in a bay, as in tools/hospitals.py. */
export const SLOT = 7.6;
const NEAR = 75, FAR = 205;
/** Ambulances on the move around the player: next to an emergency ward, and elsewhere. */
const BUSY = 3, QUIET = 1;

/** What an ambulance is doing: on its way to a call, at work there, on its way back, at the hospital. */
export interface Mission { base: HospitalData; phase: 'out' | 'scene' | 'back' | 'ward'; wait: number; stuck: number }

/** Places of a bay, from the one in front to the last one, which is kept for those that arrive. */
export function slots(h: HospitalData): { x: number; z: number; a: number }[] {
  if (!h.bay) return [];
  const [x, z, deg, n] = h.bay, a = (deg * Math.PI) / 180;
  return Array.from({ length: n }, (_, i) => { const d = ((n - 1) / 2 - i) * SLOT; return { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, a }; });
}

/** 0 is the livery of the public service, 1 that of the private ones. */
export const liveryOf = (h: HospitalData) => (h.run === 'city' ? 0 : 1);

/**
 * The ambulances of the emergency wards. They leave for a call, work there and bring the
 * patient back. `send` is there for whoever needs one: the rescues to come.
 */
export class Ambulances {
  readonly missions = new Map<Vehicle, Mission>();
  readonly wards: HospitalData[];
  private clock = 0;
  private next = 0;
  private leaving = 14;
  private was = { x: Infinity, z: 0 };

  constructor(private graph: StreetGraph, private fleet: Fleet, private traffic: Traffic, readonly hospitals: HospitalData[], private random: () => number = Math.random) {
    this.wards = hospitals.filter((h) => h.ward);
  }

  /** The closest hospital, with an emergency ward unless told otherwise. */
  closest(x: number, z: number, all = false): HospitalData | null {
    const list = all ? this.hospitals : this.wards, d = (h: HospitalData) => Math.hypot(h.x - x, h.z - z);
    return list.reduce<HospitalData | null>((b, h) => (!b || d(h) < d(b) ? h : b), null);
  }

  /** Free place of a bay, seen from the street behind it. */
  private room(h: HospitalData): { x: number; z: number } | null {
    for (const s of slots(h).reverse()) {
      if ([...this.fleet.all].every((v) => Math.abs(v.x - s.x) > 12 || Math.abs(v.z - s.z) > 12 || v.distance(s.x, s.z) > 2.2)) return s;
      // Nobody drives through the one that stands behind.
      break;
    }
    return null;
  }

  /** Sends an ambulance to a place, then back to its hospital. False when there is no way. */
  send(v: Vehicle, x: number, z: number, base: HospitalData, siren = true): boolean {
    if (!this.traffic.hire(v, x, z)) return false;
    v.siren = siren;
    this.missions.set(v, { base, phase: 'out', wait: 12 + this.random() * 9, stuck: 0 });
    return true;
  }

  /** Brings it to the door of a hospital, or to the bay when a place is free. */
  bring(v: Vehicle, base: HospitalData, siren = this.random() < 0.6): boolean {
    const [x, z] = base.gate ?? [base.x, base.z], at = this.room(base) ?? { x, z };
    if (!this.traffic.hire(v, at.x, at.z)) return false;
    v.siren = siren;
    this.missions.set(v, { base, phase: 'back', wait: 14 + this.random() * 10, stuck: 0 });
    return true;
  }

  /** A street some way off, where somebody called. */
  private call(h: HospitalData): { x: number; z: number } | null {
    for (let n = 0; n < 30; n++) {
      const e = this.graph.edges[Math.floor(this.random() * this.graph.edges.length)];
      if (!e.drivable || e.length < 40) continue;
      const p = along(e.pts, e.length * (0.3 + 0.4 * this.random()), 0), d = Math.hypot(p.x - h.x, p.z - h.z);
      if (d > 130 && d < 480) return p;
    }
    return null;
  }

  private appear(x: number, z: number, fresh: boolean): void {
    const around = this.graph.edges.filter((e: Edge) => e.drivable && e.length >= 34 && Math.hypot(e.pts[0] - x, e.pts[1] - z) < FAR + 60);
    for (let n = 0; n < 40 && around.length; n++) {
      const e = around[Math.floor(this.random() * around.length)];
      const s = 10 + this.random() * (e.length - 24), p = along(e.pts, s, 0), d = Math.hypot(p.x - x, p.z - z);
      if (d > FAR || d < (fresh ? 30 : NEAR)) continue;
      const near = this.closest(p.x, p.z)!;
      // One in three is an ambulance of the public service, which works all over town.
      const v = this.traffic.launch('ambulancia', this.random() < 0.34 ? 0 : liveryOf(near), e, s);
      if (!v) continue;
      const to = this.call(near);
      if (this.random() < 0.45 && to) this.send(v, to.x, to.z, near, this.random() < 0.7);
      else this.bring(v, near);
      return;
    }
  }

  /** One of those that wait in the bay leaves for a call. */
  private depart(h: HospitalData): void {
    for (const s of slots(h)) {
      const v = [...this.fleet.all].find((o) => o.kind === 'ambulancia' && !o.driver && !o.rig && o.damage.health > 0.5 && o.distance(s.x, s.z) === 0);
      const to = v && this.call(h);
      if (v && to && this.send(v, to.x, to.z, h)) return;
    }
  }

  update(dt: number, x: number, z: number): void {
    if (!this.wards.length) return;
    this.clock += dt;
    const fresh = Math.hypot(x - this.was.x, z - this.was.z) > 60, near = this.closest(x, z)!, close = Math.hypot(near.x - x, near.z - z) < 330;
    this.was = { x, z };
    const moving = this.traffic.cars.filter((v) => v.kind === 'ambulancia' && v.driver).length;
    if (moving < (close ? BUSY : QUIET) && (fresh || this.clock > this.next)) {
      this.next = this.clock + 5;
      for (let n = fresh ? (close ? 2 : 1) : 1; n > 0; n--) this.appear(x, z, fresh);
    }
    if (close && (this.leaving -= dt) < 0) {
      this.leaving = 30 + this.random() * 30;
      if (moving <= BUSY) this.depart(near);
    }
    for (const [v, m] of this.missions) {
      const d = v.driver;
      if (!d || !this.fleet.all.has(v)) { this.missions.delete(v); if (!v.rig) v.siren = false; continue; }
      if (m.phase === 'out' || m.phase === 'back') {
        // Close to a door that is taken, as close as one gets.
        const last = d.goal !== null && d.leg === d.plan!.length - 1 && d.goal - d.s < 30;
        m.stuck = last && v.speed < 0.3 ? m.stuck + dt : 0;
        if (!d.arrived && m.stuck < 9) continue;
        d.hold = true;
        m.phase = m.phase === 'out' ? 'scene' : 'ward';
        if (m.phase === 'ward') v.siren = false;
      } else if ((m.wait -= dt) < 0) {
        d.hold = false;
        if (m.phase === 'scene') { if (!this.bring(v, m.base)) { this.missions.delete(v); v.siren = false; this.traffic.free(v); } continue; }
        // In its place at the hospital: it stays there until the next call.
        this.missions.delete(v);
        const spot = slots(m.base).some((s) => v.distance(s.x, s.z) === 0);
        if (spot) { v.driver = null; v.speed = 0; this.fleet.settle(v); continue; }
        const to = this.call(m.base);
        if (!to || !this.send(v, to.x, to.z, m.base)) this.traffic.free(v);
      }
    }
  }
}
