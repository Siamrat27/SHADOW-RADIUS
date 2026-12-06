// Stage boss: summon event, Dread Juggernaut AI (Cleave, Rampage Dash, Seismic Slam, Bloodlust),
// stage progression on defeat, and drawing.
import { audio } from '../audio';
import { BOSS, MAP_SIZE, MONSTERS } from './config';
import type { Monster } from './monster';
import { PR, Summon, World, clamp, rand } from './world';

export function gaugeNeed(stage: number) {
  return Math.round(BOSS.gaugeBase * (1 + BOSS.gaugeGrowth * (stage - 1)));
}

export function bossAtk(stage: number) {
  return MONSTERS.boss.dmg + BOSS.atkGrowth * (stage - 1);
}

/** Gauge full: despawn every monster, shake the screen and open a summoning circle near the player. */
export function startBossSummon(w: World) {
  for (const m of w.monsters) for (let i = 0; i < 6; i++) w.burst(m.x, m.y, '#2a0b10', 1);
  w.monsters.length = 0;
  w.acids.length = 0;
  const p = w.p, R = BOSS.summonDist, r = MONSTERS.boss.radius + 0.5;
  let x = p.x, y = p.y;
  for (let tries = 0; tries < 24; tries++) {
    const a = Math.random() * Math.PI * 2;
    x = p.x + Math.cos(a) * R; y = p.y + Math.sin(a) * R;
    if (x > r && y > r && x < MAP_SIZE - r && y < MAP_SIZE - r) break;
  }
  w.summon = { x: clamp(x, r, MAP_SIZE - r), y: clamp(y, r, MAP_SIZE - r), t: BOSS.summonDelay };
  w.shake = 1.2;
  w.banner = { text: '⚠ BOSS ⚠', sub: `STAGE ${w.stage} · DREAD JUGGERNAUT`, color: '#ff4d5e', life: 3 };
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
  const m = w.spawn('boss', { x: s.x, y: s.y })!;
  const n = w.stage - 1;
  m.maxHp = m.hp = Math.round(m.def.hp * (1 + BOSS.hpGrowth * n));
  m.expValue = m.def.exp + BOSS.expGrowth * n;
  m.atkCd = 1; m.slamCd = 3; m.rampCd = 4;
  m.faceX = Math.sign(w.p.x - s.x) || 1; m.faceY = 0;
  w.boss = m;
  w.shake = 0.8;
  for (let i = 0; i < 50; i++) w.burst(s.x, s.y, i % 2 ? '#ff3344' : '#5b3a2e', 1);
  audio.sfx('roar');
}

/** Boss died: next stage, gauge resets. */
export function onBossKilled(w: World, m: Monster) {
  w.boss = null;
  w.stage++;
  w.gauge = 0;
  for (let i = 0; i < 80; i++) w.burst(m.x, m.y, i % 2 ? m.def.color : '#ffd27a', 1);
  w.banner = { text: `STAGE ${w.stage}`, sub: `BOSS DEFEATED · +${m.expValue} EXP`, color: '#ffd27a', life: 3 };
  w.shake = 0.5;
  audio.sfx('bossdown');
  audio.music('battle');
}

/** Dread Juggernaut AI. Damage = ATK × skill multiplier. */
export function updateBoss(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, B = BOSS;
  let dx = p.x - m.x, dy = p.y - m.y;
  let dist = Math.hypot(dx, dy) || 0.0001;
  if (dist > B.leashDist && m.state === 'chase') {
    // left far behind: burrow and resurface near the player
    const pt = w.ringPoint(def.radius);
    if (pt) { w.burst(m.x, m.y, def.color, 20); m.x = pt.x; m.y = pt.y; audio.sfx('roar', 3); }
    dx = p.x - m.x; dy = p.y - m.y; dist = Math.hypot(dx, dy) || 0.0001;
  }
  const nx = dx / dist, ny = dy / dist;
  m.atkCd -= dt; m.slamCd -= dt; m.rampCd -= dt; m.flash -= dt; m.wobble += dt * 2;
  const atk = bossAtk(w.stage);

  // Passive — Bloodlust
  if (!m.enraged && m.hp < m.maxHp * B.bloodlust.hpFrac) {
    m.enraged = true;
    w.banner = { text: 'BLOODLUST!', sub: 'Dread Juggernaut คลั่ง · Speed +50%', color: '#ff2a2a', life: 2 };
    w.shake = 0.6;
    audio.sfx('roar');
  }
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
  m.x = clamp(m.x, def.radius, MAP_SIZE - def.radius);
  m.y = clamp(m.y, def.radius, MAP_SIZE - def.radius);
}

export function drawSummon(ctx: CanvasRenderingContext2D, s: Summon) {
  const k = 1 - s.t / BOSS.summonDelay;
  const R = MONSTERS.boss.radius + 0.6;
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

export function drawBoss(ctx: CanvasRenderingContext2D, m: Monster) {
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
