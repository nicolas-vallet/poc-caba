import type { Station } from '../map/types';
import { Firefighter } from '../fire/brigade';
import type { Walker } from '../player/people';
import { Medic } from '../player/rescue';
import type { Figure } from '../player/player';
import type { Progress } from '../save';
import { pesos } from '../taxi/fare';
import type { Vehicle } from '../vehicles/fleet';
import { along } from '../vehicles/graph';
import { Guide } from '../vehicles/guide';
import { CareJob, type Case } from './care';
import { ChaseJob } from './chase';
import { FireJob } from './hose';
import { Officer } from './officer';
import { DRIVES, gap, type Job, kerb, type Me, type Outcome, park, type Role, type Site, type Spot } from './site';

export type { Role, Me, Site } from './site';
/** Where one starts work, and where the vehicle waits. */
export interface Post { role: Role; name: string; x: number; z: number; spot: Spot }

export const NAMES: Record<Role, string> = { bombero: 'bombero', medico: 'ambulancier', policia: 'policier' };
const ROLES = Object.keys(DRIVES) as Role[];
/** Seconds between two calls, and how far one is sent, m of road. */
const PAUSE = [4, 9], SHORT = 260, LONG = 1100;
/** Seconds to get there: a slow average speed in m/s, and some margin. */
const PACE = 5.5, MARGIN = 45;
const DOOR = 3;

/** The service of the player: firefighter, paramedic or police officer, one call after the other. */
export class Duty {
  role: Role | null = null;
  job: Job | null = null;
  readonly posts: Post[] = [];
  /** The post next to which the player stands. */
  near: Post | null = null;
  /** Seconds left to reach the place of the call; null once there. */
  limit: number | null = null;
  readonly guide: Guide;
  private wait = 0;
  private look = 0;
  private check = 0;
  private asked = 0;
  private last: string | null = null;
  private figures: Partial<Record<Role, Figure>> = {};
  private parked = new Map<Post, Vehicle>();
  onSay: (t: string, ms: number) => void = () => {};
  /** The clothes to wear, or null for one's own. */
  onDress: (f: Figure | null) => void = () => {};
  /** A job begins or ends: what it draws. */
  onJob: (j: Job | null) => void = () => {};

  constructor(private t: Site, private purse: Progress, fire: readonly Station[], police: readonly Station[]) {
    this.guide = new Guide(t.graph);
    // The closest street of the zone: the real fire station may be a little beyond its limit.
    const add = (role: Role, name: string, x: number, z: number, most: number) => {
      let best: Spot | null = null, d = most;
      for (const e of t.graph.edges) {
        if (!e.drivable || e.length < 50) continue;
        for (let s = e.gate + 12; s < e.length - e.twin.gate - 12; s += 6) {
          const p = along(e.pts, s, 0), q = Math.hypot(p.x - x, p.z - z);
          if (q < d && [[14, 0], [-14, 0], [0, 14], [0, -14]].every(([a, b]) => t.inside(p.x + a, p.z + b))) { d = q; best = { ...p, edge: e, s }; }
        }
      }
      if (!best) return;
      const at = along(best.edge.pts, best.s, best.edge.road.width / 2 + 1.5);
      this.posts.push({ role, name, x: at.x, z: at.z, spot: best });
    };
    const near = [...fire].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    if (near) add('bombero', near.name, near.x, near.z, 500);
    for (const s of police) add('policia', s.name, s.x, s.z, 120);
    for (const h of t.ambulances.wards) add('medico', h.short, ...(h.gate ?? [h.x, h.z] as [number, number]), 120);
  }

  /** In the middle of a call. */
  get busy(): boolean { return !!this.job; }
  get act(): string | null { return this.job ? this.job.act : this.near && this.near.role !== this.role ? `E : prendre son service de ${NAMES[this.near.role]} (${this.near.name})` : null; }
  /** Which service goes with this vehicle? */
  static of(v: Vehicle | null): Role | null { return ROLES.find((r) => DRIVES[r] === v?.kind) ?? null; }
  /** Nobody parks where the vehicle of a post waits. */
  clear(x: number, z: number): boolean { return this.posts.some((p) => Math.hypot(p.spot.x - x, p.spot.z - z) < 12); }

  start(role: Role): void {
    if (this.role === role) return;
    if (this.role) this.stop();
    this.role = role;
    this.wait = 3;
    this.figures[role] ??= role === 'bombero' ? new Firefighter() : role === 'medico' ? new Medic() : new Officer();
    this.onDress(this.figures[role]!);
    this.onSay(`Service de ${NAMES[role]} : montez dans ${{ bombero: 'un camion de pompiers', medico: 'une ambulance', policia: 'une voiture de patrouille' }[role]} et attendez un appel. J pour finir`, 6000);
  }

  /** The key that starts and ends the service. In the middle of a call it has to be pressed twice. */
  toggle(me: Me, now: number): void {
    const role = Duty.of(me.driving ? me.vehicle : null);
    if (!this.role || (role && role !== this.role && !this.job)) {
      if (role) this.start(role); else this.onSay('Il faut une ambulance, un camion de pompiers ou une voiture de patrouille, ou l\'entrée d\'une caserne, d\'une guardia ou d\'une comisaría', 5000);
    } else if (this.job && now > this.asked) { this.asked = now + 4000; this.onSay('Une intervention est en cours : J encore pour l\'abandonner et finir le service', 4000); }
    else { this.stop(); this.onSay('Fin du service', 3000); }
  }

  /** Ends the service, and the call with it. */
  stop(): void {
    if (!this.role) return;
    this.drop();
    this.role = null;
    this.onDress(null);
  }

  private drop(): void {
    if (this.job) { this.job.end(); this.onJob(null); }
    this.job = this.limit = null;
    this.guide.clear();
    this.wait = PAUSE[0] + this.t.random() * (PAUSE[1] - PAUSE[0]);
    this.look = 0;
  }

  /** The player passed out. */
  faint(): void { if (this.job) this.finish({ ok: false, pay: 0, text: 'Vous avez perdu connaissance' }); }

  private finish(o: Outcome): void {
    const title = this.job!.title, pay = Math.round(o.pay / 500) * 500;
    this.drop();
    if (o.ok) {
      this.purse.earn(pay);
      this.purse.calls[this.role!]++;
      this.purse.save();
    }
    this.onSay(o.ok ? `${o.text}. ${pesos(pay)} de plus, en poche ${pesos(this.purse.cash)}` : `${title} : ${o.text.charAt(0).toLowerCase()}${o.text.slice(1)}`, 7000);
  }

  /** E. True when it was for us. */
  press(me: Me): boolean {
    if (this.job?.act) { this.job.press(me); return true; }
    if (!this.job && this.near && !me.vehicle && this.near.role !== this.role) { this.start(this.near.role); return true; }
    return false;
  }

  shock(v: Vehicle, dv: number): void { this.job?.shock(v, dv); }
  /** What belongs to the call, which the others leave alone. */
  owns(x: number, z: number): boolean { return !!this.job?.owns(x, z); }
  cares(w: Walker): boolean { return !!this.job?.cares(w); }

  private place(v: Vehicle): { spot: Spot; left: number } | null {
    const { t } = this, trial = new Guide(t.graph);
    for (let n = 0; n < 50; n++) {
      const e = t.graph.edges[Math.floor(t.random() * t.graph.edges.length)];
      if (!e.drivable || e.length < 50) continue;
      const s = e.length * (0.35 + 0.3 * t.random()), p = along(e.pts, s, 0), d = gap(p, v);
      if (d < 170 || d > 800 || !t.inside(p.x, p.z)) continue;
      if (!trial.lead(v, { ...p, edge: e, s }) || trial.left < SHORT || trial.left > LONG) continue;
      return { spot: { ...p, edge: e, s }, left: trial.left };
    }
    return null;
  }

  /** A call comes in. `kind` is for tests. */
  call(v: Vehicle, kind?: Case | 'foot' | 'car', at?: Spot, found: Walker | null = null): boolean {
    const { t, role } = this, p = at ? { spot: at, left: gap(at, v) * 1.5 } : this.place(v);
    if (!p || !role || this.job) return false;
    const say = (s: string, ms: number) => this.onSay(s, ms), list = role === 'medico' ? ['hit', 'crash', 'ill', 'home'] : ['foot', 'car'];
    // Never twice the same in a row.
    const rest = list.filter((k) => k !== this.last), pick = kind ?? rest[Math.floor(t.random() * rest.length)];
    this.last = role === 'bombero' ? null : pick;
    this.job = role === 'bombero' ? new FireJob(t, p.spot, () => this.figures.bombero as Firefighter, say)
      : role === 'medico' ? new CareJob(t, p.spot, pick as Case, () => this.figures.medico as Medic, say, found)
      : new ChaseJob(t, p.spot, pick as 'foot' | 'car', this.posts.filter((o) => o.role === 'policia'), say);
    this.limit = Math.round(p.left / PACE + MARGIN);
    this.look = 0;
    this.onJob(this.job);
    this.onSay(`Appel : ${this.job.title.toLowerCase()}, ${t.address(p.spot.x, p.spot.z)}`, 6000);
    return true;
  }

  /** Keeps a vehicle ready at the posts around. */
  private supply(me: Me): void {
    for (const p of this.posts) {
      const d = gap(p, me), v = this.parked.get(p);
      if (d > 220 || !this.t.ready(p.spot.x, p.spot.z, 50)) continue;
      if (v && this.t.fleet.all.has(v) && gap(v, p) < 45 && v.damage.health > 0.5 && !v.burnt) continue;
      if ([...this.t.fleet.all].some((o) => o.kind === DRIVES[p.role] && !o.driver && !o.rig && o.damage.health > 0.5 && !o.burnt && gap(o, p) < 30)) continue;
      // Not before the eyes of the player, unless there is no other way to get one.
      if (d < 45 && v) { if (d > 12 || me.vehicle) continue; }
      const s = kerb(this.t, p.spot.edge, p.spot.s, DRIVES[p.role]);
      if (s) this.parked.set(p, park(this.t, DRIVES[p.role], 0, s));
    }
  }

  update(dt: number, me: Me): void {
    if ((this.check -= dt) < 0) { this.check = 1; this.supply(me); }
    this.near = me.vehicle || !me.up || this.job ? null : this.posts.find((p) => gap(p, me) < DOOR) ?? null;
    const { role, job } = this;
    if (!role) return;
    if (!job) {
      const v = me.driving && Duty.of(me.vehicle) === role && me.vehicle!.damage.health > 0.15 ? me.vehicle : null;
      if (!v || (this.wait -= dt) > 0) return;
      this.wait = 2;
      // Somebody really lies in the street nearby: that comes first. Not those the player ran over.
      const w = role === 'medico' ? this.t.people.wounded().find((o) => !o.wound!.dead && !o.wound!.lift && o.wound!.life > 30 && o.wound!.by !== v && !this.guilty(o) && gap(o, v) < 230) : undefined;
      const here = w && this.t.graph.closest(w.x, w.z);
      if (w && here) this.call(v, 'hit', { x: w.x, z: w.z, angle: 0, ...here }, w); else this.call(v);
      return;
    }
    const o = job.update(dt, me);
    if (o) return this.finish(o);
    const g = job.goal;
    if (this.limit !== null) {
      if (g && gap(g, me) < 70) this.limit = null;
      else if ((this.limit -= dt) <= 0) return this.finish({ ok: false, pay: 0, text: 'Une autre équipe est arrivée avant vous' });
    }
    if ((this.look -= dt) > 0) return;
    this.look = 0.4;
    const v = me.driving ? me.vehicle : null, there = v && g && gap(g, v) > 25 ? this.t.graph.closest(g.x, g.z) : null;
    if (!v || !there || !this.guide.lead(v, { x: g!.x, z: g!.z, ...there })) this.guide.clear();
  }

  /** Did the player hurt this one? Nobody is paid for that. */
  guilty: (w: Walker) => boolean = () => false;
}
