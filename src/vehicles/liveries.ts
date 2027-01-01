/**
 * Colours of the bus lines that cross the map: the two colours each line goes by, as given
 * by its article in the Spanish Wikipedia (read on 2027-01-01). How they are laid out on the
 * body is a generic drawing, not a copy of each company's design.
 */
export interface Livery {
  /** Lower body, upper band and roof, stripe above the windows, stripe below them. */
  low: number;
  band: number;
  stripe: number;
  belt: number;
  /** No source for this line: invented colours. */
  guess: boolean;
}

/** Blue of the City (Pantone 533 C, resolution 4/SECT/25), below the windows of the lines that never leave it. */
export const CITY_BLUE = 0x1f2a44;
const INSIDE = new Set([4, 6, 7, 12, 23, 25, 26, 34, 39, 42, 44, 47, 50, 61, 62, 64, 65, 68, 76, 84, 90, 99, 102, 106, 107, 108, 109, 115, 118, 132, 151].map(String));

/** Main colour, second colour. */
export const LINES: Record<string, [number, number]> = {
  2: [0xc41e3a, 0xeedfa0], 5: [0x007fff, 0xffffff], 7: [0x007fff, 0xffffff], 8: [0x007fff, 0xffffff], 15: [0x56e659, 0x198219],
  19: [0xa9a9a9, 0xff0000], 23: [0xd51e0c, 0xffffff], 24: [0x00733c, 0xff0000], 26: [0x1972c2, 0xfd0000], 29: [0x0b3e8b, 0xfbf2ac],
  31: [0x2e64fe, 0xffffff], 32: [0xff0000, 0x52b9ff], 36: [0xed1e0c, 0xffffff], 56: [0x00733c, 0xffffff], 65: [0xffffff, 0xff0000],
  71: [0xffffff, 0x00aae4], 75: [0xff0000, 0xffffff], 84: [0xd51e0c, 0xffffff], 85: [0x008f39, 0xf6cd19], 86: [0x1050e8, 0xffffff],
  88: [0xffffff, 0x008f39], 90: [0xffffff, 0xff0000], 92: [0x5dc1b9, 0x000000], 99: [0x00733c, 0xffffff], 103: [0xff0000, 0xf9e4b7],
  105: [0x063971, 0xffffff], 109: [0xffffff, 0xff0000], 115: [0xd51e0c, 0xffffff], 124: [0x007fff, 0xffffff], 127: [0x00733c, 0xf9e4b7],
  128: [0xff0000, 0xffffff], 132: [0xffffff, 0xff0000], 140: [0xa9a9a9, 0xff0000], 141: [0xed1e0c, 0xffffff], 146: [0x01a4f3, 0xffffff],
  160: [0xff0000, 0xffffff], 168: [0xff0000, 0xffffff], 180: [0xff0000, 0x0000ff], 188: [0xeb0000, 0xffffff],
  // The encyclopedia sends the 165 to the article of the 164.
  165: [0x0b62b6, 0xffffff],
};
const SPARE: [number, number][] = [[0x9a1611, 0xe9e4d6], [0x123f86, 0xe8e8e4], [0x0f5c33, 0xe9e4d6]];

/** Screen colours are brighter than any paint. */
function paint(hex: number): number {
  const c = [hex >> 16, (hex >> 8) & 255, hex & 255], grey = (c[0] + c[1] + c[2]) / 3;
  return c.reduce((a, v) => (a << 8) | Math.round((v * 0.88 + grey * 0.12) * 0.84), 0);
}

export function livery(line: string | null): Livery {
  const own = line === null ? undefined : LINES[line], [a, b] = (own ?? SPARE[Number(line ?? 0) % SPARE.length]).map(paint);
  const guess = !own;
  return line !== null && INSIDE.has(line) ? { low: CITY_BLUE, band: a, stripe: b, belt: a, guess } : { low: a, band: b, stripe: a, belt: b, guess };
}
