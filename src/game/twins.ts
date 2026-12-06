// Stage 4 boss — Eclipse Twins (Sol & Luna). One shared HP pool, stored on Sol; Luna.link = Sol.
//   Sol  (melee):  Twin Fang (two-hit cone), Solar Lunge (telegraphed charge)
//   Luna (ranged): keeps 7–9 tiles away, Moon Bolt (3-shot fan), Crescent Rain (delayed ground blasts)
//   Total Eclipse at 70% / 40% / 15% HP: the twins merge into a core that fires bullets while it charges.
//     Break its shield in time → both stunned and take +50% damage. Fail → Eclipse Burst (80% max HP, non-lethal).
//   Bloodlust (30%): both move 50% faster.
import { audio } from '../audio';
import { MAP_SIZE, TWINS } from './config';
import { bossAtk } from './boss';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';

const E = TWINS.eclipse;
const GOLD = '#ffc24a', SILVER = '#cfc8ff';

/** Called right after Sol spawns: brings Luna in beside it and links the pair. */
export function spawnLuna(w: World, sol: Monster) {
  const a = Math.random() * Math.PI * 2;
  const r = TWINS.luna.keepMin * 0.5;
  const luna = w.spawn('luna', { x: clamp(sol.x + Math.cos(a) * r, 2, MAP_SIZE - 2), y: clamp(sol.y + Math.sin(a) * r, 2, MAP_SIZE - 2) });
  if (!luna) return;
  luna.link = sol; sol.partner = luna;
  luna.novaCd = 1.5; luna.beamCd = 3.5;
  sol.atkCd = 1; sol.rampCd = 3;
  for (let i = 0; i < 40; i++) w.burst(luna.x, luna.y, i % 2 ? SILVER : '#5b4fa0', 1);
}

/** Dev hotkey: start Total Eclipse right now. */
export function forceEclipse(w: World, sol: Monster) {
  if (sol.kind === 'sol' && ['chase', 'recover', 'windup'].includes(sol.state)) startGather(w, sol);
}

function shoot(w: World, x: number, y: number, a: number, speed: number, dmg: number, radius: number, color: string, maxDist = 16) {
  w.acids.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, dist: 0, maxDist, dmg, radius, color });
}

// ------------------------------------------------------------------ Total Eclipse
function startGather(w: World, sol: Monster) {
  const luna = sol.partner;
  sol.state = 'gather'; sol.t = E.gatherMax;
  if (luna) { luna.state = 'gather'; luna.marks.length = 0; }
  w.banner = { text: '⚠ TOTAL ECLIPSE ⚠', sub: 'ยิงแกนให้โดนครบก่อนระเบิด!', color: '#ffc24a', life: 2.5 };
  w.shake = 0.6;
  audio.sfx('warning');
}

function split(w: World, sol: Monster, stun: number) {
  const luna = sol.partner;
  sol.state = stun > 0 ? 'stun' : 'recover'; sol.t = stun > 0 ? stun : 0.6;
  if (luna) {
    luna.hidden = false;
    const a = Math.random() * Math.PI * 2;
    luna.x = clamp(sol.x + Math.cos(a) * 3, 2, MAP_SIZE - 2); luna.y = clamp(sol.y + Math.sin(a) * 3, 2, MAP_SIZE - 2);
    luna.state = sol.state; luna.t = sol.t;
    for (let i = 0; i < 25; i++) w.burst(luna.x, luna.y, SILVER, 1);
  }
  sol.eclipseIdx++;
  sol.atkCd = Math.max(sol.atkCd, 0.8);
}

/** Gather → core → (broken | Eclipse Burst). Returns true while the eclipse is in progress. */
function updateEclipse(w: World, sol: Monster, dt: number): boolean {
  const luna = sol.partner, p = w.p;
  if (sol.state === 'gather') {
    sol.t -= dt;
    const mx = luna ? (sol.x + luna.x) / 2 : sol.x, my = luna ? (sol.y + luna.y) / 2 : sol.y;
    for (const m of [sol, luna]) {
      if (!m) continue;
      const dx = mx - m.x, dy = my - m.y, d = Math.hypot(dx, dy);
      if (d > 0.05) { const step = Math.min(d, E.gatherSpeed * dt); m.x += (dx / d) * step; m.y += (dy / d) * step; }
    }
    const apart = luna ? Math.hypot(sol.x - luna.x, sol.y - luna.y) : 0;
    if (apart < 0.6 || sol.t <= 0) {
      sol.x = mx; sol.y = my;
      if (luna) { luna.hidden = true; luna.x = mx; luna.y = my; luna.state = 'core'; }
      sol.state = 'core'; sol.t = E.channel;
      // shield = hits: ~80% of the shots the player can fire during the channel
      sol.coreMax = sol.coreLeft = Math.max(E.minHits, Math.round(p.fireRate * E.channel * E.hitFrac));
      sol.spiralT = 0.3; sol.novaCd = 0.8; sol.spiralAng = Math.random() * 7;
      w.shake = 0.8;
      for (let i = 0; i < 50; i++) w.burst(mx, my, i % 2 ? GOLD : SILVER, 1);
      audio.sfx('roar');
    }
    return true;
  }
  if (sol.state === 'core') {
    sol.t -= dt;
    const atk = bossAtk(sol, w.stage);
    // harassment: rotating rings + aimed volleys
    sol.spiralT -= dt;
    if (sol.spiralT <= 0) {
      sol.spiralT += E.ring.every;
      sol.spiralAng += 0.27;
      for (let i = 0; i < E.ring.count; i++) shoot(w, sol.x, sol.y, sol.spiralAng + (i / E.ring.count) * Math.PI * 2, E.ring.speed, Math.max(1, Math.round(atk * E.ring.mult)), 0.24, i % 2 ? GOLD : SILVER);
      audio.sfx('spit', 0.2);
    }
    sol.novaCd -= dt;
    if (sol.novaCd <= 0) {
      sol.novaCd += E.aimed.every;
      const a0 = Math.atan2(p.y - sol.y, p.x - sol.x);
      for (let i = 0; i < E.aimed.count; i++) shoot(w, sol.x, sol.y, a0 + (i - (E.aimed.count - 1) / 2) * E.aimed.spread, E.aimed.speed, Math.max(1, Math.round(atk * E.aimed.mult)), 0.28, '#ff7a3a');
    }
    if (sol.coreLeft <= 0) {
      // broken in time
      w.banner = { text: 'ECLIPSE BROKEN', sub: `มึน ${E.stun} วินาที · รับดาเมจ +${Math.round((E.vulnMult - 1) * 100)}%`, color: '#7dffb0', life: 2 };
      for (let i = 0; i < 60; i++) w.burst(sol.x, sol.y, i % 2 ? GOLD : '#fff', 1);
      w.shake = 0.6;
      audio.sfx('bossdown');
      sol.vuln = E.stun;
      split(w, sol, E.stun);
    } else if (sol.t <= 0) {
      // Eclipse Burst
      w.crushPlayer(Math.ceil(p.maxHp * E.burstFrac));
      for (let i = 0; i < 120; i++) {
        const a = Math.random() * Math.PI * 2, v = rand(3, 16);
        w.particles.push({ x: sol.x, y: sol.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, max: 0.7, color: i % 3 ? '#1a0f05' : GOLD, size: 0.3 });
      }
      w.shake = 1.4;
      w.banner = { text: 'ECLIPSE BURST', sub: '', color: '#ff4d5e', life: 1.6 };
      audio.sfx('boom'); audio.sfx('roar');
      split(w, sol, 0);
    }
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ Sol (melee)
export function updateSol(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, S = TWINS.sol;
  m.atkCd -= dt; m.rampCd -= dt; m.vuln -= dt; m.wobble += dt * 3;
  if (updateEclipse(w, m, dt)) return;

  const next = E.at[m.eclipseIdx];
  if (next !== undefined && m.hp < m.maxHp * next && m.state !== 'dash' && m.state !== 'stun') { startGather(w, m); return; }

  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  const speed = def.speed * (m.enraged ? TWINS.bloodlust.speedMult : 1);
  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      const gap = dist - def.radius - PR;
      if (m.rampCd <= 0 && dist > S.lunge.minDist && dist < S.lunge.maxDist) {
        m.state = 'telegraph'; m.t = m.castT = S.lunge.telegraph; m.lockX = nx; m.lockY = ny;
      } else if (gap <= S.fang.triggerGap && m.atkCd <= 0) {
        m.state = 'windup'; m.t = m.castT = S.fang.windup; m.dashLeft = 2; m.lockX = nx; m.lockY = ny;
      } else { m.x += nx * speed * dt; m.y += ny * speed * dt; }
      break;
    }
    case 'windup': { // Twin Fang: two cone slashes
      m.t -= dt;
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) {
        const reach = def.radius + S.fang.reach;
        if (dist <= reach + PR && (nx * m.lockX + ny * m.lockY >= Math.cos(S.fang.halfAngle) || dist <= def.radius + PR + 0.2)) {
          w.hurtPlayer(Math.round(atk * S.fang.mult), m.x, m.y, false);
        }
        const a0 = Math.atan2(m.lockY, m.lockX);
        for (let i = 0; i < 14; i++) {
          const a = a0 + rand(-S.fang.halfAngle, S.fang.halfAngle), rr = rand(def.radius, reach);
          w.particles.push({ x: m.x + Math.cos(a) * rr, y: m.y + Math.sin(a) * rr, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: 0.25, max: 0.25, color: GOLD, size: 0.13 });
        }
        audio.sfx('slash', 0.1);
        m.dashLeft--;
        if (m.dashLeft > 0) { m.t = m.castT = S.fang.second; m.lockX = nx; m.lockY = ny; }
        else { m.state = 'recover'; m.t = S.fang.recover; m.atkCd = S.fang.cooldown; }
      }
      break;
    }
    case 'telegraph': { // Solar Lunge aim
      m.t -= dt;
      if (m.t > 0.25) { m.lockX = nx; m.lockY = ny; }
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) { m.state = 'dash'; m.dashLen = 0; m.dashHit = false; audio.sfx('dash'); }
      break;
    }
    case 'dash': {
      const step = S.lunge.speed * dt;
      m.x += m.lockX * step; m.y += m.lockY * step; m.dashLen += step;
      if (!m.dashHit && Math.hypot(p.x - m.x, p.y - m.y) <= def.radius + PR + 0.1) {
        m.dashHit = true;
        w.hurtPlayer(Math.round(atk * S.lunge.mult), m.x, m.y, true);
      }
      if (Math.random() < 0.8) w.particles.push({ x: m.x, y: m.y, vx: rand(-1, 1), vy: rand(-1, 1), life: 0.3, max: 0.3, color: GOLD, size: 0.16 });
      const r = def.radius;
      if (m.dashLen >= S.lunge.dist || m.x <= r || m.y <= r || m.x >= MAP_SIZE - r || m.y >= MAP_SIZE - r) {
        m.state = 'recover'; m.t = S.lunge.recover; m.rampCd = S.lunge.cooldown;
      }
      break;
    }
    case 'recover': case 'stun': {
      m.t -= dt;
      if (m.t <= 0) m.state = 'chase';
      break;
    }
  }
}

// ------------------------------------------------------------------ Luna (ranged support)
export function updateLuna(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, L = TWINS.luna;
  const sol = m.link;
  if (!sol || sol.hp <= 0) { m.hp = 0; return; }
  m.wobble += dt * 2;
  m.enraged = sol.enraged;
  const atk = bossAtk(m, w.stage);

  // Crescent Rain marks keep ticking even if Luna is busy
  for (const k of m.marks) k.t -= dt;
  m.marks = m.marks.filter((k) => {
    if (k.t > 0) return true;
    if (Math.hypot(p.x - k.x, p.y - k.y) <= L.rain.radius + PR) w.hurtPlayer(Math.round(atk * L.rain.mult), k.x, k.y, false);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(1, 4);
      w.particles.push({ x: k.x, y: k.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, color: i % 2 ? SILVER : '#7a6cff', size: 0.16 });
    }
    audio.sfx('slam', 0.15);
    return false;
  });

  if (m.state === 'gather' || m.state === 'core') return; // Sol drives the eclipse
  if (m.state === 'stun' || m.state === 'recover') { m.t -= dt; if (m.t <= 0) m.state = 'chase'; return; }

  m.novaCd -= dt; m.beamCd -= dt;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  m.faceX = nx; m.faceY = ny;
  const speed = def.speed * (m.enraged ? TWINS.bloodlust.speedMult : 1);
  // hold range and drift sideways
  let vx = 0, vy = 0;
  if (dist < L.keepMin) { vx -= nx; vy -= ny; } else if (dist > L.keepMax) { vx += nx; vy += ny; }
  const side = m.id % 2 ? 1 : -1;
  vx += -ny * side * 0.5; vy += nx * side * 0.5;
  m.x += vx * speed * dt; m.y += vy * speed * dt;

  // Moon Bolt
  if (m.novaWarn > 0) {
    m.novaWarn -= dt;
    if (m.novaWarn <= 0) {
      const a0 = Math.atan2(dy, dx);
      for (let i = 0; i < L.bolt.count; i++) shoot(w, m.x + nx * def.radius, m.y + ny * def.radius, a0 + (i - (L.bolt.count - 1) / 2) * L.bolt.spread, L.bolt.speed, Math.max(1, Math.round(atk * L.bolt.mult)), L.bolt.radius, SILVER, L.bolt.maxDist);
      audio.sfx('spit', 0.1);
    }
  } else if (m.novaCd <= 0 && dist < L.bolt.maxDist) {
    m.novaWarn = L.bolt.windup; m.novaCd = L.bolt.cooldown;
  }
  // Crescent Rain: one mark on you, the rest around you
  if (m.beamCd <= 0 && dist < 16) {
    m.beamCd = L.rain.cooldown;
    for (let i = 0; i < L.rain.marks; i++) {
      const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : rand(1.2, L.rain.spread);
      m.marks.push({ x: clamp(p.x + Math.cos(a) * r, 1, MAP_SIZE - 1), y: clamp(p.y + Math.sin(a) * r, 1, MAP_SIZE - 1), t: L.rain.delay + i * 0.08 });
    }
  }
}

// ------------------------------------------------------------------ drawing
export function drawSol(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, S = TWINS.sol, now = performance.now();
  const luna = m.partner;
  // tether between the twins
  if (luna && !luna.hidden && m.state !== 'core') {
    const pulse = 0.5 + 0.5 * Math.sin(now / 200);
    const gather = m.state === 'gather';
    ctx.strokeStyle = gather ? `rgba(255,220,120,${0.5 + 0.5 * pulse})` : `rgba(220,200,255,${0.12 + 0.1 * pulse})`;
    ctx.lineWidth = gather ? 0.25 : 0.06;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(luna.x, luna.y); ctx.stroke();
  }
  if (m.state === 'core') { drawCore(ctx, m); return; }

  // telegraphs
  if (m.state === 'windup') {
    const k = 1 - m.t / m.castT, a = Math.atan2(m.lockY, m.lockX), reach = r + S.fang.reach;
    ctx.fillStyle = `rgba(255,60,40,${0.15 + 0.35 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, reach, a - S.fang.halfAngle, a + S.fang.halfAngle); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,190,90,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(m.x, m.y, reach, a - S.fang.halfAngle, a + S.fang.halfAngle); ctx.stroke();
  }
  if (m.state === 'telegraph') {
    const k = 1 - m.t / m.castT;
    ctx.strokeStyle = `rgba(255,170,40,${0.3 + 0.6 * k})`; ctx.lineWidth = r * 2 * (0.3 + 0.5 * k);
    ctx.setLineDash([0.4, 0.25]);
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * (S.lunge.dist + r), m.y + m.lockY * (S.lunge.dist + r)); ctx.stroke();
    ctx.setLineDash([]);
  }
  drawTwinBody(ctx, m, GOLD, '#7a4a0e', now);
  // twin blades
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;
  ctx.strokeStyle = m.state === 'windup' ? '#fff3c0' : '#e8d9a8'; ctx.lineWidth = 0.13; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const bx = m.x + px * r * 0.8 * s, by = m.y + py * r * 0.8 * s;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + fx * r * 1.1 + px * r * 0.25 * s, by + fy * r * 1.1 + py * r * 0.25 * s); ctx.stroke();
  }
}

export function drawLuna(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, L = TWINS.luna, now = performance.now();
  // Crescent Rain marks
  for (const k of m.marks) {
    const f = clamp(1 - k.t / L.rain.delay, 0, 1);
    ctx.fillStyle = `rgba(140,120,255,${0.12 + 0.2 * f})`;
    ctx.beginPath(); ctx.arc(k.x, k.y, L.rain.radius, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(200,190,255,${0.25 + 0.3 * f})`;
    ctx.beginPath(); ctx.arc(k.x, k.y, L.rain.radius * f, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(220,210,255,0.8)'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(k.x, k.y, L.rain.radius, 0, 7); ctx.stroke();
  }
  if (m.hidden) return;
  drawTwinBody(ctx, m, SILVER, '#3a3170', now);
  // orbiting crescent + bolt charge
  const a = now / 500;
  ctx.fillStyle = m.enraged ? '#ff8aa8' : '#e6e0ff';
  const cx = m.x + Math.cos(a) * r * 1.5, cy = m.y + Math.sin(a) * r * 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = '#05070a'; ctx.beginPath(); ctx.arc(cx + 0.12, cy - 0.06, 0.26, 0, 7); ctx.fill();
  if (m.novaWarn > 0) {
    const k = 1 - m.novaWarn / L.bolt.windup;
    ctx.fillStyle = `rgba(230,225,255,${0.4 + 0.5 * k})`;
    ctx.beginPath(); ctx.arc(m.x + m.faceX * r, m.y + m.faceY * r, 0.15 + 0.25 * k, 0, 7); ctx.fill();
  }
}

function drawTwinBody(ctx: CanvasRenderingContext2D, m: Monster, glow: string, dark: string, now: number) {
  const r = m.def.radius, hot = m.enraged;
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.06;
  const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.8);
  g.addColorStop(0, hot ? 'rgba(255,50,70,0.3)' : glow === GOLD ? 'rgba(255,190,70,0.25)' : 'rgba(180,170,255,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.9, r * 0.9, r * 0.35, 0, 0, 7); ctx.fill();
  ctx.fillStyle = m.flash > 0 ? '#fff' : m.def.color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = hot ? '#ff4d6d' : glow; ctx.lineWidth = 0.08; ctx.stroke();
  // emblem: sun rays for Sol, crescent for Luna
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, 7); ctx.fill();
  ctx.fillStyle = hot ? '#ff4d6d' : glow;
  if (m.kind === 'sol') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + now / 900;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75, 0.07, 0, 7); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, 7); ctx.fill();
    ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(x + r * 0.15, y - r * 0.08, r * 0.3, 0, 7); ctx.fill();
  }
  // eyes
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;
  ctx.fillStyle = m.state === 'stun' ? '#888' : hot ? '#ff2a4a' : '#fff';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + fx * r * 0.6 + px * r * 0.25 * s, y + fy * r * 0.6 + py * r * 0.25 * s, r * 0.09, 0, 7); ctx.fill(); }
  // stunned: spinning stars
  if (m.state === 'stun') {
    ctx.fillStyle = '#ffe27a';
    for (let i = 0; i < 3; i++) {
      const a = now / 250 + (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.7, y - r * 1.15 + Math.sin(a) * 0.15, 0.09, 0, 7); ctx.fill();
    }
  }
}

function drawCore(ctx: CanvasRenderingContext2D, m: Monster) {
  const now = performance.now(), R = 1.6;
  const k = clamp(1 - m.t / E.channel, 0, 1); // charge progress
  // corona grows as it charges
  const g = ctx.createRadialGradient(m.x, m.y, R * 0.8, m.x, m.y, R * (2.2 + 1.5 * k));
  g.addColorStop(0, `rgba(255,200,80,${0.5 + 0.4 * k})`); g.addColorStop(0.5, 'rgba(180,160,255,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, R * (2.2 + 1.5 * k), 0, 7); ctx.fill();
  // corona spikes
  ctx.strokeStyle = 'rgba(255,220,140,0.8)'; ctx.lineWidth = 0.08;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + now / 600, l = R * (1.15 + 0.25 * Math.sin(now / 90 + i * 1.7));
    ctx.beginPath(); ctx.moveTo(m.x + Math.cos(a) * R, m.y + Math.sin(a) * R); ctx.lineTo(m.x + Math.cos(a) * l, m.y + Math.sin(a) * l); ctx.stroke();
  }
  // black sun
  ctx.fillStyle = m.flash > 0 ? '#3a2a10' : '#05070a';
  ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.fill();
  // shield ring (what's left to break)
  const shield = clamp(m.coreLeft / m.coreMax, 0, 1);
  ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = 0.18;
  ctx.beginPath(); ctx.arc(m.x, m.y, R + 0.25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shield); ctx.stroke();
  // countdown ring
  ctx.strokeStyle = 'rgba(255,77,94,0.9)'; ctx.lineWidth = 0.1;
  ctx.beginPath(); ctx.arc(m.x, m.y, R + 0.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k)); ctx.stroke();
}
