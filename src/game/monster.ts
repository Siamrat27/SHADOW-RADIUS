// Regular monsters (Zombie, Sprinter, Brute, Spitter, Bomber): data, AI, spawn choice, crowding and drawing.
// The boss shares the Monster shape but its AI and drawing live in boss.ts.
import { audio } from '../audio';
import { ACID, BOMBER, MAP_SIZE, MONSTERS, MonsterDef, MonsterKind, SPRINTER_DASH, UNLOCKS } from './config';
import { PR, World, clamp, rand } from './world';

export type MonsterState = 'chase' | 'windup' | 'telegraph' | 'dash' | 'recover' | 'slam' | 'fuse' | 'fade' | 'gather' | 'core' | 'stun';

export interface Monster {
  id: number; kind: MonsterKind; def: MonsterDef;
  x: number; y: number; hp: number; maxHp: number; expValue: number;
  /** ATK of this monster (def.dmg × mode multiplier). */
  dmg: number;
  faceX: number; faceY: number;
  state: MonsterState; t: number;
  atkCd: number; dashCd: number; dashHit: boolean;
  lockX: number; lockY: number;
  flash: number; wobble: number;
  // boss-only
  dashLeft: number; dashLen: number; slamCd: number; rampCd: number; enraged: boolean;
  novaCd: number; novaWarn: number; beamCd: number; beamWarn: number; beamT: number; beamAng: number; beamLen: number; beamTick: number;
  spiralT: number; spiralAng: number;
  // Hollow Reaper
  stepCd: number; veilCd: number; veiled: boolean; veilLeft: number; castT: number;
  // Eclipse Twins: Luna.link = Sol (owner of the shared HP), Sol.partner = Luna
  link: Monster | null; partner: Monster | null; hidden: boolean;
  eclipseIdx: number; coreLeft: number; coreMax: number; vuln: number;
  marks: { x: number; y: number; t: number }[];
  /** Silences this Bomber's fuse sound. */
  stopSound: (() => void) | null;
}

export function createMonster(id: number, kind: MonsterKind, x: number, y: number): Monster {
  const def = MONSTERS[kind];
  return {
    id, kind, def, x, y, hp: def.hp, maxHp: def.hp, expValue: def.exp, dmg: def.dmg, faceX: 1, faceY: 0,
    state: 'chase', t: 0, atkCd: rand(0, 0.5), dashCd: rand(0.5, 1.5), dashHit: false,
    lockX: 1, lockY: 0, flash: 0, wobble: Math.random() * 10,
    dashLeft: 0, dashLen: 0, slamCd: 0, rampCd: 0, enraged: false,
    novaCd: 0, novaWarn: 0, beamCd: 0, beamWarn: 0, beamT: 0, beamAng: 0, beamLen: 0, beamTick: 0, spiralT: 0, spiralAng: 0,
    stepCd: 0, veilCd: 0, veiled: false, veilLeft: 0, castT: 1,
    link: null, partner: null, hidden: false, eclipseIdx: 0, coreLeft: 0, coreMax: 1, vuln: 0, marks: [],
    stopSound: null,
  };
}

/** Weighted pick of which regular monster to spawn at difficulty `d`. */
export function pickKind(elapsed: number, d: number, stage: number): MonsterKind {
  const w: [MonsterKind, number][] = [['zombie', 10]];
  for (const u of UNLOCKS) {
    if (elapsed >= u.minTime && d >= u.minD && stage >= (u.minStage ?? 1)) w.push([u.kind, Math.min(u.max, u.base + u.grow * (d - u.minD))]);
  }
  let r = Math.random() * w.reduce((s, [, v]) => s + v, 0);
  for (const [k, v] of w) { if ((r -= v) <= 0) return k; }
  return 'zombie';
}

export function updateMonster(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const touch = def.radius + PR;
  m.atkCd -= dt; m.dashCd -= dt; m.flash -= dt; m.wobble += dt * def.speed * 3;

  const moveToward = (speed: number) => {
    m.x += nx * speed * dt; m.y += ny * speed * dt;
    m.faceX = nx; m.faceY = ny;
  };

  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      if (m.kind === 'bomber') {
        // sprint right up next to the player, then plant and light the fuse
        const gap = dist - touch;
        if (gap <= BOMBER.stopGap) { m.state = 'fuse'; m.t = def.windup; if (dist < 16) m.stopSound = audio.fuse(def.windup); }
        else {
          const step = Math.min(def.speed * dt, gap - BOMBER.stopGap * 0.5);
          m.x += nx * step; m.y += ny * step; m.faceX = nx; m.faceY = ny;
          if (Math.random() < 0.8) w.particles.push({ x: m.x, y: m.y, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), life: 0.3, max: 0.3, color: '#ff9a3c', size: 0.12 });
        }
      } else if (m.kind === 'spitter') {
        // stop walking once in range, then spit
        if (dist <= def.attackRange) {
          if (m.atkCd <= 0) { m.state = 'windup'; m.t = def.windup; }
        } else moveToward(def.speed);
      } else if (m.kind === 'sprinter' && m.dashCd <= 0 && dist <= SPRINTER_DASH.triggerRange && dist > touch + 0.4) {
        m.state = 'telegraph'; m.t = SPRINTER_DASH.telegraph; m.lockX = nx; m.lockY = ny;
      } else if (dist <= touch + 0.45) {
        if (m.atkCd <= 0) { m.state = 'windup'; m.t = def.windup; m.lockX = nx; m.lockY = ny; }
      } else moveToward(def.speed);
      break;
    }
    case 'windup': {
      m.t -= dt;
      if (m.kind === 'spitter') { m.faceX = nx; m.faceY = ny; }
      if (m.t <= 0) {
        m.state = 'chase'; m.atkCd = def.cooldown;
        if (m.kind === 'spitter') {
          w.acids.push({ x: m.x + nx * def.radius, y: m.y + ny * def.radius, vx: nx * ACID.speed, vy: ny * ACID.speed, dist: 0, maxDist: ACID.maxDist, dmg: m.dmg, radius: ACID.radius, color: '#7fe02a' });
          if (dist < p.vision) audio.sfx('spit', 0.1);
        } else {
          // melee: 1 tile reach in the locked facing direction
          const facingDot = nx * m.lockX + ny * m.lockY;
          if (dist <= touch + def.attackRange && facingDot > 0.35) {
            w.hurtPlayer(m.dmg, m.x, m.y, m.kind === 'brute');
          }
          m.faceX = m.lockX; m.faceY = m.lockY;
        }
      }
      break;
    }
    case 'telegraph': { // Sprinter: aim, then dash
      m.t -= dt;
      if (m.t > 0.18) { m.lockX = nx; m.lockY = ny; }
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) { m.state = 'dash'; m.t = SPRINTER_DASH.duration; m.dashHit = false; }
      break;
    }
    case 'dash': {
      m.t -= dt;
      m.x += m.lockX * SPRINTER_DASH.speed * dt; m.y += m.lockY * SPRINTER_DASH.speed * dt;
      if (!m.dashHit && Math.hypot(p.x - m.x, p.y - m.y) <= touch + 0.1) {
        m.dashHit = true;
        w.hurtPlayer(m.dmg, m.x, m.y, false);
      }
      if (Math.random() < 0.6) w.particles.push({ x: m.x, y: m.y, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), life: 0.25, max: 0.25, color: def.color, size: 0.1 });
      if (m.t <= 0) { m.state = 'recover'; m.t = SPRINTER_DASH.recover; m.dashCd = SPRINTER_DASH.cooldown; }
      break;
    }
    case 'fuse': { // Bomber: stands still, then blows up (no EXP for the player)
      m.t -= dt;
      if (Math.random() < 0.5) w.particles.push({ x: m.x + rand(-0.1, 0.1), y: m.y - def.radius, vx: rand(-0.6, 0.6), vy: -1.5, life: 0.3, max: 0.3, color: '#ffd23c', size: 0.08 });
      if (m.t <= 0) {
        if (dist <= def.attackRange + PR) w.hurtPlayer(m.dmg, m.x, m.y, false);
        for (let i = 0; i < 40; i++) {
          const a = Math.random() * Math.PI * 2, v = rand(1, 7);
          w.particles.push({ x: m.x, y: m.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.45, max: 0.45, color: i % 3 ? '#ff7a2a' : '#ffe27a', size: 0.18 });
        }
        w.shake = Math.max(w.shake, 0.35);
        if (dist < 16) audio.sfx('boom', 0.08);
        m.hp = 0; // removed without calling kill() → no EXP / gauge
        silence(m);
      }
      break;
    }
    case 'recover': {
      m.t -= dt;
      if (m.t <= 0) { m.state = 'chase'; m.atkCd = Math.max(m.atkCd, 0.2); }
      break;
    }
  }
  m.x = clamp(m.x, def.radius, MAP_SIZE - def.radius);
  m.y = clamp(m.y, def.radius, MAP_SIZE - def.radius);
}

/** Stops any sound the monster is still making (call whenever it leaves the world). */
export function silence(m: Monster) {
  m.stopSound?.();
  m.stopSound = null;
}

/** Pushes overlapping monsters apart and keeps them out of the player (the boss shoves the player instead). */
export function separate(w: World) {
  const ms = w.monsters, p = w.p;
  for (let i = 0; i < ms.length; i++) {
    const a = ms[i];
    if (a.hidden) continue; // Luna merged into the eclipse core
    for (let j = i + 1; j < ms.length; j++) {
      const b = ms[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const r = a.def.radius + b.def.radius;
      if (Math.abs(dx) > r || Math.abs(dy) > r) continue;
      const d = Math.hypot(dx, dy);
      if (d >= r || d === 0) continue;
      const push = (r - d) / d;
      const wa = b.def.radius / r, wb = a.def.radius / r; // bigger monsters get pushed less
      a.x -= dx * push * wa; a.y -= dy * push * wa;
      b.x += dx * push * wb; b.y += dy * push * wb;
    }
    const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy), r = a.def.radius + PR;
    if (a.def.boss) {
      // the 3x3 boss is solid: it shoves the player out of its body
      if (d < r && d > 0 && p.dashT <= 0) {
        p.x = clamp(p.x - (dx / d) * (r - d), PR, MAP_SIZE - PR);
        p.y = clamp(p.y - (dy / d) * (r - d), PR, MAP_SIZE - PR);
      }
      continue;
    }
    if (a.state === 'dash') continue;
    if (d < r && d > 0) { a.x += (dx / d) * (r - d); a.y += (dy / d) * (r - d); }
  }
}

export function drawMonster(ctx: CanvasRenderingContext2D, m: Monster) {
  const def = m.def, r = def.radius;
  const bob = Math.sin(m.wobble) * 0.03;
  const x = m.x, y = m.y + bob;

  // telegraphs
  if (m.state === 'windup' && m.kind !== 'spitter') {
    const k = 1 - m.t / def.windup;
    const a = Math.atan2(m.lockY, m.lockX);
    ctx.fillStyle = `rgba(255,40,40,${0.15 + 0.35 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y);
    ctx.arc(m.x, m.y, r + def.attackRange * k + 0.05, a - 1.1, a + 1.1); ctx.closePath(); ctx.fill();
  }
  if (m.state === 'telegraph') {
    const k = 1 - m.t / SPRINTER_DASH.telegraph;
    const len = SPRINTER_DASH.speed * SPRINTER_DASH.duration;
    ctx.strokeStyle = `rgba(255,220,60,${0.25 + 0.55 * k})`; ctx.lineWidth = r * 2 * (0.4 + 0.6 * k);
    ctx.setLineDash([0.25, 0.18]);
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * len, m.y + m.lockY * len); ctx.stroke();
    ctx.setLineDash([]);
  }

  if (m.state === 'fuse') {
    // blast area: fills up as the fuse burns, edge blinks faster near the end
    const k = 1 - m.t / def.windup, R = def.attackRange;
    const blink = Math.sin(performance.now() / (120 - 90 * k)) > 0;
    ctx.fillStyle = `rgba(255,90,30,${0.1 + 0.15 * k})`;
    ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(255,60,20,${0.25 + 0.2 * k})`;
    ctx.beginPath(); ctx.arc(m.x, m.y, R * k, 0, 7); ctx.fill();
    ctx.strokeStyle = blink ? 'rgba(255,230,120,0.95)' : 'rgba(255,80,40,0.7)'; ctx.lineWidth = 0.08;
    ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.stroke();
  }

  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.8, r, r * 0.45, 0, 0, 7); ctx.fill();

  const shakeX = m.state === 'telegraph' ? rand(-0.04, 0.04) : 0;
  const bx = x + shakeX;
  let color = def.color;
  if (m.flash > 0) color = '#ffffff';
  else if (m.state === 'recover') color = '#8c7a3a';
  else if (m.state === 'fuse' && Math.sin(performance.now() / (40 + 60 * (m.t / def.windup))) > 0) color = '#ff2a2a';

  // kind-specific extras (behind body)
  if (m.kind === 'spitter') {
    ctx.fillStyle = '#5e9e2a'; ctx.beginPath(); ctx.arc(bx - m.faceX * r * 0.6, y - m.faceY * r * 0.6, r * 0.75, 0, 7); ctx.fill();
  }
  if (m.kind === 'zombie' || m.kind === 'brute') {
    // arms reaching forward
    const px = -m.faceY, py = m.faceX;
    ctx.strokeStyle = m.flash > 0 ? '#fff' : shade(def.color, -25); ctx.lineWidth = r * 0.32; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx + px * r * 0.6 * s, y + py * r * 0.6 * s);
      ctx.lineTo(bx + px * r * 0.55 * s + m.faceX * r * 1.15, y + py * r * 0.55 * s + m.faceY * r * 1.15);
      ctx.stroke();
    }
  }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(bx, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.05; ctx.stroke();
  if (m.kind === 'bomber') {
    // fuse sticking out of the top + bands
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(bx, y - r); ctx.quadraticCurveTo(bx + 0.12, y - r - 0.15, bx + 0.05, y - r - 0.28); ctx.stroke();
    ctx.fillStyle = m.state === 'fuse' ? '#fff3a0' : '#ffb347';
    ctx.beginPath(); ctx.arc(bx + 0.05, y - r - 0.3, m.state === 'fuse' ? 0.09 : 0.05, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(60,20,0,0.45)'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(bx, y, r * 0.65, 0, 7); ctx.stroke();
  }
  if (m.kind === 'brute') {
    ctx.fillStyle = '#d9cfc0';
    const px = -m.faceY, py = m.faceX;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx + px * r * 0.5 * s + m.faceX * r * 0.5, y + py * r * 0.5 * s + m.faceY * r * 0.5);
      ctx.lineTo(bx + px * r * 0.95 * s + m.faceX * r * 0.2, y + py * r * 0.95 * s + m.faceY * r * 0.2);
      ctx.lineTo(bx + px * r * 0.65 * s + m.faceX * r * 0.95, y + py * r * 0.65 * s + m.faceY * r * 0.95);
      ctx.fill();
    }
  }
  if (m.kind === 'spitter' && m.state === 'windup') {
    const k = 1 - m.t / def.windup;
    ctx.fillStyle = `rgba(180,255,60,${0.4 + 0.5 * k})`;
    ctx.beginPath(); ctx.arc(bx + m.faceX * r * 0.7, y + m.faceY * r * 0.7, r * 0.25 + r * 0.3 * k, 0, 7); ctx.fill();
  }
  // eyes
  const px = -m.faceY, py = m.faceX;
  const eyeColor = m.state === 'telegraph' || m.state === 'windup' || m.state === 'fuse' ? '#ff3030' : '#ffeb8a';
  ctx.fillStyle = eyeColor;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(bx + m.faceX * r * 0.5 + px * r * 0.32 * s, y + m.faceY * r * 0.5 + py * r * 0.32 * s, r * 0.14, 0, 7);
    ctx.fill();
  }
  if (m.state === 'telegraph') {
    ctx.fillStyle = '#ffdc3c'; ctx.font = 'bold 0.7px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('!', bx, y - r - 0.25);
  }
  // hp bar
  if (m.hp < m.maxHp) {
    const bw = Math.max(0.7, r * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(m.x - bw / 2, m.y - r - 0.22, bw, 0.1);
    ctx.fillStyle = '#ff4d4d'; ctx.fillRect(m.x - bw / 2, m.y - r - 0.22, bw * Math.max(0, m.hp / m.maxHp), 0.1);
  }
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}
