import * as THREE from 'three';
import { EMIT, world } from './materials';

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

/** Traffic lights: seconds of green, amber and all-red for one direction. */
const GREEN = 16, AMBER = 3, GAP = 1.5, CYCLE = 2 * (GREEN + AMBER + GAP);

/** 0 green, 1 amber, 2 red, for the two groups of streets that cross each other. */
export function signalState(time: number, group: 0 | 1): 0 | 1 | 2 {
  const t = (time + (group ? CYCLE / 2 : 0)) % CYCLE;
  return t < GREEN ? 0 : t < GREEN + AMBER ? 1 : 2;
}

/** Streets that run closer to east-west are group 0. */
export const signalGroup = (angle: number): 0 | 1 => (Math.abs(Math.cos(angle)) > Math.SQRT1_2 ? 0 : 1);

const DOME = /* glsl */ `
  varying vec3 vDir; uniform vec3 uSun; uniform float uDay, uDusk, uDark, uTime, uPlain;
  float h(vec2 p) { vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
  float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
  vec3 air(float y, float side) {
    vec3 zenith = mix(vec3(.004, .007, .02), vec3(.085, .22, .56), uDay);
    vec3 low = mix(vec3(.022, .022, .035), vec3(.47, .62, .78), uDay);
    low = mix(low, mix(vec3(.34, .23, .30), vec3(1.05, .42, .14), side), uDusk * .85);
    zenith = mix(zenith, vec3(.10, .12, .27), uDusk * .5);
    // Glow of the city on the night sky
    low += vec3(.045, .03, .018) * uDark;
    return mix(low, zenith, pow(clamp(y, 0., 1.), .42));
  }
  void main() {
    vec3 d = normalize(vDir); float y = d.y;
    float s = max(0., dot(d, uSun));
    vec3 c = air(y, pow(s * .5 + .5, 2.));
    c += vec3(1., .72, .42) * (pow(s, 9.) * .25 + pow(s, 90.) * .5) * (uDay * .6 + uDusk);
    if (uPlain < .5) c += vec3(1., .88, .7) * smoothstep(.99985, .99993, s) * 40. * step(0., uSun.y + .01);
    if (y > .01) {
      vec2 p = d.xz / (y + .12);
      float n = fbm(p * 1.25 + uTime * .004), n2 = fbm(p * 1.25 + uSun.xz * .09 + uTime * .004);
      float cover = smoothstep(.5, .78, n) * smoothstep(.01, .16, y);
      float light = clamp(.72 + (n - n2) * 3.2, .25, 1.25);
      vec3 cloud = mix(vec3(.012, .012, .018), vec3(.95, .96, .98), uDay) * light;
      cloud = mix(cloud, vec3(1.1, .5, .32) * light, uDusk * .65);
      cloud += vec3(.03, .02, .012) * uDark;
      c = mix(c, cloud, cover * .88);
      vec3 q = floor(d * 190.); float st = h(q.xy + q.z * 17.);
      c += vec3(.8, .85, 1.) * step(.9975, st) * (.3 + st) * .5 * uDark * (1. - cover) * smoothstep(.05, .4, y);
    } else if (uPlain > .5) c = mix(c, mix(vec3(.02, .018, .016), vec3(.17, .16, .145), uDay), smoothstep(.0, -.12, y));
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Sky {
  hour = 10.5;
  /** Seconds of play: drives traffic lights, wind and clouds. */
  time = 0;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private dir = new THREE.Vector3();
  private shine = new THREE.Vector3();
  private fog = new THREE.FogExp2(0xffffff, 0.0026);
  private uniforms = {
    uSun: { value: this.dir }, uDay: { value: 1 }, uDusk: { value: 0 }, uDark: { value: 0 }, uTime: { value: 0 }, uPlain: { value: 0 },
  };
  private dome: THREE.Mesh;
  private envScene = new THREE.Scene();
  private envPlain = { ...this.uniforms, uPlain: { value: 1 } };
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private envHour = -9;

  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    const make = (uniforms: Record<string, THREE.IUniform>) => new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader: DOME,
    }));
    this.dome = make(this.uniforms);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    const inner = make(this.envPlain);
    inner.frustumCulled = false;
    this.envScene.add(inner);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(2048, 2048);
    Object.assign(s.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 10, far: 420 });
    s.bias = -0.0003;
    s.normalBias = 0.05;
    s.radius = 2;
    scene.add(this.sun, this.sun.target);
  }

  setShadow(size: number): void {
    const s = this.sun.shadow;
    if (s.mapSize.x === size) return;
    s.mapSize.set(size, size);
    s.map?.dispose();
    s.map = null;
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    this.hour = (this.hour + dt / 60) % 24; // one game hour per minute
    sunDirection(this.hour, this.dir);
    const y = this.dir.y, smooth = THREE.MathUtils.smoothstep;
    const day = smooth(y, -0.12, 0.22), dusk = smooth(y, -0.2, -0.02) * (1 - smooth(y, 0.05, 0.34)), dark = 1 - smooth(y, -0.16, 0.0);
    world.uNight.value = 1 - smooth(y, -0.07, 0.07);
    world.uTime.value = this.uniforms.uTime.value = this.time;
    this.uniforms.uDay.value = day;
    this.uniforms.uDusk.value = dusk;
    this.uniforms.uDark.value = dark;
    const n = world.uNight.value;
    this.fog.color.setRGB(0.47, 0.62, 0.78).lerp(new THREE.Color(0.58, 0.34, 0.27), dusk * 0.7).multiplyScalar(0.05 + 0.95 * day);
    this.fog.color.r += 0.03 * dark; this.fog.color.g += 0.022 * dark; this.fog.color.b += 0.02 * dark;

    const e = world.uEmit.value, blink = (g: 0 | 1, st: number, r: number, gr: number, b: number, at: number) =>
      e[at].setRGB(r, gr, b).multiplyScalar(signalState(this.time, g) === st ? 5 : 0.02);
    e[EMIT.headlight].setRGB(1, 0.94, 0.82).multiplyScalar(0.5 + 5 * n);
    e[EMIT.tail].setRGB(1, 0.03, 0.02).multiplyScalar(0.15 + 3 * n);
    e[EMIT.lamp].setRGB(1, 0.9, 0.74).multiplyScalar(12 * n);
    e[EMIT.ledSign].setRGB(1, 0.45, 0.08).multiplyScalar(1.1 + 1.6 * n);
    e[EMIT.sign].setRGB(1, 0.85, 0.5).multiplyScalar(0.1 + 1.6 * n);
    blink(0, 2, 1, 0.06, 0.03, EMIT.redA); blink(0, 1, 1, 0.55, 0.05, EMIT.amberA); blink(0, 0, 0.08, 1, 0.35, EMIT.greenA);
    blink(1, 2, 1, 0.06, 0.03, EMIT.redB); blink(1, 1, 1, 0.55, 0.05, EMIT.amberB); blink(1, 0, 0.08, 1, 0.35, EMIT.greenB);

    const moon = y < 0.02;
    this.shine.copy(this.dir);
    if (moon) this.shine.set(0.45, 0.8, -0.4).normalize();
    this.sun.intensity = moon ? 0.16 * smooth(-y, 0.02, 0.2) : 4.6 * smooth(y, 0.01, 0.3);
    this.sun.color.setRGB(1, 0.94 - 0.36 * dusk, 0.85 - 0.62 * dusk);
    if (moon) this.sun.color.setRGB(0.55, 0.66, 1);
    // Snap to whole shadow texels so that shadow edges do not shimmer.
    const step = 170 / this.sun.shadow.mapSize.x;
    this.sun.target.position.set(Math.round(focus.x / step) * step, 0, Math.round(focus.z / step) * step);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.shine, 230);

    if (Math.abs(this.hour - this.envHour) > 0.15) {
      this.envHour = this.hour;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 10);
      this.scene.environment = this.env.texture;
      old?.dispose();
    }
    this.scene.environmentIntensity = 1.35 + 0.35 * dusk + 1.6 * dark;
  }
}
