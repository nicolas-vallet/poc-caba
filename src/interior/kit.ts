import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { METRES } from '../world/forge';
import { patch } from '../world/materials';

export type P3 = [number, number, number];
/** What things inside are made of. 'plain' has no texture: chrome, piano black, glass. */
export type Stuff = 'leather' | 'soft' | 'fabric' | 'carpet' | 'brushed' | 'knit' | 'rubber' | 'wood' | 'plain';
/** Change of roughness, metalness. */
export type Finish = [rough: number, metal: number];

const HEAD = { vertexHead: 'attribute vec3 aSurf; attribute vec3 aCloth; varying vec3 vSurf; varying vec3 vCloth;', vertex: 'vSurf = aSurf; vCloth = aCloth;' };
/** The instruments light what is close to them. */
const GLOW = 'vec3 toDash = uDash.xyz - vWorld; pGlow += diffuseColor.rgb * vec3(0.75, 0.86, 1.0) * uDash.w * exp(-dot(toDash, toDash) * 5.0);';
/** By day the floor and the seats send some light back up to the ceiling. */
const BOUNCE = 'pGlow += diffuseColor.rgb * uSkyLow * 0.16 * (1.0 - uNight) * max(0.0, -pNormal.y);';

function cloth(name: Exclude<Stuff, 'plain'>): THREE.Material {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), {
    key: `cabin-${name}`, clean: true, roofed: true, surfaces: [name], ...HEAD, head: 'varying vec3 vSurf; varying vec3 vCloth; uniform vec4 uDash; uniform vec3 uSkyLow;',
    body: `{
      vec2 uv = vCloth.xy / ${METRES[name].toFixed(3)};
      vec4 c = texture2D(c_${name}, uv), r = texture2D(r_${name}, uv);
      diffuseColor.rgb *= c.rgb * c.rgb; pRough = clamp(c.a + vSurf.x, 0.05, 1.0); pMetal = vSurf.y; pAO = r.a * vCloth.z;
      // The slope of the texture, in the frame of the eye: there the numbers stay small, and the relief steady.
      vec3 p0 = dFdx(-vViewPosition), p1 = dFdy(-vViewPosition), n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
      vec2 s0 = dFdx(uv), s1 = dFdy(uv);
      vec3 q1 = cross(p1, n), q0 = cross(n, p0), t = q1 * s0.x + q0 * s1.x, b = q1 * s0.y + q0 * s1.y;
      float l = max(dot(t, t), dot(b, b)), k = l > 0.0 ? inversesqrt(l) : 0.0;
      vec2 d = (r.xy * 2.0 - 1.0) * 1.2;
      pNormal = inverseTransformDirection(normalize(n + (t * d.x + b * d.y) * k), viewMatrix);
      ${GLOW}
      ${BOUNCE}
    }`,
  });
}
const made = new Map<Stuff, THREE.Material>();
const stuff = (s: Stuff): THREE.Material => {
  if (!made.has(s)) made.set(s, s === 'plain' ? patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, clearcoat: 1, clearcoatRoughness: 0.08 }), {
    key: 'cabin-plain', clean: true, roofed: true, ...HEAD, head: 'varying vec3 vSurf; varying vec3 vCloth; uniform vec4 uDash;',
    body: `pRough = vSurf.x; pMetal = vSurf.y; pAO = vCloth.z; pGlow = diffuseColor.rgb * vSurf.z; ${GLOW}`, coat: 'material.clearcoat *= (1.0 - smoothstep(0.3, 0.5, vSurf.x)) * vCloth.z;',
  }) : cloth(s));
  return made.get(s)!;
};

/** Printed things: dials, buttons, screens. aSurf.z: shines this much once the lamps are on, or always when it is negative. */
export const printed = (map: THREE.Texture): THREE.Material => patch(new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), {
  key: 'cabin-print', clean: true, roofed: true, ...HEAD, head: 'varying vec3 vSurf; varying vec3 vCloth; uniform vec4 uDash;',
  body: 'pRough = vSurf.x; pAO = vCloth.z; pGlow = diffuseColor.rgb * (vSurf.z < 0.0 ? -vSurf.z : vSurf.z * step(0.001, uDash.w)); if (vSurf.z < 0.0) diffuseColor.rgb *= 0.15;',
});

/** A picture many small prints share. */
export class Atlas {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  private c: CanvasRenderingContext2D;
  private x = 2;
  private y = 2;
  private row = 0;

  constructor(readonly size = 2048) {
    this.canvas.width = this.canvas.height = size;
    this.c = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** Draws something w × h pixels wide and says where it is: u0, v0, u1, v1. */
  put(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): [number, number, number, number] {
    w = Math.ceil(w); h = Math.ceil(h);
    if (this.x + w + 2 > this.size) { this.x = 2; this.y += this.row + 4; this.row = 0; }
    const { c, x, y, size: n } = this;
    if (y + h > n) console.warn('interior: no room left for prints');
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    draw(c, w, h);
    c.restore();
    this.x += w + 4;
    this.row = Math.max(this.row, h);
    return [(x + 0.5) / n, 1 - (y + h - 0.5) / n, (x + w - 0.5) / n, 1 - (y + 0.5) / n];
  }
}

/** Flat things face +z and have y up. This puts them in front of the driver: +z looks back at them, raised by `tilt`, turned by `turn` towards the right. */
export function face(x: number, y: number, z: number, tilt = 0, turn = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2 + turn)).multiply(new THREE.Matrix4().makeRotationX(-tilt));
}
export const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));

// Shapes ------------------------------------------------------------------------------------------
export const slab = (w: number, h: number, d: number, r = 0.004, x = 0, y = 0, z = 0): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, Math.max(w, h) < 0.03 ? 1 : 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).translate(x, y, z);
export const rod = (a: P3, b: P3, r: number, r2 = r, n = 14, open = false): THREE.BufferGeometry => {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length();
  return new THREE.CylinderGeometry(r2, r, l, n, 1, open).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...a);
};
/** A bent tube through points. */
export const pipe = (pts: P3[], r: number, n = 24, sides = 10, closed = false): THREE.BufferGeometry => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n, r, sides, closed);
/** Turned around its axis, which is z and looks at the driver: radius and height. */
export const turned = (pts: [number, number][], n = 32): THREE.BufferGeometry => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(Math.max(1e-4, r), h)), n).rotateX(Math.PI / 2);
export const ball = (r: P3, x = 0, y = 0, z = 0): THREE.BufferGeometry => new THREE.SphereGeometry(1, 18, 14).scale(...r).translate(x, y, z);
/** A surface through f(u, v), 0 … 1 each way. */
export function sheet(nu: number, nv: number, f: (u: number, v: number) => P3): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) pos.push(...f(i / nu, k / nv));
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) { const a = i * (nv + 1) + k, b = a + nv + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** A puffed cushion: w across z, h up, d deep, centred; the swelling is soft. */
export function pad(d: number, h: number, w: number, power = 4): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 28, 18), p = g.attributes.position, e = 2 / power, q = (v: number) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const x = q(p.getX(i)), y = q(p.getY(i)), z = q(p.getZ(i));
    p.setXYZ(i, (x * d) / 2, (y * h) / 2, (z * w) / 2);
  }
  g.computeVertexNormals();
  return g;
}

/** Collects shapes by what they are made of, and turns them into a few meshes. */
export class Kit {
  private parts = new Map<Stuff, THREE.BufferGeometry[]>();
  private prints: THREE.BufferGeometry[] = [];
  private live: THREE.BufferGeometry[] = [];
  private stack = [new THREE.Matrix4()];

  /** `shade`: how much of the light around gets to a point. */
  constructor(private atlas: Atlas, private shade: (x: number, y: number, z: number) => number = () => 1) {}

  /** Everything added by `fn` is moved by m. */
  at(m: THREE.Matrix4, fn: () => void): void {
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m));
    fn();
    this.stack.pop();
  }

  private dress(g: THREE.BufferGeometry, hex: number, surf: [number, number, number], uv: boolean): THREE.BufferGeometry {
    const r = g.index ? g.toNonIndexed() : g, p = r.attributes.position, n = p.count, c = new THREE.Color(hex);
    const colour = new Float32Array(n * 3), s = new Float32Array(n * 3), t = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < n; i += 3) {
      // Laid flat on the side each triangle faces most.
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); d.fromBufferAttribute(p, i + 2).sub(a); b.cross(d);
      const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z), [u, v] = x >= y && x >= z ? ['Z', 'Y'] as const : y >= z ? ['X', 'Z'] as const : ['X', 'Y'] as const;
      for (let k = i; k < i + 3; k++) { c.toArray(colour, k * 3); s.set(surf, k * 3); if (uv) { t[k * 3] = p[`get${u}`](k); t[k * 3 + 1] = p[`get${v}`](k); } }
    }
    r.applyMatrix4(this.stack[this.stack.length - 1]);
    for (let k = 0; k < n; k++) t[k * 3 + 2] = this.shade(p.getX(k), p.getY(k), p.getZ(k));
    r.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    r.setAttribute('aSurf', new THREE.BufferAttribute(s, 3));
    r.setAttribute('aCloth', new THREE.BufferAttribute(t, 3));
    if (uv) r.deleteAttribute('uv');
    return r;
  }

  add(s: Stuff, g: THREE.BufferGeometry, hex: number, [rough, metal]: Finish = s === 'plain' ? [0.35, 0] : [0, 0], glow = 0): void {
    if (!this.parts.has(s)) this.parts.set(s, []);
    this.parts.get(s)!.push(this.dress(g, hex, [rough, metal, glow], true));
  }

  /** A print of w × h metres in the plane z = 0, drawn at `density` pixels per metre. */
  print(w: number, h: number, x: number, y: number, z: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, glow = 0, density = 2600, rough = 0.5): void {
    const [u0, v0, u1, v1] = this.atlas.put(w * density, h * density, draw), g = new THREE.PlaneGeometry(w, h).translate(x, y, z), uv = g.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
    this.prints.push(this.dress(g, 0xffffff, [rough, 0, glow], false));
  }

  /** The same for a part of the picture that changes all the time: u0, v0, u1, v1. */
  screen(w: number, h: number, x: number, y: number, z: number, [u0, v0, u1, v1]: [number, number, number, number], glow = -1): void {
    const g = new THREE.PlaneGeometry(w, h).translate(x, y, z), uv = g.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
    this.live.push(this.dress(g, 0xffffff, [0.12, 0, glow], false));
  }

  build(live?: THREE.Texture): THREE.Group {
    const o = new THREE.Group();
    const add = (list: THREE.BufferGeometry[], m: THREE.Material) => { const mesh = new THREE.Mesh(mergeGeometries(list), m); mesh.receiveShadow = true; o.add(mesh); return mesh; };
    for (const [s, list] of this.parts) add(list, stuff(s));
    if (this.prints.length) add(this.prints, printed(this.atlas.texture)).userData.own = true;
    if (live && this.live.length) add(this.live, printed(live)).userData.own = true;
    return o;
  }
}

/** Invisible, but still throws its shadow. */
export const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
