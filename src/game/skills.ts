// Class skills (E) other than the Gunner's Rail Cannon, and the class passives that act on the world:
// Vanguard Shockwave, Ranger Volley, Lantern Keeper Flash and Radiance.
import { audio } from '../audio';
import { fxFlash, fxRing } from './bossfx';
import { CLASSES, MAP_SIZE, STATUS } from './config';
import type { Monster } from './monster';
import { World, clamp, rand } from './world';

/** What the skills need from the Game. */
export interface SkillHost extends World {
  /** Damages a monster the way card effects do (respects shields, kills it at 0). */
  zap(m: Monster, dmg: number, color: string): boolean;
  /** The light radius right now. */
  readonly light: number;
}

interface Arrow { x: number; y: number; t: number }
interface Volley { x: number; y: number; delay: number; left: number; cd: number; arrows: Arrow[] }

/** Short HUD label for each class's skill. */
export const SKILL_LABEL: Record<string, string> = { rail: 'RAIL', shockwave: 'WAVE', volley: 'VOLLEY', flash: 'FLASH' };

/** Stops a monster for `t` s (bosses: slowed by half instead). */
function stun(m: Monster, t: number) {
  const s = m.def.boss ? STATUS.frost.bossMult : 1;
  m.slow = Math.max(m.slowT > 0 ? m.slow : 0, s);
  m.slowT = Math.max(m.slowT, t);
}

export class ClassKit {
  private volleys: Volley[] = [];
  private radCd = 1;
  constructor(private w: SkillHost) {}

  clear() { this.volleys = []; }

  cast() {
    const w = this.w, p = w.p;
    if (p.cls === 'vanguard') this.shockwave();
    else if (p.cls === 'ranger') {
      const V = CLASSES.ranger.skill, d = Math.min(p.aimDist, V.range);
      const x = clamp(p.x + p.aimX * d, 1, MAP_SIZE - 1), y = clamp(p.y + p.aimY * d, 1, MAP_SIZE - 1);
      this.volleys.push({ x, y, delay: V.delay, left: V.arrows, cd: 0, arrows: [] });
      for (let i = 0; i < 10; i++) w.particles.push({ x: p.x, y: p.y - 0.2, vx: p.aimX * rand(2, 6) + rand(-1, 1), vy: -rand(4, 8), life: 0.35, max: 0.35, color: '#c8ffb0', size: 0.1 });
      audio.sfx('shoot');
    } else if (p.cls === 'lantern') this.flash();
  }

  private shockwave() {
    const w = this.w, p = w.p, S = CLASSES.vanguard.skill;
    fxRing(w.fx, p.x, p.y, S.r, '#ffae4a', 0.45, 0.35);
    fxRing(w.fx, p.x, p.y, S.r * 0.6, '#fff1d0', 0.3, 0.2);
    w.shake = Math.max(w.shake, 0.6);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, v = rand(6, 10);
      w.particles.push({ x: p.x + Math.cos(a) * 0.5, y: p.y + Math.sin(a) * 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, color: i % 2 ? '#ffae4a' : '#ffe0a0', size: 0.14 });
    }
    audio.sfx('slam');
    for (const m of [...w.monsters]) {
      if (m.hp <= 0 || m.hidden) continue;
      const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d > S.r + m.def.radius) continue;
      w.zap(m, p.dmg * S.mult, '#ffae4a');
      stun(m, S.stun);
      if (!m.def.boss && m.kind !== 'brute') { // pushed away, harder the closer it was
        const v = S.push * 8 * (1 - 0.5 * Math.min(1, d / S.r));
        m.pvx += (dx / d) * v; m.pvy += (dy / d) * v;
      }
    }
  }

  private flash() {
    const w = this.w, p = w.p, F = CLASSES.lantern.skill, L = w.light;
    fxFlash(w.fx, '#fff6d0', 0.55);
    fxRing(w.fx, p.x, p.y, L, '#ffe9a0', 0.45, 0.3);
    fxRing(w.fx, p.x, p.y, L * 0.5, '#ffffff', 0.3, 0.2);
    w.shake = Math.max(w.shake, 0.35);
    audio.sfx('rail');
    for (const m of [...w.monsters]) {
      if (m.hp <= 0 || m.hidden || Math.hypot(m.x - p.x, m.y - p.y) > L + m.def.radius) continue;
      w.zap(m, p.dmg * F.mult, '#ffe9a0');
      stun(m, F.stun);
      for (let i = 0; i < 4; i++) w.burst(m.x, m.y, '#fff6d0', 1);
    }
  }

  update(dt: number) {
    const w = this.w, p = w.p;
    // Monsters thrown by the Shockwave glide to a stop
    for (const m of w.monsters) {
      if (!m.pvx && !m.pvy) continue;
      m.x = clamp(m.x + m.pvx * dt, 0.5, MAP_SIZE - 0.5); m.y = clamp(m.y + m.pvy * dt, 0.5, MAP_SIZE - 0.5);
      const k = Math.exp(-8 * dt); m.pvx *= k; m.pvy *= k;
      if (Math.abs(m.pvx) + Math.abs(m.pvy) < 0.05) { m.pvx = 0; m.pvy = 0; }
    }
    // Volley: after a short delay, arrows rain on the spot
    const V = CLASSES.ranger.skill;
    for (const v of this.volleys) {
      if (v.delay > 0) { v.delay -= dt; continue; }
      v.cd -= dt;
      while (v.left > 0 && v.cd <= 0) {
        v.cd += V.time / V.arrows; v.left--;
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * V.r;
        v.arrows.push({ x: v.x + Math.cos(a) * r, y: v.y + Math.sin(a) * r, t: 0.22 });
      }
      for (const ar of v.arrows) {
        if ((ar.t -= dt) > 0) continue;
        for (const m of [...w.monsters]) {
          if (m.hp > 0 && !m.hidden && Math.hypot(m.x - ar.x, m.y - ar.y) <= V.hitR + m.def.radius) w.zap(m, p.dmg * V.mult, '#c8ffb0');
        }
        for (let i = 0; i < 4; i++) w.particles.push({ x: ar.x, y: ar.y, vx: rand(-2, 2), vy: rand(-2.5, -0.5), life: 0.25, max: 0.25, color: i % 2 ? '#c8ffb0' : '#6ee07a', size: 0.08 });
      }
      v.arrows = v.arrows.filter((ar) => ar.t > 0);
    }
    if (this.volleys.some((v) => v.delay <= 0 && v.left === 0 && !v.arrows.length)) audio.sfx('hit');
    this.volleys = this.volleys.filter((v) => v.delay > 0 || v.left > 0 || v.arrows.length);
    // Radiance: the Lantern Keeper's light burns what stands in it (the rim more)
    if (p.cls === 'lantern' && (this.radCd -= dt) <= 0) {
      const R = CLASSES.lantern.radiance, L = w.light;
      this.radCd = R.every;
      for (const m of [...w.monsters]) {
        if (m.hp <= 0 || m.hidden) continue;
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        if (d > L) continue;
        w.zap(m, p.dmg * (d > L - R.band ? R.edgeMult : R.mult), '#ffe9a0');
      }
    }
  }

  /** The Volley's target circle and falling arrows. */
  draw(ctx: CanvasRenderingContext2D) {
    const V = CLASSES.ranger.skill, now = performance.now();
    for (const v of this.volleys) {
      const pulse = 0.5 + 0.3 * Math.sin(now / 80);
      ctx.strokeStyle = `rgba(160,255,140,${pulse})`; ctx.lineWidth = 0.06;
      ctx.beginPath(); ctx.arc(v.x, v.y, V.r, 0, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(110,224,122,0.12)'; ctx.beginPath(); ctx.arc(v.x, v.y, V.r, 0, 7); ctx.fill();
      ctx.lineWidth = 0.05; ctx.strokeStyle = '#e8ffe0';
      for (const ar of v.arrows) {
        const h = (ar.t / 0.22) * 3;
        ctx.beginPath(); ctx.moveTo(ar.x - 0.3, ar.y - h - 0.6); ctx.lineTo(ar.x, ar.y - h); ctx.stroke();
      }
    }
  }
}
