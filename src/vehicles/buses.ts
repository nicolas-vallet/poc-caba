import type { Edge, StreetGraph } from './graph';

/** Files: public/map/<area>/buses.json, made by tools/build_map.py from the official timetable. */
export interface BusData {
  routes: [line: string, way: number, sign: string, trips: number, nodes: number[]][];
  stops: [x: number, z: number, angle: number, name: string, routes: number[]][];
}

export interface BusStop { x: number; z: number; /** Direction of the traffic. */ angle: number; name: string; routes: BusRoute[]; lines: string[] }

/** A stop on the way of a bus: on which street of its route, and how far along it. */
export interface Call { leg: number; s: number; stop: BusStop }

export interface BusRoute { line: string; sign: string; trips: number; edges: Edge[]; calls: Call[] }

const title = (s: string) => s.toLowerCase().replace(/(^|[\s.(-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** "Ramal J - Bº Rayo de Sol x Alberdi" or "2 - Lynch - IDA": only the destination is shown. */
const headsign = (s: string) => {
  const to = s.replace(/\s+-\s+(ida|vuelta)$/i, '').replace(/^(ramal\s+)?\w{1,2}\s+-\s+/i, '').replace(/^a\s+/, '').replace(/\s+(x|por|\()\s.*$/i, '').replace(/^x\s/, 'Por ');
  return to[0].toUpperCase() + to.slice(1);
};

/** The real lines that cross the area, laid on the street graph. */
export class BusNetwork {
  readonly routes: BusRoute[];
  readonly stops: BusStop[];

  constructor(data: BusData, graph: StreetGraph) {
    this.routes = data.routes.map(([line, , sign, trips, nodes]) => {
      const edges: Edge[] = [];
      for (let i = 2; i < nodes.length; i += 2) {
        const from = graph.at(nodes[i - 2], nodes[i - 1]), to = graph.at(nodes[i], nodes[i + 1]);
        const e = from === undefined ? undefined : graph.nodes[from].out.find((o) => o.to === to && (o.drivable || o.busway));
        if (!e) { edges.length = 0; break; }
        edges.push(e);
      }
      return { line, sign: headsign(sign), trips, edges, calls: [] };
    });
    this.stops = data.stops.map(([x, z, deg, name, routes]) => {
      const stop: BusStop = { x, z, angle: (deg * Math.PI) / 180, name: title(name.replace('?', 'ñ')), routes: [], lines: [] };
      for (const k of routes) {
        const r = this.routes[k];
        let best: Call | null = null, d = 20;
        r.edges.forEach((e, leg) => {
          const p = project(e, x, z);
          // On the right-hand side of the street only.
          if (p.side > 0 && p.d < d) { d = p.d; best = { leg, s: p.s, stop }; }
        });
        if (!best) continue;
        r.calls.push(best);
        stop.routes.push(r);
      }
      // "12 MEDRANO AV." in the timetable: written like on the map, "Avenida Medrano 12".
      const n = /^\d+/.exec(name)?.[0], road = stop.routes[0]?.calls[stop.routes[0].calls.length - 1];
      const street = road && stop.routes[0].edges[road.leg].road.name;
      if (n && street) stop.name = `${street} ${n}`;
      stop.lines = [...new Set(stop.routes.map((r) => r.line))].sort((a, b) => +a - +b);
      return stop;
    });
    for (const r of this.routes) r.calls.sort((a, b) => a.leg - b.leg || a.s - b.s);
  }

  nearest(x: number, z: number, within: number): BusStop | null {
    let best: BusStop | null = null, d = within;
    for (const s of this.stops) {
      const e = Math.hypot(s.x - x, s.z - z);
      if (e < d) { d = e; best = s; }
    }
    return best;
  }
}

function project(e: Edge, x: number, z: number): { s: number; d: number; side: number } {
  let res = { s: 0, d: Infinity, side: 0 }, at = 0;
  for (let i = 2; i < e.pts.length; i += 2) {
    const ux = e.pts[i] - e.pts[i - 2], uz = e.pts[i + 1] - e.pts[i - 1], l = Math.hypot(ux, uz) || 1;
    const dx = x - e.pts[i - 2], dz = z - e.pts[i - 1], t = Math.min(1, Math.max(0, (dx * ux + dz * uz) / (l * l)));
    const d = Math.hypot(dx - ux * t, dz - uz * t);
    if (d < res.d) res = { s: at + t * l, d, side: dz * ux - dx * uz };
    at += l;
  }
  return res;
}
