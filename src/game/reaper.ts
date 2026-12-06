// Stage 3 boss — Hollow Reaper.
//   Skill 1 Reaper Sweep: huge half-circle scythe swing in front of it.
//   Skill 2 Shadow Step: fades out, reappears behind the player and sweeps at once.
//   Skill 3 Veil: turns invisible (still attacks) until the player deals enough damage to it.
//   Bloodlust: Shadow Step far more often and moves faster.
import { audio } from '../audio';
import { MAP_SIZE, REAPER } from './config';
import { bossAtk } from './boss';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';

function startSweep(m: Monster, nx: number, ny: number, windup: number) {
  m.state = 'windup';
  m.t = m.castT = windup;
  m.lockX = nx; m.lockY = ny;
  m.faceX = nx; m.faceY = ny;
}

function smoke(w: World, x: number, y: number, n: number) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(0.5, 3);
    w.particles.push({ x: x + rand(-0.4, 0.4), y: y + rand(-0.4, 0.4), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5, life: 0.6, max: 0.6, color: i % 3 ? '#20302f' : '#6ff0e0', size: 0.22 });
  }
}

export function updateReaper(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, R = REAPER;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  m.atkCd -= dt; m.stepCd -= dt; m.veilCd -= dt; m.wobble += dt * 2;

  // ---- Skill 3: Veil — damage taken while invisible wears it down
  const taken = m.lastHp - m.hp;
  m.lastHp = m.hp;
  if (m.veiled && taken > 0) {
    m.veilLeft -= taken;
    if (m.veilLeft <= 0) {
      m.veiled = false;
      m.veilCd = R.veil.cooldown;
      smoke(w, m.x, m.y, 30);
      w.addText(m.x, m.y - def.radius - 0.4, 'REVEALED', '#6ff0e0');
      audio.sfx('vanish');
    }
  }
  if (!m.veiled && m.veilCd <= 0 && m.state === 'chase') {
    m.veiled = true;
    m.veilLeft = m.maxHp * R.veil.breakFrac;
    smoke(w, m.x, m.y, 30);
    audio.sfx('vanish');
  }

  const speed = def.speed * (m.enraged ? R.bloodlust.speedMult : 1);
  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      if (m.stepCd <= 0 && dist > 2) {
        // ---- Skill 2: Shadow Step
        m.state = 'fade'; m.t = R.step.fade;
        audio.sfx('dash');
      } else if (dist <= R.sweep.triggerDist && m.atkCd <= 0) {
        startSweep(m, nx, ny, R.sweep.windup);
      } else if (dist > def.radius + PR + 0.4) {
        m.x += nx * speed * dt; m.y += ny * speed * dt;
      }
      break;
    }
    case 'fade': {
      m.t -= dt;
      if (m.t <= 0) {
        smoke(w, m.x, m.y, 16);
        // reappear behind the player: opposite of where they are aiming
        const r = def.radius;
        m.x = clamp(p.x - p.aimX * R.step.behind, r, MAP_SIZE - r);
        m.y = clamp(p.y - p.aimY * R.step.behind, r, MAP_SIZE - r);
        smoke(w, m.x, m.y, 16);
        const ddx = p.x - m.x, ddy = p.y - m.y, d = Math.hypot(ddx, ddy) || 1;
        startSweep(m, ddx / d, ddy / d, R.step.windup);
        m.stepCd = m.enraged ? R.bloodlust.stepCooldown : R.step.cooldown;
        audio.sfx('dash');
      }
      break;
    }
    case 'windup': {
      m.t -= dt;
      if (m.t <= 0) {
        // ---- Skill 1: Reaper Sweep — everything in the front half-circle
        const S = R.sweep;
        const front = nx * m.lockX + ny * m.lockY;
        if (dist <= S.radius + PR && (front >= -0.05 || dist <= def.radius + PR)) {
          w.hurtPlayer(Math.round(atk * S.mult), m.x, m.y, false);
        }
        const a0 = Math.atan2(m.lockY, m.lockX);
        for (let i = 0; i < 26; i++) {
          const a = a0 - Math.PI / 2 + (i / 25) * Math.PI, rr = rand(1.5, S.radius);
          w.particles.push({ x: m.x + Math.cos(a) * rr, y: m.y + Math.sin(a) * rr, vx: -Math.sin(a) * 4, vy: Math.cos(a) * 4, life: 0.3, max: 0.3, color: m.enraged ? '#ff5a7a' : '#9ff8ec', size: 0.14 });
        }
        w.shake = Math.max(w.shake, 0.25);
        audio.sfx('slash');
        m.state = 'recover'; m.t = S.recover; m.atkCd = S.cooldown;
      }
      break;
    }
    case 'recover': {
      m.t -= dt;
      if (m.t <= 0) m.state = 'chase';
      break;
    }
  }
}

export function drawReaper(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, R = REAPER, now = performance.now();
  const hot = m.enraged;

  // Reaper Sweep telegraph — always visible, even while veiled
  if (m.state === 'windup') {
    const k = 1 - m.t / m.castT, a = Math.atan2(m.lockY, m.lockX), SR = R.sweep.radius;
    ctx.fillStyle = `rgba(255,40,70,${0.1 + 0.12 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, SR, a - Math.PI / 2, a + Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(255,40,70,${0.25 + 0.25 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, SR * k, a - Math.PI / 2, a + Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,120,140,${0.5 + 0.5 * k})`; ctx.lineWidth = 0.07;
    ctx.beginPath(); ctx.arc(m.x, m.y, SR, a - Math.PI / 2, a + Math.PI / 2); ctx.stroke();
  }

  if (m.veiled) {
    // almost invisible: a faint ripple and a glint of eyes
    const pulse = 0.5 + 0.5 * Math.sin(now / 260 + m.wobble);
    ctx.strokeStyle = `rgba(150,255,240,${0.05 + 0.06 * pulse})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(m.x, m.y, r * (0.9 + 0.15 * pulse), 0, 7); ctx.stroke();
    if (m.flash > 0) { // a hit makes it shimmer for a moment
      ctx.fillStyle = 'rgba(200,255,250,0.25)'; ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, 7); ctx.fill();
    }
    return;
  }

  const alpha = m.state === 'fade' ? Math.max(0, m.t / R.step.fade) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.08;
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;

  // ghostly aura + shadow
  const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.8);
  g.addColorStop(0, hot ? 'rgba(255,40,80,0.3)' : 'rgba(80,255,220,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.9, r * 0.9, r * 0.35, 0, 0, 7); ctx.fill();

  // scythe: handle along the side, blade swung forward (raised during wind-up)
  const raise = m.state === 'windup' ? 1 - m.t / m.castT : 0;
  const side = 1;
  const hx = x + px * r * 0.9 * side, hy = y + py * r * 0.9 * side;
  const ang = Math.atan2(fy, fx) - (0.4 + 1.2 * raise) * side;
  const tx = hx + Math.cos(ang) * r * 1.8, ty = hy + Math.sin(ang) * r * 1.8;
  ctx.strokeStyle = '#3b2a1e'; ctx.lineWidth = 0.12; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(hx - Math.cos(ang) * r * 0.5, hy - Math.sin(ang) * r * 0.5); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.fillStyle = hot ? '#ff9aa8' : '#d6fff8';
  const ba = ang + Math.PI / 2 * side;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.quadraticCurveTo(tx + Math.cos(ba) * r * 1.2 + Math.cos(ang) * r * 0.6, ty + Math.sin(ba) * r * 1.2 + Math.sin(ang) * r * 0.6, tx + Math.cos(ba) * r * 1.6 - Math.cos(ang) * r * 0.4, ty + Math.sin(ba) * r * 1.6 - Math.sin(ang) * r * 0.4);
  ctx.quadraticCurveTo(tx + Math.cos(ba) * r * 0.8, ty + Math.sin(ba) * r * 0.8, tx, ty);
  ctx.fill();

  // tattered cloak
  ctx.fillStyle = m.flash > 0 ? '#fff' : m.def.color;
  ctx.beginPath();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (Math.sin(a) > 0.2 ? 1 + 0.12 * Math.sin(i * 2.7 + m.wobble * 3) : 0.95);
    const qx = x + Math.cos(a) * rr, qy = y + Math.sin(a) * rr;
    if (i) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = hot ? 'rgba(255,70,100,0.8)' : 'rgba(111,240,224,0.5)'; ctx.lineWidth = 0.06; ctx.stroke();

  // hood + void face + eyes
  const hx2 = x + fx * r * 0.25, hy2 = y + fy * r * 0.25 - r * 0.15;
  ctx.fillStyle = '#121c1e'; ctx.beginPath(); ctx.arc(hx2, hy2, r * 0.62, 0, 7); ctx.fill();
  ctx.fillStyle = '#030606'; ctx.beginPath(); ctx.ellipse(hx2 + fx * r * 0.12, hy2 + fy * r * 0.12, r * 0.42, r * 0.36, 0, 0, 7); ctx.fill();
  ctx.fillStyle = hot ? '#ff2a4a' : '#6ff0e0';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(hx2 + fx * r * 0.25 + px * r * 0.17 * s, hy2 + fy * r * 0.25 + py * r * 0.17 * s, r * 0.08, 0, 7); ctx.fill();
  }
  ctx.restore();
}
