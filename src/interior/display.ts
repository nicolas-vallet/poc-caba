import * as THREE from 'three';

/** What the screens of a vehicle say. */
export interface Board { mini: HTMLCanvasElement; street: string; clock: string; degrees: string; speed: number; trip: number; /** The taxi meter: a sum, or a word. */ meter: string; alarms: string[] }

const AMBER = '#ffb43a';

/** One picture for everything that changes: map, trip computer, meter and clock of the radio. Regions as in parts.ts. */
export class Display {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  private c: CanvasRenderingContext2D;
  private due = 0;

  constructor() {
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.c = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  update(dt: number, read: () => Board): void {
    if ((this.due -= dt) > 0) return;
    this.due = 0.1;
    const { c } = this, b = read(), font = (size: number, w = 600) => `${w} ${size}px "Helvetica Neue", Arial, sans-serif`;
    const put = (s: string, x: number, y: number, f: string, colour: string, align: CanvasTextAlign = 'left', wide?: number) => { c.font = f; c.fillStyle = colour; c.textAlign = align; c.fillText(s, x, y, wide); };
    c.textBaseline = 'middle';
    // The way ahead is up, and the vehicle sits low in the picture
    c.fillStyle = '#10151b';
    c.fillRect(0, 0, 640, 400);
    const n = b.mini.width, k = 640 / (n * 0.94);
    c.imageSmoothingQuality = 'high';
    c.drawImage(b.mini, n * 0.03, n * 0.17, n * 0.94, 400 / k, 0, 0, 640, 400);
    const fade = c.createLinearGradient(0, 0, 0, 90);
    fade.addColorStop(0, 'rgba(10,14,18,.96)'); fade.addColorStop(0.62, 'rgba(10,14,18,.9)'); fade.addColorStop(1, 'rgba(10,14,18,0)');
    c.fillStyle = fade;
    c.fillRect(0, 0, 640, 90);
    put(b.street, 20, 32, font(31, 700), '#ffffff', 'left', 430);
    put(b.clock, 620, 32, font(31, 700), '#ffffff', 'right');
    c.fillStyle = 'rgba(10,14,18,.88)';
    c.beginPath(); c.roundRect(14, 326, 148, 60, 12); c.fill();
    put(String(Math.round(b.speed)), 92, 358, font(40, 700), '#ffffff', 'right');
    put('km/h', 102, 361, font(21), '#9fb0bd');
    c.fillStyle = 'rgba(10,14,18,.88)';
    c.beginPath(); c.roundRect(516, 326, 110, 60, 12); c.fill();
    put(b.degrees, 571, 358, font(28), '#ffffff', 'center');
    // Trip computer, with what is wrong
    c.fillStyle = '#0b0805'; c.fillRect(640, 0, 384, 128);
    if (b.alarms.length) { put(b.alarms[0], 832, 64, font(44, 700), '#ff5a3c', 'center', 360); } else {
      put(`${b.trip.toFixed(1).replace('.', ',')} km`, 1004, 40, font(52, 700), AMBER, 'right');
      put(b.clock, 660, 96, font(40), AMBER); put(b.degrees, 1004, 96, font(40), AMBER, 'right');
    }
    c.fillStyle = '#120302'; c.fillRect(640, 128, 384, 128);
    put(b.meter, 832, 196, '800 74px "Courier New", monospace', '#ff3a22', 'center', 360);
    c.fillStyle = '#06131c'; c.fillRect(640, 256, 384, 128);
    put(b.clock, 660, 322, font(70, 700), '#7fd6ff'); put('FM', 1004, 292, font(32, 700), '#7fd6ff', 'right'); put(b.degrees, 1004, 346, font(36), '#7fd6ff', 'right');
    this.texture.needsUpdate = true;
  }
}
