// Regular monsters (Zombie, Sprinter, Brute, Spitter, Bomber): data, AI, spawn choice, crowding and drawing.
// The boss shares the Monster shape but its AI and drawing live in boss.ts.
import { drawSoul, drawWisp } from './wraith';
import { audio } from '../audio';
import { ACID, AEGIS, ALIVE_CAP, DRAKE, THORN, WRAITH, BOMBER, MAP_SIZE, MONSTERS, MonsterDef, MonsterKind, SPRINTER_DASH, UNLOCKS } from './config';
import { PR, World, clamp, rand } from './world';
import { fxV } from './bossfx';
import { drawGate } from './nightmare';

export type MonsterState = 'chase' | 'windup' | 'telegraph' | 'dash' | 'recover' | 'slam' | 'fuse' | 'fade' | 'gather' | 'core' | 'stun' | 'nova' | 'breath';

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
  // on-hit effects from the player's cards: time left, time to the next tick, poison stacks, slow fraction
  poisonT: number; poisonCd: number; poisonStacks: number; burnT: number; burnCd: number; slowT: number; slow: number;
  /** Thrown by the Vanguard's Shockwave: velocity that fades out. */ pvx: number; pvy: number;
  // boss-only
  dashLeft: number; dashLen: number; slamCd: number; rampCd: number; enraged: boolean;
  novaCd: number; novaWarn: number; beamCd: number; beamWarn: number; beamT: number; beamAng: number; beamLen: number; beamTick: number;
  spiralT: number; spiralAng: number;
  // Hollow Reaper
  stepCd: number; veilCd: number; veiled: boolean; veilLeft: number; castT: number;
  // Eclipse Twins: Luna.link = Sol (owner of the shared HP), Sol.partner = Luna
  link: Monster | null; partner: Monster | null; hidden: boolean;
  eclipseIdx: number; coreLeft: number; coreMax: number; vuln: number;
  /** Twin Ward (on Sol): 0 = off, 1 = Sol shielded, 2 = Luna shielded; time left and how long this one lasts. */
  ward: number; wardT: number; wardMax: number;
  /** Hunter's Mark time left; whether it was inside the light last frame. */
  markT: number; lit: boolean;
  /** Supernova (on Sol): time left in it, time to the next volley, volleys fired, and the live rays. */
  nova: { t: number; next: number; vol: number; pvx: number; pvy: number; plx: number; ply: number; rays: { a: number; t: number; hit: boolean }[] } | null;
  marks: { x: number; y: number; t: number }[];
  // Lantern Wraith: chain hold time left, light restored (Last Light) time left, damage toward the next relight
  chainT: number; flareT: number; flareDmg: number; lastHp: number; snuffT: number;
  // Lantern Wraith: Phantom Glide, Lantern Sweep, Soul Harvest timers
  glideCd: number; glideWarn: number; glideT: number; glideX: number; glideY: number;
  /** Pyre Tyrant: its fires, meteors, orbs and current action (null for everything else). */
  pyre: import('./pyre').PyreState | null;
  /** Mirthmaker: the games it's playing with you (null for everything else). */
  mirth: import('./mirth').MirthState | null;
  /** Aurael: both forms, the fall between them (null for everything else). */
  aurael: import('./aurael').AuraelState | null;
  /** Nightmare-only boss skill (nightmare.ts). */
  nm: import('./nightmare').NmState | null;
  sweepCd: number; sweepWarn: number; sweepT: number; sweepAng: number; sweepDir: number; soulCd: number;
  /** Silences this Bomber's fuse sound. */
  stopSound: (() => void) | null;
}

export function createMonster(id: number, kind: MonsterKind, x: number, y: number): Monster {
  const def = MONSTERS[kind];
  return {
    id, kind, def, x, y, hp: def.hp, maxHp: def.hp, expValue: def.exp, dmg: def.dmg, faceX: 1, faceY: 0,
    state: 'chase', t: 0, atkCd: rand(0, 0.5), dashCd: rand(0.5, 1.5), dashHit: false,
    lockX: 1, lockY: 0, flash: 0, wobble: Math.random() * 10,
    poisonT: 0, poisonCd: 0, poisonStacks: 0, burnT: 0, burnCd: 0, slowT: 0, slow: 0, pvx: 0, pvy: 0,
    dashLeft: 0, dashLen: 0, slamCd: 0, rampCd: 0, enraged: false,
    novaCd: 0, novaWarn: 0, beamCd: 0, beamWarn: 0, beamT: 0, beamAng: 0, beamLen: 0, beamTick: 0, spiralT: 0, spiralAng: 0,
    stepCd: 0, veilCd: 0, veiled: false, veilLeft: 0, castT: 1,
    link: null, partner: null, hidden: false, eclipseIdx: 0, coreLeft: 0, coreMax: 1, vuln: 0, ward: 0, wardT: 0, wardMax: 1, markT: 0, lit: false, nova: null, marks: [],
    chainT: 0, flareT: 0, flareDmg: 0, lastHp: def.hp, snuffT: 0,
    glideCd: 0, glideWarn: 0, glideT: 0, glideX: 0, glideY: 0,
    pyre: null, mirth: null, aurael: null, nm: null,
    sweepCd: 0, sweepWarn: 0, sweepT: 0, sweepAng: 0, sweepDir: 1, soulCd: 0,
    stopSound: null,
  };
}

/** Weighted pick of which regular monster to spawn at difficulty `d` (kinds at their ALIVE_CAP are skipped). */
export function pickKind(elapsed: number, d: number, stage: number, alive?: Monster[]): MonsterKind {
  const w: [MonsterKind, number][] = [['zombie', 10]];
  for (const u of UNLOCKS) {
    if (elapsed < u.minTime || d < u.minD || stage < (u.minStage ?? 1)) continue;
    const cap = ALIVE_CAP[u.kind];
    if (cap !== undefined && alive && alive.reduce((n, m) => n + (m.kind === u.kind ? 1 : 0), 0) >= cap) continue;
    w.push([u.kind, Math.min(u.max, u.base + u.grow * (d - u.minD))]);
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
  if (m.kind === 'soul' || m.kind === 'gate') return; // the Wraith moves its souls; Hellgates stand still

  const moveToward = (speed: number) => {
    m.x += nx * speed * dt; m.y += ny * speed * dt;
    m.faceX = nx; m.faceY = ny;
  };

  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      if (m.kind === 'wisp') {
        // drifts after you, bursts on contact (curses), fades away when its time runs out
        m.t -= dt;
        moveToward(def.speed);
        if (dist <= touch) {
          if (w.hurtPlayer(m.dmg, m.x, m.y, false)) w.cursePlayer(WRAITH.curse.time);
          for (let i = 0; i < 14; i++) w.burst(m.x, m.y, i % 2 ? '#bfe8ff' : '#6a8cff', 1);
          m.hp = 0;
        } else if (m.t <= 0) { for (let i = 0; i < 6; i++) w.burst(m.x, m.y, '#bfe8ff', 1); m.hp = 0; }
      } else if (m.kind === 'bomber') {
        // sprint right up next to the player, then plant and light the fuse
        const gap = dist - touch;
        if (gap <= BOMBER.stopGap) { m.state = 'fuse'; m.t = def.windup; if (dist < 16) m.stopSound = audio.fuse(def.windup); }
        else {
          const step = Math.min(def.speed * dt, gap - BOMBER.stopGap * 0.5);
          m.x += nx * step; m.y += ny * step; m.faceX = nx; m.faceY = ny;
          if (Math.random() < 0.8) w.particles.push({ x: m.x, y: m.y, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), life: 0.3, max: 0.3, color: '#ff9a3c', size: 0.12 });
        }
      } else if (m.kind === 'aegis') {
        // turns its shield toward you (slowly), plods closer, slams the ground when you're near
        turnShield(m, nx, ny, dt);
        if (dist <= def.attackRange + PR - 0.3 && m.atkCd <= 0) { m.state = 'windup'; m.t = def.windup; audio.sfx('warning', 0.3); }
        else if (dist > touch + 0.3) { m.x += nx * def.speed * dt; m.y += ny * def.speed * dt; }
      } else if (m.kind === 'drake') {
        // closes in fast, then rears up and breathes fire down a lane toward you
        if (dist <= DRAKE.trigger && m.atkCd <= 0) {
          m.state = 'windup'; m.t = def.windup; m.lockX = nx; m.lockY = ny;
          if (dist < p.vision + 3) audio.sfx('warning', 0.2);
        } else if (dist > DRAKE.keep) moveToward(def.speed);
      } else if (m.kind === 'thornback') {
        // keeps crawling toward you; within range it bristles and fires a thorn ring every 1.5 s
        if (dist <= def.attackRange && m.atkCd <= 0) { m.state = 'windup'; m.t = def.windup; }
        else if (dist > touch + 0.2) moveToward(def.speed);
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
      if (m.kind === 'drake') { // aims at you until the last moment, then the jet comes out
        if (m.t > DRAKE.lockAt) { m.lockX = nx; m.lockY = ny; }
        m.faceX = m.lockX; m.faceY = m.lockY;
        if (Math.random() < 0.5) fxV(w.fx, 'ember', m.x + m.lockX * def.radius * 1.5 + rand(-0.15, 0.15), m.y + m.lockY * def.radius * 1.5 + rand(-0.15, 0.15), { vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), vz: rand(1, 2), life: 0.4, size: 0.07 });
        if (m.t <= 0) {
          m.state = 'breath'; m.t = DRAKE.jet; m.dashHit = false; m.dashLen = DRAKE.fireStep * 0.5;
          if (dist < p.vision + 3) audio.sfx('boom', 0.06);
        }
        break;
      }
      if (m.kind === 'spitter') { m.faceX = nx; m.faceY = ny; }
      if (m.t <= 0) {
        m.state = 'chase'; m.atkCd = def.cooldown;
        if (m.kind === 'aegis') {
          // Shield Slam: a ring around it, knocks you back
          if (dist <= def.attackRange + PR) w.hurtPlayer(m.dmg, m.x, m.y, true);
          for (let i = 0; i < 26; i++) {
            const a = (i / 26) * Math.PI * 2, v = rand(3, 6);
            w.particles.push({ x: m.x + Math.cos(a) * 0.6, y: m.y + Math.sin(a) * 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, color: i % 2 ? '#bfe6ff' : '#7d8a96', size: 0.12 });
          }
          w.shake = Math.max(w.shake, 0.25);
          if (dist < p.vision) audio.sfx('slam', 0.1);
        } else if (m.kind === 'thornback') {
          m.spiralAng += Math.PI / THORN.count; // shift the gaps every volley
          for (let i = 0; i < THORN.count; i++) {
            const a = m.spiralAng + (i / THORN.count) * Math.PI * 2;
            w.acids.push({ x: m.x + Math.cos(a) * def.radius, y: m.y + Math.sin(a) * def.radius, vx: Math.cos(a) * THORN.speed, vy: Math.sin(a) * THORN.speed, dist: 0, maxDist: THORN.maxDist, dmg: m.dmg, radius: THORN.radius, color: '#d8f06a' });
          }
          if (dist < p.vision) audio.sfx('spit', 0.1);
        } else if (m.kind === 'spitter') {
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
    case 'breath': { // Ember Drake: the jet grows to full length, setting the ground alight as it goes
      m.t -= dt;
      const L = DRAKE.range * Math.min(1, 1 - m.t / DRAKE.jet);
      const mx = m.x + m.lockX * def.radius, my = m.y + m.lockY * def.radius;
      while (m.dashLen <= L) {
        w.flames.push({ x: mx + m.lockX * m.dashLen + rand(-0.12, 0.12), y: my + m.lockY * m.dashLen + rand(-0.12, 0.12), t: DRAKE.fireLife, max: DRAKE.fireLife, dmg: m.dmg * DRAKE.ignite.mult });
        m.dashLen += DRAKE.fireStep;
      }
      const ax = p.x - mx, ay = p.y - my, along = ax * m.lockX + ay * m.lockY, side = Math.abs(ax * m.lockY - ay * m.lockX);
      if (!m.dashHit && along >= -PR && along <= L + PR && side <= DRAKE.halfWidth + PR) {
        m.dashHit = true;
        w.hurtPlayer(m.dmg, m.x, m.y, false);
        w.ignitePlayer(m.dmg * DRAKE.ignite.mult);
      }
      for (let i = 0; i < 3; i++) {
        const s0 = Math.random() * L, sp = rand(5, 9);
        fxV(w.fx, 'glow', mx + m.lockX * s0 + rand(-0.15, 0.15), my + m.lockY * s0 + rand(-0.15, 0.15), { vx: m.lockX * sp + rand(-1, 1), vy: m.lockY * sp + rand(-1, 1), life: rand(0.2, 0.35), size: rand(0.35, 0.6), grow: 0.8, drag: 4 });
      }
      if (Math.random() < 0.4) fxV(w.fx, 'smoke', mx + m.lockX * L * Math.random(), my + m.lockY * L * Math.random(), { vz: 1, life: 0.9, size: 0.4, grow: 0.8 });
      if (m.t <= 0) { m.state = 'chase'; m.atkCd = def.cooldown; }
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

/** Aegis Husk: swing the shield (m.spiralAng) toward the player at a capped rate. */
function turnShield(m: Monster, nx: number, ny: number, dt: number) {
  const want = Math.atan2(ny, nx);
  if (m.castT === 1) { m.spiralAng = want; m.castT = 0; } // first frame: already facing you
  let d = want - m.spiralAng;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const max = AEGIS.turn * (m.slowT > 0 ? 1 - m.slow : 1) * dt;
  m.spiralAng += clamp(d, -max, max);
  m.faceX = Math.cos(m.spiralAng); m.faceY = Math.sin(m.spiralAng);
}

/** Does Aegis Husk `m`'s shield stop a bullet that moved from (x0, y0) to (x1, y1) this frame? */
export function shieldBlocks(m: Monster, x0: number, y0: number, x1: number, y1: number): boolean {
  const reach = AEGIS.shieldR + 0.12;
  if (Math.abs(x1 - m.x) > reach + 2 || Math.abs(y1 - m.y) > reach + 2) return false;
  // sample the path so a fast bullet (or a slow frame) can't skip over the shield
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.15));
  for (let i = 1; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
    const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy);
    if (d <= m.def.radius + 0.12 && i < n) return false; // reached the body first (from behind / the side)
    if (d > reach || d < AEGIS.shieldR - AEGIS.band) continue;
    const a = Math.atan2(dy, dx) - m.spiralAng;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= AEGIS.arc) return true;
  }
  return false;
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
    if (a.hidden || a.kind === 'soul' || a.kind === 'gate') continue; // Luna merged into the eclipse core; souls orbit freely
    for (let j = i + 1; j < ms.length; j++) {
      const b = ms[j];
      if (b.kind === 'soul' || b.kind === 'gate' || b.hidden) continue;
      if (a.state === 'nova' || b.state === 'nova') continue; // the twins merging for Supernova pass through each other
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
  if (m.kind === 'wisp') { drawWisp(ctx, m); return; }
  if (m.kind === 'soul') { drawSoul(ctx, m); return; }
  if (m.kind === 'gate') { drawGate(ctx, m); return; }
  const def = m.def, r = def.radius;
  const bob = Math.sin(m.wobble) * 0.03;
  const x = m.x, y = m.y + bob;

  // telegraphs
  if (m.state === 'windup' && m.kind === 'aegis') {
    // slam area: fills in as it raises the shield
    const k = 1 - m.t / def.windup, R = def.attackRange;
    ctx.fillStyle = `rgba(150,200,255,${0.08 + 0.17 * k})`;
    ctx.beginPath(); ctx.arc(m.x, m.y, R * k, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(190,230,255,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.stroke();
  }
  if (m.state === 'windup' && m.kind === 'drake') {
    // the lane the fire will cover: brightens, and the edges go solid once the aim is locked
    const k = 1 - m.t / def.windup, locked = m.t <= DRAKE.lockAt;
    const ang = Math.atan2(m.lockY, m.lockX), L = DRAKE.range, hw = DRAKE.halfWidth;
    ctx.save(); ctx.translate(m.x + m.lockX * r, m.y + m.lockY * r); ctx.rotate(ang);
    ctx.fillStyle = `rgba(255,90,20,${0.08 + 0.14 * k})`; ctx.fillRect(0, -hw, L, hw * 2);
    ctx.fillStyle = `rgba(255,150,40,${0.18 + 0.2 * k})`; ctx.fillRect(0, -hw, L * k, hw * 2);
    ctx.strokeStyle = locked ? 'rgba(255,220,120,0.95)' : `rgba(255,120,40,${0.35 + 0.4 * k})`; ctx.lineWidth = locked ? 0.07 : 0.05;
    if (!locked) ctx.setLineDash([0.3, 0.2]);
    ctx.strokeRect(0, -hw, L, hw * 2); ctx.setLineDash([]);
    ctx.restore();
  }
  if (m.state === 'breath') {
    // the jet: a cone of fire from the jaws, hot yellow core cooling to red at the tip
    const L = DRAKE.range * Math.min(1, 1 - m.t / DRAKE.jet), hw = DRAKE.halfWidth, ang = Math.atan2(m.lockY, m.lockX);
    const fl = 0.9 + 0.1 * Math.sin(performance.now() / 40);
    ctx.save(); ctx.translate(m.x + m.lockX * r, m.y + m.lockY * r); ctx.rotate(ang);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(0, 0, L, 0);
    g.addColorStop(0, 'rgba(255,230,150,0.75)'); g.addColorStop(0.35, 'rgba(255,150,40,0.6)'); g.addColorStop(1, 'rgba(200,40,10,0.15)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -0.18); ctx.quadraticCurveTo(L * 0.5, -hw * 1.25 * fl, L, -hw * fl); ctx.lineTo(L + 0.3, 0); ctx.lineTo(L, hw * fl); ctx.quadraticCurveTo(L * 0.5, hw * 1.25 * fl, 0, 0.18); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,120,0.5)';
    ctx.beginPath(); ctx.moveTo(0, -0.08); ctx.quadraticCurveTo(L * 0.4, -hw * 0.45, L * 0.85, 0); ctx.quadraticCurveTo(L * 0.4, hw * 0.45, 0, 0.08); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (m.state === 'windup' && m.kind !== 'spitter' && m.kind !== 'thornback' && m.kind !== 'aegis' && m.kind !== 'drake') {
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

  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;
  const ang = Math.atan2(fy, fx);
  const now = performance.now() / 1000;
  const flash = m.flash > 0;
  const angry = m.state === 'telegraph' || m.state === 'windup' || m.state === 'fuse';
  const P = (f: number, s2: number): [number, number] => [bx + fx * f + px * s2, y + fy * f + py * s2];
  const dot = (q: [number, number], rad: number, col: string) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(q[0], q[1], rad, 0, 7); ctx.fill(); };
  const outline = 'rgba(0,0,0,0.55)';
  /** glowing eyes: soft halo + hot core */
  const eyes = (f: number, sp: number, rad: number, col: string) => {
    for (const sd of [-1, 1]) {
      const q = P(f, sp * sd);
      ctx.globalAlpha = 0.35; dot(q, rad * 2.2, col);
      ctx.globalAlpha = 1; dot(q, rad, col);
      dot([q[0] + fx * rad * 0.25, q[1] + fy * rad * 0.25], rad * 0.45, '#fff8e0');
    }
  };

  if (m.kind === 'zombie') {
    // reaching arms, swaying
    ctx.lineCap = 'round';
    for (const sd of [-1, 1]) {
      const sway = Math.sin(m.wobble * 2 + sd) * r * 0.12;
      const sh = P(0, r * 0.62 * sd), hd = P(r * 1.15, r * 0.5 * sd + sway);
      ctx.strokeStyle = flash ? '#fff' : shade(def.color, -30); ctx.lineWidth = r * 0.3;
      ctx.beginPath(); ctx.moveTo(sh[0], sh[1]); ctx.lineTo(hd[0], hd[1]); ctx.stroke();
      dot(hd, r * 0.19, flash ? '#fff' : '#8fb27a');
      // claws
      ctx.strokeStyle = '#2a3322'; ctx.lineWidth = 0.025;
      for (const c of [-1, 0, 1]) {
        const t = P(r * 1.38, r * 0.5 * sd + sway + c * r * 0.1);
        ctx.beginPath(); ctx.moveTo(hd[0], hd[1]); ctx.lineTo(t[0], t[1]); ctx.stroke();
      }
    }
    // hunched torso
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(bx, y, r * 0.72, r, ang, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.04; ctx.stroke();
    // torn rags + exposed ribs
    ctx.fillStyle = 'rgba(40,30,20,0.55)';
    ctx.beginPath(); const t1 = P(-r * 0.3, -r * 0.7), t2 = P(-r * 0.6, 0), t3 = P(-r * 0.2, r * 0.75);
    ctx.moveTo(...t1); ctx.lineTo(...t2); ctx.lineTo(...t3); ctx.lineTo(...P(-r * 0.05, 0)); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(220,210,180,0.55)'; ctx.lineWidth = 0.025;
    for (const sd of [-1, 1]) for (const f of [-0.15, 0.05]) {
      ctx.beginPath(); ctx.moveTo(...P(r * f, r * 0.12 * sd)); ctx.lineTo(...P(r * f - r * 0.08, r * 0.45 * sd)); ctx.stroke();
    }
    // lolling head
    const hp = P(r * 0.3, Math.sin(m.wobble) * r * 0.08);
    dot(hp, r * 0.5, flash ? '#fff' : shade(def.color, 18));
    ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.beginPath(); ctx.arc(hp[0], hp[1], r * 0.5, 0, 7); ctx.stroke();
    // stitch scar
    ctx.strokeStyle = '#2a1a14'; ctx.lineWidth = 0.02;
    ctx.beginPath(); ctx.moveTo(...P(r * 0.05, -r * 0.3)); ctx.lineTo(...P(r * 0.35, -r * 0.05)); ctx.stroke();
    eyes(r * 0.55, r * 0.2, r * 0.1, angry ? '#ff3030' : '#f4ff7a');
    // gaping mouth
    dot(P(r * 0.72, 0), r * 0.09, '#1a0a08');
  } else if (m.kind === 'sprinter') {
    // six scuttling legs
    ctx.strokeStyle = flash ? '#fff' : shade(def.color, -60); ctx.lineWidth = 0.04; ctx.lineCap = 'round';
    for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) {
      const phase = Math.sin(m.wobble * 6 + i * 2 + (sd > 0 ? Math.PI : 0)) * r * 0.25;
      const root = P(r * (0.35 - i * 0.4), r * 0.3 * sd), knee = P(r * (0.5 - i * 0.45) + phase, r * 0.85 * sd), foot = P(r * (0.2 - i * 0.5) + phase, r * 1.15 * sd);
      ctx.beginPath(); ctx.moveTo(...root); ctx.lineTo(...knee); ctx.lineTo(...foot); ctx.stroke();
    }
    // speed streaks while dashing
    if (m.state === 'dash') {
      ctx.strokeStyle = 'rgba(255,230,120,0.5)'; ctx.lineWidth = 0.04;
      for (const sd of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(...P(-r * 1.2, r * sd)); ctx.lineTo(...P(-r * 2.4, r * sd)); ctx.stroke(); }
    }
    // pointed carapace
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(...P(r * 1.35, 0));
    ctx.quadraticCurveTo(...P(r * 0.6, r * 0.95), ...P(-r * 0.6, r * 0.75));
    ctx.quadraticCurveTo(...P(-r * 1.25, 0), ...P(-r * 0.6, -r * 0.75));
    ctx.quadraticCurveTo(...P(r * 0.6, -r * 0.95), ...P(r * 1.35, 0));
    ctx.fill(); ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.stroke();
    // dark warning stripes
    ctx.strokeStyle = 'rgba(30,20,0,0.6)'; ctx.lineWidth = 0.06;
    for (const f of [-0.45, -0.05]) { ctx.beginPath(); ctx.moveTo(...P(r * f, -r * 0.6)); ctx.quadraticCurveTo(...P(r * (f - 0.2), 0), ...P(r * f, r * 0.6)); ctx.stroke(); }
    // mandibles
    ctx.strokeStyle = '#2a1e05'; ctx.lineWidth = 0.035;
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(...P(r * 1.1, r * 0.2 * sd)); ctx.quadraticCurveTo(...P(r * 1.55, r * 0.35 * sd), ...P(r * 1.6, r * 0.05 * sd)); ctx.stroke(); }
    eyes(r * 0.75, r * 0.22, r * 0.1, angry ? '#ff3030' : '#ffe27a');
  } else if (m.kind === 'brute') {
    const k = m.state === 'windup' ? 1 - m.t / def.windup : 0;
    // back spikes
    ctx.fillStyle = flash ? '#fff' : '#3a1630';
    for (let i = -2; i <= 2; i++) {
      const base = P(-r * 0.55, r * i * 0.22);
      const tip = P(-r * (1.05 - Math.abs(i) * 0.1), r * i * 0.3);
      ctx.beginPath(); ctx.moveTo(base[0] + fx * 0.08, base[1] + fy * 0.08); ctx.lineTo(...tip); ctx.lineTo(base[0] + px * 0.1, base[1] + py * 0.1); ctx.fill();
    }
    // huge shoulders
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(bx, y, r * 0.8, r * 1.05, ang, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.05; ctx.stroke();
    // shoulder plates
    for (const sd of [-1, 1]) {
      const c = P(-r * 0.15, r * 0.72 * sd);
      dot(c, r * 0.26, flash ? '#fff' : '#5a2a4c');
      ctx.strokeStyle = 'rgba(255,200,240,0.25)'; ctx.lineWidth = 0.03; ctx.beginPath(); ctx.arc(c[0], c[1], r * 0.26, 0, 7); ctx.stroke();
      // spike on each pad
      ctx.fillStyle = '#d9cfc0';
      ctx.beginPath(); ctx.moveTo(...P(-r * 0.25, r * 0.72 * sd)); ctx.lineTo(...P(-r * 0.15, r * 1.12 * sd)); ctx.lineTo(...P(-r * 0.03, r * 0.72 * sd)); ctx.fill();
    }
    // fists: raised back during wind-up, slam forward
    for (const sd of [-1, 1]) {
      const fist = P(r * (0.95 - 0.5 * k), r * (0.75 + 0.15 * k) * sd);
      dot(fist, r * 0.3, flash ? '#fff' : shade(def.color, -20));
      ctx.strokeStyle = outline; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.arc(fist[0], fist[1], r * 0.3, 0, 7); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 0.025;
      for (const c of [-1, 0, 1]) { const q = P(r * (1.1 - 0.5 * k), r * (0.75 + 0.15 * k) * sd + c * r * 0.1); ctx.beginPath(); ctx.arc(q[0], q[1], 0.03, 0, 7); ctx.stroke(); }
    }
    // small head sunk between the shoulders, with tusks
    const hp = P(r * 0.42, 0);
    dot(hp, r * 0.4, flash ? '#fff' : shade(def.color, 25));
    ctx.strokeStyle = outline; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.arc(hp[0], hp[1], r * 0.4, 0, 7); ctx.stroke();
    ctx.fillStyle = '#e8dfcf';
    for (const sd of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(...P(r * 0.6, r * 0.12 * sd)); ctx.lineTo(...P(r * 0.95, r * 0.3 * sd)); ctx.lineTo(...P(r * 0.62, r * 0.25 * sd)); ctx.fill();
    }
    // brow ridge
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(...P(r * 0.62, -r * 0.24)); ctx.lineTo(...P(r * 0.52, 0)); ctx.lineTo(...P(r * 0.62, r * 0.24)); ctx.stroke();
    eyes(r * 0.6, r * 0.15, r * 0.075, angry ? '#ff3030' : '#ff9a4a');
  } else if (m.kind === 'spitter') {
    const k = m.state === 'windup' ? 1 - m.t / def.windup : 0;
    // glowing acid sac on its back, swelling before a spit
    const sac = P(-r * 0.65, 0), sr = r * (0.78 + 0.08 * Math.sin(now * 4) + 0.25 * k);
    const g = ctx.createRadialGradient(sac[0], sac[1], sr * 0.1, sac[0], sac[1], sr);
    g.addColorStop(0, flash ? '#fff' : '#e8ff9a'); g.addColorStop(0.6, '#7ec83a'); g.addColorStop(1, '#3f6e18');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sac[0], sac[1], sr, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.stroke();
    // veins on the sac
    ctx.strokeStyle = 'rgba(40,70,10,0.6)'; ctx.lineWidth = 0.02;
    for (let i = 0; i < 3; i++) { const va = ang + Math.PI + (i - 1) * 0.8; ctx.beginPath(); ctx.moveTo(sac[0], sac[1]); ctx.lineTo(sac[0] + Math.cos(va) * sr * 0.9, sac[1] + Math.sin(va) * sr * 0.9); ctx.stroke(); }
    // stubby legs
    ctx.strokeStyle = flash ? '#fff' : '#4d7a24'; ctx.lineWidth = 0.05; ctx.lineCap = 'round';
    for (const sd of [-1, 1]) for (const f of [0.2, -0.3]) {
      const st = Math.sin(m.wobble * 4 + f * 5 + sd) * r * 0.15;
      ctx.beginPath(); ctx.moveTo(...P(r * f, r * 0.5 * sd)); ctx.lineTo(...P(r * f + st, r * 0.95 * sd)); ctx.stroke();
    }
    // head
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(bx + fx * r * 0.15, y + fy * r * 0.15, r * 0.75, r * 0.65, ang, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.stroke();
    // mouth opening wider as it charges
    const mo = P(r * 0.75, 0);
    ctx.fillStyle = '#1a2a05';
    ctx.beginPath(); ctx.ellipse(mo[0], mo[1], r * (0.12 + 0.12 * k), r * (0.22 + 0.15 * k), ang, 0, 7); ctx.fill();
    if (k > 0) dot(mo, r * (0.1 + 0.25 * k), `rgba(200,255,80,${0.5 + 0.5 * k})`);
    // acid drip
    const dr = (now * 1.3 + m.id * 0.37) % 1;
    ctx.globalAlpha = 1 - dr; dot([mo[0], mo[1] + dr * 0.35], 0.04, '#b8ff4a'); ctx.globalAlpha = 1;
    eyes(r * 0.45, r * 0.28, r * 0.09, angry ? '#ff3030' : '#f2ff8a');
  } else if (m.kind === 'thornback') {
    const k = m.state === 'windup' ? 1 - m.t / def.windup : 0;
    // stubby legs
    ctx.strokeStyle = flash ? '#fff' : '#2e3a1e'; ctx.lineWidth = 0.09; ctx.lineCap = 'round';
    for (const sd of [-1, 1]) for (const f of [0.35, -0.35]) {
      const st = Math.sin(m.wobble * 2 + f * 4 + sd) * r * 0.12;
      ctx.beginPath(); ctx.moveTo(...P(r * f, r * 0.55 * sd)); ctx.lineTo(...P(r * f + st, r * 0.95 * sd)); ctx.stroke();
    }
    // ring of thorns around the shell, bristling out as it charges
    const spikes = 14, spin = m.spiralAng;
    ctx.fillStyle = flash ? '#fff' : k > 0 ? `rgb(${200 + 55 * k},${230},${110 - 60 * k})` : '#c9c08a';
    for (let i = 0; i < spikes; i++) {
      const a = spin + (i / spikes) * Math.PI * 2, len = r * (1.25 + 0.35 * k), w0 = 0.16;
      ctx.beginPath();
      ctx.moveTo(bx + Math.cos(a - w0) * r * 0.85, y + Math.sin(a - w0) * r * 0.85);
      ctx.lineTo(bx + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.lineTo(bx + Math.cos(a + w0) * r * 0.85, y + Math.sin(a + w0) * r * 0.85);
      ctx.fill();
    }
    // charge glow
    if (k > 0) { ctx.globalAlpha = 0.25 + 0.35 * k; dot([bx, y], r * (1.1 + 0.4 * k), '#d8f06a'); ctx.globalAlpha = 1; }
    // domed shell with plates
    const g = ctx.createRadialGradient(bx - r * 0.3, y - r * 0.35, r * 0.1, bx, y, r);
    g.addColorStop(0, flash ? '#fff' : shade(def.color, 40)); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.05; ctx.stroke();
    ctx.strokeStyle = 'rgba(20,28,10,0.6)'; ctx.lineWidth = 0.04;
    ctx.beginPath(); ctx.arc(bx, y, r * 0.5, 0, 7); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      ctx.beginPath(); ctx.moveTo(bx + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5); ctx.lineTo(bx + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95); ctx.stroke();
    }
    // armoured head poking out the front
    const hp = P(r * 0.85, 0);
    dot(hp, r * 0.3, flash ? '#fff' : '#3d4a26');
    ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.beginPath(); ctx.arc(hp[0], hp[1], r * 0.3, 0, 7); ctx.stroke();
    eyes(r * 0.95, r * 0.12, r * 0.06, angry ? '#ff3030' : '#e8ff6a');
  } else if (m.kind === 'drake') {
    const k = m.state === 'windup' ? 1 - m.t / def.windup : m.state === 'breath' ? 1 : 0;
    const dark = flash ? '#fff' : shade(def.color, -45), belly = flash ? '#fff' : '#e0a060';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // tail: a long tapering S that swishes behind it, ending in a spade
    const sw = Math.sin(m.wobble * 1.5) * r * 0.45;
    const t0 = P(-r * 0.6, 0), t1 = P(-r * 1.3, sw), t2 = P(-r * 2.0, -sw * 0.6);
    for (const [wd, col] of [[r * 0.42, dark], [r * 0.26, color]] as [number, string][]) {
      ctx.strokeStyle = col; ctx.lineWidth = wd;
      ctx.beginPath(); ctx.moveTo(...t0); ctx.quadraticCurveTo(...t1, ...t2); ctx.stroke();
    }
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.moveTo(...t2); ctx.lineTo(...P(-r * 2.3, -sw * 0.6 + r * 0.22)); ctx.lineTo(...P(-r * 2.45, -sw * 0.6)); ctx.lineTo(...P(-r * 2.3, -sw * 0.6 - r * 0.22)); ctx.closePath(); ctx.fill();
    // wings: bat-like membranes that beat (spread wide while breathing)
    const flap = Math.sin(m.wobble * 2.2) * 0.25 + 0.35 * k;
    for (const sd of [-1, 1]) {
      const sh = P(r * 0.1, r * 0.45 * sd), elbow = P(-r * 0.2, r * (1.35 + flap) * sd), tip = P(-r * 1.0, r * (1.75 + flap * 1.2) * sd);
      const f1 = P(-r * 1.05, r * (1.05 + flap * 0.6) * sd), f2 = P(-r * 0.75, r * 0.65 * sd);
      ctx.fillStyle = flash ? '#fff' : 'rgba(110,30,22,0.88)';
      ctx.beginPath(); ctx.moveTo(...sh); ctx.lineTo(...elbow); ctx.lineTo(...tip);
      ctx.quadraticCurveTo(...P(-r * 0.95, r * (1.3 + flap) * sd), ...f1); ctx.quadraticCurveTo(...P(-r * 0.75, r * 0.85 * sd), ...f2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = dark; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.moveTo(...sh); ctx.lineTo(...elbow); ctx.lineTo(...tip); ctx.stroke();
      ctx.lineWidth = 0.025; ctx.beginPath(); ctx.moveTo(...elbow); ctx.lineTo(...f1); ctx.moveTo(...elbow); ctx.lineTo(...f2); ctx.stroke();
      dot(elbow, 0.05, flash ? '#fff' : '#e8d8c0'); // claw on the wing joint
    }
    // scaled body
    const g = ctx.createRadialGradient(bx - r * 0.2, y - r * 0.3, r * 0.1, bx, y, r * 0.95);
    g.addColorStop(0, flash ? '#fff' : shade(def.color, 40)); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(bx, y, r * 0.9, r * 0.62, ang, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.04; ctx.stroke();
    // back ridge spikes
    ctx.fillStyle = flash ? '#fff' : '#3a120c';
    for (let i = 0; i < 4; i++) {
      const f = r * (0.45 - i * 0.32), b0 = P(f + r * 0.1, 0), b1 = P(f - r * 0.1, 0), tp = P(f - r * 0.05, r * 0.02);
      ctx.beginPath(); ctx.moveTo(b0[0] + px * 0.06, b0[1] + py * 0.06); ctx.lineTo(tp[0] - px * 0.2, tp[1] - py * 0.2); ctx.lineTo(b1[0] - px * 0.06, b1[1] - py * 0.06); ctx.fill();
    }
    // inner glow showing through the chest as the fire builds
    if (k > 0) { ctx.globalAlpha = 0.3 + 0.45 * k; dot(P(r * 0.2, 0), r * (0.25 + 0.2 * k), '#ffb040'); ctx.globalAlpha = 1; }
    // neck + horned head
    ctx.strokeStyle = color; ctx.lineWidth = r * 0.42;
    ctx.beginPath(); ctx.moveTo(...P(r * 0.5, 0)); ctx.lineTo(...P(r * 1.0, 0)); ctx.stroke();
    const hd = P(r * 1.15, 0);
    ctx.fillStyle = flash ? '#fff' : shade(def.color, 15);
    ctx.beginPath(); ctx.ellipse(hd[0], hd[1], r * 0.42, r * 0.3, ang, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.stroke();
    ctx.fillStyle = belly; // snout
    ctx.beginPath(); ctx.ellipse(...P(r * 1.45, 0), r * 0.2, r * 0.17, ang, 0, 7); ctx.fill();
    ctx.fillStyle = flash ? '#fff' : '#efe2c8'; // horns sweeping back
    for (const sd of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(...P(r * 1.05, r * 0.16 * sd)); ctx.quadraticCurveTo(...P(r * 0.75, r * 0.45 * sd), ...P(r * 0.55, r * 0.42 * sd)); ctx.lineTo(...P(r * 0.95, r * 0.24 * sd)); ctx.closePath(); ctx.fill();
    }
    // jaws glow hotter until the jet comes out
    const mo = P(r * 1.62, 0);
    ctx.globalAlpha = 0.35 + 0.5 * k; dot(mo, r * (0.12 + 0.22 * k), '#ff7a1a'); ctx.globalAlpha = 1;
    dot(mo, r * (0.05 + 0.1 * k), '#ffd27a');
    // nostril smoke while it idles
    if (k === 0 && Math.sin(now * 2 + m.id) > 0.97) { ctx.globalAlpha = 0.4; dot(P(r * 1.75, 0), 0.08, '#555'); ctx.globalAlpha = 1; }
    eyes(r * 1.2, r * 0.16, r * 0.065, angry ? '#ff3030' : '#ffcc40');
  } else if (m.kind === 'aegis') {
    const k = m.state === 'windup' ? 1 - m.t / def.windup : 0;
    const A = AEGIS.arc, R = AEGIS.shieldR;
    // stubby legs
    ctx.strokeStyle = flash ? '#fff' : '#2f3740'; ctx.lineWidth = 0.1; ctx.lineCap = 'round';
    for (const sd of [-1, 1]) {
      const st = Math.sin(m.wobble * 3 + sd) * r * 0.15;
      ctx.beginPath(); ctx.moveTo(...P(-r * 0.2, r * 0.45 * sd)); ctx.lineTo(...P(-r * 0.2 + st, r * 0.9 * sd)); ctx.stroke();
    }
    // tattered cloak over a hunched, armoured body
    ctx.fillStyle = flash ? '#fff' : '#2b3138';
    ctx.beginPath(); ctx.moveTo(...P(-r * 1.15, 0));
    ctx.lineTo(...P(-r * 0.3, r * 0.95)); ctx.lineTo(...P(-r * 0.75, r * 0.45)); ctx.lineTo(...P(-r * 0.95, r * 0.2));
    ctx.lineTo(...P(-r * 0.95, -r * 0.2)); ctx.lineTo(...P(-r * 0.75, -r * 0.45)); ctx.lineTo(...P(-r * 0.3, -r * 0.95));
    ctx.closePath(); ctx.fill();
    const g = ctx.createRadialGradient(bx - r * 0.3, y - r * 0.35, r * 0.1, bx, y, r);
    g.addColorStop(0, flash ? '#fff' : shade(def.color, 35)); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(bx, y, r * 0.8, r * 0.9, ang, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.04; ctx.stroke();
    // rivets on the breastplate
    for (const sd of [-1, 1]) for (const f of [-0.35, 0.05]) dot(P(r * f, r * 0.45 * sd), 0.03, '#c9d3dc');
    // hooded head, glowing eyes peeking over the shield
    const hp = P(r * 0.15, 0);
    dot(hp, r * 0.42, flash ? '#fff' : '#3a434c');
    ctx.strokeStyle = outline; ctx.lineWidth = 0.035; ctx.beginPath(); ctx.arc(hp[0], hp[1], r * 0.42, 0, 7); ctx.stroke();
    eyes(r * 0.38, r * 0.16, r * 0.075, angry ? '#ff3030' : '#9fe0ff');
    // the shield: a thick stone arc with glowing runes, raised higher (brighter) before a slam
    const sa = m.spiralAng, lift = 1 + 0.12 * k;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.3;
    ctx.beginPath(); ctx.arc(m.x, m.y + 0.06, R * lift, sa - A, sa + A); ctx.stroke();
    ctx.strokeStyle = flash ? '#fff' : '#7f8b97'; ctx.lineWidth = 0.24;
    ctx.beginPath(); ctx.arc(m.x, y, R * lift, sa - A, sa + A); ctx.stroke();
    ctx.strokeStyle = flash ? '#fff' : '#a9b5c1'; ctx.lineWidth = 0.07;
    ctx.beginPath(); ctx.arc(m.x, y, R * lift + 0.09, sa - A, sa + A); ctx.stroke();
    ctx.strokeStyle = '#3c444d'; ctx.lineWidth = 0.03;
    ctx.beginPath(); ctx.arc(m.x, y, R * lift - 0.12, sa - A, sa + A); ctx.stroke();
    // rim studs at the ends
    for (const sd of [-1, 1]) { const ea = sa + A * sd; dot([m.x + Math.cos(ea) * R * lift, y + Math.sin(ea) * R * lift], 0.09, '#59636d'); }
    // runes
    const glow = 0.55 + 0.25 * Math.sin(now * 3 + m.id) + 0.4 * k;
    ctx.globalAlpha = Math.min(1, glow);
    for (let i = -2; i <= 2; i++) {
      const ra = sa + i * A * 0.38, cx = m.x + Math.cos(ra) * R * lift, cy = y + Math.sin(ra) * R * lift;
      ctx.globalAlpha = Math.min(1, glow) * 0.35; dot([cx, cy], 0.11, '#9fe0ff');
      ctx.globalAlpha = Math.min(1, glow); dot([cx, cy], 0.045, '#e6f8ff');
    }
    ctx.globalAlpha = 1;
  } else if (m.kind === 'bomber') {
    const fuse = m.state === 'fuse', k = fuse ? 1 - m.t / def.windup : 0;
    // hot glow while the fuse burns
    if (fuse) { ctx.globalAlpha = 0.25 + 0.35 * k; dot([bx, y], r * (1.4 + 0.3 * Math.sin(now * 30)), '#ff6a20'); ctx.globalAlpha = 1; }
    // little legs
    ctx.strokeStyle = '#3a1a0a'; ctx.lineWidth = 0.05; ctx.lineCap = 'round';
    for (const sd of [-1, 1]) { const st = Math.sin(m.wobble * 8 + sd) * r * 0.3; ctx.beginPath(); ctx.moveTo(...P(0, r * 0.6 * sd)); ctx.lineTo(...P(st, r * 1.05 * sd)); ctx.stroke(); }
    // round bomb body with shading
    const g = ctx.createRadialGradient(bx - r * 0.3, y - r * 0.35, r * 0.1, bx, y, r);
    g.addColorStop(0, flash ? '#fff' : shade(def.color, 50)); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.04; ctx.stroke();
    // iron band + rivets
    ctx.strokeStyle = 'rgba(50,20,5,0.7)'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(bx, y, r * 0.68, 0, 7); ctx.stroke();
    for (let i = 0; i < 6; i++) { const a2 = (i / 6) * Math.PI * 2; dot([bx + Math.cos(a2) * r * 0.68, y + Math.sin(a2) * r * 0.68], 0.03, '#d9b48a'); }
    // glowing cracks as it is about to blow
    if (fuse) {
      ctx.strokeStyle = `rgba(255,240,150,${0.4 + 0.6 * k})`; ctx.lineWidth = 0.03;
      for (let i = 0; i < 4; i++) {
        const a2 = i * 1.7 + 0.4;
        ctx.beginPath(); ctx.moveTo(bx + Math.cos(a2) * r * 0.2, y + Math.sin(a2) * r * 0.2);
        ctx.lineTo(bx + Math.cos(a2 + 0.3) * r * 0.55, y + Math.sin(a2 + 0.3) * r * 0.55);
        ctx.lineTo(bx + Math.cos(a2) * r * 0.95, y + Math.sin(a2) * r * 0.95); ctx.stroke();
      }
    }
    // fuse + spark
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(bx, y - r); ctx.quadraticCurveTo(bx + 0.12, y - r - 0.15, bx + 0.05, y - r - 0.28); ctx.stroke();
    const sp = fuse ? 0.1 + 0.05 * Math.sin(now * 40) : 0.05;
    ctx.globalAlpha = 0.5; dot([bx + 0.05, y - r - 0.3], sp * 2, '#ffb347'); ctx.globalAlpha = 1;
    dot([bx + 0.05, y - r - 0.3], sp, fuse ? '#fff3a0' : '#ffb347');
    // grinning face
    eyes(r * 0.35, r * 0.25, r * 0.12, angry ? '#ff3030' : '#ffe0a0');
    ctx.strokeStyle = '#2a0a00'; ctx.lineWidth = 0.03;
    ctx.beginPath(); ctx.arc(...P(r * 0.1, 0), r * 0.55, ang - 0.6, ang + 0.6); ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(bx, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.05; ctx.stroke();
    eyes(r * 0.5, r * 0.32, r * 0.14, angry ? '#ff3030' : '#ffeb8a');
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
