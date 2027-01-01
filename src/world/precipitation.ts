import * as THREE from 'three';
import { world } from './materials';
import type { Weather } from './weather';

const DROPS = 9000, SPLASHES = 420, LEAVES = 130;
const RAIN_BOX = new THREE.Vector3(36, 18, 36), LEAF_BOX = new THREE.Vector3(44, 9, 44);
/** Colours of what the wind carries: dry and green leaves, jacaranda flowers. */
const LITTER = [0x8a7a3a, 0x6f7f35, 0x9a7b45, 0x8d78c2, 0x77602f];

/** A cloud of quads that fills a box around the camera; the shader wraps them round. */
function quads(count: number, colours?: number[]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(count * 4), tint = new Float32Array(count * 3), c = new THREE.Color();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < count * 4; i++) seed[i] = Math.random();
  for (let i = 0; i < count; i++) c.setHex(colours ? colours[i % colours.length] : 0xffffff).toArray(tint, i * 3);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
  g.instanceCount = 0;
  return g;
}

/** Shared by the three shaders: light of the place, by day and under the street lamps. */
const LIGHT = /* glsl */ `
  uniform sampler2D uLampMap; uniform vec3 uLampArea; uniform float uNight, uDay, uFlash;
  vec3 light(vec3 w) { vec3 l = texture2D(uLampMap, (w.xz - uLampArea.xy) / uLampArea.z + .5).rgb;
    return vec3(.03, .034, .045) + vec3(.5, .54, .58) * uDay + l * l * uNight * step(w.y, 9.) * .9 + uFlash * .35; }
`;
/** Nothing falls inside the vehicle one is in. */
const CABIN = /* glsl */ `
  uniform vec4 uCabin; uniform vec3 uCabinSize;
  bool sheltered(vec3 w) { vec2 d = w.xz - uCabin.xy; vec2 l = abs(vec2(dot(d, uCabin.zw), dot(d, vec2(-uCabin.w, uCabin.z))));
    return l.x < uCabinSize.x && l.y < uCabinSize.y && w.y < uCabinSize.z; }
`;

/** Rain, its splashes on the ground, and the leaves carried by strong wind. */
export class Precipitation {
  readonly group = new THREE.Group();
  /** Share of the drops that are drawn: lower on slow machines. */
  density = 1;
  private own = {
    uDay: { value: 1 }, uFlash: { value: 0 }, uCabin: { value: new THREE.Vector4(0, 0, 1, 0) }, uCabinSize: { value: new THREE.Vector3() },
  };
  private rainUniforms = { ...this.own, uShift: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(0, -9, 0) }, uBox: { value: RAIN_BOX } };
  private leafUniforms = { ...this.own, uShift: { value: new THREE.Vector3() }, uBox: { value: LEAF_BOX } };
  private splashUniforms = { ...this.own, uTall: { value: 800 } };
  private rain: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private leaves: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private splashes: THREE.Points;
  private rainDrift = new THREE.Vector3();
  private leafDrift = new THREE.Vector3();
  private next = 0;
  private due = 0;

  constructor(private height: (x: number, z: number) => number) {
    const shared = { uLampMap: world.uLampMap, uLampArea: world.uLampArea, uNight: world.uNight, uTime: world.uTime };
    this.rain = new THREE.Mesh(quads(DROPS), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...shared, ...this.rainUniforms },
      vertexShader: /* glsl */ `attribute vec4 aSeed; uniform vec3 uShift, uFall, uBox; varying vec4 vC; varying float vX; ${LIGHT} ${CABIN}
        void main() {
          vec3 w = (fract(aSeed.xyz + uShift) - .5) * uBox + cameraPosition;
          vec3 to = w - cameraPosition; float d = length(to);
          vec3 dir = normalize(uFall), side = normalize(cross(dir, to) + 1e-5);
          // Never thinner than a pixel, or it would flicker.
          float wide = max(.0035, d * .0011);
          vec3 p = w + dir * position.y * (.35 + .35 * aSeed.w) + side * position.x * wide;
          float a = smoothstep(.7, 2.5, d) * (1. - smoothstep(.36, .5, d / uBox.x)) * mix(.5, .22, clamp(d / 18., 0., 1.));
          if (sheltered(w)) a = 0.;
          vC = vec4(light(w), a); vX = position.x * 2.;
          gl_Position = a > 0. ? projectionMatrix * viewMatrix * vec4(p, 1.) : vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: /* glsl */ `varying vec4 vC; varying float vX;
        void main() { gl_FragColor = vec4(vC.rgb * 1.25, vC.a * max(0., 1. - vX * vX));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.leaves = new THREE.Mesh(quads(LEAVES, LITTER), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...shared, ...this.leafUniforms },
      vertexShader: /* glsl */ `attribute vec4 aSeed; attribute vec3 aTint; uniform vec3 uShift, uBox; uniform float uTime; varying vec3 vC; varying vec2 vP; ${LIGHT} ${CABIN}
        void main() {
          float t = uTime * (2. + 3. * aSeed.w) + aSeed.x * 40.;
          vec3 f = fract(vec3(aSeed.x, aSeed.y, aSeed.z) + uShift);
          // Most of them skim the ground
          vec3 w = vec3((f.x - .5) * uBox.x + cameraPosition.x, .18 + f.y * f.y * uBox.y + .25 * abs(sin(t * .6)), (f.z - .5) * uBox.z + cameraPosition.z);
          float size = .05 + .05 * aSeed.w; vec3 q = vec3(position.x, position.y - .5, 0.) * size; q.x *= .6;
          q.yz = mat2(cos(t), sin(t), -sin(t), cos(t)) * q.yz; q.xy = mat2(cos(t * .7), sin(t * .7), -sin(t * .7), cos(t * .7)) * q.xy;
          vC = aTint * light(w) * 1.3; vP = position.xy * vec2(2., 2.) - vec2(0., 1.);
          bool off = sheltered(w) || max(abs(f.x - .5), abs(f.z - .5)) > .485;
          gl_Position = off ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(w + q, 1.);
        }`,
      fragmentShader: /* glsl */ `varying vec3 vC; varying vec2 vP;
        void main() { if (abs(vP.x) > 1. - vP.y * vP.y) discard; gl_FragColor = vec4(vC, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPLASHES * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aBorn', new THREE.BufferAttribute(new Float32Array(SPLASHES).fill(-9), 1).setUsage(THREE.DynamicDrawUsage));
    this.splashes = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...shared, ...this.splashUniforms },
      vertexShader: /* glsl */ `attribute float aBorn; uniform float uTime, uTall; varying vec4 vC; varying float vT; ${LIGHT} ${CABIN}
        void main() { float t = (uTime - aBorn) / .24; vT = t; vec4 p = viewMatrix * vec4(position, 1.);
          vC = vec4(light(position), .26 * (1. - t));
          bool off = t < 0. || t > 1. || sheltered(position);
          gl_Position = off ? vec4(2., 2., 2., 1.) : projectionMatrix * p;
          gl_PointSize = min(60., .085 * uTall * projectionMatrix[1][1] * .5 / -p.z); }`,
      // A tiny crown: droplets thrown up and outwards from the centre.
      fragmentShader: /* glsl */ `varying vec4 vC; varying float vT;
        void main() { vec2 d = (gl_PointCoord - .5) * 2.; d.y = -d.y; float a = 0.;
          for (int i = 0; i < 3; i++) { float s = (float(i) - 1.) * .8; vec2 q = vec2(s * (.25 + .6 * vT), (1. - s * s * .5) * 2.4 * vT * (1. - vT) * .9 - .1);
            a += smoothstep(.3, .0, length(d - q)) * .8; }
          if (a < .02) discard;
          gl_FragColor = vec4(vC.rgb * 1.5, min(1., a) * vC.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    for (const o of [this.rain, this.leaves, this.splashes]) { o.frustumCulled = false; o.renderOrder = 5; o.visible = false; this.group.add(o); }
  }

  /** `cabin` is the vehicle one is in. */
  update(dt: number, w: Weather, day: number, flash: number, camera: THREE.Camera, tall: number, cabin: { x: number; z: number; heading: number; spec: { length: number; width: number; height: number } } | null): void {
    this.own.uDay.value = day * (1 - 0.45 * w.gloom);
    this.own.uFlash.value = flash;
    if (cabin) {
      this.own.uCabin.value.set(cabin.x, cabin.z, Math.cos(cabin.heading), Math.sin(cabin.heading));
      this.own.uCabinSize.value.set(cabin.spec.length / 2, cabin.spec.width / 2, cabin.spec.height);
    } else this.own.uCabinSize.value.set(0, 0, 0);
    const c = camera.position, wrap = (v: number) => v - Math.floor(v);

    const fall = this.rainUniforms.uFall.value.set(w.windX * 0.55, -9.5, w.windZ * 0.55);
    this.rainDrift.addScaledVector(fall, dt);
    for (const k of ['x', 'y', 'z'] as const) {
      this.rainDrift[k] %= RAIN_BOX[k];
      this.rainUniforms.uShift.value[k] = wrap((this.rainDrift[k] - c[k]) / RAIN_BOX[k]);
    }
    this.rain.geometry.instanceCount = Math.round(DROPS * Math.min(1, w.rain) * this.density);
    this.rain.visible = this.rain.geometry.instanceCount > 0;

    this.leafDrift.x = (this.leafDrift.x + w.windX * 0.5 * dt) % LEAF_BOX.x;
    this.leafDrift.z = (this.leafDrift.z + w.windZ * 0.5 * dt) % LEAF_BOX.z;
    this.leafUniforms.uShift.value.set(wrap((this.leafDrift.x - c.x) / LEAF_BOX.x), 0, wrap((this.leafDrift.z - c.z) / LEAF_BOX.z));
    this.leaves.geometry.instanceCount = Math.round(LEAVES * Math.min(1, Math.max(0, (w.mean - 6) / 7)));
    this.leaves.visible = this.leaves.geometry.instanceCount > 0;

    this.splashes.visible = w.rain > 0.02;
    if (!this.splashes.visible || dt <= 0) return;
    this.splashUniforms.uTall.value = tall;
    const p = this.splashes.geometry.attributes.position as THREE.BufferAttribute, b = this.splashes.geometry.attributes.aBorn as THREE.BufferAttribute;
    const look = camera.getWorldDirection(new THREE.Vector3()), yaw = Math.atan2(look.z, look.x);
    for (this.due += dt * 1500 * w.rain * this.density; this.due >= 1; this.due--) {
      // In front of the camera, where they can be seen.
      const a = yaw + (Math.random() - 0.5) * 1.9, r = 1.5 + 17 * Math.random() ** 0.8, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      p.setXYZ(this.next, x, this.height(x, z) + 0.05, z);
      b.setX(this.next, world.uTime.value - Math.random() * dt);
      this.next = (this.next + 1) % SPLASHES;
    }
    p.needsUpdate = b.needsUpdate = true;
  }
}
