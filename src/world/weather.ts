export type WeatherKind = 'beau' | 'nuageux' | 'pluie' | 'orage' | 'pampero' | 'sudestada';

interface Regime {
  label: string;
  /** 0 clear … 1 overcast. */
  cloud: number;
  /** How dark the clouds are, 0 … 1. */
  gloom: number;
  /** 0 dry … 1 downpour. */
  rain: number;
  /** Mean wind and what gusts add to it, m/s. */
  wind: number;
  gust: number;
  /** Where the wind comes from, degrees clockwise from north. */
  from: number;
  /** Difference with the temperature of a fine day, °C. */
  cool: number;
  /** How long it lasts, seconds of play. */
  last: [number, number];
  /** What may follow, with its weight. */
  next: [WeatherKind, number][];
}

/**
 * Weather of a summer in Buenos Aires. The sequences are the real ones (a storm front lets the
 * cold south-west wind, the pampero, in; the sudestada blows from the river with long rains);
 * durations and strengths are invented to suit the game.
 */
export const REGIMES: Record<WeatherKind, Regime> = {
  beau: { label: 'Beau temps', cloud: 0.15, gloom: 0, rain: 0, wind: 3, gust: 1.5, from: 60, cool: 0, last: [130, 240], next: [['nuageux', 1]] },
  nuageux: { label: 'Nuageux', cloud: 0.55, gloom: 0.1, rain: 0, wind: 4.5, gust: 3, from: 30, cool: 1, last: [70, 140], next: [['beau', 3], ['pluie', 3], ['orage', 3], ['sudestada', 1.5]] },
  pluie: { label: 'Pluie', cloud: 0.95, gloom: 0.45, rain: 0.5, wind: 5, gust: 3, from: 80, cool: 4, last: [100, 200], next: [['nuageux', 3], ['orage', 1]] },
  orage: { label: 'Orage', cloud: 1, gloom: 1, rain: 1, wind: 9, gust: 11, from: 350, cool: 6, last: [90, 160], next: [['pampero', 3], ['pluie', 1]] },
  pampero: { label: 'Pampero', cloud: 0.3, gloom: 0.05, rain: 0, wind: 13, gust: 10, from: 225, cool: 9, last: [90, 150], next: [['beau', 1]] },
  sudestada: { label: 'Sudestada', cloud: 0.97, gloom: 0.6, rain: 0.35, wind: 13, gust: 6, from: 135, cool: 8, last: [120, 220], next: [['nuageux', 2], ['pluie', 1]] },
};
export const KINDS = Object.keys(REGIMES) as WeatherKind[];

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const toward = (v: number, to: number, step: number) => v + Math.max(-step, Math.min(step, to - v));

/** What the sky is doing now. Everything moves gradually from one regime to the next. */
export class Weather {
  kind: WeatherKind = 'beau';
  cloud = REGIMES.beau.cloud;
  gloom = 0;
  rain = 0;
  /** Mean wind and gusts, m/s, and its origin in degrees. */
  mean = REGIMES.beau.wind;
  gusts = REGIMES.beau.gust;
  from = REGIMES.beau.from;
  cool = 0;
  /** Wind of the moment, m/s, towards x (east) and z (south). */
  windX = 0;
  windZ = 0;
  /** Film of water on the ground, and puddles, 0 … 1. */
  wet = 0;
  puddles = 0;
  /** Light of the last lightning, 0 … 1, and where it struck, rad. */
  flash = 0;
  bolt = 0;
  private left: number;
  private hurry = 1;
  private clock = 0;
  private strike = 6;
  private again = 0;

  constructor(private random: () => number = Math.random) {
    this.left = 90 + random() * 60;
    this.blow();
  }

  get label(): string { return REGIMES[this.kind].label; }
  /** Wind of the moment, m/s. */
  get wind(): number { return Math.hypot(this.windX, this.windZ); }
  /** Compass point the wind comes from. */
  get origin(): string { return POINTS[Math.round((((this.from % 360) + 360) % 360) / 45) % 8]; }
  /** Share of the grip that tyres keep on this road at a speed in m/s. */
  grip(speed = 0): number {
    return 1 - 0.28 * this.wet - 0.2 * this.puddles * Math.min(1, Math.max(0, (speed - 12) / 16));
  }

  /** January normals of the Observatorio Central (1991-2020): 20.2 °C at dawn, 30.1 °C in the afternoon. */
  temperature(hour: number): number {
    return 25.15 - 4.95 * Math.cos(((hour - 3.5) / 12) * Math.PI) - this.cool;
  }

  /** Changes the regime. Quicker when the player asked for it. */
  set(kind: WeatherKind, asked = false): void {
    const [a, b] = REGIMES[kind].last;
    this.kind = kind;
    this.left = a + (b - a) * this.random();
    this.hurry = asked ? 4 : 1;
    this.strike = 4 + this.random() * 4;
  }

  /** The next one in the list, for the key that changes the weather. */
  cycle(): void { this.set(KINDS[(KINDS.indexOf(this.kind) + 1) % KINDS.length], true); }

  /** Skips the transition: the new regime is settled at once. */
  settle(kind: WeatherKind): void {
    this.set(kind);
    const r = REGIMES[kind];
    Object.assign(this, { cloud: r.cloud, gloom: r.gloom, rain: r.rain, mean: r.wind, gusts: r.gust, from: r.from, cool: r.cool });
    this.wet = r.rain ? 1 : 0;
    this.puddles = Math.min(1, r.rain * 1.4);
    this.blow();
  }

  private draw(): WeatherKind {
    const list = REGIMES[this.kind].next;
    let r = this.random() * list.reduce((s, [, w]) => s + w, 0);
    for (const [k, w] of list) if ((r -= w) <= 0) return k;
    return list[0][0];
  }

  private blow(): void {
    const t = this.clock, n = 0.5 + 0.5 * Math.sin(t * 0.43 + 1.7 * Math.sin(t * 0.19)) * Math.sin(t * 0.71 + 2);
    const v = this.mean + this.gusts * n * n, a = ((this.from + 9 * Math.sin(t * 0.23)) * Math.PI) / 180;
    this.windX = -Math.sin(a) * v;
    this.windZ = Math.cos(a) * v;
  }

  update(dt: number, day = 1): void {
    if (dt <= 0) return;
    this.clock += dt;
    if ((this.left -= dt) <= 0) this.set(this.draw());
    const r = REGIMES[this.kind], k = (dt / 28) * this.hurry;
    this.cloud = toward(this.cloud, this.rain > 0.02 ? Math.max(0.82, r.cloud) : r.cloud, k);
    this.gloom = toward(this.gloom, r.gloom, k);
    // Rain needs a closed sky, and stops before the sky opens.
    this.rain = toward(this.rain, this.cloud > 0.7 ? r.rain : 0, k * 1.6);
    this.mean = toward(this.mean, r.wind, k * 12);
    this.gusts = toward(this.gusts, r.gust, k * 12);
    this.cool = toward(this.cool, r.cool, k * 8);
    const turn = ((((r.from - this.from) % 360) + 540) % 360) - 180;
    this.from += Math.max(-k * 180, Math.min(k * 180, turn));
    this.blow();

    // Sun and wind dry the streets; puddles last longer.
    const dry = (0.4 + day * (1 - this.cloud) + this.wind * 0.06) * (this.rain > 0.02 ? 0 : 1);
    this.wet = Math.min(1, Math.max(0, this.wet + dt * (this.rain / 9 - (dry / 70) * (this.puddles > 0.3 ? 0.4 : 1))));
    this.puddles = Math.min(1, Math.max(0, this.puddles + dt * (this.rain / 45 - dry / 110)));

    // Lightning: at most two flickers, several seconds apart.
    this.flash *= Math.exp(-dt * 7);
    if (this.again > 0 && (this.again -= dt) <= 0) this.flash = Math.max(this.flash, 0.6);
    if (this.kind === 'orage' && this.gloom > 0.7 && (this.strike -= dt) <= 0) {
      this.strike = 7 + this.random() * 13;
      this.flash = 1;
      this.bolt = this.random() * Math.PI * 2;
      this.again = this.random() < 0.5 ? 0.38 : 0;
    }
  }
}
