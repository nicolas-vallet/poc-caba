import { along, type Edge, progress, type StreetGraph } from '../vehicles/graph';

/** One side of a street: the edge is followed from its beginning, `side` is 1 on its right. */
export interface Pavement { edge: Edge; side: 1 | -1 }

/** A place where a street is crossed on foot, from a point at the kerb to the opposite one. `last` is another carriageway of the same avenue, when it has several. */
export interface Crossing { arm: Edge; last: Edge; x0: number; z0: number; x1: number; z1: number; from: Corner; to: Corner }

/** A street corner: between the arm `k` of a crossing and the next one, clockwise. */
export interface Corner { node: number; k: number }

/** Where people walk: the pavements of every street, the corners that join them, and where to cross. */
export class Pavements {
  /** Streets that leave each crossing, clockwise. */
  private arms: Edge[][];
  /** Right-hand sides, as the edge runs, that lie on the carriageway of another street: where two avenues fork or meet. */
  private buried = new Set<Edge>();
  /** Streets that leave each group of crossings. */
  private hubs = new Map<number, Edge[]>();

  constructor(readonly graph: StreetGraph) {
    this.arms = graph.nodes.map((n) => n.out.map((e) => ({ e, a: along(e.pts, Math.min(6, e.length), 0) })).map(({ e, a }) => ({ e, a: Math.atan2(a.z - n.z, a.x - n.x) })).sort((p, q) => p.a - q.a).map((o) => o.e));
    for (const e of graph.edges) { const { hub } = graph.nodes[e.from], l = this.hubs.get(hub); if (l) l.push(e); else this.hubs.set(hub, [e]); }
    const box = (e: Edge) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let i = 0; i < e.pts.length; i += 2) { a = Math.min(a, e.pts[i]); b = Math.max(b, e.pts[i]); c = Math.min(c, e.pts[i + 1]); d = Math.max(d, e.pts[i + 1]); } return { e, a, b, c, d }; };
    const wide = graph.edges.filter((e) => !e.reversed && e.road.width > 4.5).map(box);
    for (const o of graph.edges.map(box)) {
      const { e } = o, near = wide.filter((w) => w.e !== e && w.e !== e.twin && w.a < o.b + 20 && w.b > o.a - 20 && w.c < o.d + 20 && w.d > o.c - 20);
      let n = 0, on = 0;
      for (let s = Math.min(e.gate, e.length / 3) + 2; s < e.length - Math.min(e.twin.gate, e.length / 3) - 1; s += 3, n++) {
        const p = along(e.pts, s, e.road.width / 2 + 1.5);
        if (near.some((w) => { const k = progress(w.e.pts, p.x, p.z), q = along(w.e.pts, k, 0); return k > 0.5 && k < w.e.length - 0.5 && Math.hypot(q.x - p.x, q.z - p.z) < w.e.road.width / 2 - 0.2; })) on++;
      }
      if (on > n * 0.35) this.buried.add(e);
    }
  }

  /** Can people walk there? */
  walkable({ edge, side }: Pavement): boolean {
    return !this.buried.has(side > 0 ? edge : edge.twin);
  }

  /** The corner at the end of a pavement. */
  end({ edge, side }: Pavement): Corner {
    const list = this.arms[edge.to], i = list.indexOf(edge.twin);
    // On the left of the street that arrives is on the right of the same street as it leaves.
    return { node: edge.to, k: side < 0 ? i : (i + list.length - 1) % list.length };
  }

  /** The two pavements that start at a corner. */
  from(c: Corner): [Pavement, Pavement] {
    const list = this.arms[c.node];
    return [{ edge: list[c.k], side: 1 }, { edge: list[(c.k + 1) % list.length], side: -1 }];
  }

  /** The crossings that start at a corner, `shift` metres beyond the middle of the zebra. */
  crossings(c: Corner, shift = 0): Crossing[] {
    const list = this.arms[c.node], n = list.length;
    if (n < 3) return [];
    return ([[c.k, 1, (c.k + n - 1) % n], [(c.k + 1) % n, -1, (c.k + 1) % n]] as const).flatMap(([i, side, to]) => {
      const arm = list[i];
      if (!arm.gate) return [];
      const s = Math.min(arm.length / 2, Math.max(0.5, arm.gate + shift)), p = this.kerb(arm, s, side);
      let last = arm, corner: Corner = { node: c.node, k: to };
      for (let n = 0; n < 4; n++) {
        const next = this.beside(last, -side as 1 | -1);
        if (!next) break;
        last = next;
        const l = this.arms[next.from], k = l.indexOf(next);
        corner = { node: next.from, k: side > 0 ? (k + l.length - 1) % l.length : k };
      }
      const q = this.kerb(last, last === arm ? s : Math.min(last.length / 2, Math.max(0.5, last.gate + shift)), -side as 1 | -1);
      return [{ arm, last, x0: p.x, z0: p.z, x1: q.x, z1: q.z, from: c, to: corner }];
    });
  }

  /** Where to wait beside a street, `s` metres from the crossing or a little further: never on the street that it meets. */
  private kerb(e: Edge, s: number, side: 1 | -1): { x: number; z: number } {
    const others = (this.hubs.get(this.graph.nodes[e.from].hub) ?? []).filter((o) => o !== e && o !== e.twin);
    for (let k = s; ; k += 0.5) {
      const p = along(e.pts, k, (e.road.width / 2 + 0.55) * side);
      if (k > s + 9 || k > e.length / 2) return along(e.pts, s, (e.road.width / 2 + 0.55) * side);
      if (others.every((o) => { const q = along(o.pts, progress(o.pts, p.x, p.z), 0); return Math.hypot(q.x - p.x, q.z - p.z) > o.road.width / 2 + 0.4; })) return p;
    }
  }

  /** The carriageway that runs along this one, on its right (1) or left (-1), from the same crossing. */
  private beside(e: Edge, side: 1 | -1): Edge | null {
    const { nodes } = this.graph, n = nodes[e.from], a = along(e.pts, Math.min(e.gate, e.length), 0);
    let best: Edge | null = null, d = Infinity;
    for (const o of this.hubs.get(n.hub) ?? []) {
      const same = o.road.name.endsWith(e.road.name) || e.road.name.endsWith(o.road.name);
      if (o === e || o.from === e.from || !o.gate || o.inner || !same || !e.road.name || !o.road.name) continue;
      const b = along(o.pts, Math.min(o.gate, o.length), 0), to = (-(b.x - a.x) * Math.sin(a.angle) + (b.z - a.z) * Math.cos(a.angle)) * side;
      if (Math.cos(a.angle - b.angle) > 0.9 && to > 0.5 && to < (e.road.width + o.road.width) / 2 + 2 && to < d) { d = to; best = o; }
    }
    return best;
  }

  /** Where to walk to go round a corner, `out` metres from the kerbs; null when it is hardly a corner. */
  round(c: Corner, out: number): { x: number; z: number } | null {
    const [a, b] = this.from(c), p = along(a.edge.pts, 0, a.edge.road.width / 2 + out), q = along(b.edge.pts, 0, -b.edge.road.width / 2 - out);
    const ax = Math.cos(p.angle), az = Math.sin(p.angle), bx = Math.cos(q.angle), bz = Math.sin(q.angle), cross = ax * bz - az * bx;
    if (cross < 0.35) return null;
    const u = ((q.x - p.x) * bz - (q.z - p.z) * bx) / cross;
    return u > 0 && u < 40 ? { x: p.x + ax * u, z: p.z + az * u } : null;
  }
}
