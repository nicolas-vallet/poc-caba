import * as THREE from 'three';
import { Firefighter, FLOW, HOSE, hose, type Jet } from '../fire/brigade';
import type { Fire, Fuel } from '../fire/fires';
import type { Vehicle } from '../vehicles/fleet';
import { materials } from '../world/materials';
import { gap, type Job, kerb, type Me, type Outcome, park, type Site, type Spot } from './site';

/** The fire is lit when the player gets this close, and belongs to the call within this distance of it, m. */
const LIT = 150, MINE = 38;
/** How far the water goes, m. */
const THROW = 17;
/** One line of the player gives as much as four: two would never get the better of a whole shop. Invented, so that one person can do it. */
const LINES = 4;
/** Seconds at the fire after which others come to help. */
const PATIENCE = 200;
/** What a call brings: for coming, and for what has been saved, pesos. Invented. */
const PAY = 26000, SAVED = 26000;

/** A fire to put out: drive there, take the hose, drown it. */
export class FireJob implements Job {
  title = 'Incendie';
  order = '';
  act: string | null = null;
  goal: Job['goal'];
  gauge: Job['gauge'] = null;
  time: number | null = null;
  busy = false;
  jet: Jet | null = null;
  readonly group = new THREE.Group();
  private stage: 'way' | 'fight' = 'way';
  private engine: Vehicle | null = null;
  private trail: number[] = [];
  private line: THREE.Mesh | null = null;
  private drawn = 0;
  private first: Fire | null = null;
  private seconds = 0;
  private quiet = 0;
  private others = 0;
  private known = new Set<Fire>();
  private clock = 0;

  constructor(private t: Site, private at: Spot, private figure: () => Firefighter | null, private say: (t: string, ms: number) => void) {
    this.goal = { x: at.x, z: at.z };
    this.order = `Allez ${t.address(at.x, at.z)}`;
  }

  owns(x: number, z: number): boolean { return this.seconds < PATIENCE && Math.hypot(x - this.at.x, z - this.at.z) < MINE; }
  cares(): boolean { return false; }
  shock(): void {}

  private mine(): Fire[] { return this.t.fires.list.filter((f) => gap(f.fuel.at(), this.at) < MINE); }

  /** Something that stands there burns; if nothing does, a car. */
  private light(): void {
    const { fires, random } = this.t, want = random();
    const good = (f: Fuel) => (f.vehicle ? !f.vehicle.driver && !f.vehicle.rig && !f.vehicle.fallen && f.kind !== 'bici' && f.kind !== 'autobomba' : f.kind === 'dump' || f.kind === 'bell' || f.kind === 'shop');
    const rank = (f: Fuel) => gap(f.at(), this.at) / 25 + (f.kind === 'shop' ? (want < 0.3 ? -2 : 2) : f.vehicle ? (want < 0.7 ? -1 : 0) : want < 0.7 ? 0 : -1);
    for (const f of [...fires.around(this.at.x, this.at.z, 26)].filter(good).sort((a, b) => rank(a) - rank(b)).slice(0, 6)) if ((this.first = fires.light(f, undefined, undefined, 0.1))) break;
    if (!this.first) {
      const p = kerb(this.t, this.at.edge, this.at.s, 'auto') ?? this.at;
      this.first = fires.light(fires.ofVehicle(park(this.t, 'auto', Math.floor(random() * 60), p)), undefined, undefined, 0.1);
    }
    if (!this.first) return;
    Object.assign(this.at, { x: this.first.fuel.at().x, z: this.first.fuel.at().z });
    this.title = this.first.fuel.kind === 'shop' ? 'Commerce en feu' : this.first.fuel.vehicle ? 'Véhicule en feu' : 'Conteneur en feu';
  }

  private stow(): void {
    this.busy = false;
    this.trail = [];
    this.jet = null;
    this.figure()?.rest();
    if (this.line) { this.line.removeFromParent(); this.line.geometry.dispose(); this.line = null; }
  }

  private back(v: Vehicle): [number, number] { const b = v.spec.length / 2 + 0.05; return [v.x - Math.cos(v.heading) * b, v.z - Math.sin(v.heading) * b]; }

  press(me: Me): void {
    const v = this.engine;
    if (me.vehicle || !v || v.distance(me.x, me.z) > 1.8) return;
    if (this.busy) { this.stow(); return; }
    this.busy = true;
    this.trail = [...this.back(v)];
    this.say('Visez le bas des flammes, et arrosez encore un peu quand elles ont disparu', 6000);
  }

  update(dt: number, me: Me): Outcome | null {
    const { fires } = this.t;
    if (me.vehicle?.kind === 'autobomba') this.engine = me.vehicle;
    if (this.stage === 'way') {
      if (gap(me, this.at) > LIT || !this.t.ready(this.at.x, this.at.z, 45)) return null;
      this.light();
      this.stage = 'fight';
    }
    const list = this.mine(), v = this.engine;
    for (const f of list) if (!this.known.has(f)) { this.known.add(f); if (this.known.size > 1) this.others++; }
    const near = gap(me, this.at) < 60;
    if (near) this.seconds += dt;
    const power = list.reduce((s, f) => s + f.power, 0), top = list.reduce<Fire | null>((b, f) => (!b || f.power > b.power ? f : b), null);
    if (top) this.goal = { ...top.fuel.at() };
    this.gauge = near ? { label: 'Feu', value: Math.min(1, Math.sqrt(power / 9000) + (list.length ? 0.03 : 0)) } : null;
    this.quiet = list.length ? 0 : this.quiet + dt;
    if (this.quiet > 1.5) {
      const burnt = this.first?.out === 'burnt', saved = Math.max(0, 1 - (this.first?.most ?? 1) * 0.7 - this.others * 0.15);
      if (!near || !this.seconds || burnt && this.seconds < 10) return { ok: false, pay: 0, text: 'Le feu s\'est éteint sans vous' };
      return { ok: true, pay: PAY + SAVED * (burnt ? 0 : saved), text: burnt ? 'Il ne restait plus rien à sauver' : 'Feu éteint' };
    }
    // Hose in hand
    if (this.busy && (me.vehicle || !v || !this.t.fleet.all.has(v) || !me.up)) this.stow();
    if (this.busy && v && gap(me, v) > HOSE) { this.stow(); this.say('La lance est au bout : elle vous échappe', 3500); }
    this.jet = null;
    const close = !me.vehicle && !!v && v.distance(me.x, me.z) < 1.8;
    this.act = close ? (this.busy ? 'E : ranger la lance' : 'E : prendre la lance') : this.busy ? 'E ou clic gauche, maintenu : ouvrir l\'eau' : null;
    this.order = !near ? `Allez ${this.t.address(this.at.x, this.at.z)}` : this.busy ? 'Éteignez le feu' : me.vehicle ? 'Arrêtez-vous à distance du feu et descendez (F)' : v ? 'Prenez la lance à l\'arrière du camion' : 'Il vous faut un camion de pompiers';
    if (!this.busy) return null;
    const t = this.trail, n = t.length;
    if (Math.hypot(t[n - 2] - me.x, t[n - 1] - me.z) > 0.9) {
      // Back over the hose: the loop is pulled straight.
      for (let i = 2; i < n - 8; i += 2) if (Math.hypot(t[i] - me.x, t[i + 1] - me.z) < 1.1) { t.length = i; break; }
      t.push(me.x, me.z);
    }
    if (!me.sprays || (close && !this.jet && me.uses)) return null;
    const a = this.t.aim(), d = Math.hypot(a.x - me.x, a.z - me.z) || 1, k = Math.min(1, THROW / d), x = me.x + (a.x - me.x) * k, z = me.z + (a.z - me.z) * k;
    const c = (a.x - me.x) / d, s = (a.z - me.z) / d, floor = this.t.height(me.x, me.z);
    this.jet = { x: me.x + c * 0.95, y: floor + 1.1, z: me.z + s * 0.95, tx: x, ty: k < 1 ? this.t.height(x, z) : a.y, tz: z };
    fires.douse(x, z, FLOW * LINES * dt, dt);
    return null;
  }

  draw(dt: number, me: Me): void {
    this.clock += dt;
    const f = this.figure();
    if (!this.busy || !f || me.vehicle) return;
    const j = this.jet;
    if (j) f.aim(Math.atan2(j.ty - j.y + 0.06 * Math.hypot(j.tx - j.x, j.tz - j.z), Math.hypot(j.tx - j.x, j.tz - j.z)), this.clock);
    else f.carry();
    const heading = j ? Math.atan2(j.tz - me.z, j.tx - me.x) : me.heading;
    if (j) f.group.rotation.y = -heading;
    if (this.clock - this.drawn < 0.1) return;
    this.drawn = this.clock;
    const g = hose(this.trail, me.x, me.z, heading, this.t.height);
    if (!this.line) { this.line = new THREE.Mesh(g, materials.solid); this.line.castShadow = true; this.line.frustumCulled = false; this.group.add(this.line); } else { this.line.geometry.dispose(); this.line.geometry = g; }
  }

  end(): void { this.stow(); }
}
