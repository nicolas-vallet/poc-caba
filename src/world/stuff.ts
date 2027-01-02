import type { Shape } from './rigid';

/**
 * How the things of the street are built. Sizes follow the models; masses and strengths are
 * orders of magnitude for objects of this kind, not measurements of the ones in Almagro.
 */
export interface Stuff extends Shape {
  /** Energy that tears it off the ground, J. None: it just stands there. */
  hold?: number;
  /** Middle of the box, from the origin of the model. */
  at?: [number, number];
  /** What comes out when it is thrown or tipped over, and how many. */
  spill?: [Loose, number][];
  /** Wired: sparks, and its light goes out. */
  power?: boolean;
  glass?: boolean;
  /** Radius for people on foot, when the model gives no obstacle of its own. */
  foot?: number;
}

export type Loose = 'bag' | 'carton' | 'bottle' | 'sheet' | 'fruit' | 'pot';

const pole = (height: number, mass: number, hold: number, more: Partial<Stuff> = {}): Stuff => ({ size: [0.14, height, 0.14], mass, hold, cog: 0.55, ...more });

export const STUFF: Record<string, Stuff> = {
  // Standing on their own weight
  bell: { size: [1.75, 1.5, 1.1], mass: 230, cog: 0.5, friction: 0.45, spill: [['bottle', 7], ['carton', 3]] },
  dump: { size: [1.75, 1.3, 1.1], mass: 170, cog: 0.58, friction: 0.35, spill: [['bag', 6], ['carton', 2], ['bottle', 2]] },
  bag: { size: [0.44, 0.44, 0.44], mass: 5, cog: 0.35, friction: 0.7, foot: 0.2 },
  carton: { size: [0.42, 0.3, 0.36], mass: 1, friction: 0.6, drag: 0.4, foot: 0.16 },
  table: { size: [0.66, 0.75, 0.66], mass: 11, cog: 0.6, foot: 0.33, spill: [['bottle', 1]] },
  chair: { size: [0.4, 0.89, 0.4], mass: 4, foot: 0.2 },
  board: { size: [0.6, 1, 0.48], mass: 7 },
  crate: { size: [0.62, 0.72, 0.4], mass: 14, cog: 0.6, foot: 0.3, spill: [['fruit', 7]] },
  pot: { size: [0.3, 0.6, 0.3], mass: 7, cog: 0.3, foot: 0.15 },
  planter: { size: [1.2, 0.85, 0.7], mass: 480, cog: 0.32, friction: 0.65 },
  vase: { size: [0.85, 1.78, 0.85], mass: 900, cog: 0.35, friction: 0.65 },
  // Bolted to the pavement
  basket: { size: [0.36, 1.15, 0.5], mass: 9, hold: 300, at: [0, 0.1], spill: [['bottle', 1], ['sheet', 2]] },
  bin: { size: [0.44, 1.1, 0.5], mass: 14, hold: 500, at: [0, -0.05], spill: [['bottle', 2], ['sheet', 2]] },
  rack: { size: [1.35, 0.78, 0.7], mass: 28, hold: 2500 },
  dock: { size: [0.14, 0.85, 0.3], mass: 30, hold: 2500, at: [0, -0.4], foot: 0.25 },
  ecobike: { size: [0.5, 0.95, 1.6], mass: 18, hold: 250, at: [0, 0.35], cog: 0.45, friction: 0.5, foot: 0.45 },
  terminal: { size: [0.55, 2, 0.16], mass: 120, hold: 4000, at: [0, -0.4], power: true, glass: true, foot: 0.28 },
  seat: { size: [1.7, 0.95, 0.5], mass: 65, hold: 1800, at: [0, -0.05] },
  bench: { size: [1.7, 0.95, 0.5], mass: 60, hold: 1800, at: [0, -0.05] },
  poster: { size: [1.5, 2.35, 0.12], mass: 95, hold: 3500, spill: [['sheet', 3]] },
  screen: { size: [1.35, 2.43, 0.24], mass: 230, hold: 9000, glass: true, power: true },
  cabinet: { size: [0.9, 1.35, 0.48], mass: 130, hold: 3000, power: true },
  news: { size: [3, 2.6, 1.4], mass: 950, hold: 6000, spill: [['sheet', 14]] },
  flowers: { size: [2.9, 2.4, 1.5], mass: 420, hold: 2000, spill: [['pot', 8]] },
  shelter: { size: [3.9, 2.65, 1.25], mass: 380, hold: 11000, at: [0, -0.42], cog: 0.6, glass: true, power: true },
  swing: { size: [3.15, 2.3, 1.5], mass: 85, hold: 4500 },
  slide: { size: [3.2, 2.25, 1], mass: 130, hold: 5000, cog: 0.4 },
  seesaw: { size: [2.9, 0.85, 0.32], mass: 55, hold: 3500 },
  spin: { size: [1.9, 1.15, 1.9], mass: 160, hold: 6000, cog: 0.3 },
  plaque: { size: [0.75, 0.95, 0.5], mass: 650, hold: 4000 },
  statue: { size: [1.15, 3.3, 1.15], mass: 2600, hold: 20000, cog: 0.35 },
  sculpture: { size: [1.15, 2.7, 1.15], mass: 1700, hold: 12000, cog: 0.35 },
  bust: { size: [0.8, 2.2, 0.8], mass: 750, hold: 8000, cog: 0.4 },
  railing: { size: [2.5, 1.65, 0.1], mass: 95, hold: 16000 },
  mailbox: { size: [0.54, 1.58, 0.54], mass: 210, hold: 7000, cog: 0.4, spill: [['sheet', 8]] },
  cart: { size: [1.6, 1.25, 0.85], mass: 120, cog: 0.45, friction: 0.3, spill: [['fruit', 9], ['sheet', 3]] },
  barrow: { size: [2, 1.45, 1], mass: 95, cog: 0.45, friction: 0.3, spill: [['carton', 7]] },
  skip: { size: [3.5, 1.35, 1.8], mass: 3200, cog: 0.45, friction: 0.5 },
  works: { size: [1.1, 0.44, 0.9], mass: 420, cog: 0.3, friction: 0.8 },
  barrier: { size: [0.3, 1.1, 0.95], mass: 11, cog: 0.5, foot: 0.25 },
  cone: { size: [0.32, 0.63, 0.32], mass: 2.5, cog: 0.25, friction: 0.7, foot: 0.13 },
  icebox: { size: [0.95, 1.2, 0.62], mass: 75, cog: 0.45, spill: [['bottle', 6]] },
  broom: { size: [0.5, 1.5, 0.15], mass: 5, foot: 0.12 },
  rail: { size: [1.3, 1.5, 0.45], mass: 16, cog: 0.55 },
  books: { size: [1.35, 0.95, 0.6], mass: 55, cog: 0.55, spill: [['sheet', 10]] },
  tyre: { size: [0.66, 0.7, 0.66], mass: 32, cog: 0.45, friction: 0.8, foot: 0.33 },
  sack: { size: [0.27, 0.58, 0.18], mass: 15, cog: 0.45, foot: 0.14 },
  chess: { size: [1.9, 0.78, 0.86], mass: 330, hold: 9000, cog: 0.4 },
  parasol: { size: [0.3, 2.3, 0.3], mass: 6, cog: 0.6, drag: 0.5, foot: 0.04 },
  // Posts
  strut: pole(2.05, 9, 2500, { size: [0.07, 2.05, 0.07] }),
  psign: pole(2.75, 14, 1500),
  sign: pole(2.9, 18, 1800),
  corner: pole(3.05, 12, 1500),
  bollard: { size: [0.2, 0.9, 0.2], mass: 22, hold: 9000 },
  light: pole(3.6, 95, 16000, { power: true, glass: true }),
  lamp: pole(4.3, 70, 9000, { power: true, glass: true }),
  globe: pole(3.95, 75, 8000, { power: true, glass: true }),
  streetlight: pole(8.75, 170, 45000, { size: [0.28, 8.75, 0.28], power: true, glass: true }),
  post: pole(8.2, 260, 55000, { size: [0.26, 8.2, 0.26], power: true }),
};

/** What falls out of them. */
export const LOOSE: Record<Loose, Shape> = {
  bag: STUFF.bag,
  carton: STUFF.carton,
  bottle: { size: [0.08, 0.27, 0.08], mass: 0.5, friction: 0.35 },
  sheet: { size: [0.3, 0.02, 0.21], mass: 0.06, friction: 0.6, drag: 2.4 },
  fruit: { size: [0.1, 0.1, 0.1], mass: 0.2, cog: 0.5, friction: 0.35 },
  pot: STUFF.pot,
};

/** A street tree: the thicker its trunk (radius in m), the harder it is to break. */
export const treeStuff = (girth: number, height: number, crown: number): Stuff => ({
  size: [girth * 1.8, height * 0.85, girth * 1.8], mass: 40 + 2200 * girth * girth * height * 0.6, hold: 6e6 * (2 * girth) ** 3, cog: 0.5, friction: 0.7, crown: crown * 0.45,
});
