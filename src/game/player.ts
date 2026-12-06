// The player: stats, movement, dash, shooting, taking damage and drawing.
import { audio } from '../audio';
import type { PlayerStats } from './card';
import { BRUTE_KNOCKBACK, DROPS, MAP_SIZE, PLAYER_BASE, PLAYER_SKILL, START } from './config';
import type { Input } from './input';
import { PR, World, clamp, rand } from './world';

export interface Player extends PlayerStats {
  x: number; y: number; hp: number;
  iframes: number; fireCd: number;
  dashCd: number; dashT: number; dashVx: number; dashVy: number;
  /** Rail Cannon (E) cooldown left, seconds. */
  skillCd: number;
  /** Item buffs: seconds left of the shield and of the speed boost. */
  shieldT: number; hasteT: number;
  kbT: number; kbVx: number; kbVy: number;
  aimX: number; aimY: number;
}

export interface Bullet { x: number; y: number; vx: number; vy: number; dist: number; maxDist: number; dmg: number; pierce: number; hit: Set<number>;
  /** Rail Cannon shot: wider hitbox, drawn as a beam. */
  rail?: boolean; }

export function createPlayer(): Player {
  return {
    x: START.x + 0.5, y: START.y + 0.5, hp: PLAYER_BASE.hp,
    maxHp: PLAYER_BASE.hp, speed: PLAYER_BASE.speed, dmg: PLAYER_BASE.dmg, fireRate: PLAYER_BASE.fireRate,
    bulletSpeed: PLAYER_BASE.bulletSpeed, bulletRange: PLAYER_BASE.bulletRange, vision: PLAYER_BASE.vision,
    dashCooldown: PLAYER_BASE.dashCooldown, multishot: PLAYER_BASE.multishot, pierce: PLAYER_BASE.pierce,
    iframes: 0, fireCd: 0, dashCd: 0, skillCd: 0, shieldT: 0, hasteT: 0, dashT: 0, dashVx: 0, dashVy: 0, kbT: 0, kbVx: 0, kbVy: 0,
    aimX: 1, aimY: 0,
  };
}

/**
 * Moves, dashes and shoots. `aimDx/aimDy` is the cursor offset from the player in tiles.
 * New bullets are pushed into `bullets`.
 */
export function updatePlayer(w: World, input: Input, aimDx: number, aimDy: number, dt: number, bullets: Bullet[]) {
  const p = w.p;
  const al = Math.hypot(aimDx, aimDy);
  if (al > 0.01) { p.aimX = aimDx / al; p.aimY = aimDy / al; }

  // movement (8 directions, diagonals normalized)
  const axis = input.axis();
  const ml = Math.hypot(axis.x, axis.y);
  const mx = ml ? axis.x / ml : 0, my = ml ? axis.y / ml : 0;
  p.dashCd -= dt; p.iframes -= dt; p.fireCd -= dt; p.skillCd -= dt; p.shieldT -= dt; p.hasteT -= dt;

  // Shift: dash 1 tile toward the movement direction (or the cursor when standing still)
  if ((input.consume('ShiftLeft') || input.consume('ShiftRight')) && p.dashCd <= 0 && p.kbT <= 0) {
    const dx = ml ? mx : p.aimX, dy = ml ? my : p.aimY;
    const v = PLAYER_BASE.dashDist / PLAYER_BASE.dashTime;
    p.dashT = PLAYER_BASE.dashTime; p.dashVx = dx * v; p.dashVy = dy * v;
    p.dashCd = p.dashCooldown;
    audio.sfx('dash');
    for (let i = 0; i < 8; i++) w.particles.push({ x: p.x, y: p.y, vx: -dx * rand(1, 4) + rand(-1, 1), vy: -dy * rand(1, 4) + rand(-1, 1), life: 0.3, max: 0.3, color: '#7cf', size: 0.08 });
  }
  if (p.dashT > 0) { p.dashT -= dt; p.x += p.dashVx * dt; p.y += p.dashVy * dt; }
  else if (p.kbT > 0) { p.kbT -= dt; p.x += p.kbVx * dt; p.y += p.kbVy * dt; }
  else {
    const sp = p.speed * (p.hasteT > 0 ? DROPS.haste.mult : 1);
    p.x += mx * sp * dt; p.y += my * sp * dt;
    if (p.hasteT > 0 && ml && Math.random() < 0.5) w.particles.push({ x: p.x - mx * 0.3, y: p.y - my * 0.3 + 0.2, vx: -mx + rand(-0.5, 0.5), vy: -my + rand(-0.5, 0.5), life: 0.3, max: 0.3, color: '#ffd23c', size: 0.09 });
  }
  p.x = clamp(p.x, PR, MAP_SIZE - PR);
  p.y = clamp(p.y, PR, MAP_SIZE - PR);

  // E: Rail Cannon — heavy shot that pierces everything
  if (input.consume('KeyE') && p.skillCd <= 0) {
    const S = PLAYER_SKILL, a = Math.atan2(p.aimY, p.aimX);
    p.skillCd = S.cooldown;
    bullets.push({
      x: p.x + Math.cos(a) * 0.5, y: p.y + Math.sin(a) * 0.5,
      vx: Math.cos(a) * S.speed, vy: Math.sin(a) * S.speed,
      dist: 0, maxDist: S.range, dmg: Math.round(p.dmg * S.dmgMult), pierce: Infinity, hit: new Set(), rail: true,
    });
    p.kbT = 0.08; p.kbVx = -Math.cos(a) * 6; p.kbVy = -Math.sin(a) * 6; // recoil
    w.shake = Math.max(w.shake, 0.3);
    audio.sfx('rail');
    for (let i = 0; i < 18; i++) w.particles.push({ x: p.x + Math.cos(a) * 0.6, y: p.y + Math.sin(a) * 0.6, vx: Math.cos(a + rand(-0.6, 0.6)) * rand(2, 8), vy: Math.sin(a + rand(-0.6, 0.6)) * rand(2, 8), life: 0.35, max: 0.35, color: i % 2 ? '#9ff' : '#fff', size: 0.12 });
  }

  // hold left click: shoot toward the cursor
  if (input.mouseDown && p.fireCd <= 0) {
    p.fireCd = 1 / p.fireRate;
    audio.sfx('shoot', 0.05);
    const base = Math.atan2(p.aimY, p.aimX);
    const spread = 0.14;
    for (let i = 0; i < p.multishot; i++) {
      const a = base + (i - (p.multishot - 1) / 2) * spread;
      bullets.push({
        x: p.x + Math.cos(a) * 0.45, y: p.y + Math.sin(a) * 0.45,
        vx: Math.cos(a) * p.bulletSpeed, vy: Math.sin(a) * p.bulletSpeed,
        dist: 0, maxDist: p.bulletRange, dmg: p.dmg, pierce: p.pierce, hit: new Set(),
      });
    }
  }
}

/** Applies damage unless the player is dashing or still invulnerable. Returns true if it landed. */
export function damagePlayer(w: World, dmg: number, fromX: number, fromY: number, knockback: boolean): boolean {
  const p = w.p;
  if (p.dashT > 0 || p.iframes > 0) return false;
  if (p.shieldT > 0) { // item shield blocks the hit
    p.iframes = 0.25;
    w.addText(p.x, p.y - 0.6, 'BLOCK', '#8ff4ff');
    w.burst(p.x, p.y, '#8ff4ff', 6);
    audio.sfx('hit', 0.1);
    return false;
  }
  p.hp -= dmg;
  p.iframes = PLAYER_BASE.iframes;
  w.shake = Math.max(w.shake, 0.25);
  w.addText(p.x, p.y - 0.6, '-' + dmg, '#ff5a5a');
  w.burst(p.x, p.y, '#ff5a5a', 8);
  audio.sfx('hurt', 0.1);
  if (knockback) {
    let kx = p.x - fromX, ky = p.y - fromY;
    const l = Math.hypot(kx, ky) || 1; kx /= l; ky /= l;
    const v = BRUTE_KNOCKBACK.dist / BRUTE_KNOCKBACK.time;
    p.kbT = BRUTE_KNOCKBACK.time; p.kbVx = kx * v; p.kbVy = ky * v;
    w.shake = Math.max(w.shake, 0.4);
  }
  return true;
}

export function drawPlayer(ctx: CanvasRenderingContext2D, p: Player) {
  const blink = p.iframes > 0 && Math.floor(performance.now() / 60) % 2 === 0;
  // dash cooldown ring
  if (p.dashCd > 0) {
    ctx.strokeStyle = 'rgba(120,200,255,0.5)'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.dashCd / p.dashCooldown)); ctx.stroke();
  }
  // item shield bubble (flickers in its last 2 s)
  if (p.shieldT > 0 && (p.shieldT > 2 || Math.floor(performance.now() / 120) % 2 === 0)) {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
    ctx.fillStyle = `rgba(120,230,255,${0.12 + 0.08 * pulse})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.35, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(160,245,255,${0.6 + 0.3 * pulse})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.35, 0, 7); ctx.stroke();
  }
  ctx.globalAlpha = blink ? 0.35 : 1;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 0.28, PR, PR * 0.45, 0, 0, 7); ctx.fill();
  // gun
  ctx.strokeStyle = '#cfd8e6'; ctx.lineWidth = 0.16; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(p.x + p.aimX * 0.15, p.y + p.aimY * 0.15); ctx.lineTo(p.x + p.aimX * 0.62, p.y + p.aimY * 0.62); ctx.stroke();
  // body
  ctx.fillStyle = p.dashT > 0 ? '#bfe8ff' : '#3d8fe0';
  ctx.beginPath(); ctx.arc(p.x, p.y, PR, 0, 7); ctx.fill();
  ctx.strokeStyle = '#0d2a4a'; ctx.lineWidth = 0.06; ctx.stroke();
  ctx.fillStyle = '#9fd0ff'; ctx.beginPath(); ctx.arc(p.x + p.aimX * 0.13, p.y + p.aimY * 0.13, PR * 0.45, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
}
