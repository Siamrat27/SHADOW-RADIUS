// Stage 6 boss — Pyre Tyrant, a demon of hellfire. Every attack leaves burning ground behind.
//   Infernal Claw (basic, close): two fiery swipes in front.
//   Brimstone Orb (basic, at range): a lobbed fireball that bursts where it lands (marked) into a small fire.
//   Hellfire Breath: a 3-wide jet of flame in front; the whole line keeps burning.
//   Rain of Ruin: sinks into the ground (screen shakes), meteors of random sizes rain down — some right on you —
//     and then it crashes down on you as the last, biggest meteor.
//   Eruption: stomps; every burning patch (and a ring at its feet) bursts into a pillar of fire.
//   Bloodlust "Inferno": its body is ablaze (standing next to it burns), double breath, faster rain, longer fires.
//   Immune to Burn.
import { audio } from '../audio';
import { MAP_SIZE, PYRE } from './config';
import { bossAtk } from './boss';
import { PAL, fxColumn, fxDecal, fxExplode, fxFlash, fxGather, fxLight, fxPunch, fxRing, fxSlash, fxV } from './bossfx';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';

interface Fire { x: number; y: number; r: number; t: number; life: number }
interface Meteor { x: number; y: number; r: number; mult: number; warn: number; t: number; delay: number; aimed: boolean; final: boolean; active: boolean; lead?: boolean }
interface Orb { x0: number; y0: number; x1: number; y1: number; t: number; T: number }

export interface PyreState {
  act: '' | 'claw' | 'breath' | 'breath2' | 'erupt' | 'sink' | 'rain' | 'recover';
  t: number; step: number; side: number;
  orbCd: number;
  /** Time until standing in fire burns you again. */
  burnT: number;
  fires: Fire[]; meteors: Meteor[]; orbs: Orb[];
  jets: { ang: number; t: number }[];
  pillars: { x: number; y: number; r: number; t: number }[];
  sinkX: number; sinkY: number; finalDone: boolean;
  /** Eruption: angle of the ring of pillars at its feet (picked at wind-up so the fissures show where). */
  eruptA: number;
  /** Inferno: time until the next meteors fall. */
  infernoCd: number;
  /** Smoothed player velocity, for meteors that land ahead of you. */
  pvx: number; pvy: number; plx: number; ply: number;
}

/** Stable pseudo-random in [0,1) from a number (for jagged fissure shapes that don't flicker). */
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** A jagged glowing fissure in the ground from (x0,y0) to (x1,y1), `k` = how far it has torn open (0..1). */
function fissure(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, k: number, seed: number, glow: number) {
  const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(3, Math.round(len / 0.7)), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
  ctx.beginPath(); ctx.moveTo(x0, y0);
  for (let i = 1; i <= n * k; i++) {
    const t = i / n, j = i === n ? 0 : (hash(seed + i) - 0.5) * 0.7;
    ctx.lineTo(x0 + (x1 - x0) * t - uy * j, y0 + (y1 - y0) * t + ux * j);
  }
  ctx.strokeStyle = 'rgba(20,4,0,0.85)'; ctx.lineWidth = 0.22; ctx.stroke();
  ctx.strokeStyle = `rgba(255,${130 + 110 * glow},${40 + 120 * glow},${0.55 + 0.45 * glow})`; ctx.lineWidth = 0.08; ctx.stroke();
}

export function pyreOpeners(m: Monster) {
  const P = PYRE;
  m.beamCd = P.breath.first; m.novaCd = P.rain.first; m.slamCd = P.eruption.first; m.atkCd = 1;
  m.pyre = { act: '', t: 0, step: 0, side: 1, orbCd: 1.5, burnT: 0, fires: [], meteors: [], orbs: [], jets: [], pillars: [], sinkX: m.x, sinkY: m.y, finalDone: false, eruptA: 0, infernoCd: 1, pvx: 0, pvy: 0, plx: NaN, ply: NaN };
}

function addFire(m: Monster, x: number, y: number, r: number, life: number) {
  const st = m.pyre!;
  st.fires.push({ x: clamp(x, 0.5, MAP_SIZE - 0.5), y: clamp(y, 0.5, MAP_SIZE - 0.5), r, t: life, life });
  if (st.fires.length > PYRE.fire.max) st.fires.shift();
}

const fireLife = (m: Monster) => (m.enraged ? PYRE.fire.lifeBloodlust : PYRE.fire.life);
const dmgOf = (atk: number, mult: number) => Math.max(1, Math.round(atk * mult));

export function updatePyre(w: World, m: Monster, dt: number) {
  if (!m.pyre) pyreOpeners(m);
  const st = m.pyre!, P = PYRE, p = w.p, def = m.def;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  m.atkCd -= dt; m.beamCd -= dt; m.novaCd -= dt; m.slamCd -= dt; st.orbCd -= dt; st.burnT -= dt;
  m.wobble += dt * 2;
  // track where the player is heading (smoothed, capped so a dash doesn't fling the aim)
  if (dt > 0 && Number.isFinite(st.plx)) {
    const k = Math.min(1, dt * 6);
    st.pvx += ((p.x - st.plx) / dt - st.pvx) * k; st.pvy += ((p.y - st.ply) / dt - st.pvy) * k;
    const s = Math.hypot(st.pvx, st.pvy), cap = 7;
    if (s > cap) { st.pvx *= cap / s; st.pvy *= cap / s; }
  }
  st.plx = p.x; st.ply = p.y;

  // ---- burning ground (and the Inferno aura)
  for (const f of st.fires) f.t -= dt;
  st.fires = st.fires.filter((f) => f.t > 0);
  // rising flames over every burning patch (capped per frame so a field of fire stays cheap)
  let budget = 14;
  for (const f of st.fires) {
    if (budget <= 0) break;
    if (Math.random() > dt * 5 * f.r) continue;
    budget--;
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * f.r * 0.8;
    const fade = Math.min(1, f.t / 1.2);
    fxV(w.fx, 'glow', f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr * 0.7, { vx: rand(-0.3, 0.3), vy: -rand(1.4, 2.6), life: rand(0.4, 0.7), size: rand(0.35, 0.6) * f.r * (0.5 + 0.5 * fade), grow: -0.5, drag: 1, pal: PAL.fire });
    if (Math.random() < 0.3) fxV(w.fx, 'ember', f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr, { vx: rand(-0.6, 0.6), vy: -rand(1.5, 3), life: rand(0.6, 1.1), size: rand(0.03, 0.06), drag: 0.5, pal: PAL.fire });
    if (Math.random() < 0.12) fxV(w.fx, 'smoke', f.x + rand(-0.3, 0.3), f.y - 0.4, { vx: rand(-0.2, 0.2), vy: -rand(0.8, 1.4), life: rand(1, 1.5), size: 0.35 * f.r, grow: 0.5, drag: 0.6, pal: PAL.fire });
  }
  // the Tyrant smoulders: embers off its body, smoke from its horns; in Inferno it is wreathed in fire
  if (!m.hidden) {
    const r0 = def.radius;
    if (Math.random() < dt * 14) fxV(w.fx, 'ember', m.x + rand(-r0, r0), m.y + rand(-r0, r0 * 0.4), { vx: rand(-0.5, 0.5), vy: -rand(1.5, 3.2), life: rand(0.7, 1.3), size: rand(0.03, 0.07), drag: 0.4, pal: PAL.fire });
    if (Math.random() < dt * 5) for (const sd of [-1, 1]) fxV(w.fx, 'smoke', m.x + sd * r0 * 0.75, m.y - r0 * 1.6, { vx: sd * rand(0, 0.4), vy: -rand(0.6, 1.2), life: rand(1, 1.6), size: 0.3, grow: 0.55, drag: 0.5, pal: PAL.fire });
    if (m.enraged) {
      const A = r0 + P.bloodlust.aura;
      for (let i = 0; i < 3; i++) if (Math.random() < dt * 30) {
        const a = Math.random() * Math.PI * 2, d = rand(0.6, 1) * (Math.random() < 0.5 ? r0 : A);
        fxV(w.fx, 'glow', m.x + Math.cos(a) * d, m.y + Math.sin(a) * d * 0.8, { vx: rand(-0.3, 0.3), vy: -rand(1.8, 3.2), life: rand(0.35, 0.6), size: rand(0.3, 0.6), grow: -0.5, drag: 1, pal: PAL.hell });
      }
    }
  }
  // Inferno: ash and embers drift through the whole fight
  if (m.enraged && Math.random() < dt * 25) fxV(w.fx, 'ember', p.x + rand(-12, 12), p.y + rand(-8, 9), { vx: rand(0.5, 1.5), vy: -rand(0.5, 1.5), life: rand(1.2, 2.2), size: rand(0.03, 0.06), drag: 0.2, pal: PAL.hell });
  const inFire = st.fires.some((f) => Math.hypot(p.x - f.x, p.y - f.y) <= f.r + PR * 0.3)
    || (m.enraged && !m.hidden && dist <= def.radius + P.bloodlust.aura);
  if (inFire && st.burnT <= 0) { st.burnT = P.fire.tick; w.burnPlayer(dmgOf(atk, P.fire.mult)); }

  for (const j of st.jets) {
    j.t -= dt;
    const B = P.breath, r0 = def.radius, cx = Math.cos(j.ang), cy = Math.sin(j.ang);
    for (let i = 0; i < 160 * dt; i++) {
      const d = r0 * 0.7 + Math.random() * 1.5, s = rand(-0.3, 0.3), v = rand(16, 26);
      const spread = rand(-0.11, 0.11);
      fxV(w.fx, 'glow', m.x + cx * d - cy * s, m.y + cy * d + cx * s, { vx: (cx - cy * spread) * v, vy: (cy + cx * spread) * v - 0.5, life: rand(0.38, 0.55), size: rand(0.35, 0.6), grow: B.width * 1.6, drag: 2.6, pal: PAL.fire });
    }
    if (Math.random() < dt * 30) { const d = r0 + Math.random() * B.length; fxV(w.fx, 'smoke', m.x + cx * d, m.y + cy * d, { vx: cx * 2, vy: cy * 2 - 1, life: 1.3, size: 0.6, grow: 1, drag: 1, pal: PAL.fire }); }
  }
  st.jets = st.jets.filter((j) => j.t > 0);
  for (const q of st.pillars) {
    q.t -= dt;
    if (Math.random() < dt * 40) fxColumn(w.fx, q.x, q.y, q.r, q.r * 2.2, 'fire', 2);
  }
  st.pillars = st.pillars.filter((q) => q.t > 0);

  // ---- Brimstone Orbs in flight
  st.orbs = st.orbs.filter((o) => {
    o.t += dt;
    if (o.t < o.T) {
      const k = o.t / o.T, ox = o.x0 + (o.x1 - o.x0) * k, oy = o.y0 + (o.y1 - o.y0) * k - Math.sin(k * Math.PI) * 3;
      fxV(w.fx, 'glow', ox + rand(-0.1, 0.1), oy + rand(-0.1, 0.1), { vx: rand(-0.5, 0.5), vy: -rand(0.3, 1), life: rand(0.25, 0.4), size: rand(0.25, 0.4), grow: -0.4, drag: 2, pal: PAL.fire });
      if (Math.random() < 0.3) fxV(w.fx, 'smoke', ox, oy, { vy: -0.5, life: 0.8, size: 0.2, grow: 0.5, pal: PAL.fire });
      return true;
    }
    const O = P.orb;
    if (Math.hypot(p.x - o.x1, p.y - o.y1) <= O.radius + PR) w.hurtPlayer(dmgOf(atk, O.mult), o.x1, o.y1, false);
    addFire(m, o.x1, o.y1, O.fireR, O.fireLife);
    fxExplode(w.fx, o.x1, o.y1, O.radius * 0.8, 'fire', { debris: 3, smoke: 3 });
    fxDecal(w.fx, o.x1, o.y1, O.radius * 0.8, 'scorch', 'rgba(30,8,2,0.7)', 6);
    audio.sfx('boom', 0.1);
    return false;
  });

  // Inferno: meteors keep falling while it fights on the field
  if (m.enraged && st.act !== 'sink' && st.act !== 'rain' && (st.infernoCd -= dt) <= 0) {
    const I = P.inferno; st.infernoCd = I.every;
    for (let i = 0; i < I.count; i++) {
      const z = pickSize();
      st.meteors.push({ x: 0, y: 0, r: z.r, mult: z.mult, warn: z.warn, t: z.warn, delay: i * 0.25, aimed: i < I.aimed, final: false, active: false, lead: Math.random() < P.rain.leadChance });
    }
  }
  updateMeteors(w, m, dt, atk);

  // ---- what it's doing
  const speed = def.speed * (m.enraged ? P.bloodlust.speedMult : 1);
  const gap = dist - def.radius - PR;
  switch (st.act) {
    case '': {
      m.faceX = nx; m.faceY = ny;
      if (m.novaCd <= 0 && !m.enraged) {
        st.act = 'sink'; st.t = P.rain.sink; st.sinkX = m.x; st.sinkY = m.y;
        w.banner = { text: 'RAIN OF RUIN', sub: '', color: '#ff7a2a', life: 2.2 };
        audio.sfx('roar');
      } else if (m.beamCd <= 0 && dist < P.breath.length + def.radius + 2) {
        st.act = 'breath'; st.t = P.breath.windup; st.step = m.enraged ? 2 : 1;
        m.lockX = nx; m.lockY = ny;
        audio.sfx('warning', 0.3);
      } else if (m.slamCd <= 0 && (st.fires.length >= P.eruption.minFires || dist < P.eruption.ring + 2)) {
        st.act = 'erupt'; st.t = P.eruption.windup; st.eruptA = Math.random() * Math.PI;
        audio.sfx('roar', 0.5);
      } else if (gap <= P.claw.triggerGap && m.atkCd <= 0) {
        st.act = 'claw'; st.t = P.claw.windup; st.step = 0; st.side = Math.random() < 0.5 ? 1 : -1;
        m.lockX = nx; m.lockY = ny;
      } else {
        if (dist >= P.orb.minDist && dist < P.orb.range && st.orbCd <= 0) {
          st.orbCd = P.orb.every;
          const T = P.orb.flight;
          st.orbs.push({ x0: m.x + nx * def.radius * 0.6, y0: m.y + ny * def.radius * 0.6 - 0.6, x1: clamp(p.x, 1, MAP_SIZE - 1), y1: clamp(p.y, 1, MAP_SIZE - 1), t: 0, T });
          audio.sfx('spit', 0.15);
        }
        if (gap > P.claw.triggerGap * 0.6) { m.x += nx * speed * dt; m.y += ny * speed * dt; }
        // scorched footprints
        if (Math.random() < 0.04) fxDecal(w.fx, m.x + rand(-0.6, 0.6), m.y + def.radius * 0.6, 0.35, 'scorch', 'rgba(25,8,3,0.55)', 3);
      }
      break;
    }

    case 'claw': {
      st.t -= dt;
      if (st.t > 0) break;
      const C = P.claw, ang = Math.atan2(m.lockY, m.lockX);
      const front = nx * m.lockX + ny * m.lockY;
      if (dist <= def.radius + C.reach + PR && (front >= Math.cos(C.halfAngle) || dist <= def.radius + PR + 0.2)) {
        w.hurtPlayer(dmgOf(atk, C.mult), m.x, m.y, true);
      }
      fxSlash(w.fx, m.x, m.y, ang + st.side * 0.15, def.radius + C.reach, C.halfAngle * 2, st.step ? '#ffd96a' : '#ff6a1a', 0.3, 0.7);
      for (let i = 0; i < 26; i++) {
        const a = ang + rand(-C.halfAngle, C.halfAngle), rr = def.radius + rand(0.4, C.reach), t = a + st.side * Math.PI / 2;
        if (i % 2) fxV(w.fx, 'glow', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(t) * 4, vy: Math.sin(t) * 4 - 1, life: rand(0.25, 0.4), size: rand(0.25, 0.45), grow: -0.6, drag: 4, pal: PAL.fire });
        else fxV(w.fx, 'streak', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(a) * rand(5, 10), vy: Math.sin(a) * rand(5, 10), life: rand(0.2, 0.35), size: 0.06, drag: 3, pal: PAL.fire });
      }
      fxLight(w.fx, m.x + Math.cos(ang) * (def.radius + 1.2), m.y + Math.sin(ang) * (def.radius + 1.2), 3.5, '#ff8a2a', 0.3, 0.5);
      audio.sfx('slash', 0.1);
      if (st.step === 0) { st.step = 1; st.t = C.second; st.side = -st.side; m.lockX = nx; m.lockY = ny; }
      else { st.act = 'recover'; st.t = C.recover; m.atkCd = C.cooldown; }
      break;
    }

    case 'breath': {
      const B = P.breath;
      st.t -= dt;
      if (st.t > B.lock) { m.lockX = nx; m.lockY = ny; m.faceX = nx; m.faceY = ny; }
      { const mx = m.x + m.faceX * def.radius * 0.12, my = m.y - def.radius * 0.58; fxGather(w.fx, mx, my, 2.2, 'fire', 3); if (Math.random() < 0.3) fxLight(w.fx, mx, my, 2.5, '#ff8a2a', 0.2, 0.4); }
      if (st.t > 0) break;
      const ang = Math.atan2(m.lockY, m.lockX);
      breathe(w, m, m.enraged && st.step === 2 ? ang - st.side * P.bloodlust.breathSpread * 0.5 : ang, atk);
      if (st.step === 2) { st.act = 'breath2'; st.t = P.bloodlust.breathDelay; st.side = Math.random() < 0.5 ? 1 : -1; }
      else { st.act = 'recover'; st.t = 0.6; m.beamCd = B.cooldown; }
      break;
    }
    case 'breath2': {
      st.t -= dt;
      { const mx = m.x + m.faceX * def.radius * 0.12, my = m.y - def.radius * 0.58; fxGather(w.fx, mx, my, 1.6, 'hell', 3); }
      if (st.t > 0) break;
      breathe(w, m, Math.atan2(m.lockY, m.lockX) + st.side * P.bloodlust.breathSpread, atk);
      st.act = 'recover'; st.t = 0.6; m.beamCd = P.breath.cooldown;
      break;
    }

    case 'erupt': {
      const E = P.eruption;
      st.t -= dt;
      if (Math.random() < 0.5) w.shake = Math.max(w.shake, 0.12);
      // the ground under every patch boils before it bursts
      for (const f of st.fires) if (Math.random() < dt * 8) fxV(w.fx, 'ember', f.x + rand(-f.r, f.r) * 0.6, f.y + rand(-f.r, f.r) * 0.4, { vy: -rand(2, 4), life: 0.5, size: 0.06, drag: 0.5, pal: PAL.fire });
      fxGather(w.fx, m.x, m.y, E.ring, 'fire', 2);
      if (st.t > 0) break;
      const spots = st.fires.map((f) => ({ x: f.x, y: f.y, r: f.r }));
      const base = st.eruptA;
      for (let i = 0; i < E.ringCount; i++) {
        const a = base + (i / E.ringCount) * Math.PI * 2;
        spots.push({ x: m.x + Math.cos(a) * E.ring, y: m.y + Math.sin(a) * E.ring, r: E.ringR });
      }
      for (const s of spots) {
        st.pillars.push({ x: s.x, y: s.y, r: s.r, t: E.pillar });
        fxColumn(w.fx, s.x, s.y, s.r, s.r * 2.6, 'fire', 6);
        fxLight(w.fx, s.x, s.y, s.r * 3, '#ff6a1a', 0.7, 0.5);
        for (let i = 0; i < 2; i++) fxV(w.fx, 'debris', s.x, s.y, { vx: rand(-2, 2), vy: rand(-2, 2), vz: rand(5, 9), life: 1.4, size: rand(0.1, 0.18), drag: 0.6, pal: PAL.fire });
      }
      fxExplode(w.fx, m.x, m.y, 1.6, 'fire', { debris: 8, smoke: 6, up: 0.2 });
      fxPunch(w.fx, 0.5);
      if (spots.some((s) => Math.hypot(p.x - s.x, p.y - s.y) <= s.r + PR)) w.hurtPlayer(dmgOf(atk, E.mult), m.x, m.y, false);
      fxRing(w.fx, m.x, m.y, E.ring + 2, '#ff6a1a', 0.5, 0.3);
      fxDecal(w.fx, m.x, m.y, 2.4, 'crack', '#ff5a1a', 8);
      fxFlash(w.fx, '#ff7a2a', 0.25);
      w.shake = Math.max(w.shake, 0.7);
      audio.sfx('boom');
      st.act = 'recover'; st.t = 0.7; m.slamCd = E.cooldown;
      break;
    }

    case 'sink': {
      st.t -= dt;
      w.shake = Math.max(w.shake, 0.35);
      for (let i = 0; i < 2; i++) fxV(w.fx, 'glow', m.x + rand(-1.4, 1.4), m.y + rand(-0.3, 0.9), { vx: rand(-1, 1), vy: -rand(2, 4.5), life: rand(0.35, 0.6), size: rand(0.3, 0.6), grow: -0.5, drag: 1.5, pal: PAL.hell });
      if (Math.random() < 0.4) fxV(w.fx, 'smoke', m.x + rand(-1.5, 1.5), m.y, { vx: rand(-0.6, 0.6), vy: -rand(0.8, 1.6), life: 1.6, size: 0.6, grow: 0.9, drag: 0.6, pal: PAL.fire });
      if (Math.random() < 0.25) fxV(w.fx, 'debris', m.x + rand(-1.2, 1.2), m.y + rand(-0.4, 0.6), { vx: rand(-2, 2), vy: rand(-1, 1), vz: rand(4, 7), life: 1.2, size: rand(0.08, 0.16), pal: PAL.fire });
      if (st.t > 0) break;
      // gone: meteors rain down around you
      m.hidden = true; m.state = 'fade';
      st.act = 'rain'; st.finalDone = false;
      const R = P.rain, n = m.enraged ? R.countBloodlust : R.count;
      const aimed = new Set<number>();
      while (aimed.size < Math.max(1, Math.round(n * R.aimedFrac))) aimed.add(Math.floor(Math.random() * n));
      for (let i = 0; i < n; i++) {
        const z = pickSize();
        st.meteors.push({ x: 0, y: 0, r: z.r, mult: z.mult, warn: z.warn, t: z.warn, delay: (i / n) * R.span + rand(0, (R.span / n) * 0.8), aimed: aimed.has(i), final: false, active: false, lead: Math.random() < R.leadChance });
      }
      fxRing(w.fx, m.x, m.y, 5, '#ff4a10', 0.6, 0.35);
      fxExplode(w.fx, m.x, m.y, 2, 'hell', { debris: 10, smoke: 10, up: 1.2 });
      fxFlash(w.fx, '#ff4a10', 0.2);
      audio.sfx('vanish');
      break;
    }

    case 'rain': {
      w.shake = Math.max(w.shake, 0.18);
      if (!st.finalDone && !st.meteors.some((q) => !q.final)) {
        // the last and biggest meteor is the Tyrant itself
        st.finalDone = true;
        const F = P.rain.final;
        st.meteors.push({ x: 0, y: 0, r: F.r, mult: F.mult, warn: F.warn, t: F.warn, delay: F.delay, aimed: true, final: true, active: false });
      }
      break;
    }

    case 'recover': {
      st.t -= dt;
      if (st.t <= 0) st.act = '';
      break;
    }
  }
}

/** A meteor size, by weight. */
function pickSize() {
  const S = PYRE.rain.sizes;
  let k = Math.random() * S.reduce((s, z) => s + z.weight, 0);
  for (const s of S) { if ((k -= s.weight) <= 0) return s; }
  return S[0];
}

/** Hellfire Breath fires along `ang`: hit check now, flame jet for a moment, the whole line keeps burning. */
function breathe(w: World, m: Monster, ang: number, atk: number) {
  const st = m.pyre!, B = PYRE.breath, p = w.p, r = m.def.radius;
  const cx = Math.cos(ang), cy = Math.sin(ang);
  const along = (p.x - m.x) * cx + (p.y - m.y) * cy, perp = Math.abs(-(p.x - m.x) * cy + (p.y - m.y) * cx);
  if (along >= 0 && along <= r + B.length + PR && perp <= B.width / 2 + PR) w.hurtPlayer(dmgOf(atk, B.mult), m.x, m.y, false);
  st.jets.push({ ang, t: B.jet });
  for (let d = r * 0.7; d <= r + B.length; d += B.fireR * 0.8 + B.gap * 0.2) addFire(m, m.x + cx * d, m.y + cy * d, B.fireR, fireLife(m));
  fxDecal(w.fx, m.x + cx * (r + B.length / 2), m.y + cy * (r + B.length / 2), B.length / 2, 'scorch', 'rgba(30,8,2,0.45)', 6);
  for (let d = r; d <= r + B.length; d += 2.5) fxLight(w.fx, m.x + cx * d, m.y + cy * d, 3.4, '#ff7a1a', 0.7, 0.45);
  for (let i = 0; i < 24; i++) {
    const d = r + Math.random() * B.length, s = rand(-B.width / 2, B.width / 2);
    fxV(w.fx, 'streak', m.x + cx * d - cy * s, m.y + cy * d + cx * s, { vx: cx * rand(6, 12) + rand(-2, 2), vy: cy * rand(6, 12) + rand(-2, 2), life: rand(0.25, 0.45), size: 0.07, drag: 2.5, pal: PAL.fire });
  }
  fxFlash(w.fx, '#ff8a2a', 0.12);
  fxPunch(w.fx, 0.3);
  w.shake = Math.max(w.shake, 0.45);
  audio.sfx('rail', 0.1);
}

function updateMeteors(w: World, m: Monster, dt: number, atk: number) {
  const st = m.pyre!, p = w.p, R = PYRE.rain;
  st.meteors = st.meteors.filter((q) => {
    if (!q.active) {
      q.delay -= dt;
      if (q.delay > 0) return true;
      q.active = true;
      if (q.aimed && q.lead) {
        // cut you off: land where you'll be if you keep going
        let ax = st.pvx * q.warn * rand(R.leadMin, R.leadMax), ay = st.pvy * q.warn * rand(R.leadMin, R.leadMax);
        const d = Math.hypot(ax, ay);
        if (d > R.leadMaxDist) { ax *= R.leadMaxDist / d; ay *= R.leadMaxDist / d; }
        q.x = p.x + ax + rand(-0.3, 0.3); q.y = p.y + ay + rand(-0.3, 0.3);
      } else if (q.aimed) { q.x = p.x + rand(-0.3, 0.3); q.y = p.y + rand(-0.3, 0.3); }
      else { const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * R.area; q.x = p.x + Math.cos(a) * rr; q.y = p.y + Math.sin(a) * rr; }
      q.x = clamp(q.x, q.r * 0.5, MAP_SIZE - q.r * 0.5); q.y = clamp(q.y, q.r * 0.5, MAP_SIZE - q.r * 0.5);
      return true;
    }
    q.t -= dt;
    if (q.t > 0) {
      if (q.t <= 0.7) { // falling: a burning trail and smoke behind it
        const k = q.t / 0.7, ox = q.x + 6 * k, oy = q.y - 11 * k, size = q.final ? 1.1 : 0.25 + q.r * 0.22;
        for (let i = 0; i < (q.final ? 4 : 2); i++) fxV(w.fx, 'glow', ox + rand(-size, size) * 0.4, oy + rand(-size, size) * 0.4, { vx: rand(1, 3), vy: -rand(2, 5), life: rand(0.25, 0.45), size: size * rand(0.8, 1.3), grow: -size, drag: 3, pal: q.final ? PAL.hell : PAL.fire });
        if (Math.random() < 0.5) fxV(w.fx, 'smoke', ox + 1.5 * size, oy - 2.5 * size, { vx: rand(-0.3, 0.3), vy: -0.4, life: 1.1, size: size * 0.9, grow: size, drag: 1, pal: PAL.fire });
      }
      return true;
    }
    // impact
    const big = q.r >= 2;
    if (Math.hypot(p.x - q.x, p.y - q.y) <= q.r + PR) w.hurtPlayer(dmgOf(atk, q.mult), q.x, q.y, big);
    addFire(m, q.x, q.y, q.r * 0.85, fireLife(m));
    fxExplode(w.fx, q.x, q.y, q.r * 0.75, 'fire', { debris: Math.round(2 + q.r * 2.5), up: 0.9 });
    fxDecal(w.fx, q.x, q.y, q.r, 'crack', '#ff5a1a', 7);
    if (big) fxPunch(w.fx, 0.25 + q.r * 0.08);
    w.shake = Math.max(w.shake, 0.25 + q.r * 0.15);
    audio.sfx('boom', 0.06);
    if (q.final) {
      // the Tyrant lands
      m.x = q.x; m.y = q.y; m.hidden = false; m.state = 'chase';
      st.act = 'recover'; st.t = 0.9;
      m.novaCd = m.enraged ? R.cooldownBloodlust : R.cooldown;
      fxFlash(w.fx, '#ffb02e', 0.55);
      fxRing(w.fx, q.x, q.y, 9, '#ff6a1a', 0.8, 0.4);
      fxRing(w.fx, q.x, q.y, 6, '#fff0c0', 0.5, 0.25);
      fxExplode(w.fx, q.x, q.y, 3, 'hell', { debris: 22, smoke: 16, sparks: 40, up: 1.4 });
      fxColumn(w.fx, q.x, q.y, 1.6, 4, 'fire', 18);
      for (let i = 0; i < 28; i++) { // a wall of fire rolling outward
        const a = (i / 28) * Math.PI * 2;
        fxV(w.fx, 'glow', q.x + Math.cos(a) * 1.2, q.y + Math.sin(a) * 1.0, { vx: Math.cos(a) * 13, vy: Math.sin(a) * 11, life: 0.55, size: 0.9, grow: 1.2, drag: 3.2, pal: PAL.fire });
      }
      fxLight(w.fx, q.x, q.y, 13, '#ff7a1a', 1.2, 0.75);
      fxPunch(w.fx, 1);
      fxDecal(w.fx, q.x, q.y, 3.4, 'scorch', 'rgba(20,6,2,0.85)', 10);
      w.shake = 1.1;
      audio.sfx('roar');
    }
    return false;
  });
}

// ------------------------------------------------------------------ drawing
// Deterministic lava cracks over the body, in body-radius units.
const CRACKS: [number, number][][] = [
  [[-0.55, -0.35], [-0.3, -0.15], [-0.38, 0.12], [-0.15, 0.35]],
  [[0.5, -0.4], [0.28, -0.1], [0.42, 0.18], [0.2, 0.5]],
  [[-0.1, 0.55], [0.05, 0.3], [-0.05, 0.1]],
  [[-0.7, 0.2], [-0.5, 0.35], [-0.55, 0.6]],
  [[0.68, 0.1], [0.5, 0.32], [0.6, 0.55]],
];

/** Burning ground and every warning on the floor (drawn under everything). */
export function drawPyreGround(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.pyre;
  if (!st) return;
  const now = performance.now() / 1000, P = PYRE, r = m.def.radius;
  // fires
  const flare = st.act === 'erupt' ? 1 - st.t / P.eruption.windup : 0;
  for (const f of st.fires) { // charred, glowing embers in the ground under each fire
    const a = Math.min(1, (f.life - f.t) / 0.25) * Math.min(1, f.t / 0.6);
    ctx.fillStyle = `rgba(14,4,1,${0.55 * a})`;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * 1.05, f.r * 0.85, 0, 0, 7); ctx.fill();
  }
  for (const f of st.fires) {
    const blink = f.t < 1 ? 0.5 + 0.5 * Math.sin(now * 25) : 1;
    const a = Math.min(1, (f.life - f.t) / 0.25) * blink;
    const R = f.r * (1 + 0.04 * Math.sin(now * 6 + f.x));
    const g = ctx.createRadialGradient(f.x, f.y, R * 0.1, f.x, f.y, R * 1.1);
    g.addColorStop(0, `rgba(255,${200 + 55 * flare},${80 + 150 * flare},${0.65 * a})`);
    g.addColorStop(0.5, `rgba(255,90,20,${0.45 * a})`);
    g.addColorStop(1, 'rgba(120,20,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, R * 1.1, 0, 7); ctx.fill();
    // licking tongues
    ctx.fillStyle = `rgba(255,${150 + 80 * flare},40,${0.5 * a})`;
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + f.y, tx = f.x + Math.cos(ang) * R * 0.5, ty = f.y + Math.sin(ang) * R * 0.45;
      const hgt = R * (0.35 + 0.2 * Math.sin(now * 9 + i * 2 + f.x));
      ctx.beginPath(); ctx.moveTo(tx - R * 0.14, ty); ctx.quadraticCurveTo(tx, ty - hgt * 1.4, tx + R * 0.14, ty); ctx.fill();
    }
  }
  // the pit it sank into
  if (st.act === 'sink' || st.act === 'rain') {
    const k = st.act === 'sink' ? 1 - st.t / P.rain.sink : 1;
    const g = ctx.createRadialGradient(st.sinkX, st.sinkY, 0.1, st.sinkX, st.sinkY, r * 1.4);
    g.addColorStop(0, `rgba(255,220,120,${0.8 * k})`); g.addColorStop(0.5, `rgba(255,80,10,${0.6 * k})`); g.addColorStop(1, 'rgba(40,5,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(st.sinkX, st.sinkY, r * 1.4, r * 0.9, 0, 0, 7); ctx.fill();
  }
  // meteor warnings: a shadow that darkens and a ring that closes in
  for (const q of st.meteors) {
    if (!q.active) continue;
    const k = 1 - q.t / q.warn;
    ctx.fillStyle = q.final ? `rgba(120,0,0,${0.25 + 0.35 * k})` : `rgba(60,10,0,${0.18 + 0.32 * k})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(255,90,20,${0.15 + 0.3 * k})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.r * k, 0, 7); ctx.fill();
    ctx.strokeStyle = q.final ? `rgba(255,${60 + 160 * Math.abs(Math.sin(now * 12))},40,0.95)` : `rgba(255,150,60,${0.5 + 0.5 * k})`;
    ctx.lineWidth = q.final ? 0.12 : 0.06;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 7); ctx.stroke();
    // a burning rune ring that spins faster as it comes down
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(now * (1 + 4 * k) * (q.x > q.y ? 1 : -1));
    ctx.strokeStyle = `rgba(255,${110 + 120 * k},50,${0.35 + 0.5 * k})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(0, 0, q.r * 0.82, 0, 7); ctx.stroke();
    const ticks = Math.round(6 + q.r * 3);
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * q.r * 0.82, Math.sin(a) * q.r * 0.82); ctx.lineTo(Math.cos(a + 0.12) * q.r * 0.96, Math.sin(a + 0.12) * q.r * 0.96); ctx.stroke();
    }
    ctx.restore();
    if (q.final) { // the Tyrant's sigil on the landing spot
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(now * 1.5);
      ctx.strokeStyle = `rgba(255,120,40,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.07;
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) { const a = (i * 4 * Math.PI) / 5 - Math.PI / 2; const px = Math.cos(a) * q.r * 0.75, py = Math.sin(a) * q.r * 0.75; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.stroke(); ctx.restore();
    }
  }
  // orb landing marks
  for (const o of st.orbs) {
    const k = o.t / o.T;
    ctx.strokeStyle = `rgba(255,140,50,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(o.x1, o.y1, P.orb.radius, 0, 7); ctx.stroke();
    ctx.fillStyle = `rgba(255,80,20,${0.12 + 0.25 * k})`;
    ctx.beginPath(); ctx.arc(o.x1, o.y1, P.orb.radius * k, 0, 7); ctx.fill();
  }
  if (m.hidden) return;
  // Hellfire Breath aim
  if (st.act === 'breath' || st.act === 'breath2') {
    const B = P.breath;
    const second = st.act === 'breath2';
    const ang = Math.atan2(m.lockY, m.lockX) + (second ? st.side * P.bloodlust.breathSpread : 0);
    const k = second ? 1 - st.t / P.bloodlust.breathDelay : 1 - st.t / B.windup, locked = second || st.t <= B.lock;
    ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(ang);
    ctx.fillStyle = `rgba(255,80,20,${0.1 + 0.25 * k})`;
    ctx.fillRect(r * 0.7, -B.width / 2, B.length + r * 0.3, B.width);
    ctx.fillStyle = `rgba(255,200,90,${0.15 + 0.2 * k})`;
    ctx.fillRect(r * 0.7, -B.width / 2, (B.length + r * 0.3) * k, B.width);
    // heat chevrons racing down the lane
    const L0 = r * 0.7, L = B.length + r * 0.3;
    ctx.strokeStyle = `rgba(255,${170 + 80 * k},90,${0.25 + 0.5 * k})`; ctx.lineWidth = 0.09; ctx.lineJoin = 'round';
    for (let c = (now * (6 + 10 * k)) % 1.6; c < L; c += 1.6) {
      ctx.beginPath(); ctx.moveTo(L0 + c - 0.5, -B.width * 0.32); ctx.lineTo(L0 + c, 0); ctx.lineTo(L0 + c - 0.5, B.width * 0.32); ctx.stroke();
    }
    // burning edges; they flicker white once the aim is locked
    ctx.strokeStyle = locked ? `rgba(255,${200 + 55 * Math.sin(now * 40)},${160 + 90 * Math.sin(now * 40)},0.95)` : `rgba(255,120,40,${0.5 + 0.3 * k})`;
    ctx.lineWidth = locked ? 0.12 : 0.08;
    ctx.beginPath(); ctx.moveTo(L0, -B.width / 2); ctx.lineTo(L0 + L, -B.width / 2); ctx.moveTo(L0, B.width / 2); ctx.lineTo(L0 + L, B.width / 2); ctx.stroke();
    ctx.restore();
  }
  // Infernal Claw wind-up
  if (st.act === 'claw') {
    const C = P.claw, ang = Math.atan2(m.lockY, m.lockX);
    const k = 1 - st.t / (st.step ? C.second : C.windup);
    const cg = ctx.createRadialGradient(m.x, m.y, r * 0.6, m.x, m.y, r + C.reach);
    cg.addColorStop(0, 'rgba(255,90,20,0)'); cg.addColorStop(0.7, `rgba(255,90,20,${0.15 + 0.3 * k})`); cg.addColorStop(1, `rgba(255,200,90,${0.25 + 0.45 * k})`);
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, r + C.reach, ang - C.halfAngle, ang + C.halfAngle); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,220,150,${0.3 + 0.6 * k})`; ctx.lineWidth = 0.07;
    for (const o of [-0.25, 0, 0.25]) { ctx.beginPath(); ctx.arc(m.x, m.y, r + C.reach * (0.55 + o * 0.6), ang - C.halfAngle * k, ang + C.halfAngle * k); ctx.stroke(); }
  }
  // Eruption: marks where the pillars will rise
  if (st.act === 'erupt') {
    const E = P.eruption, k = 1 - st.t / E.windup, glow = Math.abs(Math.sin(now * 14));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    st.fires.forEach((f, i) => { if (Math.hypot(f.x - m.x, f.y - m.y) < 16) fissure(ctx, m.x, m.y, f.x, f.y, Math.min(1, k * 1.6), i * 7.3 + f.x, glow); });
    for (let i = 0; i < E.ringCount; i++) { const a = st.eruptA + (i / E.ringCount) * Math.PI * 2; fissure(ctx, m.x, m.y, m.x + Math.cos(a) * E.ring, m.y + Math.sin(a) * E.ring, Math.min(1, k * 2), i * 3.1, glow); }
    ctx.strokeStyle = `rgba(255,${120 + 120 * k},60,${0.4 + 0.5 * Math.abs(Math.sin(now * 18))})`; ctx.lineWidth = 0.06;
    ctx.setLineDash([0.25, 0.2]);
    ctx.beginPath(); ctx.arc(m.x, m.y, E.ring, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
  }
  // Inferno: a ring of fire at its feet
  if (m.enraged) {
    const A = r + P.bloodlust.aura;
    const g = ctx.createRadialGradient(m.x, m.y, r * 0.8, m.x, m.y, A);
    g.addColorStop(0, 'rgba(255,90,10,0.35)'); g.addColorStop(0.8, 'rgba(255,60,0,0.18)'); g.addColorStop(1, 'rgba(255,40,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, A, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(255,150,40,${0.45 + 0.25 * Math.sin(now * 8)})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(m.x, m.y, A, 0, 7); ctx.stroke();
  }
}

/** The Tyrant itself. */
export function drawPyre(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.pyre;
  if (m.hidden) return;
  const now = performance.now() / 1000, P = PYRE;
  let r = m.def.radius, alpha = 1;
  if (st?.act === 'sink') { const k = st.t / P.rain.sink; r *= 0.55 + 0.45 * k; alpha = 0.3 + 0.7 * k; }
  const hot = m.enraged;
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.05 + (st?.act === 'sink' ? (1 - st.t / P.rain.sink) * 0.6 : 0);
  const fx = m.faceX, fy = m.faceY;
  const raise = !st ? 0
    : st.act === 'claw' ? 1 - st.t / (st.step ? P.claw.second : P.claw.windup)
    : st.act === 'erupt' ? 1 - st.t / P.eruption.windup
    : st.act === 'breath' ? 0.4 : 0;
  const pulse = 0.5 + 0.5 * Math.sin(now * (hot ? 9 : 4));
  ctx.save();
  ctx.globalAlpha = alpha;
  // heat glow on the ground
  const hg = ctx.createRadialGradient(x, y + r * 0.5, r * 0.3, x, y + r * 0.5, r * 2.6);
  hg.addColorStop(0, `rgba(255,${hot ? 90 : 120},20,${hot ? 0.5 : 0.32})`); hg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(x, y + r * 0.5, r * 2.6, r * 1.6, 0, 0, 7); ctx.fill();

  // hellfire mantle: a flickering corona of flame behind the silhouette
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.36, fl = 0.75 + 0.25 * Math.sin(now * 11 + i * 2.3);
    const fx0 = x + Math.cos(a) * r * 0.75, fy0 = y + Math.sin(a) * r * 0.55 - r * 0.2, hgt = r * (0.8 + 0.5 * fl) * (hot ? 1.5 : 1);
    const g = ctx.createLinearGradient(fx0, fy0, fx0, fy0 - hgt);
    g.addColorStop(0, `rgba(255,${hot ? 170 : 120},40,${0.5 * fl})`); g.addColorStop(1, 'rgba(255,30,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(fx0 - r * 0.22, fy0 + r * 0.1);
    ctx.quadraticCurveTo(fx0 + Math.sin(now * 7 + i) * r * 0.2, fy0 - hgt * 1.2, fx0 + r * 0.22, fy0 + r * 0.1); ctx.fill();
  }
  ctx.restore();

  // wings: torn membranes with glowing veins
  const flap = Math.sin(now * 2.6) * 0.18 + raise * 0.25;
  for (const s of [-1, 1]) {
    const sx = x + s * r * 0.45, sy = y - r * 0.35;
    const tipX = x + s * r * 2.35, tipY = y - r * 1.55 - flap * r;
    const fingers = [[x + s * r * 2.2, y - r * 0.2], [x + s * r * 1.7, y + r * 0.25], [x + s * r * 1.15, y + r * 0.35]];
    ctx.fillStyle = hot ? 'rgba(70,14,6,0.95)' : 'rgba(42,12,8,0.95)';
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tipX, tipY);
    let px = tipX, py = tipY;
    for (const [fx2, fy2] of fingers) { ctx.quadraticCurveTo((px + fx2) / 2 - s * r * 0.12, (py + fy2) / 2 - r * 0.05, fx2, fy2); px = fx2; py = fy2; }
    ctx.quadraticCurveTo(x + s * r * 0.8, y + r * 0.1, x + s * r * 0.5, y + r * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,${hot ? 120 : 90},30,${0.45 + 0.3 * pulse})`; ctx.lineWidth = 0.05;
    for (const [fx2, fy2] of [[tipX, tipY], ...fingers]) { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(fx2, fy2); ctx.stroke(); }
    // wing claw
    ctx.fillStyle = '#d8c8b0'; ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(tipX + s * 0.22, tipY - 0.25); ctx.lineTo(tipX + s * 0.05, tipY + 0.05); ctx.fill();
  }

  // body: cracked basalt
  const bg = ctx.createRadialGradient(x - r * 0.2, y - r * 0.3, r * 0.1, x, y, r);
  bg.addColorStop(0, m.flash > 0 ? '#fff' : hot ? '#5a2410' : '#3e1c12');
  bg.addColorStop(1, m.flash > 0 ? '#ffd0b0' : hot ? '#2a0c04' : '#170804');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.95, r * 1.0, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.06; ctx.stroke();
  // glowing lava cracks
  ctx.save();
  ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 10;
  ctx.strokeStyle = hot ? `rgba(255,${190 + 50 * pulse},80,0.95)` : `rgba(255,${100 + 60 * pulse},30,0.85)`;
  ctx.lineWidth = 0.07; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const c of CRACKS) {
    ctx.beginPath();
    c.forEach(([cx, cy], i) => { const px = x + cx * r, py = y + cy * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.stroke();
  }
  // magma pulses running along the cracks toward the heart
  ctx.strokeStyle = '#fff4c0'; ctx.lineWidth = 0.05; ctx.setLineDash([0.18, 0.5]); ctx.lineDashOffset = now * (hot ? 2.4 : 1.2);
  for (const c of CRACKS) {
    ctx.beginPath();
    c.forEach(([cx, cy], i) => { const px = x + cx * r, py = y + cy * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // molten core in the chest
  const beat = Math.max(0, Math.sin(now * (hot ? 9 : 5.5))) ** 6 + 0.6 * Math.max(0, Math.sin(now * (hot ? 9 : 5.5) - 0.9)) ** 6; // lub-dub
  const cg = ctx.createRadialGradient(x, y + r * 0.05, 0.02, x, y + r * 0.05, r * (0.34 + 0.12 * beat));
  cg.addColorStop(0, '#fffbe0'); cg.addColorStop(0.35, hot ? '#ffd23c' : '#ffb02e'); cg.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x, y + r * 0.05, r * (0.3 + 0.05 * pulse + 0.12 * beat), 0, 7); ctx.fill();
  ctx.restore();

  // spiked rock pauldrons
  for (const s of [-1, 1]) {
    const px = x + s * r * 0.78, py = y - r * 0.45;
    ctx.fillStyle = '#2a120a'; ctx.beginPath(); ctx.arc(px, py, r * 0.32, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,90,20,0.5)'; ctx.lineWidth = 0.04; ctx.stroke();
    ctx.fillStyle = '#d9c9b2';
    for (const k of [-0.6, 0, 0.6]) {
      const a = -Math.PI / 2 + s * 0.5 + k;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a - 0.25) * r * 0.28, py + Math.sin(a - 0.25) * r * 0.28);
      ctx.lineTo(px + Math.cos(a) * r * 0.6, py + Math.sin(a) * r * 0.6);
      ctx.lineTo(px + Math.cos(a + 0.25) * r * 0.28, py + Math.sin(a + 0.25) * r * 0.28);
      ctx.fill();
    }
  }

  // arms reaching toward where it faces; raised during wind-ups
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const sx = x + s * r * 0.75, sy = y - r * 0.3;
    const reach = r * (0.95 + 0.25 * raise);
    const hx = sx + fx * reach - fy * s * r * 0.35, hy = sy + fy * reach + fx * s * r * 0.35 - raise * r * 0.7;
    ctx.strokeStyle = '#2a120a'; ctx.lineWidth = r * 0.32;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + hx) / 2 + s * r * 0.2, (sy + hy) / 2 + r * 0.2, hx, hy); ctx.stroke();
    ctx.strokeStyle = `rgba(255,100,30,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + hx) / 2 + s * r * 0.2, (sy + hy) / 2 + r * 0.2, hx, hy); ctx.stroke();
    // burning talons
    ctx.save(); ctx.shadowColor = '#ff7a1a'; ctx.shadowBlur = raise > 0 ? 14 : 6;
    ctx.strokeStyle = raise > 0.5 ? '#fff0c0' : '#ffb060'; ctx.lineWidth = 0.07;
    const ha = Math.atan2(fy, fx);
    for (const k of [-0.45, 0, 0.45]) {
      const a = ha + k;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo(hx + Math.cos(a) * 0.3, hy + Math.sin(a) * 0.3 - 0.05, hx + Math.cos(a + 0.4 * s) * 0.42, hy + Math.sin(a + 0.4 * s) * 0.42); ctx.stroke();
    }
    ctx.restore();
  }

  // head: horned skull with a burning maw
  const hx = x + fx * r * 0.12, hy = y - r * 0.78 + fy * r * 0.08;
  ctx.fillStyle = m.flash > 0 ? '#fff' : '#2c120a';
  ctx.beginPath(); ctx.ellipse(hx, hy, r * 0.42, r * 0.38, 0, 0, 7); ctx.fill();
  // horns
  for (const s of [-1, 1]) {
    const bx = hx + s * r * 0.3, by = hy - r * 0.18;
    const hg2 = ctx.createLinearGradient(bx, by, bx + s * r * 0.9, by - r * 1.0);
    hg2.addColorStop(0, '#e8dcc8'); hg2.addColorStop(0.7, '#6a4a3a'); hg2.addColorStop(1, hot ? '#ff8a3a' : '#1a0a06');
    ctx.fillStyle = hg2;
    ctx.beginPath();
    ctx.moveTo(bx - s * r * 0.1, by + r * 0.05);
    ctx.quadraticCurveTo(bx + s * r * 0.95, by - r * 0.1, bx + s * r * 0.85, by - r * 1.05);
    ctx.quadraticCurveTo(bx + s * r * 0.6, by - r * 0.3, bx + s * r * 0.08, by - r * 0.12);
    ctx.closePath(); ctx.fill();
  }
  // flame crown flickering between the horns
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const ox = hx + (i - 2) * r * 0.13, hgt = r * (0.35 + 0.25 * Math.abs(Math.sin(now * 7 + i * 1.7))) * (hot ? 1.5 : 1);
    const fg = ctx.createLinearGradient(ox, hy - r * 0.3, ox, hy - r * 0.3 - hgt);
    fg.addColorStop(0, 'rgba(255,200,80,0.9)'); fg.addColorStop(1, 'rgba(255,40,0,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(ox - r * 0.08, hy - r * 0.28); ctx.quadraticCurveTo(ox + Math.sin(now * 9 + i) * 0.08, hy - r * 0.3 - hgt * 1.3, ox + r * 0.08, hy - r * 0.28); ctx.fill();
  }
  ctx.restore();
  // eyes: slanted burning slits
  ctx.save();
  ctx.shadowColor = hot ? '#ffef9a' : '#ff8a2a'; ctx.shadowBlur = 16;
  ctx.globalCompositeOperation = 'lighter';
  for (const s of [-1, 1]) { // glare streaks off the eyes
    const ex = hx + s * r * 0.17 + fx * r * 0.08, ey = hy - r * 0.02 + fy * r * 0.05;
    const gl = ctx.createLinearGradient(ex, ey, ex + s * r * 0.75, ey - r * 0.2);
    gl.addColorStop(0, hot ? 'rgba(255,250,210,0.9)' : 'rgba(255,190,60,0.8)'); gl.addColorStop(1, 'rgba(255,60,0,0)');
    ctx.strokeStyle = gl; ctx.lineWidth = r * 0.06;
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex + s * r * 0.75, ey - r * 0.2); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = hot ? '#fffbe0' : '#ffd23c';
  for (const s of [-1, 1]) {
    const ex = hx + s * r * 0.17 + fx * r * 0.08, ey = hy - r * 0.02 + fy * r * 0.05;
    ctx.beginPath(); ctx.moveTo(ex - s * r * 0.11, ey - r * 0.05); ctx.lineTo(ex + s * r * 0.1, ey + r * 0.02); ctx.lineTo(ex - s * r * 0.06, ey + r * 0.06); ctx.closePath(); ctx.fill();
  }
  // maw: opens wide before Hellfire Breath
  const open = st && (st.act === 'breath' || st.act === 'breath2') ? 0.5 + 0.5 * raise + 0.3 : 0.25;
  const mg = ctx.createRadialGradient(hx + fx * r * 0.1, hy + r * 0.2, 0.01, hx + fx * r * 0.1, hy + r * 0.2, r * 0.18);
  mg.addColorStop(0, '#fffbe0'); mg.addColorStop(0.5, '#ff8a2a'); mg.addColorStop(1, '#6a1000');
  ctx.fillStyle = mg;
  ctx.beginPath(); ctx.ellipse(hx + fx * r * 0.1, hy + r * 0.2, r * 0.17, r * 0.12 * (0.6 + open), 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.restore();
}

/** Things in the air above everyone: flame jets, pillars, lobbed orbs, falling meteors. */
export function drawPyreAir(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.pyre;
  if (!st) return;
  const now = performance.now() / 1000, P = PYRE, r = m.def.radius;
  ctx.save();
  // Hellfire Breath jets
  for (const j of st.jets) {
    const k = j.t / P.breath.jet, B = P.breath;
    ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(j.ang);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(r * 0.6, 0, r + B.length, 0);
    g.addColorStop(0, `rgba(255,250,220,${0.95 * k})`); g.addColorStop(0.3, `rgba(255,180,60,${0.85 * k})`); g.addColorStop(1, `rgba(255,50,0,${0.25 * k})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(r * 0.6, -0.35);
    for (let d = 0; d <= 1.0001; d += 0.1) ctx.lineTo(r * 0.6 + (B.length + r * 0.4) * d, -(0.35 + (B.width / 2 - 0.35) * Math.min(1, d * 2.5)) + Math.sin(now * 40 + d * 9) * 0.12);
    for (let d = 1; d >= -0.0001; d -= 0.1) ctx.lineTo(r * 0.6 + (B.length + r * 0.4) * d, (0.35 + (B.width / 2 - 0.35) * Math.min(1, d * 2.5)) + Math.cos(now * 37 + d * 8) * 0.12);
    ctx.closePath(); ctx.fill();
    for (let i = 0; i < 10; i++) {
      const d = r + Math.random() * B.length, s = rand(-B.width / 2, B.width / 2) * 0.8;
      ctx.fillStyle = `rgba(255,${150 + Math.random() * 100},60,${0.5 * k})`;
      ctx.beginPath(); ctx.arc(d, s, rand(0.2, 0.5), 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  // Eruption pillars
  for (const q of st.pillars) {
    const k = q.t / P.eruption.pillar, h = q.r * 3.2 * (0.6 + 0.4 * Math.sin((1 - k) * Math.PI));
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(q.x, q.y, q.x, q.y - h);
    g.addColorStop(0, `rgba(255,240,180,${0.9 * k})`); g.addColorStop(0.4, `rgba(255,140,40,${0.75 * k})`); g.addColorStop(1, 'rgba(255,40,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(q.x - q.r * 0.8, q.y);
    ctx.quadraticCurveTo(q.x - q.r * 0.5 + Math.sin(now * 20 + q.x) * 0.15, q.y - h * 0.6, q.x, q.y - h);
    ctx.quadraticCurveTo(q.x + q.r * 0.5 + Math.cos(now * 18 + q.y) * 0.15, q.y - h * 0.6, q.x + q.r * 0.8, q.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(255,200,90,${0.5 * k})`;
    ctx.beginPath(); ctx.ellipse(q.x, q.y, q.r, q.r * 0.5, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  // Brimstone Orbs: arcing fireballs with a shadow under them
  for (const o of st.orbs) {
    const k = o.t / o.T, x = o.x0 + (o.x1 - o.x0) * k, gy = o.y0 + (o.y1 - o.y0) * k, y = gy - Math.sin(k * Math.PI) * 3;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, gy, 0.3, 0.15, 0, 0, 7); ctx.fill();
    drawFireball(ctx, x, y, 0.32, Math.atan2(y - (gy - Math.sin((k - 0.05) * Math.PI) * 3), x - (x - (o.x1 - o.x0) * 0.05)), now);
  }
  // falling meteors (in the last 0.7 s of their warning)
  for (const q of st.meteors) {
    if (!q.active || q.t > 0.7) continue;
    const k = q.t / 0.7; // 1 = high up, 0 = impact
    const ox = q.x + 6 * k, oy = q.y - 11 * k;
    const size = q.final ? 1.1 : 0.25 + q.r * 0.22;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const tg = ctx.createLinearGradient(ox, oy, ox + 3 * size, oy - 5.5 * size);
    tg.addColorStop(0, 'rgba(255,200,90,0.8)'); tg.addColorStop(1, 'rgba(255,40,0,0)');
    ctx.strokeStyle = tg; ctx.lineWidth = size * 1.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + 3 * size, oy - 5.5 * size); ctx.stroke();
    ctx.restore();
    drawFireball(ctx, ox, oy, size, Math.atan2(11, -6), now, q.final);
  }
  ctx.restore();
}

function drawFireball(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, _dir: number, now: number, dark = false) {
  ctx.save();
  ctx.shadowColor = '#ff7a1a'; ctx.shadowBlur = 16;
  const g = ctx.createRadialGradient(x - s * 0.2, y - s * 0.2, s * 0.05, x, y, s);
  if (dark) { g.addColorStop(0, '#ffd23c'); g.addColorStop(0.45, '#7a1a08'); g.addColorStop(1, '#1a0603'); }
  else { g.addColorStop(0, '#fffbe0'); g.addColorStop(0.4, '#ffb02e'); g.addColorStop(1, '#c4300a'); }
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, s * (1 + 0.06 * Math.sin(now * 30)), 0, 7); ctx.fill();
  if (dark) { // horns on the Tyrant's own meteor
    ctx.fillStyle = '#e8dcc8';
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + sd * s * 0.35, y - s * 0.6); ctx.quadraticCurveTo(x + sd * s * 1.0, y - s * 0.9, x + sd * s * 0.8, y - s * 1.5); ctx.lineTo(x + sd * s * 0.15, y - s * 0.75); ctx.fill(); }
    ctx.fillStyle = '#ffef9a';
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(x + sd * s * 0.25, y - s * 0.1, s * 0.1, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}
