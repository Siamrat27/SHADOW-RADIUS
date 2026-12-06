// Animated menu backdrop: a flashlight circle in the dark with glowing eyes creeping toward it.

interface Eyes { x: number; y: number; vx: number; vy: number; size: number; color: string; blink: number; phase: number; }

export class MenuScene {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private running = false;
  private eyes: Eyes[] = [];
  private lx = 0; private ly = 0; // light position (eased)
  private tx = 0; private ty = 0; // target (mouse)
  private last = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    window.addEventListener('mousemove', (e) => { this.tx = e.clientX; this.ty = e.clientY; });
  }

  start() {
    if (this.running) return;
    this.running = true;
    const w = window.innerWidth, h = window.innerHeight;
    this.lx = this.tx = w / 2; this.ly = this.ty = h * 0.45;
    this.eyes = Array.from({ length: 26 }, () => this.newEyes(w, h, true));
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  private newEyes(w: number, h: number, anywhere = false): Eyes {
    const colors = ['#ffeb8a', '#ff3b3b', '#b6ff5a', '#ffb347'];
    let x: number, y: number;
    if (anywhere) { x = Math.random() * w; y = Math.random() * h; }
    else {
      const side = Math.floor(Math.random() * 4);
      x = side === 0 ? -20 : side === 1 ? w + 20 : Math.random() * w;
      y = side === 2 ? -20 : side === 3 ? h + 20 : Math.random() * h;
    }
    return { x, y, vx: 0, vy: 0, size: 2 + Math.random() * 3.5, color: colors[Math.floor(Math.random() * colors.length)], blink: Math.random() * 5, phase: Math.random() * 10 };
  }

  private frame = (now: number) => {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const { ctx, canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // wander the light a bit when the mouse is idle
    const t = now / 1000;
    const wx = this.tx + Math.sin(t * 0.7) * 30, wy = this.ty + Math.cos(t * 0.5) * 20;
    this.lx += (wx - this.lx) * Math.min(1, dt * 2.5);
    this.ly += (wy - this.ly) * Math.min(1, dt * 2.5);
    const R = Math.min(w, h) * 0.32;

    // ground
    ctx.fillStyle = '#0a0d0c'; ctx.fillRect(0, 0, w, h);
    const T = 40;
    for (let y = 0; y < h + T; y += T) for (let x = 0; x < w + T; x += T) {
      const d = Math.hypot(x + T / 2 - this.lx, y + T / 2 - this.ly);
      if (d > R + T) continue;
      const n = ((x * 7 + y * 13) % 17) / 17;
      const g = 26 + Math.floor(n * 9);
      ctx.fillStyle = `rgb(${g - 6},${g + 5},${g - 9})`;
      ctx.fillRect(x, y, T - 1, T - 1);
    }

    // darkness with flashlight hole
    const fog = ctx.createRadialGradient(this.lx, this.ly, R * 0.25, this.lx, this.ly, R);
    fog.addColorStop(0, 'rgba(3,4,7,0)');
    fog.addColorStop(0.7, 'rgba(3,4,7,0.7)');
    fog.addColorStop(1, 'rgba(3,4,7,0.98)');
    ctx.fillStyle = fog; ctx.fillRect(0, 0, w, h);

    // eyes creep toward the light edge, flee from the bright center
    for (const e of this.eyes) {
      const dx = this.lx - e.x, dy = this.ly - e.y, d = Math.hypot(dx, dy) || 1;
      const want = d > R * 1.05 ? 1 : -1.6;
      e.vx += (dx / d) * want * 18 * dt + Math.sin(t + e.phase) * 6 * dt;
      e.vy += (dy / d) * want * 18 * dt + Math.cos(t * 1.3 + e.phase) * 6 * dt;
      e.vx *= 0.96; e.vy *= 0.96;
      e.x += e.vx * dt * 4; e.y += e.vy * dt * 4;
      e.blink -= dt;
      if (e.blink < -0.15) e.blink = 2 + Math.random() * 5;
      if (e.blink < 0) continue;
      const alpha = Math.max(0, Math.min(1, (d - R * 0.6) / (R * 0.5)));
      ctx.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(t * 3 + e.phase));
      ctx.fillStyle = e.color;
      ctx.shadowColor = e.color; ctx.shadowBlur = 10;
      const gap = e.size * 2.2;
      ctx.beginPath(); ctx.ellipse(e.x - gap / 2, e.y, e.size, e.size * 0.6, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(e.x + gap / 2, e.y, e.size, e.size * 0.6, 0, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;

    // vignette
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(60,0,8,0.45)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);

    this.raf = requestAnimationFrame(this.frame);
  };
}
