/** World frame: metres, x to the east, z to the south (north is -z), y up. */

/** Flat ring [x0, z0, x1, z1, …] in centimetres from the tile's north-west corner. */
export type Ring = number[];
/** Outer ring, then holes. */
export type Poly = Ring[];

export interface BuildingData {
  p: Poly;
  /** Height in metres. */
  h: number;
  /** Storeys. */
  n: number;
  /** One digit per outer wall: 2 = street front, 1 = open side, 0 = blind party wall. */
  e: string;
  /** Random number 0–999 that fixes its colour and style. */
  c: number;
  /** 1 when the height is an estimate and not a source value. */
  est?: 1;
  /** 1 when the building is invented, in a block the sources leave empty. */
  syn?: 1;
  name?: string;
  /** 1 when it belongs to a hospital. */
  k?: 1;
}

export type FurnitureKind = 'bus' | 'stop' | 'light' | 'bench' | 'bin' | 'ecobici' | 'lamp';

export interface TileData {
  b?: BuildingData[];
  /** Carriageway. */
  r?: Poly[];
  /** Everything that is not carriageway. */
  g?: Poly[];
  /** Ground cover: park, pitch, play, rail, path, water. */
  l?: Record<string, Poly[]>;
  /** Trees of the city census: x, z, height in dm, kind of crown (see world/trees.ts). */
  t?: [number, number, number, number][];
  /** Zebra crossings: x, z, street angle in degrees, street width in cm. */
  x?: [number, number, number, number][];
  /** Shop signs: x, z, wall angle, width in cm, text. */
  s?: [number, number, number, number, string][];
  /** Street furniture: x, z, angle, kind, name. */
  f?: [number, number, number, FurnitureKind, string?][];
  /** Rails. */
  m?: Ring[];
  /** Street name plates: x, z, name, angle, name, angle. */
  c?: [number, number, string, number, string, number][];
  /** Scenery: x, z, angle, kind (see world/decor.ts), details, 1 if invented. */
  d?: [number, number, number, string, (string | number)?, 1?][];
  /** Railings of the squares. */
  v?: Ring[];
}

/** class, name, width, one-way (1 along, -1 against, 0 both), line in metres, then 1 if it has a two-way protected cycle lane, 2 if its left lane is a one-way cycle lane. */
export type RoadTuple = [string, string, number, -1 | 0 | 1, number[], (1 | 2)?];

/** A hospital or clinic of the area. Name, address and buildings are real, the exact doors are not always. */
export interface HospitalData {
  name: string;
  /** Name on the plan. */
  short: string;
  address: string;
  run: 'city' | 'navy' | 'private';
  /** Emergency ward: 1 known, 2 assumed, 0 none found in the sources. */
  ward: 0 | 1 | 2;
  /** In front of the main door. */
  x: number;
  z: number;
  /** In front of the emergency door. */
  gate?: [number, number];
  /** Kerb painted for ambulances: middle, direction in degrees, places. */
  bay?: [number, number, number, number];
}

/** A station of the fire brigade, which may be outside the zone. */
export interface Station { name: string; address: string; x: number; z: number }

/** A bank or a car workshop. Name and address are real, the exact door is an estimate. */
export interface Service { kind: 'bank' | 'garage'; name: string; address: string; x: number; z: number }

export interface MapIndex {
  name: string;
  release: string;
  tile: number;
  spawn: [number, number];
  origin: [number, number];
  tiles: [number, number][];
  stats: Record<string, number>;
  hood: number[][];
  limit: number[][];
  parks: number[][];
  hospitals: HospitalData[];
}
