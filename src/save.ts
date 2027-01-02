/** What the player has achieved: kept in this browser, and carried elsewhere as a small text. */
export interface Feat { /** How many times it was finished. */ done: number; /** Best pay, pesos. */ best: number }
interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }

const KEY = 'gta-caba:save', OLD = 'gta-caba:taxi', VERSION = 1, MOST = 1e12;
const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MOST;

const browser = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export class Progress {
  /** One purse for the taxi and for everything else, pesos. */
  cash = 0;
  /** Taxi rides paid. */
  rides = 0;
  missions: Record<string, Feat> = {};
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

  save(): void {
    try { if (this.store) this.store.setItem(KEY, this.export()); this.kept = !!this.store; } catch { this.kept = false; }
  }

  export(): string {
    return JSON.stringify({ game: 'gta-caba', version: VERSION, cash: this.cash, rides: this.rides, missions: this.missions });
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
    const list = d.missions ?? {};
    if (!whole(d.cash) || !whole(d.rides) || typeof list !== 'object' || Array.isArray(list)) return 'Cette sauvegarde est abîmée.';
    const missions: Record<string, Feat> = {};
    for (const [id, m] of Object.entries<any>(list)) {
      if (!/^[a-z0-9-]{1,60}$/.test(id) || !whole(m?.done) || !whole(m?.best)) return 'Cette sauvegarde est abîmée.';
      missions[id] = { done: m.done, best: m.best };
    }
    Object.assign(this, { cash: d.cash, rides: d.rides, missions });
    return null;
  }
}
