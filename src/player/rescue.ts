import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HospitalData } from '../map/types';
import { type Ambulances, liveryOf } from '../vehicles/ambulances';
import type { Fleet, Vehicle } from '../vehicles/fleet';
import { along, type Edge, type StreetGraph } from '../vehicles/graph';
import { finish, tube } from '../vehicles/shapes';
import type { Traffic } from '../vehicles/traffic';
import { materials } from '../world/materials';
import { Part } from './body';
import { go, type OnFoot, type Push } from './errand';
import type { People, Walker } from './people';
import { Figure, type Look } from './player';

/** White coat over green trousers. The real outfit was not checked: this one is invented. */
const COAT: Look = { [Part.Top]: [0xeef0ee, 0.85], [Part.Bottom]: [0x1f6b4a, 0.9], [Part.Skin]: [0xc08a68, 0.6], [Part.Hair]: [0x18110d, 0.6], [Part.Shoe]: [0x101112, 0.5] };

/** One ambulance picks up everybody within this distance, m. */
const AREA = 38;
/** An idle ambulance this close comes itself; otherwise one is on its way from the hospital. */
const CLOSE = 420;
/** Real minutes, shortened: speed of an ambulance one does not see, and the longest it takes, m/s and s. */
const PACE = 26, LONGEST = 24;
/** Where the ambulance comes into sight, m of road before the place. */
const APPEARS = 130;
/** Seconds of care, and the longest the crew may take for a walk before one lets it pass. */
const CARE = 4.5, WALK = 16;
/** Nobody sees any more what happens this far away, m. */
const GONE = 250;
export const HIGH = 0.72;

export class Medic extends Figure implements OnFoot {
  x = 0; z = 0; heading = 0; speed = 0; phase = 0; stuck = 0; dodge = 0;
  constructor() { super(COAT, [finish(new THREE.CylinderGeometry(0.177, 0.177, 0.06, 20, 1, true).scale(0.7, 1, 1).translate(0, 1.12, 0), 0x1f8a55, [0.4, 0, 0])]); }

  place(y: number, pose: 'walk' | 'kneel' | 'carry'): void {
    this.group.position.set(this.x, y, this.z);
    this.group.rotation.y = -this.heading;
    this.walk(this.phase, Math.min(1, this.speed / 3.4), false);
    if (pose === 'kneel') this.kneel(this.phase);
    else if (pose === 'carry') this.grasp();
  }

  /** On one knee, both hands at work. */
  kneel(t: number): void {
    this.group.position.y -= 0.42;
    this.torso.rotation.z = -0.5;
    [0, 1].forEach((i) => { this.legs[i].rotation.z = i ? 0.1 : 1.45; this.knees[i].rotation.z = -1.5; this.arms[i].rotation.z = 0.95 + 0.12 * Math.sin(t * 3 + i * 2); });
  }

  /** Hands on the stretcher. */
  grasp(up = 0.12): void { this.arms.forEach((a) => { a.rotation.z = up; }); }
}

/** Two poles and a cloth, along x, the head towards -x. */
export function litter(): THREE.BufferGeometry {
  return mergeGeometries([-0.27, 0.27].map((z) => tube([-1.15, 0, z], [1.15, 0, z], 0.02, 0xb9bdc0)).concat(finish(new THREE.BoxGeometry(1.9, 0.03, 0.52), 0xd9742b, [0.9, 0, 0])).map((g) => (g.index ? g.toNonIndexed() : g)));
}

/** People on the ground at one place, and the ambulance that comes for them. */
export interface Call {
  x: number; z: number;
  phase: 'phone' | 'road' | 'reach' | 'care' | 'carry' | 'back';
  /** Seconds left before the next thing happens, and spent on this one. */
  wait: number; spent: number;
  base: HospitalData | null; v: Vehicle | null; plan: Edge[] | null;
  patient: Walker | null;
  crew: Medic[]; litter: THREE.Mesh | null;
  stuck: number; tries: number; saved: number;
}

/** Somebody always calls 107: an ambulance of the nearest emergency ward comes, and takes the wounded away. */
export class Rescue {
  readonly group = new THREE.Group();
  readonly calls: Call[] = [];
  /** People taken to a hospital, alive or not. */
  taken = 0;
  private pushes: Push[];
  private height: (x: number, z: number) => number;
  onSend: (c: Call) => void = () => {};

  constructor(private graph: StreetGraph, private fleet: Fleet, private traffic: Traffic, private ambulances: Ambulances, private people: People,
    streets: { push: Push; height: (x: number, z: number) => number }, private random: () => number = Math.random) {
    this.height = streets.height;
    this.pushes = [streets.push, (x, z, r) => fleet.push(x, z, r)];
  }

  /** The crews at work, whom nobody runs over. */
  /** Those whom the player takes care of. */
  reserved: (w: Walker) => boolean = () => false;
  private get wounded(): Walker[] { return this.people.wounded().filter((w) => !this.reserved(w)); }

  crews(): { x: number; z: number; r: number }[] { return this.calls.flatMap((c) => c.crew.map((m) => ({ x: m.x, z: m.z, r: 0.35 }))); }

  private waiting(c: Call): Walker | null {
    const d = (w: Walker) => Math.hypot(w.x - c.x, w.z - c.z), list = this.wounded.filter((w) => d(w) < AREA && !this.calls.some((o) => o !== c && o.patient === w));
    // The living first, then the closest.
    return list.sort((a, b) => Number(a.wound!.dead) - Number(b.wound!.dead) || d(a) - d(b))[0] ?? null;
  }

  update(dt: number, x: number, z: number): void {
    if (dt <= 0) return;
    for (const w of this.wounded) {
      if (w.wound!.age < 1 || this.calls.some((c) => c.patient === w || Math.hypot(c.x - w.x, c.z - w.z) < AREA)) continue;
      this.calls.push({ x: w.x, z: w.z, phase: 'phone', wait: 4 + this.random() * 4, spent: 0, base: null, v: null, plan: null, patient: null, crew: [], litter: null, stuck: 0, tries: 0, saved: 0 });
    }
    for (const c of [...this.calls]) {
      c.spent += dt;
      if (Math.hypot(c.x - x, c.z - z) > GONE) { this.vanish(c); continue; }
      if (c.v && (!c.v.driver || !this.fleet.all.has(c.v) || c.v.damage.health < 0.15)) this.lose(c);
      if (c.phase === 'phone') this.phone(c, dt, x, z);
      else if (c.phase === 'road') this.road(c, dt);
      else this.work(c, dt);
    }
  }

  /** Out of sight, it all ends well, or as it has to. */
  private vanish(c: Call): void {
    for (let w = this.waiting(c); w; w = this.waiting(c)) { this.people.remove(w); w.wound = null; this.taken++; }
    this.close(c);
  }

  /** The ambulance was stolen, wrecked or burnt: another one has to come. */
  private lose(c: Call): void {
    if (c.v) { this.traffic.watched.delete(c.v); if (!c.v.rig) c.v.siren = false; }
    this.dismiss(c);
    Object.assign(c, { v: null, plan: null, phase: 'phone', wait: 6, tries: c.tries + 1 });
  }

  private dismiss(c: Call): void {
    for (const m of c.crew) { this.group.remove(m.group); m.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); }
    if (c.litter) { this.group.remove(c.litter); c.litter.geometry.dispose(); }
    if (c.patient?.wound) c.patient.wound.lift = 0;
    Object.assign(c, { crew: [], litter: null, patient: null });
  }

  private close(c: Call): void {
    const { v } = c;
    this.dismiss(c);
    this.calls.splice(this.calls.indexOf(c), 1);
    if (!v) return;
    this.traffic.watched.delete(v);
    if (!v.driver) return;
    v.driver.hold = false;
    if (!c.base || !this.ambulances.bring(v, c.base, c.saved > 0)) { v.siren = false; this.traffic.free(v); }
  }

  private phone(c: Call, dt: number, x: number, z: number): void {
    if (!this.waiting(c)) return this.close(c);
    if ((c.wait -= dt) > 0) return;
    if (c.plan) return this.arrive(c, x, z);
    c.base = this.ambulances.closest(c.x, c.z);
    const near = [...this.fleet.all].filter((v) => {
      if (v.kind !== 'ambulancia' || v.rig || v.damage.health < 0.5 || v.burnt || this.calls.some((o) => o.v === v) || Math.hypot(v.x - c.x, v.z - c.z) > CLOSE) return false;
      // Those at work, or with somebody on board, go on.
      const m = this.ambulances.missions.get(v);
      return v.driver ? m?.phase === 'out' : v.driver === null && Math.hypot(v.x - (c.base?.bay?.[0] ?? Infinity), v.z - (c.base?.bay?.[1] ?? 0)) < 32;
    });
    const there = this.graph.closest(c.x, c.z);
    // By the streets, not as the crow flies: one-way streets make long detours.
    const way = (v: Vehicle) => { const here = v.driver ? { edge: v.driver.edge, s: v.driver.s } : this.graph.closest(v.x, v.z, v.heading), plan = here && there && this.graph.route(here, there); return plan ? plan.reduce((s, e) => s + e.length, 0) - here.s : Infinity; };
    for (const { v } of c.tries ? [] : near.map((v) => ({ v, m: way(v) })).filter((o) => o.m < CLOSE).sort((a, b) => a.m - b.m).slice(0, 2)) if (this.hire(c, v)) return;
    // None around: one has left the hospital, and comes into sight later.
    const [gx, gz] = c.base ? c.base.gate ?? [c.base.x, c.base.z] : [c.x, c.z], from = this.graph.closest(gx, gz);
    const plan = there && from && this.graph.route(from, there);
    c.wait = 8;
    if (!plan) return;
    c.plan = plan;
    c.wait = Math.min(LONGEST, Math.max(0, plan.reduce((s, e) => s + e.length, 0) - APPEARS) / PACE);
    this.onSend(c);
  }

  private hire(c: Call, v: Vehicle): boolean {
    this.ambulances.missions.delete(v);
    if (!this.traffic.hire(v, c.x, c.z)) return false;
    // Stops short of whoever lies there.
    v.driver!.goal = Math.max(8, v.driver!.goal! - 7);
    v.siren = true;
    this.traffic.watched.add(v);
    const told = !!c.plan;
    Object.assign(c, { v, plan: null, phase: 'road', spent: 0, stuck: 0 });
    if (!told) this.onSend(c);
    return true;
  }

  /** Puts the ambulance in the street, some way before the place and not before the eyes of the player. */
  private arrive(c: Call, x: number, z: number): void {
    const there = this.graph.closest(c.x, c.z)!, plan = c.plan!;
    let left = 0;
    for (let k = plan.length - 1; k >= 0 && left < 380; k--) {
      const e = plan[k], end = k === plan.length - 1 ? there.s : e.length;
      for (let s = end - 12; s > 12; s -= 16) {
        if (left + end - s < APPEARS) continue;
        const p = along(e.pts, s, 0);
        if (Math.hypot(p.x - x, p.z - z) < 60 || this.traffic.seen(p.x, p.z)) continue;
        const v = this.traffic.launch('ambulancia', c.base ? liveryOf(c.base) : 0, e, s);
        if (!v) continue;
        if (this.hire(c, v)) return;
        this.traffic.free(v);
      }
      left += end;
    }
    // No room, or the player is looking: a moment later, by another way if need be.
    c.wait = 2;
    if (++c.tries > 6) c.plan = null;
  }

  private road(c: Call, dt: number): void {
    const v = c.v!, d = v.driver!, far = Math.hypot(v.x - c.x, v.z - c.z);
    c.stuck = Math.abs(v.speed) < 0.4 ? c.stuck + dt : 0;
    if (!this.waiting(c)) return this.close(c);
    if (d.arrived || (c.stuck > 1.5 && far < 20) || (c.stuck > 3.5 && far < 60)) {
      d.hold = true;
      const [bx, bz] = this.doors(v);
      c.crew = [0, 1].map((i) => {
        const m = new Medic();
        Object.assign(m, { x: bx - Math.sin(v.heading) * (i - 0.5) * 1.1, z: bz + Math.cos(v.heading) * (i - 0.5) * 1.1, heading: v.heading, phase: i * 2 });
        this.group.add(m.group);
        return m;
      });
      this.next(c);
    } else if (c.stuck > 35 && !this.traffic.seen(v.x, v.z)) { this.traffic.free(v); this.lose(c); }
  }

  /** In the street behind the back doors. */
  private doors(v: Vehicle): [number, number] { const b = v.spec.length / 2 + 0.7; return [v.x - Math.cos(v.heading) * b, v.z - Math.sin(v.heading) * b]; }

  private next(c: Call): void { Object.assign(c, { patient: this.waiting(c), spent: 0 }); c.phase = c.patient ? 'reach' : 'back'; }

  private work(c: Call, dt: number): void {
    const v = c.v!, w = c.patient, step = (m: Medic, goal: [number, number] | null, pace: number) => go(m, goal, dt, pace, this.pushes, this.random);
    const look = (m: Medic, x: number, z: number) => { m.heading = Math.atan2(z - m.z, x - m.x); };
    if (c.phase === 'back' || !w || !this.people.has(w)) {
      // Nobody left: back on board, and off to the hospital.
      const at = this.doors(v), home = c.crew.map((m) => step(m, at, 2.6) || Math.hypot(m.x - at[0], m.z - at[1]) < 1.3).every(Boolean);
      for (const m of c.crew) m.place(this.height(m.x, m.z), 'walk');
      c.phase = 'back';
      if (w) c.patient = null;
      if (home || c.spent > WALK) this.close(c);
      return;
    }
    const ux = Math.cos(w.heading), uz = Math.sin(w.heading), hurt = w.wound!, mx = w.x + ux * 0.8, mz = w.z + uz * 0.8;
    if (c.phase === 'reach') {
      const there = c.crew.map((m, i) => step(m, [mx - uz * (i ? 0.6 : -0.6), mz + ux * (i ? 0.6 : -0.6)], 3.4)).every(Boolean);
      for (const m of c.crew) m.place(this.height(m.x, m.z), 'walk');
      if (!there && c.spent < WALK) return;
      hurt.life = hurt.dead ? hurt.life : Infinity; // in good hands
      c.phase = 'care';
      c.spent = 0;
    } else if (c.phase === 'care') {
      for (const m of c.crew) { m.speed = 0; m.phase += dt; look(m, mx, mz); m.place(this.height(m.x, m.z), 'kneel'); }
      if (c.spent < (hurt.dead ? CARE * 0.6 : CARE)) return;
      c.litter = new THREE.Mesh(litter(), materials.solid);
      c.litter.castShadow = true;
      this.group.add(c.litter);
      // One at each end, the one who leads on the side of the doors.
      const [bx, bz] = this.doors(v), k = (bx - mx) * ux + (bz - mz) * uz > 0 ? 1 : -1;
      c.crew.forEach((m, i) => Object.assign(m, { x: mx + ux * k * (i ? -1.3 : 1.3), z: mz + uz * k * (i ? -1.3 : 1.3), stuck: 0, dodge: 0 }));
      hurt.lift = HIGH;
      c.phase = 'carry';
      c.spent = 0;
    } else {
      const at = this.doors(v), [a, b] = c.crew;
      step(a, at, 1.9);
      const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz) || 1, cx = dx / d, cz = dz / d;
      b.x = a.x - cx * 2.6; b.z = a.z - cz * 2.6; b.heading = Math.atan2(cz, cx); b.speed = a.speed; b.phase += a.speed * dt * 2.6;
      for (const m of c.crew) m.place(this.height(m.x, m.z), 'carry');
      const x = a.x - cx * 1.3, z = a.z - cz * 1.3, y = this.height(x, z);
      c.litter!.position.set(x, y + HIGH + 0.02, z);
      c.litter!.rotation.y = -Math.atan2(cz, cx);
      // On the back, feet first: the body lies behind its feet.
      Object.assign(w, { x: x + cx * 0.85, z: z + cz * 0.85, heading: Math.atan2(cz, cx) });
      if (Math.hypot(a.x - at[0], a.z - at[1]) > 1.1 && c.spent < WALK * 1.5) return;
      this.people.remove(w);
      if (!hurt.dead) c.saved++;
      w.wound = null;
      this.taken++;
      this.group.remove(c.litter!);
      c.litter!.geometry.dispose();
      c.litter = null;
      this.next(c);
    }
  }
}

const SPOTS = 48, STAYS = 200;

/** Blood on the ground: it spreads, dries, and goes with the rain. */
export class Blood {
  readonly mesh: THREE.InstancedMesh;
  readonly spots: { x: number; z: number; r: number; most: number; age: number; turn: number }[] = [];
  private known = new WeakMap<Walker, { x: number; z: number; r: number; most: number; age: number; turn: number }>();

  constructor(private height: (x: number, z: number) => number, private random: () => number = Math.random) {
    // An uneven puddle with a few drops around.
    const wobble = (r: number, n: number, k: number) => { const s = new THREE.Shape(); for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, q = r * (1 + 0.16 * Math.sin(a * 3 + k) + 0.1 * Math.sin(a * 5 + k * 2)); if (i) s.lineTo(Math.cos(a) * q, Math.sin(a) * q); else s.moveTo(Math.cos(a) * q, Math.sin(a) * q); } return new THREE.ShapeGeometry(s); };
    const g = mergeGeometries([wobble(0.8, 28, 0), ...[[1, 0.2, 0.09], [-0.7, 0.75, 0.12], [0.3, -1.02, 0.07], [-1, -0.35, 0.06]].map(([x, y, r]) => wobble(r, 10, x).translate(x, y, 0))]).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x330204, roughness: 0.35, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), SPOTS);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  update(dt: number, wounded: Walker[], rain: number): void {
    for (const w of wounded) {
      const o = w.wound!;
      if (o.lift || o.age < 1.4 || !o.blood) continue;
      let s = this.known.get(w);
      if (!s) {
        s = { x: w.x + Math.cos(w.heading) * 1.1, z: w.z + Math.sin(w.heading) * 1.1, r: 0.08, most: 0, age: 0, turn: this.random() * 6 };
        this.known.set(w, s);
        this.spots.push(s);
        if (this.spots.length > SPOTS) this.spots.shift();
      }
      s.most = 0.18 + 0.75 * o.blood;
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = this.spots.length - 1; i >= 0; i--) { const s = this.spots[i]; s.age += dt * (1 + rain * 5); s.r += (s.most - s.r) * Math.min(1, dt * 0.12); if (s.age > STAYS) this.spots.splice(i, 1); }
    this.spots.forEach((s, i) => { const r = s.r * Math.min(1, (STAYS - s.age) / 25); this.mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, this.height(s.x, s.z) + 0.014, s.z), q.setFromAxisAngle(up, s.turn), new THREE.Vector3(r, 1, r))); });
    this.mesh.count = this.spots.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
