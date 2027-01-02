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
/** From how far one pours petrol on a car, and takes something from the ground, m. */
const POUR = 1.7, GRAB = 1.9;
/** Seconds before petrol catches: the time to step back. */
const FUSE = 4;
/** Seconds before the contact of a new mission calls. */
const CALLS = 22;
/** What is left of the pay after a call to the police, after being wanted, and when somebody was killed. */
const KNOWN = [1, 0.85, 0.7], DEATH = 0.5;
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
  /** Petrol on a vehicle, from where the player stands; then the match. */
  pour(v: Vehicle, x: number, z: number, litres: number): void;
  ignite(v: Vehicle, x: number, z: number, seconds: number): void;
  /** Share of a vehicle that has been in flames, 0 … 1, or null when it does not burn. */
  flames(v: Vehicle): number | null;
  /** Firefighters at work see this point. */
  watched(x: number, z: number): boolean;
  /** What the police knows, 0 … 2. */
  alert(): number;
  /** Everything as before the crime: nobody looks for the player, no fire around these places. */
  forget(at: Spot[]): void;
  /** The hour is this one, unless it is already night. */
  dusk(hour: number): void;
}

export interface Me { x: number; z: number; /** The vehicle the player is in. */ vehicle: Vehicle | null; /** At the wheel, not on a passenger's seat. */ driving: boolean; /** Conscious. */ up: boolean; /** Holds the key to do something. */ uses?: boolean }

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
  /** Somebody close enough to talk to: the mission when idle, the name in the cast otherwise. */
  near: string | null = null;
  /** Something to do right here with the key, as words for the screen. */
  act: string | null = null;
  /** How much of a job with the key is done, 0 … 1, or null. */
  work: number | null = null;
  /** Metres between the player and the fire, and how many it takes, while fleeing. */
  gap: [number, number] | null = null;
  /** The worst alert since the mission began, and people the player killed. */
  alarm = 0;
  killed = 0;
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
  private origin = { x: 0, z: 0 };
  private invite: { mission: Mission; wait: number } | null = null;
  private invited = new Set<string>();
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

  name(who: string, m = this.active ?? this.caller): string { return who === 'yo' ? 'Lautaro' : m?.cast[who]?.name ?? who; }

  /** The words come from a telephone. */
  get phone(): boolean { return !!this.call || (this.phase === 'talk' && this.current?.type === 'phone'); }

  done(id: string): boolean { return !!this.progress.missions[id]?.done; }
  /** May it be played yet? */
  open(m: Mission): boolean { return !m.after || this.done(m.after) || this.done(m.id) || !this.list.some((o) => o.id === m.after); }

  /** What each contact has to offer now: the next mission of the story, or an old one again. */
  offers(): Mission[] {
    const by = new Map<string, Mission>();
    for (const m of this.list) {
      if (!this.open(m)) continue;
      const k = this.who(m, m.contact), was = by.get(k), times = (o: Mission) => this.progress.missions[o.id]?.done ?? 0;
      if (!was || times(m) < times(was)) by.set(k, m);
    }
    return [...by.values()];
  }

  /** People who have work to give. */
  contacts(): { mission: Mission; x: number; z: number }[] {
    return this.offers().map((mission) => ({ mission, ...this.at(mission, mission.contact) }));
  }

  private key(m: Mission, name: string): string { return `${m.id}/${name}`; }
  /** The same person at the same place is one person, in however many missions. */
  private who(m: Mission, name: string): string { const c = m.cast[name]; return c.later ? this.key(m, name) : `${c.name} ${JSON.stringify(m.places[c.at])}`; }

  private at(m: Mission, who: string): { x: number; z: number } {
    const w = this.people.get(this.who(m, who)), s = this.spot(m, m.cast[who].at);
    return w ? { x: w.x, z: w.z } : { x: s.x, z: s.z };
  }

  /** Where the player has to go now, and the radius of the ring, if there is one. */
  get goal(): { x: number; z: number; r: number } | null {
    const s = this.current, m = this.active;
    if (!s || !m || this.phase !== 'run') return null;
    if (s.type === 'talk') return { ...this.at(m, s.with), r: 0 };
    if (s.type === 'phone' || s.type === 'flee') return null;
    if (s.type === 'take') { const p = this.spot(m, s.at); return { x: p.x, z: p.z, r: 0 }; }
    if (s.type === 'burn') { const v = this.vehicle(s.target); return v ? { x: v.x, z: v.z, r: 0 } : null; }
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
    if (s.type === 'flee') return this.gap && this.gap[0] >= this.gap[1] ? s.hide : s.text;
    return s.type === 'tail' && this.target?.driver?.arrived ? s.watch : s.text;
  }

  vehicle(name: string): Vehicle | undefined { return this.active ? this.vehicles.get(this.key(this.active, name)) : undefined; }

  /** The vehicle to follow, during such a step. */
  get target(): Vehicle | null { const s = this.current; return s?.type === 'tail' ? this.vehicle(s.target) ?? null : null; }

  /** The can of petrol: in the hand of the player, or the place where it stands. */
  get can(): 'held' | Spot | null {
    const m = this.active;
    if (!m || this.phase === 'offer' || this.phase === 'failed') return null;
    const take = m.steps.findIndex((s) => s.type === 'take'), burn = m.steps.findIndex((s) => s.type === 'burn'), s = m.steps[take];
    if (s?.type !== 'take' || this.step > burn) return null;
    return this.step > take ? 'held' : this.spot(m, s.at);
  }

  /** People and vehicles of a mission, put in place before the player comes near. */
  private prepare(m: Mission, fresh: boolean, moved: Record<string, string> = {}): void {
    for (const [name, c] of Object.entries(m.cast)) {
      const k = this.who(m, name), w = this.people.get(k);
      if (c.later) { if (w && fresh) this.dismiss(k, w); continue; }
      if (w && this.world.around(w)) continue;
      this.people.set(k, this.world.post(this.spot(m, c.at), !!c.woman, c.look.map((h) => parseInt(h.slice(1), 16))));
    }
    for (const [name, o] of Object.entries(m.vehicles)) {
      const k = this.key(m, name), old = this.vehicles.get(k), place = moved[name] ?? o.at, s = this.spot(m, place);
      if (old && !this.world.has(old)) this.vehicles.delete(k);
      else if (old) {
        if (!fresh || (!old.driver && Math.hypot(old.x - s.x, old.z - s.z) < 6 && old.damage.health > 0.99 && !old.burnt)) continue;
        this.world.release(old, Math.hypot(old.x - s.x, old.z - s.z) < 14);
      }
      let at = s;
      const width = SPECS[o.kind].width, length = SPECS[o.kind].length;
      for (const d of [0, 5, -5, 10, -10, 15]) { const q = locate(this.graph, m.places[place], width, d); if (this.world.free(q, length)) { at = q; break; } }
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
    if (yes) { this.saved = this.alarm = this.killed = 0; this.begin(0, false); return; }
    this.declined = true;
    this.lines = [m.refused];
    this.line = 0;
  }

  private begin(step: number, again: boolean): void {
    const m = this.active!;
    this.cargo = 1;
    this.aboard = false;
    if (m.night !== undefined) this.world.dusk(m.night);
    const { again: back } = m.steps[step];
    if (again) {
      this.alarm = this.killed = 0;
      this.world.forget(Object.keys(m.vehicles).map((name) => this.spot(m, m.vehicles[name].at)));
    }
    if (again && back) this.world.put(this.spot(m, back.at));
    else if (again) {
      const s = m.steps[step], v = 'vehicle' in s ? m.vehicles[s.vehicle] : null;
      const c = Object.values(m.cast).find((o) => v && Math.hypot(this.spot(m, o.at).x - this.spot(m, v.at).x, this.spot(m, o.at).z - this.spot(m, v.at).z) < 40);
      this.world.put(this.spot(m, c?.at ?? m.cast[m.contact].at));
    }
    this.prepare(m, true, back?.vehicles);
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
    this.away = this.gap = this.act = null;
    this.work = s.type === 'burn' ? 0 : null;
    this.guide.clear();
    if (s.type === 'phone') { this.lines = s.lines; this.line = 0; this.phase = 'talk'; }
  }

  private advance(): void {
    if (this.step + 1 < this.active!.steps.length) return this.enter(this.step + 1);
    const m = this.active!, was = this.progress.missions[m.id] ?? { done: 0, best: 0 };
    // Whatever gets there is worth something; the same job again brings half.
    const pay = Math.round((m.pay * (0.4 + 0.6 * this.cargo) * (was.done ? 0.5 : 1) * KNOWN[this.alarm] * (this.killed ? DEATH : 1)) / 1000) * 1000;
    this.progress.earn(pay);
    this.progress.missions[m.id] = { done: was.done + 1, best: Math.max(was.best, pay) };
    this.progress.save();
    this.end();
    this.onDone(m, pay, [this.alarm ? (this.alarm > 1 ? 'vous étiez recherché' : 'la police a été prévenue') : '', this.killed ? 'quelqu\'un est mort' : ''].filter(Boolean));
    const next = was.done ? null : this.list.find((o) => o.after === m.id && !this.done(o.id));
    if (next?.call) this.invite = { mission: next, wait: CALLS };
  }

  /** The police has been told something about the player. */
  report(level: number): void { if (this.phase === 'run' || this.phase === 'talk') this.alarm = Math.max(this.alarm, level); }
  /** The player has killed somebody. */
  death(): void { if (this.phase === 'run' || this.phase === 'talk') this.killed++; }

  /** `less` says what the pay was cut for. */
  onDone: (m: Mission, pay: number, less: string[]) => void = () => {};

  /** Back to the streets: vehicles become ordinary ones. */
  private end(): void {
    const m = this.active;
    if (m) for (const [name, c] of Object.entries(m.cast)) { const k = this.who(m, name), w = this.people.get(k); if (c.later && w) this.dismiss(k, w); }
    if (m) for (const name of Object.keys(m.vehicles)) {
      const k = this.key(m, name), v = this.vehicles.get(k);
      if (v && Math.hypot(v.x - this.spot(m, m.vehicles[name].at).x, v.z - this.spot(m, m.vehicles[name].at).z) > 14) { this.world.release(v, false); this.vehicles.delete(k); }
    }
    this.active = this.call = this.time = this.near = this.act = this.work = this.gap = null;
    this.aboard = false;
    this.phase = 'idle';
    this.guide.clear();
  }

  fail(reason: string): void {
    if (!this.active || this.phase === 'failed') return;
    if (this.phase === 'offer') return this.end();
    this.reason = reason;
    this.phase = 'failed';
    this.call = this.time = this.near = this.act = this.work = this.gap = null;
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
    this.near = this.act = null;
    if (!this.active) for (const m of this.offers()) {
      const s = this.spot(m, m.cast[m.contact].at);
      if ( Math.hypot(s.x - me.x, s.z - me.z) < PREPARE) this.prepare(m, false);
    }
    if (!me.up && this.phase !== 'failed' && this.active) return this.fail('Vous avez perdu connaissance');
    const reach = (m: Mission, who: string) => { const p = this.at(m, who); return !me.vehicle && me.up && Math.hypot(p.x - me.x, p.z - me.z) < TALK; };
    if (this.phase === 'idle') { this.near = this.offers().find((m) => reach(m, m.contact))?.id ?? null; this.ring(dt); return; }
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
      if (!this.needs(m, name)) continue;
      if (!v || !this.world.has(v) || v.damage.health < WRECK || v.burnt > 0.2) return this.fail(v && v === this.target ? 'La voiture à suivre est détruite' : 'Le véhicule est détruit');
    }
    if (m.cargo && this.cargo <= 0) return this.fail('La marchandise est en miettes');
    if (s.type === 'talk') { if (reach(m, s.with)) this.near = s.with; }
    else if (s.type === 'take') { const p = this.spot(m, s.at); if (!me.vehicle && Math.hypot(p.x - me.x, p.z - me.z) < GRAB) { this.act = 'E : prendre le bidon'; if (me.uses) return this.advance(); } }
    else if (s.type === 'burn') this.burn(s, me, dt);
    else if (s.type === 'flee') this.flee(s, me, dt);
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

  /** Is this vehicle still of use, now or later? What is to burn may be in any state from then on. */
  private needs(m: Mission, name: string): boolean {
    if (m.cargo === name) return true;
    return m.steps.some((s, i) => i >= this.step && (('vehicle' in s && s.vehicle === name) || (s.type === 'tail' && s.target === name) || (s.type === 'burn' && s.target === name && i > this.step)));
  }

  /** The telephone of somebody who has not been asked anything yet: after a mission, or some time after the game starts. */
  private ring(dt: number): void {
    if (this.call && (this.ringing -= dt) <= 0) this.call = null;
    if (!this.invite) {
      const m = this.offers().find((o) => o.call && !this.done(o.id) && !this.invited.has(o.id));
      if (m) this.invite = { mission: m, wait: CALLS * 1.5 };
      return;
    }
    if ((this.invite.wait -= dt) > 0) return;
    const m = this.invite.mission;
    this.invite = null;
    if (this.invited.has(m.id)) return;
    this.invited.add(m.id);
    this.caller = m;
    this.call = m.call!;
    this.ringing = PHONE * 1.3;
  }
  /** Whose words these are, when no mission is under way. */
  private caller: Mission | null = null;

  private burn(s: Step & { type: 'burn' }, me: Me, dt: number): void {
    const v = this.vehicle(s.target);
    if (!v || !this.world.has(v)) return this.fail('Le véhicule à brûler a disparu');
    // However it caught fire, it burns.
    if (this.world.flames(v) !== null) { this.origin = { x: v.x, z: v.z }; return this.advance(); }
    if (me.vehicle || !me.up || v.distance(me.x, me.z) > POUR) return;
    this.act = 'Maintenez E pour verser l\'essence';
    if (!me.uses || this.work! >= 1) return;
    this.world.pour(v, me.x, me.z, (dt / s.seconds) * 3);
    this.work = Math.min(1, this.work! + dt / s.seconds);
    if (this.work < 1) return;
    this.world.ignite(v, me.x, me.z, FUSE);
    this.world.say('L\'allumette est tombée : reculez !', 3000);
    this.origin = { x: v.x, z: v.z };
    this.advance();
    this.wait = -FUSE - 2;
  }

  private flee(s: Step & { type: 'flee' }, me: Me, dt: number): void {
    const v = this.vehicle(s.target), { origin: o } = this, d = Math.hypot(me.x - o.x, me.z - o.z);
    this.gap = [d, s.far];
    this.wait += dt;
    if (d < s.far && this.wait > 0 && v && this.world.has(v) && this.world.flames(v) === null && v.burnt < 0.3) return this.fail('Le feu s\'est éteint trop vite');
    if (d < 90 && this.world.watched(me.x, me.z)) return this.fail('Les bomberos vous ont vu près du feu');
    if (d >= s.far && !this.world.alert()) this.advance();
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
      const m = this.active!, k = this.who(m, s.driver), c = m.cast[s.driver];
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
