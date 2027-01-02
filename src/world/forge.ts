import * as THREE from 'three';

/**
 * High-definition surfaces, computed on the graphics card at start-up instead of
 * being downloaded. Each one is two tileable textures:
 *   colour: sqrt-encoded albedo, roughness in alpha
 *   relief: normal (x, y), height, occlusion
 */
export interface Surface { colour: THREE.Texture; relief: THREE.Texture }

const NOISE = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uPass; uniform float uTexel;
  float h21(vec2 p) { vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
  vec2 h22(vec2 p) { vec3 a = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
  // Value noise that repeats every n cells.
  float vn(vec2 p, float n) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    vec2 a = mod(i, n), b = mod(i + 1., n);
    return mix(mix(h21(a), h21(vec2(b.x, a.y)), f.x), mix(h21(vec2(a.x, b.y)), h21(b), f.x), f.y);
  }
  float fbm(vec2 uv, float n) {
    float s = 0., a = .5;
    for (int i = 0; i < 6; i++) { s += a * vn(uv * n, n); n *= 2.; a *= .5; }
    return s;
  }
  // Repeating cells: distance to the nearest point, to the border, and an id.
  vec3 cells(vec2 uv, float n) {
    vec2 p = uv * n, i = floor(p), f = fract(p); float d1 = 9., d2 = 9., id = 0.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), c = mod(i + g, n), o = h22(c);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; id = h21(c + 7.); } else if (d < d2) d2 = d;
    }
    return vec3(d1, d2 - d1, id);
  }
`;

const MAIN = /* glsl */ `
  void main() {
    vec3 c; float rough, ao;
    float h = surface(vUv, c, rough, ao);
    if (uPass < .5) { gl_FragColor = vec4(sqrt(clamp(c, 0., 1.)), rough); return; }
    vec3 a; float b, d; float e = uTexel;
    float hx = surface(vUv + vec2(e, 0.), a, b, d) - surface(vUv - vec2(e, 0.), a, b, d);
    float hy = surface(vUv + vec2(0., e), a, b, d) - surface(vUv - vec2(0., e), a, b, d);
    vec3 n = normalize(vec3(-hx, -hy, 2. * e * METRES));
    gl_FragColor = vec4(n.xy * .5 + .5, clamp(h * 20. + .5, 0., 1.), ao);
  }
`;

/** Heights are in metres, so that slopes are right whatever the size of the tile. */
const SURFACES = {
  /** 5 m of worn asphalt: stones, cracks, tar joints, repaired patches. */
  asphalt: [5, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec3 s = cells(uv, 300.), s2 = cells(uv + .37, 130.);
      float big = fbm(uv, 4.), fine = fbm(uv + .2, 32.);
      float stone = smoothstep(.62, .15, s.x);
      vec2 w = uv + (vec2(fbm(uv, 12.), fbm(uv + .5, 12.)) - .5) * .09;
      vec3 k = cells(w, 3.);
      float crack = smoothstep(.007, .001, k.y) * smoothstep(.56, .68, fbm(uv + .7, 5.));
      float tar = smoothstep(.02, .012, abs(k.y - .005)) * step(.72, k.z);
      float patch_ = step(.9, k.z);
      float v = mix(.088, .15, big) + (s.z - .5) * .075 * stone + (fine - .5) * .05;
      v = mix(v, v * .88, patch_);
      c = vec3(v, v * .985, v * .955);
      c += vec3(.05, .046, .04) * step(.93, s2.z) * smoothstep(.4, .1, s2.x);
      c = mix(c, vec3(.018), max(crack * .7, tar * .3));
      rough = mix(.93, .78, big) - tar * .4 - patch_ * .08;
      ao = 1. - crack * .7 - (1. - stone) * .2;
      return stone * .0016 + big * .004 - crack * .007 + tar * .001;
    }`],
  /** 3.2 m of "baldosas vainilla", 20 cm cement tiles with six grooves. */
  pavement: [3.2, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec2 p = uv * 16., i = floor(p), f = fract(p);
      float id = h21(i), turn = step(.5, mod(i.x + i.y, 2.));
      vec2 e = min(f, 1. - f);
      float joint = smoothstep(.018, .04, min(e.x, e.y));
      float g = turn > .5 ? f.x : f.y;
      float bar = smoothstep(.10, .2, abs(fract(g * 6.) - .5) * 1.) * 1.;
      bar = 1. - smoothstep(.36, .44, abs(fract(g * 6.) - .5));
      float fine = fbm(uv, 64.), big = fbm(uv + .3, 5.);
      float chip = smoothstep(.66, .72, fbm(uv + .11, 20.)) * step(.72, h21(i + 3.));
      float worn = smoothstep(.35, .75, big);
      vec3 a = mix(vec3(.46, .415, .335), vec3(.37, .345, .30), id);
      c = a * (.82 + .32 * fine) * mix(.82, 1.04, worn);
      c *= mix(.72, 1., bar);
      c = mix(vec3(.13, .12, .10), c, joint);
      c = mix(c, vec3(.27, .25, .22) * (.7 + .6 * fine), chip);
      // Chewing gum and drips, as everywhere
      vec3 s = cells(uv + .17, 26.); c = mix(c, c * .5, step(.9, s.z) * smoothstep(.16, .1, s.x));
      rough = mix(.95, .8 - .1 * worn, joint);
      ao = mix(.45, 1., joint) * mix(.8, 1., bar);
      return joint * .004 + bar * .0022 * (1. - chip) - chip * .003 + (id - .5) * .002 + fine * .0008;
    }`],
  /** 4 m of painted render: trowel marks, hairline cracks, damp. */
  plaster: [4, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      float big = fbm(uv, 3.), mid = fbm(uv + .4, 14.), fine = fbm(uv, 90.);
      vec2 w = uv + (vec2(fbm(uv, 9.), fbm(uv + .5, 9.)) - .5) * .12;
      vec3 k = cells(w, 4.);
      float crack = smoothstep(.006, .001, k.y) * smoothstep(.55, .66, fbm(uv + .8, 4.));
      float peel = smoothstep(.76, .79, fbm(uv + .13, 7.));
      float v = .9 + (big - .5) * .2 + (mid - .5) * .12 + (fine - .5) * .1;
      c = vec3(v); c = mix(c, vec3(.66, .64, .61) * (.8 + .4 * fine), peel * .5); c *= 1. - crack * .5;
      rough = .9 - .08 * mid; ao = 1. - crack * .5;
      return mid * .004 + fine * .0022 - crack * .002 - peel * .0025;
    }`],
  /** 2 m of brickwork, 25 courses. */
  brick: [2, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec2 p = uv * vec2(8., 26.); p.x += .5 * mod(floor(p.y), 2.);
      vec2 i = vec2(mod(floor(p.x), 8.), floor(p.y)), f = fract(p);
      float id = h21(i), fine = fbm(uv, 80.), big = fbm(uv + .3, 4.);
      vec2 e = min(f, 1. - f) * vec2(.25, .077);
      float m = smoothstep(.003, .007, min(e.x, e.y) + (fine - .5) * .003);
      vec3 b = mix(vec3(.43, .16, .09), vec3(.55, .25, .15), id); b = mix(b, vec3(.25, .11, .08), step(.9, id));
      c = mix(vec3(.5, .47, .42) * (.8 + .3 * fine), b * (.7 + .6 * fine), m) * (.85 + .3 * big);
      rough = mix(.96, .84, m); ao = mix(.6, 1., m);
      return m * .006 + fine * .002 + id * .002 * m;
    }`],
  /** 4 m of lawn with bare earth. */
  grass: [4, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      float big = fbm(uv, 4.), mid = fbm(uv + .3, 24.), fine = vn(uv * vec2(420., 300.), 60.);
      vec3 k = cells(uv, 120.);
      float bare = smoothstep(.6, .72, fbm(uv + .6, 6.));
      vec3 g = mix(vec3(.075, .135, .03), vec3(.17, .235, .06), mid * .6 + k.z * .4) * (.6 + .8 * smoothstep(.7, .0, k.x));
      g = mix(g, vec3(.28, .26, .11), .35 * big);
      c = mix(g, vec3(.23, .165, .105) * (.7 + .6 * mid), bare);
      rough = .96; ao = mix(smoothstep(.9, .2, k.x) * .5 + .5, 1., bare);
      return (1. - k.x) * .02 * (1. - bare) + mid * .01 + fine * .001;
    }`],
  // Inside of vehicles. Their colour is a tint to multiply, and they are small enough at 512 pixels.
  /** 30 cm of grained leather: pebbles, creases, a few pores. */
  leather: [0.3, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec2 w = uv + (vec2(fbm(uv, 16.), fbm(uv + .5, 16.)) - .5) * .02;
      vec3 k = cells(w, 72.), k2 = cells(w + .3, 19.);
      float pebble = smoothstep(.0, .32, k.y), crease = smoothstep(.0, .05, k2.y), big = fbm(uv, 5.);
      c = vec3((.74 + .2 * pebble + .08 * k.z) * mix(.9, 1., crease) * (.9 + .2 * big));
      rough = .62 - .16 * pebble + .1 * big; ao = mix(.6, 1., pebble);
      return pebble * .00032 + crease * .0002 + big * .0008;
    }`, 512],
  /** 16 cm of moulded soft plastic with a fine grain. */
  soft: [0.16, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec3 k = cells(uv, 110.); float grain = smoothstep(.02, .4, k.y), big = fbm(uv, 6.);
      c = vec3(.84 + .1 * grain + .08 * (big - .5)); rough = .74 - .12 * grain; ao = mix(.75, 1., grain);
      return grain * .00016;
    }`, 512],
  /** 10 cm of woven cloth, 2 mm threads, with flecks. */
  fabric: [0.1, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec2 p = uv * 48., i = floor(p), f = fract(p) - .5; float over = mod(i.x + i.y, 2.);
      vec2 q = over > .5 ? f : f.yx;
      float thread = sqrt(max(0., 1. - q.y * q.y * 3.6)) * (.72 + .28 * cos(q.x * 3.14159));
      float twist = .5 + .5 * sin((q.x + q.y * 1.4) * 38.), id = h21(i), id2 = h21(vec2(over > .5 ? i.y : i.x, over * 7. + 3.));
      c = vec3((.5 + .42 * thread) * (.84 + .18 * twist) * (.84 + .28 * id2) * (.9 + .2 * id)); c += .16 * step(.965, id);
      rough = .96; ao = .5 + .5 * thread;
      return thread * .0005 + twist * .00005;
    }`, 512],
  /** 24 cm of needle-felt carpet. */
  carpet: [0.24, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      float a = vn(uv * 128. + fbm(uv, 32.) * 3., 128.), b = fbm(uv + .3, 48.), big = fbm(uv, 4.); vec3 k = cells(uv, 90.);
      float h = a * .4 + b * .4 + smoothstep(.6, .1, k.x) * .4;
      c = vec3((.45 + .6 * h) * (.85 + .3 * big) * (.88 + .24 * k.z)); rough = .98; ao = .5 + .5 * h;
      return h * .0016;
    }`, 512],
  /** 30 cm of brushed metal: fine lines along u. */
  brushed: [0.3, `
    float line(vec2 uv, float n, float s) { float y = uv.y * n, i = floor(y), x = uv.x * 4., j = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
      float a = mix(h21(vec2(mod(j, 4.), mod(i, n) + s)), h21(vec2(mod(j + 1., 4.), mod(i, n) + s)), f), b = mix(h21(vec2(mod(j, 4.), mod(i + 1., n) + s)), h21(vec2(mod(j + 1., 4.), mod(i + 1., n) + s)), f);
      return mix(a, b, fract(y)); }
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      float l = line(uv, 256., 0.) * .5 + line(uv, 128., 9.) * .3 + line(uv, 31., 17.) * .2;
      c = vec3(.78 + .24 * l); rough = .3 + .16 * l; ao = 1.;
      return l * .00004;
    }`, 512],
  /** 10 cm of knitted headlining. */
  knit: [0.1, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec2 p = uv * 64.; p.y += .5 * mod(floor(p.x), 2.); vec2 i = vec2(mod(floor(p.x), 64.), mod(floor(p.y), 64.)), f = fract(p) - .5;
      float loop_ = smoothstep(.55, .1, length(f * vec2(1., .8))), fine = fbm(uv, 64.);
      c = vec3((.78 + .18 * loop_) * (.92 + .16 * fine)); rough = .97; ao = .7 + .3 * loop_;
      return loop_ * .00022;
    }`, 512],
  /** 20 cm of studded rubber flooring. */
  rubber: [0.2, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      vec2 f = fract(uv * 8.) - .5; float d = length(f), stud = smoothstep(.36, .29, d), fine = fbm(uv, 64.), big = fbm(uv + .4, 4.);
      c = vec3((.62 + .2 * stud + .2 * fine) * (.8 + .4 * big)); c = mix(c, vec3(1.2, 1.1, .95), .16 * smoothstep(.55, .7, big + .2 * fine) * (1. - stud));
      rough = .88 - .16 * stud; ao = mix(.65, 1., max(stud, smoothstep(.36, .5, d)));
      return stud * .0011 + fine * .0001;
    }`, 512],
  /** 50 cm of varnished wood veneer: the only one with a colour of its own. */
  wood: [0.5, `
    float surface(vec2 uv, out vec3 c, out float rough, out float ao) {
      uv = fract(uv);
      float warp = fbm(uv, 3.) * 1.6 + .12 * sin(uv.x * 6.2832), ring = .5 + .5 * sin((uv.y * 9. + warp) * 6.2832);
      vec2 p = uv * vec2(24., 384.); float pore = mix(h21(vec2(mod(floor(p.x), 24.), mod(floor(p.y), 384.))), h21(vec2(mod(floor(p.x) + 1., 24.), mod(floor(p.y), 384.))), fract(p.x));
      c = mix(vec3(.2, .075, .025), vec3(.46, .215, .085), ring * .65 + .25 * fbm(uv + .2, 12.)) * (.72 + .34 * pore);
      rough = .2; ao = 1.;
      return pore * .00002;
    }`, 512],
} as const;

export type SurfaceName = keyof typeof SURFACES;

/** Size in metres covered by one repeat of each texture. */
export const METRES = Object.fromEntries(Object.entries(SURFACES).map(([k, v]) => [k, v[0]])) as Record<SurfaceName, number>;

export function forge(renderer: THREE.WebGLRenderer, wanted: number): Record<SurfaceName, Surface> {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const before = renderer.getRenderTarget(), tone = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  const res = {} as Record<SurfaceName, Surface>;
  for (const [name, [metres, code, fixed]] of Object.entries(SURFACES) as [string, readonly [number, string, number?]][]) {
    const size = fixed ?? wanted;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPass: { value: 0 }, uTexel: { value: 1 / size } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: NOISE + `const float METRES = ${metres.toFixed(2)};` + code + MAIN,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    quad.material = mat;
    const out = [0, 1].map((pass) => {
      const rt = new THREE.WebGLRenderTarget(size, size, {
        wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, depthBuffer: false,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
        anisotropy: Math.min(12, renderer.capabilities.getMaxAnisotropy()),
      });
      mat.uniforms.uPass.value = pass;
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      return rt.texture;
    });
    res[name as SurfaceName] = { colour: out[0], relief: out[1] };
    mat.dispose();
  }
  renderer.setRenderTarget(before);
  renderer.toneMapping = tone;
  quad.geometry.dispose();
  return res;
}
