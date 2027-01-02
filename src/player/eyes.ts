import * as THREE from 'three';
import type { Player } from './player';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The player's own eyes: on foot, and at the wheel, where the head moves with the vehicle. */
export class Eyes {
  /** In a vehicle, away from straight ahead, rad; positive to the right. */
  yaw = 0;
  /** Positive downwards. */
  pitch = 0;
  /** 1, or less when the player looks closer. */
  zoom = 1;
  private idle = 9;
  private sway = new THREE.Vector3();
  private at = new THREE.Vector3();

  /** On foot `turn` takes what the look adds to the direction. */
  look(dx: number, dy: number, wheel: number, turn: ((a: number) => void) | null): void {
    if (dx || dy) this.idle = 0;
    const k = 0.0024 * this.zoom;
    if (turn) turn(dx * k); else this.yaw = clamp(this.yaw + dx * k, -2.6, 2.6);
    this.pitch = clamp(this.pitch + dy * k * 0.9, -1.35, 1.35);
    this.zoom = clamp(this.zoom * 1.1 ** wheel, 0.45, 1.12);
  }

  /** Looks straight ahead again. */
  rest(pitch = 0): void { this.yaw = 0; this.pitch = pitch; this.idle = 9; this.sway.set(0, 0, 0); }

  private aim(camera: THREE.PerspectiveCamera, fov: number): void {
    const f = fov * this.zoom;
    if (Math.abs(camera.fov - f) < 0.02) return;
    camera.fov = f;
    camera.updateProjectionMatrix();
  }

  walk(camera: THREE.PerspectiveCamera, p: Player, yaw: number): void {
    p.figure.eyes(this.at);
    // On the ground the eyes stay above it, and the world lies on its side.
    const lie = p.down > 0 ? Math.min(1, p.down * 2) : 0, c = Math.cos(this.pitch);
    camera.position.copy(this.at);
    camera.position.y = Math.max(camera.position.y, p.y + 0.22);
    camera.up.set(0, 1, 0);
    camera.lookAt(camera.position.x + Math.cos(yaw) * c, camera.position.y - Math.sin(this.pitch), camera.position.z + Math.sin(yaw) * c);
    if (lie) camera.rotateZ(lie * 0.9);
    this.aim(camera, 68);
  }

  /** `host` is the body of the vehicle with its lean and dive, `eye` and `rest` where one sits and how low one looks. */
  drive(camera: THREE.PerspectiveCamera, dt: number, host: THREE.Object3D, eye: [number, number, number], rest: number, v: { speed: number; steer: number; pull: number; sway: number }, leans: boolean): void {
    this.idle += dt;
    // A while after the last look around, the eyes go back to the road.
    if (this.idle > 2.2 && Math.abs(v.speed) > 2) { const k = Math.min(1, dt * 2.4); this.yaw -= this.yaw * k; this.pitch -= this.pitch * k; }
    // The head lags behind the seat, and looks a little into the bend.
    const k = Math.min(1, dt * 5), s = this.sway;
    s.x += (clamp(-v.pull * 0.0035, -0.035, 0.035) - s.x) * k;
    s.z += (clamp(-v.sway * 0.004, -0.035, 0.035) * (leans ? 0 : 1) - s.z) * k;
    s.y += (clamp(v.steer * 0.35 * Math.min(1, Math.abs(v.speed) / 8), -0.14, 0.14) - s.y) * Math.min(1, dt * 3);
    // To look back one leans towards the middle.
    const back = Math.max(0, Math.abs(this.yaw) - 1.3) / 1.3;
    host.updateWorldMatrix(true, false);
    camera.position.set(eye[0] + s.x + back * 0.04, eye[1], eye[2] + s.z + (eye[2] ? back * 0.13 : 0)).applyMatrix4(host.matrixWorld);
    const a = this.yaw + s.y, p = this.pitch + rest, c = Math.cos(p);
    this.at.set(Math.cos(a) * c, -Math.sin(p), Math.sin(a) * c).transformDirection(host.matrixWorld);
    // Two-wheelers lean, the head only follows in part.
    camera.up.set(0, 1, 0).transformDirection(host.matrixWorld);
    if (leans) camera.up.lerp(new THREE.Vector3(0, 1, 0), 0.45).normalize();
    camera.lookAt(camera.position.x + this.at.x, camera.position.y + this.at.y, camera.position.z + this.at.z);
    camera.up.set(0, 1, 0);
    this.aim(camera, leans ? 74 : 66);
  }
}
