import * as THREE from 'three';

const G = 9.81, STEP = 1 / 240;
/** Something in the way of what swings: the side `n` points to is closed from `d` metres after the pivot. Axes of the world. */
export interface Stop { n: THREE.Vector3; d: number }

/** A weight on a string. It lives in the axes of the world: only the changes of speed of its pivot move it, so that bends, brakes and blows all work by themselves. */
export class Swing {
  /** From the pivot to the weight, length 1. */
  readonly dir = new THREE.Vector3(0, -1, 0);
  private turn = new THREE.Vector3();
  /** Around the string, rad, against the vehicle. */
  twist = 0;
  private spin = 0;

  /** `long` in metres; `dv`: change of the speed of the pivot during dt, m/s; `yaw`: how far the vehicle turned, rad. */
  step(dt: number, long: number, dv: THREE.Vector3, yaw: number, stops: readonly Stop[] = []): void {
    const { dir: n, turn: w } = this, steps = Math.max(1, Math.ceil(dt / STEP)), h = dt / steps;
    this.twist = Math.max(-1, Math.min(1, this.twist + yaw));
    for (let i = 0; i < steps; i++) {
      w.addScaledVector(dv, -1 / (steps * long));
      w.y -= (G / long) * h;
      w.addScaledVector(n, -w.dot(n)).multiplyScalar(Math.exp(-h * 1.1));
      if (w.length() > 25) w.setLength(25); // the string holds
      n.addScaledVector(w, h).normalize();
      for (const s of stops) {
        const over = n.dot(s.n) - s.d / long;
        if (over <= 0) continue;
        n.addScaledVector(s.n, -over).normalize();
        const into = w.dot(s.n);
        if (into > 0) w.addScaledVector(s.n, -1.35 * into);
      }
      this.spin += (-this.twist * 22 - this.spin * 1.6) * h;
      this.twist += this.spin * h;
    }
  }
}

/** What the occupants feel: the acceleration of a vehicle, from one picture to the next. */
export class Felt {
  /** Since the last picture, m/s, and smoothed, m/s²; axes of the world. */
  readonly dv = new THREE.Vector3();
  readonly acc = new THREE.Vector3();
  yaw = 0;
  private last: { vx: number; vz: number; heading: number } | null = null;

  update(dt: number, v: { vx: number; vz: number; heading: number }): void {
    const l = this.last ?? v;
    this.dv.set(v.vx - l.vx, 0, v.vz - l.vz);
    this.yaw = Math.atan2(Math.sin(v.heading - l.heading), Math.cos(v.heading - l.heading));
    // Taken elsewhere, not driven there
    if (Math.abs(this.yaw) > 0.6) { this.yaw = 0; this.dv.set(0, 0, 0); }
    if (this.dv.length() > 15) this.dv.setLength(15);
    this.last = { vx: v.vx, vz: v.vz, heading: v.heading };
    this.acc.lerp(this.dv.clone().divideScalar(dt), Math.min(1, dt * 9));
  }
}

/** Water on one pane: how far the big and the middle drops have run, m, and what pulls them, in the axes of the pane (right, up). */
export class Run {
  readonly slide = new THREE.Vector4(0, 0, 0, 0);
  readonly pull = new THREE.Vector2();

  /** `x`, `y`: what pulls along the pane, weight, wind and inertia together, m/s². Water holds on to the glass up to a point: the smaller the drop, the more. */
  step(dt: number, x: number, y: number): void {
    const f = Math.hypot(x, y), s = this.slide, go = (hold: number, k: number) => (f > hold ? (Math.min(0.16, (f - hold) * k) * dt) / f : 0), a = go(3, 0.004), b = go(8.5, 0.003);
    s.x += x * a; s.y += y * a; s.z += x * b; s.w += y * b;
    const q = Math.min(1, f / 18) / (f || 1);
    this.pull.set(x * q, y * q);
  }
  dry(): void { this.slide.set(0, 0, 0, 0); }
}
