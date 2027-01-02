/** What is printed on the dashboard: dials, symbols, radios, labels. All drawn here, no picture is loaded. */
type C = CanvasRenderingContext2D;
type Draw = (c: C, w: number, h: number) => void;
const FONT = '"Helvetica Neue", Arial, sans-serif';

/** A needle turns clockwise from `from` over `sweep`, rad, 0 pointing right. */
export interface Dial { x: number; y: number; r: number; from: number; sweep: number; max: number; what: 'speed' | 'revs' | 'fuel' | 'heat' | 'air' }
export const FROM = (225 * Math.PI) / 180, SWEEP = (270 * Math.PI) / 180;

interface Scale { max: number; step: number; minor: number; label?: (v: number) => string; red?: number; title?: string; names?: [string, string] }
export const dial = (o: Scale, from = FROM, sweep = SWEEP): Draw => (c, w) => {
  const R = w / 2, at = (v: number, r: number): [number, number] => { const a = from - (v / o.max) * sweep; return [R + Math.cos(a) * r, R - Math.sin(a) * r]; };
  const g = c.createRadialGradient(R, R, R * 0.1, R, R, R);
  g.addColorStop(0, '#15181c'); g.addColorStop(0.82, '#08090b'); g.addColorStop(0.97, '#1b1e22'); g.addColorStop(1, '#050505');
  c.fillStyle = g;
  c.beginPath(); c.arc(R, R, R, 0, 7); c.fill();
  // Fine turned rings in the middle
  c.strokeStyle = 'rgba(255,255,255,.035)';
  for (let r = R * 0.1; r < R * 0.52; r += 2.5) { c.beginPath(); c.arc(R, R, r, 0, 7); c.stroke(); }
  if (o.red !== undefined) { c.strokeStyle = '#d3241c'; c.lineWidth = R * 0.055; c.beginPath(); c.arc(R, R, R * 0.895, -(from - (o.red / o.max) * sweep), -(from - sweep)); c.stroke(); }
  for (let v = 0, i = 0; v <= o.max + 1e-6; v += o.step / o.minor, i++) {
    const big = i % o.minor === 0;
    c.strokeStyle = o.red !== undefined && v >= o.red - 1e-6 ? '#ff5a4a' : '#eef2f5';
    c.lineWidth = big ? R * 0.026 : R * 0.011;
    c.beginPath(); c.moveTo(...at(v, R * 0.93)); c.lineTo(...at(v, big ? R * 0.8 : R * 0.865)); c.stroke();
    if (!big) continue;
    c.fillStyle = '#f4f6f8'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `600 ${R * (o.names ? 0.26 : 0.155)}px ${FONT}`;
    if (!o.names) c.fillText(o.label ? o.label(v) : String(Math.round(v)), ...at(v, R * 0.655));
  }
  if (o.names) { c.fillText(o.names[0], ...at(0, R * 0.55)); c.fillText(o.names[1], ...at(o.max, R * 0.55)); }
  if (o.title) { c.font = `500 ${R * (o.names ? 0.2 : 0.095)}px ${FONT}`; c.fillStyle = '#aab3bb'; c.textAlign = 'center'; c.fillText(o.title, R, R * (o.names ? 1.62 : 1.36)); }
};

/** Tell-tales, drawn in a 20 × 20 square. */
const SIGNS: Record<string, [string, (c: C) => void]> = {
  lamp: ['#4bd06a', (c) => { c.beginPath(); c.arc(8, 10, 5, 1.57, 4.71); c.closePath(); c.stroke(); for (let i = 0; i < 4; i++) { c.moveTo(11, 5.5 + i * 3); c.lineTo(17, 6.5 + i * 3); } c.stroke(); }],
  brake: ['#ff4133', (c) => { c.beginPath(); c.arc(10, 10, 5.5, 0, 7); c.moveTo(4.5, 3); c.arc(10, 10, 8.6, 3.9, 2.4, true); c.stroke(); c.font = 'bold 9px Arial'; c.fillText('P', 7, 13.4); }],
  engine: ['#ffae2b', (c) => { c.beginPath(); for (const [x, y] of [[4, 8], [7, 8], [9, 5.5], [14, 5.5], [14, 8], [17, 8], [17, 14], [14, 14], [12, 16], [7, 16], [4, 13]]) c.lineTo(x, y); c.closePath(); c.moveTo(2, 9); c.lineTo(2, 13); c.stroke(); }],
  belt: ['#ff4133', (c) => { c.beginPath(); c.arc(10, 4.5, 2.4, 0, 7); c.moveTo(5, 17); c.quadraticCurveTo(5, 8.5, 10, 8.5); c.quadraticCurveTo(15, 8.5, 15, 17); c.moveTo(7, 9.5); c.lineTo(14.6, 16); c.stroke(); }],
  oil: ['#ff4133', (c) => { c.beginPath(); for (const [x, y] of [[3, 9], [7, 11], [13, 8], [18, 7], [13, 14], [6, 14], [6, 11]]) c.lineTo(x, y); c.stroke(); }],
  hazard: ['#ff3b2e', (c) => { c.beginPath(); c.moveTo(10, 3); c.lineTo(18, 16.5); c.lineTo(2, 16.5); c.closePath(); c.moveTo(10, 8); c.lineTo(13.6, 14); c.lineTo(6.4, 14); c.closePath(); c.stroke(); }],
  fan: ['#e8ecef', (c) => { for (let i = 0; i < 4; i++) { c.save(); c.translate(10, 10); c.rotate((i * Math.PI) / 2); c.beginPath(); c.ellipse(3.8, -1.2, 3.6, 2, 0.3, 0, 7); c.fill(); c.restore(); } }],
  defrost: ['#e8ecef', (c) => { c.beginPath(); c.moveTo(3, 14); c.quadraticCurveTo(10, 9, 17, 14); c.lineTo(15, 5); c.quadraticCurveTo(10, 2.5, 5, 5); c.closePath(); for (let i = 0; i < 3; i++) { c.moveTo(6.5 + i * 3.5, 18); c.lineTo(6.5 + i * 3.5, 8); } c.stroke(); }],
  lock: ['#e8ecef', (c) => { c.strokeRect(5, 9, 10, 7.5); c.beginPath(); c.arc(10, 9, 3.4, 3.14, 0); c.stroke(); }],
  wiper: ['#e8ecef', (c) => { c.beginPath(); c.arc(10, 17, 11, 3.9, 5.5); c.moveTo(10, 16); c.lineTo(5, 7); c.stroke(); }],
  siren: ['#ffd23b', (c) => { c.strokeRect(4, 14, 12, 2.5); c.beginPath(); c.arc(10, 14, 4.6, 3.14, 0); c.moveTo(10, 7); c.lineTo(10, 3); c.moveTo(4.5, 9); c.lineTo(2, 6.5); c.moveTo(15.5, 9); c.lineTo(18, 6.5); c.stroke(); }],
  door: ['#e8ecef', (c) => { c.strokeRect(4, 3.5, 5.5, 13); c.strokeRect(10.5, 3.5, 5.5, 13); c.beginPath(); c.moveTo(7.8, 10); c.lineTo(5.4, 10); c.moveTo(12.2, 10); c.lineTo(14.6, 10); c.stroke(); }],
  light: ['#e8ecef', (c) => { c.beginPath(); c.arc(10, 8.5, 4.5, 2.4, 0.75); c.lineTo(12.4, 15); c.lineTo(7.6, 15); c.closePath(); c.moveTo(8, 17.3); c.lineTo(12, 17.3); c.stroke(); }],
  note: ['#e8ecef', (c) => { c.beginPath(); c.ellipse(7, 15, 2.8, 2, 0, 0, 7); c.fill(); c.fillRect(8.8, 4, 1.5, 11); c.fillRect(8.8, 4, 6, 2.2); }],
  phone: ['#e8ecef', (c) => { c.lineWidth = 3; c.beginPath(); c.arc(14, 5, 9, 1.7, 3); c.stroke(); }],
  plus: ['#e8ecef', (c) => { c.beginPath(); c.moveTo(10, 5); c.lineTo(10, 15); c.moveTo(5, 10); c.lineTo(15, 10); c.stroke(); }],
  minus: ['#e8ecef', (c) => { c.beginPath(); c.moveTo(5, 10); c.lineTo(15, 10); c.stroke(); }],
  window: ['#e8ecef', (c) => { c.beginPath(); c.moveTo(3, 15); c.lineTo(6, 5); c.lineTo(16, 5); c.lineTo(16, 15); c.closePath(); c.moveTo(10.5, 8); c.lineTo(10.5, 12.6); c.moveTo(8.6, 11); c.lineTo(10.5, 13); c.lineTo(12.4, 11); c.stroke(); }],
  horn: ['#e8ecef', (c) => { c.beginPath(); for (const [x, y] of [[3, 9], [8, 9], [16, 4.5], [16, 15.5], [8, 11.5], [3, 11.5]]) c.lineTo(x, y); c.closePath(); c.stroke(); }],
  air: ['#ff4133', (c) => { c.beginPath(); c.arc(10, 10, 7, 0, 7); c.stroke(); c.font = 'bold 6px Arial'; c.fillText('AIR', 5, 12.2); }],
};
export type Sign = keyof typeof SIGNS;
/** One symbol in the middle of a print, with the colour of a lamp or dull. */
export const sign = (name: Sign, colour?: string, ground: string | null = null): Draw => (c, w, h) => {
  if (ground) { c.fillStyle = ground; c.fillRect(0, 0, w, h); }
  const [own, draw] = SIGNS[name], k = Math.min(w, h) / 20;
  c.translate((w - 20 * k) / 2, (h - 20 * k) / 2);
  c.scale(k, k);
  c.strokeStyle = c.fillStyle = colour ?? own;
  c.lineWidth = 1.35; c.lineJoin = c.lineCap = 'round';
  draw(c);
};

export const text = (s: string, colour = '#e8ecef', size = 0.7, weight = 600, ground: string | null = null): Draw => (c, w, h) => {
  if (ground) { c.fillStyle = ground; c.fillRect(0, 0, w, h); }
  c.fillStyle = colour; c.textAlign = 'center'; c.textBaseline = 'middle';
  const lines = s.split('\n'), t = (h / lines.length) * size;
  c.font = `${weight} ${t}px ${FONT}`;
  lines.forEach((l, i) => c.fillText(l, w / 2, (h * (i + 0.53)) / lines.length, w * 0.96));
};

/** Five gears and reverse. */
export const gears: Draw = (c, w, h) => {
  c.fillStyle = '#0c0d0f'; c.beginPath(); c.arc(w / 2, h / 2, w / 2, 0, 7); c.fill();
  c.strokeStyle = '#e9edf0'; c.lineWidth = w * 0.035; c.lineCap = 'round';
  c.beginPath();
  for (const x of [0.28, 0.5, 0.72]) { c.moveTo(w * x, h * 0.36); c.lineTo(w * x, h * 0.64); }
  c.moveTo(w * 0.28, h / 2); c.lineTo(w * 0.72, h / 2); c.stroke();
  c.fillStyle = '#e9edf0'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 ${w * 0.17}px ${FONT}`;
  [['1', 0.28, 0.24], ['2', 0.28, 0.77], ['3', 0.5, 0.22], ['4', 0.5, 0.79], ['5', 0.72, 0.24], ['R', 0.72, 0.77]].forEach(([s, x, y]) => c.fillText(s as string, w * (x as number), h * (y as number)));
};

/** Holes of a loudspeaker. */
export const grille: Draw = (c, w, h) => {
  const s = w / 26;
  c.fillStyle = '#000';
  for (let y = 0; y * s * 0.87 < h; y++) for (let x = 0; x < 28; x++) {
    const px = (x + (y % 2) / 2) * s, py = y * s * 0.87;
    if (Math.hypot(px / w - 0.5, py / h - 0.5) < 0.48) { c.beginPath(); c.arc(px, py, s * 0.3, 0, 7); c.fill(); }
  }
};

/** Porteño sign painting: scrolls, leaves and a flower around a word. */
export const fileteado = (word: string): Draw => (c, w, h) => {
  const bg = c.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#14285c'); bg.addColorStop(1, '#0a1638');
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  c.strokeStyle = '#e7b93c'; c.lineWidth = h * 0.025; c.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9);
  c.strokeStyle = '#c8321f'; c.lineWidth = h * 0.012; c.strokeRect(h * 0.1, h * 0.1, w - h * 0.2, h * 0.8);
  c.lineCap = 'round';
  const leaf = (x: number, y: number, a: number, l: number, hue: string) => {
    c.save(); c.translate(x, y); c.rotate(a);
    const g = c.createLinearGradient(0, 0, l, 0); g.addColorStop(0, hue); g.addColorStop(1, '#f7f2dc');
    c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(l * 0.45, -l * 0.34, l, 0); c.quadraticCurveTo(l * 0.45, l * 0.12, 0, 0); c.fill();
    c.strokeStyle = 'rgba(10,16,40,.7)'; c.lineWidth = h * 0.008; c.stroke(); c.restore();
  };
  for (const s of [-1, 1]) {
    c.save(); c.translate(w / 2, h / 2); c.scale(s, 1);
    const u = h / 2, x0 = w * 0.235;
    for (const k of [-1, 1]) {
      c.save(); c.scale(1, k);
      for (const [colour, t] of [['#e7b93c', 0.07], ['#fdf0b8', 0.022]] as const) {
        c.strokeStyle = colour; c.lineWidth = h * t;
        c.beginPath(); c.moveTo(x0, 0); c.bezierCurveTo(x0 + u * 0.9, -u * 1.1, x0 + u * 2, -u * 0.9, x0 + u * 1.9, -u * 0.3); c.bezierCurveTo(x0 + u * 1.8, u * 0.05, x0 + u * 1.35, -u * 0.1, x0 + u * 1.5, -u * 0.4); c.stroke();
        c.beginPath(); c.moveTo(x0 + u * 1.9, -u * 0.35); c.bezierCurveTo(x0 + u * 2.6, -u * 0.8, x0 + u * 3.5, -u * 0.5, x0 + u * 4.1, -u * 0.08); c.stroke();
      }
      for (let i = 0; i < 6; i++) leaf(x0 + u * (0.5 + i * 0.6), -u * (0.35 + 0.18 * Math.sin(i * 2.1)), -0.7 + i * 0.16, u * 0.55, ['#1f8f4a', '#c8321f', '#2aa39a'][i % 3]);
      c.restore();
    }
    // A flower with five petals
    for (let i = 0; i < 5; i++) { c.save(); c.translate(x0 + u * 2.55, 0); c.rotate((i * Math.PI * 2) / 5); c.fillStyle = '#d23a2a'; c.beginPath(); c.ellipse(u * 0.2, 0, u * 0.22, u * 0.14, 0, 0, 7); c.fill(); c.fillStyle = '#f3a79a'; c.beginPath(); c.ellipse(u * 0.25, -u * 0.03, u * 0.12, u * 0.05, 0, 0, 7); c.fill(); c.restore(); }
    c.fillStyle = '#f5d65a'; c.beginPath(); c.arc(x0 + u * 2.55, 0, u * 0.1, 0, 7); c.fill();
    c.restore();
  }
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `italic 900 ${h * 0.42}px Georgia, "Times New Roman", serif`;
  c.fillStyle = '#7a1510'; c.fillText(word, w / 2 + h * 0.02, h * 0.54 + h * 0.02, w * 0.44);
  const g = c.createLinearGradient(0, h * 0.3, 0, h * 0.75); g.addColorStop(0, '#fff6c9'); g.addColorStop(0.5, '#efc142'); g.addColorStop(1, '#b97a12');
  c.fillStyle = g; c.fillText(word, w / 2, h * 0.54, w * 0.44);
};
