import type { Service } from './map/types';
import type { Progress } from './save';
import type { Vehicle } from './vehicles/fleet';
import type { VehicleKind } from './vehicles/specs';

/** Pesos for a wreck made new again. Invented: about a dozen taxi rides for a car. */
const WRECK: Record<VehicleKind, number> = { bici: 10000, moto: 35000, auto: 60000, taxi: 60000, ambulancia: 95000, camion: 115000, colectivo: 125000, autobomba: 145000, patrullero: 65000 };
/** How long the mechanic works, s. */
export const WORK = 2.5;
/** From how far one is served, m: a vehicle in front of the workshop, a person at the door of the bank. */
const REACH = { garage: 9, bank: 3.5 };
/** What one button takes out of the bank, pesos. */
export const NOTE = 50000;

/** What the repair of a vehicle costs, or 0 if there is nothing to repair. */
export function bill(v: Vehicle): number {
  const { health, dents } = v.damage, wear = Math.max(1 - health, v.burnt, Math.min(0.3, dents.length * 0.03));
  return wear < 0.005 ? 0 : Math.max(500, Math.round((WRECK[v.kind] * wear) / 500) * 500);
}

/** The banks and the workshops: who is served, and the vehicle being repaired. */
export class Services {
  job: { v: Vehicle; at: Service; left: number; price: number } | null = null;
  /** The bank whose counter is open. */
  counter: Service | null = null;
  onRepaired: (v: Vehicle, at: Service, price: number) => void = () => {};

  constructor(readonly list: readonly Service[], private purse: Progress, private burning: (v: Vehicle) => boolean = () => false) {}

  /** The one that serves whoever is here: a workshop for a driver, a bank for somebody on foot. */
  near(x: number, z: number, driving: boolean): Service | null {
    const kind = driving ? 'garage' : 'bank';
    let best: Service | null = null, d = REACH[kind];
    for (const s of this.list) {
      const e = s.kind === kind ? Math.hypot(s.x - x, s.z - z) : Infinity;
      if (e < d) { d = e; best = s; }
    }
    return best;
  }

  /** Hands the vehicle over to the workshop. Returns why not, if it cannot. */
  repair(v: Vehicle, at: Service): 'moving' | 'fire' | 'sound' | 'poor' | null {
    const price = bill(v);
    if (this.burning(v)) return 'fire';
    if (!price) return 'sound';
    if (Math.abs(v.speed) > 2) return 'moving';
    if (this.purse.cash + this.purse.bank < price) return 'poor';
    this.job = { v, at, left: WORK, price };
    return null;
  }

  update(dt: number, x: number, z: number): void {
    const { job, counter } = this;
    if (counter && Math.hypot(counter.x - x, counter.z - z) > REACH.bank + 2) this.counter = null;
    if (!job) return;
    if (this.burning(job.v)) { this.job = null; return; }
    if ((job.left -= dt) > 0) return;
    this.job = null;
    // The damage may have grown since: the price is the one that was agreed.
    if (this.purse.pay(job.price)) this.onRepaired(job.v, job.at, job.price);
  }
}
