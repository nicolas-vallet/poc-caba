import { pesos } from '../taxi/fare';
import type { Missions } from '../missions/missions';
import type { Progress } from '../save';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The page with the progress of the player: missions, saved game, measure of the frame rate. */
export class Menu {
  open = false;
  onClose: () => void = () => {};
  onBench: () => void = () => {};
  /** The player wants to drop the mission under way. */
  onGiveUp: () => void = () => {};
  /** A saved game may not replace the progress in the middle of a job. */
  locked: () => boolean = () => false;

  constructor(private progress: Progress, private missions: Missions) {
    const text = $<HTMLTextAreaElement>('save-text');
    $('menu-close').addEventListener('click', () => this.onClose());
    $('give-up').addEventListener('click', () => this.onGiveUp());
    $('save-copy').addEventListener('click', () => void this.copy(text, 'save-note', 'Sauvegarde copiée.'));
    $('save-file').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([progress.export()], { type: 'application/json' }));
      a.download = 'gta-caba-sauvegarde.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      $('save-note').textContent = 'Si aucun fichier n\'arrive, copiez le texte ci-dessus.';
    });
    $('save-load').addEventListener('click', () => this.take(text.value));
    $('save-pick').addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement, file = input.files?.[0];
      if (file) this.take(file.size < 1e6 ? await file.text() : '');
      input.value = '';
    });
    $('bench').addEventListener('click', () => this.onBench());
    $('bench-copy').addEventListener('click', () => void this.copy($<HTMLTextAreaElement>('bench-text'), 'bench-note', 'Résultat copié.'));
  }

  private async copy(from: HTMLTextAreaElement, note: string, done: string): Promise<void> {
    from.select();
    try { await navigator.clipboard.writeText(from.value); $(note).textContent = done; }
    catch { $(note).textContent = document.execCommand('copy') ? done : 'Copie refusée par le navigateur : le texte est sélectionné, faites Ctrl+C.'; }
  }

  private take(text: string): void {
    const wrong = this.locked() ? 'Terminez ou abandonnez d\'abord la mission ou la course en cours.' : this.progress.import(text);
    if (!wrong) this.fill();
    $('save-note').textContent = wrong ?? 'Partie reprise.';
  }

  show(open: boolean): void {
    this.open = open;
    $('menu').hidden = !open;
    if (!open) return;
    this.fill();
    $('save-note').textContent = this.progress.kept ? 'La partie est gardée dans ce navigateur.' : 'Ce navigateur ne garde rien : copiez la sauvegarde avant de fermer la page.';
    $('menu-close').focus({ preventScroll: true });
    $('menu').scrollTop = 0;
  }

  private fill(): void {
    const p = this.progress, n = p.rides;
    $('purse').textContent = `En poche ${pesos(p.cash)}, à la banque ${pesos(p.bank)}, ${n} course${n > 1 ? 's' : ''} de taxi`;
    const now = this.missions.offers();
    $('jobs').replaceChildren(...this.missions.list.map((m) => {
      const li = document.createElement('li'), b = document.createElement('strong'), was = p.missions[m.id];
      b.textContent = m.title;
      if (!this.missions.open(m)) { const before = this.missions.list.find((o) => o.id === m.after)!; li.append(b, ` Pas encore ouverte : terminez d'abord « ${before.title} ».`); return li; }
      const state = this.missions.active === m ? 'En cours.' : was ? `Réussie ${was.done} fois, meilleure paie ${pesos(was.best)}.${now.includes(m) ? ` ${m.cast[m.contact].name} la propose encore, à moitié prix.` : ''}` : `À faire : voir ${m.cast[m.contact].name}, ${m.places[m.cast[m.contact].at].street} y ${m.places[m.cast[m.contact].at].corner}.`;
      li.append(b, ` ${was ? m.learnt : m.summary} ${state}`);
      return li;
    }));
    $('give-up').hidden = !this.missions.busy;
    $<HTMLTextAreaElement>('save-text').value = p.export();
  }

  /** Result of the measure, or why there is none. */
  measured(report: string | null, note: string): void {
    const t = $<HTMLTextAreaElement>('bench-text');
    t.hidden = $('bench-copy').hidden = report === null;
    if (report) t.value = report;
    $('bench-note').textContent = note;
  }
}
