import { along, type Edge, progress, type StreetGraph } from './graph';
import type { Vehicle } from './fleet';

/** A place on a street: where a way ends. */
export interface Goal { x: number; z: number; edge: Edge; s: number }

/** The way from a vehicle to a place, along streets that allow it. Worked out again when the driver leaves it. */
export class Guide {
  /** Line to follow, x z x z…, and what is left of it in metres. */
  way: number[] = [];
  left = 0;
  private plan: Edge[] = [];

  /** `near`: how far past the goal still counts as being there, m. */
  constructor(private graph: StreetGraph, private near = 16) {}

  clear(): void {
    this.way = [];
    this.plan = [];
    this.left = 0;
  }

  /** False when there is no way. */
  lead(v: Pick<Vehicle, 'x' | 'z' | 'heading'>, t: Goal): boolean {
    const here = this.graph.closest(v.x, v.z, v.heading);
    if (!here) return false;
    const k = this.plan.indexOf(here.edge);
    if (k >= 0 && this.plan[this.plan.length - 1] === t.edge && (k < this.plan.length - 1 || here.s < t.s + this.near)) this.plan = this.plan.slice(k);
    else {
      const plan = this.graph.route(here, t);
      if (!plan) return false;
      this.plan = plan;
    }
    this.way = [v.x, v.z];
    this.left = 0;
    this.plan.forEach((e, i) => {
      const from = i ? 0 : here.s, to = i === this.plan.length - 1 ? t.s : e.length;
      this.left += Math.max(0, to - from);
      const a = along(e.pts, from, 0);
      if (i) this.way.push(a.x, a.z);
      for (let q = 2; q < e.pts.length - 2; q += 2) { const s = progress(e.pts, e.pts[q], e.pts[q + 1]); if (s > from && s < to) this.way.push(e.pts[q], e.pts[q + 1]); }
      if (i === this.plan.length - 1) this.way.push(t.x, t.z);
      else this.way.push(e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]);
    });
    return true;
  }
}
