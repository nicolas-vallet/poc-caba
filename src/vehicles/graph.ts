import type { Road, RoadNetwork } from '../map/roads';

/** One direction of travel between two crossings. */
export interface Edge {
  road: Road;
  from: number;
  to: number;
  pts: number[];
  length: number;
  /** False where traffic may only come the other way (people still walk there). */
  drivable: boolean;
  /** True when it runs against the order of the road's points. */
  reversed: boolean;
}

export interface Node { x: number; z: number; out: Edge[]; signal: boolean; /** Half width of the widest street. */ half: number }

const key = (x: number, z: number) => `${Math.round(x * 5)},${Math.round(z * 5)}`;

/** Streets cut at every crossing: what traffic and pedestrians move along. */
export class StreetGraph {
  readonly nodes: Node[] = [];
  readonly edges: Edge[] = [];
  private ids = new Map<string, number>();

  constructor(net: RoadNetwork) {
    const roads = net.roads.filter((r) => r.cls !== 'service' && r.length > 3);
    const uses = new Map<string, number>();
    for (const r of roads)
      for (let i = 0; i < r.pts.length; i += 2) {
        const end = i === 0 || i === r.pts.length - 2, k = key(r.pts[i], r.pts[i + 1]);
        uses.set(k, (uses.get(k) ?? 0) + (end ? 2 : 1));
      }
    const ids = this.ids;
    const node = (x: number, z: number): number => {
      const k = key(x, z);
      let id = ids.get(k);
      if (id === undefined) { ids.set(k, (id = this.nodes.length)); this.nodes.push({ x, z, out: [], signal: false, half: 0 }); }
      return id;
    };
    for (const r of roads) {
      let start = 0;
      for (let i = 2; i < r.pts.length; i += 2) {
        if ((uses.get(key(r.pts[i], r.pts[i + 1])) ?? 0) < 2) continue;
        const pts = r.pts.slice(start, i + 2), a = node(pts[0], pts[1]), b = node(r.pts[i], r.pts[i + 1]);
        start = i;
        let length = 0;
        for (let k = 2; k < pts.length; k += 2) length += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
        if (length < 1 || a === b) continue;
        const back: number[] = [];
        for (let k = pts.length - 2; k >= 0; k -= 2) back.push(pts[k], pts[k + 1]);
        for (const e of [
          { road: r, from: a, to: b, pts, length, drivable: r.oneway !== -1, reversed: false },
          { road: r, from: b, to: a, pts: back, length, drivable: r.oneway !== 1, reversed: true },
        ]) {
          this.edges.push(e);
          this.nodes[e.from].out.push(e);
          this.nodes[e.from].half = Math.max(this.nodes[e.from].half, r.width / 2);
        }
      }
    }
  }

  /** The crossing at a point, if there is one. */
  at(x: number, z: number): number | undefined { return this.ids.get(key(x, z)); }

  /** Closest street that traffic may use, going roughly towards `heading` when it is given. */
  closest(x: number, z: number, heading?: number): { edge: Edge; s: number } | null {
    let best: { edge: Edge; s: number } | null = null, d = 60;
    for (const edge of this.edges) {
      if (!edge.drivable || edge.length < 12) continue;
      const a = this.nodes[edge.from], b = this.nodes[edge.to];
      if (Math.min(a.x, b.x) - 60 > x || Math.max(a.x, b.x) + 60 < x || Math.min(a.z, b.z) - 60 > z || Math.max(a.z, b.z) + 60 < z) continue;
      const s = progress(edge.pts, x, z), p = along(edge.pts, s, 0);
      const e = Math.hypot(p.x - x, p.z - z) + (heading === undefined ? 0 : (1 - Math.cos(p.angle - heading)) * 8);
      if (e < d) { d = e; best = { edge, s }; }
    }
    return best;
  }

  /** Streets to follow from the end of one to another, by the quickest way that is allowed. */
  path(from: Edge, to: Edge): Edge[] | null {
    const cost = new Map<Edge, number>([[from, 0]]), back = new Map<Edge, Edge>(), done = new Set<Edge>(), open = [from];
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (cost.get(open[i])! < cost.get(open[k])!) k = i;
      const e = open.splice(k, 1)[0];
      if (done.has(e)) continue;
      done.add(e);
      if (e === to && e !== from) break;
      for (const o of this.nodes[e.to].out) {
        if (!o.drivable || o.to === e.from || done.has(o)) continue;
        const c = cost.get(e)! + o.length / (o.road.width > 11 ? 1.5 : 1) + 12;
        if (c < (cost.get(o) ?? Infinity)) { cost.set(o, c); back.set(o, e); open.push(o); }
      }
    }
    if (from === to) return [from];
    if (!back.has(to)) return null;
    const res = [to];
    while (res[0] !== from) res.unshift(back.get(res[0])!);
    return res;
  }

  /** Same from a place to another; once past the goal in its own street, goes round the block. */
  route(here: { edge: Edge; s: number }, there: { edge: Edge; s: number }): Edge[] | null {
    const plan = this.path(here.edge, there.edge);
    if (plan?.length !== 1 || there.s >= here.s + 12) return plan;
    const round = this.nodes[here.edge.to].out.filter((o) => o.drivable && o.to !== here.edge.from).map((o) => this.path(o, here.edge)).filter((o) => o !== null);
    round.sort((a, b) => a.length - b.length);
    return round.length ? [here.edge, ...round[0]] : null;
  }

  /** Mark the crossings next to a mapped traffic light. */
  addSignal(x: number, z: number): void {
    for (const n of this.nodes) if (n.out.length > 2 && Math.hypot(n.x - x, n.z - z) < n.half + 11) n.signal = true;
  }
}

/** Point at distance s along a line, moved `offset` metres to the right of travel. */
export function along(pts: number[], s: number, offset: number): { x: number; z: number; angle: number } {
  let at = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const ux = pts[i] - pts[i - 2], uz = pts[i + 1] - pts[i - 1], l = Math.hypot(ux, uz);
    if (s <= at + l || i === pts.length - 2) {
      const t = l ? (s - at) / l : 0, a = Math.atan2(uz, ux);
      return { x: pts[i - 2] + ux * t - Math.sin(a) * offset, z: pts[i - 1] + uz * t + Math.cos(a) * offset, angle: a };
    }
    at += l;
  }
  return { x: pts[0], z: pts[1], angle: 0 };
}

/** Distance along the line of the point closest to (x, z). */
export function progress(pts: number[], x: number, z: number): number {
  let best = Infinity, res = 0, at = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const ux = pts[i] - pts[i - 2], uz = pts[i + 1] - pts[i - 1], l = Math.hypot(ux, uz) || 1;
    const t = Math.min(1, Math.max(0, ((x - pts[i - 2]) * ux + (z - pts[i - 1]) * uz) / (l * l)));
    const d = Math.hypot(pts[i - 2] + ux * t - x, pts[i - 1] + uz * t - z);
    if (d < best) { best = d; res = at + t * l; }
    at += l;
  }
  return res;
}
