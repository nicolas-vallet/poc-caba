import * as THREE from 'three';
import { type Surface, type SurfaceName, forge, METRES } from './forge';

/** What an `aSurf.z` code makes a surface emit; colours are updated every frame. */
export const EMIT = {
  none: 0, headlight: 1, tail: 2, lamp: 3, ledSign: 4, redA: 5, amberA: 6, greenA: 7, redB: 8, amberB: 9, greenB: 10, sign: 11,
  /** Lamps of the vehicle the player drives: they have a switch. */
  ownHead: 12, ownTail: 13,
} as const;

const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blank.needsUpdate = true;
const none: Surface = { colour: blank, relief: blank };

/** Uniforms shared by every material of the city. */
export const world = {
  /** 0 by day, 1 at night. */
  uNight: { value: 0 },
  uTime: { value: 0 },
  /** Film of water, puddles, rain falling now, each 0 … 1. */
  uWet: { value: new THREE.Vector3() },
  /** 1 when the picture reads the mirror mask left in the alpha channel. Otherwise alpha stays at 1: the page shows through the canvas. */
  uMirror: { value: 0 },
  /** Sky at the horizon and overhead, for what water mirrors. */
  uSkyLow: { value: new THREE.Color() },
  uSkyTop: { value: new THREE.Color() },
  /** Seen from above: nearness of a kerb and height of the houses, their colour, and the square covered. See streetMap.ts. */
  uReliefMap: { value: blank as THREE.Texture },
  uHouseMap: { value: blank as THREE.Texture },
  uStreetArea: { value: new THREE.Vector3(0, 0, 1) },
  /** Wind towards x and z and its strength, m/s; the last number only grows, and sets the swaying. */
  uWind: { value: new THREE.Vector4(0, 0, 3, 0) },
  /** Street lighting seen from above, and the square it covers: x, z, size. */
  uLampMap: { value: blank as THREE.Texture },
  uLampArea: { value: new THREE.Vector3(0, 0, 1) },
  /** The strongest fires: place, and light. */
  uFire: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
  /** Seen from above: scorched ground, height of the soot on the walls, and the square covered. See fire/soot.ts. */
  uSootMap: { value: blank as THREE.Texture },
  uSootArea: { value: new THREE.Vector3(0, 0, 0) },
  /** Glow of the instruments in front of the player: place, and light. */
  uDash: { value: new THREE.Vector4() },
  uEmit: { value: Array.from({ length: 14 }, () => new THREE.Color(0)) },
};
export const night = world.uNight;

const surf = Object.fromEntries((Object.keys(METRES) as SurfaceName[]).map((k) =>
  [k, { colour: { value: none.colour }, relief: { value: none.relief } }])) as Record<SurfaceName, { colour: { value: THREE.Texture }; relief: { value: THREE.Texture } }>;

/** Compute the textures; call once, before the first frame. */
export function prepareMaterials(renderer: THREE.WebGLRenderer, size: number): void {
  const made = forge(renderer, size);
  for (const k of Object.keys(made) as SurfaceName[]) {
    surf[k].colour.value = made[k].colour;
    surf[k].relief.value = made[k].relief;
  }
}

interface Patch {
  key: string;
  surfaces?: SurfaceName[];
  vertexHead?: string;
  vertex?: string;
  head?: string;
  /** Sets `diffuseColor`, and may set `pRough`, `pMetal`, `pGlow`, `pNormal` (world space) and `pAO`. */
  body?: string;
  /** How much water darkens and smooths it, 0 … 1, and whether puddles form on it. */
  wet?: number;
  pools?: Pools;
  /** Drawn over the ground: leaves the mirror mask alone. */
  over?: boolean;
  /** Things that come and go: what has burnt there did not burn them. */
  clean?: boolean;
  /** Under the roof of a vehicle, where little of the street lamps gets in. */
  roofed?: boolean;
  /** Changes `material` before the lights. */
  coat?: string;
}

/** Adds street lighting and our own surfaces to a standard three.js material. */
export function patch<T extends THREE.MeshStandardMaterial>(m: T, p: Patch): T {
  m.customProgramCacheKey = () => p.key;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, world);
    let maps = '';
    for (const n of p.surfaces ?? []) {
      s.uniforms[`c_${n}`] = surf[n].colour;
      s.uniforms[`r_${n}`] = surf[n].relief;
      maps += `uniform sampler2D c_${n}; uniform sampler2D r_${n};\n`;
    }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld; uniform float uTime; uniform vec4 uWind; ${p.vertexHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${p.vertex ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 w = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          w = instanceMatrix * w;
        #endif
        vWorld = (modelMatrix * w).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorld;
        uniform float uNight; uniform float uTime; uniform sampler2D uLampMap; uniform vec3 uLampArea; uniform vec3 uEmit[14]; uniform vec3 uWet; uniform float uMirror; uniform vec4 uFire[4];
        ${maps}
        float pRough, pMetal, pAO, pFilm, pMirror, pSheen; vec3 pGlow, pNormal;
        float h1(vec2 p) { vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
        ${p.pools ? RIPPLES + WATER : ''}
        ${p.clean ? '' : SOOT}
        ${p.head ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        pRough = roughness; pMetal = metalness; pAO = 1.0; pFilm = pMirror = 0.0; pSheen = 1.0; pGlow = vec3(0.0); pNormal = vec3(0.0);
        ${p.body ?? ''}
        ${p.clean ? '' : 'blacken(diffuseColor.rgb);'}
        ${p.wet ? soak(p.wet, p.pools) : ''}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = pMetal;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        ${p.coat ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (dot(pNormal, pNormal) > 0.1) normal = normalize((viewMatrix * vec4(pNormal, 0.0)).xyz);`)
      // How much the ground mirrors, for the last pass of the picture: see picture.ts.
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        ${p.pools && !p.over ? 'gl_FragColor.a = 1.0 - pMirror * uMirror * (1.0 - 0.45 * uNight);' : ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += pGlow;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= pAO; reflectedLight.indirectSpecular *= pAO * pSheen;
        {
          // At night the eye is set for the dark: surfaces send back less of what shines on them, or headlights dazzle.
          float direct_ = mix(1.0, 0.25, uNight), around_ = mix(1.0, 0.6, uNight);
          reflectedLight.directSpecular *= direct_; reflectedLight.indirectSpecular *= around_;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect *= direct_; clearcoatSpecularIndirect *= around_;
          #endif
        }
        {
          vec3 nW = inverseTransformDirection(normal, viewMatrix);
          vec2 at = (vWorld.xz - uLampArea.xy) / uLampArea.z + 0.5;
          vec3 lamp = texture2D(uLampMap, at).rgb;
          float fall = vWorld.y < 7.5 ? 1.0 : exp(-(vWorld.y - 7.5) * 0.3);
          float facing = nW.y > 0.0 ? mix(0.5, 1.0, nW.y) : mix(0.5, 0.18, -nW.y);
          // Lamps mirrored by the film of water
          reflectedLight.indirectSpecular += lamp * lamp * pFilm * 0.32 * fall * uNight;
          reflectedLight.indirectDiffuse += diffuseColor.rgb * (1.0 - 0.7 * metalnessFactor) * lamp * lamp * 2.4 * fall * facing * uNight * ${p.roofed ? '0.3 * pAO' : 'mix(0.6, 1.0, pAO)'};
          if (uFire[0].w > 0.0) {
            float blaze = 0.0;
            for (int i = 0; i < 4; i++) { vec3 d = uFire[i].xyz - vWorld; float r2 = dot(d, d) + 1.5; blaze += uFire[i].w * (0.18 + 0.82 * max(0.0, dot(nW, d) * inversesqrt(r2))) / r2; }
            reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0, 0.4, 0.1) * blaze * mix(0.4, 1.0, pAO);
            reflectedLight.indirectSpecular += vec3(1.0, 0.4, 0.1) * blaze * 0.05 * (1.0 - roughnessFactor);
          }
        }`);
  };
  return m;
}

/** What fires leave on the ground, and above it on the walls. */
const SOOT = /* glsl */ `
  uniform sampler2D uSootMap; uniform vec3 uSootArea;
  float mottle(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + 1.0), f.x), f.y); }
  void blacken(inout vec3 c) {
    if (uSootArea.z <= 0.0) return;
    vec2 at = (vWorld.xz - uSootArea.xy) / uSootArea.z + 0.5;
    if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) return;
    vec2 s = texture2D(uSootMap, at).rg;
    if (s.r + s.g < 0.004) return;
    vec2 side = vec2(vWorld.x + vWorld.z, vWorld.y);
    bool ground = vWorld.y < 0.45;
    float n = ground ? mottle(vWorld.xz * 2.1) * 0.6 + mottle(vWorld.xz * 7.0) * 0.4 : mottle(side * vec2(1.6, 0.45)) * 0.65 + mottle(side * vec2(6.0, 2.0)) * 0.35;
    float high = s.g * 14.0, k = ground ? s.r : smoothstep(high, high * 0.3, vWorld.y) * smoothstep(0.0, 0.12, s.g);
    k = clamp(k * 1.5 - n * 0.55 * (1.0 - k * 0.6), 0.0, 1.0);
    c = mix(c, vec3(0.011, 0.010, 0.009) * (0.7 + n), k * 0.95);
    pRough = mix(pRough, 0.92, k); pMetal *= 1.0 - k; pGlow *= 1.0 - k;
  }
`;

/** Rings spread by the drops in standing water; returns the slope of the surface. */
const RIPPLES = /* glsl */ `
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + 1.0), f.x), f.y); }
  vec2 ripples(vec2 p) {
    vec2 n = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 q = p * (i == 0 ? 3.1 : 4.3) + float(i) * 7.7, cell = floor(q);
      float id = h1(cell + float(i) * 31.0), t = uTime * 1.5 + id, turn = floor(t); t -= turn;
      vec2 d = fract(q) - 0.5 - (vec2(h1(cell + turn), h1(cell + turn + 5.0)) - 0.5) * 0.4;
      float r = length(d), w = r - t * 0.34;
      n += d / max(r, 0.01) * sin(w * 55.0) * smoothstep(0.07, 0.0, abs(w)) * (1.0 - t) * step(h1(cell + turn + 9.0), uWet.z * 1.3);
    }
    return n;
  }
`;
type Pools = 'road' | 'pavement';
/** Standing water: where it gathers, and the street it mirrors. Needs RIPPLES. */
const WATER = /* glsl */ `
  uniform sampler2D uReliefMap, uHouseMap; uniform vec3 uStreetArea, uSkyLow, uSkyTop; uniform vec4 uWind;
  float pGrain;
  vec2 street(vec2 p) { return (p - uStreetArea.xy) / uStreetArea.z + 0.5; }
  /** Houses and sky as the water at p shows them, looking along r. */
  vec3 mirrored(vec3 p, vec3 r) {
    vec3 sky = mix(uSkyLow, uSkyTop, sqrt(clamp(r.y, 0.0, 1.0)));
    float t = 0.5, leap = 0.8, last = 0.0;
    for (int i = 0; i < 13; i++) {
      float tall = texture2D(uReliefMap, street(p.xz + r.xz * t)).g * 45.0;
      if (p.y + r.y * t < tall) {
        // Closer to where the wall stands
        for (int k = 0; k < 3; k++) { float m = (last + t) * 0.5; if (p.y + r.y * m < texture2D(uReliefMap, street(p.xz + r.xz * m)).g * 45.0) t = m; else last = m; }
        vec3 q = p + r * t, paint = texture2D(uHouseMap, street(q.xz + normalize(r.xz + 1e-4) * 0.4)).rgb;
        paint *= paint;
        float up_ = fract((q.y - 3.9) / 2.8), along_ = fract((q.x + q.z) / 3.1);
        float pane = smoothstep(0.3, 0.38, up_) * smoothstep(0.84, 0.76, up_) * smoothstep(0.24, 0.32, along_) * smoothstep(0.78, 0.7, along_);
        vec3 lamp = texture2D(uLampMap, (q.xz - uLampArea.xy) / uLampArea.z + 0.5).rgb;
        vec3 wall = paint * (uSkyLow * 0.75 + lamp * lamp * 2.2 * uNight * exp(-max(0.0, q.y - 7.5) * 0.3));
        vec3 glass = uSkyLow * 0.12 + vec3(1.0, 0.68, 0.36) * 0.5 * uNight * step(0.55, h1(floor(vec2((q.x + q.z) / 3.1, (q.y - 3.9) / 2.8))));
        return mix(wall, glass, pane * 0.85);
      }
      last = t; t += leap; leap *= 1.27;
    }
    return sky;
  }
  /** The same through a mere film of water: too blurred for more than a few looks at the houses. */
  vec3 gleam(vec3 p, vec3 r) {
    vec3 sky = mix(uSkyLow, uSkyTop, sqrt(r.y)), c = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      float t = 4.0 + 4.5 * float(i);
      vec2 q = street(p.xz + r.xz * t);
      float tall = texture2D(uReliefMap, q).g * 45.0;
      vec3 paint = texture2D(uHouseMap, q).rgb;
      c += mix(sky, paint * paint * uSkyLow * 0.6, smoothstep(-5.0, 8.0, tall - r.y * t) * step(0.5, tall));
    }
    return c / 3.0;
  }
  /** Depth of the water: it runs to the gutters, and stays where the ground has sunk. */
  float basin(vec2 p, float far_, bool road) {
    float fine = smoothstep(45.0, 12.0, far_), big = soft(p * 0.11 + 3.0), mid = soft(p * 0.37), small = soft(p * 1.3 + 7.0);
    float ragged = (soft(p * 4.7) - 0.5) * 0.16 * fine;
    if (road) {
      float gutter = texture2D(uReliefMap, street(p)).r;
      float flow = gutter * gutter * (0.25 + 1.15 * big) + gutter * (mid - 0.5) * 0.35;
      float hole = (big * 0.35 + mid * 0.4 + small * 0.25 - 0.56) * 2.6;
      return max(flow, hole) + ragged + (0.56 - pGrain) * 1.3 * fine;
    }
    // Loose tiles sink one by one; water shows in the joints first.
    float tile = (h1(floor(p / 0.2)) - 0.5) * 0.22 * fine;
    return (big * 0.25 + mid * 0.4 + small * 0.35 - 0.6) * 2.5 + ragged * 0.6 + tile + (0.5 - pGrain) * 0.5 * fine;
  }
`;
/** Water darkens what it soaks, smooths what faces the sky, and gathers in the hollows. */
const soak = (porous: number, pools?: Pools) => /* glsl */ `
  if (uWet.x > 0.0) {
    vec3 gN = inverseTransformDirection(normalize(vNormal), viewMatrix);
    float up_ = ${pools ? '1.0' : 'mix(0.35, 1.0, smoothstep(0.0, 0.7, gN.y))'}, film = uWet.x * up_ * ${porous.toFixed(2)};
    diffuseColor.rgb *= 1.0 - 0.55 * film;
    pRough = mix(pRough, min(pRough, 0.34), film * 0.7);
    pFilm = film * smoothstep(0.5, 0.9, gN.y) * 0.05;
    ${pools ? `{
      vec3 eye = vWorld - cameraPosition;
      float far_ = length(eye), depth = basin(vWorld.xz, far_, ${pools === 'road'}) - mix(1.05, 0.3, uWet.y);
      float pool = smoothstep(0.0, 0.05 + far_ * 0.002, depth) * smoothstep(0.02, 0.15, uWet.y);
      // The ground is soaked all around the water, and dries in patches.
      float damp = max(smoothstep(-0.5, 0.0, depth), smoothstep(0.35, 0.75, uWet.x + soft(vWorld.xz * 0.5) * 0.3 - 0.15));
      film *= damp;
      diffuseColor.rgb *= mix(1.0, 0.72, smoothstep(-0.25, 0.0, depth) * uWet.x);
      pRough = mix(pRough, 0.3 + 0.25 * soft(vWorld.xz * 0.9), film * 0.6);
      pSheen = mix(1.0, 0.45, film);

      vec2 rip = vec2(0.0);
      if (pool > 0.0 && far_ < 30.0) {
        float near_ = smoothstep(30.0, 8.0, far_);
        if (uWet.z > 0.01) rip = ripples(vWorld.xz) * 0.13 * near_;
        // Wind wrinkles the surface.
        vec2 w = vWorld.xz * 5.0 - uWind.xy * uTime * 0.12;
        rip += (vec2(soft(w), soft(w + 19.0)) - 0.5) * min(0.07, uWind.z * 0.004) * near_;
      }
      vec3 water = normalize(vec3(rip.x, 1.0, rip.y)), ray = normalize(eye), seen = reflect(ray, water);
      seen.y = max(seen.y, 0.02);
      float mirror = 0.035 + 0.965 * pow(1.0 - clamp(-dot(ray, water), 0.0, 1.0), 3.4);
      pNormal = normalize(mix(pNormal, water, max(pool, film * 0.35)));
      // Wet stones glisten towards the horizon.
      pGlow += gleam(vWorld, normalize(seen)) * mirror * film * (1.0 - pool) * (0.25 + 0.6 * soft(vWorld.xz * 0.9)) * clamp(1.0 + (pGrain - 0.56) * 6.0, 0.3, 1.5) * 0.8;
      if (pool > 0.01) {
        pGlow += mirrored(vWorld, normalize(seen)) * mirror * pool;
        // Murky water: the ground shows through where it is shallow.
        float deep = smoothstep(0.0, 0.45, depth);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * 0.75, vec3(0.016, 0.015, 0.012), deep * 0.5), pool) * (1.0 - mirror * pool);
      }
      pRough = mix(pRough, 0.07, pool);
      pSheen *= 1.0 - pool;
      pFilm *= 1.0 - pool;
      pMirror = max(pool, film * 0.35);
    }` : ''}
  }
`;

const GROUND = /* glsl */ `
  /** Same texture at two scales, mixed by large soft patches: no visible repeat. */
  void ground(sampler2D c, sampler2D r, float metres, out vec4 col, out vec4 rel) {
    vec2 uv = vWorld.xz / metres;
    vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.73 + 0.31;
    float k = smoothstep(0.42, 0.58, texture2D(r, uv * 0.061).b);
    col = mix(texture2D(c, uv), texture2D(c, uv2), k);
    vec4 b = texture2D(r, uv2);
    vec2 n = mat2(0.8, 0.6, -0.6, 0.8) * (b.xy - 0.5) + 0.5;
    rel = mix(texture2D(r, uv), vec4(n, b.zw), k);
    col.rgb *= col.rgb;
  }
  vec3 up(vec4 rel, float force) {
    vec2 n = (rel.xy * 2.0 - 1.0) * force;
    return normalize(vec3(n.x, sqrt(max(0.05, 1.0 - dot(n, n))), n.y));
  }
`;

const FACADE = /* glsl */ `
  flat varying vec2 vKind; varying float vU; flat varying float vLen; flat varying float vSeed; varying float vY; flat varying vec3 vN;
  float span(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) - smoothstep(b - w, b + w, v); }
  float rect(vec2 p, vec2 a, vec2 b, float w) { return span(p.x, a.x, b.x, w) * span(p.y, a.y, b.y, w); }

  /** Light coming from a furnished room seen through the glass at q, looking along r. */
  vec3 room(vec2 q, vec3 r, vec2 size, float depth, float id, float shop) {
    vec2 half_ = vec2(size.x * 0.5, size.y);
    float tx = ((r.x > 0.0 ? half_.x : -half_.x) - q.x) / (abs(r.x) < 1e-4 ? 1e-4 : r.x);
    float ty = ((r.y > 0.0 ? half_.y : 0.0) - q.y) / (abs(r.y) < 1e-4 ? 1e-4 : r.y);
    float tz = depth / max(r.z, 1e-3);
    float t = min(tx, min(ty, tz));
    vec3 p = vec3(q, 0.0) + r * t;
    vec3 paint = mix(vec3(0.85, 0.74, 0.58), vec3(0.62, 0.72, 0.74), step(0.6, fract(id * 7.3)));
    paint = mix(paint, vec3(0.8, 0.5, 0.38), step(0.85, fract(id * 3.1)));
    vec3 c;
    if (t == tz) {
      c = paint * 0.8;
      vec2 g = vec2(p.x + half_.x, p.y);
      if (shop > 0.5) {
        vec2 s = vec2(g.x * 3.0, g.y * 2.4);
        c = mix(c, 0.25 + 0.75 * vec3(h1(floor(s) + id), h1(floor(s) + id + 3.0), h1(floor(s) + id + 5.0)), step(0.15, fract(s.y)) * step(0.1, fract(s.x)));
      } else {
        c = mix(c, vec3(0.3, 0.18, 0.1), step(abs(p.x - 0.2), 0.7) * step(p.y, 0.95));
        c = mix(c, vec3(0.2, 0.3, 0.4) + id * 0.4, step(abs(p.x + 0.3), 0.35) * step(abs(p.y - 1.6), 0.28));
      }
    } else if (t == ty) c = r.y > 0.0 ? vec3(1.0, 0.97, 0.9) : vec3(0.34, 0.22, 0.13);
    else c = paint * 0.62;
    float bulb = exp(-1.1 * length(vec3(p.x, p.y - size.y + 0.4, p.z - depth * 0.5)));
    return c * (0.35 + 1.5 * bulb);
  }
`;

const FACADE_BODY = /* glsl */ `
  {
    float len = vLen, top = vKind.x, kind = vKind.y, y = vY - 0.15;
    float seed = fract(vSeed), isBrick = step(1.0, vSeed);
    float aa = max(fwidth(vU), fwidth(vY)) * 0.7 + 0.002;
    vec3 N = vN, T = vec3(-vN.z, 0.0, vN.x);
    vec3 V = normalize(vWorld - cameraPosition);
    vec3 r = vec3(dot(V, T), V.y, max(0.04, -dot(V, N)));
    vec3 paint = diffuseColor.rgb;

    vec2 wuv = vec2(vU, y) + seed * vec2(37.0, 11.0);
    vec4 pc = texture2D(c_plaster, wuv / 4.0), pr = texture2D(r_plaster, wuv / 4.0);
    vec4 bc = texture2D(c_brick, wuv / 2.0), br = texture2D(r_brick, wuv / 2.0);
    pc.rgb *= pc.rgb; bc.rgb *= bc.rgb;
    float macro = texture2D(r_plaster, wuv / 23.0).b;
    vec3 wall = mix(paint * pc.rgb * 1.12, bc.rgb * 1.25, isBrick);
    vec2 nm = (mix(pr.xy, br.xy, isBrick) * 2.0 - 1.0) * 1.15;
    pRough = mix(pc.a, bc.a, isBrick); pAO = mix(pr.a, br.a, isBrick);
    // Rain streaks below ledges, soot and splashes at the foot of the wall.
    float streak = texture2D(c_plaster, vec2(wuv.x / 1.7, y / 38.0)).r;
    wall *= mix(1.0, 0.7, smoothstep(0.80, 0.92, streak) * smoothstep(top - 7.0, top, y));
    wall *= mix(0.62, 1.0, smoothstep(-0.1, 1.1 + macro, y)) * (0.86 + 0.24 * macro);
    pAO *= mix(0.45, 1.0, smoothstep(0.0, 1.6, y));

    if (kind < 0.5) {
      vec3 bare = mix(vec3(0.42, 0.39, 0.35), paint * 0.75, step(0.45, fract(seed * 5.0)));
      wall = bare * pc.rgb * (0.75 + 0.4 * macro) * mix(0.66, 1.0, smoothstep(0.95, 0.7, streak));
    } else if (len > 1.6 && y < top - 0.15) {
      float cells = max(1.0, floor(len / 3.1)), cw = len / cells;
      float cell = clamp(floor(vU / cw), 0.0, cells - 1.0), u = vU - (cell + 0.5) * cw;
      float style = fract(seed * 13.0);
      bool low = y < 3.9;
      float fl = low ? -1.0 : floor((y - 3.9) / 2.8);
      float v = low ? y : y - 3.9 - fl * 2.8;
      float id = h1(vec2(cell + fl * 31.0, floor(seed * 1000.0)));
      bool balcony = !low && kind > 1.5 && style > 0.35;
      vec3 frame = fract(seed * 7.0) > 0.5 ? vec3(0.72) : fract(seed * 7.0) > 0.25 ? vec3(0.09, 0.07, 0.06) : vec3(0.25, 0.13, 0.07);
      // Opening: half width, bottom, top, depth of the recess, and what fills it.
      float hw = min(cw * 0.36, 0.95), lo = balcony ? 0.14 : 0.95, hi = 2.25, deep = 0.2, fill = 0.0;
      bool on = low || v < 2.79;
      if (low) {
        if (kind > 2.5) { hw = cw * 0.44; lo = 0.35; hi = 2.75; deep = 0.16; fill = 4.0; if (fract(id * 9.0) < 0.28) { hw = 0.6; lo = 0.0; } }
        else if (kind < 1.5) { lo = 1.0; hi = 2.3; }
        else if (id < 0.3) { hw = 0.62; lo = 0.0; hi = 2.6; deep = 0.28; fill = 1.0; }
        else if (id < 0.55 && cw > 2.6) { hw = cw * 0.42; lo = 0.0; hi = 2.7; deep = 0.14; fill = 2.0; }
        else { hw = 0.66; lo = 0.7; hi = 2.55; fill = 3.0; }
      }
      // Moulded surround of the older houses
      float trim = rect(vec2(u, v), vec2(-hw - 0.16, lo - 0.14), vec2(hw + 0.16, hi + 0.2), aa) * step(style, 0.55) * step(1.5, kind) * (1.0 - isBrick * 0.3);
      wall = mix(wall, paint * pc.rgb * 1.3 + 0.03, trim * 0.7);
      float open = on ? rect(vec2(u, v), vec2(-hw, lo), vec2(hw, hi), aa) : 0.0;
      // Soft shadow of the lintel and sill
      wall *= 1.0 - 0.35 * span(v, lo - 0.34, lo - 0.13, 0.03) * span(u, -hw - 0.1, hw + 0.1, 0.05) * float(on) * step(0.3, lo);
      if (open > 0.0) {
        vec2 q = vec2(u, v) + r.xy / r.z * deep;
        float inside = rect(q, vec2(-hw, lo), vec2(hw, hi), aa);
        vec3 reveal = wall * 0.5; vec3 c; float rough = 0.8, metal = 0.0; vec3 g = vec3(0.0); vec2 n2 = vec2(0.0);
        float edge = min(min(q.x + hw, hw - q.x), min(q.y - lo, hi - q.y));
        if (fill == 1.0) {
          vec2 k = abs(vec2(abs(q.x) - hw * 0.5, fract((q.y - 0.15) / 0.82) * 0.82 - 0.41));
          float panel = smoothstep(0.0, 0.012, max(k.x - hw * 0.34, k.y - 0.3));
          vec3 wood = mix(vec3(0.16, 0.065, 0.03), vec3(0.035, 0.07, 0.05), step(0.6, fract(seed * 29.0)));
          c = wood * (0.7 + 0.5 * texture2D(c_plaster, vec2(q.x * 2.2, q.y * 0.13)).r) * mix(0.75, 1.0, panel);
          c *= smoothstep(0.0, 0.012, abs(q.x)); rough = 0.45;
          float knob = smoothstep(0.045, 0.03, length(q - vec2(0.09, 1.1)));
          c = mix(c, vec3(0.75, 0.55, 0.2), knob); metal = knob; rough = mix(rough, 0.25, knob);
        } else if (fill == 2.0) {
          float w = fract(q.y * 9.0), fade = clamp(1.0 - aa * 10.0, 0.0, 1.0);
          vec3 tone_ = id < 0.38 ? vec3(0.27, 0.28, 0.285) : id < 0.47 ? vec3(0.05, 0.11, 0.08) : vec3(0.18, 0.17, 0.15);
          float rust = smoothstep(0.58, 0.7, texture2D(r_plaster, q / 2.3 + seed).b);
          c = mix(tone_, vec3(0.19, 0.085, 0.04), rust * 0.5) * mix(1.0, 0.72 + 0.4 * w, fade);
          n2 = vec2(0.0, (w - 0.5) * 0.8 * fade); rough = 0.5 + rust * 0.4; metal = 0.55 * (1.0 - rust);
        } else {
          // Glass, with the roller blind more or less down.
          float drop = fill == 4.0 ? 0.0 : pow(fract(id * 17.0), 1.6) * (hi - lo) * 0.95;
          float blind = smoothstep(hi - drop - aa, hi - drop + aa, q.y) * step(0.12, drop);
          float panes = fill == 4.0 ? 1.0 : 2.0;
          float px = abs(fract((q.x + hw) / (2.0 * hw) * panes) - 0.5) * 2.0 * hw / panes;
          float bar = max(1.0 - smoothstep(0.045, 0.045 + aa * 1.5, edge), smoothstep(hw / panes - 0.035 - aa, hw / panes - 0.03, px));
          float lit = uNight * step(fill == 4.0 ? 0.18 : 0.5, h1(vec2(id * 91.0, 3.7)));
          vec3 in_ = room(vec2(q.x, q.y), r, vec2(cw, low ? 3.4 : 2.7), 3.4, id, step(3.5, fill));
          float curtain = step(fract(id * 41.0), 0.45) * smoothstep(0.25, 0.3, abs(q.x) / hw) * (1.0 - step(3.5, fill));
          vec3 cloth = vec3(0.8, 0.76, 0.68) * (0.65 + 0.35 * sin(q.x * 46.0) * clamp(1.0 - aa * 12.0, 0.0, 1.0));
          in_ = mix(in_, cloth * 0.55, curtain);
          c = mix(vec3(0.022, 0.028, 0.03), cloth * 0.3, curtain * 0.8) + in_ * 0.05;
          rough = 0.06; metal = 0.0;
          n2 = (vec2(h1(vec2(id, 1.0)), h1(vec2(id, 2.0))) - 0.5) * 0.03;
          vec3 warm = mix(vec3(1.0, 0.68, 0.36), vec3(0.86, 0.93, 1.0), step(0.75, fract(id * 23.0)));
          g = in_ * warm * lit * (fill == 4.0 ? 1.5 : 0.95);
          float sl = fract(q.y * 17.0), fade = clamp(1.0 - aa * 20.0, 0.0, 1.0);
          vec3 slat = mix(vec3(0.6, 0.57, 0.5), vec3(0.3, 0.19, 0.11), step(0.6, fract(seed * 19.0))) * mix(0.9, 0.55 + 0.5 * sl, fade);
          c = mix(c, slat, blind); g *= 1.0 - blind * 0.97; rough = mix(rough, 0.7, blind);
          c = mix(c, frame, bar); g *= 1.0 - bar; rough = mix(rough, 0.5, bar);
          if (fill == 3.0) {
            // Window bars stand in front of the recess
            float b = smoothstep(0.38, 0.46, abs(fract((u + hw) * 7.5) - 0.5));
            b = max(b, span(fract((v - lo) / 0.62), 0.0, 0.05, aa));
            b = mix(0.16, b, clamp(1.0 - aa * 16.0, 0.0, 1.0));
            c = mix(c, vec3(0.02), b); g *= 1.0 - b; rough = mix(rough, 0.55, b);
          }
        }
        float contact = mix(0.5, 1.0, smoothstep(0.0, 0.16, min(hi - q.y, edge + 0.05)));
        wall = mix(wall, mix(reveal, c * contact, inside), open);
        pRough = mix(pRough, mix(0.85, rough, inside), open);
        pMetal = metal * inside * open;
        pGlow = g * inside * open;
        nm = mix(nm, n2, open);
        pAO = mix(pAO, mix(0.5, contact, inside), open);
      }
      // Plinth of stone at street level
      if (kind > 1.5 && style < 0.6) wall = mix(wall, vec3(0.16, 0.15, 0.14) * pc.rgb, (1.0 - smoothstep(0.52, 0.53 + aa, y)) * (1.0 - open) * (low ? 1.0 : 0.0));
    }
    diffuseColor.rgb = wall;
    pNormal = normalize(T * nm.x + vec3(0.0, 1.0, 0.0) * nm.y + N * sqrt(max(0.1, 1.0 - dot(nm, nm))));
  }
`;

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });

/** Lettering on a texture of its own, lit from behind at night. */
export const signMaterial = (map: THREE.Texture) => patch(std({ map, roughness: 0.45 }), {
  key: 'sign', body: 'pGlow = diffuseColor.rgb * uNight * 1.3;',
});

const SURF_VERTEX = { vertexHead: 'attribute vec3 aSurf; varying vec3 vSurf;', vertex: 'vSurf = aSurf;' };

/** Leafy cards: normals come from the crown's centre, leaves let the light through. */
const WIND = `{
  float k = max(0.0, transformed.y) * 0.02 * (0.5 + uWind.z * 0.17), t = uWind.w;
  #ifdef USE_INSTANCING
    vec3 root = instanceMatrix[3].xyz;
  #else
    vec3 root = vec3(0.0);
  #endif
  float ph = root.x * 0.37 + root.z * 0.23;
  transformed.x += sin(t * 1.3 + ph + position.y * 2.0) * k + sin(t * 4.1 + position.z * 9.0) * k * 0.35;
  transformed.z += cos(t * 1.1 + ph * 1.3 + position.x * 2.0) * k;
  #ifdef USE_INSTANCING
  {
    // Bends with the wind; gusts run down the street from tree to tree.
    float gust = 0.7 + 0.3 * sin(t * 0.9 - dot(root.xz, uWind.xy) / max(uWind.z, 1.0) * 0.07);
    vec3 lean = vec3(uWind.x, 0.0, uWind.y) * 0.014 * gust * length(instanceMatrix[1].xyz) * clamp(transformed.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 a = instanceMatrix[0].xyz, b = instanceMatrix[2].xyz;
    transformed.x += dot(a, lean) / dot(a, a);
    transformed.z += dot(b, lean) / dot(b, b);
  }
  #endif
}`;

export const materials = {
  facade: patch(std({ vertexColors: true, side: THREE.DoubleSide }), {
    key: 'facade', wet: 0.35, surfaces: ['plaster', 'brick'],
    vertexHead: `attribute vec4 aWall; attribute float aSeed;
      flat varying vec2 vKind; varying float vU; flat varying float vLen; flat varying float vSeed; varying float vY; flat varying vec3 vN;`,
    vertex: 'vU = aWall.x; vLen = aWall.y; vKind = aWall.zw; vSeed = aSeed; vY = position.y; vN = normal;',
    head: FACADE, body: FACADE_BODY,
  }),
  /** Painted, metallic or luminous parts, described vertex by vertex: roof, kerb, furniture, vehicles. */
  solid: patch(std({ vertexColors: true }), {
    key: 'solid', wet: 0.8, surfaces: ['plaster'], ...SURF_VERTEX, head: 'varying vec3 vSurf;',
    body: `{
      pRough = vSurf.x; pMetal = vSurf.y;
      vec4 s = texture2D(c_plaster, vWorld.xz / 5.3 + vWorld.y * 0.11), m = texture2D(c_plaster, vWorld.zx / 31.0);
      diffuseColor.rgb *= mix(1.0, s.r * s.r * m.g * 1.35, smoothstep(0.55, 0.8, pRough));
      pGlow = uEmit[int(vSurf.z + 0.5)];
    }`,
  }),
  /** Posters, murals and flags, on the picture of art.ts. aSurf: roughness, flapping, light at night. */
  art: patch(std({ vertexColors: true }), {
    key: 'art', wet: 0.5, vertexHead: SURF_VERTEX.vertexHead, head: 'varying vec3 vSurf;',
    vertex: `vSurf = aSurf;
      transformed += normal * aSurf.y * (0.06 + uWind.z * 0.02) * sin(uWind.w * 5.0 - abs(aSurf.y) * 5.0 + modelMatrix[3].x);`,
    body: 'pRough = vSurf.x; pGlow = diffuseColor.rgb * uNight * vSurf.z;',
  }),
  /** The same pictures on things that turn or swing. A negative light blinks. */
  moving: patch(std({ vertexColors: true, side: THREE.DoubleSide }), {
    key: 'moving', wet: 0.5, head: 'varying vec3 vSurf;',
    vertexHead: `${SURF_VERTEX.vertexHead} attribute vec3 aPivot; attribute vec4 aAxis; attribute vec4 aMove;`,
    vertex: `vSurf = aSurf;
      transformed += normal * aSurf.y * (0.06 + uWind.z * 0.02) * sin(uWind.w * 5.0 - abs(aSurf.y) * 5.0 + aMove.z);
      if (aMove.y != 0.0) {
        float turn = aMove.x == 0.0 ? mod(aMove.y * uTime, 6.2831853)
          : aMove.x * mix(1.0, 0.2 + uWind.z * 0.12, aMove.w) * sin(aMove.y * mix(uTime, uWind.w, aMove.w) + aMove.z);
        float c = cos(turn), s = sin(turn); vec3 k = aAxis.xyz, v = transformed - aPivot;
        transformed = aPivot + v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
        objectNormal = objectNormal * c + cross(k, objectNormal) * s + k * dot(k, objectNormal) * (1.0 - c);
        #ifndef FLAT_SHADED
          vNormal = normalize(normalMatrix * objectNormal);
        #endif
        transformed.y += aAxis.w * sin(uTime * 1.7 + aAxis.w * 2400.0);
      }`,
    body: 'pRough = vSurf.x; pGlow = diffuseColor.rgb * (vSurf.z < 0.0 ? -vSurf.z * (0.15 + uNight) * step(0.5, fract(uTime * 0.9)) : uNight * vSurf.z);',
  }),
  /** Same, without weathering and with two visible faces. */
  vehicle: patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, clearcoat: 1, clearcoatRoughness: 0.05 }), {
    key: 'vehicle', clean: true, ...SURF_VERTEX, head: 'varying vec3 vSurf;',
    body: 'pRough = vSurf.x; pMetal = vSurf.y; pGlow = uEmit[int(vSurf.z + 0.5)];',
    // Varnish on paint and glass only, not on rubber, plastic or cloth
    coat: 'material.clearcoat *= 1.0 - smoothstep(0.4, 0.55, vSurf.x);',
  }),
  /** Windows of vehicles: one sees inside. */
  glass: patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03 }), {
    key: 'glass', clean: true, ...SURF_VERTEX, head: 'varying vec3 vSurf;', body: 'pRough = vSurf.x; pMetal = vSurf.y;',
  }),
  asphalt: patch(std({}), {
    key: 'asphalt', wet: 1, pools: 'road', surfaces: ['asphalt'], head: GROUND,
    body: `{ vec4 c, r; ground(c_asphalt, r_asphalt, ${METRES.asphalt.toFixed(1)}, c, r);
      float big = texture2D(r_asphalt, vWorld.xz / 83.0).b;
      diffuseColor.rgb = c.rgb * (0.8 + 0.5 * big); pRough = c.a; pAO = r.a; pGrain = r.b; pNormal = up(r, 1.3); }`,
  }),
  pavement: patch(std({}), {
    key: 'pavement', wet: 0.9, pools: 'pavement', surfaces: ['pavement', 'plaster'], head: GROUND,
    body: `{ vec2 uv = vWorld.xz / ${METRES.pavement.toFixed(1)};
      // Every owner lays their own pavement: the tint changes from house to house.
      vec2 lot = floor(vWorld.xz / vec2(8.7, 9.3)); float id = h1(lot), turn = h1(lot + 9.0);
      vec4 c = texture2D(c_pavement, uv), r = texture2D(r_pavement, uv);
      vec3 tint = id < 0.3 ? vec3(0.95, 0.9, 0.78) : id < 0.55 ? vec3(0.78, 0.8, 0.82) : id < 0.8 ? vec3(1.05, 0.98, 0.86) : id < 0.9 ? vec3(0.9, 0.66, 0.54) : vec3(0.62);
      float big = texture2D(r_plaster, vWorld.xz / 27.0).b;
      diffuseColor.rgb = c.rgb * c.rgb * tint * (0.7 + 0.5 * big) * (0.93 + 0.14 * turn);
      pRough = c.a; pAO = r.a; pGrain = r.b; pNormal = up(r, 1.2); }`,
  }),
  grass: patch(std({}), {
    key: 'grass', wet: 0.5, surfaces: ['grass'], head: GROUND,
    body: `{ vec4 c, r; ground(c_grass, r_grass, ${METRES.grass.toFixed(1)}, c, r);
      diffuseColor.rgb = c.rgb * (0.75 + 0.6 * texture2D(r_grass, vWorld.xz / 47.0).b); pRough = 0.95; pAO = r.a; pNormal = up(r, 1.0); }`,
  }),
  /** Gravel paths, sports grounds, ballast: tinted by vertex. */
  cover: patch(std({ vertexColors: true }), {
    key: 'cover', wet: 0.9, surfaces: ['asphalt'], head: GROUND,
    body: '{ vec4 c, r; ground(c_asphalt, r_asphalt, 2.6, c, r); diffuseColor.rgb *= c.rgb * 7.5; pRough = 0.95; pAO = r.a; pNormal = up(r, 1.6); }',
  }),
  paint: patch(std({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, transparent: true }), {
    key: 'paint', wet: 0.7, pools: 'road', over: true, surfaces: ['asphalt'],
    body: `{ vec4 r = texture2D(r_asphalt, vWorld.xz / 5.0); float worn = texture2D(r_asphalt, vWorld.xz / 19.0).b;
      diffuseColor.a = clamp(smoothstep(0.12, 0.5, r.b + 0.55 - worn * 0.5) * 0.9 + 0.06, 0.0, 0.92); diffuseColor.rgb *= 0.72; pGrain = r.b; pNormal = vec3(0.0, 1.0, 0.0); }`,
  }),
  trunk: patch(std({ color: 0x7d6c5a }), {
    key: 'trunk', wet: 0.8, surfaces: ['plaster'],
    body: `{ float a = atan(normalize(vNormal).x, normalize(vNormal).z); vec4 s = texture2D(c_plaster, vec2(a * 0.4 + vWorld.x, vWorld.y * 0.22));
      diffuseColor.rgb *= 0.35 + s.r * s.r * 0.9 * smoothstep(0.6, 0.95, texture2D(c_plaster, vec2(vWorld.x + vWorld.z, vWorld.y) * 0.8).g + 0.12); pRough = 0.95; }`,
  }),
  leaves: patch(std({ side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.62 }), {
    key: 'leaves', wet: 0.5, vertex: WIND, vertexHead: 'attribute float aShade; varying float vShade;',
    head: 'varying float vShade;', body: 'diffuseColor.rgb *= vShade; pAO = vShade;',
  }),
  grassBlades: patch(std({ side: THREE.DoubleSide, alphaTest: 0.35, roughness: 0.8 }), {
    key: 'blades', vertex: WIND.replace('0.02', '0.12'),
  }),
  /** Birds and dogs: see life.ts. aLimb: part (1 wing, 2 leg, 3 tail, 4 head), side, and where it turns, x and y. aLive: phase, effort, 1 in flight. */
  animals: patch(std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }), {
    key: 'animals', clean: true,
    vertexHead: `attribute vec4 aLimb; attribute vec3 aLive; mat2 roll(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }`,
    vertex: `{
      vec2 root = aLimb.zw;
      if (aLimb.x > 3.5) { transformed.x += 0.018 * sin(aLive.x * 2.0) * aLive.y; transformed.xy = roll(-1.25 * max(0.0, -aLive.z)) * (transformed.xy - root) + root; }
      else if (aLimb.x > 2.5) transformed.z += (root.x - transformed.x) * 0.8 * sin(uTime * 11.0 + aLive.x * 0.3) * (0.25 + 0.5 * aLive.y);
      else if (aLimb.x > 1.5) transformed.xy = roll(0.62 * aLive.y * sin(aLive.x + aLimb.y * 3.14159)) * (transformed.xy - root) + root;
      else if (aLimb.x > 0.5) {
        // Folded along the body on the ground, beating in the air.
        float out_ = abs(transformed.z), open = max(0.0, aLive.z);
        transformed.z = aLimb.y * mix(0.045, out_, open);
        transformed.y += open * out_ * 1.1 * sin(aLive.x + 0.9 * out_ * 4.0) - (1.0 - open) * 0.01;
        transformed.x -= (1.0 - open) * out_ * 0.35;
      }
    }`,
  }),
  /** Walking people: see people.ts. */
  people: patch(std({ vertexColors: true, roughness: 0.8 }), {
    key: 'people', clean: true,
    vertexHead: `attribute vec4 aJoint; attribute float aPart; attribute vec4 aGait; attribute vec3 aTop; attribute vec3 aBottom; attribute vec3 aSkin; attribute vec3 aHair;
      varying vec3 vTint;
      mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }`,
    vertex: `{
      // aJoint: hip/shoulder height, knee/elbow height, side, limb (1 leg, 2 arm). aGait: phase, stride, down (-1: hailing, -2: telephone, 3: on the back), height (+5 when holding an umbrella).
      // On a bicycle: crank angle, 1 riding … 0 left foot on the ground, 0, 10. Lengths as in body.ts, origin under the saddle.
      bool rides = aGait.w > 9.0, holds = !rides && aGait.w > 5.0; float tall = rides ? aGait.w - 9.0 : holds ? aGait.w - 5.0 : aGait.w;
      float s = sin(aGait.x + (aJoint.z > 0.0 ? 3.14159 : 0.0)), c = cos(aGait.x + (aJoint.z > 0.0 ? 3.14159 : 0.0));
      if (rides) {
        const float HALF = 1.5707963;
        const vec2 hip = vec2(0.0, 0.9);
        mat2 bow = rot2(-0.42);
        if (aJoint.w < 0.5) {
          // The head stays up while the back bends.
          if (transformed.y > 1.5) { transformed.xy = rot2(0.34) * (transformed.xy - vec2(0.0, 1.47)) + vec2(0.0, 1.47); objectNormal.xy = rot2(0.34) * objectNormal.xy; }
          transformed.xy = bow * (transformed.xy - hip) + hip; objectNormal.xy = bow * objectNormal.xy;
        } else {
          // Two bones from the joint to where the foot or the hand has to be.
          bool leg = aJoint.w < 1.5, grounded = leg && aJoint.z < 0.0;
          float turn = aGait.x + (aJoint.z < 0.0 ? 3.14159 : 0.0), free = grounded ? 1.0 - aGait.y : 0.0;
          vec2 root = leg ? hip : bow * (vec2(0.0, aJoint.x) - hip) + hip;
          vec2 goal = leg ? mix(vec2(0.1, 0.3) + 0.165 * vec2(cos(turn), sin(turn)), vec2(0.08, 0.02), free) : vec2(0.56, 0.99);
          float a = aJoint.x - aJoint.y, b = leg ? 0.46 : 0.27, fold = leg ? 1.0 : -1.0;
          vec2 way = goal - root;
          float d = clamp(length(way), abs(a - b) + 0.01, a + b - 0.002);
          float swing = atan(way.y, way.x) + HALF + fold * acos(clamp((a * a + d * d - b * b) / (2.0 * a * d), -1.0, 1.0));
          float bend = -fold * (2.0 * HALF - acos(clamp((a * a + b * b - d * d) / (2.0 * a * b), -1.0, 1.0)));
          if (transformed.y < aJoint.y) { transformed.xy = rot2(bend) * (transformed.xy - vec2(0.0, aJoint.y)) + vec2(0.0, aJoint.y); objectNormal.xy = rot2(bend) * objectNormal.xy; }
          transformed.xy = rot2(swing) * (transformed.xy - vec2(0.0, aJoint.x)) + root; objectNormal.xy = rot2(swing) * objectNormal.xy;
          transformed.z -= free * 0.2 * max(0.0, 0.9 - transformed.y);
        }
      } else if (aJoint.w > 0.5) {
        bool leg = aJoint.w < 1.5;
        float bend = leg ? -max(0.0, c) * 1.0 * aGait.y : 0.25 + 0.35 * aGait.y;
        bool up_ = holds && !leg && aJoint.z < 0.0; if (up_) bend = 2.1;
        bool calls = aGait.z < -1.5 && !leg && (aJoint.z < 0.0) != holds; if (calls) bend = 2.5;
        if (transformed.y < aJoint.y) { transformed.xy = rot2(bend) * (transformed.xy - vec2(0.0, aJoint.y)) + vec2(0.0, aJoint.y); objectNormal.xy = rot2(bend) * objectNormal.xy; }
        bool hails = aGait.z < 0.0 && !leg && (aJoint.z < 0.0) != holds; // with the free hand
        float swing = up_ ? 0.25 : calls ? 1.3 : hails ? 2.45 + 0.12 * sin(uTime * 5.0) : (leg ? 0.62 : -0.5) * s * aGait.y;
        transformed.xy = rot2(swing) * (transformed.xy - vec2(0.0, aJoint.x)) + vec2(0.0, aJoint.x);
      }
      if (!rides) transformed.y += abs(cos(aGait.x)) * 0.035 * aGait.y;
      transformed *= tall;
      float fall = aGait.z > 1.5 ? -1.0 : max(0.0, aGait.z); transformed.xy = rot2(-1.5 * fall) * transformed.xy; transformed.y += 0.14 * abs(fall);
      vTint = aPart < 0.5 ? aTop : aPart < 1.5 ? aBottom : aPart < 2.5 ? aSkin : aPart < 3.5 ? aHair : vec3(0.03);
    }`,
    head: 'varying vec3 vTint;', body: 'diffuseColor.rgb *= vTint;',
  }),
};
materials.leaves.onBeforeCompile = ((prev) => (s, r) => {
  prev.call(materials.leaves, s, r);
  s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = aShade;');
  // Cards are lit as one round crown, whichever face we see.
  s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
})(materials.leaves.onBeforeCompile) as typeof materials.leaves.onBeforeCompile;
