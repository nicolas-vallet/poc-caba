import type { RoadNetwork } from '../map/roads';
import { along, type Edge, type StreetGraph } from '../vehicles/graph';
import { SPECS, type VehicleKind } from '../vehicles/specs';

/**
 * A mission is a file: who gives it, where, and a list of steps. Places are named by street and
 * corner, never by coordinates, so that a file stays readable and survives a rebuilt map.
 * The player reads Spanish (`es`) with French underneath (`fr`).
 */
export interface Line { who: string; es: string; fr: string }

export interface PlaceSpec {
  street: string;
  /** The crossing from which metres are counted along the street. */
  corner: string;
  metres: number;
  /** Street at the other end, needed when the street runs on both sides of the corner. */
  towards?: string;
  /** On the carriageway along the right-hand kerb (default), or on the pavement behind it. */
  on?: 'kerb' | 'pavement';
}

export interface CastSpec { name: string; at: string; woman?: boolean; /** Colours of top, bottom, skin, hair. */ look: string[] }
export interface VehicleSpecIn { kind: VehicleKind; paint: number; at: string }

/** `save`: after a failure, the mission can start again from this step. */
export type Step = { text: string; save?: boolean } & (
  | { type: 'board'; vehicle: string }
  | { type: 'drive'; vehicle: string; to: string; radius: number; /** Seconds allowed. */ limit?: number; /** Words on the phone when so many metres are left. */ calls?: { left: number; line: Line }[] }
  | { type: 'talk'; with: string; lines: Line[] }
);

export interface Mission {
  id: string;
  title: string;
  summary: string;
  contact: string;
  /** Pesos for a perfect job. */
  pay: number;
  /** The vehicle whose load is fragile. */
  cargo?: string;
  offer: Line[];
  refused: Line;
  places: Record<string, PlaceSpec>;
  cast: Record<string, CastSpec>;
  vehicles: Record<string, VehicleSpecIn>;
  steps: Step[];
}

export interface Spot { x: number; z: number; /** Along the traffic, or towards the street for somebody on the pavement. */ angle: number; edge: Edge; s: number }

/** Finds a place on the map, `shift` metres further along. Throws when the map does not have it. */
export function locate(graph: StreetGraph, p: PlaceSpec, width = 1.8, shift = 0): Spot {
  const found: { edge: Edge; from: boolean }[] = [];
  for (const edge of graph.edges) {
    if (!edge.drivable || edge.road.name !== p.street) continue;
    for (const from of [true, false]) {
      const [here, there] = (from ? [edge.from, edge.to] : [edge.to, edge.from]).map((n) => graph.nodes[n].out.map((o) => o.road.name));
      if (here.includes(p.corner) && (!p.towards || there.includes(p.towards)) && edge.length > p.metres + 8) found.push({ edge, from });
    }
  }
  const where = `${p.street}, ${p.metres} m from ${p.corner}`;
  if (!found.length) throw new Error(`No such place: ${where}`);
  if (found.length > 1 && !p.towards) throw new Error(`Say "towards" which street: ${where}`);
  const { edge, from } = found[0], s = Math.min(edge.length - 5, Math.max(5, (from ? p.metres : edge.length - p.metres) + shift));
  const out = p.on === 'pavement' ? edge.road.width / 2 + 1.1 : edge.road.width / 2 - width / 2 - 0.35;
  const at = along(edge.pts, s, out);
  return { x: at.x, z: at.z, angle: p.on === 'pavement' ? at.angle - Math.PI / 2 : at.angle, edge, s };
}

/** What is wrong with a mission: names that lead nowhere, places that are not on the map or out of reach. */
export function check(m: Mission, graph: StreetGraph, net: RoadNetwork, inside: (x: number, z: number) => boolean): string[] {
  const bad: string[] = [], spots: Record<string, Spot> = {};
  const known = (kind: 'places' | 'cast' | 'vehicles', name: string, by: string) => { if (!(name in m[kind])) bad.push(`${by}: "${name}" is not in ${kind}`); };
  const say = (l: Line, by: string) => { if (l.who !== 'yo') known('cast', l.who, by); if (!l.es.trim() || !l.fr.trim()) bad.push(`${by}: a line lacks one of its languages`); };
  for (const [name, p] of Object.entries(m.places)) {
    try {
      const q = spots[name] = locate(graph, p);
      if (!inside(q.x, q.z)) bad.push(`${name}: outside the playable area`);
      if (!net.address(q.x, q.z).includes(p.street)) bad.push(`${name}: closer to another street`);
    } catch (e) { bad.push(`${name}: ${(e as Error).message}`); }
  }
  known('cast', m.contact, 'contact');
  for (const [name, c] of Object.entries(m.cast)) { if (c.look.length !== 4 || c.look.some((h) => !/^#[0-9a-f]{6}$/.test(h))) bad.push(`${name}: wants four colours`); known('places', c.at, name); if (m.places[c.at] && m.places[c.at].on !== 'pavement') bad.push(`${name}: stands on the carriageway`); }
  for (const [name, v] of Object.entries(m.vehicles)) { known('places', v.at, name); if (!SPECS[v.kind]) bad.push(`${name}: no such vehicle`); }
  if (m.cargo) known('vehicles', m.cargo, 'cargo');
  m.offer.forEach((l) => say(l, 'offer'));
  say(m.refused, 'refused');
  if (!m.steps.length || !m.steps[0].save) bad.push('the first step must be one to start again from');
  m.steps.forEach((s, i) => {
    const by = `step ${i + 1}`;
    if (s.type === 'talk') { known('cast', s.with, by); s.lines.forEach((l) => say(l, by)); return; }
    known('vehicles', s.vehicle, by);
    if (s.type !== 'drive') return;
    known('places', s.to, by);
    s.calls?.forEach((c) => say(c.line, by));
    const from = spots[m.vehicles[s.vehicle]?.at], to = spots[s.to];
    if (from && to && !graph.route(from, to)) bad.push(`${by}: no way by car to "${s.to}"`);
  });
  return bad;
}
