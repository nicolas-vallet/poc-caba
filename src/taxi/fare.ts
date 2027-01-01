/**
 * Official taxi fares of the City of Buenos Aires, in pesos for one "ficha".
 * Decreto 373/26 (Boletín Oficial 7485, 30/10/2026): two steps, 1/11/2026 and 1/2/2027.
 * Nights are 20 % dearer. Add the next decree at the end of the list.
 */
export const TARIFFS: { from: string; day: number; night: number }[] = [
  { from: '2026-11-01', day: 255, night: 306 },
  { from: '2027-02-01', day: 310, night: 372 },
];
/** What the meter shows when the passenger gets in, in fichas ("bajada de bandera"). */
export const FLAG = 10;
/** One more ficha for each 200 m, or for each minute of waiting. */
export const METRES = 200, SECONDS = 60;

export const isNight = (hour: number): boolean => hour >= 22 || hour < 6;

/** Price of a ficha at an hour of the game, by the fares in force on a real date. */
export function ficha(hour: number, date = new Date()): number {
  // Buenos Aires is three hours behind UTC all year round.
  const day = new Date(date.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
  const t = TARIFFS.filter((o) => o.from <= day).pop() ?? TARIFFS[0];
  return isNight(hour) ? t.night : t.day;
}

const digits = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');
/** "$ 6.375", as it is written in Argentina. */
export const pesos = (n: number): string => `$ ${digits(n)}`;

/** The "reloj": adds fichas as the taxi drives or waits. */
export class Meter {
  fichas = FLAG;
  total: number;
  /** Metres driven with the passenger. */
  driven = 0;
  private part = 0;

  constructor(hour: number, private date = new Date()) { this.total = FLAG * ficha(hour, date); }

  /** Counts the distance or the time, whichever goes faster: under 12 km/h the taxi is waiting. */
  step(metres: number, seconds: number, hour: number): void {
    this.driven += metres;
    this.part += Math.max(metres / METRES, seconds / SECONDS);
    while (this.part >= 1 - 1e-9) {
      this.part -= 1;
      this.fichas++;
      this.total += ficha(hour, this.date);
    }
  }
}
