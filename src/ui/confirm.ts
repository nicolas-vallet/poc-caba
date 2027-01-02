const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Question {
  text: string;
  /** Words on the two buttons: going on as before, and giving up. */
  keep: string;
  quit: string;
  onQuit: () => void;
  /** The question goes away by itself once this is false. */
  valid: () => boolean;
}

/** Asks before something under way is lost. Nothing is lost without an explicit yes. */
export class Confirm {
  private now: Question | null = null;

  constructor() {
    $('confirm-keep').addEventListener('click', () => this.answer(false));
    $('confirm-quit').addEventListener('click', () => this.answer(true));
  }

  get open(): boolean { return !!this.now; }

  ask(q: Question): void {
    this.now = q;
    $('confirm-text').textContent = q.text;
    $('confirm-keep').lastChild!.textContent = ` ${q.keep}`;
    $('confirm-quit').lastChild!.textContent = ` ${q.quit}`;
    $('confirm').hidden = false;
    document.exitPointerLock?.();
  }

  answer(quit: boolean): void {
    const q = this.now;
    this.now = null;
    $('confirm').hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
    if (quit && q?.valid()) q.onQuit();
  }

  /** Every frame. */
  update(hit: (code: string) => boolean): void {
    if (!this.now) return;
    if (!this.now.valid() || hit('Digit1') || hit('Numpad1') || hit('Escape')) this.answer(false);
    else if (hit('Digit2') || hit('Numpad2')) this.answer(true);
  }
}
