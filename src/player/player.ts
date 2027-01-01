import * as THREE from 'three';

export const RADIUS = 0.32;
const WALK = 2, RUN = 6.2;

const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c });
const skin = mat(0xc99a78), shirt = mat(0x75aadb), stripe = mat(0xf4f4f4), jeans = mat(0x2f3b52), shoe = mat(0x1d1d1d), hair = mat(0x2a1d15);

/** A simple figure in the colours of the Argentine shirt. Faces +x. */
export class Figure {
  readonly group = new THREE.Group();
  private legs: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private torso = new THREE.Group();

  constructor() {
    const part = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.userData.keep = true;
      parent.add(o);
      return o;
    };
    this.torso.position.y = 0.92;
    this.group.add(this.torso);
    part(this.torso, new THREE.CapsuleGeometry(0.17, 0.3, 4, 10).scale(0.8, 1, 1.15), shirt, 0, 0.27, 0);
    for (const z of [-0.1, 0, 0.1]) part(this.torso, new THREE.BoxGeometry(0.285, 0.34, 0.045), stripe, 0, 0.27, z);
    part(this.torso, new THREE.SphereGeometry(0.125, 14, 12).scale(1, 1.15, 0.92), skin, 0.02, 0.7, 0);
    part(this.torso, new THREE.SphereGeometry(0.132, 14, 10, 0, Math.PI * 2, 0, 1.5).scale(1, 1.1, 0.96), hair, 0, 0.72, 0);
    for (const z of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(0, 0.47, z * 0.24);
      part(arm, new THREE.CapsuleGeometry(0.055, 0.16, 3, 8), shirt, 0, -0.1, 0);
      part(arm, new THREE.CapsuleGeometry(0.043, 0.32, 3, 8), skin, 0, -0.35, 0);
      this.torso.add(arm);
      this.arms.push(arm);
      const leg = new THREE.Group(), knee = new THREE.Group();
      leg.position.set(0, 0.92, z * 0.1);
      part(leg, new THREE.CapsuleGeometry(0.08, 0.32, 3, 8), jeans, 0, -0.2, 0);
      knee.position.y = -0.43;
      part(knee, new THREE.CapsuleGeometry(0.063, 0.32, 3, 8), jeans, 0, -0.2, 0);
      part(knee, new THREE.BoxGeometry(0.26, 0.09, 0.1), shoe, 0.05, -0.44, 0);
      leg.add(knee);
      this.group.add(leg);
      this.legs.push(leg);
      this.knees.push(knee);
    }
  }

  walk(phase: number, amount: number, airborne: boolean): void {
    this.torso.rotation.z = -0.1 * amount;
    this.torso.position.y = 0.92;
    this.torso.position.x = 0;
    [0, 1].forEach((i) => {
      const s = Math.sin(phase + i * Math.PI);
      this.legs[i].position.set(0, 0.92, this.legs[i].position.z);
      this.legs[i].rotation.z = airborne ? 0.4 - i * 0.7 : s * 0.75 * amount;
      this.knees[i].rotation.z = airborne ? -0.7 : -Math.max(0, Math.cos(phase + i * Math.PI)) * 1.1 * amount;
      this.arms[i].rotation.z = -s * 0.7 * amount;
    });
  }

  /** Riding pose; `phase` turns the pedals, or is null on a motorbike. */
  ride(phase: number | null): void {
    this.torso.rotation.z = -0.45;
    this.torso.position.set(0, 0.9, 0);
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
  private vy = 0;
  private phase = 0;
  readonly figure = new Figure();

  /** `dir` is the wanted direction on the ground (length 0 … 1). */
  step(dir: { x: number; z: number }, run: boolean, jump: boolean, g: Ground, dt: number): void {
    const want = Math.min(1, Math.hypot(dir.x, dir.z));
    this.speed += ((want > 0.05 ? want * (run ? RUN : WALK) : 0) - this.speed) * Math.min(1, dt * 10);
    if (want > 0.05) {
      const d = Math.atan2(dir.z, dir.x) - this.heading;
      this.heading += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 12);
    }
    const ox = this.x, oz = this.z;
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
    this.phase += this.speed * dt * (this.speed > 3 ? 2.1 : 3.1);
  }

  draw(): void {
    const g = this.figure.group;
    g.position.set(this.x, this.y, this.z);
    g.rotation.set(0, -this.heading, 0);
    this.figure.walk(this.phase, Math.min(1, this.speed / 4 + (this.speed > 0.2 ? 0.25 : 0)), this.vy > 0.5);
  }
}
