import * as THREE from 'three';
import { materials } from './materials';

/**
 * One picture shared by all the scenery: posters, murals, lettering. Everything on it is
 * drawn here; brands, shows and paintings are invented.
 */
const SIZE = 2048;
/** Top half: 8 × 4 cells for pictures. Bottom half: 8 × 32 cells for lettering. */
const CW = SIZE / 8, CH = SIZE / 8, LW = SIZE / 8, LH = SIZE / 64;
export type Cell = [u0: number, v0: number, u1: number, v1: number];

const INK = ['#c8102e', '#f2b705', '#0b6e99', '#1f7a4d', '#e8632b', '#5b2a86', '#111418', '#f4ead5'];

interface Sheet { c: CanvasRenderingContext2D; texture: THREE.CanvasTexture; labels: Map<string, Cell>; next: number; fronts: number }
let sheet: Sheet | null = null;

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function lines(c: CanvasRenderingContext2D, text: string[], x: number, y: number, size: number, step: number, width: number): void {
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `800 ${size}px "Helvetica Neue", Arial, sans-serif`;
  text.forEach((t, i) => c.fillText(t, x, y + i * step, width));
}

/** Scroll-work in the manner of the painted signs of Buenos Aires, the "fileteado". */
function filete(c: CanvasRenderingContext2D, w: number, h: number): void {
  const curl = (x: number, y: number, sx: number, sy: number, col: string) => {
    c.strokeStyle = col;
    for (const k of [0, 1]) {
      c.lineWidth = k ? 2.5 : 8;
      if (k) c.strokeStyle = '#fff6d8';
      c.beginPath();
      c.moveTo(x, y);
      c.bezierCurveTo(x + 50 * sx, y, x + 62 * sx, y + 50 * sy, x + 30 * sx, y + 52 * sy);
      c.bezierCurveTo(x + 8 * sx, y + 52 * sy, x + 10 * sx, y + 24 * sy, x + 28 * sx, y + 28 * sy);
      c.stroke();
    }
  };
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    curl(sx > 0 ? 12 : w - 12, sy > 0 ? 12 : h - 12, sx, sy, '#f2b705');
    curl(sx > 0 ? 46 : w - 46, sy > 0 ? 8 : h - 8, sx, sy, '#3aa76d');
  }
}

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;
const poster = (bg: string, fg: string, head: string[], foot: string, shape: Draw): Draw => (c, w, h) => {
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  shape(c, w, h);
  c.fillStyle = fg;
  lines(c, head, w / 2, 34, 30, 32, w - 20);
  lines(c, [foot], w / 2, h - 20, 15, 16, w - 20);
};
const disc = (x: number, y: number, r: number, col: string): Draw => (c) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
const all = (...d: Draw[]): Draw => (c, w, h) => d.forEach((f) => f(c, w, h));

const POSTERS: Draw[] = [
  poster('#1c1a2e', '#f2b705', ['MILONGA', 'DEL BARRIO'], 'Todos los viernes, 22 h', all(disc(128, 150, 62, '#c8102e'), (c) => {
    c.fillStyle = '#0a0a12';
    for (const [x, s] of [[108, 1], [150, -1]]) { c.beginPath(); c.arc(x, 112, 13, 0, 7); c.fill(); c.beginPath(); c.moveTo(x - 15, 126); c.lineTo(x + 15, 126); c.lineTo(x + 22 * s, 226); c.lineTo(x - 20 * s, 226); c.fill(); }
  })),
  poster('#f4ead5', '#5b2a1a', ['FERIA', 'DEL LIBRO'], 'Usados y antiguos', (c) => { for (let i = 0; i < 9; i++) { c.fillStyle = INK[i % 7]; c.fillRect(34 + i * 21, 112 + (i * 13) % 22, 18, 112 - (i * 13) % 22); } }),
  poster('#0b6e99', '#ffffff', ['TEATRO', 'INDEPENDIENTE'], 'Entrada a la gorra', all(disc(92, 150, 42, '#f2b705'), disc(166, 162, 42, '#f4ead5'), (c) => {
    c.strokeStyle = '#111'; c.lineWidth = 6;
    c.beginPath(); c.arc(92, 152, 22, 0.3, 2.8); c.stroke(); c.beginPath(); c.arc(166, 190, 22, 3.5, 5.9); c.stroke();
    c.fillStyle = '#111'; for (const [x, y] of [[78, 138], [106, 138], [152, 150], [180, 150]]) { c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
  })),
  poster('#f2b705', '#111418', ['YERBA', 'LA PORTEÑA'], 'El mate de siempre', (c) => { c.fillStyle = '#7a4a22'; c.beginPath(); c.ellipse(124, 170, 46, 50, 0, 0, 7); c.fill(); c.fillStyle = '#4f7a2c'; c.beginPath(); c.ellipse(124, 126, 34, 10, 0, 0, 7); c.fill(); c.strokeStyle = '#8d9499'; c.lineWidth = 8; c.beginPath(); c.moveTo(128, 128); c.lineTo(182, 92); c.stroke(); }),
  poster('#1f7a4d', '#ffffff', ['ROCK EN', 'EL PATIO'], 'Sábado 21 h', (c) => { c.fillStyle = '#f2b705'; c.beginPath(); c.ellipse(108, 184, 40, 34, 0.6, 0, 7); c.fill(); c.strokeStyle = '#3a2413'; c.lineWidth = 12; c.beginPath(); c.moveTo(120, 170); c.lineTo(206, 98); c.stroke(); c.fillStyle = '#111'; c.beginPath(); c.arc(112, 180, 12, 0, 7); c.fill(); }),
  poster('#e8632b', '#fff8e8', ['HELADOS', 'ARTESANALES'], 'Dulce de leche granizado', all(disc(106, 132, 30, '#c98b4a'), disc(150, 132, 30, '#f7d9e0'), (c) => { c.fillStyle = '#d9a25a'; c.beginPath(); c.moveTo(76, 150); c.lineTo(180, 150); c.lineTo(128, 232); c.fill(); })),
  poster('#ffffff', '#0b3d91', ['BUENOS AIRES', 'LIMPIA'], 'Separá los reciclables', all(disc(128, 160, 56, '#3aa76d'), (c) => { c.strokeStyle = '#fff'; c.lineWidth = 11; c.beginPath(); c.arc(128, 160, 30, 0.4, 5.4); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(138, 128); c.lineTo(168, 142); c.lineTo(140, 160); c.fill(); })),
  poster('#111418', '#f4ead5', ['CINE', 'DE BARRIO'], 'Ciclo de verano', (c, w) => { const g = c.createLinearGradient(0, 100, 0, 230); g.addColorStop(0, '#f2b705'); g.addColorStop(1, '#c8102e'); c.fillStyle = g; c.beginPath(); c.moveTo(w / 2 - 14, 104); c.lineTo(w / 2 + 14, 104); c.lineTo(w - 30, 226); c.lineTo(30, 226); c.fill(); }),
];

/** Large paintings for blind walls. */
const MURALS: Draw[] = [
  // A bandoneón between two scrolls
  (c, w, h) => {
    c.fillStyle = '#14315c'; c.fillRect(0, 0, w, h);
    filete(c, w, h);
    c.fillStyle = '#7a1420';
    for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? '#a81f30' : '#5c0f1a'; c.beginPath(); c.moveTo(74 + i * 9, 92 - Math.sin(i / 3.5) * 16); c.lineTo(84 + i * 9, 92 - Math.sin((i + 1) / 3.5) * 16); c.lineTo(84 + i * 9, 166 + Math.sin(i / 3.5) * 10); c.lineTo(74 + i * 9, 166 + Math.sin(i / 3.5) * 10); c.fill(); }
    c.fillStyle = '#17110d'; c.fillRect(48, 84, 30, 92); c.fillRect(180, 84, 30, 92);
    c.fillStyle = '#f4ead5'; for (let i = 0; i < 12; i++) for (const x of [56, 68, 188, 200]) if (i < 6) { c.beginPath(); c.arc(x, 98 + i * 13, 3.4, 0, 7); c.fill(); }
    c.fillStyle = '#f2b705'; lines(c, ['ALMAGRO'], w / 2, 212, 34, 30, 180);
  },
  // Birds over coloured roofs
  (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f6b26b'); g.addColorStop(1, '#d8577a'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    disc(188, 66, 30, '#fff1c9')(c, w, h);
    for (let i = 0; i < 14; i++) { const x = (i * 37) % w - 10, t = 90 + rand() * 70; c.fillStyle = ['#23406a', '#c8102e', '#f2b705', '#1f7a4d', '#f4ead5', '#5b2a86'][i % 6]; c.fillRect(x, h - t, 44, t); c.fillStyle = '#20242a'; for (let k = 0; k < 4; k++) c.fillRect(x + 8 + (k % 2) * 18, h - t + 12 + (k >> 1) * 26, 9, 14); }
    c.strokeStyle = '#1b1b1f'; c.lineWidth = 4; for (let i = 0; i < 7; i++) { const x = 30 + rand() * 150, y = 24 + rand() * 60; c.beginPath(); c.arc(x - 8, y, 9, 3.5, 6); c.stroke(); c.beginPath(); c.arc(x + 9, y, 9, 3.4, 5.9); c.stroke(); }
  },
  // Abstract
  (c, w, h) => { c.fillStyle = '#f4ead5'; c.fillRect(0, 0, w, h); for (let i = 0; i < 22; i++) { c.fillStyle = INK[i % 7]; c.globalAlpha = 0.88; c.beginPath(); const x = rand() * w, y = rand() * h, r = 20 + rand() * 54; if (i % 3) c.arc(x, y, r, i, i + 3.14); else c.rect(x, y, r, r * 0.7); c.fill(); } c.globalAlpha = 1; },
  // Jacaranda in flower
  (c, w, h) => { c.fillStyle = '#9fd0e0'; c.fillRect(0, 0, w, h); c.fillStyle = '#5c8a45'; c.fillRect(0, h - 34, w, 34); c.strokeStyle = '#4a3528'; c.lineCap = 'round'; for (const [x, y, l] of [[128, 130, 22], [70, 96, 11], [186, 92, 11], [128, 70, 10]]) { c.lineWidth = l; c.beginPath(); c.moveTo(128, h - 30); c.quadraticCurveTo(128, 150, x, y); c.stroke(); } for (let i = 0; i < 230; i++) { const a = rand() * 6.3, r = Math.sqrt(rand()); disc(128 + Math.cos(a) * r * 108, 86 + Math.sin(a) * r * 62, 7 + rand() * 7, ['#8d78c2', '#7460b4', '#a997d8', '#b9a8e6'][i % 4])(c, w, h); } },
];

const words = (bg: string, fg: string, text: string[], size = 60): Draw => (c, w, h) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; lines(c, text, w / 2, h / 2 - ((text.length - 1) * size) / 2, size, size * 1.05, w - 16); };

/** Everything in the picture half, in order. */
const PICTURES: Record<string, Draw[]> = {
  poster: POSTERS,
  mural: MURALS,
  flag: [(c, w, h) => {
    c.fillStyle = '#74acdf'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.fillRect(0, h / 3, w, h / 3);
    c.strokeStyle = '#f6b40e'; c.lineWidth = 4; for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos(a) * 34, h / 2 + Math.sin(a) * 34); c.stroke(); }
    disc(w / 2, h / 2, 17, '#f6b40e')(c, w, h);
  }],
  cross: [(c, w, h) => { c.fillStyle = '#0c130f'; c.fillRect(0, 0, w, h); c.fillStyle = '#19d268'; c.fillRect(w * 0.36, h * 0.08, w * 0.28, h * 0.84); c.fillRect(w * 0.08, h * 0.36, w * 0.84, h * 0.28); }],
  hospital: [(c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = '#1457a8'; c.fillRect(12, 12, w - 24, h - 24); c.fillStyle = '#ffffff'; lines(c, ['H'], w / 2, h / 2 + 8, 200, 0, w); }],
  taxi: [words('#f5c400', '#111111', ['TAXI'], 88)],
  magazines: [(c, w, h) => { c.fillStyle = '#26282b'; c.fillRect(0, 0, w, h); for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) { c.fillStyle = INK[Math.floor(rand() * 8)]; c.fillRect(4 + x * 31.5, 5 + y * 50, 28, 42); c.fillStyle = INK[Math.floor(rand() * 8)]; c.fillRect(7 + x * 31.5, 9 + y * 50, 22, 8); disc(18 + x * 31.5, 32 + y * 50, 9, INK[Math.floor(rand() * 8)])(c, w, h); } }],
  menu: [(c, w, h) => { c.fillStyle = '#1b2420'; c.fillRect(0, 0, w, h); c.fillStyle = '#f4f1e6'; lines(c, ['MENÚ', 'DEL DÍA'], w / 2, 42, 40, 42, w - 20); lines(c, ['Milanesa con puré', 'Ñoquis', 'Empanadas', 'Flan con dulce'], w / 2, 132, 21, 29, w - 24); }],
  graffiti: [(c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#767c7e'; c.fillRect(0, 0, w, h); c.lineCap = 'round'; for (let i = 0; i < 5; i++) { c.strokeStyle = INK[(i * 3) % 7]; c.lineWidth = 9; c.beginPath(); c.moveTo(rand() * w, rand() * h); for (let k = 0; k < 4; k++) c.quadraticCurveTo(rand() * w, rand() * h, rand() * w, rand() * h); c.stroke(); } }],
  plain: [(c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); }],
  /** Four in one: no parking, school, speed limit, back of a sign. */
  signs: [(c, w, h) => {
    c.fillStyle = '#8f979b'; c.fillRect(0, 0, w, h);
    const q = w / 4;
    disc(q, q, q * 0.94, '#c8102e')(c, w, h); disc(q, q, q * 0.72, '#ffffff')(c, w, h); c.fillStyle = '#111'; lines(c, ['E'], q, q + 3, 72, 0, w); c.strokeStyle = '#c8102e'; c.lineWidth = 12; c.beginPath(); c.moveTo(q * 0.42, q * 0.42); c.lineTo(q * 1.58, q * 1.58); c.stroke();
    c.save(); c.translate(3 * q, q); c.rotate(Math.PI / 4); c.fillStyle = '#f2b705'; c.fillRect(-q * 0.68, -q * 0.68, q * 1.36, q * 1.36); c.strokeStyle = '#111'; c.lineWidth = 4; c.strokeRect(-q * 0.6, -q * 0.6, q * 1.2, q * 1.2); c.restore();
    for (const o of [-15, 17]) { disc(3 * q + o, q - 22, 8, '#111')(c, w, h); c.fillRect(3 * q + o - 7, q - 12, 14, 26); c.fillRect(3 * q + o - 8, q + 12, 5, 20); c.fillRect(3 * q + o + 3, q + 12, 5, 20); }
    disc(q, 3 * q, q * 0.94, '#c8102e')(c, w, h); disc(q, 3 * q, q * 0.74, '#ffffff')(c, w, h); c.fillStyle = '#111'; lines(c, ['40'], q, 3 * q + 3, 60, 0, w);
  }],
  /** Estate agents, all of them invented. */
  notices: [(c, w, h) => { const t = h / 4; [['#c8102e', '#fff', 'VENDE', 'Inmobiliaria Medrano'], ['#1d5fa8', '#fff', 'ALQUILA', 'Propiedades Corrientes'], ['#f2b705', '#111', 'VENDE', 'Estudio Castro Barros'], ['#1f7a4d', '#fff', 'ALQUILA', 'Almagro Propiedades']].forEach(([bg, fg, a, b], i) => { c.fillStyle = bg; c.fillRect(0, i * t, w, t); c.fillStyle = fg; lines(c, [a], w / 2, i * t + 26, 40, 0, w - 16); lines(c, [b], w / 2, i * t + 52, 15, 0, w - 16); }); }],
  /** Flags in club colours, without any crest. */
  stripes: [(c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#1d3d8a' : '#b5161b'; c.fillRect((i * w) / 16, 0, w / 16, h / 2); } c.fillStyle = '#123a8a'; c.fillRect(w / 2, 0, w / 2, h / 2); c.fillStyle = '#f2b705'; c.fillRect(w / 2, h / 6, w / 2, h / 6); c.fillStyle = '#eee'; c.fillRect(0, h / 2, w, h / 2); }],
  /** Drinks in a fridge, ice creams on a freezer. */
  snacks: [(c, w, h) => {
    c.fillStyle = '#dfeaf0'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) { c.fillStyle = '#9fb0b8'; c.fillRect(0, 28 + y * 32, w / 2, 3); for (let x = 0; x < 9; x++) { c.fillStyle = INK[(x + y * 3) % 6]; c.fillRect(4 + x * 14, 8 + y * 32, 9, 20); c.fillRect(6 + x * 14, 3 + y * 32, 5, 6); } }
    c.fillStyle = '#1d5fa8'; c.fillRect(w / 2, 0, w / 2, h / 2); c.fillStyle = '#fff'; lines(c, ['HELADOS'], (3 * w) / 4, 26, 25, 0, w / 2 - 12);
    for (let i = 0; i < 4; i++) { c.fillStyle = ['#7a4a22', '#f7d9e0', '#f2b705', '#c8102e'][i]; c.fillRect(w / 2 + 12 + i * 28, 48, 20, 46); c.fillStyle = '#d9b98a'; c.fillRect(w / 2 + 19 + i * 28, 94, 6, 20); }
  }],
  recycle: [(c, w, h) => { c.fillStyle = '#2c8a4b'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; lines(c, ['RECICLABLES'], w / 2, 40, 32, 30, w - 20); c.strokeStyle = '#fff'; c.lineWidth = 17; c.beginPath(); c.arc(w / 2, 150, 50, 0.5, 5.6); c.stroke(); c.beginPath(); c.moveTo(150, 92); c.lineTo(200, 116); c.lineTo(156, 146); c.fill(); }],
};
const FIRST: Record<string, number> = {};
{ let n = 0; for (const [k, l] of Object.entries(PICTURES)) { FIRST[k] = n; n += l.length; } }

function open(): Sheet {
  if (sheet) return sheet;
  const el = document.createElement('canvas');
  el.width = el.height = SIZE;
  const c = el.getContext('2d')!;
  c.fillStyle = '#777';
  c.fillRect(0, 0, SIZE, SIZE);
  let n = 0;
  for (const list of Object.values(PICTURES))
    for (const draw of list) {
      c.save();
      c.translate((n % 8) * CW, Math.floor(n / 8) * CH);
      c.beginPath();
      c.rect(0, 0, CW, CH);
      c.clip();
      draw(c, CW, CH);
      c.restore();
      n++;
    }
  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  materials.art.map = materials.moving.map = texture;
  return (sheet = { c, texture, labels: new Map(), next: 0, fronts: 0 });
}

const cut = (x: number, y: number, w: number, h: number): Cell => [(x + 1.5) / SIZE, 1 - (y + h - 1.5) / SIZE, (x + w - 1.5) / SIZE, 1 - (y + 1.5) / SIZE];

export function picture(name: string, n = 0): Cell {
  open();
  const i = FIRST[name] + (n % PICTURES[name].length);
  return cut((i % 8) * CW, Math.floor(i / 8) * CH, CW, CH);
}

/** Large lettering, eight times as wide as high, for a dozen fronts. */
export function banner(text: string, bg: string, fg: string): Cell {
  const s = open(), key = `banner${bg}${text}`, old = s.labels.get(key);
  if (old) return old;
  const n = s.fronts++ % 12, x = (n % 4) * LW * 2, y = SIZE - (3 - Math.floor(n / 4)) * LH * 2;
  s.c.fillStyle = bg;
  s.c.fillRect(x, y, LW * 2, LH * 2);
  s.c.fillStyle = fg;
  lines(s.c, [text], x + LW, y + LH + 2, 44, 0, LW * 2 - 24);
  s.texture.needsUpdate = true;
  const cell = cut(x, y, LW * 2, LH * 2);
  for (const [k, v] of s.labels) if (v[0] === cell[0] && v[1] === cell[1]) s.labels.delete(k);
  s.labels.set(key, cell);
  return cell;
}

/** Lettering on a plain ground. The sheet holds 208 different ones; the oldest make room. */
export function label(text: string, bg: string, fg: string): Cell {
  const s = open(), key = `${bg}${text}`, old = s.labels.get(key);
  if (old) return old;
  const n = s.next++ % 208, x = (n % 8) * LW, y = SIZE / 2 + Math.floor(n / 8) * LH;
  s.c.fillStyle = bg;
  s.c.fillRect(x, y, LW, LH);
  s.c.fillStyle = fg;
  lines(s.c, [text], x + LW / 2, y + LH / 2 + 1, 22, 0, LW - 14);
  s.texture.needsUpdate = true;
  const cell = cut(x, y, LW, LH);
  for (const [k, v] of s.labels) if (v[0] === cell[0] && v[1] === cell[1]) s.labels.delete(k);
  s.labels.set(key, cell);
  return cell;
}
