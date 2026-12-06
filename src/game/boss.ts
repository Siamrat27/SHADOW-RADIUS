// Stage bosses: summon event, stage progression, and each boss's AI + drawing.
//   Stage 1 — Dread Juggernaut: Cleave, Rampage Dash, Seismic Slam, Bloodlust (+50% speed)
//   Stage 2 — Abyss Warden:     Orb Nova, Abyss Beam (can overlap), Bloodlust (non-stop orb spiral)
//   Stage 3 — Hollow Reaper:    see reaper.ts
//   Stage 4 — Eclipse Twins:    see twins.ts (two bodies, one HP pool on Sol)
// After the roster ends it loops with stronger stats.
import { audio } from '../audio';
import { BOSS, BOSS_ROSTER, BossKind, MAP_SIZE, MONSTERS, NIGHTMARE, REAPER, TWINS, WARDEN } from './config';
import { drawLuna, drawSol, spawnLuna, updateLuna, updateSol } from './twins';
import { drawReaper, updateReaper } from './reaper';
import { type Monster, silence } from './monster';
import { PR, Summon, World, clamp, rand } from './world';

export function gaugeNeed(stage: number) {
  const n = stage - 1;
  return Math.round(BOSS.gaugeBase * (1 + BOSS.gaugeGrowth * n + BOSS.gaugeCurve * n * n));
}

export function bossKindFor(stage: number): BossKind {
  return BOSS_ROSTER[(stage - 1) % BOSS_ROSTER.length];
}

/** How many times the roster has looped by this stage (0 for the first pass). */
function bossLoop(stage: number) {
  return Math.floor((stage - 1) / BOSS_ROSTER.length);
}

export function bossAtk(m: Monster, stage: number) {
  return m.dmg + BOSS.atkGrowth * bossLoop(stage);
}

/** Gauge full: despawn every monster, shake the screen and open a summoning circle near the player. */
export function startBossSummon(w: World) {
  for (const m of w.monsters) for (let i = 0; i < 6; i++) w.burst(m.x, m.y, '#2a0b10', 1);
  w.monsters.forEach(silence);
  w.monsters.length = 0;
  w.acids.length = 0;
  const kind = bossKindFor(w.stage);
  const p = w.p, R = BOSS.summonDist, r = MONSTERS[kind].radius + 0.5;
  let x = p.x, y = p.y;
  for (let tries = 0; tries < 24; tries++) {
    const a = Math.random() * Math.PI * 2;
    x = p.x + Math.cos(a) * R; y = p.y + Math.sin(a) * R;
    if (x > r && y > r && x < MAP_SIZE - r && y < MAP_SIZE - r) break;
  }
  w.summon = { x: clamp(x, r, MAP_SIZE - r), y: clamp(y, r, MAP_SIZE - r), t: BOSS.summonDelay };
  w.shake = 1.2;
  w.banner = { text: '⚠ BOSS ⚠', sub: `STAGE ${w.stage} · ${(MONSTERS[kind].title ?? MONSTERS[kind].name).toUpperCase()}`, color: '#ff4d5e', life: 3 };
  audio.sfx('warning');
  audio.music('boss');
}

/** Counts the summoning circle down and brings the boss in when it finishes. */
export function updateSummon(w: World, dt: number) {
  const s = w.summon;
  if (!s) return;
  s.t -= dt;
  for (let i = 0; i < 3; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(0.5, 2.2);
    w.particles.push({ x: s.x + Math.cos(a) * r, y: s.y + Math.sin(a) * r, vx: -Math.cos(a) * 2, vy: -Math.sin(a) * 2 - 1, life: 0.5, max: 0.5, color: i ? '#ff3344' : '#ffb347', size: 0.12 });
  }
  if (s.t > 0) return;
  w.summon = null;
  const m = w.spawn(bossKindFor(w.stage), { x: s.x, y: s.y })!;
  const n = bossLoop(w.stage);
  const mult = w.nightmare ? NIGHTMARE.bossMult : 1; // spawn() already doubled ATK in Nightmare
  m.maxHp = m.hp = Math.round(m.def.hp * (1 + BOSS.hpGrowth * n) * mult);
  m.expValue = Math.round((m.def.exp + BOSS.expGrowth * n) * mult);
  m.atkCd = 1; m.slamCd = 3; m.rampCd = 4; // Juggernaut openers
  m.novaCd = 1.5; m.beamCd = 4; // Warden openers
  m.stepCd = REAPER.step.first; m.veilCd = REAPER.veil.first; // Reaper openers
  m.faceX = Math.sign(w.p.x - s.x) || 1; m.faceY = 0;
  w.boss = m;
  if (m.kind === 'sol') spawnLuna(w, m);
  w.shake = 0.8;
  for (let i = 0; i < 50; i++) w.burst(s.x, s.y, i % 2 ? '#ff3344' : '#5b3a2e', 1);
  audio.sfx('roar');
}

/** Boss died: next stage, gauge resets. */
export function onBossKilled(w: World, m: Monster) {
  w.boss = null;
  w.stage++;
  // twin bosses die together
  for (const o of w.monsters) if (o.link === m) { o.hp = 0; for (let i = 0; i < 60; i++) w.burst(o.x, o.y, i % 2 ? o.def.color : '#ffd27a', 1); }
  // clear every projectile still in flight, with a small pop where each one was
  for (const a of w.acids) w.burst(a.x, a.y, a.color, 3);
  w.acids.length = 0;
  // victory reward: full heal (not in Nightmare)
  if (!w.nightmare) {
    const healed = Math.ceil(w.p.maxHp - w.p.hp);
    w.p.hp = w.p.maxHp;
    if (healed > 0) w.addText(w.p.x, w.p.y - 1.1, `+${healed} HP`, '#7dffb0');
    for (let i = 0; i < 16; i++) w.burst(w.p.x, w.p.y, '#7dffb0', 1);
  }
  w.gauge = 0;
  for (let i = 0; i < 80; i++) w.burst(m.x, m.y, i % 2 ? m.def.color : '#ffd27a', 1);
  w.banner = { text: `STAGE ${w.stage}`, sub: `BOSS DEFEATED · +${m.expValue} EXP${w.nightmare ? '' : ' · HP FULL'}`, color: '#ffd27a', life: 3 };
  w.shake = 0.5;
  audio.sfx('bossdown');
  audio.music('battle');
}

export function updateBoss(w: World, m: Monster, dt: number) {
  // left far behind: burrow and resurface near the player
  if (Math.hypot(w.p.x - m.x, w.p.y - m.y) > BOSS.leashDist && m.state === 'chase' && m.beamT <= 0 && m.beamWarn <= 0) {
    const pt = w.ringPoint(m.def.radius);
    if (pt) { w.burst(m.x, m.y, m.def.color, 20); m.x = pt.x; m.y = pt.y; audio.sfx('roar', 3); }
  }
  m.flash -= dt;
  // Passive — Bloodlust (each boss reacts differently below). Luna follows Sol's shared HP.
  const enrageAt = m.kind === 'warden' ? WARDEN.bloodlust.hpFrac : m.kind === 'reaper' ? REAPER.bloodlust.hpFrac : m.kind === 'sol' ? TWINS.bloodlust.hpFrac : BOSS.bloodlust.hpFrac;
  if (!m.link && !m.enraged && m.hp < m.maxHp * (w.nightmare ? NIGHTMARE.bloodlustHp : enrageAt)) {
    m.enraged = true;
    w.banner = { text: 'BLOODLUST!', sub: '', color: '#ff2a2a', life: 2 };
    w.shake = 0.6;
    audio.sfx('roar');
  }
  if (m.kind === 'warden') updateWarden(w, m, dt);
  else if (m.kind === 'reaper') updateReaper(w, m, dt);
  else if (m.kind === 'sol') updateSol(w, m, dt);
  else if (m.kind === 'luna') updateLuna(w, m, dt);
  else updateJuggernaut(w, m, dt);
  m.x = clamp(m.x, m.def.radius, MAP_SIZE - m.def.radius);
  m.y = clamp(m.y, m.def.radius, MAP_SIZE - m.def.radius);
}

export function drawBoss(ctx: CanvasRenderingContext2D, m: Monster) {
  if (m.kind === 'warden') drawWarden(ctx, m);
  else if (m.kind === 'reaper') drawReaper(ctx, m);
  else if (m.kind === 'sol') drawSol(ctx, m);
  else if (m.kind === 'luna') drawLuna(ctx, m);
  else drawJuggernaut(ctx, m);
}

// ======================================================================= Dread Juggernaut
function updateJuggernaut(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, B = BOSS;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  m.atkCd -= dt; m.slamCd -= dt; m.rampCd -= dt; m.wobble += dt * 2;
  const atk = bossAtk(m, w.stage);
  const speed = def.speed * (m.enraged ? B.bloodlust.speedMult : 1);
  const gap = dist - def.radius - PR; // space between the two bodies

  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      if (m.slamCd <= 0 && dist <= B.slam.triggerDist) {
        m.state = 'slam'; m.t = B.slam.charge;
      } else if (m.rampCd <= 0 && dist >= B.rampage.minDist) {
        m.state = 'telegraph'; m.t = B.rampage.telegraph; m.dashLeft = B.rampage.count;
        m.lockX = nx; m.lockY = ny; m.dashLen = dist + B.rampage.overshoot;
      } else if (gap <= B.cleave.length * 0.7) {
        if (m.atkCd <= 0) { m.state = 'windup'; m.t = B.cleave.windup; m.lockX = nx; m.lockY = ny; }
      } else {
        m.x += nx * speed * dt; m.y += ny * speed * dt;
      }
      break;
    }
    case 'windup': { // Cleave: 3 wide × 1 long in front
      m.t -= dt;
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) {
        m.state = 'chase'; m.atkCd = B.cleave.cooldown;
        const f = dx * m.lockX + dy * m.lockY, s = -dx * m.lockY + dy * m.lockX;
        if (f >= def.radius - 0.4 - PR && f <= def.radius + B.cleave.length + PR && Math.abs(s) <= B.cleave.width / 2 + PR) {
          w.hurtPlayer(Math.round(atk * B.cleave.mult), m.x, m.y, false);
        }
        audio.sfx('hit');
        const cx = m.x + m.lockX * (def.radius + 0.5), cy = m.y + m.lockY * (def.radius + 0.5);
        for (let i = 0; i < 12; i++) w.burst(cx - m.lockY * rand(-1.5, 1.5), cy + m.lockX * rand(-1.5, 1.5), '#c9a27a', 1);
      }
      break;
    }
    case 'telegraph': { // Rampage Dash aim
      m.t -= dt;
      if (m.t > 0.25) { m.lockX = nx; m.lockY = ny; m.dashLen = dist + B.rampage.overshoot; }
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) { m.state = 'dash'; m.t = m.dashLen / B.rampage.speed; m.dashHit = false; audio.sfx('dash'); }
      break;
    }
    case 'dash': {
      m.t -= dt;
      m.x += m.lockX * B.rampage.speed * dt; m.y += m.lockY * B.rampage.speed * dt;
      if (!m.dashHit && dist <= def.radius + PR + 0.1) {
        m.dashHit = true;
        w.hurtPlayer(Math.round(atk * B.rampage.mult), m.x, m.y, true);
      }
      if (Math.random() < 0.8) w.particles.push({ x: m.x - m.lockX * def.radius, y: m.y - m.lockY * def.radius, vx: rand(-1, 1), vy: rand(-1, 1), life: 0.35, max: 0.35, color: '#8a6a50', size: 0.18 });
      const hitWall = m.x <= def.radius || m.y <= def.radius || m.x >= MAP_SIZE - def.radius || m.y >= MAP_SIZE - def.radius;
      if (hitWall) w.shake = Math.max(w.shake, 0.3);
      if (m.t <= 0 || hitWall) {
        m.dashLeft--;
        if (m.dashLeft > 0) { m.state = 'telegraph'; m.t = B.rampage.retarget; }
        else { m.state = 'recover'; m.t = 0.9; m.rampCd = B.rampage.cooldown; }
      }
      break;
    }
    case 'slam': { // Seismic Slam: 5×5 around itself
      m.t -= dt;
      if (m.t <= 0) {
        m.state = 'recover'; m.t = 0.5; m.slamCd = B.slam.cooldown;
        w.shake = Math.max(w.shake, 0.5);
        audio.sfx('slam');
        const h = B.slam.size / 2;
        for (let i = 0; i < 40; i++) {
          const e = rand(-h, h), side = Math.floor(Math.random() * 4);
          const px = side < 2 ? e : side === 2 ? -h : h, py = side < 2 ? (side ? h : -h) : e;
          w.particles.push({ x: m.x + px, y: m.y + py, vx: px * 0.8, vy: py * 0.8, life: 0.45, max: 0.45, color: '#c9a27a', size: 0.16 });
        }
        if (Math.abs(dx) <= h + PR && Math.abs(dy) <= h + PR) w.hurtPlayer(Math.round(atk * B.slam.mult), m.x, m.y, false);
      }
      break;
    }
    case 'recover':
      m.t -= dt;
      if (m.t <= 0) m.state = 'chase';
      break;
  }
}

export function drawSummon(ctx: CanvasRenderingContext2D, s: Summon) {
  const k = clamp(1 - s.t / BOSS.summonDelay, 0, 1);
  const R = 2.2;
  const spin = performance.now() / 400;
  ctx.fillStyle = `rgba(120,0,15,${0.25 + 0.35 * k})`;
  ctx.beginPath(); ctx.arc(s.x, s.y, R * k, 0, 7); ctx.fill();
  ctx.strokeStyle = `rgba(255,60,70,${0.5 + 0.5 * k})`; ctx.lineWidth = 0.08;
  ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, 7); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = spin + (i * 2 * Math.PI * 2) / 5;
    const px = s.x + Math.cos(a) * R * 0.92, py = s.y + Math.sin(a) * R * 0.92;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.stroke();
}

function drawJuggernaut(ctx: CanvasRenderingContext2D, m: Monster) {
  const def = m.def, r = def.radius, B = BOSS;
  // --- telegraphs on the ground
  if (m.state === 'windup') {
    const k = 1 - m.t / B.cleave.windup;
    const fx = m.lockX, fy = m.lockY, sx = -fy, sy = fx;
    const near = r - 0.2, far = r + B.cleave.length, hw = B.cleave.width / 2;
    ctx.fillStyle = `rgba(255,40,40,${0.18 + 0.4 * k})`;
    ctx.beginPath();
    ctx.moveTo(m.x + fx * near + sx * hw, m.y + fy * near + sy * hw);
    ctx.lineTo(m.x + fx * far + sx * hw, m.y + fy * far + sy * hw);
    ctx.lineTo(m.x + fx * far - sx * hw, m.y + fy * far - sy * hw);
    ctx.lineTo(m.x + fx * near - sx * hw, m.y + fy * near - sy * hw);
    ctx.closePath(); ctx.fill();
  }
  if (m.state === 'telegraph') {
    const total = m.dashLeft === B.rampage.count ? B.rampage.telegraph : B.rampage.retarget;
    const k = Math.min(1, 1 - m.t / total);
    ctx.strokeStyle = `rgba(255,60,40,${0.2 + 0.5 * k})`; ctx.lineWidth = r * 2;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * m.dashLen, m.y + m.lockY * m.dashLen); ctx.stroke();
    ctx.strokeStyle = `rgba(255,200,80,${0.5 + 0.5 * k})`; ctx.lineWidth = 0.06; ctx.setLineDash([0.4, 0.3]);
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * m.dashLen, m.y + m.lockY * m.dashLen); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (m.state === 'slam') {
    const k = 1 - m.t / B.slam.charge, h = B.slam.size / 2;
    ctx.fillStyle = `rgba(255,30,30,${0.12 + 0.25 * k})`;
    ctx.fillRect(m.x - h, m.y - h, h * 2, h * 2);
    ctx.fillStyle = `rgba(255,60,60,${0.25 + 0.3 * k})`;
    ctx.fillRect(m.x - h * k, m.y - h * k, h * 2 * k, h * 2 * k);
    ctx.strokeStyle = 'rgba(255,90,90,0.9)'; ctx.lineWidth = 0.08;
    ctx.strokeRect(m.x - h, m.y - h, h * 2, h * 2);
  }
  // --- body (3x3 armored brute)
  const shakeX = m.state === 'slam' ? rand(-0.06, 0.06) : 0;
  const x = m.x + shakeX, y = m.y + Math.sin(m.wobble * 3) * 0.03;
  if (m.enraged) {
    const a = 0.35 + 0.2 * Math.sin(performance.now() / 90);
    const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.6);
    g.addColorStop(0, `rgba(255,0,0,${a})`); g.addColorStop(1, 'rgba(255,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(x, y + r * 0.75, r * 1.05, r * 0.45, 0, 0, 7); ctx.fill();
  const ang = Math.atan2(m.faceY, m.faceX);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  const flash = m.flash > 0;
  // shoulders / fists
  ctx.fillStyle = flash ? '#fff' : '#3b2620';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(r * 0.35, s * r * 0.95, r * 0.42, 0, 7); ctx.fill(); }
  // torso
  ctx.fillStyle = flash ? '#fff' : (m.enraged ? '#7a2a1e' : def.color);
  ctx.beginPath(); ctx.roundRect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7, r * 0.35); ctx.fill();
  ctx.strokeStyle = '#1a0f0b'; ctx.lineWidth = 0.08; ctx.stroke();
  // armor plates
  ctx.fillStyle = flash ? '#fff' : '#7d7470';
  ctx.fillRect(-r * 0.6, -r * 0.55, r * 0.5, r * 1.1);
  ctx.fillStyle = flash ? '#fff' : '#9a918c';
  ctx.fillRect(-r * 0.05, -r * 0.7, r * 0.35, r * 1.4);
  // horns
  ctx.fillStyle = '#e6dccb';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(r * 0.45, s * r * 0.35); ctx.lineTo(r * 1.15, s * r * 0.75); ctx.lineTo(r * 0.55, s * r * 0.6); ctx.fill();
  }
  // eyes
  const eye = m.state === 'chase' && !m.enraged ? '#ffb347' : '#ff2020';
  ctx.fillStyle = eye; ctx.shadowColor = eye; ctx.shadowBlur = 0.4;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(r * 0.6, s * r * 0.22, r * 0.11, 0, 7); ctx.fill(); }
  ctx.shadowBlur = 0;
  ctx.restore();
}

// ======================================================================= Abyss Warden
const ORB_COLOR = '#b26bff';
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Length of a ray from (x, y) at angle `a` until it hits the map edge. */
function rayToWall(x: number, y: number, a: number, max: number) {
  const cx = Math.cos(a), cy = Math.sin(a);
  let t = max;
  if (cx > 1e-6) t = Math.min(t, (MAP_SIZE - x) / cx); else if (cx < -1e-6) t = Math.min(t, -x / cx);
  if (cy > 1e-6) t = Math.min(t, (MAP_SIZE - y) / cy); else if (cy < -1e-6) t = Math.min(t, -y / cy);
  return Math.max(0, t);
}

function fireOrb(w: World, m: Monster, a: number, dmg: number) {
  const W = WARDEN.nova;
  w.acids.push({
    x: m.x + Math.cos(a) * m.def.radius, y: m.y + Math.sin(a) * m.def.radius,
    vx: Math.cos(a) * W.speed, vy: Math.sin(a) * W.speed,
    dist: 0, maxDist: W.maxDist, dmg, radius: W.radius, color: m.enraged ? '#ff4d7a' : ORB_COLOR,
  });
}

/** Slow tank. Skill 1 Orb Nova and Skill 2 Abyss Beam tick on separate timers so they can overlap. */
function updateWarden(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, W = WARDEN;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const toPlayer = Math.atan2(dy, dx);
  const atk = bossAtk(m, w.stage);
  m.novaCd -= dt; m.beamCd -= dt; m.wobble += dt * 1.5;

  // slow drift toward the player; plants itself while the beam is out
  const beaming = m.beamT > 0 || m.beamWarn > 0;
  if (!beaming && dist > W.keepDist) { m.x += (dx / dist) * def.speed * dt; m.y += (dy / dist) * def.speed * dt; }
  if (!beaming) { m.faceX = dx / dist; m.faceY = dy / dist; }

  // ---- Skill 1: Orb Nova (Bloodlust: never-ending spiral instead)
  const orbDmg = Math.max(1, Math.round(atk * W.nova.mult));
  if (m.enraged) {
    m.spiralT -= dt;
    while (m.spiralT <= 0) {
      m.spiralT += W.bloodlust.every;
      for (let i = 0; i < W.bloodlust.arms; i++) fireOrb(w, m, m.spiralAng + (i / W.bloodlust.arms) * Math.PI * 2, orbDmg);
      m.spiralAng += W.bloodlust.spin;
      audio.sfx('spit', 0.25);
    }
  } else if (m.novaWarn > 0) {
    m.novaWarn -= dt;
    if (m.novaWarn <= 0) {
      const off = Math.random() * Math.PI * 2;
      for (let i = 0; i < W.nova.count; i++) fireOrb(w, m, off + (i / W.nova.count) * Math.PI * 2, orbDmg);
      audio.sfx('spit');
    }
  } else if (m.novaCd <= 0 && dist < W.nova.range) {
    m.novaWarn = W.nova.windup;
    m.novaCd = W.nova.cooldown;
  }

  // ---- Skill 2: Abyss Beam — warns, then fires to the map edge for 3 s, turning after the player
  if (m.beamWarn > 0) {
    m.beamWarn -= dt;
    if (m.beamWarn > W.beam.lockTime) m.beamAng = toPlayer; // tracks you, then locks just before firing
    if (m.beamWarn <= 0) { m.beamT = W.beam.duration; m.beamTick = 0; audio.sfx('roar', 1); }
  } else if (m.beamT > 0) {
    m.beamT -= dt;
    const turn = W.beam.turnRate * dt;
    m.beamAng += clamp(angDiff(toPlayer, m.beamAng), -turn, turn);
    m.beamTick -= dt;
    const bx = Math.cos(m.beamAng), by = Math.sin(m.beamAng);
    const along = dx * bx + dy * by, across = Math.abs(-dx * by + dy * bx);
    if (m.beamTick <= 0 && along > 0 && along < m.beamLen && across <= W.beam.width / 2 + PR) {
      if (w.hurtPlayer(Math.round(atk * W.beam.mult), m.x, m.y, false)) m.beamTick = W.beam.tick;
    }
    if (Math.random() < 0.7) {
      const e = m.beamLen * Math.random();
      w.particles.push({ x: m.x + bx * e, y: m.y + by * e, vx: rand(-1, 1), vy: rand(-1, 1), life: 0.3, max: 0.3, color: '#e0c2ff', size: 0.1 });
    }
    if (m.beamT <= 0) m.beamCd = W.beam.cooldown;
  } else if (m.beamCd <= 0 && dist < W.beam.range) {
    m.beamWarn = W.beam.warn;
    m.beamAng = toPlayer;
  }
  m.beamLen = rayToWall(m.x, m.y, m.beamAng, W.beam.maxLen);
  if (beaming) { m.faceX = Math.cos(m.beamAng); m.faceY = Math.sin(m.beamAng); }
}

function drawWarden(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, W = WARDEN, now = performance.now();
  const x = m.x, y = m.y + Math.sin(m.wobble * 2) * 0.08; // floats
  const hot = m.enraged;

  // beam warning: thin flickering line along the coming beam
  if (m.beamWarn > 0) {
    const k = 1 - m.beamWarn / W.beam.warn;
    ctx.strokeStyle = `rgba(255,60,90,${0.3 + 0.6 * k * (0.6 + 0.4 * Math.sin(now / 40))})`;
    const locked = m.beamWarn <= W.beam.lockTime; // solid line = aim locked, move now
    ctx.lineWidth = locked ? 0.35 : 0.08 + 0.15 * k; ctx.setLineDash(locked ? [] : [0.5, 0.3]);
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + Math.cos(m.beamAng) * m.beamLen, m.y + Math.sin(m.beamAng) * m.beamLen); ctx.stroke();
    ctx.setLineDash([]);
  }
  // beam
  if (m.beamT > 0) {
    const ex = m.x + Math.cos(m.beamAng) * m.beamLen, ey = m.y + Math.sin(m.beamAng) * m.beamLen;
    const flick = 0.85 + 0.15 * Math.sin(now / 25);
    ctx.lineCap = 'round';
    ctx.strokeStyle = hot ? 'rgba(255,40,80,0.35)' : 'rgba(150,70,255,0.35)'; ctx.lineWidth = W.beam.width * 1.9 * flick;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = hot ? '#ff5a7a' : '#a560ff'; ctx.lineWidth = W.beam.width * flick;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = W.beam.width * 0.35;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex, ey, 0.35 * flick, 0, 7); ctx.fill();
  }

  // aura
  const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.9);
  g.addColorStop(0, hot ? 'rgba(255,30,60,0.35)' : 'rgba(140,70,255,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.9, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.95, r * 0.9, r * 0.35, 0, 0, 7); ctx.fill();

  // orbiting shards
  for (let i = 0; i < 4; i++) {
    const a = now / 700 + (i * Math.PI) / 2, R = r * 1.35;
    const sx = x + Math.cos(a) * R, sy = y + Math.sin(a) * R * 0.8;
    ctx.fillStyle = hot ? '#ff4d6d' : '#7d5cff';
    ctx.beginPath(); ctx.moveTo(sx, sy - 0.28); ctx.lineTo(sx + 0.14, sy); ctx.lineTo(sx, sy + 0.28); ctx.lineTo(sx - 0.14, sy); ctx.fill();
  }

  // obsidian body (octagon)
  const flash = m.flash > 0;
  ctx.fillStyle = flash ? '#fff' : m.def.color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = hot ? '#ff4d6d' : '#6a4cff'; ctx.lineWidth = 0.08; ctx.stroke();
  // cracks
  ctx.strokeStyle = hot ? 'rgba(255,80,100,0.7)' : 'rgba(160,120,255,0.55)'; ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.8, y - r * 0.2); ctx.lineTo(x - r * 0.45, y - r * 0.05); ctx.lineTo(x - r * 0.55, y + r * 0.4);
  ctx.moveTo(x + r * 0.7, y + r * 0.4); ctx.lineTo(x + r * 0.4, y + r * 0.2); ctx.lineTo(x + r * 0.5, y - r * 0.3);
  ctx.stroke();

  // the eye: grows bright before Orb Nova, iris tracks its target
  const charge = m.novaWarn > 0 ? 1 - m.novaWarn / W.nova.windup : 0;
  ctx.fillStyle = '#e9e1f7'; ctx.beginPath(); ctx.ellipse(x, y, r * 0.62, r * 0.42, 0, 0, 7); ctx.fill();
  const ix = x + m.faceX * r * 0.18, iy = y + m.faceY * r * 0.12;
  ctx.fillStyle = hot ? '#d1123a' : '#5b2bd6';
  ctx.beginPath(); ctx.arc(ix, iy, r * (0.3 + 0.08 * charge), 0, 7); ctx.fill();
  ctx.fillStyle = '#0a0612'; ctx.beginPath(); ctx.ellipse(ix, iy, r * 0.07, r * 0.22, 0, 0, 7); ctx.fill();
  if (charge > 0) {
    ctx.strokeStyle = `rgba(200,150,255,${0.4 + 0.6 * charge})`; ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.arc(x, y, r * (1 + 0.6 * charge), 0, 7); ctx.stroke();
  }
}
