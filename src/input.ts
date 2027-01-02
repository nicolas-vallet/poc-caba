/** Keyboard by physical position (KeyW is Z on AZERTY), mouse by pointer lock or by dragging. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private dx = 0;
  private dy = 0;
  private wheel = 0;
  private dragging = false;
  /** Left button down while the mouse looks around. */
  firing = false;

  constructor(el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLTextAreaElement) return;
      if (/^(Arrow|Space|Tab)/.test(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => { this.down.clear(); this.firing = false; });
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.firing = e.button === 0 && (document.pointerLockElement === el || e.pointerType !== 'mouse');
      if (e.pointerType === 'mouse' && !document.pointerLockElement)
        try { void Promise.resolve(el.requestPointerLock()).catch(() => {}); } catch { /* dragging still works */ }
    });
    addEventListener('pointerup', () => (this.dragging = this.firing = false));
    addEventListener('pointermove', (e) => {
      if (!this.dragging && document.pointerLockElement !== el) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += Math.sign(e.deltaY); }, { passive: false });
  }

  held(...codes: string[]): boolean { return codes.some((c) => this.down.has(c)); }

  /** True once per key press. */
  hit(code: string): boolean { return this.pressed.delete(code); }

  axis(neg: string[], pos: string[]): number { return Number(this.held(...pos)) - Number(this.held(...neg)); }

  look(): { dx: number; dy: number; wheel: number } {
    const r = { dx: this.dx, dy: this.dy, wheel: this.wheel };
    this.dx = this.dy = this.wheel = 0;
    return r;
  }

  endFrame(): void { this.pressed.clear(); }
}
