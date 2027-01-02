import { along, progress, type Edge, type StreetGraph } from '../vehicles/graph';
import { type Goal, Guide } from '../vehicles/guide';

interface At { x: number; z: number; heading: number }

/** The way to a place the player picked on the plan: by the streets a vehicle may take, or the shortest on foot. */
export class Gps {
  goal: (Goal & { name: string }) | null = null;
  /** Line to follow, x z x z…, and what is left of it in metres; no line when no way is known. */
  way: number[] = [];
  left = 0;
  private road: Guide;
  private look = 0;
  /** On foot: metres from each crossing to the goal, and the street to take there. */
  private far: number[] = [];
  private via: (Edge | null)[] = [];

  constructor(private graph: StreetGraph) { this.road = new Guide(graph); }

  /** False when no street is close enough. */
  set(x: number, z: number, name: string): boolean {
    const there = this.graph.closest(x, z);
    if (!there) return false;
    const p = along(there.edge.pts, there.s, 0);
    this.clear();
    this.goal = { x: p.x, z: p.z, ...there, name };
    this.spread(this.goal);
    return true;
  }

  clear(): void {
    this.goal = null;
    this.way = [];
    this.left = this.look = 0;
    this.road.clear();
  }

  /** True when the player has just got there; the goal is then forgotten. */
  update(dt: number, at: At, driving: boolean): boolean {
    const g = this.goal;
    if (!g) return false;
    if (Math.hypot(at.x - g.x, at.z - g.z) < Math.max(driving ? 16 : 8, g.edge.road.width / 2 + 4)) { this.clear(); return true; }
    if ((this.look -= dt) > 0) return false;
    this.look = 0.3;
    if (driving && this.road.lead(at, g)) { this.way = this.road.way; this.left = this.road.left; }
    else if (driving || !this.walk(at, g)) { this.way = []; this.left = Math.hypot(at.x - g.x, at.z - g.z); }
    return false;
  }

  /** Shortest distances from the goal to every crossing. People on foot walk along any street, both ways. */
  private spread(g: Goal): void {
    const { nodes } = this.graph, open = new Set<number>([g.edge.from, g.edge.to]);
    this.far = nodes.map(() => Infinity);
    this.via = nodes.map(() => null);
    this.far[g.edge.to] = g.edge.length - g.s;
    this.far[g.edge.from] = g.s;
    while (open.size) {
      let n = -1;
      for (const k of open) if (n < 0 || this.far[k] < this.far[n]) n = k;
      open.delete(n);
      for (const e of nodes[n].out) {
        const d = this.far[n] + e.length;
        if (d < this.far[e.to]) { this.far[e.to] = d; this.via[e.to] = e.twin; open.add(e.to); }
      }
    }
  }

  private walk(at: At, g: Goal): boolean {
    const here = this.graph.closest(at.x, at.z);
    if (!here) return false;
    const { edge } = here, ahead = edge.length - here.s + this.far[edge.to], back = here.s + this.far[edge.from];
    const direct = edge === g.edge ? Math.abs(g.s - here.s) : edge === g.edge.twin ? Math.abs(edge.length - g.s - here.s) : Infinity;
    this.left = Math.min(direct, ahead, back);
    if (!Number.isFinite(this.left)) return false;
    this.way = [at.x, at.z];
    /** The bends of a street between two distances along it, in the order they are met. */
    const bends = (e: Edge, from: number, to: number) => {
      const mid: [number, number, number][] = [];
      for (let i = 2; i < e.pts.length - 2; i += 2) { const s = progress(e.pts, e.pts[i], e.pts[i + 1]); if (s > Math.min(from, to) && s < Math.max(from, to)) mid.push([s, e.pts[i], e.pts[i + 1]]); }
      for (const [, x, z] of from < to ? mid : mid.reverse()) this.way.push(x, z);
    };
    if (direct === this.left) bends(edge, here.s, edge === g.edge ? g.s : edge.length - g.s);
    else {
      const on = ahead <= back;
      bends(edge, here.s, on ? edge.length : 0);
      let n = on ? edge.to : edge.from;
      for (let e = this.via[n]; ; e = this.via[n]) {
        this.way.push(this.graph.nodes[n].x, this.graph.nodes[n].z);
        if (!e) break;
        bends(e, 0, e.length);
        n = e.to;
      }
      if (n === g.edge.from) bends(g.edge, 0, g.s); else bends(g.edge, g.edge.length, g.s);
    }
    this.way.push(g.x, g.z);
    return true;
  }
}
