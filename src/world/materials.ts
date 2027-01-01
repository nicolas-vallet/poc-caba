import * as THREE from 'three';

/** Shared by every shader that changes at night: 0 by day, 1 at night. */
export const night = { value: 0 };

function canvasTexture(size: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = el.height = size;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function speckle(c: CanvasRenderingContext2D, size: number, n: number, alpha: number): void {
  let s = 7;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() > 0.5 ? `rgba(255,255,255,${alpha * r()})` : `rgba(0,0,0,${alpha * r()})`;
    const d = 1 + r() * 2.5;
    c.fillRect(r() * size, r() * size, d, d);
  }
}

/** Facades drawn in the fragment shader: sharp at any distance, no texture to load. */
function facade(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aWall; attribute float aSeed;
        flat varying vec2 vKind; varying float vU; flat varying float vLen; flat varying float vSeed; varying float vY;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vU = aWall.x; vLen = aWall.y; vKind = aWall.zw; vSeed = aSeed; vY = position.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        flat varying vec2 vKind; varying float vU; flat varying float vLen; flat varying float vSeed; varying float vY;
        float h1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float span(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) - smoothstep(b - w, b + w, v); }
        float rect(vec2 p, vec2 a, vec2 b, vec2 w) { return span(p.x, a.x, b.x, w.x) * span(p.y, a.y, b.y, w.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 glow = vec3(0.0);
        {
          float len = vLen, top = vKind.x, kind = vKind.y, y = vY - 0.15;
          float aa = max(fwidth(vU), fwidth(vY)) * 0.6 + 0.004;
          vec2 w2 = vec2(aa);
          vec3 wall = diffuseColor.rgb;
          float grime = h1(floor(vec2(vU * 0.7, y * 0.35)) + vSeed);
          wall *= 0.96 + 0.05 * grime;
          wall *= mix(0.86, 1.0, smoothstep(0.0, 1.2, y));
          if (kind < 0.5) {
            wall = mix(wall, vec3(0.62, 0.59, 0.55), 0.55);
          } else if (len > 1.6) {
            float cells = max(1.0, floor(len / 3.1));
            float cw = len / cells;
            float cell = floor(vU / cw);
            float u = vU - cell * cw - cw * 0.5;
            vec3 glass = vec3(0.13, 0.17, 0.2);
            vec3 frame = fract(vSeed * 7.0) > 0.5 ? vec3(0.85) : vec3(0.25, 0.2, 0.17);
            float style = fract(vSeed * 13.0);
            if (y < 3.9 && kind > 1.5) {
              float t = h1(vec2(cell, vSeed * 91.0));
              if (t < 0.3) {
                float d = rect(vec2(u, y), vec2(-0.55, 0.0), vec2(0.55, 2.35), w2);
                wall = mix(wall, vec3(0.27, 0.16, 0.1) * (0.85 + 0.25 * step(0.0, u)), d);
              } else if (t < 0.62) {
                float d = rect(vec2(u, y), vec2(-cw * 0.4, 0.0), vec2(cw * 0.4, 2.7), w2);
                float slats = 0.88 + 0.12 * sin(y * 40.0) * clamp(1.0 - aa * 12.0, 0.0, 1.0);
                vec3 metal = t < 0.45 ? vec3(0.5, 0.52, 0.53) : vec3(0.2, 0.29, 0.25);
                wall = mix(wall, metal * slats, d);
              } else {
                float d = rect(vec2(u, y), vec2(-0.65, 0.75), vec2(0.65, 2.5), w2);
                float f = rect(vec2(u, y), vec2(-0.75, 0.65), vec2(0.75, 2.6), w2);
                float bars = smoothstep(0.35, 0.5, abs(fract(u * 7.0) - 0.5)) * clamp(1.0 - aa * 14.0, 0.0, 1.0);
                float lit = step(0.6, h1(vec2(cell, vSeed * 17.0))) * uNight;
                wall = mix(wall, frame, f);
                wall = mix(wall, mix(glass, vec3(0.06), bars), d);
                glow += vec3(1.0, 0.72, 0.38) * d * lit * (1.0 - bars) * 0.8;
              }
            } else if (y > 3.9 && y < top - 0.2) {
              float fl = floor((y - 3.9) / 2.9);
              float v = y - 3.9 - fl * 2.9;
              bool balcony = kind > 1.5 && style > 0.35;
              float hw = min(cw * 0.36, 0.95);
              float low = balcony ? 0.12 : 0.95;
              float f = rect(vec2(u, v), vec2(-hw - 0.08, low - 0.08), vec2(hw + 0.08, 2.33), w2);
              float d = rect(vec2(u, v), vec2(-hw, low), vec2(hw, 2.25), w2);
              float id = h1(vec2(cell + fl * 31.0, vSeed * 53.0));
              float blind = step(2.25 - 1.5 * max(0.0, id - 0.45), v);
              float mull = 1.0 - span(u, -0.03, 0.03, aa);
              vec3 pane = mix(glass * (0.8 + 0.5 * id), vec3(0.72, 0.7, 0.64), blind);
              wall = mix(wall, frame, f);
              wall = mix(wall, mix(frame, pane, mull), d);
              glow += vec3(1.0, 0.75, 0.42) * d * mull * (1.0 - blind) * step(0.62, h1(vec2(id, 3.7))) * uNight * 0.85;
              if (balcony) {
                float slab = span(v, 0.0, 0.14, aa);
                float zone = span(u, -hw - 0.35, hw + 0.35, aa);
                float bar = smoothstep(0.3, 0.45, abs(fract(u * 8.0) - 0.5));
                float rail = span(v, 0.14, 1.02, aa) * mix(0.35, bar, clamp(1.0 - aa * 14.0, 0.0, 1.0));
                rail = max(rail, span(v, 0.98, 1.05, aa));
                wall = mix(wall, style > 0.7 ? vec3(0.1) : vec3(0.8), rail * zone * 0.85);
                wall = mix(wall, diffuseColor.rgb * 0.72, slab);
              }
            }
            if (kind > 1.5) wall = mix(wall, diffuseColor.rgb * 1.12, span(y, top - 0.12, top + 0.18, aa));
          }
          diffuseColor.rgb = wall;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += glow;`);
  };
  return m;
}

export const materials = {
  facade: facade(),
  /** Anything coloured by vertex. */
  solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
  asphalt: new THREE.MeshLambertMaterial({
    map: canvasTexture(512, (c) => {
      c.fillStyle = '#6a6967';
      c.fillRect(0, 0, 512, 512);
      speckle(c, 512, 16000, 0.16);
    }),
  }),
  /** Grooved pavement tiles, the "baldosas" of Buenos Aires. */
  pavement: new THREE.MeshLambertMaterial({
    map: canvasTexture(512, (c) => {
      c.fillStyle = '#b3aa9a';
      c.fillRect(0, 0, 512, 512);
      speckle(c, 512, 9000, 0.1);
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
          c.fillStyle = `rgba(${(i * 5 + j * 3) % 4 > 1 ? '255,250,235' : '60,50,40'},.07)`;
          c.fillRect(i * 64, j * 64, 64, 64);
          c.strokeStyle = 'rgba(70,62,52,.55)';
          c.strokeRect(i * 64, j * 64, 64, 64);
        }
    }),
  }),
  paint: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  cover: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  trunk: new THREE.MeshLambertMaterial({ color: 0x5b4a3b }),
  leaves: new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
  vehicle: new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x333333, side: THREE.DoubleSide }),
};
