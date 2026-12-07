// Stage 5 boss — Lantern Wraith. Floats at range and fights with darkness.
//   Soul Flame (basic): a slow fan of soul flames from the lantern, aimed where you're heading.
//   Phantom Glide: run around it and it glides ahead of you to cut you off.
//   Snuff the Light: your vision shrinks to a few tiles for a while.
//   Wisp Swarm: wisps drift after you and burst on contact (one shot kills each).
//   Grasping Dead: hands burst from the ground where you are and where you're going; a hit roots you.
//   Soul Chain: a telegraphed chain that drags you toward it (Dash snaps it; walking holds your ground).
//   Lantern Sweep: three beams of light rotate around it; hug it or keep far away.
//   Soul Harvest: souls orbit it; any you don't shoot down in time fly back and heal it.
//   Wisps curse you on contact: movement mirrored, no Dash / Rail Cannon.
//   Bloodlust "Last Light": permanent darkness and endless wisps; hurting it relights the lantern for a while.
import { audio } from '../audio';
import { MAP_SIZE, WRAITH } from './config';
import { bossAtk } from './boss';
import { PAL, fxDecal, fxExplode, fxFlash, fxGather, fxGhost, fxLight, fxPunch, fxRing, fxV } from './bossfx';
import type { Monster } from './monster';
import { shotDmg } from './player';
import { PR, World, clamp, rand } from './world';

const PALE = '#bfe8ff', SOUL = '#8fd8ff', VOID = '#6a5cff', LOST = '#d0b8ff';

/** Where the chain ends (the player) — kept for drawing. */
const chainTo = { x: 0, y: 0 };
/** Recent player positions (for aiming ahead). */
let trail: { x: number; y: number; t: number }[] = [];
let clock = 0;

/** Set the Wraith's skill timers when it appears. */
export function wraithOpeners(m: Monster) {
  const W = WRAITH;
  m.atkCd = 2; m.slamCd = W.snuff.first; m.novaCd = W.wisps.first; m.beamCd = W.hands.first; m.rampCd = W.chain.first;
  m.glideCd = W.glide.first; m.sweepCd = W.sweep.first; m.soulCd = W.souls.first;
  m.spiralT = W.bloodlust.wispEvery; m.lastHp = m.hp;
  trail = []; clock = 0;
}

/** Lantern position (held out to the side, a little forward). */
function lantern(m: Monster) {
  const px = -m.faceY, py = m.faceX, r = m.def.radius;
  return { x: m.x + px * r * 0.95 + m.faceX * r * 0.35, y: m.y + py * r * 0.95 + m.faceY * r * 0.35 + Math.sin(m.wobble * 1.3) * 0.06 };
}

/** Where the player was `ago` seconds ago (oldest known if the trail is shorter). */
function pastPos(ago: number) {
  for (let i = trail.length - 1; i >= 0; i--) if (clock - trail[i].t >= ago) return trail[i];
  return trail[0];
}

/** Player velocity, from the last ~0.25 s of movement. */
function playerVel(w: World) {
  const q = pastPos(0.25);
  if (!q) return { vx: 0, vy: 0 };
  const dtt = Math.max(0.05, clock - q.t);
  return { vx: (w.p.x - q.x) / dtt, vy: (w.p.y - q.y) / dtt };
}

function inMap(x: number, y: number) {
  return { x: clamp(x, 1, MAP_SIZE - 1), y: clamp(y, 1, MAP_SIZE - 1) };
}

function spawnWisps(w: World, m: Monster, n: number, atk: number) {
  const W = WRAITH.wisps;
  const alive = w.monsters.filter((o) => o.kind === 'wisp').length;
  const k = Math.min(n, W.max - alive);
  for (let i = 0; i < k; i++) {
    const a = Math.random() * Math.PI * 2, r = m.def.radius + 0.8;
    const o = w.spawn('wisp', { x: clamp(m.x + Math.cos(a) * r, 1, MAP_SIZE - 1), y: clamp(m.y + Math.sin(a) * r, 1, MAP_SIZE - 1) });
    if (!o) continue;
    o.maxHp = o.hp = 1; // always one shot, even in Nightmare
    o.dmg = Math.max(1, Math.round(atk * W.mult));
    o.t = W.life;
    o.wobble = Math.random() * 10;
    fxGhost(w.fx, o.x, o.y, 0.5, SOUL, 0.4);
  }
  if (k > 0) audio.sfx('vanish', 0.2);
}

function spawnSouls(w: World, m: Monster) {
  const S = WRAITH.souls, n = m.enraged ? S.countBloodlust : S.count;
  const base = Math.random() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = base + (i / n) * Math.PI * 2;
    const o = w.spawn('soul', { x: m.x + Math.cos(a) * S.orbit, y: m.y + Math.sin(a) * S.orbit });
    if (!o) continue;
    o.maxHp = o.hp = Math.max(1, shotDmg(w.p) * S.hits); // takes `hits` shots, whatever your damage
    o.spiralAng = a; o.t = o.castT = S.time; o.state = 'chase';
    fxGhost(w.fx, o.x, o.y, 0.6, LOST, 0.5);
  }
  fxRing(w.fx, m.x, m.y, S.orbit + 0.8, LOST, 0.5, 0.25);
  w.addText(m.x, m.y - m.def.radius - 0.6, 'SOUL HARVEST', LOST);
  audio.sfx('vanish');
}

/** Souls circle the Wraith; when their time runs out they fly back into it and heal it. */
function updateSouls(w: World, m: Monster, dt: number) {
  const S = WRAITH.souls;
  for (const o of w.monsters) {
    if (o.kind !== 'soul' || o.hp <= 0) continue;
    o.t -= dt; o.wobble += dt * 3;
    if (o.t > 0) {
      o.spiralAng += S.turn * dt;
      o.x = m.x + Math.cos(o.spiralAng) * S.orbit; o.y = m.y + Math.sin(o.spiralAng) * S.orbit;
      o.faceX = -Math.sin(o.spiralAng); o.faceY = Math.cos(o.spiralAng);
      continue;
    }
    // too late: back into the Wraith
    const dx = m.x - o.x, dy = m.y - o.y, d = Math.hypot(dx, dy) || 0.001;
    const step = S.returnSpeed * dt;
    o.faceX = dx / d; o.faceY = dy / d;
    if (d <= step + 0.3) {
      const heal = Math.max(1, Math.round(m.maxHp * S.heal));
      const before = m.hp;
      m.hp = Math.min(m.maxHp, m.hp + heal);
      m.lastHp += m.hp - before; // healing isn't damage for Last Light's relight
      o.hp = 0;
      if (m.hp > before) w.addText(m.x + rand(-0.6, 0.6), m.y - m.def.radius - 0.3, `+${Math.round(m.hp - before)}`, '#7dffb0');
      fxRing(w.fx, m.x, m.y, m.def.radius + 0.8, LOST, 0.3, 0.15);
      audio.sfx('pickup', 0.15);
    } else {
      o.x += (dx / d) * step; o.y += (dy / d) * step;
      if (Math.random() < 0.6) w.particles.push({ x: o.x, y: o.y, vx: 0, vy: 0, life: 0.3, max: 0.3, color: LOST, size: 0.12 });
    }
  }
}

export function updateWraith(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, W = WRAITH, BL = W.bloodlust;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  m.atkCd -= dt; m.slamCd -= dt; m.novaCd -= dt; m.beamCd -= dt; m.rampCd -= dt; m.spiralT -= dt;
  m.snuffT -= dt; m.flareT -= dt; m.wobble += dt * 2;
  m.glideCd -= dt; m.sweepCd -= dt; m.soulCd -= dt;
  { // soul-fire licking up out of the lantern; ectoplasm dripping off the shroud
    const l = lantern(m), pal = m.enraged ? PAL.void : PAL.ice;
    if (Math.random() < 0.35) fxV(w.fx, 'glow', l.x + rand(-0.12, 0.12), l.y - 0.1, { vx: rand(-0.3, 0.3), vy: -rand(1, 2), life: rand(0.3, 0.45), size: rand(0.1, 0.2), grow: -0.2, drag: 1, pal });
    if (Math.random() < 0.25) fxV(w.fx, 'ember', m.x + rand(-def.radius, def.radius) * 0.8, m.y + def.radius * 0.6, { vx: rand(-0.2, 0.2), vy: rand(0.4, 1), life: rand(0.6, 1), size: 0.05, drag: 0.5, pal });
  }

  // ---- track where you've been
  clock += dt;
  trail.push({ x: p.x, y: p.y, t: clock });
  while (trail.length > 2 && clock - trail[0].t > 2) trail.shift();
  const pv = playerVel(w), pspd = Math.hypot(pv.vx, pv.vy);
  const ahead = (s: number) => inMap(p.x + pv.vx * s, p.y + pv.vy * s);

  // ---- light: Snuff the Light, and Last Light (relit for a while by hurting it)
  if (m.enraged && m.flareT <= 0) {
    m.flareDmg += Math.max(0, m.lastHp - m.hp);
    if (m.flareDmg >= m.maxHp * BL.flareFrac) {
      m.flareT = BL.flareTime; m.flareDmg = 0;
      const l = lantern(m);
      fxFlash(w.fx, PALE, 0.45);
      fxRing(w.fx, l.x, l.y, 10, PALE, 0.8, 0.3);
      fxExplode(w.fx, l.x, l.y, 1.6, 'ice', { smoke: 0, sparks: 30, up: 0 });
      fxLight(w.fx, l.x, l.y, 12, PALE, 1, 0.6);
      w.addText(m.x, m.y - def.radius - 0.6, 'LIGHT RESTORED', PALE);
      audio.sfx('pickup');
    }
  }
  m.lastHp = m.hp;
  let cap = Infinity;
  if (m.snuffT > 0) cap = W.snuff.light;
  if (m.enraged) cap = Math.min(cap, BL.light);
  if (m.flareT > 0) cap = Infinity;
  w.lightCap = Math.min(w.lightCap, cap);

  // ---- Lantern Sweep: three rotating beams (it holds still while sweeping)
  const SW = W.sweep;
  const busy = m.state === 'telegraph' || m.glideWarn > 0 || m.glideT > 0;
  if (m.sweepCd <= 0 && m.sweepWarn <= 0 && m.sweepT <= 0 && !busy && m.chainT <= 0 && dist < SW.outer + 2) {
    m.sweepCd = SW.cooldown; m.sweepWarn = SW.warn;
    m.sweepDir = Math.random() < 0.5 ? 1 : -1;
    m.sweepAng = Math.atan2(ny, nx) + Math.PI / 3; // starts with you between two beams
    fxRing(w.fx, m.x, m.y, SW.outer, PALE, 0.6, 0.2);
    w.addText(m.x, m.y - def.radius - 0.6, 'LANTERN SWEEP', PALE);
    audio.sfx('warning');
  }
  if (m.sweepWarn > 0) {
    m.sweepWarn -= dt;
    { const l = lantern(m); fxGather(w.fx, l.x, l.y, 3, 'ice', 3); }
    if (m.sweepWarn <= 0) { m.sweepT = SW.time; fxFlash(w.fx, PALE, 0.25); fxPunch(w.fx, 0.35); audio.sfx('rail'); }
  } else if (m.sweepT > 0) {
    m.sweepT -= dt;
    m.sweepAng += SW.turn * m.sweepDir * dt;
    for (let k = 0; k < 3; k++) { // motes burning off each beam, sparks where it ends
      const a = m.sweepAng + (k * Math.PI * 2) / 3, c = Math.cos(a), s2 = Math.sin(a), d = rand(SW.inner, SW.outer);
      if (Math.random() < 0.8) fxV(w.fx, 'ember', m.x + c * d, m.y + s2 * d, { vx: -s2 * m.sweepDir * 2, vy: c * m.sweepDir * 2 - 0.5, life: 0.5, size: 0.06, drag: 1, pal: PAL.ice });
      if (Math.random() < 0.5) fxV(w.fx, 'streak', m.x + c * SW.outer, m.y + s2 * SW.outer, { vx: c * rand(3, 7) + rand(-2, 2), vy: s2 * rand(3, 7) + rand(-2, 2), life: 0.25, size: 0.05, drag: 3, pal: PAL.ice });
      if (Math.random() < dt * 8) fxLight(w.fx, m.x + c * d, m.y + s2 * d, 2.5, PALE, 0.3, 0.35);
    }
    for (let k = 0; k < 3; k++) {
      const a = m.sweepAng + (k * Math.PI * 2) / 3, cx = Math.cos(a), cy = Math.sin(a);
      const along = dx * cx + dy * cy, perp = Math.abs(-dx * cy + dy * cx);
      if (along >= SW.inner && along <= SW.outer && perp <= SW.width / 2 + PR) {
        w.hurtPlayer(Math.max(1, Math.round(atk * SW.mult)), m.x, m.y, false);
        break;
      }
    }
  }
  const sweeping = m.sweepWarn > 0 || m.sweepT > 0;

  // ---- Phantom Glide: cut off a player running around it
  const G = W.glide;
  if (m.glideCd <= 0 && !sweeping && m.state === 'chase' && m.chainT <= 0 && m.glideWarn <= 0 && m.glideT <= 0 && pspd > G.minSpeed && dist < 14) {
    const tx = pv.vx / pspd, ty = pv.vy / pspd;
    const tangential = Math.abs(nx * ty - ny * tx); // 1 = running around it, 0 = straight toward/away
    if (tangential > 0.5) {
      const q = inMap(p.x + tx * G.ahead, p.y + ty * G.ahead);
      m.glideCd = G.cooldown; m.glideWarn = G.warn; m.glideX = q.x; m.glideY = q.y;
      fxGhost(w.fx, m.x, m.y, def.radius, VOID, 0.4);
      audio.sfx('vanish', 0.25);
    }
  }
  if (m.glideWarn > 0) {
    m.glideWarn -= dt;
    if (m.glideWarn <= 0) m.glideT = G.time;
  } else if (m.glideT > 0) {
    m.glideT -= dt;
    const gx = m.glideX - m.x, gy = m.glideY - m.y, gd = Math.hypot(gx, gy);
    const step = Math.min(gd, G.speed * dt);
    if (gd > 0.01) { m.x += (gx / gd) * step; m.y += (gy / gd) * step; }
    if (gd < 0.3) m.glideT = 0;
    if (Math.random() < 0.7) fxGhost(w.fx, m.x, m.y, def.radius * 0.9, m.enraged ? VOID : SOUL, 0.3);
    fxV(w.fx, 'glow', m.x + rand(-0.4, 0.4), m.y + rand(-0.4, 0.4), { vx: rand(-0.5, 0.5), vy: -rand(0.3, 1), life: 0.45, size: 0.45, grow: -0.6, drag: 1.5, pal: m.enraged ? PAL.void : PAL.ice });
    if (dist <= def.radius + PR + 0.1) w.hurtPlayer(Math.max(1, Math.round(atk * G.mult)), m.x, m.y, true);
  }

  // ---- floating: hold range and drift the way you're running (so it stays in your path)
  m.faceX = nx; m.faceY = ny;
  if (m.glideT <= 0 && !sweeping) {
    const speed = def.speed * (m.enraged ? BL.speedMult : 1) * (m.state === 'telegraph' || m.glideWarn > 0 ? 0.4 : 1);
    let vx = 0, vy = 0;
    if (dist < W.keepMin) { vx -= nx; vy -= ny; } else if (dist > W.keepMax) { vx += nx; vy += ny; }
    // sideways: follow your circling direction (fixed drift when you stand still)
    const spin = dx * pv.vy - dy * pv.vx;
    const side = pspd > 0.5 ? Math.sign(spin) || 1 : 1;
    vx += -ny * 0.6 * side; vy += nx * 0.6 * side;
    const vl = Math.hypot(vx, vy) || 1;
    m.x += (vx / vl) * speed * dt; m.y += (vy / vl) * speed * dt;
  }
  m.x = clamp(m.x, def.radius, MAP_SIZE - def.radius); m.y = clamp(m.y, def.radius, MAP_SIZE - def.radius);
  if (Math.random() < 0.08) fxGhost(w.fx, m.x - nx * 0.6, m.y - ny * 0.6 + 0.3, def.radius * 0.7, m.enraged ? VOID : SOUL, 0.35);

  // ---- Soul Flame: one at you, two where you're heading
  if (m.atkCd <= 0 && dist < W.bolt.range && !sweeping) {
    m.atkCd = W.bolt.every;
    const B = W.bolt, l = lantern(m);
    const a0 = Math.atan2(p.y - l.y, p.x - l.x);
    const lead = Math.hypot(p.x - l.x, p.y - l.y) / B.speed;
    const q = ahead(lead);
    let a1 = Math.atan2(q.y - l.y, q.x - l.x);
    let d = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const angles: number[] = [];
    if (Math.abs(d) < B.spread * 0.5) { for (let i = 0; i < B.count; i++) angles.push(a0 + (i - (B.count - 1) / 2) * B.spread); }
    else { d = clamp(d, -0.9, 0.9); a1 = a0 + d; angles.push(a0, a1, a0 + d * 1.5); }
    for (const a of angles) {
      w.acids.push({ x: l.x, y: l.y, vx: Math.cos(a) * B.speed, vy: Math.sin(a) * B.speed, dist: 0, maxDist: B.maxDist, dmg: Math.max(1, Math.round(atk * B.mult)), radius: B.radius, color: m.enraged ? '#a99bff' : SOUL });
    }
    fxRing(w.fx, l.x, l.y, 1.4, PALE, 0.25, 0.12);
    for (let i = 0; i < 6; i++) fxV(w.fx, 'glow', l.x, l.y, { vx: Math.cos(a0) * rand(2, 5) + rand(-1, 1), vy: Math.sin(a0) * rand(2, 5) + rand(-1, 1), life: 0.3, size: 0.3, grow: -0.6, drag: 4, pal: m.enraged ? PAL.void : PAL.ice });
    audio.sfx('spit', 0.1);
  }

  // ---- Snuff the Light (Last Light makes it pointless)
  if (m.slamCd <= 0 && !m.enraged) {
    m.slamCd = W.snuff.cooldown; m.snuffT = W.snuff.time;
    const l = lantern(m);
    fxFlash(w.fx, '#000000', 0.5);
    fxRing(w.fx, l.x, l.y, 9, VOID, 0.7, 0.35);
    fxRing(w.fx, p.x, p.y, 3, VOID, 0.5, 0.2);
    for (let i = 0; i < 24; i++) { // darkness rolls in around you
      const a = Math.random() * Math.PI * 2, d = rand(3, 6);
      fxV(w.fx, 'smoke', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, { vx: -Math.cos(a) * d * 0.9, vy: -Math.sin(a) * d * 0.9, life: rand(1, 1.6), size: rand(0.7, 1.1), grow: 0.6, drag: 1.5, pal: PAL.void });
    }
    for (let i = 0; i < 16; i++) { const a = Math.random() * Math.PI * 2, d = rand(4, 8); fxV(w.fx, 'streak', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, { vx: (l.x - p.x - Math.cos(a) * d) * 2.5, vy: (l.y - p.y - Math.sin(a) * d) * 2.5, life: 0.4, size: 0.06, drag: 0, pal: PAL.ice }); } // the light is sucked back into the lantern
    fxPunch(w.fx, 0.4);
    w.addText(p.x, p.y - 0.9, 'SNUFFED', '#c58bff');
    audio.sfx('vanish');
  }

  // ---- Wisp Swarm (+ a steady trickle during Last Light)
  if (m.novaCd <= 0) { m.novaCd = W.wisps.cooldown; spawnWisps(w, m, W.wisps.count, atk); }
  if (m.enraged && m.spiralT <= 0) { m.spiralT = BL.wispEvery; spawnWisps(w, m, BL.wispCount, atk); }

  // ---- Soul Harvest
  if (m.soulCd <= 0 && !w.monsters.some((o) => o.kind === 'soul')) { m.soulCd = W.souls.cooldown; spawnSouls(w, m); }
  updateSouls(w, m, dt);

  // ---- Grasping Dead: under you, and along the way you're going
  const H = W.hands;
  if (m.beamCd <= 0 && dist < 16) {
    m.beamCd = H.cooldown;
    const spots: { x: number; y: number }[] = [{ x: p.x, y: p.y }];
    if (pspd > 1) {
      for (const k of [0.6, 1.0, 1.4]) spots.push(ahead(H.delay * k));
    }
    while (spots.length < H.marks) {
      const a = Math.random() * Math.PI * 2, r = rand(1.4, H.spread);
      spots.push(inMap(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r));
    }
    spots.forEach((s, i) => m.marks.push({ x: s.x, y: s.y, t: H.delay + i * 0.06 }));
  }
  for (const k of m.marks) k.t -= dt;
  m.marks = m.marks.filter((k) => {
    if (k.t > 0) return true;
    if (Math.hypot(p.x - k.x, p.y - k.y) <= H.radius + PR && w.hurtPlayer(Math.max(1, Math.round(atk * H.mult)), k.x, k.y, false)) {
      p.rootT = Math.max(p.rootT, H.root);
    }
    fxRing(w.fx, k.x, k.y, H.radius * 1.5, '#9a7bff', 0.4, 0.2);
    fxDecal(w.fx, k.x, k.y, H.radius, 'crack', '#8fd8ff', 3);
    for (let i = 0; i < 8; i++) fxV(w.fx, 'glow', k.x + rand(-0.5, 0.5), k.y + rand(-0.4, 0.4), { vx: rand(-0.5, 0.5), vy: -rand(2, 4), life: rand(0.35, 0.55), size: rand(0.2, 0.35), grow: -0.4, drag: 1.5, pal: PAL.void }); // grave-light pouring out of the hole
    for (let i = 0; i < 4; i++) fxV(w.fx, 'debris', k.x, k.y, { vx: rand(-2, 2), vy: rand(-2, 2), vz: rand(3, 6), life: 1, size: rand(0.06, 0.12), pal: PAL.void });
    fxV(w.fx, 'smoke', k.x, k.y, { vy: -0.6, life: 1.2, size: 0.5, grow: 0.6, pal: PAL.void });
    fxLight(w.fx, k.x, k.y, 2.4, '#9a7bff', 0.35, 0.4);
    audio.sfx('slam', 0.15);
    return false;
  });

  // ---- Soul Chain: aim (a little ahead of you) → fly → drag
  const C = W.chain;
  if (m.state === 'chase' && m.rampCd <= 0 && m.chainT <= 0 && dist < C.range && !sweeping && m.glideT <= 0 && m.glideWarn <= 0) {
    m.state = 'telegraph'; m.t = m.castT = C.aim; m.lockX = nx; m.lockY = ny;
  }
  if (m.state === 'telegraph') {
    m.t -= dt;
    if (m.t > C.lock) {
      const l = lantern(m), q = ahead(0.35);
      const ax = q.x - l.x, ay = q.y - l.y, al = Math.hypot(ax, ay) || 1;
      m.lockX = ax / al; m.lockY = ay / al;
    }
    if (m.t <= 0) {
      m.state = 'chase'; m.rampCd = C.cooldown;
      const l = lantern(m);
      const along = (p.x - l.x) * m.lockX + (p.y - l.y) * m.lockY;
      const perp = Math.abs((p.x - l.x) * -m.lockY + (p.y - l.y) * m.lockX);
      audio.sfx('dash');
      if (along >= 0 && along <= C.range && perp <= C.width / 2 + PR && p.dashT <= 0) {
        m.chainT = C.time;
        w.addText(p.x, p.y - 0.9, 'CHAINED', PALE);
        fxRing(w.fx, p.x, p.y, 1.6, PALE, 0.3, 0.15);
        audio.sfx('slash');
      }
    }
  }
  if (m.chainT > 0) {
    m.chainT -= dt;
    chainTo.x = p.x; chainTo.y = p.y;
    if (p.dashT > 0) {
      m.chainT = 0;
      w.addText(p.x, p.y - 0.9, 'BROKE FREE', '#7dffb0');
      fxRing(w.fx, p.x, p.y, 2, '#7dffb0', 0.35, 0.15);
    } else {
      // drag toward the Wraith (slower than walking: you can hold your ground)
      p.x = clamp(p.x - nx * C.pull * dt, PR, MAP_SIZE - PR);
      p.y = clamp(p.y - ny * C.pull * dt, PR, MAP_SIZE - PR);
      if (dist <= def.radius + PR + 0.15) {
        m.chainT = 0;
        w.hurtPlayer(Math.max(1, Math.round(atk * C.mult)), m.x, m.y, true);
        fxRing(w.fx, m.x, m.y, 3, VOID, 0.4, 0.25);
        fxExplode(w.fx, p.x, p.y, 0.9, 'void', { smoke: 3, up: 0 });
        fxPunch(w.fx, 0.4);
      } else if (m.chainT <= 0) {
        w.addText(p.x, p.y - 0.9, 'SNAP', PALE);
      }
    }
  }
}

// ------------------------------------------------------------------ drawing
export function drawWraith(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, now = performance.now() / 1000;
  const hot = m.enraged;

  drawWraithTelegraphs(ctx, m);
  const l = lantern(m);
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.12;
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;
  ctx.save();
  ctx.globalAlpha = 0.9;
  // cold aura
  const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 2.4);
  g.addColorStop(0, hot ? 'rgba(110,90,255,0.35)' : 'rgba(140,210,255,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, 7); ctx.fill();
  // long trailing cloak tail (drifts behind, like smoke)
  ctx.fillStyle = hot ? 'rgba(60,50,120,0.75)' : 'rgba(120,160,190,0.55)';
  ctx.beginPath();
  const tail = r * 2.4;
  ctx.moveTo(x + px * r * 0.85, y + py * r * 0.85);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, wv = Math.sin(now * 3 + t * 5) * 0.35 * t;
    ctx.lineTo(x - fx * tail * t + px * (r * 0.85 * (1 - t) + wv), y - fy * tail * t + py * (r * 0.85 * (1 - t) + wv) + t * 0.3);
  }
  for (let i = 10; i >= 0; i--) {
    const t = i / 10, wv = Math.sin(now * 3 + t * 5) * 0.35 * t;
    ctx.lineTo(x - fx * tail * t - px * (r * 0.85 * (1 - t) - wv), y - fy * tail * t - py * (r * 0.85 * (1 - t) - wv) + t * 0.3);
  }
  ctx.closePath(); ctx.fill();
  // body: tattered translucent robe
  ctx.fillStyle = m.flash > 0 ? '#fff' : hot ? '#5d58a8' : m.def.color;
  ctx.beginPath();
  const n = 20;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (i % 2 ? 0.86 : 1) * (1 + 0.06 * Math.sin(now * 4 + i));
    const qx = x + Math.cos(a) * rr, qy = y + Math.sin(a) * rr;
    if (i) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = hot ? 'rgba(150,130,255,0.8)' : 'rgba(210,240,255,0.6)'; ctx.lineWidth = 0.05; ctx.stroke();
  // dangling chains
  ctx.strokeStyle = 'rgba(200,220,235,0.55)'; ctx.lineWidth = 0.04;
  for (const s of [-0.5, 0.2, 0.6]) {
    const cx = x + px * r * s - fx * r * 0.2, cy = y + py * r * s + r * 0.4;
    ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.3);
    ctx.quadraticCurveTo(cx + Math.sin(now * 2 + s * 5) * 0.12, cy + 0.2, cx, cy + 0.45); ctx.stroke();
  }
  // hood + hollow face
  const hx = x + fx * r * 0.2, hy = y + fy * r * 0.2 - r * 0.2;
  ctx.fillStyle = hot ? '#2a2250' : '#33495a';
  ctx.beginPath(); ctx.arc(hx, hy, r * 0.62, 0, 7); ctx.fill();
  ctx.fillStyle = '#020306';
  ctx.beginPath(); ctx.ellipse(hx + fx * r * 0.14, hy + fy * r * 0.14, r * 0.42, r * 0.38, 0, 0, 7); ctx.fill();
  // wailing mouth
  ctx.fillStyle = 'rgba(140,200,255,0.35)';
  ctx.beginPath(); ctx.ellipse(hx + fx * r * 0.2, hy + fy * r * 0.2 + r * 0.16, r * 0.08, r * 0.14 + 0.03 * Math.sin(now * 5), 0, 0, 7); ctx.fill();
  // eyes
  ctx.save();
  ctx.shadowColor = hot ? '#ff3a6a' : SOUL; ctx.shadowBlur = 14;
  ctx.fillStyle = hot ? '#ff4d7a' : '#e8f8ff';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(hx + fx * r * 0.22 + px * r * 0.16 * s, hy + fy * r * 0.22 + py * r * 0.16 * s - r * 0.04, r * 0.07, r * 0.11, 0, 0, 7); ctx.fill();
  }
  ctx.restore();
  // skeletal arm holding the lantern
  ctx.strokeStyle = '#d9dde4'; ctx.lineWidth = 0.07; ctx.lineCap = 'round';
  const sx = x + px * r * 0.6, sy = y + py * r * 0.6;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(l.x, l.y - 0.35); ctx.stroke();
  ctx.restore();
  drawLantern(ctx, m, l.x, l.y, now);
}

function drawLantern(ctx: CanvasRenderingContext2D, m: Monster, x: number, y: number, now: number) {
  const hot = m.enraged, dark = hot && m.flareT <= 0;
  const flick = 0.85 + 0.15 * Math.sin(now * 17) * Math.sin(now * 7);
  // light pool
  const glowR = (dark ? 1.6 : 2.6) * flick;
  const g = ctx.createRadialGradient(x, y, 0.05, x, y, glowR);
  g.addColorStop(0, dark ? 'rgba(160,140,255,0.55)' : 'rgba(190,235,255,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, glowR, 0, 7); ctx.fill();
  // cage
  ctx.strokeStyle = '#2c3440'; ctx.lineWidth = 0.05;
  ctx.beginPath(); ctx.moveTo(x, y - 0.42); ctx.lineTo(x, y - 0.3); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y - 0.46, 0.06, 0, 7); ctx.stroke();
  ctx.fillStyle = '#1b2028';
  ctx.fillRect(x - 0.2, y - 0.32, 0.4, 0.06); ctx.fillRect(x - 0.2, y + 0.26, 0.4, 0.06);
  // flame
  ctx.save();
  ctx.shadowColor = dark ? VOID : SOUL; ctx.shadowBlur = 16;
  ctx.fillStyle = dark ? '#8f7bff' : '#c9f0ff';
  ctx.beginPath();
  ctx.moveTo(x, y - 0.22 * flick); ctx.quadraticCurveTo(x + 0.14, y + 0.05, x, y + 0.2); ctx.quadraticCurveTo(x - 0.14, y + 0.05, x, y - 0.22 * flick);
  ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y + 0.06, 0.05, 0, 7); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(40,50,60,0.9)'; ctx.lineWidth = 0.035;
  for (const s of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(x + s * 0.17, y - 0.27); ctx.lineTo(x + s * 0.17, y + 0.27); ctx.stroke(); }
}


/** Grasping Dead marks, Soul Chain aim and the chain itself (also drawn over the fog in the dark). */
function drawWraithTelegraphs(ctx: CanvasRenderingContext2D, m: Monster) {
  const W = WRAITH, now = performance.now() / 1000, l = lantern(m);
  // Phantom Glide: a ghostly streak to where it will appear
  if (m.glideWarn > 0) {
    ctx.strokeStyle = `rgba(160,140,255,${0.3 + 0.4 * Math.sin(now * 30) ** 2})`; ctx.lineWidth = m.def.radius * 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.glideX, m.glideY); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,210,255,0.8)'; ctx.lineWidth = 0.05; ctx.setLineDash([0.3, 0.2]);
    ctx.beginPath(); ctx.arc(m.glideX, m.glideY, m.def.radius, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }

  // Lantern Sweep: three rays from the Wraith (faint while charging, blinding while turning)
  if (m.sweepWarn > 0 || m.sweepT > 0) {
    const SW = W.sweep, warn = m.sweepWarn > 0;
    const k = warn ? 1 - m.sweepWarn / SW.warn : 1;
    ctx.save();
    // safe ring hint: right next to it
    ctx.strokeStyle = `rgba(125,255,176,${warn ? 0.5 : 0.25})`; ctx.lineWidth = 0.04; ctx.setLineDash([0.2, 0.2]);
    ctx.beginPath(); ctx.arc(m.x, m.y, SW.inner, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    for (let i = 0; i < 3; i++) {
      const a = m.sweepAng + (i * Math.PI * 2) / 3, cx = Math.cos(a), cy = Math.sin(a);
      const x0 = m.x + cx * SW.inner, y0 = m.y + cy * SW.inner, x1 = m.x + cx * SW.outer, y1 = m.y + cy * SW.outer;
      if (warn) {
        ctx.strokeStyle = `rgba(190,235,255,${0.15 + 0.35 * k})`; ctx.lineWidth = SW.width * (0.3 + 0.7 * k);
        ctx.setLineDash([0.4, 0.25]); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.setLineDash([]);
        // which way it will turn
        const ta = a + 0.18 * m.sweepDir, tx = m.x + Math.cos(ta) * (SW.outer - 1), ty = m.y + Math.sin(ta) * (SW.outer - 1);
        ctx.fillStyle = `rgba(190,235,255,${0.5 * k})`; ctx.beginPath(); ctx.arc(tx, ty, 0.15, 0, 7); ctx.fill();
      } else {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(230,248,255,0.95)'); g.addColorStop(1, 'rgba(140,210,255,0.15)');
        ctx.shadowColor = SOUL; ctx.shadowBlur = 16;
        ctx.strokeStyle = g; ctx.lineWidth = SW.width; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = SW.width * 0.3;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Grasping Dead marks: a cold pool, then fingers clawing up
  for (const k of m.marks) {
    const f = clamp(1 - k.t / W.hands.delay, 0, 1), R = W.hands.radius;
    ctx.fillStyle = `rgba(40,20,90,${0.25 + 0.3 * f})`;
    ctx.beginPath(); ctx.arc(k.x, k.y, R, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(150,130,255,${0.15 + 0.3 * f})`;
    ctx.beginPath(); ctx.arc(k.x, k.y, R * f, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(200,190,255,${0.5 + 0.5 * f})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(k.x, k.y, R, 0, 7); ctx.stroke();
    if (f > 0.4) {
      const g = (f - 0.4) / 0.6;
      ctx.strokeStyle = `rgba(220,215,240,${g})`; ctx.lineWidth = 0.07; ctx.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + k.x;
        const bx = k.x + Math.cos(a) * R * 0.55, by = k.y + Math.sin(a) * R * 0.55;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(a) * 0.1, by - 0.45 * g); ctx.lineTo(bx + Math.cos(a) * 0.25, by - 0.6 * g); ctx.stroke();
      }
    }
  }

  // Soul Chain aim
  if (m.state === 'telegraph') {
    const k = 1 - m.t / m.castT, locked = m.t <= W.chain.lock;
    const ex = l.x + m.lockX * W.chain.range, ey = l.y + m.lockY * W.chain.range;
    ctx.strokeStyle = locked ? `rgba(255,255,255,${0.6 + 0.4 * Math.sin(now * 40)})` : `rgba(160,220,255,${0.2 + 0.4 * k})`;
    ctx.lineWidth = W.chain.width * (locked ? 1 : 0.5);
    ctx.setLineDash([0.35, 0.25]);
    ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.setLineDash([]);
  }
  // Soul Chain holding you: a sagging line of links
  if (m.chainT > 0) {
    const n = 14;
    ctx.save();
    ctx.shadowColor = SOUL; ctx.shadowBlur = 12;
    ctx.strokeStyle = '#d8f2ff'; ctx.lineWidth = 0.06;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, sag = Math.sin(t * Math.PI) * 0.4 * Math.sin(now * 6);
      const cx = l.x + (chainTo.x - l.x) * t, cy = l.y + (chainTo.y - l.y) * t + sag;
      ctx.beginPath(); ctx.ellipse(cx, cy, 0.16, 0.09, Math.atan2(chainTo.y - l.y, chainTo.x - l.x) + (i % 2 ? Math.PI / 2 : 0), 0, 7); ctx.stroke();
    }
    ctx.restore();
  }

}

/** Drawn over the fog when it's dark: warnings, the lantern and the Wraith's eyes still show. */
export function drawWraithGlow(ctx: CanvasRenderingContext2D, m: Monster) {
  drawWraithTelegraphs(ctx, m);
  const now = performance.now() / 1000, l = lantern(m);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const r = m.def.radius, y = m.y + Math.sin(m.wobble) * 0.12;
  const hx = m.x + m.faceX * r * 0.2, hy = y + m.faceY * r * 0.2 - r * 0.2;
  ctx.fillStyle = m.enraged ? 'rgba(255,77,122,0.9)' : 'rgba(220,245,255,0.9)';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(hx + m.faceX * r * 0.22 - m.faceY * r * 0.16 * s, hy + m.faceY * r * 0.22 + m.faceX * r * 0.16 * s - r * 0.04, r * 0.07, 0, 7); ctx.fill();
  }
  ctx.restore();
  drawLantern(ctx, m, l.x, l.y, now);
}

/** Wisp: a small cold flame with a face, trailing a wisp of light. */
export function drawWisp(ctx: CanvasRenderingContext2D, m: Monster, glowOnly = false) {
  const now = performance.now() / 1000, r = m.def.radius;
  const fade = clamp(m.t / 1.5, 0, 1);
  const x = m.x, y = m.y + Math.sin(m.wobble * 2) * 0.08;
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0.02, x, y, r * 2.4);
  g.addColorStop(0, 'rgba(170,225,255,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, 7); ctx.fill();
  ctx.restore();
  if (glowOnly) return;
  ctx.save();
  ctx.globalAlpha = fade;
  // tail
  ctx.fillStyle = 'rgba(160,220,255,0.6)';
  ctx.beginPath();
  ctx.moveTo(x - m.faceY * r * 0.7, y + m.faceX * r * 0.7);
  ctx.quadraticCurveTo(x - m.faceX * r * 2 + Math.sin(now * 8) * 0.15, y - m.faceY * r * 2, x - m.faceX * r * 2.4, y - m.faceY * r * 2.4);
  ctx.quadraticCurveTo(x - m.faceX * r * 2, y - m.faceY * r * 2 + Math.cos(now * 8) * 0.15, x + m.faceY * r * 0.7, y - m.faceX * r * 0.7);
  ctx.fill();
  ctx.fillStyle = m.flash > 0 ? '#fff' : '#d8f2ff';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  // little hollow face
  ctx.fillStyle = '#1a2a44';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + m.faceX * r * 0.3 - m.faceY * r * 0.3 * s, y + m.faceY * r * 0.3 + m.faceX * r * 0.3 * s - 0.03, r * 0.15, 0, 7); ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(x + m.faceX * r * 0.35, y + m.faceY * r * 0.35 + r * 0.3, r * 0.12, r * 0.2, 0, 0, 7); ctx.fill();
  ctx.restore();
}

/** Lost Soul: a pale violet ghost orbiting the Wraith; the ring shows how long until it flies back to heal it. */
export function drawSoul(ctx: CanvasRenderingContext2D, m: Monster) {
  const now = performance.now() / 1000, r = m.def.radius;
  const x = m.x, y = m.y + Math.sin(m.wobble * 2) * 0.08;
  const f = clamp(m.t / m.castT, 0, 1), returning = m.t <= 0;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0.02, x, y, r * 2.2);
  g.addColorStop(0, returning ? 'rgba(125,255,176,0.6)' : 'rgba(200,170,255,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 7); ctx.fill();
  ctx.restore();
  ctx.save();
  // wispy tail
  ctx.fillStyle = 'rgba(208,184,255,0.5)';
  ctx.beginPath();
  ctx.moveTo(x - m.faceY * r * 0.8, y + m.faceX * r * 0.8);
  ctx.quadraticCurveTo(x - m.faceX * r * 2 + Math.sin(now * 6) * 0.2, y - m.faceY * r * 2, x - m.faceX * r * 2.6, y - m.faceY * r * 2.6);
  ctx.quadraticCurveTo(x - m.faceX * r * 2, y - m.faceY * r * 2 + Math.cos(now * 6) * 0.2, x + m.faceY * r * 0.8, y - m.faceX * r * 0.8);
  ctx.fill();
  // body: a little hooded ghost
  ctx.fillStyle = m.flash > 0 ? '#fff' : '#e6dcff';
  ctx.beginPath(); ctx.arc(x, y - r * 0.1, r * 0.8, Math.PI, 0);
  for (let i = 0; i <= 4; i++) ctx.lineTo(x + r * 0.8 - (i * r * 1.6) / 4, y + r * 0.55 + (i % 2 ? -0.08 : 0.04) + Math.sin(now * 8 + i) * 0.03);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2a1a4a';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * r * 0.28, y - r * 0.15, r * 0.12, r * 0.18, 0, 0, 7); ctx.fill(); }
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.22, r * 0.1, r * 0.14, 0, 0, 7); ctx.fill();
  // time left
  if (!returning) {
    ctx.strokeStyle = 'rgba(40,20,70,0.6)'; ctx.lineWidth = 0.07;
    ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, 7); ctx.stroke();
    ctx.strokeStyle = f < 0.3 ? '#ff6b7a' : LOST;
    ctx.beginPath(); ctx.arc(x, y, r * 1.35, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}
