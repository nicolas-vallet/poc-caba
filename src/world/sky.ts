import * as THREE from 'three';
import { EMIT, world } from './materials';
import { Weather } from './weather';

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

/** Seconds of red left, 0 when it is not red. */
export function redLeft(time: number, group: 0 | 1): number {
  const t = (time + (group ? CYCLE / 2 : 0)) % CYCLE;
  return t < GREEN + AMBER ? 0 : CYCLE - t;
}

/** Streets that run closer to east-west are group 0. */
export const signalGroup = (angle: number): 0 | 1 => (Math.abs(Math.cos(angle)) > Math.SQRT1_2 ? 0 : 1);

const DOME = /* glsl */ `
  varying vec3 vDir; uniform vec3 uSun; uniform float uDay, uDusk, uDark, uPlain, uCloud, uGloom; uniform vec2 uDrift; uniform vec3 uBolt;
  float h(vec2 p) { vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
  float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
  vec3 grey() { return mix(vec3(.5, .55, .6), vec3(.17, .2, .225), uGloom) * (.035 + .965 * uDay) + vec3(.03, .022, .014) * uDark; }
  vec3 air(float y, float side) {
    vec3 zenith = mix(vec3(.004, .007, .02), vec3(.085, .22, .56), uDay);
    vec3 low = mix(vec3(.022, .022, .035), vec3(.47, .62, .78), uDay);
    low = mix(low, mix(vec3(.34, .23, .30), vec3(1.05, .42, .14), side), uDusk * .85);
    zenith = mix(zenith, vec3(.10, .12, .27), uDusk * .5);
    // Glow of the city on the night sky
    low += vec3(.045, .03, .018) * uDark;
    vec3 c = mix(low, zenith, pow(clamp(y, 0., 1.), .42));
    return mix(c, grey(), smoothstep(.5, .95, uCloud));
  }
  void main() {
    vec3 d = normalize(vDir); float y = d.y;
    float s = max(0., dot(d, uSun));
    vec3 c = air(y, pow(s * .5 + .5, 2.));
    float clear = 1. - smoothstep(.45, .9, uCloud);
    c += clear * vec3(1., .72, .42) * (pow(s, 9.) * .25 + pow(s, 90.) * .5) * (uDay * .6 + uDusk);
    if (uPlain < .5) c += clear * vec3(1., .88, .7) * smoothstep(.99985, .99993, s) * 40. * step(0., uSun.y + .01);
    if (y > .01) {
      vec2 p = d.xz / (y + .12);
      float n = fbm(p * 1.25 - uDrift), n2 = fbm(p * 1.25 + uSun.xz * .09 - uDrift);
      float edge = mix(.58, -.1, uCloud), over = smoothstep(.5, .95, uCloud);
      float cover = smoothstep(edge, edge + .28, n) * mix(smoothstep(.01, .16, y), smoothstep(.0, .5, y), over);
      float light = clamp(.72 + (n - n2) * 3.2, .25, 1.25);
      vec3 cloud = mix(vec3(.012, .012, .018), vec3(.95, .96, .98), uDay) * light;
      cloud = mix(cloud, vec3(1.1, .5, .32) * light, uDusk * .65 * (1. - over));
      // Under a closed sky: a low grey ceiling with darker rolls.
      cloud = mix(cloud, grey() * (.55 + .95 * n), max(over, uGloom * .6));
      cloud += vec3(.03, .02, .012) * uDark;
      c = mix(c, cloud, cover * .88);
      vec3 q = floor(d * 190.); float st = h(q.xy + q.z * 17.);
      c += vec3(.8, .85, 1.) * step(.9975, st) * (.3 + st) * .5 * uDark * (1. - cover) * smoothstep(.05, .4, y);
    } else if (uPlain > .5) c = mix(c, mix(vec3(.02, .018, .016), vec3(.17, .16, .145), uDay), smoothstep(.0, -.12, y));
    if (uBolt.z > .01 && uPlain < .5) {
      // A broken line from the clouds to the roofs, and the glow around it.
      float a = atan(d.z, d.x) - uBolt.x; a = atan(sin(a), cos(a));
      float path = (vn(vec2(y * 9., uBolt.y)) - .5) * .28 + (vn(vec2(y * 41., uBolt.y + 7.)) - .5) * .07, l = abs(a - path);
      float in_ = step(0., y) * smoothstep(.62, .5, y);
      c += uBolt.z * (vec3(.75, .8, 1.) * (smoothstep(.006, .001, l) * 9. * in_ + .35 * exp(-l * 5.) * smoothstep(-.1, .2, y)));
    }
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Sky {
  hour = 10.5;
  /** Seconds of play: drives traffic lights, wind and clouds. */
  time = 0;
  readonly weather = new Weather();
  /** 0 night … 1 full day, and the light of a lightning flash. */
  day = 1;
  flash = 0;
  /** Some people cannot bear flashes. */
  private calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private dir = new THREE.Vector3();
  private shine = new THREE.Vector3();
  private fog = new THREE.FogExp2(0xffffff, 0.0026);
  private uniforms = {
    uSun: { value: this.dir }, uDay: { value: 1 }, uDusk: { value: 0 }, uDark: { value: 0 }, uPlain: { value: 0 },
    uCloud: { value: 0 }, uGloom: { value: 0 }, uDrift: { value: new THREE.Vector2() }, uBolt: { value: new THREE.Vector3() },
  };
  private dome: THREE.Mesh;
  private envScene = new THREE.Scene();
  private envPlain = { ...this.uniforms, uPlain: { value: 1 } };
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private envHour = -9;
  private envSky = 0;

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
    const w = this.weather, over = smooth(w.cloud, 0.5, 0.95);
    w.update(dt, day);
    this.day = day;
    this.flash = this.calm ? 0 : w.flash;
    // Lamps and shop windows come on under a storm.
    world.uNight.value = Math.max(1 - smooth(y, -0.07, 0.07), 0.16 * smooth(w.gloom, 0.55, 1));
    world.uTime.value = this.time;
    world.uWet.value.set(w.wet, w.puddles, w.rain);
    const force = w.wind;
    world.uWind.value.set(w.windX, w.windZ, force, world.uWind.value.w + dt * (0.7 + force * 0.1));
    this.uniforms.uCloud.value = w.cloud;
    this.uniforms.uGloom.value = w.gloom;
    // Clouds follow the mean wind, not each gust.
    const from = (w.from * Math.PI) / 180, drift = dt * (0.002 + w.mean * 0.0012), d = this.uniforms.uDrift.value;
    d.x -= Math.sin(from) * drift;
    d.y += Math.cos(from) * drift;
    this.uniforms.uBolt.value.set(w.bolt, w.bolt * 13, this.flash);
    this.uniforms.uDay.value = day;
    this.uniforms.uDusk.value = dusk;
    this.uniforms.uDark.value = dark;
    const n = world.uNight.value;
    this.fog.color.setRGB(0.47, 0.62, 0.78).lerp(new THREE.Color(0.58, 0.34, 0.27), dusk * 0.7).multiplyScalar(0.05 + 0.95 * day);
    const g = (a: number, b: number) => (a + (b - a) * w.gloom) * (0.035 + 0.965 * day);
    this.fog.color.lerp(new THREE.Color(g(0.5, 0.17), g(0.55, 0.2), g(0.6, 0.225)), over);
    world.uSkyLow.value.copy(this.fog.color);
    world.uSkyTop.value.setRGB(0.004, 0.007, 0.02).lerp(new THREE.Color(0.085, 0.22, 0.56), day)
      .lerp(new THREE.Color(0.6, 0.63, 0.66).multiplyScalar(day), 0.35 * w.cloud * (1 - over)).lerp(this.fog.color, over * 0.85);
    if (this.flash > 0.01) world.uSkyLow.value.addScalar(this.flash * 0.5);
    this.fog.density = 0.0026 + 0.0012 * over + 0.0065 * w.rain;
    this.fog.color.r += 0.03 * dark; this.fog.color.g += 0.022 * dark; this.fog.color.b += 0.02 * dark;

    const e = world.uEmit.value, blink = (g: 0 | 1, st: number, r: number, gr: number, b: number, at: number) =>
      e[at].setRGB(r, gr, b).multiplyScalar(signalState(this.time, g) === st ? 5 : 0.02);
    e[EMIT.headlight].setRGB(1, 0.94, 0.82).multiplyScalar(0.5 + 2.6 * n + 2 * Math.min(1, w.rain * 2) * (1 - n));
    e[EMIT.tail].setRGB(1, 0.03, 0.02).multiplyScalar(0.15 + 1.9 * n + Math.min(1, w.rain * 2) * (1 - n));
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
    // Clouds hide the sun; lightning lights the streets for an instant.
    this.sun.intensity = this.sun.intensity * (1 - 0.35 * smooth(w.cloud, 0.2, 0.55)) * (1 - 0.97 * over) + this.flash * 2.2;
    if (this.flash > 0.05) this.sun.color.lerp(new THREE.Color(0.8, 0.86, 1), this.flash);
    // Snap to whole shadow texels so that shadow edges do not shimmer.
    const step = 170 / this.sun.shadow.mapSize.x;
    this.sun.target.position.set(Math.round(focus.x / step) * step, 0, Math.round(focus.z / step) * step);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.shine, 230);

    const now = w.cloud + w.gloom;
    if (Math.abs(this.hour - this.envHour) > 0.15 || Math.abs(now - this.envSky) > 0.06) {
      this.envHour = this.hour;
      this.envSky = now;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 10);
      this.scene.environment = this.env.texture;
      old?.dispose();
    }
    this.scene.environmentIntensity = 1.35 + 0.35 * dusk * (1 - over) + 1.6 * dark + (0.2 + 0.2 * w.gloom) * over * day + this.flash * 0.8;
  }
}
