export class Input {
  keys = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  private pressed = new Set<string>();
  private cleanup: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(t, f as EventListener);
      this.cleanup.push(() => window.removeEventListener(t, f as EventListener));
    };
    on('keydown', (e) => {
      const k = e.code;
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
      if (k.startsWith('Arrow') || k === 'Space' || k === 'Tab') e.preventDefault();
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => { this.keys.clear(); this.mouseDown = false; });
    on('mousemove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
    });
    on('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });
    // left button: shoot (held); right button: a one-shot press like a key ('MouseRight', used for Dash)
    const down = (e: MouseEvent) => { if (e.button === 0) this.mouseDown = true; else if (e.button === 2) this.pressed.add('MouseRight'); };
    const ctx = (e: MouseEvent) => e.preventDefault();
    canvas.addEventListener('mousedown', down);
    canvas.addEventListener('contextmenu', ctx);
    this.cleanup.push(() => { canvas.removeEventListener('mousedown', down); canvas.removeEventListener('contextmenu', ctx); });
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }

  clearPressed() { this.pressed.clear(); }

  axis(): { x: number; y: number } {
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    return { x, y };
  }

  destroy() { this.cleanup.forEach((f) => f()); }
}
