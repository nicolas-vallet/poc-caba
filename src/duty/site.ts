import type { Fire, Fires } from '../fire/fires';
import type { Jet } from '../fire/brigade';
import type { People, Walker } from '../player/people';
import type { Ambulances } from '../vehicles/ambulances';
import type { Fleet } from '../vehicles/fleet';
import { Vehicle } from '../vehicles/fleet';
import { along, type Edge, type StreetGraph } from '../vehicles/graph';
import { SPECS, type VehicleKind } from '../vehicles/specs';
import type { Traffic } from '../vehicles/traffic';

export type Role = 'bombero' | 'medico' | 'policia';
/** What each of them drives. */
export const DRIVES: Record<Role, VehicleKind> = { bombero: 'autobomba', medico: 'ambulancia', policia: 'patrullero' };

/** The player, as a job sees them. */
export interface Me { x: number; z: number; heading: number; speed: number; vehicle: Vehicle | null; /** At the wheel. */ driving: boolean; up: boolean; /** The key E is down. */ uses: boolean; /** The key or the button that opens the hose is down. */ sprays: boolean }
export interface Spot { x: number; z: number; angle: number; edge: Edge; s: number }

/** The town in which the jobs take place. */
export interface Site {
  graph: StreetGraph; fleet: Fleet; traffic: Traffic; people: People; fires: Fires; ambulances: Ambulances;
  push: (x: number, z: number, r: number) => [number, number] | null;
  height: (x: number, z: number) => number;
  sight: (ax: number, az: number, bx: number, bz: number) => boolean;
  inside: (x: number, z: number) => boolean;
  ready: (x: number, z: number, r: number) => boolean;
  address: (x: number, z: number) => string;
  /** Where the eyes of the player point, for the hose. */
  aim: () => { x: number; y: number; z: number };
  random: () => number;
}

/** How a call ended. */
export interface Outcome { ok: boolean; pay: number; text: string }

/** One intervention, from the call to its end. */
export interface Job {
  title: string;
  /** What to do now. */
  order: string;
  /** What the key E does here, if anything. */
  act: string | null;
  /** Where to go; `r` when one has to stop there with the vehicle. */
  goal: { x: number; z: number; r?: number } | null;
  /** Something to keep an eye on, 0 … 1. */
  gauge: { label: string; value: number } | null;
  /** Seconds left, when they count. */
  time: number | null;
  /** True when the player has their hands full: no running, no vehicle. */
  busy: boolean;
  jet: Jet | null;
  update(dt: number, me: Me): Outcome | null;
  /** The key E has just been pressed. */
  press(me: Me): void;
  /** A vehicle took a blow, m/s. */
  shock(v: Vehicle, dv: number): void;
  /** Does this fire, or this wounded person, belong to the call? */
  owns(x: number, z: number): boolean;
  cares(w: Walker): boolean;
  /** Every frame, once the player has been drawn. */
  draw(dt: number, me: Me): void;
  /** Leaves the town as it should be. */
  end(): void;
}

export const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Room for a vehicle, or for somebody when `length` is 0? */
export function free(t: Site, p: { x: number; z: number; angle: number }, length = 0): boolean {
  return (length ? [-0.5, 0, 0.5] : [0]).every((k) => {
    const x = p.x + Math.cos(p.angle) * length * k, z = p.z + Math.sin(p.angle) * length * k;
    return !t.push(x, z, length ? 0.9 : 0.4) && [...t.fleet.all].every((v) => Math.abs(v.x - x) > 15 || Math.abs(v.z - z) > 15 || v.distance(x, z) > (length ? 1.4 : 0.6));
  });
}

/** A place along the kerb for a vehicle, as close as possible to a point of a street. */
export function kerb(t: Site, edge: Edge, s: number, kind: VehicleKind): Spot | null {
  const { length, width } = SPECS[kind];
  for (const d of [0, 5, -5, 10, -10, 15, -15, 20, -20, 26, -26, 32, -32]) {
    const at = s + d;
    if (at < edge.gate + length / 2 + 3 || at > edge.length - edge.twin.gate - length / 2 - 3) continue;
    const p = along(edge.pts, at, edge.road.width / 2 - width / 2 - 0.25);
    if (free(t, p, length)) return { ...p, edge, s: at };
  }
  return null;
}

/** Puts a parked vehicle there. */
export function park(t: Site, kind: VehicleKind, paint: number, p: Spot): Vehicle {
  const v = t.fleet.add(new Vehicle(kind, paint, p.x, p.z, p.angle));
  t.fleet.settle(v);
  return v;
}

/** Somewhere to stand on the pavement near a point of a street. */
export function pavement(t: Site, edge: Edge, s: number, side: 1 | -1, out = 1.3): Spot | null {
  // With room around if possible, for somebody who lies down.
  for (const room of [0.85, 0]) for (const d of [0, 2, -2, 4, -4, 7, -7, 11, -11, 16, -16]) {
    if (s + d < 6 || s + d > edge.length - 6) continue;
    const p = along(edge.pts, s + d, side * (edge.road.width / 2 + out));
    if (free(t, p) && !(room && t.push(p.x, p.z, room))) return { ...p, edge, s: s + d };
  }
  return null;
}

export type { Fire };
