import * as THREE from 'three';
import type { CollisionWorld } from './world/collision';

/** Third-person camera: orbits with the mouse, swings back behind a moving vehicle. */
export class ChaseCamera {
  yaw = 0;
  pitch = 0.24;
  zoom = 1;
  private idle = 9;
  private dist = 5;
  private target = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  look(dx: number, dy: number, wheel: number): void {
    if (dx || dy) this.idle = 0;
    this.yaw += dx * 0.0026;
    this.pitch = Math.min(1.35, Math.max(-0.12, this.pitch + dy * 0.0022));
    this.zoom = Math.min(2.4, Math.max(0.55, this.zoom * 1.1 ** wheel));
  }

  update(dt: number, x: number, y: number, z: number, distance: number, height: number, follow: { heading: number; speed: number } | null, col: CollisionWorld): void {
    this.idle += dt;
    if (follow && this.idle > 1.2 && Math.abs(follow.speed) > 1) {
      const d = follow.heading + (follow.speed < -1 ? Math.PI : 0) - this.yaw;
      const k = Math.min(1, dt * 2.6);
      this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * k;
      this.pitch += (0.2 - this.pitch) * k * 0.5;
    }
    this.target.set(x, y + height, z);
    const want = distance * this.zoom, cp = Math.cos(this.pitch);
    const dx = -Math.cos(this.yaw) * cp, dy = Math.sin(this.pitch), dz = -Math.sin(this.yaw) * cp;
    const t = this.target;
    const free = col.sight(t.x, t.y, t.z, t.x + dx * want, t.y + dy * want, t.z + dz * want);
    const max = Math.max(0.6, want * free - (free < 1 ? 0.35 : 0));
    this.dist = max < this.dist ? max : this.dist + (max - this.dist) * Math.min(1, dt * 4);
    this.camera.position.set(t.x + dx * this.dist, Math.max(0.35, t.y + dy * this.dist), t.z + dz * this.dist);
    this.camera.lookAt(t);
    const fov = 62 + (follow ? Math.min(14, Math.abs(follow.speed) * 0.4) : 0);
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3);
      this.camera.updateProjectionMatrix();
    }
  }
}
