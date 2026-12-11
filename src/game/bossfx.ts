// Purely visual boss effects: shockwave rings, ground cracks / scorch marks, slash arcs, afterimages,
// screen flashes, the boss intro title card, danger vignette and the boss HP bar.
// Nothing here touches hitboxes or damage.
import type { Monster } from './monster';
import { rand } from './world';

interface Ring { x: number; y: number; r: number; max: number; life: number; total: number; color: string; width: number; }
interface Decal { x: number; y: number; r: number; life: number; total: number; kind: 'crack' | 'scorch'; color: string; rays: number[][]; }
interface Slash { x: number; y: number; ang: number; r: number; span: number; life: number; total: number; color: string; width: number; }
interface Ghost { x: number; y: number; r: number; life: number; total: number; color: string; }

/**
 * Rich particles: `glow` (additive soft light that cools through a palette), `smoke` (dark, grows, drifts up),
 * `ember` (tiny flickering spark that rises), `streak` (a spark line along its velocity),
 * `debris` (a chunk thrown up with gravity that lands and fades), `shard` (a spinning sliver of light).
 */
export type VKind = 'glow' | 'smoke' | 'ember' | 'streak' | 'debris' | 'shard';
export interface Vfx {
  k: VKind; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; total: number; size: number; grow: number; drag: number; pal: string[]; rot: number; vr: number;
}
/** A brief pool of light on the ground, drawn over the fog (explosions light up the dark). */
interface Light { x: number; y: number; r: number; life: number; total: number; color: string; a: number }

/** Palettes go hot → cold (index 0 at birth, last at death). */
export const PAL = {
  fire: ['#ffe9a0', '#ffc24a', '#ff8a1a', '#f05010', '#c0280a', '#5a1004'],
  hell: ['#ffd27a', '#ff8a1a', '#ff4a10', '#b0180a', '#4a0804'],
  ice: ['#c8ecff', '#8fd8ff', '#5ab0f0', '#3a7ee0', '#1a3a80'],
  holy: ['#fff0b0', '#ffd96a', '#ffbc3a', '#f08a20', '#a05a10'],
  void: ['#d8b0ff', '#a868ff', '#7a3ae0', '#5a20c0', '#1a0640'],
  soul: ['#b0fff0', '#6af8d8', '#38d0b0', '#20a080', '#0a3028'],
  blood: ['#ffa0a0', '#ff5a5a', '#ff2a3a', '#a00818', '#3a0006'],
  toxic: ['#e0ff9a', '#b0ff6a', '#7dff4a', '#2aa020', '#0a3a08'],
  steel: ['#ffe0a0', '#ffc070', '#f09040', '#c07030', '#402010'],
  candy: ['#ffb0e8', '#ff80d8', '#ff4ac0', '#c020a0', '#400a3a'],
};
export type PalName = keyof typeof PAL;
/** Each boss's palette, for shared effects (aura, death). */
export const BOSS_PAL: Record<string, PalName> = { juggernaut: 'steel', warden: 'void', reaper: 'soul', sol: 'holy', luna: 'ice', wraith: 'ice', pyre: 'fire', mirth: 'candy', aurael: 'holy' };
const tints = new Map<string, string[]>();
/** A palette of one colour (projectile wakes keep the shot's own colour so it stays readable). */
export function tint(color: string): string[] {
  let t = tints.get(color);
  if (!t) { t = [color, color, color]; tints.set(color, t); }
  return t;
}

export interface FxState {
  rings: Ring[];
  decals: Decal[];
  slashes: Slash[];
  ghosts: Ghost[];
  vfx: Vfx[];
  lights: Light[];
  /** Camera punch (zoom kick on heavy hits), decays fast. */
  punch: number;
  flash: number; flashColor: string;
  /** Boss intro title card. */
  intro: number; introName: string; introSub: string; introColor: string;
}

export function createFx(): FxState {
  return { rings: [], decals: [], slashes: [], ghosts: [], vfx: [], lights: [], punch: 0, flash: 0, flashColor: '#fff', intro: 0, introName: '', introSub: '', introColor: '#ff4d5e' };
}

export const INTRO_TIME = 2.6;

export function fxRing(fx: FxState, x: number, y: number, max: number, color: string, life = 0.5, width = 0.18) {
  if (fx.rings.length > 40) fx.rings.shift();
  fx.rings.push({ x, y, r: 0, max, life, total: life, color, width });
}

export function fxDecal(fx: FxState, x: number, y: number, r: number, kind: 'crack' | 'scorch', color = 'rgba(10,6,4,0.75)', life = 7) {
  if (fx.decals.length > 30) fx.decals.shift();
  const rays: number[][] = [];
  if (kind === 'crack') {
    const n = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      let a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3), d = 0;
      const pts = [0, 0];
      while (d < r) { d += rand(0.35, 0.8); a += rand(-0.45, 0.45); pts.push(Math.cos(a) * Math.min(d, r), Math.sin(a) * Math.min(d, r)); }
      rays.push(pts);
    }
  }
  fx.decals.push({ x, y, r, life, total: life, kind, color, rays });
}

export function fxSlash(fx: FxState, x: number, y: number, ang: number, r: number, span: number, color: string, life = 0.28, width = 0.5) {
  fx.slashes.push({ x, y, ang, r, span, life, total: life, color, width });
}

export function fxGhost(fx: FxState, x: number, y: number, r: number, color: string, life = 0.3) {
  if (fx.ghosts.length > 40) fx.ghosts.shift();
  fx.ghosts.push({ x, y, r, life, total: life, color });
}

export function fxFlash(fx: FxState, color: string, amount: number) {
  if (amount >= fx.flash) { fx.flash = amount; fx.flashColor = color; }
}

// ------------------------------------------------------------------ rich particles
const VFX_MAX = 900;
/** Adds one rich particle. */
export function fxV(fx: FxState, k: VKind, x: number, y: number, o: Partial<Vfx> & { pal?: string[] } = {}) {
  if (fx.vfx.length >= VFX_MAX) fx.vfx.splice(0, fx.vfx.length - VFX_MAX + 1);
  const life = o.life ?? 0.6;
  fx.vfx.push({ k, x, y, z: o.z ?? 0, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, life, total: life, size: o.size ?? 0.4, grow: o.grow ?? 0,
    drag: o.drag ?? 2, pal: o.pal ?? PAL.fire, rot: o.rot ?? Math.random() * 7, vr: o.vr ?? rand(-6, 6) });
}

export function fxLight(fx: FxState, x: number, y: number, r: number, color: string, life = 0.5, a = 0.55) {
  if (fx.lights.length > 40) fx.lights.shift();
  fx.lights.push({ x, y, r, life, total: life, color, a });
}

/** Zoom kick for heavy impacts (0..1). */
export function fxPunch(fx: FxState, amount: number) { fx.punch = Math.max(fx.punch, Math.min(1, amount)); }

/**
 * A full explosion: a fireball of glows, spark streaks, smoke that lingers, flung debris, a light pool
 * and a shockwave ring. `r` is the blast radius in tiles.
 */
export function fxExplode(fx: FxState, x: number, y: number, r: number, pal: PalName = 'fire', o: { debris?: number; smoke?: number; sparks?: number; ring?: boolean; light?: boolean; up?: number } = {}) {
  const P = PAL[pal];
  const n = Math.round(8 + r * 7);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(0.5, 2.6) * r;
    fxV(fx, 'glow', x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2, { vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 - (o.up ?? 0.6) * r, life: rand(0.35, 0.75), size: rand(0.45, 0.9) * (0.6 + r * 0.35), grow: -0.3, drag: 4, pal: P });
  }
  const sp = o.sparks ?? Math.round(6 + r * 5);
  for (let i = 0; i < sp; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(5, 11) * (0.6 + r * 0.25);
    fxV(fx, 'streak', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.25, 0.5), size: rand(0.05, 0.09), drag: 3.5, pal: P });
  }
  const sm = o.smoke ?? Math.round(3 + r * 2);
  for (let i = 0; i < sm; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * r * 0.7;
    fxV(fx, 'smoke', x + Math.cos(a) * d, y + Math.sin(a) * d, { vx: Math.cos(a) * rand(0.3, 1.2), vy: Math.sin(a) * 0.6 - rand(0.4, 1.2), life: rand(0.9, 1.6), size: rand(0.5, 0.9) * (0.6 + r * 0.3), grow: 0.9, drag: 1.2, pal: P });
  }
  const db = o.debris ?? 0;
  for (let i = 0; i < db; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(1.5, 5) * (0.6 + r * 0.2);
    fxV(fx, 'debris', x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(4, 9), life: rand(1.2, 2), size: rand(0.1, 0.24), drag: 0.6, pal: P });
  }
  if (o.light !== false) fxLight(fx, x, y, r * 2.6 + 1, P[2], 0.55, 0.6);
  if (o.ring !== false) { fxRing(fx, x, y, r * 1.7, P[1], 0.4, 0.22); fxRing(fx, x, y, r * 1.15, P[3], 0.3, 0.14); }
}

/** A column of rising flame (pillars, eruptions). */
export function fxColumn(fx: FxState, x: number, y: number, r: number, h: number, pal: PalName = 'fire', n = 10) {
  const P = PAL[pal];
  for (let i = 0; i < n; i++) {
    fxV(fx, 'glow', x + rand(-r, r) * 0.6, y + rand(-r, r) * 0.25, { vx: rand(-0.4, 0.4), vy: -rand(0.6, 1.2) * h * 2, life: rand(0.35, 0.6), size: rand(0.5, 0.9) * r, grow: -0.6, drag: 1.5, pal: P });
  }
}

/** Particles sucked in toward a point (charge-up tells). */
export function fxGather(fx: FxState, x: number, y: number, r: number, pal: PalName = 'fire', n = 2) {
  const P = PAL[pal];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, d = r * rand(0.7, 1.1), t = rand(0.3, 0.45);
    fxV(fx, Math.random() < 0.5 ? 'streak' : 'ember', x + Math.cos(a) * d, y + Math.sin(a) * d, { vx: -Math.cos(a) * d / t, vy: -Math.sin(a) * d / t, life: t, size: rand(0.05, 0.1), drag: 0, pal: P });
  }
}

export function fxIntro(fx: FxState, name: string, sub: string, color: string) {
  fx.intro = INTRO_TIME; fx.introName = name; fx.introSub = sub; fx.introColor = color;
}

export function updateFx(fx: FxState, dt: number) {
  for (const r of fx.rings) { r.life -= dt; r.r = r.max * (1 - Math.pow(r.life / r.total, 2)); }
  fx.rings = fx.rings.filter((r) => r.life > 0);
  for (const d of fx.decals) d.life -= dt;
  fx.decals = fx.decals.filter((d) => d.life > 0);
  for (const s of fx.slashes) s.life -= dt;
  fx.slashes = fx.slashes.filter((s) => s.life > 0);
  for (const g of fx.ghosts) g.life -= dt;
  fx.ghosts = fx.ghosts.filter((g) => g.life > 0);
  for (const v of fx.vfx) {
    v.life -= dt;
    const d = Math.exp(-v.drag * dt);
    v.vx *= d; v.vy *= d;
    v.x += v.vx * dt; v.y += v.vy * dt;
    v.size = Math.max(0.01, v.size + v.grow * dt);
    v.rot += v.vr * dt;
    if (v.k === 'debris') {
      if (v.z > 0 || v.vz > 0) { v.vz -= 22 * dt; v.z += v.vz * dt; if (v.z <= 0) { v.z = 0; v.vz = v.vz < -4 ? -v.vz * 0.3 : 0; v.vx *= 0.4; v.vy *= 0.4; v.vr *= 0.3; } }
    } else if (v.k === 'ember') v.vx += Math.sin(v.life * 13 + v.y) * dt * 2;
  }
  fx.vfx = fx.vfx.filter((v) => v.life > 0);
  for (const l of fx.lights) l.life -= dt;
  fx.lights = fx.lights.filter((l) => l.life > 0);
  fx.punch = Math.max(0, fx.punch - dt * 4);
  fx.flash = Math.max(0, fx.flash - dt * 2.5);
  fx.intro = Math.max(0, fx.intro - dt);
}

// ------------------------------------------------------------------ world-space drawing
/** Cracks and scorch marks, drawn right after the ground. */
export function drawGroundFx(ctx: CanvasRenderingContext2D, fx: FxState) {
  for (const d of fx.decals) {
    const a = Math.min(1, d.life / 1.5) * 0.9;
    if (d.kind === 'scorch') {
      const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r);
      g.addColorStop(0, d.color); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = a; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill();
    } else {
      ctx.globalAlpha = a * 0.6;
      ctx.strokeStyle = 'rgba(20,12,6,0.9)'; ctx.lineWidth = 0.08; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const pts of d.rays) {
        ctx.beginPath(); ctx.moveTo(d.x + pts[0], d.y + pts[1]);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(d.x + pts[i], d.y + pts[i + 1]);
        ctx.stroke();
      }
      // glowing magma in the fresh cracks
      const hot = Math.max(0, (d.life - (d.total - 2.4)) / 2.4);
      if (hot > 0) {
        ctx.strokeStyle = d.color; ctx.lineWidth = 0.05; ctx.globalAlpha = hot;
        for (const pts of d.rays) {
          ctx.beginPath(); ctx.moveTo(d.x + pts[0], d.y + pts[1]);
          for (let i = 2; i < pts.length; i += 2) ctx.lineTo(d.x + pts[i], d.y + pts[i + 1]);
          ctx.stroke();
        }
      }
    }
  }
  ctx.globalAlpha = 1;
}

// Soft round sprites, one per colour, drawn with drawImage (far cheaper than a gradient per particle).
const sprites = new Map<string, CanvasImageSource>();
function sprite(color: string, soft = true): CanvasImageSource {
  const key = color + (soft ? 's' : 'h');
  let c = sprites.get(key);
  if (!c) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    if (soft) { gr.addColorStop(0, color); gr.addColorStop(0.2, color); gr.addColorStop(0.55, color + '66'); gr.addColorStop(1, color + '00'); }
    else { gr.addColorStop(0, color); gr.addColorStop(0.7, color); gr.addColorStop(1, color + '00'); }
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    sprites.set(key, cv); c = cv;
  }
  return c;
}
const palAt = (p: string[], k: number) => p[Math.min(p.length - 1, Math.floor((1 - k) * p.length))];

/** Rich particles: smoke and debris with normal blending, the rest additive. */
function drawVfx(ctx: CanvasRenderingContext2D, fx: FxState) {
  if (!fx.vfx.length) return;
  // smoke (under the light)
  for (const v of fx.vfx) {
    if (v.k !== 'smoke') continue;
    const k = v.life / v.total, a = Math.min(1, (1 - k) * 5) * k * 0.55;
    ctx.globalAlpha = a;
    const s = v.size;
    ctx.drawImage(sprite(v.pal === PAL.ice ? '#3a4a5a' : v.pal === PAL.holy ? '#6a5a40' : v.pal === PAL.void ? '#1a0a2a' : '#1a1210'), v.x - s, v.y - s, s * 2, s * 2);
  }
  // debris: shadow + chunk
  for (const v of fx.vfx) {
    if (v.k !== 'debris') continue;
    const k = Math.min(1, v.life / 0.5);
    ctx.globalAlpha = 0.35 * k; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(v.x, v.y, v.size, v.size * 0.5, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = k;
    ctx.save(); ctx.translate(v.x, v.y - v.z); ctx.rotate(v.rot);
    ctx.fillStyle = '#2a1a14';
    ctx.beginPath(); ctx.moveTo(-v.size, -v.size * 0.4); ctx.lineTo(-v.size * 0.2, -v.size); ctx.lineTo(v.size, -v.size * 0.3); ctx.lineTo(v.size * 0.5, v.size * 0.8); ctx.lineTo(-v.size * 0.6, v.size * 0.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = v.pal[3]; ctx.lineWidth = 0.03; ctx.globalAlpha = k * Math.min(1, v.life / v.total * 1.5); ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const v of fx.vfx) {
    const k = v.life / v.total;
    if (v.k === 'glow') {
      ctx.globalAlpha = Math.min(1, k * 1.6) * 0.62;
      const s = v.size;
      ctx.drawImage(sprite(palAt(v.pal, k)), v.x - s, v.y - s, s * 2, s * 2);
    } else if (v.k === 'ember') {
      ctx.globalAlpha = k * (0.6 + 0.4 * Math.sin(v.life * 40 + v.x * 9));
      const s = v.size * 2.2;
      ctx.drawImage(sprite(palAt(v.pal, k * 0.6), false), v.x - s, v.y - s, s * 2, s * 2);
    } else if (v.k === 'streak') {
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.strokeStyle = palAt(v.pal, k * 0.7); ctx.lineWidth = v.size; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(v.x - v.vx * 0.05, v.y - v.vy * 0.05); ctx.lineTo(v.x, v.y); ctx.stroke();
    } else if (v.k === 'shard') {
      ctx.globalAlpha = k;
      ctx.save(); ctx.translate(v.x, v.y - v.z); ctx.rotate(v.rot);
      ctx.fillStyle = palAt(v.pal, k * 0.5);
      ctx.beginPath(); ctx.moveTo(0, -v.size * 1.6); ctx.lineTo(v.size * 0.4, 0); ctx.lineTo(0, v.size * 1.6); ctx.lineTo(-v.size * 0.4, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** Light pools: call in world space after the fog, so blasts light up the dark around them. */
export function drawLightFx(ctx: CanvasRenderingContext2D, fx: FxState) {
  if (!fx.lights.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const l of fx.lights) {
    const k = l.life / l.total;
    ctx.globalAlpha = l.a * k * k;
    const r = l.r * (0.85 + 0.15 * (1 - k));
    ctx.drawImage(sprite(l.color), l.x - r, l.y - r, r * 2, r * 2);
  }
  ctx.restore();
}

/** Rings, slashes, afterimages and rich particles, drawn over the monsters. */
export function drawAirFx(ctx: CanvasRenderingContext2D, fx: FxState) {
  drawVfx(ctx, fx);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const g of fx.ghosts) {
    ctx.globalAlpha = (g.life / g.total) * 0.3;
    ctx.fillStyle = g.color;
    ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, 7); ctx.fill();
  }
  for (const r of fx.rings) {
    const k = r.life / r.total;
    ctx.globalAlpha = k;
    ctx.strokeStyle = r.color; ctx.lineWidth = r.width * (0.4 + k);
    ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.01, r.r), 0, 7); ctx.stroke();
    ctx.globalAlpha = k * 0.35; ctx.lineWidth = r.width * 3 * k;
    ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.01, r.r * 0.94), 0, 7); ctx.stroke();
  }
  for (const s of fx.slashes) {
    const k = s.life / s.total, grow = 1 - k;
    ctx.globalAlpha = k;
    ctx.strokeStyle = s.color; ctx.lineCap = 'round';
    const a0 = s.ang - s.span / 2, a1 = s.ang - s.span / 2 + s.span * Math.min(1, grow * 2.2);
    for (const [rr, lw] of [[s.r, s.width], [s.r * 0.9, s.width * 0.6], [s.r * 0.78, s.width * 0.3]]) {
      ctx.lineWidth = lw * (0.3 + k);
      ctx.beginPath(); ctx.arc(s.x, s.y, rr, a0, a1); ctx.stroke();
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ screen-space drawing
/** Danger vignette during boss fights, screen flash and the intro letterbox. Call after the fog. */
export function drawScreenFx(ctx: CanvasRenderingContext2D, fx: FxState, w: number, h: number, boss: Monster | null, eclipse: boolean) {
  const now = performance.now();
  if (boss) {
    const hot = boss.enraged;
    const pulse = 0.5 + 0.5 * Math.sin(now / (hot ? 140 : 420));
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
    vg.addColorStop(0, 'rgba(90,0,10,0)');
    vg.addColorStop(1, `rgba(${hot ? 150 : 90},0,10,${(hot ? 0.38 : 0.22) + 0.12 * pulse})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
  }
  if (eclipse) { // the sky darkens while the twins merge
    ctx.fillStyle = 'rgba(10,5,20,0.35)'; ctx.fillRect(0, 0, w, h);
  }
  if (fx.flash > 0) {
    ctx.globalAlpha = Math.min(0.85, fx.flash);
    ctx.fillStyle = fx.flashColor; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
  if (fx.intro > 0) {
    const t = INTRO_TIME - fx.intro; // 0 → INTRO_TIME
    const inK = Math.min(1, t / 0.35), outK = Math.min(1, fx.intro / 0.45), k = Math.min(inK, outK);
    const bar = h * 0.11 * k;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, bar); ctx.fillRect(0, h - bar, w, bar);
    ctx.globalAlpha = k;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const y = h * 0.62;
    // red streak behind the name
    const sg = ctx.createLinearGradient(0, 0, w, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(0.5, 'rgba(120,0,15,0.75)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, y - 46, w, 92);
    let size = Math.round(Math.min(64, w / 12));
    ctx.font = `${size}px "Black Ops One", Impact, system-ui, sans-serif`;
    const tw = ctx.measureText(fx.introName).width;
    if (tw > w * 0.9) { size = Math.floor(size * (w * 0.9) / tw); ctx.font = `${size}px "Black Ops One", Impact, system-ui, sans-serif`; } // long names (Challenge pairs) shrink to fit
    const spread = Math.max(0, 1 - t / 0.6) * 18; // letters slam together
    ctx.shadowColor = fx.introColor; ctx.shadowBlur = 24;
    ctx.fillStyle = '#000'; ctx.fillText(fx.introName, w / 2 + 4, y + 4);
    ctx.fillStyle = fx.introColor; ctx.fillText(fx.introName, w / 2 + rand(-spread, spread), y);
    ctx.shadowBlur = 0;
    ctx.font = 'italic 600 17px system-ui, sans-serif'; ctx.fillStyle = '#e9e4dc';
    ctx.fillText(fx.introSub, w / 2, y + size * 0.72);
    ctx.globalAlpha = 1;
  }
}

/** Ornate boss HP bar. `trail` is the lagging HP value (shows recent damage). */
export function drawBossBar(ctx: CanvasRenderingContext2D, b: Monster, stage: string, trail: number, cx: number, top: number, width: number, marks: number[]) {
  const now = performance.now();
  const hot = b.enraged;
  const shake = b.flash > 0 ? rand(-1.5, 1.5) : 0;
  const x = cx - width / 2 + shake, y = top + 22, bh = 18;
  const name = (b.def.title ?? b.def.name).toUpperCase();
  const holy = b.kind === 'aurael' && b.aurael?.phase === 1 && b.aurael.act !== 'fall'; // the Seraph's bar is gold
  // backing plate with spiked ends
  ctx.fillStyle = 'rgba(6,4,6,0.85)';
  ctx.beginPath();
  ctx.moveTo(x - 26, y + bh / 2); ctx.lineTo(x - 8, y - 14); ctx.lineTo(x + width + 8, y - 14);
  ctx.lineTo(x + width + 26, y + bh / 2); ctx.lineTo(x + width + 8, y + bh + 12); ctx.lineTo(x - 8, y + bh + 12);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = hot ? `rgba(255,40,60,${0.7 + 0.3 * Math.sin(now / 90)})` : 'rgba(196,34,59,0.75)'; ctx.lineWidth = 1.5; ctx.stroke();
  // name
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '17px "Black Ops One", Impact, system-ui, sans-serif';
  ctx.shadowColor = holy ? '#ffd96a' : hot ? '#ff2a2a' : '#c4223b'; ctx.shadowBlur = 12;
  ctx.fillStyle = holy ? '#fff2c8' : hot ? '#ff5a5a' : '#ffd9dd';
  ctx.fillText(holy ? `✦ ${name} ✦` : `☠ ${name} ☠`, cx + shake, top + 4);
  ctx.shadowBlur = 0;
  // bar: background, damage trail, hp
  ctx.fillStyle = '#1a0508'; ctx.fillRect(x, y, width, bh);
  const f = Math.max(0, b.hp / b.maxHp), tf = Math.max(f, trail / b.maxHp);
  ctx.fillStyle = 'rgba(255,230,200,0.85)'; ctx.fillRect(x, y, width * tf, bh);
  const g = ctx.createLinearGradient(0, y, 0, y + bh);
  if (holy) { g.addColorStop(0, hot ? '#fff0a0' : '#ffe9a8'); g.addColorStop(0.5, hot ? '#ffb02a' : '#e8b84a'); g.addColorStop(1, hot ? '#a05a10' : '#8a6420'); }
  else { g.addColorStop(0, hot ? '#ff4a3a' : '#e0304a'); g.addColorStop(0.5, hot ? '#c4120e' : '#9e1428'); g.addColorStop(1, hot ? '#6a0505' : '#4a0610'); }
  ctx.fillStyle = g; ctx.fillRect(x, y, width * f, bh);
  if (hot) { // flickering flames along the bar
    for (let i = 0; i < 14; i++) {
      const fx = x + (i / 14) * width * f, fh = 4 + 5 * Math.abs(Math.sin(now / 80 + i * 1.7));
      ctx.fillStyle = `rgba(255,${120 + 60 * Math.sin(i + now / 120)},40,0.55)`;
      ctx.fillRect(fx, y - fh + 2, width / 20, fh);
    }
  }
  // gloss + phase marks (Bloodlust / Eclipse thresholds)
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, width * f, bh * 0.4);
  for (const mk of marks) {
    const mx = x + width * mk;
    ctx.fillStyle = mk * b.maxHp > b.hp ? 'rgba(255,255,255,0.25)' : '#ffd27a';
    ctx.fillRect(mx - 1, y - 3, 2, bh + 6);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, width - 1, bh - 1);
  ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = '#fff';
  ctx.fillText(`${Math.max(0, Math.ceil(b.hp - 0.01)).toLocaleString()} / ${b.maxHp.toLocaleString()}`, cx + shake, y + bh / 2 + 1);
  ctx.font = '600 10px system-ui, sans-serif'; ctx.fillStyle = hot ? '#ff6b6b' : '#a99';
  ctx.fillText(hot ? `${stage} · ${b.kind === 'mirth' ? 'ALL IN' : b.kind === 'sol' ? 'SOLAR FLARE' : b.kind === 'aurael' ? (b.aurael?.phase === 2 ? 'PARADISE LOST' : 'CHOIR OF HEAVEN') : 'BLOODLUST'}` : stage, cx + shake, y + bh + 6);
}
