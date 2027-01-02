import { collideWalls, gyration, type PushOut, resting, type Solid, stepVehicle, touch, type VehicleState } from './vehicles/physics';
import type { Vehicle } from './vehicles/fleet';
import { SPECS } from './vehicles/specs';
import type { Quality } from './world/picture';

/** Seconds left aside after a change of quality, then measured. */
const WARM = 4, SPAN = 8;

export interface Figures { quality: Quality; frames: number; /** Milliseconds between two pictures: half are quicker, and 99 % are. */ median: number; worst: number; /** Milliseconds of work of the processor for one picture. */ work: number }

/** Value below which a share `q` of the list lies. */
export function quantile(list: number[], q: number): number {
  const l = [...list].sort((a, b) => a - b);
  return l.length ? l[Math.min(l.length - 1, Math.floor(q * l.length))] : 0;
}

/** Measures the game in each quality at the same place, for the player to report. */
export class Benchmark {
  readonly results: Figures[] = [];
  /** Milliseconds per picture that one pursuer with the full physics would cost. */
  pursuer = 0;
  private stage = -1;
  private left = 0;
  private gaps: number[] = [];
  private work: number[] = [];

  constructor(private qualities: Quality[], private apply: (q: Quality) => void) {}

  get done(): boolean { return this.stage >= this.qualities.length; }
  /** Share of the test that is over, 0 … 1. */
  get share(): number { return Math.min(1, Math.max(0, (this.stage + 1 - Math.max(0, this.left) / (WARM + SPAN)) / this.qualities.length)); }

  /** Once per picture: time since the last one, and time spent working on the last one, ms. */
  tick(gap: number, work: number): void {
    if (this.done) return;
    if (this.stage < 0) return this.start(0);
    this.left -= gap / 1000;
    if (this.left < SPAN) { this.gaps.push(gap); this.work.push(work); }
    if (this.left > 0) return;
    this.results.push({ quality: this.qualities[this.stage], frames: this.gaps.length, median: quantile(this.gaps, 0.5), worst: quantile(this.gaps, 0.99), work: quantile(this.work, 0.5) });
    this.start(this.stage + 1);
  }

  private start(stage: number): void {
    this.stage = stage;
    this.left = WARM + SPAN;
    this.gaps = [];
    this.work = [];
    if (!this.done) this.apply(this.qualities[stage]);
  }

  report(about: { machine: string; browser: string; screen: string; pixels: string; date: string }): string {
    const n = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
    return ['GTA CABA, test de fluidité', `Date : ${about.date}`, `Carte graphique : ${about.machine}`, `Navigateur : ${about.browser}`, `Fenêtre : ${about.screen}, ${about.pixels}`, '',
      ...this.results.map((r) => `Qualité ${r.quality} : ${n(1000 / r.median, 0)} images/s (99 % au-dessus de ${n(1000 / r.worst, 0)}), calcul ${n(r.work)} ms par image, ${r.frames} images`),
      `Un poursuivant : ${n(this.pursuer, 3)} ms par image`].join('\n');
  }
}

/**
 * What a vehicle with the player's physics costs at 60 pictures per second: two steps, its walls,
 * and its contacts with the vehicles around. Its driver's thinking is not counted: there is none yet.
 */
export function pursuerCost(x: number, z: number, push: PushOut, around: readonly Vehicle[], now: () => number = () => performance.now(), frames = 240, count = 8): number {
  const spec = SPECS.auto, pack: (VehicleState & Solid)[] = Array.from({ length: count }, (_, i) => ({ ...resting(x + i * 3, z, i), im: 1 / spec.mass, ii: 1 / (spec.mass * gyration(spec)) }));
  const t = now();
  for (let f = 0; f < frames * 2; f++)
    for (const v of pack) {
      stepVehicle(v, spec, { throttle: 0.5, steer: Math.sin(f / 90), handbrake: false }, 1 / 120);
      collideWalls(v, spec, push, () => {});
      for (const o of around) if (Math.abs(o.x - v.x) < 9 && Math.abs(o.z - v.z) < 9) touch({ ...v, spec }, o);
    }
  return (now() - t) / frames / count;
}
