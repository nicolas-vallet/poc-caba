import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { world } from './materials';

export type Quality = 'basse' | 'moyenne' | 'haute';
export const QUALITIES: Quality[] = ['basse', 'moyenne', 'haute'];

/** `mirror`: wet ground reflects what is on the screen, on top of the houses it always shows. */
export interface Settings { ratio: number; effects: boolean; occlusion: boolean; mirror: boolean; shadow: number; detail: number; cars: number; people: number; bikes: number }
export const SETTINGS: Record<Quality, Settings> = {
  basse: { ratio: 1, effects: false, occlusion: false, mirror: false, shadow: 1024, detail: 5, cars: 22, people: 40, bikes: 7 },
  moyenne: { ratio: 1.25, effects: true, occlusion: false, mirror: true, shadow: 2048, detail: 50, cars: 40, people: 90, bikes: 12 },
  haute: { ratio: 1.5, effects: true, occlusion: true, mirror: true, shadow: 4096, detail: 90, cars: 56, people: 160, bikes: 18 },
};

/** Darkens creases and the foot of things from the depth of the picture, and mirrors the street in wet ground. */
const OCCLUSION = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null as THREE.Texture | null }, uNear: { value: 0.2 }, uFar: { value: 900 },
    uProj: { value: new THREE.Vector2(1, 1) }, uSize: { value: new THREE.Vector2(1, 1) },
    /** The vertical as the camera sees it. */
    uShade: { value: 1 },
    uUp: { value: new THREE.Vector3(0, 1, 0) },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform highp sampler2D tDepth;
    uniform float uNear, uFar, uShade; uniform vec2 uProj, uSize; uniform vec3 uUp;
    float depth(vec2 uv) { float d = texture2D(tDepth, uv).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
    vec3 place(vec2 uv) { float z = depth(uv); return vec3((uv * 2. - 1.) * uProj * z, -z); }
    /** What a horizontal mirror at p shows: colour, and how sure we are of it. */
    vec4 mirror(vec3 p, float wet, float dice) {
      vec3 v = normalize(p), r = reflect(v, uUp);
      // A mere film blurs upwards and downwards, a puddle hardly.
      r = normalize(r + uUp * (dice - .5) * mix(.3, .03, wet));
      float t = .15 + .1 * dice, step_ = .22 + length(p) * .012;
      for (int i = 0; i < 26; i++) {
        vec3 q = p + r * t; if (q.z > -uNear) break;
        vec2 uv = q.xy / -q.z / uProj * .5 + .5;
        if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) break;
        float gap = -q.z - depth(uv);
        if (gap > 0. && gap < step_ * 2.5 + .3) {
          vec2 e = smoothstep(vec2(0.), vec2(.08), uv) * smoothstep(vec2(0.), vec2(.08), 1. - uv);
          return vec4(min(texture2D(tDiffuse, uv).rgb, vec3(6.)), e.x * e.y);
        }
        t += step_; step_ *= 1.17;
      }
      return vec4(0.);
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float z = depth(vUv), ao = 0., wet = clamp(1. - c.a, 0., 1.);
      c.a = 1.;
      if (z < 90. && uShade > .5) {
        vec3 p = place(vUv), n = normalize(cross(dFdx(p), dFdy(p)));
        float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.283;
        float radius = .9 / z / uProj.y * .5;
        for (int i = 0; i < 12; i++) {
          float a = spin + float(i) * 2.39996, r = sqrt((float(i) + .5) / 12.) * min(radius, .12);
          vec3 v = place(vUv + vec2(cos(a) * uProj.y / uProj.x, sin(a)) * r) - p;
          float l = length(v) + 1e-4;
          ao += max(0., dot(n, v) / l - .12 - .002 * z) * smoothstep(1.6, .3, l);
        }
        ao = 1. - clamp(ao / 12. * 2.1, 0., .75) * smoothstep(90., 50., z);
        c.rgb *= mix(ao, 1., smoothstep(1.2, 3., max(c.r, max(c.g, c.b))));
      }
      if (wet > .02 && z < 120.) {
        vec3 p = place(vUv);
        float dice = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        vec4 m = mirror(p, smoothstep(.3, .9, wet), dice);
        float slant = 1. - max(0., dot(-normalize(p), uUp));
        c.rgb = mix(c.rgb, m.rgb, m.a * wet * (.035 + .9 * pow(slant, 3.4)) * smoothstep(120., 60., z));
      }
      gl_FragColor = c;
    }`,
};

/** Last pass, drawn at the full resolution of the screen: enlarges the picture, brings its edges out, small colour grade and vignette. */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) }, uSharp: { value: 0.55 } },
  vertexShader: OCCLUSION.vertexShader,
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uSharp;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - .5;
      vec3 n = texture2D(tDiffuse, vUv + vec2(0., uTexel.y)).rgb, s = texture2D(tDiffuse, vUv - vec2(0., uTexel.y)).rgb,
        e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.)).rgb, w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.)).rgb;
      vec3 low = min(c.rgb, min(min(n, s), min(e, w))), high = max(c.rgb, max(max(n, s), max(e, w)));
      // Less where the contrast is strong already, and never beyond what is around: no halo.
      vec3 room = sqrt(clamp(min(low, 1. - high) / max(high, vec3(1e-3)), 0., 1.));
      c.rgb = clamp(c.rgb + (c.rgb - (n + s + e + w) * .25) * uSharp * (.35 + room), low, high);
      float l = dot(c.rgb, vec3(.21, .72, .07));
      c.rgb = mix(vec3(l), c.rgb, 1.1);
      c.rgb *= 1. - .2 * smoothstep(.35, .9, length(d) * 1.15);
      float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor = vec4(c.rgb + (g - .5) / 200., c.a);
    }`,
};

/** The scene, smoothed by several samples per pixel. Only this target needs them: every pass after it works on plain pixels. */
class ScenePass extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  private scene: RenderPass;
  private copy = new ShaderPass(CopyShader);

  constructor(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, private ao: ShaderPass | null) {
    super();
    this.needsSwap = false;
    this.scene = new RenderPass(scene, camera);
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    if (ao) this.target.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  }

  render(r: THREE.WebGLRenderer, _: THREE.WebGLRenderTarget, out: THREE.WebGLRenderTarget, dt: number): void {
    this.scene.render(r, out, this.target, dt, false);
    (this.ao?.enabled ? this.ao : this.copy).render(r, out, this.target, dt, false);
  }

  dispose(): void { this.target.depthTexture?.dispose(); this.target.dispose(); this.copy.dispose(); }
}

/** Renders the scene, with more or less work on the picture. */
export class Picture {
  quality: Quality = 'moyenne';
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private ao: ShaderPass | null = null;
  private first: ScenePass | null = null;
  private slow = 0;
  private settle = 3;
  /** Set to false once the player has chosen. */
  auto = true;
  onChange: (q: Quality, s: Settings) => void = () => {};

  /** Lines of the picture before it is enlarged to the screen. */
  height = 1;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {}

  set(q: Quality): void {
    this.quality = q;
    this.slow = 0;
    this.settle = 3;
    this.onChange(q, SETTINGS[q]);
    this.resize();
  }

  resize(): void {
    const s = SETTINGS[this.quality], r = this.renderer;
    // The scene is drawn with `ratio` pixels per point; with effects, the last pass enlarges it better than the browser does.
    const ratio = Math.min(devicePixelRatio, s.ratio), full = s.effects ? Math.min(devicePixelRatio, 2) : ratio;
    r.setPixelRatio(full);
    r.setSize(innerWidth, innerHeight, false);
    const size = new THREE.Vector2(Math.floor(innerWidth * ratio), Math.floor(innerHeight * ratio));
    this.height = size.y;
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.composer?.dispose();
    this.bloom?.dispose();
    this.first?.dispose();
    this.composer = this.bloom = this.ao = this.first = null;
    if (!s.effects) return;
    const c = (this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false })));
    c.setPixelRatio(1);
    c.setSize(size.x, size.y);
    if (s.mirror) {
      this.ao = new ShaderPass(OCCLUSION);
      this.ao.uniforms.uShade.value = s.occlusion ? 1 : 0;
    }
    c.addPass((this.first = new ScenePass(this.scene, this.camera, size.x, size.y, this.ao)));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 1);
    c.addPass(this.bloom);
    c.addPass(new OutputPass());
    const last = new ShaderPass(GRADE);
    last.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
    c.addPass(last);
  }

  render(dt: number): void {
    // Step down by itself when the machine cannot follow.
    if (this.auto && (this.settle -= dt) < 0) {
      this.slow = dt > 1 / 34 ? this.slow + dt : Math.max(0, this.slow - dt * 0.7);
      if (this.slow > 2.5 && this.quality !== 'basse') this.set(QUALITIES[QUALITIES.indexOf(this.quality) - 1]);
    }
    const wet = world.uWet.value.x > 0.02;
    if (this.ao) this.ao.enabled = wet || this.ao.uniforms.uShade.value > 0;
    world.uMirror.value = this.ao?.enabled ? 1 : 0;
    if (!this.composer) return this.renderer.render(this.scene, this.camera);
    this.bloom!.strength = 0.06 + 0.1 * world.uNight.value;
    this.bloom!.threshold = 1.35 - 0.12 * world.uNight.value;
    if (this.ao?.enabled) {
      const u = this.ao.uniforms, h = Math.tan((this.camera.fov * Math.PI) / 360);
      u.tDepth.value = this.first!.target.depthTexture;
      u.uNear.value = this.camera.near;
      u.uFar.value = this.camera.far;
      this.camera.updateMatrixWorld();
      u.uUp.value.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse);
      u.uProj.value.set(h * this.camera.aspect, h);
    }
    this.composer.render(dt);
  }
}
