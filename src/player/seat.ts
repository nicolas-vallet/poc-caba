import * as THREE from 'three';
import type { Vehicle } from '../vehicles/fleet';
import { BUS, MY_SEAT } from '../vehicles/models';

/** View of a passenger, from a seat: one looks around freely and the vehicle turns under one. */
export class Seat {
  /** Away from the direction of travel, rad; positive to the right. */
  yaw = 0;
  pitch = 0;
  private eye = new THREE.Vector3();
  private tilt = { x: 0, z: 0 };

  constructor(readonly vehicle: Vehicle) {
    if (vehicle.kind === 'colectivo') {
      // Level with the middle of a pane, not with a post.
      const first = -vehicle.spec.length / 2 + 0.1, pane = (vehicle.spec.length - 0.45) / 8;
      this.eye.set(first + pane * (Math.floor((MY_SEAT[0] - first) / pane) + 0.42), BUS.floor + 1.18, MY_SEAT[1] - 0.12);
      this.yaw = 1.05;
    } else {
      // In the middle of the back seat: the driver on the left, the street between the head rests.
      this.eye.set(-0.8, 1.19, 0.04);
      this.yaw = -0.1;
    }
  }

  look(dx: number, dy: number): void {
    this.yaw = Math.max(-2.7, Math.min(2.7, this.yaw + dx * 0.0026));
    this.pitch = Math.max(-0.9, Math.min(0.8, this.pitch + dy * 0.0022));
  }

  update(camera: THREE.PerspectiveCamera, dt: number): void {
    const v = this.vehicle, k = Math.min(1, dt * 4), soft = v.kind === 'colectivo' ? 0.012 : 0.008;
    this.tilt.x += (Math.max(-0.05, Math.min(0.05, -v.sway * soft)) - this.tilt.x) * k;
    this.tilt.z += (Math.max(-0.03, Math.min(0.03, v.pull * soft)) - this.tilt.z) * k;
    v.mesh.rotation.set(this.tilt.x, -v.heading, this.tilt.z);
    v.mesh.updateMatrixWorld();
    camera.position.copy(this.eye).applyMatrix4(v.mesh.matrixWorld);
    const a = v.heading + this.yaw, c = Math.cos(this.pitch);
    camera.lookAt(camera.position.x + Math.cos(a) * c, camera.position.y - Math.sin(this.pitch), camera.position.z + Math.sin(a) * c);
    if (camera.fov !== 66) { camera.fov = 66; camera.updateProjectionMatrix(); }
  }
}
