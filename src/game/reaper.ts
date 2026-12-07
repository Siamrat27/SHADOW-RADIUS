// Stage 3 boss — Hollow Reaper.
//   Skill 1 Reaper Sweep: huge half-circle scythe swing in front of it.
//   Skill 2 Shadow Step: fades out, reappears at a random spot around the player and sweeps at once.
//   Skill 3 Veil: turns invisible (still attacks) until the player deals enough damage to it.
//   Bloodlust: Shadow Step far more often and moves faster.
import { audio } from '../audio';
import { MAP_SIZE, REAPER } from './config';
import { bossAtk } from './boss';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';
import { PAL, fxDecal, fxExplode, fxFlash, fxGather, fxGhost, fxLight, fxPunch, fxRing, fxSlash, fxV } from './bossfx';

const TEAL = '#6ff0e0', BLOOD = '#ff2a4a';

function startSweep(m: Monster, nx: number, ny: number, windup: number) {
  m.state = 'windup';
  m.t = m.castT = windup;
  m.lockX = nx; m.lockY = ny;
  m.faceX = nx; m.faceY = ny;
}

/** A burst of grave-mist with soul-light in it. */
function smoke(w: World, x: number, y: number, n: number, hot = false) {
  const pal = hot ? PAL.blood : PAL.soul;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(0.5, 3);
    if (i % 3) fxV(w.fx, 'smoke', x + rand(-0.4, 0.4), y + rand(-0.4, 0.4), { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5, life: rand(0.8, 1.3), size: rand(0.35, 0.6), grow: 0.8, drag: 2.5, pal });
    else fxV(w.fx, 'glow', x, y, { vx: Math.cos(a) * v * 1.5, vy: Math.sin(a) * v * 1.5 - 0.8, life: rand(0.4, 0.7), size: rand(0.2, 0.4), grow: -0.3, drag: 2, pal });
  }
}

/** Mist pooling at its hem and soul-fire streaming from its eyes (visual only). */
function reaperAmbience(w: World, m: Monster) {
  if (m.veiled || m.state === 'fade') return;
  const r = m.def.radius, pal = m.enraged ? PAL.blood : PAL.soul;
  if (Math.random() < 0.35) fxV(w.fx, 'smoke', m.x + rand(-r, r), m.y + r * rand(0.4, 0.9), { vx: rand(-0.6, 0.6), vy: rand(-0.2, 0.1), life: rand(1, 1.6), size: rand(0.35, 0.55), grow: 0.4, drag: 1, pal });
  if (Math.random() < 0.5) {
    const sx = m.x + m.faceX * r * 0.43, sy = m.y + m.faceY * r * 0.43 - r * 0.2;
    for (const s2 of [-1, 1]) fxV(w.fx, 'glow', sx + r * 0.11 * s2, sy - r * 0.05, { vx: -m.faceX * 1.2 + rand(-0.2, 0.2), vy: -m.faceY * 1.2 - rand(0.6, 1.2), life: rand(0.3, 0.5), size: rand(0.1, 0.17), grow: -0.2, drag: 1, pal });
  }
}

export function updateReaper(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, R = REAPER;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  m.atkCd -= dt; m.stepCd -= dt; m.veilCd -= dt; m.wobble += dt * 2;
  if (m.enraged && !m.veiled) m.veilCd = Math.min(m.veilCd, R.bloodlust.veilCooldown); // a Veil cooldown begun before Bloodlust shortens too
  reaperAmbience(w, m);

  // ---- Skill 3: Veil — invulnerable while invisible; bullets wear the Veil down instead (game.ts)
  if (m.veiled) {
    if (m.veilLeft <= 0) {
      m.veiled = false;
      m.veilCd = m.enraged ? R.bloodlust.veilCooldown : R.veil.cooldown;
      smoke(w, m.x, m.y, 30, m.enraged);
      for (let i = 0; i < 26; i++) { // the veil shatters like glass
        const a = Math.random() * Math.PI * 2, v = rand(4, 9);
        fxV(w.fx, 'shard', m.x + Math.cos(a) * def.radius, m.y + Math.sin(a) * def.radius, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 0, life: rand(0.5, 0.9), size: rand(0.1, 0.2), drag: 3, vr: rand(-14, 14), pal: m.enraged ? PAL.blood : PAL.soul });
      }
      fxLight(w.fx, m.x, m.y, 6, TEAL, 0.6, 0.6);
      fxPunch(w.fx, 0.45);
      fxRing(w.fx, m.x, m.y, 5, TEAL, 0.55, 0.25);
      fxRing(w.fx, m.x, m.y, 2.6, '#ffffff', 0.35, 0.12);
      fxFlash(w.fx, TEAL, 0.25);
      w.addText(m.x, m.y - def.radius - 0.4, 'REVEALED', '#6ff0e0');
      audio.sfx('vanish');
    }
  }
  if (!m.veiled && m.veilCd <= 0 && m.state === 'chase') {
    m.veiled = true;
    m.veilLeft = m.maxHp * R.veil.breakFrac;
    smoke(w, m.x, m.y, 30, m.enraged);
    for (let i = 0; i < 18; i++) { const a = Math.random() * Math.PI * 2, d = rand(2, 3.5); fxV(w.fx, 'streak', m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, { vx: -Math.cos(a) * d * 3, vy: -Math.sin(a) * d * 3, life: 0.3, size: 0.07, drag: 0, pal: m.enraged ? PAL.blood : PAL.soul }); } // the dark folds in on it
    fxRing(w.fx, m.x, m.y, 4, m.enraged ? BLOOD : TEAL, 0.7, 0.3);
    fxGhost(w.fx, m.x, m.y, def.radius * 1.4, m.enraged ? BLOOD : TEAL, 0.6);
    fxDecal(w.fx, m.x, m.y, 2.2, 'scorch', 'rgba(0,20,18,0.8)', 4);
    audio.sfx('vanish');
  }

  const speed = def.speed * (m.enraged ? R.bloodlust.speedMult : 1);
  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      if (m.stepCd <= 0 && dist > 2) {
        // ---- Skill 2: Shadow Step
        m.state = 'fade'; m.t = R.step.fade;
        fxRing(w.fx, m.x, m.y, 2.5, m.enraged ? BLOOD : TEAL, 0.4, 0.2);
        audio.sfx('dash');
      } else if (dist <= R.sweep.triggerDist && m.atkCd <= 0) {
        startSweep(m, nx, ny, m.veiled ? R.veil.windup : R.sweep.windup);
      } else if (dist > def.radius + PR + 0.4) {
        m.x += nx * speed * dt; m.y += ny * speed * dt;
      }
      break;
    }
    case 'fade': {
      m.t -= dt;
      fxGather(w.fx, m.x, m.y, def.radius * 2, m.enraged ? 'blood' : 'soul', 3);
      if (m.t <= 0) {
        smoke(w, m.x, m.y, 16, m.enraged);
        const col = m.enraged ? BLOOD : TEAL;
        fxGhost(w.fx, m.x, m.y, def.radius * 1.3, col, 0.5);
        fxDecal(w.fx, m.x, m.y, 1.8, 'scorch', 'rgba(0,20,18,0.8)', 3);
        // reappear somewhere random around the player (a spot inside the map, so it can't be read from the aim)
        const r = def.radius;
        let a = Math.random() * Math.PI * 2;
        for (let i = 0; i < 8; i++) {
          const qx = p.x + Math.cos(a) * R.step.behind, qy = p.y + Math.sin(a) * R.step.behind;
          if (qx >= r && qy >= r && qx <= MAP_SIZE - r && qy <= MAP_SIZE - r) break;
          a = Math.random() * Math.PI * 2;
        }
        m.x = clamp(p.x + Math.cos(a) * R.step.behind, r, MAP_SIZE - r);
        m.y = clamp(p.y + Math.sin(a) * R.step.behind, r, MAP_SIZE - r);
        smoke(w, m.x, m.y, 16, m.enraged);
        fxExplode(w.fx, m.x, m.y, 1.2, m.enraged ? 'blood' : 'soul', { smoke: 6, sparks: 18, up: 0 });
        for (let i = 0; i < 10; i++) fxV(w.fx, 'glow', m.x + rand(-0.25, 0.25), m.y + rand(-1.8, 0.6), { vx: rand(-0.4, 0.4), vy: rand(-0.4, 0.4), life: rand(0.3, 0.5), size: rand(0.3, 0.5), grow: -0.6, drag: 3, pal: m.enraged ? PAL.blood : PAL.soul }); // a vertical rift
        fxPunch(w.fx, 0.35);
        // tear in the dark where it steps out
        fxRing(w.fx, m.x, m.y, 3.2, col, 0.45, 0.28);
        fxRing(w.fx, m.x, m.y, 1.6, '#ffffff', 0.3, 0.1);
        fxDecal(w.fx, m.x, m.y, 2, 'scorch', 'rgba(0,20,18,0.85)', 3);
        fxFlash(w.fx, col, 0.12);
        const ddx = p.x - m.x, ddy = p.y - m.y, d = Math.hypot(ddx, ddy) || 1;
        startSweep(m, ddx / d, ddy / d, m.veiled ? R.veil.windup : R.step.windup);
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
        const pal = m.enraged ? PAL.blood : PAL.soul;
        for (let i = 0; i < 40; i++) { // soul-fire torn off along the blade's path
          const a = a0 - Math.PI / 2 + (i / 39) * Math.PI, rr = rand(1.5, S.radius);
          if (i % 2) fxV(w.fx, 'glow', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: -Math.sin(a) * 5, vy: Math.cos(a) * 5, life: rand(0.3, 0.5), size: rand(0.25, 0.45), grow: -0.5, drag: 3, pal });
          else fxV(w.fx, 'streak', m.x + Math.cos(a) * S.radius, m.y + Math.sin(a) * S.radius, { vx: Math.cos(a) * rand(4, 9) - Math.sin(a) * 4, vy: Math.sin(a) * rand(4, 9) + Math.cos(a) * 4, life: rand(0.2, 0.4), size: 0.06, drag: 3, pal });
        }
        for (let i = 0; i < 3; i++) { const a = a0 - Math.PI / 3 + i * Math.PI / 3; fxLight(w.fx, m.x + Math.cos(a) * S.radius * 0.6, m.y + Math.sin(a) * S.radius * 0.6, 3.5, m.enraged ? BLOOD : TEAL, 0.35, 0.45); }
        fxPunch(w.fx, 0.35);
        const col = m.enraged ? BLOOD : TEAL;
        fxSlash(w.fx, m.x, m.y, a0, S.radius * 0.97, Math.PI, col, 0.34, 1.0);
        fxSlash(w.fx, m.x, m.y, a0, S.radius * 0.7, Math.PI, '#ffffff', 0.26, 0.45);
        fxSlash(w.fx, m.x, m.y, a0, S.radius * 0.45, Math.PI, col, 0.22, 0.35);
        fxFlash(w.fx, col, 0.14);
        // scar left on the floor along the arc
        for (let i = 0; i < 5; i++) {
          const a = a0 - Math.PI / 2 + ((i + 0.5) / 5) * Math.PI;
          fxDecal(w.fx, m.x + Math.cos(a) * S.radius * 0.75, m.y + Math.sin(a) * S.radius * 0.75, 1.1, 'crack', col, 3);
        }
        w.shake = Math.max(w.shake, 0.32);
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
  const r = m.def.radius, R = REAPER;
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
    // runic spokes and ticks along the rim
    const now = performance.now() / 1000;
    ctx.save();
    ctx.strokeStyle = `rgba(255,90,120,${0.25 + 0.35 * k})`; ctx.lineWidth = 0.04;
    for (let i = 0; i <= 8; i++) {
      const sa = a - Math.PI / 2 + (i / 8) * Math.PI;
      ctx.beginPath(); ctx.moveTo(m.x + Math.cos(sa) * 1.2, m.y + Math.sin(sa) * 1.2);
      ctx.lineTo(m.x + Math.cos(sa) * SR, m.y + Math.sin(sa) * SR); ctx.stroke();
    }
    for (let i = 0; i < 36; i++) {
      const sa = a - Math.PI / 2 + (i / 35) * Math.PI;
      const len = i % 4 === 0 ? 0.55 : 0.25;
      ctx.beginPath(); ctx.moveTo(m.x + Math.cos(sa) * (SR - len), m.y + Math.sin(sa) * (SR - len));
      ctx.lineTo(m.x + Math.cos(sa) * SR, m.y + Math.sin(sa) * SR); ctx.stroke();
    }
    // the ghost of the blade sweeping back and forth over the danger zone, faster as it nears
    const sw = Math.sin(now * (4 + 10 * k)) * 0.5 + 0.5;
    const ga = a - Math.PI / 2 + sw * Math.PI;
    ctx.strokeStyle = `rgba(255,200,210,${0.15 + 0.4 * k})`; ctx.lineWidth = 0.12;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + Math.cos(ga) * SR, m.y + Math.sin(ga) * SR); ctx.stroke();
    // final beat: whole edge flares
    if (k > 0.8) {
      ctx.shadowColor = '#ff2a4a'; ctx.shadowBlur = 14;
      ctx.strokeStyle = `rgba(255,255,255,${(k - 0.8) * 4})`; ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.arc(m.x, m.y, SR, a - Math.PI / 2, a + Math.PI / 2); ctx.stroke();
    }
    ctx.restore();
  }

  if (m.veiled) {
    return; // fully invisible — only its attack telegraphs show
  }

  const alpha = m.state === 'fade' ? Math.max(0, m.t / R.step.fade) : 1;
  const now = performance.now() / 1000;
  const glow = hot ? BLOOD : TEAL;
  ctx.save();
  ctx.globalAlpha = alpha;
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.08;
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;

  // ground shadow + cold aura
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.9, r * 1.1, r * 0.4, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 2.4);
  g.addColorStop(0, hot ? 'rgba(255,40,80,0.38)' : 'rgba(80,255,220,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, 7); ctx.fill();

  // trapped souls circling it
  for (let i = 0; i < 4; i++) {
    const a = now * (hot ? 2.2 : 1.3) + (i / 4) * Math.PI * 2;
    const rr = r * (1.55 + 0.15 * Math.sin(now * 3 + i));
    const sx = x + Math.cos(a) * rr, sy = y + Math.sin(a) * rr * 0.8;
    ctx.fillStyle = hot ? 'rgba(255,90,110,0.35)' : 'rgba(150,255,240,0.3)';
    ctx.beginPath();
    ctx.moveTo(sx + Math.sin(a) * 0.5, sy - Math.cos(a) * 0.5 * 0.8);
    ctx.quadraticCurveTo(sx - 0.18, sy, sx, sy + 0.18);
    ctx.quadraticCurveTo(sx + 0.18, sy, sx + Math.sin(a) * 0.5, sy - Math.cos(a) * 0.5 * 0.8);
    ctx.fill();
    ctx.fillStyle = hot ? '#ffd0d8' : '#e8fffb';
    ctx.beginPath(); ctx.arc(sx, sy, 0.09, 0, 7); ctx.fill();
  }

  // tattered trailing cloak strips behind it
  ctx.fillStyle = hot ? '#2a0a10' : '#0b1416';
  for (let i = -2; i <= 2; i++) {
    const bx = x - fx * r * 0.6 + px * i * r * 0.32, by = y - fy * r * 0.6 + py * i * r * 0.32;
    const len = r * (1.1 + 0.25 * Math.sin(now * 5 + i * 1.7));
    const tx = bx - fx * len + px * Math.sin(now * 4 + i) * 0.25, ty = by - fy * len + py * Math.sin(now * 4 + i) * 0.25;
    ctx.beginPath();
    ctx.moveTo(bx + px * 0.18, by + py * 0.18);
    ctx.quadraticCurveTo((bx + tx) / 2 + px * 0.2, (by + ty) / 2 + py * 0.2, tx, ty);
    ctx.quadraticCurveTo((bx + tx) / 2 - px * 0.2, (by + ty) / 2 - py * 0.2, bx - px * 0.18, by - py * 0.18);
    ctx.fill();
  }

  // scythe: handle along the side, blade swung forward (raised during wind-up)
  const raise = m.state === 'windup' ? 1 - m.t / m.castT : 0;
  const side = 1;
  const hx = x + px * r * 0.9 * side, hy = y + py * r * 0.9 * side;
  const ang = Math.atan2(fy, fx) - (0.4 + 1.2 * raise) * side;
  const tx = hx + Math.cos(ang) * r * 1.9, ty = hy + Math.sin(ang) * r * 1.9;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#1c120c'; ctx.lineWidth = 0.16;
  ctx.beginPath(); ctx.moveTo(hx - Math.cos(ang) * r * 0.6, hy - Math.sin(ang) * r * 0.6); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.strokeStyle = '#4a3424'; ctx.lineWidth = 0.06;
  ctx.beginPath(); ctx.moveTo(hx - Math.cos(ang) * r * 0.6, hy - Math.sin(ang) * r * 0.6); ctx.lineTo(tx, ty); ctx.stroke();
  // bone wraps on the haft
  ctx.strokeStyle = '#cfc6b0'; ctx.lineWidth = 0.05;
  for (const t of [0.25, 0.55]) {
    const wx = hx + Math.cos(ang) * r * 1.9 * t, wy = hy + Math.sin(ang) * r * 1.9 * t;
    ctx.beginPath(); ctx.moveTo(wx + Math.cos(ang + 1.57) * 0.12, wy + Math.sin(ang + 1.57) * 0.12);
    ctx.lineTo(wx - Math.cos(ang + 1.57) * 0.12, wy - Math.sin(ang + 1.57) * 0.12); ctx.stroke();
  }
  const ba = ang + Math.PI / 2 * side;
  const bladePath = (scale: number) => {
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + Math.cos(ba) * r * 1.4 * scale + Math.cos(ang) * r * 0.7, ty + Math.sin(ba) * r * 1.4 * scale + Math.sin(ang) * r * 0.7,
      tx + Math.cos(ba) * r * 2.0 * scale - Math.cos(ang) * r * 0.5, ty + Math.sin(ba) * r * 2.0 * scale - Math.sin(ang) * r * 0.5);
    ctx.quadraticCurveTo(tx + Math.cos(ba) * r * 0.9 * scale, ty + Math.sin(ba) * r * 0.9 * scale, tx, ty);
  };
  ctx.save();
  ctx.shadowColor = glow; ctx.shadowBlur = 10 + 12 * raise;
  ctx.fillStyle = hot ? '#5a1020' : '#24403c';
  bladePath(1); ctx.fill();
  ctx.fillStyle = hot ? '#ff9aa8' : '#d6fff8';
  bladePath(0.82); ctx.fill();
  ctx.restore();
  // gleam running along the edge
  const gl = (now * 0.9) % 1;
  ctx.fillStyle = `rgba(255,255,255,${0.8 * Math.sin(gl * Math.PI)})`;
  ctx.beginPath();
  ctx.arc(tx + Math.cos(ba) * r * 1.6 * gl + Math.cos(ang) * r * 0.4 * Math.sin(gl * Math.PI), ty + Math.sin(ba) * r * 1.6 * gl + Math.sin(ang) * r * 0.4 * Math.sin(gl * Math.PI), 0.07, 0, 7);
  ctx.fill();

  // tattered cloak
  ctx.fillStyle = m.flash > 0 ? '#fff' : m.def.color;
  ctx.beginPath();
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const jag = i % 2 ? 0.82 : 1;
    const rr = r * (Math.sin(a) > 0.1 ? (1.05 + 0.14 * Math.sin(i * 2.7 + m.wobble * 3)) * jag : 0.95);
    const qx = x + Math.cos(a) * rr, qy = y + Math.sin(a) * rr;
    if (i) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy);
  }
  ctx.closePath(); ctx.fill();
  ctx.save();
  ctx.shadowColor = glow; ctx.shadowBlur = 10;
  ctx.strokeStyle = hot ? 'rgba(255,70,100,0.9)' : 'rgba(111,240,224,0.6)'; ctx.lineWidth = 0.06; ctx.stroke();
  ctx.restore();
  // rib-like folds
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.05;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(x + px * i * r * 0.35 + fx * r * 0.1, y + py * i * r * 0.35 + fy * r * 0.1);
    ctx.quadraticCurveTo(x + px * i * r * 0.5, y + py * i * r * 0.5 + r * 0.4, x + px * i * r * 0.4, y + py * i * r * 0.4 + r * 0.85);
    ctx.stroke();
  }

  // hood + skull in the void
  const hx2 = x + fx * r * 0.25, hy2 = y + fy * r * 0.25 - r * 0.15;
  ctx.fillStyle = '#0d1517';
  ctx.beginPath();
  ctx.moveTo(hx2 - fx * r * 0.9 - fy * 0, hy2 - fy * r * 0.9 - r * 0.2); // hood point trailing back
  ctx.arc(hx2, hy2, r * 0.66, Math.atan2(fy, fx) - 2.4, Math.atan2(fy, fx) + 2.4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#020404'; ctx.beginPath(); ctx.ellipse(hx2 + fx * r * 0.12, hy2 + fy * r * 0.12, r * 0.44, r * 0.38, 0, 0, 7); ctx.fill();
  const sx = hx2 + fx * r * 0.18, sy = hy2 + fy * r * 0.18;
  ctx.fillStyle = 'rgba(210,205,190,0.85)';
  ctx.beginPath(); ctx.ellipse(sx, sy - r * 0.03, r * 0.27, r * 0.25, 0, 0, 7); ctx.fill();
  ctx.fillRect(sx - r * 0.13, sy + r * 0.12, r * 0.26, r * 0.13);
  ctx.fillStyle = '#020404';
  for (let i = -1; i <= 1; i++) ctx.fillRect(sx + i * r * 0.08 - r * 0.015, sy + r * 0.14, r * 0.03, r * 0.11);
  ctx.beginPath(); ctx.moveTo(sx, sy + r * 0.02); ctx.lineTo(sx - r * 0.04, sy + r * 0.09); ctx.lineTo(sx + r * 0.04, sy + r * 0.09); ctx.fill();
  // burning eye sockets
  ctx.save();
  ctx.shadowColor = glow; ctx.shadowBlur = 14;
  const eyeR = r * (0.085 + 0.03 * Math.sin(now * 8));
  for (const s2 of [-1, 1]) {
    const ex = sx + r * 0.11 * s2, ey = sy - r * 0.05;
    ctx.fillStyle = '#020404'; ctx.beginPath(); ctx.arc(ex, ey, r * 0.085, 0, 7); ctx.fill();
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(ex, ey, eyeR * 0.7, 0, 7); ctx.fill();
  }
  ctx.restore();
  ctx.restore();
}

