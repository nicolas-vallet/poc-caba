import * as THREE from 'three';
import { world } from '../world/materials';
import type { P3 } from './kit';
import { Run } from './sway';

/** What moves over the panes: shared by all of them. */
export const pane = {
  /** Rain on the glass, 0 … 1, and light of the day. */
  uRain: { value: 0 }, uDay: { value: 1 },
  /** Seconds of wiping so far, for the whole turn, and place of both pivots in the pane. */
  uWipe: { value: 0 }, uTurn: { value: 1.3 }, uArms: { value: new THREE.Vector4() }, uReach: { value: new THREE.Vector3(0.1, 0.5, 1.65) },
  /** Cracks: where the blow landed, and how bad. */
  uCrack: { value: new THREE.Vector3() },
};

/** Water that runs on the windscreen, on both sides, and behind. */
export const runs = { front: new Run(), side: new Run(), rear: new Run() };

const make = (run: Run, wipes = false) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { ...pane, uSlide: { value: run.slide }, uPull: { value: run.pull }, uNight: world.uNight, uLampMap: world.uLampMap, uLampArea: world.uLampArea, uSkyLow: world.uSkyLow, uSkyTop: world.uSkyTop },
  vertexShader: 'varying vec2 vUv; varying vec3 vWorld; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: /* glsl */ `
    varying vec2 vUv; varying vec3 vWorld;
    uniform float uRain, uDay, uWipe, uTurn, uNight; uniform vec4 uArms; uniform vec3 uReach, uCrack, uSkyLow, uSkyTop, uLampArea; uniform sampler2D uLampMap; uniform vec4 uSlide; uniform vec2 uPull;
    vec3 hash(vec2 p) { vec3 a = fract(vec3(p.xyx) * vec3(.1031, .103, .0973)); a += dot(a, a.yxz + 33.33); return fract((a.xxy + a.yzz) * a.zyx); }
    /** Seconds since a blade went over this point, or a lot. */
    float wiped(vec2 p) {
      float best = 99.;
      for (int i = 0; i < 2; i++) {
        vec2 d = p - (i == 0 ? uArms.xy : uArms.zw); float r = length(d);
        if (r < uReach.x || r > uReach.y) continue;
        float a = (atan(d.y, d.x) - .06) / uReach.z; // 0 at rest, lying to the right; 1 at the other end
        if (a < 0. || a > 1.) continue;
        float t = uTurn / 6.28318 * acos(1. - 2. * a), now = mod(uWipe, uTurn);
        best = min(best, min(mod(now - t, uTurn), mod(now + t, uTurn)));
      }
      return best;
    }
    /** Drops of one size: slope of the water, and how much there is. */
    vec3 drops(vec2 p, float size, float share, float age, vec2 run) {
      vec2 q = (p - vec2(run.x, 0.)) / size; float col = floor(q.x);
      q.y -= run.y / size * (.4 + hash(vec2(col, 3.)).x); // not all at the same speed
      vec2 i = floor(q), f = fract(q) - .5; vec3 h = hash(i + 17.);
      // Each place gets its drop some time after the blade.
      float born = h.z / max(.02, share), old = ${wipes ? 'min(age, 30.)' : '30.'};
      if (h.z > share * 1.6 || old < born * 1.1) return vec3(0.);
      // Pulled out of round by the weight, the wind and the bends.
      float pull = length(uPull); vec2 o = (h.xy - .5) * .5, d = f - o, to = uPull / max(pull, .001);
      d -= to * dot(d, to) * .42 * pull; d += to * pull * .12 * (1. - 4. * dot(d, d)); float r = (.12 + .26 * fract(h.x * 7.)) * min(1., (old - born) * 2. + .4), l = length(d);
      float m = smoothstep(r, r * .8, l);
      return vec3(d / r, 1.) * m;
    }
    void main() {
      float grime = hash(floor(vUv * 900.)).x * .006, age = ${wipes ? 'wiped(vUv)' : '99.'};
      vec4 c = vec4(uSkyLow * .9, .018 + grime);
      vec3 lamp = texture2D(uLampMap, (vWorld.xz - uLampArea.xy) / uLampArea.z + .5).rgb; lamp *= lamp * uNight;
      if (uRain > .004) {
        float share = min(1., uRain * 1.3);
        vec3 w = drops(vUv, .011, share, age, uSlide.zw);
        if (w.z < .5) w = drops(vUv + .37, .006, share, age * 1.4, vec2(0.));
        if (w.z < .5) w = drops(vUv + .71, .021, share * .5, age * .7, uSlide.xy);
        if (w.z > 0.) {
          // A drop is a lens: the street hangs upside down in it, sky below and ground above.
          float turn = smoothstep(-.75, .6, w.y);
          vec3 inside = mix(uSkyLow * 1.05, vec3(.05, .055, .06) * (.25 + uDay) , turn) + lamp * (.35 + 1.6 * smoothstep(.5, .1, length(w.xy - vec2(-.3, .4))));
          float rim = smoothstep(.55, 1., length(w.xy));
          c = vec4(mix(inside, inside * .35, rim), w.z * (.5 + .35 * rim));
        } else {
          // Behind the blade a film is left for an instant.
          float film = exp(-age * 9.) * .3 + uRain * .03;
          c = vec4(uSkyLow * .9 + lamp * .5, c.a + film * (.5 + .5 * sin(vUv.y * 900. + sin(vUv.x * 60.) * 3.)));
        }
      }
      if (uCrack.z > 0.) {
        vec2 d = vUv - uCrack.xy; float r = length(d), a = atan(d.y, d.x), reach = uCrack.z * .75;
        float k = a * 2.2 + sin(r * 21.) * .22 + sin(r * 57.) * .09, ray = abs(fract(k) - .5) * 2.; float id = hash(vec2(floor(k), 5.)).x;
        float line = smoothstep(.0016 / max(r, .01) + .004, 0., (1. - ray) * .5) * step(r, reach * (.35 + .65 * id));
        float web = smoothstep(.0011, .0, abs(fract(r * 15. + sin(floor(k) * 9.) * .3) - .5) * .066) * step(r, reach * .42) * step(.35, hash(vec2(floor(k), floor(r * 15.))).y);
        float m = max(line, web * .8) + smoothstep(.02, .005, r);
        c = mix(c, vec4(uSkyTop * .5 + uSkyLow * .9 + .03, .85), clamp(m, 0., 1.) * .85);
      }
      gl_FragColor = c;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
let front: THREE.Material | null = null, side: THREE.Material | null = null, rear: THREE.Material | null = null;
export const windscreen = () => (front ??= make(runs.front, true));
export const window_ = () => (side ??= make(runs.side));
export const rearWindow = () => (rear ??= make(runs.rear));

/** A flat pane through four corners: bottom left, bottom right, top right, top left. Its uv are metres from the middle of the lower edge. */
export function paneOf(a: P3, b: P3, c: P3, d: P3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), wide = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), up = Math.hypot((c[0] + d[0] - a[0] - b[0]) / 2, (c[1] + d[1] - a[1] - b[1]) / 2, (c[2] + d[2] - a[2] - b[2]) / 2), narrow = Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]);
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([-wide / 2, 0, wide / 2, 0, narrow / 2, up, -narrow / 2, up], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
