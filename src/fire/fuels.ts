import type { VehicleKind } from '../vehicles/specs';

/**
 * What burns, and how. Powers are in kW, energies in MJ, heat fluxes in kW/m², times in seconds
 * of a real fire: see PACE for how they are shortened.
 *
 * Cars follow full-scale tests: about 4 MW at the peak (mean of 148 tests, Fire Technology 2025),
 * 6 to 12 GJ in all, flames reaching the next car, 0.5 m away, in about 8 minutes (BRANZ SR255).
 * From the same report, heat that ends up igniting a tyre: 11 kW/m²; at 20 kW/m² it takes 4 minutes.
 * Street furniture, trees and shops are orders of magnitude for their materials, not measurements.
 */
export interface Stock {
  /** Everything it can give off, and at most at once. */
  energy: number;
  peak: number;
  /** Growth of a fire left alone: power = rise · t². */
  rise: number;
  /** Heat it bears for ever, and the dose above it that ignites it, kJ/m². */
  crit: number;
  dose: number;
  /** 0 sheltered from rain … 1 in the open. */
  open: number;
  /** Colour of its smoke: 0 white … 1 black. */
  dark: number;
  /** What is left of its height once burnt. */
  melts?: number;
  /** A spark carried by the wind is enough. */
  tinder?: boolean;
  /** From what height to what height flames can take it, m. Default: from the ground. */
  low?: number;
}

/** A fire of an hour lasts five minutes: the clock of the game runs faster still (one hour a minute). */
export const PACE = 12;

const s = (energy: number, peak: number, rise: number, crit: number, dose: number, open: number, dark: number, more: Partial<Stock> = {}): Stock => ({ energy, peak, rise, crit, dose, open, dark, ...more });

export const VEHICLES: Record<VehicleKind, Stock> = {
  auto: s(6500, 4500, 0.0056, 11, 2160, 0.15, 1),
  taxi: s(6500, 4500, 0.0056, 11, 2160, 0.15, 1),
  patrullero: s(6500, 4500, 0.0056, 11, 2160, 0.15, 1),
  moto: s(900, 1200, 0.012, 11, 1400, 0.6, 1),
  bici: s(30, 60, 0.002, 16, 2200, 1, 0.9),
  ambulancia: s(13000, 8000, 0.012, 11, 2160, 0.15, 1),
  camion: s(32000, 16000, 0.024, 11, 2600, 0.15, 1),
  autobomba: s(18000, 9000, 0.012, 13, 2600, 0.15, 1),
  colectivo: s(40000, 25000, 0.042, 11, 2400, 0.1, 1),
};

/** Petrol in the tank, L, and whether the cylinder of compressed gas of Argentine taxis is there too. */
export const TANK: Partial<Record<VehicleKind, { litres: number; diesel?: boolean; gas?: boolean }>> = {
  auto: { litres: 35 }, patrullero: { litres: 35 }, taxi: { litres: 25, gas: true }, moto: { litres: 11 },
  ambulancia: { litres: 55, diesel: true }, camion: { litres: 150, diesel: true }, colectivo: { litres: 190, diesel: true }, autobomba: { litres: 120, diesel: true },
};

const plastic = { melts: 0.3 };
/** Things of the street that burn. Those that are not here are metal, stone or glass. */
export const THINGS: Record<string, Stock> = {
  dump: s(2800, 1800, 0.012, 15, 1500, 0.3, 0.75, { melts: 0.3, tinder: true }),
  bell: s(1400, 1400, 0.008, 15, 2200, 0.3, 0.9, plastic),
  bag: s(45, 110, 0.02, 11, 500, 0.9, 0.5, { melts: 0.12, tinder: true }),
  carton: s(14, 70, 0.03, 10, 350, 1, 0.2, { melts: 0.08, tinder: true }),
  sheet: s(0.4, 12, 0.05, 8, 120, 1, 0.1, { melts: 0.05, tinder: true }),
  crate: s(120, 160, 0.01, 13, 1100, 0.8, 0.3, { melts: 0.35 }),
  table: s(140, 180, 0.01, 14, 1500, 0.8, 0.6, { melts: 0.5 }),
  chair: s(70, 110, 0.01, 14, 1300, 0.8, 0.8, { melts: 0.4 }),
  parasol: s(40, 120, 0.03, 11, 600, 1, 0.5, { melts: 0.25 }),
  cart: s(260, 260, 0.01, 14, 1500, 0.7, 0.5, { melts: 0.6 }),
  barrow: s(900, 900, 0.03, 10, 450, 0.9, 0.2, { melts: 0.5, tinder: true }),
  rail: s(90, 200, 0.03, 11, 500, 0.9, 0.4, { melts: 0.4 }),
  books: s(700, 300, 0.008, 12, 1100, 0.8, 0.2, { melts: 0.6 }),
  tyre: s(900, 500, 0.006, 16, 2600, 0.8, 1, { melts: 0.5 }),
  sack: s(180, 120, 0.006, 13, 1300, 0.8, 0.3, { melts: 0.6 }),
  icebox: s(500, 400, 0.006, 17, 2600, 0.3, 0.9, plastic),
  cone: s(60, 90, 0.008, 14, 1400, 0.9, 0.9, plastic),
  broom: s(40, 70, 0.01, 13, 1000, 1, 0.4),
  board: s(60, 90, 0.008, 13, 1100, 0.9, 0.3, { melts: 0.5 }),
  pot: s(8, 20, 0.004, 20, 2400, 1, 0.1),
  planter: s(60, 90, 0.004, 20, 3000, 1, 0.1),
  basket: s(25, 60, 0.01, 13, 900, 0.6, 0.5, { tinder: true }),
  bin: s(120, 140, 0.008, 14, 1400, 0.5, 0.8, { melts: 0.45, tinder: true }),
  ecobike: s(25, 60, 0.002, 16, 2200, 1, 0.9),
  terminal: s(200, 250, 0.006, 17, 2800, 0.3, 0.9),
  seat: s(420, 260, 0.004, 13, 2600, 0.9, 0.15),
  bench: s(420, 260, 0.004, 13, 2600, 0.9, 0.15),
  poster: s(60, 140, 0.02, 13, 800, 0.9, 0.3),
  screen: s(450, 380, 0.006, 18, 3000, 0.3, 0.9),
  cabinet: s(500, 420, 0.006, 20, 4000, 0.1, 0.9),
  news: s(6500, 3200, 0.02, 15, 2200, 0.25, 0.35, { melts: 0.8, tinder: true }),
  flowers: s(3200, 2000, 0.012, 15, 2200, 0.3, 0.3, { melts: 0.75, tinder: true }),
  shelter: s(350, 450, 0.006, 17, 3000, 0.4, 0.8),
  slide: s(900, 800, 0.006, 15, 2400, 0.8, 0.9, { melts: 0.4 }),
  swing: s(90, 90, 0.004, 16, 2600, 0.9, 0.8),
  seesaw: s(200, 160, 0.004, 14, 2600, 0.9, 0.3),
  /** Wooden posts of the overhead lines. */
  post: s(2600, 420, 0.002, 15, 5200, 0.8, 0.25),
};

/** A living tree: green leaves need a long heating, then the crown goes in a flash. */
export const tree = (height: number, crown: number): Stock =>
  s(60 + 11 * crown * crown * height * 0.5, Math.min(3800, 260 * crown * crown), 0.05, 24, 5200, 1, 0.3, { low: Math.max(1.8, height * 0.35) });

/** A shop seen from the street: its window has to break first. */
export const SHOP: Stock = s(15000, 6500, 0.047, 13, 5400, 0, 0.9);

/** Petrol on the road: about 1.2 mm deep, 2.4 MW for each m² of a wide pool (0.055 kg/m²s, 43.7 MJ/kg). Diesel burns at two thirds of it. */
export const POOL = { deep: 1.2, flux: 2400, burns: 0.055 / 0.745, energy: 32.5 };
/** Share of that power reached by a pool of a given width, m. */
export const poolPower = (litres: number, width: number, diesel = false): number =>
  (litres / POOL.deep) * POOL.flux * (1 - Math.exp(-2.1 * width)) * (diesel ? 0.66 : 1);

/** Height of the flames above what burns, m (Heskestad), for a power in kW over a circle of radius r. */
export const flameHeight = (power: number, r: number): number => Math.max(0.15, 0.235 * power ** 0.4 - 2.04 * r);

/** Share of the power that leaves as radiation. */
const RADIANT = 0.3;
/** Heat received at d metres from the axis of the flames, kW/m². */
export const radiation = (power: number, d: number): number => (RADIANT * power) / (4 * Math.PI * Math.max(0.5, d) ** 2);

/** Distance at which a fire is felt at a given strength, m. */
export const reach = (power: number, flux: number): number => Math.sqrt((RADIANT * power) / (4 * Math.PI * flux));
