/** A touch being followed: where it started and where it is now (screen px). */
interface Drag { id: number; ox: number; oy: number; x: number; y: number }
/** A round on-screen button (screen px). */
export interface TouchButton { x: number; y: number; r: number; code: string }

export class Input {
  keys = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  /** Touch controls on (mobile): the left half is a floating analog stick, the right half aims. */
  touch = false;
  /** Left thumb: the analog stick. */
  stick: Drag | null = null;
  /** Right thumb (not on a button): drag to aim by hand. */
  aimDrag: Drag | null = null;
  /** On-screen buttons, laid out by the game each frame. */
  buttons: TouchButton[] = [];
  /** Button codes held right now (for drawing them pressed). */
  held = new Set<string>();
  private btnTouch = new Map<number, string>();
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
    on('blur', () => { this.keys.clear(); this.mouseDown = false; this.releaseTouches(); });
    on('mousemove', (e) => {
      if (this.touch) return;
      const r = this.canvas.getBoundingClientRect();
      this.mouseX = e.clientX - r.left;
      this.mouseY = e.clientY - r.top;
    });
    on('mouseup', (e) => { if (e.button === 0 && !this.touch) this.mouseDown = false; });
    // left button: shoot (held); right button: a one-shot press like a key ('MouseRight', used for Dash)
    const down = (e: MouseEvent) => { if (this.touch) return; if (e.button === 0) this.mouseDown = true; else if (e.button === 2) this.pressed.add('MouseRight'); };
    const ctx = (e: MouseEvent) => e.preventDefault();
    canvas.addEventListener('mousedown', down);
    canvas.addEventListener('contextmenu', ctx);
    this.cleanup.push(() => { canvas.removeEventListener('mousedown', down); canvas.removeEventListener('contextmenu', ctx); });

    // touch: buttons first, then the left half = stick, the right half = aim
    const pos = (t: Touch) => { const r = this.canvas.getBoundingClientRect(); return { x: t.clientX - r.left, y: t.clientY - r.top }; };
    const tStart = (e: TouchEvent) => {
      if (!this.touch) return;
      e.preventDefault();
      // drop touches the browser no longer has (a lift it never told us about, e.g. while a card screen covered the canvas)
      const live = new Set(Array.from(e.touches).map((t) => t.identifier));
      if (this.stick && !live.has(this.stick.id)) this.stick = null;
      if (this.aimDrag && !live.has(this.aimDrag.id)) this.aimDrag = null;
      for (const [id, code] of this.btnTouch) if (!live.has(id)) { this.btnTouch.delete(id); this.held.delete(code); }
      for (const t of Array.from(e.changedTouches)) {
        const { x, y } = pos(t);
        const b = this.buttons.find((b) => Math.hypot(x - b.x, y - b.y) <= b.r * 1.15);
        if (b) { this.pressed.add(b.code); this.held.add(b.code); this.btnTouch.set(t.identifier, b.code); continue; }
        const d = { id: t.identifier, ox: x, oy: y, x, y };
        if (x < this.canvas.clientWidth / 2) { if (!this.stick) this.stick = d; }
        else if (!this.aimDrag) this.aimDrag = d;
      }
    };
    const tMove = (e: TouchEvent) => {
      if (!this.touch) return;
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        const { x, y } = pos(t);
        for (const d of [this.stick, this.aimDrag]) if (d && d.id === t.identifier) { d.x = x; d.y = y; }
      }
    };
    const tEnd = (e: TouchEvent) => {
      if (!this.touch) return;
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (this.stick?.id === t.identifier) this.stick = null;
        if (this.aimDrag?.id === t.identifier) this.aimDrag = null;
        const code = this.btnTouch.get(t.identifier);
        if (code) { this.held.delete(code); this.btnTouch.delete(t.identifier); }
      }
    };
    const opt = { passive: false } as AddEventListenerOptions;
    canvas.addEventListener('touchstart', tStart, opt);
    canvas.addEventListener('touchmove', tMove, opt);
    canvas.addEventListener('touchend', tEnd, opt);
    canvas.addEventListener('touchcancel', tEnd, opt);
    this.cleanup.push(() => {
      canvas.removeEventListener('touchstart', tStart); canvas.removeEventListener('touchmove', tMove);
      canvas.removeEventListener('touchend', tEnd); canvas.removeEventListener('touchcancel', tEnd);
    });
  }

  /** How far the stick can be pushed, px. */
  static readonly STICK_R = 56;

  /** Forgets every touch (the stick, aim and held buttons): a fresh touch is needed to move again. */
  releaseTouches() { this.stick = null; this.aimDrag = null; this.held.clear(); this.btnTouch.clear(); }

  /** Turns touch controls on or off. */
  setTouch(on: boolean) {
    this.touch = on;
    this.releaseTouches();
    if (on) this.mouseDown = false;
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }

  clearPressed() { this.pressed.clear(); }

  axis(): { x: number; y: number } {
    const s = this.stick;
    if (s) {
      const dx = s.x - s.ox, dy = s.y - s.oy, l = Math.hypot(dx, dy);
      if (l > Input.STICK_R * 0.18) return { x: dx / l, y: dy / l };
    }
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    return { x, y };
  }

  /** The right thumb's drag direction, when it's been dragged far enough to mean it. */
  /** `k`: how far it's pushed, 0..1 of a stick's reach. */
  aimVec(): { x: number; y: number; k: number } | null {
    const d = this.aimDrag;
    if (!d) return null;
    const dx = d.x - d.ox, dy = d.y - d.oy, l = Math.hypot(dx, dy);
    return l > 14 ? { x: dx / l, y: dy / l, k: Math.min(1, l / Input.STICK_R) } : null;
  }

  destroy() { this.cleanup.forEach((f) => f()); }
}
