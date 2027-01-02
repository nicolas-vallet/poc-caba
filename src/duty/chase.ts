import { go, type OnFoot } from '../player/errand';
import { dress, type Walker } from '../player/people';
import type { Vehicle } from '../vehicles/fleet';
import { along, type Edge, progress } from '../vehicles/graph';
import { paintCount } from '../vehicles/models';
import { free, gap, type Job, kerb, type Me, type Outcome, park, pavement, type Site, type Spot } from './site';

/** The suspect is there when the player gets this close, m. */
const THERE = 130;
/** From how far a suspect notices the police, on foot and in a car, and much further with the siren on, m. */
const WARY = { foot: 24, car: 30, siren: 60 };
/** How fast one runs while it lasts, then out of breath, m/s. The player runs at 6.2. */
const SPRINT = 5.5, TIRED = 4.2, BREATH = 11;
const GRAB = 1.9;
/** Out of reach for so long, the suspect is gone: distance in m, on foot and by car, and seconds. */
const LOST = { foot: 110, car: 200 }, GONE = 12;
/** How much faster than other drivers one runs away. */
const FLIGHT = 1.65;
/** Driver's nerve lost by a blow of 1 m/s, and per second when boxed in. */
const RAM = 0.075, BOXED = 0.3;
/** How close to the police station one stops, m. */
const DOOR = 14;
/** For an arrest on foot, for one by car, and what each knock to the suspect costs, pesos. Invented. */
const PAY = { foot: 42000, car: 65000 }, KNOCK = 10000;
/** Somebody who ran is out of breath when the chase began in a car. */
const SPENT = 5;

type Runner = Walker & OnFoot;

/** Somebody to arrest, on foot or at the wheel, and to bring to the police station. */
export class ChaseJob implements Job {
  title: string;
  order = '';
  act: string | null = null;
  goal: Job['goal'];
  gauge: Job['gauge'] = null;
  time: number | null = null;
  busy = false;
  jet = null;
  stage: 'way' | 'spot' | 'car' | 'run' | 'held' | 'ride' = 'way';
  who: Runner | null = null;
  car: Vehicle | null = null;
  private patrol: Vehicle | null = null;
  private seated: object | null = null;
  private street: { edge: Edge; side: 1 | -1 } | null = null;
  private next: [number, number] | null = null;
  private breath = BREATH;
  private nerve = 1;
  private shaken = 0;
  private lost = 0;
  private knocks = 0;
  private wasDown = false;
  private still = 0;
  private look = 0;
  private byCar = false;

  constructor(private t: Site, private at: Spot, readonly kind: 'foot' | 'car', private stations: readonly { x: number; z: number; name: string }[], private say: (t: string, ms: number) => void) {
    this.title = kind === 'foot' ? 'Vol à la tire' : 'Voiture volée';
    this.goal = { x: at.x, z: at.z };
  }

  owns(): boolean { return false; }
  cares(w: Walker): boolean { return w === this.who; }
  draw(): void {}

  /** People and things that get in the way of a runner. */
  private pushes = [(x: number, z: number, r: number) => this.t.push(x, z, r), (x: number, z: number, r: number) => this.t.fleet.push(x, z, r)];

  private show(p: { x: number; z: number; angle: number }): void {
    const { t } = this, w = t.people.post(p.x, p.z, p.angle, t.random() < 0.3, dress(t.random));
    w.task = null;
    this.who = Object.assign(w, { led: true, stuck: 0, dodge: 0 });
  }

  private set(): void {
    const { t, at } = this;
    if (this.kind === 'car') {
      const p = kerb(t, at.edge, at.s, 'auto');
      if (p) { this.car = park(t, 'auto', Math.floor(t.random() * paintCount('auto')), p); this.goal = { x: p.x, z: p.z }; this.stage = 'spot'; return; }
      this.title = 'Vol à la tire';
    }
    const side = t.random() < 0.5 ? 1 : -1, p = pavement(t, at.edge, at.s, side) ?? pavement(t, at.edge, at.s, -side as 1 | -1) ?? at;
    this.show(p);
    this.stage = 'spot';
  }

  /** Has the suspect seen the police? */
  private alarmed(me: Me, p: { x: number; z: number }, near: number): boolean {
    const d = gap(me, p), { vehicle: v } = me;
    return d < near && (d < 9 || this.t.sight(me.x, me.z, p.x, p.z)) || (!!v?.siren && d < WARY.siren);
  }

  // --- On foot ---

  /** The corner to run to: the one that leads away from the player. */
  private choose(me: Me): void {
    const { graph } = this.t, w = this.who!;
    let from = this.street;
    if (!from) {
      let best = Infinity;
      for (const e of graph.edges) {
        if (e.length < 12) continue;
        const s = progress(e.pts, w.x, w.z), p = along(e.pts, s, 0), d = Math.hypot(p.x - w.x, p.z - w.z) + (Math.cos(p.angle) * (w.x - me.x) + Math.sin(p.angle) * (w.z - me.z) < 0 ? 2 : 0);
        if (d >= best) continue;
        best = d;
        from = { edge: e, side: -(w.x - p.x) * Math.sin(p.angle) + (w.z - p.z) * Math.cos(p.angle) >= 0 ? 1 : -1 };
      }
      this.street = from!;
    }
    const { edge, side } = this.street!, s = progress(edge.pts, w.x, w.z), half = (e: Edge) => e.road.width / 2 + 1.35;
    // Still in this street: a few metres further along the pavement.
    if (s < edge.length - Math.max(2, edge.twin.gate) - 1) { const p = along(edge.pts, Math.min(edge.length, s + 7), side * half(edge)); this.next = [p.x, p.z]; return; }
    const n = graph.nodes[edge.to];
    const score = (e: Edge) => { const p = along(e.pts, Math.min(e.length, 45), 0), a = along(e.pts, 1, 0).angle; return gap(p, me) - gap(n, me) + this.t.random() * 25 - (e === edge.twin ? 30 : 0) - (this.t.inside(p.x + Math.cos(a) * 15, p.z + Math.sin(a) * 15) ? 0 : 500) - (e.length < 12 ? 40 : 0); };
    const to = n.out.reduce((b, e) => (score(e) > score(b) ? e : b)), k = (o: 1 | -1) => { const p = along(to.pts, Math.max(3, to.gate), o * half(to)); return { o, p, d: Math.hypot(p.x - w.x, p.z - w.z) }; }, [a, b] = [k(1), k(-1)], best = a.d < b.d ? a : b;
    this.street = { edge: to, side: best.o };
    this.next = [best.p.x, best.p.z];
  }

  private run(dt: number, me: Me): void {
    const w = this.who!;
    if (w.down > 0) { this.next = null; w.speed = 0; return; }
    const d = gap(me, w), scared = d < 45;
    this.breath = Math.max(-2, Math.min(BREATH, this.breath + (scared ? -dt : dt * 0.6)));
    if (!this.next || Math.hypot(this.next[0] - w.x, this.next[1] - w.z) < 1.6 || (this.look -= dt) < 0) { this.look = 4; this.choose(me); }
    go(w, this.next, dt, this.breath > 0 ? SPRINT : TIRED, this.pushes, this.t.random);
  }

  // --- At the wheel ---

  private flee(me: Me): void {
    const { t } = this, v = this.car!;
    for (let n = 0; n < 24; n++) {
      const e = t.graph.edges[Math.floor(t.random() * t.graph.edges.length)];
      if (!e.drivable || e.length < 40) continue;
      const p = along(e.pts, e.length / 2, 0);
      if (!t.inside(p.x, p.z) || gap(p, v) < 450 || (p.x - v.x) * (me.x - v.x) + (p.z - v.z) * (me.z - v.z) > (n < 14 ? 0 : Infinity)) continue;
      if (t.traffic.depart(v, p.x, p.z)) { v.driver!.flight = FLIGHT; return; }
    }
  }

  /** Out of the car, one way or another. */
  private bail(me: Me): void {
    const { t } = this, v = this.car!, c = Math.cos(v.heading), s = Math.sin(v.heading);
    t.traffic.forget(v, true);
    v.speed = 0;
    t.fleet.settle(v);
    const spots = [-1, 1].map((k) => ({ x: v.x - s * k * (v.spec.width / 2 + 0.55), z: v.z + c * k * (v.spec.width / 2 + 0.55), angle: v.heading + (k * Math.PI) / 2 }));
    this.show(spots.filter((p) => free(t, p, 0) || !t.push(p.x, p.z, 0.3)).sort((a, b) => gap(b, me) - gap(a, me))[0] ?? spots[0]);
    this.byCar = true;
    this.breath = SPENT;
    this.stage = 'run';
    this.say('Le suspect abandonne la voiture : rattrapez-le à pied', 5000);
  }

  shock(v: Vehicle, dv: number): void {
    if (this.stage !== 'car' || dv < 1 || this.shaken > 0 || (v !== this.car && v !== this.patrol)) return;
    if (this.car && this.patrol && gap(this.car, this.patrol) < 8) { this.shaken = 0.8; this.nerve -= Math.min(0.5, dv * RAM); }
  }

  press(me: Me): void {
    const w = this.who;
    if (!w || me.vehicle || !me.up) return;
    if ((this.stage === 'run' || this.stage === 'spot') && gap(me, w) < GRAB) {
      this.stage = 'held';
      this.say('« ¡Policía! ¡Quieto! » Suspect menotté : amenez-le à votre voiture', 5000);
    } else if (this.stage === 'held' && this.near(me)) {
      w.led = false;
      this.t.people.remove(w);
      this.stage = 'ride';
      this.seated = null;
    }
  }

  private near(me: Me): boolean { const v = this.patrol; return !!v && v.distance(me.x, me.z) < 2.2 && gap(this.who!, me) < 5 && Math.abs(v.speed) < 1; }

  update(dt: number, me: Me): Outcome | null {
    const { t } = this;
    if (me.vehicle?.kind === 'patrullero') this.patrol = me.vehicle;
    this.act = null;
    this.gauge = null;
    this.time = null;
    this.shaken -= dt;
    if (this.stage === 'way') {
      this.order = `Allez ${t.address(this.at.x, this.at.z)}`;
      if (gap(me, this.at) > THERE || !t.ready(this.at.x, this.at.z, 45)) return null;
      this.set();
    }
    const w = this.who, v = this.car;
    if (v && !w && (!t.fleet.all.has(v) || me.vehicle === v)) return { ok: false, pay: 0, text: 'Le suspect a disparu' };
    if (w && this.stage !== 'ride' && !t.people.has(w)) return { ok: false, pay: 0, text: 'Le suspect a disparu' };
    if (w) { const down = w.down > 0; if (down && !this.wasDown) this.knocks++; this.wasDown = down; }
    const target = this.stage === 'ride' ? null : w ?? v;
    if (target) this.goal = { x: target.x, z: target.z };

    // Left behind, seen or not.
    if (this.stage === 'spot' || this.stage === 'car' || this.stage === 'run') {
      const d = gap(me, target!), far = this.stage === 'run' ? LOST.foot : LOST.car;
      this.lost = d > far ? this.lost + dt : Math.max(0, this.lost - dt * 2);
      if (this.lost > 0) this.time = GONE - this.lost;
      if (this.lost > GONE) return { ok: false, pay: 0, text: 'Le suspect vous a échappé' };
    }
    if (this.stage === 'spot') {
      if (v) {
        this.order = 'Approchez-vous de la voiture volée';
        if (!this.alarmed(me, v, WARY.car)) return null;
        this.flee(me);
        if (v.driver) { this.stage = 'car'; this.say('Il démarre ! Suivez-le, et touchez sa voiture pour l\'arrêter', 5000); } else this.bail(me);
        return null;
      }
      this.order = 'Approchez-vous du suspect';
      if (!me.vehicle && gap(me, w!) < GRAB) this.act = 'E : arrêter le suspect';
      if (this.alarmed(me, w!, WARY.foot)) { this.stage = 'run'; this.say(me.vehicle ? 'Il s\'enfuit ! Descendez et rattrapez-le' : 'Il s\'enfuit ! Courez (Maj)', 4000); }
      return null;
    }
    if (this.stage === 'car') {
      const c = v!;
      if (!c.driver || c.damage.health < 0.3) { this.bail(me); return null; }
      const d = c.driver, left = d.plan ? d.plan.slice(d.leg).reduce((s, e) => s + e.length, 0) - d.s : 0;
      if ((d.arrived || left < 70) && (this.look -= dt) < 0) { this.look = 1; this.flee(me); }
      if (Math.abs(c.speed) < 1.2 && gap(me, c) < 9) this.nerve -= dt * BOXED; else this.nerve = Math.min(1, this.nerve + dt * 0.008);
      this.order = 'Arrêtez la voiture : percutez-la ou bloquez-la';
      this.gauge = { label: 'Sang-froid du fuyard', value: Math.max(0, this.nerve) };
      if (this.nerve <= 0) this.bail(me);
      return null;
    }
    if (this.stage === 'run') {
      this.run(dt, me);
      this.order = me.vehicle ? 'Descendez (F) pour l\'arrêter' : 'Rattrapez le suspect';
      this.gauge = { label: 'Souffle du suspect', value: Math.max(0, this.breath / BREATH) };
      if (!me.vehicle && me.up && gap(me, w!) < GRAB) this.act = 'E : arrêter le suspect';
      return null;
    }
    if (this.stage === 'held') {
      const p = w!, d = gap(me, p);
      if (p.down <= 0) go(p, !me.vehicle && d > 1.4 ? [me.x - Math.cos(me.heading) * 1.1, me.z - Math.sin(me.heading) * 1.1] : null, dt, 5, this.pushes, t.random);
      // Left alone, one tries one's luck.
      if (d > 22) { this.stage = 'run'; this.street = this.next = null; this.breath = BREATH; this.say('Le suspect en profite pour filer !', 4000); return null; }
      this.goal = this.patrol ? { x: this.patrol.x, z: this.patrol.z } : null;
      this.order = this.patrol ? 'Amenez le suspect à votre voiture' : 'Il vous faut une voiture de patrouille';
      if (!me.vehicle && this.near(me)) this.act = 'E : faire monter le suspect';
      return null;
    }
    const c = this.patrol!;
    if (!t.fleet.all.has(c) || c.burnt > 0.2) return { ok: false, pay: 0, text: 'La voiture de patrouille est perdue' };
    // On the back seat, also after a repair, which makes the model anew.
    if (c.rig && c.rig !== this.seated) { this.seated = c.rig; c.rig.passenger({ side: 1, top: w!.tint[0], skin: w!.tint[2], hair: w!.tint[3] }); }
    const s = this.stations.reduce((a, b) => (gap(a, c) < gap(b, c) ? a : b));
    this.goal = { x: s.x, z: s.z, r: 5 };
    this.order = me.vehicle === c ? `Conduisez le suspect : ${s.name}` : 'Remontez dans la voiture (F)';
    this.still = me.vehicle === c && Math.hypot(c.vx, c.vz) < 0.6 && c.distance(s.x, s.z) < DOOR - 4 ? this.still + dt : 0;
    if (this.still < 0.6) return null;
    return { ok: true, pay: Math.max(15000, (this.byCar ? PAY.car : PAY.foot) - this.knocks * KNOCK), text: `${s.name} : suspect remis${this.knocks ? ', prime réduite car il a été renversé' : ''}` };
  }

  end(): void {
    const { t, who: w, car: v } = this;
    if (this.stage === 'ride') this.patrol?.rig?.passenger(null);
    else if (w && t.people.has(w)) { w.led = false; t.people.dismiss(w); }
    if (v && t.fleet.all.has(v) && v.driver?.flight) t.traffic.forget(v, false);
  }
}
