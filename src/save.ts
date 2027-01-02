/** What the player has achieved: kept in this browser, and carried elsewhere as a small text. */
export interface Feat { /** How many times it was finished. */ done: number; /** Best pay, pesos. */ best: number }
export type Calls = Record<'bombero' | 'medico' | 'policia', number>;
interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

const KEY = 'gta-caba:save', OLD = 'gta-caba:taxi', VERSION = 2, MOST = 1e12;
const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MOST;

const browser = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export class Progress {
  /** One purse for the taxi and for everything else, pesos. */
  cash = 0;
  /** In the bank: nobody can take it, pesos. */
  bank = 0;
  /** Taxi rides paid. */
  rides = 0;
  missions: Record<string, Feat> = {};
  /** Calls answered as a firefighter, a paramedic, a police officer. */
  calls: Calls = { bombero: 0, medico: 0, policia: 0 };
  /** False when this browser keeps nothing: the game then lasts as long as the page. */
  kept = true;

  constructor(private store: Store | null = browser()) {
    try {
      const now = store?.getItem(KEY);
      if (now) { this.restore(now); return; }
      // The takings of the taxi, from before there were missions.
      const d = JSON.parse(store?.getItem(OLD) ?? '{}');
      if (whole(d.cash) && whole(d.rides)) { this.cash = d.cash; this.rides = d.rides; }
    } catch { this.kept = false; }
  }

  earn(pesos: number): void { this.cash = Math.min(MOST, this.cash + Math.round(pesos)); }

  deposit(pesos = this.cash): number { const n = Math.min(this.cash, pesos); this.cash -= n; this.bank = Math.min(MOST, this.bank + n); return n; }
  withdraw(pesos = this.bank): number { const n = Math.min(this.bank, pesos); this.bank -= n; this.earn(n); return n; }
  /** Pays with the cash first, then from the bank. False, and nothing is paid, when both together fall short. */
  pay(pesos: number): boolean {
    if (this.cash + this.bank < pesos) return false;
    const n = Math.min(this.cash, pesos);
    this.cash -= n;
    this.bank -= pesos - n;
    return true;
  }
  /** What one carries is gone; returns how much it was. */
  lose(): number { const n = this.cash; this.cash = 0; return n; }

  save(): void {
    try { if (this.store) this.store.setItem(KEY, this.export()); this.kept = !!this.store; } catch { this.kept = false; }
  }

  export(): string {
    return JSON.stringify({ game: 'gta-caba', version: VERSION, cash: this.cash, bank: this.bank, rides: this.rides, missions: this.missions, calls: this.calls });
  }

  /** Takes over a saved game. Returns what is wrong with it, in which case nothing changes. */
  import(text: string): string | null {
    const wrong = this.restore(text);
    if (!wrong) this.save();
    return wrong;
  }

  private restore(text: string): string | null {
    let d: any;
    try { d = JSON.parse(text.trim()); } catch { return 'Ce texte n\'est pas une sauvegarde, ou il en manque une partie.'; }
    if (d?.game !== 'gta-caba') return 'Ce texte n\'est pas une sauvegarde de GTA CABA.';
    if (!whole(d.version) || d.version > VERSION) return 'Cette sauvegarde vient d\'une version plus récente du jeu.';
    // The first version had no bank.
    const list = d.missions ?? {}, bank = d.bank ?? 0;
    if (!whole(d.cash) || !whole(bank) || !whole(d.rides) || typeof list !== 'object' || Array.isArray(list)) return 'Cette sauvegarde est abîmée.';
    const missions: Record<string, Feat> = {};
    for (const [id, m] of Object.entries<any>(list)) {
      if (!/^[a-z0-9-]{1,60}$/.test(id) || !whole(m?.done) || !whole(m?.best)) return 'Cette sauvegarde est abîmée.';
      missions[id] = { done: m.done, best: m.best };
    }
    // Older games know nothing of the calls.
    const calls: Calls = { bombero: 0, medico: 0, policia: 0 };
    for (const k of Object.keys(calls) as (keyof Calls)[]) { const n = d.calls?.[k] ?? 0; if (!whole(n)) return 'Cette sauvegarde est abîmée.'; calls[k] = n; }
    Object.assign(this, { cash: d.cash, bank, rides: d.rides, missions, calls });
    return null;
  }
}
