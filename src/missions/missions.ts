import type { Progress } from '../save';
import type { Walker } from '../player/people';
import type { Vehicle } from '../vehicles/fleet';
import type { StreetGraph } from '../vehicles/graph';
import { Guide } from '../vehicles/guide';
import { SPECS } from '../vehicles/specs';
import { type Line, locate, type Mission, type Spot, type Step, type Tail } from './script';

const TALK = 2.8, PREPARE = 300, STRAY = 60, LOST = 160, WRECK = 0.15;
const PHONE = 9;
/** Seconds a target may be out of reach, seconds before it sets off, and how long to watch it once it has stopped. */
const AWAY = 15, START = 3, WATCH = 4;
/** From how far one sees who meets whom, m. */
const EYES = 60;
/** Seconds to be found out at point-blank range, and to be forgotten. */
const FOUND = 14, CALM = 45;

/** What the missions need from the game around them. */
export interface World {
  /** Puts a new vehicle at a place. */
  spawn(kind: Vehicle['kind'], paint: number, at: Spot): Vehicle;
  /** True if nothing stands where a vehicle of this length is to come. */
  free(at: Spot, length: number): boolean;
  /** The mission no longer needs this vehicle; `gone` takes it away at once. */
  release(v: Vehicle, gone: boolean): void;
  has(v: Vehicle): boolean;
  post(at: Spot, woman: boolean, tint: number[]): Walker;
  /** Is this person still there? */
  around(w: Walker): boolean;
  dismiss(w: Walker): void;
  /** Takes the player somewhere on foot. */
  put(at: Spot): void;
  say(text: string, ms: number): void;
  /** Somebody drives this vehicle to a place, and it never vanishes on the way. False when there is no way. */
  send(v: Vehicle, to: Spot): boolean;
  /** Every vehicle around: those between two cars hide one from the other. */
  vehicles(): Iterable<Vehicle>;
}

export interface Me { x: number; z: number; /** The vehicle the player is in. */ vehicle: Vehicle | null; /** At the wheel, not on a passenger's seat. */ driving: boolean; /** Conscious. */ up: boolean }

/** `idle` no mission, `offer` and `talk` a conversation, `run` at work, `failed` waiting for a choice. */
export type Phase = 'idle' | 'offer' | 'talk' | 'run' | 'failed';

/** Plays the missions, one at a time: who stands where, which step comes next, what makes it fail. */
export class Missions {
  phase: Phase = 'idle';
  active: Mission | null = null;
  step = 0;
  /** State of the fragile load, 1 … 0. */
  cargo = 1;
  /** How much the driver ahead suspects the player, 0 … 1. */
  doubt = 0;
  /** Seconds before the one who is followed is lost, or null while in reach. */
  away: number | null = null;
  /** Seconds left, or null without a limit. */
  time: number | null = null;
  /** Why the last attempt failed. */
  reason = '';
  /** Somebody on the phone, while the player drives. */
  call: Line | null = null;
  /** Somebody close enough to talk to. */
  near: string | null = null;
  readonly guide: Guide;
  private line = 0;
  private lines: Line[] = [];
  private saved = 0;
  private ringing = 0;
  private called = 0;
  private still = 0;
  private gone = false;
  private wait = 0;
  private shaken = 0;
  private look = 0;
  private warned = false;
  private vehicles = new Map<string, Vehicle>();
  private people = new Map<string, Walker>();
  private spots = new Map<string, Spot>();

  constructor(readonly list: Mission[], private graph: StreetGraph, private progress: Progress, private world: World) {
    this.guide = new Guide(graph);
    for (const m of list) {
      const width = new Map(Object.values(m.vehicles).map((v) => [v.at, SPECS[v.kind].width]));
      for (const s of m.steps) if (s.type === 'drive' || s.type === 'tail') width.set(s.to, SPECS[m.vehicles[s.type === 'tail' ? s.target : s.vehicle].kind].width);
      for (const [name, p] of Object.entries(m.places)) this.spots.set(`${m.id}/${name}`, locate(graph, p, width.get(name)));
    }
  }

  spot(m: Mission, name: string): Spot { return this.spots.get(`${m.id}/${name}`)!; }

  /** Kerbs where nobody may park. */
  reserved(x: number, z: number): boolean {
    for (const m of this.list)
      for (const [name, p] of Object.entries(m.places)) {
        const s = this.spot(m, name);
        if (p.on !== 'pavement' && Math.abs(s.x - x) < 11 && Math.abs(s.z - z) < 11) return true;
      }
    return false;
  }

  /** True while the world must not be tampered with: no shortcut, no change of hour. */
  get busy(): boolean { return this.phase !== 'idle'; }
  get talking(): boolean { return this.phase === 'offer' || this.phase === 'talk'; }
  get current(): Step | null { return this.active && (this.phase === 'run' || this.phase === 'talk') ? this.active.steps[this.step] : null; }
  /** The words on the screen. */
  get speech(): Line | null { return this.talking ? this.lines[this.line] : this.call; }
  /** True when the player has to say yes or no. */
  get asks(): boolean { return this.phase === 'offer' && this.line === this.lines.length - 1 && !this.declined; }
  private declined = false;

  name(who: string, m = this.active): string { return who === 'yo' ? 'Lautaro' : m?.cast[who]?.name ?? who; }

  /** The words come from a telephone. */
  get phone(): boolean { return !!this.call || (this.phase === 'talk' && this.current?.type === 'phone'); }

  /** People who have work to give. */
  contacts(): { mission: Mission; x: number; z: number }[] {
    return this.list.map((mission) => ({ mission, ...this.at(mission, mission.contact) }));
  }

  private key(m: Mission, name: string): string { return `${m.id}/${name}`; }

  private at(m: Mission, who: string): { x: number; z: number } {
    const w = this.people.get(this.key(m, who)), s = this.spot(m, m.cast[who].at);
    return w ? { x: w.x, z: w.z } : { x: s.x, z: s.z };
  }

  /** Where the player has to go now, and the radius of the ring, if there is one. */
  get goal(): { x: number; z: number; r: number } | null {
    const s = this.current, m = this.active;
    if (!s || !m || this.phase !== 'run') return null;
    if (s.type === 'talk') return { ...this.at(m, s.with), r: 0 };
    if (s.type === 'phone') return null;
    const v = this.vehicle(s.type === 'tail' && this.aboard ? s.target : s.vehicle);
    if (s.type !== 'drive' || !this.aboard) return v ? { x: v.x, z: v.z, r: 0 } : null;
    const p = this.spot(m, s.to);
    return { x: p.x, z: p.z, r: s.radius };
  }

  /** The player drives the vehicle of this step. */
  aboard = false;

  /** What to do now. */
  get order(): string {
    const s = this.current;
    if (!s) return '';
    if ((s.type === 'drive' || s.type === 'tail') && !this.aboard) return 'Retournez au véhicule';
    return s.type === 'tail' && this.target?.driver?.arrived ? s.watch : s.text;
  }

  vehicle(name: string): Vehicle | undefined { return this.active ? this.vehicles.get(this.key(this.active, name)) : undefined; }

  /** The vehicle to follow, during such a step. */
  get target(): Vehicle | null { const s = this.current; return s?.type === 'tail' ? this.vehicle(s.target) ?? null : null; }

  /** People and vehicles of a mission, put in place before the player comes near. */
  private prepare(m: Mission, fresh: boolean): void {
    for (const [name, c] of Object.entries(m.cast)) {
      const k = this.key(m, name), w = this.people.get(k);
      if (c.later) { if (w && fresh) this.dismiss(k, w); continue; }
      if (w && this.world.around(w)) continue;
      this.people.set(k, this.world.post(this.spot(m, c.at), !!c.woman, c.look.map((h) => parseInt(h.slice(1), 16))));
    }
    for (const [name, o] of Object.entries(m.vehicles)) {
      const k = this.key(m, name), old = this.vehicles.get(k), s = this.spot(m, o.at);
      if (old && !this.world.has(old)) this.vehicles.delete(k);
      else if (old) {
        if (!fresh || (!old.driver && Math.hypot(old.x - s.x, old.z - s.z) < 6 && old.damage.health > 0.99 && !old.burnt)) continue;
        this.world.release(old, Math.hypot(old.x - s.x, old.z - s.z) < 14);
      }
      let at = s;
      const width = SPECS[o.kind].width, length = SPECS[o.kind].length;
      for (const d of [0, 5, -5, 10, -10, 15]) { const q = locate(this.graph, m.places[o.at], width, d); if (this.world.free(q, length)) { at = q; break; } }
      this.vehicles.set(k, this.world.spawn(o.kind, o.paint, at));
    }
  }

  private dismiss(key: string, w: Walker): void { if (this.world.around(w)) this.world.dismiss(w); this.people.delete(key); }

  /** The key to talk, or to hear the next line. */
  next(me: Me): void {
    if (this.talking) {
      if (this.asks) return;
      if (++this.line < this.lines.length) return;
      if (this.phase === 'offer') { this.phase = 'idle'; this.active = null; } else this.advance();
      return;
    }
    if (!this.near || me.vehicle || !me.up) return;
    this.line = 0;
    if (this.phase === 'idle') {
      const m = this.list.find((o) => o.id === this.near)!;
      this.active = m;
      this.lines = m.offer;
      this.declined = false;
      this.phase = 'offer';
    } else {
      const s = this.current;
      if (s?.type !== 'talk') return;
      this.lines = s.lines;
      this.phase = 'talk';
    }
  }

  /** Yes or no: to an offer, or to another try after a failure. */
  answer(yes: boolean): void {
    const m = this.active;
    if (!m) return;
    if (this.phase === 'failed') { if (yes) this.begin(this.saved, true); else this.end(); return; }
    if (!this.asks) return;
    if (yes) { this.saved = 0; this.begin(0, false); return; }
    this.declined = true;
    this.lines = [m.refused];
    this.line = 0;
  }

  private begin(step: number, again: boolean): void {
    const m = this.active!;
    this.cargo = 1;
    this.aboard = false;
    if (again) {
      const s = m.steps[step], v = s.type === 'talk' || s.type === 'phone' ? null : m.vehicles[s.vehicle];
      const c = Object.values(m.cast).find((o) => v && Math.hypot(this.spot(m, o.at).x - this.spot(m, v.at).x, this.spot(m, o.at).z - this.spot(m, v.at).z) < 40);
      this.world.put(this.spot(m, c?.at ?? m.cast[m.contact].at));
    }
    this.prepare(m, true);
    this.enter(step);
  }

  private enter(step: number): void {
    const s = this.active!.steps[this.step = step];
    if (s.save) this.saved = step;
    this.phase = 'run';
    this.time = s.type === 'drive' ? s.limit ?? null : null;
    this.call = null;
    this.called = this.still = this.look = this.ringing = 0;
    this.warned = this.gone = false;
    this.doubt = this.wait = 0;
    this.away = null;
    this.guide.clear();
    if (s.type === 'phone') { this.lines = s.lines; this.line = 0; this.phase = 'talk'; }
  }

  private advance(): void {
    if (this.step + 1 < this.active!.steps.length) return this.enter(this.step + 1);
    const m = this.active!, was = this.progress.missions[m.id] ?? { done: 0, best: 0 };
    // Whatever gets there is worth something; the same job again brings half.
    const pay = Math.round((m.pay * (0.4 + 0.6 * this.cargo) * (was.done ? 0.5 : 1)) / 1000) * 1000;
    this.progress.earn(pay);
    this.progress.missions[m.id] = { done: was.done + 1, best: Math.max(was.best, pay) };
    this.progress.save();
    this.end();
    this.onDone(m, pay);
  }

  onDone: (m: Mission, pay: number) => void = () => {};

  /** Back to the streets: vehicles become ordinary ones. */
  private end(): void {
    const m = this.active;
    if (m) for (const [name, c] of Object.entries(m.cast)) { const k = this.key(m, name), w = this.people.get(k); if (c.later && w) this.dismiss(k, w); }
    if (m) for (const name of Object.keys(m.vehicles)) {
      const k = this.key(m, name), v = this.vehicles.get(k);
      if (v && Math.hypot(v.x - this.spot(m, m.vehicles[name].at).x, v.z - this.spot(m, m.vehicles[name].at).z) > 14) { this.world.release(v, false); this.vehicles.delete(k); }
    }
    this.active = this.call = this.time = this.near = null;
    this.aboard = false;
    this.phase = 'idle';
    this.guide.clear();
  }

  fail(reason: string): void {
    if (!this.active || this.phase === 'failed') return;
    if (this.phase === 'offer') return this.end();
    this.reason = reason;
    this.phase = 'failed';
    this.call = this.time = this.near = null;
    this.aboard = false;
    this.guide.clear();
  }

  quit(): void { if (this.active) this.end(); }

  /** A vehicle took a blow, m/s. */
  shock(v: Vehicle, dv: number): void {
    const m = this.active, s = this.current;
    // Whoever feels the car behind in the boot has understood.
    if (s?.type === 'tail' && this.gone && dv > 0.5 && this.shaken <= 0) {
      const a = this.vehicle(s.vehicle), b = this.target;
      if (a && b && (v === a || v === b) && Math.hypot(a.x - b.x, a.z - b.z) < 7) { this.shaken = 1; this.doubt = Math.min(1, this.doubt + 0.5); }
    }
    if (!m?.cargo || this.phase !== 'run' || v !== this.vehicle(m.cargo) || dv < 1 || this.shaken > 0) return;
    this.shaken = 1; // one blow is felt once, however many contacts it is made of
    this.cargo = Math.max(0, this.cargo - Math.min(0.6, dv * 0.06));
    if (this.cargo > 0) this.world.say(`La marchandise souffre : ${Math.round(this.cargo * 100)} %`, 2500);
  }

  update(dt: number, me: Me): void {
    this.shaken -= dt;
    this.near = null;
    for (const m of this.list) {
      const s = this.spot(m, m.cast[m.contact].at);
      if (!this.active && Math.hypot(s.x - me.x, s.z - me.z) < PREPARE) this.prepare(m, false);
    }
    if (!me.up && this.phase !== 'failed' && this.active) return this.fail('Vous avez perdu connaissance');
    const reach = (m: Mission, who: string) => { const p = this.at(m, who); return !me.vehicle && me.up && Math.hypot(p.x - me.x, p.z - me.z) < TALK; };
    if (this.phase === 'idle') { this.near = this.list.find((m) => reach(m, m.contact))?.id ?? null; return; }
    // Pushed away in the middle of a sentence: the conversation starts again.
    if (this.talking) {
      if (this.phone) return;
      const m = this.active!, s = m.steps[this.step], who = this.phase === 'offer' || s.type !== 'talk' ? m.contact : s.with, p = this.at(m, who);
      if (Math.hypot(p.x - me.x, p.z - me.z) > TALK * 2.5) { if (this.phase === 'offer') this.end(); else this.phase = 'run'; }
      return;
    }
    if (this.phase !== 'run') return;
    const m = this.active!, s = m.steps[this.step];
    for (const name of Object.keys(m.vehicles)) {
      const v = this.vehicle(name);
      if (!v || !this.world.has(v) || v.damage.health < WRECK || v.burnt > 0.2) return this.fail(v && v === this.target ? 'La voiture à suivre est détruite' : 'Le véhicule est détruit');
    }
    if (m.cargo && this.cargo <= 0) return this.fail('La marchandise est en miettes');
    if (s.type === 'talk') { if (reach(m, s.with)) this.near = s.with; }
    else if (s.type !== 'phone') {
      const v = this.vehicle(s.vehicle)!;
      this.aboard = me.driving && me.vehicle === v;
      if (this.aboard) this.warned = false;
      else {
        const d = Math.hypot(v.x - me.x, v.z - me.z);
        if (d > LOST) return this.fail('Vous avez abandonné le véhicule');
        if (d > STRAY && !this.warned) { this.warned = true; this.world.say('Ne laissez pas le véhicule sans surveillance', 4000); }
      }
      if (s.type === 'board') { if (this.aboard) this.advance(); return; }
      if (s.type === 'tail') this.tail(s, me, dt); else this.drive(s, v, dt);
    }
    if (this.call && (this.ringing -= dt) <= 0) this.call = null;
    if (this.time !== null && this.phase === 'run' && (this.time -= dt) <= 0) this.fail('Trop tard : plus personne ne vous attend');
  }

  private drive(s: Step & { type: 'drive' }, v: Vehicle, dt: number): void {
    const p = this.spot(this.active!, s.to), speed = Math.hypot(v.vx, v.vz);
    if (!this.aboard) { this.still = 0; return; }
    if ((this.look -= dt) <= 0) { this.look = 0.3; this.guide.lead(v, p); }
    const next = s.calls?.[this.called];
    if (next && this.guide.left > 0 && this.guide.left < next.left) { this.called++; this.call = next.line; this.ringing = PHONE; }
    this.still = speed < 0.6 && Math.hypot(v.x - p.x, v.z - p.z) < s.radius ? this.still + dt : 0;
    if (this.still > 0.5) this.advance();
  }

  private tail(s: Tail, me: Me, dt: number): void {
    const t = this.target!;
    if (me.vehicle === t) return this.fail('Vous deviez le suivre, pas lui prendre sa voiture');
    if (!this.gone) {
      if (!this.aboard || (this.wait += dt) < START) return;
      if (!this.world.send(t, this.spot(this.active!, s.to))) return this.fail('La voiture ne part pas');
      this.gone = true;
      this.wait = 0;
    }
    const d = t.driver;
    if (!d) return this.fail('Il a abandonné sa voiture');
    const gap = Math.hypot(t.x - me.x, t.z - me.z);
    const close = Math.max(0, 1 - Math.max(0, gap - 6) / (s.near - 6));
    if (close > 0) {
      if (!this.warned) { this.warned = true; this.world.say('Trop près : il vous voit dans le rétroviseur', 3500); }
      // A queue at a light is no reason to be afraid, nor is a car that hides behind another.
      const reason = (Math.abs(t.speed) < 1 && !d.arrived ? 0.25 : 1) * (this.hidden(me, t) ? 0.35 : 1);
      this.doubt += (0.25 + 0.75 * close) * reason * (dt / FOUND);
    } else { this.doubt = Math.max(0, this.doubt - dt / CALM); if (gap > s.near * 1.3) this.warned = false; }
    if (this.doubt >= 1) { this.doubt = 1; return this.fail('Il vous a repéré'); }
    this.away = gap > s.far ? (this.away ?? AWAY) - dt : null;
    if (this.away !== null && this.away <= 0) return this.fail('Vous l\'avez perdu de vue');

    const left = d.plan ? d.plan.slice(d.leg).reduce((a, e) => a + e.length, 0) - d.s - (d.plan[d.plan.length - 1].length - (d.goal ?? 0)) : 0;
    const next = s.calls?.[this.called];
    if (next && left < next.left) { this.called++; this.call = next.line; this.ringing = PHONE; }

    if (!d.arrived) return;
    if (s.driver) {
      const m = this.active!, k = this.key(m, s.driver), c = m.cast[s.driver];
      if (!this.people.has(k)) this.people.set(k, this.world.post(this.spot(m, c.at), !!c.woman, c.look.map((h) => parseInt(h.slice(1), 16))));
    }
    const v = me.vehicle;
    this.wait = close === 0 && gap < EYES && (!v || Math.hypot(v.vx, v.vz) < 0.6) ? this.wait + dt : 0;
    if (this.wait > WATCH) this.advance();
  }

  /** Is there a vehicle between the two? */
  private hidden(me: Me, t: Vehicle): boolean {
    const dx = t.x - me.x, dz = t.z - me.z, l = Math.hypot(dx, dz) || 1;
    for (const o of this.world.vehicles()) {
      if (o === t || o === me.vehicle || o.spec.leans) continue;
      const x = o.x - me.x, z = o.z - me.z, f = (x * dx + z * dz) / l;
      if (f > 3 && f < l - 3 && Math.abs(x * dz - z * dx) / l < o.spec.width / 2) return true;
    }
    return false;
  }
}
