import * as THREE from 'three';
import type { Vehicle } from '../vehicles/fleet';
import { BUS, occupants } from '../vehicles/models';
import { world } from '../world/materials';
import { bend, type Dress, foreArm, hand, ME, sitting, upperArm, watch, WRIST } from './body';
import { type Cab, cabOf, hides } from './cab';
import type { Display } from './display';
import { type Charm, charmOf } from './charms';
import { pane, paneOf, rearWindow, runs, window_, windscreen } from './glass';
import { Atlas, face, ghost, Kit, type P3, place } from './kit';
import { handlebars } from './bars';
import type { RearView } from './mirror';
import { Felt, type Stop, Swing } from './sway';
import { behind, blade, column, dashboard, door, extras, ground, hook, housing, type Needle, platform, seat, shellOf, trimOf, wheel } from './parts';

/** Turns of the steering wheel for one of the front wheels, and how far the hands go along. */
const RATIO = 6, GRIP = 1.15;
const TOP: Record<string, number> = { auto: 220, taxi: 200, ambulancia: 180, patrullero: 220, camion: 140, autobomba: 140, colectivo: 120, moto: 180 };
/** Speeds at which one shifts up, as shares of the top speed. */
const GEARS = [0, 0.16, 0.32, 0.5, 0.72, 1.02];

interface Arm { upper: THREE.Object3D; fore: THREE.Object3D; shoulder: THREE.Vector3; grip: THREE.Object3D; side: number }

/** A vehicle as seen from inside: a detailed cabin in place of the plain one, and a body cut open to look out. */
export class Interior {
  readonly group = new THREE.Group();
  readonly cab: Cab;
  /** What turns with the steering. */
  private spin = new THREE.Group();
  private needles: { o: THREE.Object3D; n: Needle; now: number }[] = [];
  private blades: THREE.Group[] = [];
  private arms: Arm[] = [];
  private cut: THREE.Mesh;
  private source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null = null;
  private was: THREE.Material | THREE.Material[];
  private revs = 0.8;
  private turned = 0;
  private atlas = new Atlas();
  private on = true;
  /** What hangs from the mirror, and the movements that shake it and the water on the panes. */
  private charm: { o: THREE.Group; is: Charm } | null = null;
  readonly swing = new Swing();
  private felt = new Felt();
  /** How far one leans over the handlebars of the vehicle, for those that lean. */
  private heart = new THREE.Vector3();

  /** `hull` is the painted body to cut open, inside `host`; `mine` is false when somebody else drives. */
  constructor(readonly vehicle: Vehicle, readonly host: THREE.Object3D, private hull: THREE.Mesh, private display: Display, private rear: RearView, readonly mine: boolean) {
    const { kind, paint, spec, line } = vehicle, c = (this.cab = cabOf(kind, paint, spec));
    this.was = hull.material;
    this.cut = new THREE.Mesh(new THREE.BufferGeometry(), this.was);
    this.cut.receiveShadow = true;
    const driver = occupants(kind, paint, line)[0], dress: Dress = mine || !driver ? ME : { top: driver.top, sleeve: driver.top, bottom: 0x1d2536, skin: driver.skin, hair: driver.hair };
    if (c.kind === 'moto' || c.kind === 'bici') this.saddle(dress); else this.cabin(dress);
    this.group.add(this.cut);
    this.show(true);
  }

  private cabin(dress: Dress): void {
    const { kind, paint, seed } = this.vehicle, c = this.cab, t = trimOf(kind, paint), { floor, belt, roof, base, back } = c, zd = c.eye[2], [dx, dy] = c.dash;
    // How much light reaches a point: little at the feet and under the dashboard.
    const shade = (x: number, y: number) => {
      const low = Math.min(1, Math.max(0, (y - floor) / (belt - floor))), high = Math.max(0, (y - belt) / (roof - belt));
      return (0.14 + 0.72 * low ** 1.5) * (1 - 0.12 * high) * (x > dx + 0.02 && y < dy - 0.1 ? 0.45 : 1);
    };
    const k = new Kit(this.atlas, shade), car = c.kind === 'car';
    const dials = dashboard(k, c, t, kind, TOP[kind] ?? 200);
    extras(k, c, kind);
    const w = c.wheel, plane = face(w.x, w.y, zd, w.tilt);
    k.at(plane, () => column(k, c, t));
    ground(k, c, t);
    shellOf(k, c, t);
    behind(k, c, t);
    const glass = housing(k, c), tie = hook(c), hung = charmOf(kind, seed);
    if (hung) {
      const ck = new Kit(this.atlas, () => shade(tie[0], tie[1]) * 1.25), o = new THREE.Group();
      hung.charm.make(ck, hung.tone);
      o.add(ck.build());
      o.position.set(...tie);
      this.group.add(o);
      this.charm = { o, is: hung.charm };
    }
    const first = car ? Math.max(c.seat[0] - 0.24, back + 0.1) : Math.max(back + 0.02, c.seat[0] - 0.24), front = c.front[0] - 0.01;
    for (const s of [-1, 1] as const) {
      if (c.kind === 'bus' && s > 0) continue;
      door(k, c, t, s, first, Math.min(front, dx + 0.34), true);
      if (car && c.rear !== null) door(k, c, t, s, back + 0.02, first, false);
      if (!car && first - back > 0.06) door(k, c, t, s, back, first, false);
    }
    seat(k, c.seat[0], c.seat[1], zd, t, car ? 0.5 : 0.52, 0.2);
    if (c.kind !== 'bus') seat(k, c.seat[0], c.seat[1], -zd, t, car ? 0.5 : 0.52, 0.2);
    if (c.rear !== null) for (const z of [-0.43, 0, 0.43]) seat(k, c.rear, c.seat[1] + 0.02, z * (base / 0.72), t, 0.46 * (base / 0.72), 0.3, z !== 0);
    if (c.kind === 'bus') platform(k, c, BUS.door[0]);
    // Panel under the windscreen outside, where the wipers rest
    k.add('soft', new THREE.BoxGeometry(0.16, 0.012, base * 2).translate(c.front[0] + 0.07, c.front[1] - 0.045, 0), 0x0c0d0e);
    for (const s of [-1, 1]) if (c.kind === 'heavy' || c.kind === 'bus') k.add('soft', new THREE.CylinderGeometry(0.016, 0.016, 0.3, 10).rotateX(Math.PI / 2 - s * 0.3).translate(c.mirrors[0] - 0.02, c.mirrors[1] + c.mirrors[4] / 2 + 0.08, s * (c.mirrors[2] - 0.12)), 0x101113);
    sitting(k, c.seat[0], c.seat[1], zd, floor, dx + 0.1, dress, !this.mine);
    const fixed = k.build(this.display.texture);
    for (const o of fixed.children) o.receiveShadow = true;
    this.group.add(fixed);

    // Steering wheel and hands
    const pivot = new THREE.Group(), sk = new Kit(this.atlas, () => shade(w.x, w.y) * 1.05);
    pivot.applyMatrix4(plane);
    wheel(sk, c, t);
    this.spin.add(sk.build());
    pivot.add(this.spin);
    this.group.add(pivot);
    const grips = new THREE.Group();
    pivot.add(grips);
    grips.name = 'grips';
    for (const s of [-1, 1] as const) {
      const a = s < 0 ? Math.PI - 0.2 : 0.2, g = new THREE.Group(), hk = new Kit(this.atlas, () => 0.72);
      hand(hk, s, dress.skin, car ? 0.0175 : 0.0155);
      g.add(hk.build());
      g.position.set(Math.cos(a) * w.r, Math.sin(a) * w.r, 0);
      // Along the rim, palm outwards
      g.rotation.z = s < 0 ? a - Math.PI : a;
      grips.add(g);
      this.arm(s, new THREE.Vector3(c.seat[0] - 0.13, c.seat[1] + 0.475, zd + s * 0.185), g, dress, () => 0.68);
    }
    this.instruments(dials);
    this.panes();

    // Mirrors: the one inside, and both outside, bent towards the driver
    const m = c.mirrors;
    if (glass) this.mirror(0.228, 0.056, glass.clone().multiply(place(0, 0, 0.0022)), -0.24, 0.24, 0.105);
    for (const s of [-1, 1]) this.mirror(m[3], m[4], face(m[0], m[1], s * m[2], 0, s < 0 ? 0.0 : -0.0), s < 0 ? -0.44 : 0.02, s < 0 ? -0.02 : 0.44, 0.17);
  }

  private saddle(dress: Dress): void {
    const c = this.cab, moto = c.kind === 'moto', bk = new Kit(this.atlas, () => 1);
    const axis = new THREE.Group(), x = moto ? 0.41 : 0.345;
    axis.position.set(x, 0, 0);
    axis.add(this.spin);
    this.group.add(axis);
    const { dials, grips, mirrors } = handlebars(bk, moto);
    this.spin.add(bk.build(this.display.texture));
    for (const [s, at] of grips) {
      const g = new THREE.Group(), hk = new Kit(this.atlas, () => 1);
      hand(hk, s, dress.skin, moto ? 0.0175 : 0.0155);
      g.add(hk.build());
      g.applyMatrix4(at);
      this.spin.add(g);
      this.arm(s, new THREE.Vector3(c.eye[0] - 0.13, c.eye[1] - 0.2, s * 0.19), g, dress, () => 0.95);
    }
    for (const [s, at] of mirrors) this.mirror(0.112, 0.066, at, s < 0 ? -0.4 : 0.02, s < 0 ? -0.02 : 0.4, 0.13, this.spin, 0.48);
    this.instruments(dials, this.spin);
  }

  private arm(side: number, shoulder: THREE.Vector3, grip: THREE.Object3D, dress: Dress, shade: () => number): void {
    const uk = new Kit(this.atlas, shade), fk = new Kit(this.atlas, shade);
    upperArm(uk, dress);
    foreArm(fk, dress);
    if (side < 0) watch(fk);
    const upper = uk.build(), fore = fk.build();
    this.group.add(upper, fore);
    this.arms.push({ upper, fore, shoulder, grip, side });
  }

  private instruments(list: Needle[], parent: THREE.Object3D = this.group): void {
    const red = new THREE.MeshStandardMaterial({ color: 0xff3b1e, emissive: 0xff2a10, emissiveIntensity: 0.5, roughness: 0.4 });
    for (const n of list) {
      const { r } = n.dial, g = new THREE.BufferGeometry(), long = r * 0.84, w = r * 0.032;
      g.setAttribute('position', new THREE.Float32BufferAttribute([-r * 0.2, -w * 1.3, 0, long, -w * 0.45, 0, long, w * 0.45, 0, -r * 0.2, w * 1.3, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      const base = new THREE.Group(), o = new THREE.Mesh(g, red);
      base.applyMatrix4(n.at);
      base.add(o);
      parent.add(base);
      this.needles.push({ o, n, now: 0 });
    }
  }

  private mirror(w: number, h: number, at: THREE.Matrix4, a0: number, a1: number, up: number, parent: THREE.Object3D = this.group, round?: number): void {
    const o = new THREE.Mesh(this.rear.glass(w, h, a0, a1, up, round), this.rear.material);
    o.applyMatrix4(at);
    o.onBeforeRender = () => { this.rear.seen = true; };
    parent.add(o);
  }

  private panes(): void {
    const c = this.cab, { base, top, belt, roof, tail } = c, [fx, fy] = c.front, [hx, hy] = c.head, side = roof - 0.06;
    const a: P3 = [fx, fy, -base], b: P3 = [fx, fy, base], d: P3 = [hx, hy, top], e: P3 = [hx, hy, -top], g = paneOf(a, b, d, e), screen = new THREE.Mesh(g, windscreen());
    screen.renderOrder = 6;
    this.group.add(screen);
    const high = Math.hypot(hx - fx, hy - fy), slope = Math.atan2(fx - hx, hy - fy), long = Math.min(0.6, high - 0.1, base * 0.92);
    // Two blades, side by side
    const at = [-base + 0.1, 0.03], turn = 1.72;
    pane.uArms.value.set(at[0], 0.02, at[1], 0.02);
    pane.uReach.value.set(long * 0.14, long, turn);
    for (const u of at) {
      const k = new Kit(this.atlas, () => 0.9), o = new THREE.Group(), turner = new THREE.Group();
      blade(k, long);
      turner.add(k.build());
      o.applyMatrix4(face(fx, fy, 0, -slope));
      turner.position.set(u, 0.02, -0.004);
      o.add(turner);
      this.group.add(o);
      this.blades.push(turner);
    }
    const from = c.kind === 'bus' ? c.back : c.kind === 'car' ? tail : Math.max(c.back, c.seat[0] - 0.24);
    for (const s of [-1, 1]) {
      if (c.kind === 'bus' && s > 0) { this.side([[c.back, 0.55, base + 0.05], [fx, 0.55, base + 0.05], [fx, side, base + 0.05], [c.back, side, base + 0.05]]); continue; }
      this.side([[c.kind === 'car' ? c.back : from, belt, s * base], [fx, belt, s * base], [hx, side, s * (top + 0.004)], [from, side, s * (top + 0.004)]]);
    }
    if (c.behind === 'window') this.side([[c.back, belt - 0.02, -base], [c.back, belt - 0.02, base], [tail, side, top], [tail, side, -top]], rearWindow());
  }
  private side(p: [P3, P3, P3, P3], glass = window_()): void {
    const m = new THREE.Mesh(paneOf(...p), glass);
    m.renderOrder = 6;
    this.group.add(m);
  }

  /** Outside parts that stay in view: the same points as the body, fewer faces. */
  private open(): void {
    const g = this.hull.geometry, p = g.attributes.position;
    if (p === this.source) return;
    this.source = p;
    const keep: number[] = [];
    for (let i = 0; i < p.count; i += 3) {
      const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      if (!hides(this.cab, x, y, z)) keep.push(i, i + 1, i + 2);
    }
    const o = this.cut.geometry;
    for (const [n, a] of Object.entries(g.attributes)) o.setAttribute(n, a);
    o.setIndex(keep);
    o.computeBoundingSphere();
  }

  /** Cuts the body open, or puts it back. */
  show(on: boolean): void {
    this.on = on;
    if (on) { this.open(); this.host.add(this.group); } else this.group.removeFromParent();
    this.hull.material = on ? ghost : this.was;
    for (const o of this.host.children) if (o.name === 'glass') { o.visible = !on; o.userData.off = on; }
  }
  get shown(): boolean { return this.on; }

  /** Bends, brakes and blows, felt by what hangs and by the water on the panes. */
  private shake(dt: number, rain: number): void {
    const { felt, charm, swing, cab: c, vehicle: v } = this, body = new THREE.Quaternion().setFromRotationMatrix(this.group.matrixWorld), back = body.clone().invert();
    felt.update(dt, v);
    const lx = c.front[0] - c.head[0], ly = c.front[1] - c.head[1], l = Math.hypot(lx, ly), sin = lx / l, cos = -ly / l;
    if (charm) {
      // The windscreen and the mirror are in the way.
      const at = charm.o.position, { long, thick } = charm.is, gap = (c.head[0] - at.x) * cos + (c.head[1] - at.y) * sin;
      const stops: Stop[] = [{ n: new THREE.Vector3(cos, sin, 0).applyQuaternion(body), d: gap - thick }, { n: new THREE.Vector3(0, 1, 0).applyQuaternion(body), d: -0.3 * long }];
      swing.step(dt, long, felt.dv, felt.yaw, stops);
      charm.o.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), swing.dir.clone().applyQuaternion(back)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2 - 0.3 + swing.twist));
    }
    if (rain <= 0.004) { for (const r of Object.values(runs)) r.dry(); return; }
    // Weight and inertia in the frame of the vehicle: x forward, y up, z right; then along each pane, with the wind of the drive.
    const f = new THREE.Vector3(-felt.acc.x, -9.81, -felt.acc.z).applyQuaternion(back), air = v.speed * Math.abs(v.speed);
    runs.front.step(dt, f.z, -f.x * sin + f.y * cos + 0.07 * air);
    runs.side.step(dt, f.x - 0.06 * air, f.y);
    const rx = c.tail - c.back, ry = c.roof - c.belt, r = Math.hypot(rx, ry);
    runs.rear.step(dt, f.z, (f.x * rx + f.y * ry) / r);
  }

  /** `lit`: the instruments and the lamps are on. */
  update(dt: number, lit: boolean, rain: number, day: number): void {
    const v = this.vehicle, c = this.cab, speed = Math.abs(v.speed), dead = v.damage.health <= 0;
    this.open();
    this.group.updateWorldMatrix(true, false);
    const moto = c.kind === 'moto' || c.kind === 'bici';
    this.turned += ((moto ? v.steer : v.steer * RATIO) - this.turned) * Math.min(1, dt * 16);
    if (moto) this.spin.rotation.y = -this.turned;
    else {
      this.spin.rotation.z = -this.turned;
      const grips = this.spin.parent!.getObjectByName('grips')!;
      // Beyond that, the rim slides through the hands.
      grips.rotation.z = -GRIP * Math.tanh(this.turned / GRIP);
    }
    const inverse = this.group.matrixWorld.clone().invert(), p = new THREE.Vector3();
    for (const a of this.arms) {
      a.grip.updateWorldMatrix(true, false);
      p.copy(WRIST(a.side)).applyMatrix4(a.grip.matrixWorld).applyMatrix4(inverse);
      bend(a.upper, a.fore, a.shoulder, p, a.side);
    }
    // Revolutions follow the speed through the gears
    const share = speed / v.spec.topSpeed, gear = Math.max(1, GEARS.findIndex((g) => share < g)), low = GEARS[gear - 1] * 0.62, load = (share - low) / (GEARS[gear] - low);
    const want = dead ? 0 : speed < 0.5 ? 0.13 + Math.max(0, v.pull) * 0.02 : 0.16 + 0.62 * Math.min(1, Math.max(0, load)) + 0.008 * Math.max(0, v.pull);
    this.revs += (want - this.revs) * Math.min(1, dt * 7);
    for (const n of this.needles) {
      const d = n.n.dial, value = { speed: (speed * 3.6) / d.max, revs: this.revs, fuel: 0.72, heat: dead ? 0.2 : 0.5 + 0.45 * Math.max(0, 0.5 - v.damage.health), air: 0.72 + 0.04 * Math.sin(v.id) }[d.what];
      n.now += (Math.min(1.03, value) - n.now) * Math.min(1, dt * 9);
      n.o.rotation.z = d.from - n.now * d.sweep;
    }
    if (dt > 0 && !moto) this.shake(dt, rain);
    // The glass
    pane.uRain.value = rain;
    pane.uDay.value = day;
    const w = pane.uWipe, T = pane.uTurn.value = rain > 0.55 ? 1.05 : 1.6;
    if (rain > 0.04 || w.value % T > dt * 1.5) w.value += dt; else w.value = 0;
    const a = 0.5 - 0.5 * Math.cos((w.value / T) * Math.PI * 2);
    for (const b of this.blades) b.rotation.z = 0.06 + a * pane.uReach.value.z;
    const hit = v.damage.health < 0.6 && v.damage.dents.reduce((m, d) => (d.depth > m.depth ? d : m), { depth: 0, z: 0 });
    pane.uCrack.value.set(hit ? Math.max(-0.5, Math.min(0.5, hit.z * 0.6)) : 0, 0.22, hit && hit.depth > 0.15 ? Math.min(1, 1.25 - v.damage.health) : 0);
    this.heart.set(c.dash[0] - 0.05, c.dash[1], c.eye[2]).applyMatrix4(this.group.matrixWorld);
    world.uDash.value.set(this.heart.x, this.heart.y, this.heart.z, lit && !moto ? 0.035 + 0.02 * (1 - day) : 0);
  }

  /** Where the eyes are, in the frame of the host. */
  get eye(): P3 { return this.cab.eye; }

  dispose(): void {
    this.show(false);
    world.uDash.value.w = 0;
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o !== this.cut) { o.geometry.dispose(); if (o.userData.own) (o.material as THREE.Material).dispose(); } });
    // The points belong to the body: only the list of faces is ours.
    this.cut.geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    for (const n of Object.keys(this.cut.geometry.attributes)) this.cut.geometry.deleteAttribute(n);
    this.cut.geometry.dispose();
    this.atlas.texture.dispose();
  }
}
