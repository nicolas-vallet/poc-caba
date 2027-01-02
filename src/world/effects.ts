import * as THREE from 'three';
import { world } from './materials';

const MAX = 420, MARKS = 900;

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; tint: number; alpha: number; spark: boolean; heavy: boolean }

/** Smoke, dust, sparks, and the black marks of sliding tyres. */
export class Effects {
  readonly group = new THREE.Group();
  private puffs: Puff[] = [];
  private cloud: THREE.Points;
  private marks: THREE.Mesh;
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    for (const [n, k] of [['position', 3], ['aLook', 4]] as const) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(MAX * k), k).setUsage(THREE.DynamicDrawUsage));
    this.cloud = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uNight: world.uNight, uTall: { value: 800 } },
      vertexShader: /* glsl */ `attribute vec4 aLook; varying vec4 vLook; uniform float uTall;
        void main() { vLook = aLook; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(600., aLook.x * uTall * projectionMatrix[1][1] * .5 / -p.z); }`,
      fragmentShader: /* glsl */ `varying vec4 vLook; uniform float uNight;
        void main() { vec2 d = gl_PointCoord - .5; float r = length(d) * 2.; if (r > 1.) discard;
          if (vLook.w > .5) { gl_FragColor = vec4(vec3(6., 2.6, .7) * vLook.z, vLook.z); return; }
          float n = sin(d.x * 17. + vLook.y * 40.) * sin(d.y * 15. - vLook.y * 31.) * .25 + .75;
          gl_FragColor = vec4(vec3(vLook.y) * mix(1., .25, uNight), vLook.z * n * (1. - r * r)); 
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.cloud.frustumCulled = false;
    const m = new THREE.BufferGeometry();
    m.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MARKS * 18), 3).setUsage(THREE.DynamicDrawUsage));
    this.marks = new THREE.Mesh(m, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.marks.frustumCulled = false;
    this.group.add(this.marks, this.cloud);
  }

  private add(p: Partial<Puff> & { x: number; y: number; z: number }): void {
    if (this.puffs.length >= MAX) this.puffs.shift();
    this.puffs.push({ vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0.3, grow: 1, tint: 0.6, alpha: 0.4, spark: false, heavy: false, ...p });
  }

  /** Metal against something hard. */
  crash(x: number, y: number, z: number, force: number): void {
    const r = () => Math.random() - 0.5;
    for (let i = 0; i < 6 + force * 3; i++) this.add({ x, y, z, vx: r() * 9, vy: 1 + Math.random() * 4, vz: r() * 9, life: 0.35 + Math.random() * 0.5, size: 0.05, grow: 0, alpha: 1, spark: true });
    for (let i = 0; i < 3 + force; i++) this.add({ x: x + r() * 0.6, y, z: z + r() * 0.6, vx: r() * 2, vy: 0.5, vz: r() * 2, life: 1 + Math.random(), size: 0.5, grow: 1.6, tint: 0.5, alpha: 0.3 });
  }

  /** Splinters of glass, wood or earth, and sparks from a cut cable. */
  shatter(x: number, y: number, z: number, n: number, tint: number, sparks = 0): void {
    const r = () => Math.random() - 0.5;
    for (let i = 0; i < n; i++) this.add({ x: x + r() * 0.5, y: y + r() * 0.5, z: z + r() * 0.5, vx: r() * 6, vy: 1 + Math.random() * 3, vz: r() * 6, life: 0.8 + Math.random() * 0.8, size: 0.05 + Math.random() * 0.06, grow: 0, tint, alpha: 1, heavy: true });
    for (let i = 0; i < sparks; i++) this.add({ x, y, z, vx: r() * 7, vy: 1 + Math.random() * 5, vz: r() * 7, life: 0.4 + Math.random() * 0.7, size: 0.05, grow: 0, alpha: 1, spark: true });
  }

  /** Steam from a damaged radiator, black smoke from a wreck. */
  smoke(x: number, y: number, z: number, health: number): void {
    const bad = health < 0.25;
    this.add({ x: x + (Math.random() - 0.5) * 0.5, y, z: z + (Math.random() - 0.5) * 0.5, vx: 0.5 + Math.random() * 0.4, vy: 1.1, vz: 0.3, life: bad ? 3.2 : 2, size: 0.4, grow: bad ? 1.1 : 0.8, tint: bad ? 0.05 : 0.75, alpha: bad ? 0.5 : 0.22 });
  }

  /** Black strip left by a tyre between two places, and the smoke of the rubber. */
  skid(ax: number, az: number, bx: number, bz: number, wide: number, y: number): void {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    if (l < 0.02 || l > 3) return;
    const nx = (-dz / l) * wide / 2, nz = (dx / l) * wide / 2, a = this.marks.geometry.attributes.position as THREE.BufferAttribute;
    const q = [[ax - nx, az - nz], [ax + nx, az + nz], [bx + nx, bz + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
    q.forEach(([x, z], i) => a.setXYZ(this.next * 6 + i, x, y + 0.012, z));
    this.next = (this.next + 1) % MARKS;
    a.needsUpdate = true;
    if (Math.random() < 0.25) this.add({ x: bx, y: y + 0.15, z: bz, vy: 0.4, life: 1.1, size: 0.4, grow: 1.5, tint: 0.7, alpha: 0.12 });
  }

  /** Smoke goes where the wind takes it. */
  wind = { x: 0, z: 0 };

  update(dt: number, tall: number): void {
    const p = this.cloud.geometry.attributes.position as THREE.BufferAttribute, k = this.cloud.geometry.attributes.aLook as THREE.BufferAttribute;
    this.puffs = this.puffs.filter((o) => (o.age += dt) < o.life);
    this.puffs.forEach((o, i) => {
      if (o.spark || o.heavy) o.vy -= 9.8 * dt;
      if (!o.spark && !o.heavy) { const k = Math.min(1, dt * 1.2); o.vx += (this.wind.x * 0.5 - o.vx) * k; o.vz += (this.wind.z * 0.5 - o.vz) * k; }
      o.x += o.vx * dt;
      o.y = Math.max(0.02, o.y + o.vy * dt);
      o.z += o.vz * dt;
      o.size += o.grow * dt;
      const t = o.age / o.life;
      p.setXYZ(i, o.x, o.y, o.z);
      k.setXYZW(i, o.size, o.tint, o.alpha * (1 - t) * Math.min(1, t * 8 + (o.spark ? 1 : 0)), o.spark ? 1 : 0);
    });
    this.cloud.geometry.setDrawRange(0, this.puffs.length);
    (this.cloud.material as THREE.ShaderMaterial).uniforms.uTall.value = tall;
    p.needsUpdate = k.needsUpdate = true;
  }
}
