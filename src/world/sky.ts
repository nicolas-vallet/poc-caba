import * as THREE from 'three';
import { night } from './materials';

const LAT = (-34.609 * Math.PI) / 180;
const DECL = (-20 * Math.PI) / 180; // southern summer

/** Sun as seen from Buenos Aires: at noon it stands in the NORTH. Returns a unit vector. */
export function sunDirection(hour: number, out = new THREE.Vector3()): THREE.Vector3 {
  const h = ((hour - 12.9) * Math.PI) / 12; // solar noon is close to 12:54 local time
  const up = Math.sin(LAT) * Math.sin(DECL) + Math.cos(LAT) * Math.cos(DECL) * Math.cos(h);
  const east = -Math.cos(DECL) * Math.sin(h);
  const north = Math.cos(LAT) * Math.sin(DECL) - Math.sin(LAT) * Math.cos(DECL) * Math.cos(h);
  return out.set(east, up, -north);
}

const DAY = new THREE.Color(0xa9cbe8), DUSK = new THREE.Color(0xe0a27c), DARK = new THREE.Color(0x0d1424);

export class Sky {
  hour = 10.5;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xe6ecf2, 0xa89c8a, 1.5);
  private dir = new THREE.Vector3();
  private bg = new THREE.Color();

  constructor(private scene: THREE.Scene) {
    scene.background = this.bg;
    scene.fog = new THREE.Fog(this.bg, 180, 560);
    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.mapSize.set(2048, 2048);
    Object.assign(s.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 10, far: 500 });
    s.bias = -0.0004;
    s.normalBias = 0.06;
    scene.add(this.sun, this.sun.target, this.hemi);
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.hour = (this.hour + dt / 60) % 24; // one game hour per minute
    sunDirection(this.hour, this.dir);
    const day = THREE.MathUtils.smoothstep(this.dir.y, -0.08, 0.25);
    const dusk = Math.max(0, 1 - Math.abs(this.dir.y - 0.04) / 0.2);
    night.value = 1 - THREE.MathUtils.smoothstep(this.dir.y, -0.08, 0.1);
    this.bg.copy(DARK).lerp(DAY, day).lerp(DUSK, dusk * 0.6);
    (this.scene.fog as THREE.Fog).color.copy(this.bg);
    this.sun.intensity = 0.25 + 2.7 * day;
    this.sun.color.setRGB(1, 0.93 - 0.3 * dusk, 0.84 - 0.5 * dusk).lerp(new THREE.Color(0x8ea6d8), night.value);
    this.hemi.intensity = 0.75 + 1.6 * day;
    if (this.dir.y < 0.12) this.dir.set(0.4, 0.8, -0.4).normalize(); // moonlight
    // Snap to whole shadow texels so that shadow edges do not shimmer.
    const step = 220 / 2048;
    this.sun.target.position.set(Math.round(focus.x / step) * step, 0, Math.round(focus.z / step) * step);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.dir, 260);
  }
}
