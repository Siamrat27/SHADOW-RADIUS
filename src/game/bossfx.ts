// Purely visual boss effects: shockwave rings, ground cracks / scorch marks, slash arcs, afterimages,
// screen flashes, the boss intro title card, danger vignette and the boss HP bar.
// Nothing here touches hitboxes or damage.
import type { Monster } from './monster';
import { rand } from './world';

interface Ring { x: number; y: number; r: number; max: number; life: number; total: number; color: string; width: number; }
interface Decal { x: number; y: number; r: number; life: number; total: number; kind: 'crack' | 'scorch'; color: string; rays: number[][]; }
interface Slash { x: number; y: number; ang: number; r: number; span: number; life: number; total: number; color: string; width: number; }
interface Ghost { x: number; y: number; r: number; life: number; total: number; color: string; }

export interface FxState {
  rings: Ring[];
  decals: Decal[];
  slashes: Slash[];
  ghosts: Ghost[];
  flash: number; flashColor: string;
  /** Boss intro title card. */
  intro: number; introName: string; introSub: string; introColor: string;
}

export function createFx(): FxState {
  return { rings: [], decals: [], slashes: [], ghosts: [], flash: 0, flashColor: '#fff', intro: 0, introName: '', introSub: '', introColor: '#ff4d5e' };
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
      ctx.globalAlpha = a;
      ctx.strokeStyle = 'rgba(8,5,3,0.9)'; ctx.lineWidth = 0.13; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const pts of d.rays) {
        ctx.beginPath(); ctx.moveTo(d.x + pts[0], d.y + pts[1]);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(d.x + pts[i], d.y + pts[i + 1]);
        ctx.stroke();
      }
      // glowing magma in the fresh cracks
      const hot = Math.max(0, (d.life - (d.total - 1.6)) / 1.6);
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

/** Rings, slashes and afterimages, drawn over the monsters. */
export function drawAirFx(ctx: CanvasRenderingContext2D, fx: FxState) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const g of fx.ghosts) {
    ctx.globalAlpha = (g.life / g.total) * 0.45;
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
    const size = Math.round(Math.min(64, w / 12));
    ctx.font = `${size}px "Black Ops One", Impact, system-ui, sans-serif`;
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
export function drawBossBar(ctx: CanvasRenderingContext2D, b: Monster, stage: number, trail: number, cx: number, top: number, width: number, marks: number[]) {
  const now = performance.now();
  const hot = b.enraged;
  const shake = b.flash > 0 ? rand(-1.5, 1.5) : 0;
  const x = cx - width / 2 + shake, y = top + 22, bh = 18;
  const name = (b.def.title ?? b.def.name).toUpperCase();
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
  ctx.shadowColor = hot ? '#ff2a2a' : '#c4223b'; ctx.shadowBlur = 12;
  ctx.fillStyle = hot ? '#ff5a5a' : '#ffd9dd';
  ctx.fillText(`☠ ${name} ☠`, cx + shake, top + 4);
  ctx.shadowBlur = 0;
  // bar: background, damage trail, hp
  ctx.fillStyle = '#1a0508'; ctx.fillRect(x, y, width, bh);
  const f = Math.max(0, b.hp / b.maxHp), tf = Math.max(f, trail / b.maxHp);
  ctx.fillStyle = 'rgba(255,230,200,0.85)'; ctx.fillRect(x, y, width * tf, bh);
  const g = ctx.createLinearGradient(0, y, 0, y + bh);
  g.addColorStop(0, hot ? '#ff4a3a' : '#e0304a'); g.addColorStop(0.5, hot ? '#c4120e' : '#9e1428'); g.addColorStop(1, hot ? '#6a0505' : '#4a0610');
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
  ctx.fillText(hot ? `STAGE ${stage} · ${b.kind === 'mirth' ? 'ALL IN' : b.kind === 'sol' ? 'SOLAR FLARE' : 'BLOODLUST'}` : `STAGE ${stage}`, cx + shake, y + bh + 6);
}
