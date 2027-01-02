import type { People, Walker } from '../player/people';
import type { Vehicle } from '../vehicles/fleet';

/** What the player did: set fire, hurt or killed somebody, took a car from its driver. */
export type Deed = 'fire' | 'hurt' | 'death' | 'theft';
/** 0 calm, 1 reported, 2 wanted. */
export type Level = 0 | 1 | 2;

/** What each weighs once somebody has told the police. */
const WEIGHT: Record<Deed, number> = { fire: 1, hurt: 1, theft: 1, death: 2 };
/** From how far people see what goes on, by day and in the dark, m. */
const DAY = 42, NIGHT = 24;
/** Seconds it takes to understand, to tell it on the phone, and for how long a deed can be seen. */
const GRASP = 0.5, TALK = 7, LASTS = 2.5;
/** How many people call for one deed. */
const CALLERS = 2;
/** The police looks around this place, m; out of it, a level is forgotten in so many seconds, faster in a car nobody has seen. */
const AWAY = 140, COOL = 40, FRESH = 2.5;

export interface Crime { deed: Deed; x: number; z: number; /** Seconds left during which it can be seen. */ left: number; /** Seconds since the last time it was done. */ age: number; vehicle: Vehicle | null; told: boolean; saw: Map<Walker, number>; calls: Call[] }
export interface Call { who: Walker; left: number }
interface Me { x: number; z: number; vehicle: Vehicle | null }

/** A deed only counts when somebody sees it and lives to tell. There is no police yet: being wanted has no other effect than on the missions. */
export class Law {
  level: Level = 0;
  readonly crimes: Crime[] = [];
  /** 0 … 1, how much of the present level is forgotten, and whether it is being forgotten at all. */
  cooled = 0;
  cooling = false;
  /** 0 night … 1 full day. */
  day = 1;
  /** Where the police looks, and the vehicle it looks for. */
  private place = { x: 0, z: 0 };
  private known: Vehicle | null = null;
  /** A new coat helps once, until the police hears of something else. */
  private disguised = false;
  private clock = 0;
  onReport: (c: Crime, level: Level) => void = () => {};
  onNotice: (c: Crime) => void = () => {};
  onCalm: () => void = () => {};

  constructor(private people: People, private sight: (ax: number, az: number, bx: number, bz: number) => boolean) {}

  /** The player does something forbidden. Say so again as long as it goes on: it is still the same deed. */
  commit(deed: Deed, x: number, z: number, vehicle: Vehicle | null): Crime {
    let c = this.crimes.find((o) => o.deed === deed && o.age < 3 && deed === 'fire' && Math.hypot(o.x - x, o.z - z) < 15);
    if (!c) this.crimes.push((c = { deed, x, z, left: 0, age: 0, vehicle, told: false, saw: new Map(), calls: [] }));
    c.left = LASTS;
    c.age = 0;
    return c;
  }

  /** Somebody who cannot have missed it: the driver pulled out of his car. */
  victim(c: Crime, w: Walker): void { c.saw.set(w, GRASP); }

  /** Could this person see what happens there? */
  sees(w: Walker, x: number, z: number, loud: boolean): boolean {
    if (w.down > 0 || w.stays || (w.task && !w.task.phone)) return false;
    const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz);
    if (d > NIGHT + (DAY - NIGHT) * this.day) return false;
    // A blow makes everybody look round; one who pours petrol in silence is only seen by those who face him.
    if (!loud && d > 5 && (Math.cos(w.heading) * dx + Math.sin(w.heading) * dz) / d < -0.1) return false;
    return this.sight(w.x, w.z, x, z);
  }

  /** People on the phone, and how far they are, 0 … 1. */
  calls(): { who: Walker; done: number }[] { return this.crimes.flatMap((c) => c.calls.map((o) => ({ who: o.who, done: 1 - o.left / TALK }))); }

  /** Everything is forgotten. */
  clear(): void {
    for (const c of this.crimes) for (const o of c.calls) this.hangUp(o.who);
    this.crimes.length = 0;
    this.level = 0;
    this.cooled = 0;
    this.cooling = false;
    this.known = null;
  }

  /**
   * The vehicle has another colour: nobody looks for it any more, and those still on the phone tell of the old one.
   * The alert goes down one level, once per alert. Returns whether it did.
   */
  disguise(v: Vehicle): boolean {
    for (const c of this.crimes) if (c.vehicle === v) c.vehicle = null;
    if (this.known === v) this.known = null;
    if (!this.level || this.disguised) return false;
    this.disguised = true;
    this.cooled = 0;
    this.level = (this.level - 1) as Level;
    if (!this.level) { this.known = null; this.cooling = false; this.onCalm(); }
    return true;
  }

  /** Would a new coat bring the alert down? */
  get disguisable(): boolean { return this.level > 0 && !this.disguised; }

  private hangUp(w: Walker): void { if (w.task?.phone) this.people.release(w); }

  update(dt: number, me: Me): void {
    this.clock -= dt;
    const look = this.clock <= 0;
    if (look) this.clock = 0.2;
    for (const c of [...this.crimes]) {
      c.age += dt;
      c.left -= dt;
      if (look && c.left > 0 && !c.told) for (const w of this.people.everybody()) if (this.sees(w, c.x, c.z, c.deed !== 'fire')) c.saw.set(w, (c.saw.get(w) ?? 0) + 0.2);
      // The closest of those who understood take their phone.
      if (!c.told && c.calls.length < CALLERS) {
        const d = (w: Walker) => Math.hypot(w.x - c.x, w.z - c.z);
        const w = [...c.saw].filter(([o, t]) => t >= GRASP && o.down <= 0 && o.flee <= 0 && !o.task && this.people.has(o)).map(([o]) => o).sort((a, b) => d(a) - d(b))[0];
        if (w) {
          w.task = { x: w.x, z: w.z, face: Math.atan2(c.z - w.z, c.x - w.x), hail: false, there: true, phone: true };
          c.calls.push({ who: w, left: TALK + c.calls.length * 2 });
          if (c.calls.length === 1) this.onNotice(c);
        }
      }
      for (const o of [...c.calls]) {
        const w = o.who;
        // Knocked down, or gone: nobody hears the end of it.
        if (w.down > 0 || !this.people.has(w) || !w.task?.phone) { this.hangUp(w); c.calls.splice(c.calls.indexOf(o), 1); c.saw.delete(w); continue; }
        if (w.flee > 0) continue;
        if ((o.left -= dt) > 0) continue;
        this.hangUp(w);
        c.calls.splice(c.calls.indexOf(o), 1);
        c.saw.delete(w);
        if (!c.told) this.report(c);
      }
      if (c.left < 0 && !c.calls.length && (c.told || ![...c.saw].some(([w, t]) => t >= GRASP && this.people.has(w)))) this.crimes.splice(this.crimes.indexOf(c), 1);
      else if (c.age > 60) { for (const o of c.calls) this.hangUp(o.who); this.crimes.splice(this.crimes.indexOf(c), 1); }
    }
    if (!this.level) return;
    this.cooling = Math.hypot(me.x - this.place.x, me.z - this.place.z) > AWAY && !this.crimes.some((c) => c.calls.length);
    if (!this.cooling) return;
    this.cooled += (dt / COOL) * (me.vehicle && me.vehicle !== this.known ? FRESH : 1);
    if (this.cooled < 1) return;
    this.cooled = 0;
    this.level = (this.level - 1) as Level;
    if (!this.level) { this.known = null; this.onCalm(); }
  }

  private report(c: Crime): void {
    c.told = true;
    this.level = Math.min(2, this.level + WEIGHT[c.deed]) as Level;
    this.cooled = 0;
    this.place = { x: c.x, z: c.z };
    this.known = c.vehicle;
    this.disguised = false;
    this.onReport(c, this.level);
  }
}
