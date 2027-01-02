import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finish } from '../vehicles/shapes';
import { ghost } from '../interior/kit';
import { materials } from '../world/materials';
import { bodyPieces, HIP, KNEE, Part, type Piece, SEGMENTS, SHOULDER } from './body';

export const RADIUS = 0.32;
const WALK = 2, RUN = 6.2;

export type Look = Record<Part, [hex: number, roughness: number]>;
const LOOK: Look = {
  [Part.Top]: [0xf1f1ee, 0.85], [Part.Bottom]: [0x1d2940, 0.9], [Part.Skin]: [0xc99272, 0.6], [Part.Hair]: [0x1c120c, 0.55], [Part.Shoe]: [0x16171a, 0.6],
};

/** The player, in the colours of the Argentine shirt. Faces +x. */
export class Figure {
  readonly group = new THREE.Group();
  protected legs: THREE.Group[] = [];
  protected knees: THREE.Group[] = [];
  protected arms: THREE.Group[] = [];
  protected torso = new THREE.Group();
  private head: THREE.Mesh[] = [];
  private trunk: THREE.Mesh[] = [];

  /** `gear` is added to the trunk, in place of the stripes of the shirt. */
  constructor(look: Look = LOOK, gear: THREE.BufferGeometry[] | null = null) {
    const pieces = bodyPieces(false, false);
    const mesh = (parent: THREE.Object3D, list: THREE.BufferGeometry[], dy: number, dz = 0) => {
      const o = new THREE.Mesh(mergeGeometries(list).translate(0, -dy, -dz), materials.solid);
      o.castShadow = o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    const dress = (p: Piece) => finish(p.geo, look[p.part][0], [look[p.part][1], 0, 0]);
    // The head apart: one does not see one's own.
    const all = pieces.filter((p) => p.limb === 0), up = (p: Piece) => { p.geo.computeBoundingBox(); return p.geo.boundingBox!.min.y > 1.49; };
    const trunk = all.filter((p) => !up(p)).map(dress), head = all.filter(up).map(dress);
    // Sky-blue stripes of the shirt
    for (const g of gear ? [] : trunk.slice(0, 1)) {
      const at = g.attributes.position, c = g.attributes.color, blue = new THREE.Color(0x5b9bd5);
      for (let i = 0; i < at.count; i += 3) {
        const z = at.getZ(i) + at.getZ(i + 1) + at.getZ(i + 2), x = (at.getX(i) + at.getX(i + 1) + at.getX(i + 2)) / 0.68;
        if (Math.floor((Math.atan2(z, x) / Math.PI + 1) * SEGMENTS / 2) % 2) for (let k = 0; k < 3; k++) c.setXYZ(i + k, blue.r, blue.g, blue.b);
      }
    }
    this.torso.position.y = HIP;
    this.trunk.push(mesh(this.torso, [...trunk, ...(gear ?? []).map((g) => (trunk[0].index ? g : g.index ? g.toNonIndexed() : g))], HIP));
    this.head.push(mesh(this.torso, head, HIP));
    this.group.add(this.torso);
    for (const side of [-1, 1] as const) {
      const arm = new THREE.Group(), leg = new THREE.Group(), knee = new THREE.Group();
      arm.position.set(0, SHOULDER - HIP, 0);
      this.trunk.push(mesh(arm, pieces.filter((p) => p.limb === 2 && p.side === side).map(dress), SHOULDER));
      this.torso.add(arm);
      this.arms.push(arm);
      const [thigh, shin, shoe] = pieces.filter((p) => p.limb === 1 && p.side === side).map(dress);
      leg.position.set(0, HIP, 0);
      mesh(leg, [thigh], HIP);
      knee.position.y = KNEE - HIP;
      mesh(knee, [shin, shoe], KNEE);
      leg.add(knee);
      this.group.add(leg);
      this.legs.push(leg);
      this.knees.push(knee);
    }
  }

  /** Seen through one's own eyes: no head, and no trunk or arms when others take their place. They still throw a shadow. */
  own(head: boolean, trunk: boolean): void {
    for (const m of this.head) m.material = head ? ghost : materials.solid;
    for (const m of this.trunk) m.material = trunk ? ghost : materials.solid;
  }

  /** Where the eyes are, in the world. */
  eyes(out: THREE.Vector3): THREE.Vector3 {
    this.torso.updateWorldMatrix(true, false);
    return out.set(0.1, 1.645 - HIP, 0).applyMatrix4(this.torso.matrixWorld);
  }

  walk(phase: number, amount: number, airborne: boolean): void {
    this.torso.rotation.z = -0.1 * amount;
    this.torso.position.y = HIP;
    this.torso.position.x = 0;
    [0, 1].forEach((i) => {
      const s = Math.sin(phase + i * Math.PI);
      this.legs[i].position.set(0, HIP, 0);
      this.legs[i].rotation.z = airborne ? 0.4 - i * 0.7 : s * 0.75 * amount;
      this.knees[i].rotation.z = airborne ? -0.7 : -Math.max(0, Math.cos(phase + i * Math.PI)) * 1.1 * amount;
      this.arms[i].rotation.z = -s * 0.7 * amount;
    });
  }

  private held: THREE.Object3D | null = null;
  /** Something in the right hand, or nothing. */
  hold(o: THREE.Object3D | null): void {
    if (o === this.held) return;
    if (this.held) this.arms[1].remove(this.held);
    if (o) { o.position.set(0.02, -0.6, 0.04); this.arms[1].add(o); }
    this.held = o;
  }
  /** Empties what it holds, arm forward. */
  tip(t: number): void { this.arms[1].rotation.z = 1.05 + 0.08 * Math.sin(t * 9); if (this.held) this.held.rotation.z = 0.5; }

  /** Riding pose; `phase` turns the pedals, or is null on a motorbike. */
  ride(phase: number | null): void {
    this.torso.rotation.z = -0.45;
    this.torso.position.set(0, HIP - 0.02, 0);
    [0, 1].forEach((i) => {
      const s = phase === null ? 0 : Math.sin(phase + i * Math.PI);
      this.legs[i].rotation.z = phase === null ? 1.25 : 0.95 + s * 0.38;
      this.knees[i].rotation.z = phase === null ? -1.5 : -1.05 - s * 0.45;
      this.arms[i].rotation.z = 1.45;
    });
  }
}

export interface Ground {
  push: (x: number, z: number, r: number) => [number, number] | null;
  height: (x: number, z: number) => number;
  allowed: (x: number, z: number) => boolean;
}

export class Player {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  speed = 0;
  /** 1 in good health … 0 unconscious. */
  health = 1;
  /** Seconds left on the ground after a blow. */
  down = 0;
  /** Through one's own eyes: the way one looks, whichever way one walks. */
  facing: number | null = null;
  private slide = [0, 0];
  private vy = 0;
  private phase = 0;
  figure = new Figure();
  private readonly own = this.figure;

  /** Puts on a uniform, or one's own clothes again. */
  wear(f: Figure | null): void {
    const next = f ?? this.own, was = this.figure;
    if (next === was) return;
    was.hold(null);
    next.group.visible = was.group.visible;
    was.group.parent?.add(next.group);
    was.group.removeFromParent();
    this.figure = next;
  }

  /** `dir` is the wanted direction on the ground (length 0 … 1). */
  step(dir: { x: number; z: number }, run: boolean, jump: boolean, g: Ground, dt: number): void {
    let want = Math.min(1, Math.hypot(dir.x, dir.z));
    if (this.health > 0) this.health = Math.min(1, this.health + dt * 0.012);
    else this.down = Math.max(this.down, 1); // stays down until somebody helps
    if (this.down > 0) {
      this.down -= dt;
      want = this.speed = 0;
      jump = false;
      const k = Math.exp(-dt * 2.6);
      this.slide = [this.slide[0] * k, this.slide[1] * k];
    } else this.slide = [0, 0];
    this.speed += ((want > 0.05 ? want * (run ? RUN : WALK) : 0) - this.speed) * Math.min(1, dt * 10);
    if (want > 0.05) {
      const d = Math.atan2(dir.z, dir.x) - this.heading;
      if (this.facing === null) this.heading += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 12);
      else { this.speed *= Math.max(0, Math.cos(d)); this.heading += d; } // no wide turns when stepping back or aside
    } else if (this.facing !== null && this.speed < 0.1) this.heading = this.facing;
    const ox = this.x, oz = this.z;
    this.x += this.slide[0] * dt;
    this.z += this.slide[1] * dt;
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.z += Math.sin(this.heading) * this.speed * dt;
    const p = g.push(this.x, this.z, RADIUS);
    if (p) { this.x += p[0]; this.z += p[1]; }
    if (!g.allowed(this.x, this.z)) { this.x = ox; this.z = oz; this.speed = 0; }
    const floor = g.height(this.x, this.z);
    const grounded = this.y <= floor + 0.001;
    if (grounded && jump) this.vy = 4.3;
    if (!grounded || this.vy > 0) {
      this.vy -= 12 * dt;
      this.y += this.vy * dt;
    }
    if (this.y <= floor) { this.y += (floor - this.y) * Math.min(1, dt * 18); if (floor - this.y < 0.005) this.y = floor; this.vy = 0; }
    const back = this.facing !== null && Math.cos(this.heading - this.facing) < -0.2 ? -1 : 1;
    this.phase += back * this.speed * dt * (this.speed > 3 ? 2.1 : 3.1);
  }

  /** Hit by something at `speed` m/s, and thrown with the velocity (vx, vz). */
  knock(vx: number, vz: number, speed: number): void {
    this.health = Math.max(0, this.health - Math.max(0, speed - 2) * 0.055);
    if (speed < 2.5) return;
    this.slide = [vx, vz];
    this.vy = Math.min(3.5, speed * 0.25);
    this.y += 0.02;
    this.heading = Math.atan2(-vz, -vx);
    this.down = Math.max(this.down, 1.6 + Math.min(2, speed * 0.12));
  }

  draw(): void {
    const g = this.figure.group;
    g.position.set(this.x, this.y, this.z);
    // Falls on the back, gets up at the end.
    const lie = this.down > 0 ? Math.min(1, this.down * 2) : 0;
    g.rotation.set(0, -(this.down > 0 ? this.heading : this.facing ?? this.heading), (lie * Math.PI) / 2, 'YXZ');
    g.position.y += lie * 0.14;
    this.figure.walk(this.phase, Math.min(1, this.speed / 4 + (this.speed > 0.2 ? 0.25 : 0)), this.vy > 0.5);
  }
}
