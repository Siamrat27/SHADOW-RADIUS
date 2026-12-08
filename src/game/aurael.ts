// Stage 8 boss — Aurael, the end of chapter 1. One HP bar on screen, two forms underneath.
//   Form 1 "the Last Seraph" (light): keeps its distance and circles you.
//     Radiant Bolt (basic): a fan of light orbs.
//     Judgment Lances: lances of light fall one after another on you (some where you're heading).
//     Halo Rings: rings of light expand from it; run through the gaps.
//     Feather Volley: feathers stick in the ground, then each bursts into a + of light.
//     Cross of Heaven: beams turn around it while it holds still.
//     Absolution: the field around it goes white — stand in the shade of a falling feather.
//     Bloodlust "Choir of Heaven": two mirror images orbit it and cast with it; more of everything.
//   At 0 HP it fakes its death ("SERAPH SLAIN"), its halo cracks, it falls, and it rises at full HP as
//   Form 2 "the Fallen" (dark): vision is dimmed and it hunts you.
//     Fallen Talon (basic, close): two swipes.
//     Fallen Dive: leaps out of sight, its shadow hunts you, it crashes down (dark fire stays).
//     Inverted Judgment: tears race along the ground toward you; spikes erupt along them.
//     Broken Halo: shards of its halo fly out and come back.
//     Black Feather Storm: feathers spiral out both ways.
//     Mark of Sin: a sigil on you drops where you stand and bursts.
//     Bloodlust "Paradise Lost": once, it rises (can't be hurt) while the dark closes in around it and light and
//       dark rain down; then it is stunned, and from then on every dark skill is followed by a light one.
import { audio } from '../audio';
import { AURAEL, MAP_SIZE, MONSTERS } from './config';
import { bossAtk } from './boss';
import { PAL, fxDecal, fxExplode, fxFlash, fxGather, fxIntro, fxLight, fxPunch, fxRing, fxSlash, fxV } from './bossfx';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';
import { markSeenKey } from './seen';

type Act = '' | 'recover' | 'cast' | 'rings' | 'feathers' | 'cross' | 'absolution' | 'fall'
  | 'talon' | 'rise' | 'hunt' | 'storm' | 'judgment' | 'halo' | 'paradise' | 'stun';
type Light = 'lances' | 'rings' | 'feathers';

interface Lance { x: number; y: number; t: number; warn: number; delay: number; aim: 'on' | 'lead' | 'near'; active: boolean; nx?: number; ny?: number }
interface Ring { x: number; y: number; r: number; gaps: number[]; hit: boolean }
interface Feather { x: number; y: number; tx: number; ty: number; vx: number; vy: number; stuck: boolean; fuse: number; hit: boolean; diag: boolean; boom: number }
interface Pit { x: number; y: number; r: number; t: number; life: number }
interface Tear { x: number; y: number; ang: number; left: number; acc: number }
interface Spike { x: number; y: number; t: number; boom: number }
interface Shard { x: number; y: number; vx: number; vy: number; back: boolean; hit: boolean; t: number; spin: number }
interface Shade { x: number; y: number; drop: number }

export interface AuraelState {
  phase: 1 | 2;
  act: Act; t: number; step: number; side: number;
  cd: Record<string, number>;
  boltCd: number;
  lances: Lance[]; rings: Ring[]; feathers: Feather[];
  /** Rings still to send, and time to the next. */
  ringLeft: number; ringCd: number;
  cross: { ang: number; dir: number; arms: number; spin: number; hitT: number } | null;
  shades: Shade[];
  /** Absolution: time it has been charging (drives the whiteout). */
  absK: number;
  pits: Pit[]; burnT: number;
  tears: Tear[]; spikes: Spike[]; shards: Shard[];
  dives: number; shX: number; shY: number;
  stormAng: number; stormCd: number;
  /** Mark of Sin: time left on you; then the sigil on the ground. */
  sinT: number; sin: { x: number; y: number; t: number } | null;
  para: { t: number; R: number; lanceCd: number; spikeCd: number; tick: number } | null;
  paraDone: boolean;
  /** Light skill to throw right after the current dark one (after Paradise Lost). */
  next: Light | null;
  /** Fake death → fall → rise: time since it started. */
  fallT: number;
  /** Player position (for drawing things stuck to the player). */
  px: number; py: number;
  /** Smoothed player velocity (lances that land ahead of you). */
  pvx: number; pvy: number; plx: number; ply: number;
  /** Choir mirror images: angle around it. */
  choirA: number;
  /** Halo Rings: the last ring's gaps (the next ones drift from them). */
  ringGaps: number[] | null;
  /** Heaven's Grasp: time you've been too far, cooldown, and the hands (rising, then dragging). */
  farT: number; graspCd: number;
  grasp: { t: number; x: number; y: number; pull: boolean; pullT: number } | null;
}

const A = AURAEL;
const dmgOf = (atk: number, mult: number) => Math.max(1, Math.round(atk * mult));
const GOLD = '#ffd96a', PALE = '#fff4d6', CRIMSON = '#ff2a4a', DUSK = '#b03aff';

export function auraelOpeners(m: Monster) {
  m.aurael = {
    phase: 1, act: '', t: 0, step: 0, side: Math.random() < 0.5 ? 1 : -1,
    cd: { lances: A.lances.first, rings: A.rings.first, feathers: A.feathers.first, cross: A.cross.first, absolution: A.absolution.first },
    boltCd: 1.5, lances: [], rings: [], feathers: [], ringLeft: 0, ringCd: 0, cross: null, shades: [], absK: 0,
    pits: [], burnT: 0, tears: [], spikes: [], shards: [], dives: 0, shX: 0, shY: 0, stormAng: 0, stormCd: 0,
    sinT: 0, sin: null, para: null, paraDone: false, next: null, fallT: 0, px: 0, py: 0, pvx: 0, pvy: 0, plx: NaN, ply: NaN, choirA: Math.random() * 7,
    ringGaps: null, farT: 0, graspCd: 0, grasp: null,
  };
  m.def = { ...MONSTERS.aurael };
}

/** Choir of Heaven mirror images (form 1 Bloodlust). */
function mirrors(m: Monster): { x: number; y: number }[] {
  const st = m.aurael;
  if (!st || st.phase !== 1 || !m.enraged || st.act === 'fall') return [];
  return [0, 1].map((i) => {
    const a = st.choirA + i * Math.PI;
    return { x: clamp(m.x + Math.cos(a) * A.choir.dist, 1, MAP_SIZE - 1), y: clamp(m.y + Math.sin(a) * A.choir.dist * 0.8, 1, MAP_SIZE - 1) };
  });
}

/** Called instead of dying when form 1 runs out of HP: the fake death, the fall and form 2. */
export function startFall(w: World, m: Monster): boolean {
  const st = m.aurael;
  if (!st || st.phase !== 1 || st.act === 'fall') return false;
  m.hp = 1; m.state = 'nova'; m.enraged = false; audio.intense = false;
  st.act = 'fall'; st.fallT = 0; st.cross = null; st.shades = []; st.absK = 0;
  st.lances = []; st.rings = []; st.feathers = []; st.ringLeft = 0; st.grasp = null; st.farT = 0;
  for (const a of w.acids) w.burst(a.x, a.y, a.color, 3);
  w.acids.length = 0;
  w.banner = { text: 'SERAPH SLAIN', sub: '', color: '#ffd27a', life: 2.4 };
  fxFlash(w.fx, '#fff6d0', 0.7);
  fxRing(w.fx, m.x, m.y, 12, GOLD, 1, 0.35);
  fxExplode(w.fx, m.x, m.y, 2.2, 'holy', { smoke: 0, debris: 0, sparks: 50, up: 0.6 });
  fxLight(w.fx, m.x, m.y, 14, GOLD, 1.4, 0.7);
  fxPunch(w.fx, 0.8);
  w.shake = 0.6;
  audio.sfx('bossdown');
  audio.music(null);
  return true;
}

export function updateAurael(w: World, m: Monster, dt: number) {
  if (!m.aurael) auraelOpeners(m);
  const st = m.aurael!, p = w.p, def = m.def;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  st.px = p.x; st.py = p.y;
  m.wobble += dt * 2; m.atkCd -= dt; st.burnT -= dt; st.boltCd -= dt;
  const cdMult = st.phase === 2 && st.paraDone ? 1 / A.combo.cdMult : 1;
  for (const k in st.cd) st.cd[k] -= dt * cdMult;
  if (dt > 0 && Number.isFinite(st.plx)) {
    const k = Math.min(1, dt * 6);
    st.pvx += ((p.x - st.plx) / dt - st.pvx) * k; st.pvy += ((p.y - st.ply) / dt - st.pvy) * k;
    const s = Math.hypot(st.pvx, st.pvy);
    if (s > 7) { st.pvx *= 7 / s; st.pvy *= 7 / s; }
  }
  st.plx = p.x; st.ply = p.y;
  st.choirA += dt * A.choir.spin;

  // ---- things already in the world (both forms)
  updateLances(w, m, dt, atk);
  updateRings(w, m, dt, atk);
  updateFeathers(w, m, dt, atk);
  updateDark(w, m, dt, atk);
  updateGrasp(w, m, dt, atk, dist);

  // form 2 is dim (Paradise Lost dims further while the dark closes)
  if (st.phase === 2) w.lightCap = Math.min(w.lightCap, m.enraged ? A.lightBloodlust : A.light);
  else if (st.act === 'fall' && st.fallT > A.fall.slain) w.lightCap = Math.min(w.lightCap, p.vision - (p.vision - A.light) * Math.min(1, (st.fallT - A.fall.slain) / A.fall.crack));

  // ambient: motes of light (form 1) / black feathers drifting off it (form 2)
  if (!m.hidden && st.act !== 'fall') {
    const r = def.radius;
    if (st.phase === 1 && Math.random() < dt * 3) fxV(w.fx, 'shard', m.x + rand(-r * 2.5, r * 2.5), m.y - rand(r, r * 2.5), { vx: rand(-0.4, 0.4), vy: rand(0.3, 0.9), life: rand(1.6, 2.4), size: rand(0.14, 0.22), drag: 0.5, pal: ['#fffaf0', '#ffe9a0', '#ffd96a'] });
    if (st.phase === 1 && Math.random() < dt * 24) fxV(w.fx, 'ember', m.x + rand(-r * 1.6, r * 1.6), m.y + rand(-r, r * 0.6), { vx: rand(-0.3, 0.3), vy: -rand(0.6, 1.6), life: rand(0.8, 1.4), size: rand(0.03, 0.06), drag: 0.3, pal: PAL.holy });
    if (st.phase === 2 && Math.random() < dt * 6) fxV(w.fx, 'shard', m.x + rand(-r * 1.5, r * 1.5), m.y + rand(-r, r * 0.5), { vx: rand(-0.6, 0.6), vy: rand(-0.2, 0.8), life: rand(1, 1.6), size: rand(0.12, 0.2), drag: 0.6, pal: ['#3a1020', '#2a0a18', '#120408'] });
    if (st.phase === 2 && Math.random() < dt * 8) fxV(w.fx, 'ember', m.x + rand(-r, r), m.y + rand(-r, r * 0.4), { vx: rand(-0.4, 0.4), vy: -rand(1, 2), life: rand(0.6, 1), size: rand(0.03, 0.05), drag: 0.4, pal: PAL.blood });
  }

  if (st.act === 'fall') { updateFall(w, m, dt); return; }
  if (m.nm?.act === 'scales') { m.faceX = nx; m.faceY = ny; return; } // Nightmare: holds still while it judges
  if (st.phase === 1) updateForm1(w, m, dt, atk, dist, nx, ny);
  else updateForm2(w, m, dt, atk, dist, nx, ny);
}

// ======================================================================= form 1
function updateForm1(w: World, m: Monster, dt: number, atk: number, dist: number, nx: number, ny: number) {
  const st = m.aurael!, def = m.def, p = w.p, hot = m.enraged;
  switch (st.act) {
    case '': {
      m.faceX = nx; m.faceY = ny;
      // Halo Rings are their own dodge: nothing else is cast while they're still coming at you
      const ringsBusy = st.ringLeft > 0 || st.rings.some((g) => !g.hit && g.r < Math.hypot(p.x - g.x, p.y - g.y) + 1);
      if (ringsBusy) { st.boltCd = Math.max(st.boltCd, 0.6); }
      else if (st.cd.absolution <= 0) { startAbsolution(w, m); break; }
      if (!ringsBusy && st.cd.cross <= 0 && dist < 11) {
        st.act = 'cross'; st.t = A.cross.windup;
        st.cross = { ang: Math.atan2(ny, nx) + Math.PI / (hot ? A.cross.armsBloodlust : A.cross.arms), dir: Math.random() < 0.5 ? 1 : -1, arms: hot ? A.cross.armsBloodlust : A.cross.arms, spin: hot ? A.cross.spinBloodlust : A.cross.spin, hitT: 0 };
        w.banner = { text: 'CROSS OF HEAVEN', sub: '', color: GOLD, life: 1.6 };
        audio.sfx('warning', 0.3);
        break;
      }
      if (!ringsBusy && st.cd.rings <= 0) { st.act = 'rings'; st.t = A.rings.windup; audio.sfx('warning', 0.3); break; }
      if (!ringsBusy && st.cd.feathers <= 0 && dist < 14) { st.act = 'feathers'; st.t = A.feathers.windup; m.lockX = nx; m.lockY = ny; break; }
      if (!ringsBusy && st.cd.lances <= 0) { castLances(w, m, hot ? A.lances.countBloodlust : A.lances.count); st.cd.lances = A.lances.cooldown; st.act = 'cast'; st.t = 0.35; break; }
      // drift: keep a distance, circling
      const sp = def.speed * (hot ? 1.2 : 1);
      let vx = -ny * st.side, vy = nx * st.side;
      if (dist < A.keepMin) { vx -= nx * 1.4; vy -= ny * 1.4; }
      else if (dist > A.keepMax) { vx += nx * 1.6; vy += ny * 1.6; }
      const l = Math.hypot(vx, vy) || 1;
      m.x += (vx / l) * sp * dt; m.y += (vy / l) * sp * dt;
      if (m.x < 3 || m.x > MAP_SIZE - 3 || m.y < 3 || m.y > MAP_SIZE - 3 || Math.random() < dt * 0.15) st.side = -st.side;
      // Radiant Bolt
      if (!ringsBusy && st.boltCd <= 0 && dist < A.bolt.range) {
        st.boltCd = A.bolt.every * (hot ? 0.8 : 1);
        const from = [{ x: m.x, y: m.y - def.radius * 0.6 }, ...mirrors(m)];
        for (const f of from) {
          const ba = Math.atan2(p.y - f.y, p.x - f.x), n = A.bolt.count;
          for (let i = 0; i < n; i++) {
            const a = ba + (i - (n - 1) / 2) * A.bolt.spread;
            w.acids.push({ x: f.x, y: f.y, vx: Math.cos(a) * A.bolt.speed, vy: Math.sin(a) * A.bolt.speed, dist: 0, maxDist: A.bolt.range, dmg: dmgOf(atk, A.bolt.mult), radius: A.bolt.radius, color: '#ffe9a0' });
          }
          fxGather(w.fx, f.x, f.y, 1, 'holy', 3);
        }
        audio.sfx('spit', 0.15);
      }
      break;
    }
    case 'cast': case 'recover': {
      if ((st.t -= dt) <= 0) st.act = '';
      break;
    }
    case 'rings': {
      st.t -= dt;
      fxGather(w.fx, m.x, m.y - def.radius * 0.9, 2.5, 'holy', 3);
      if (st.t > 0) break;
      st.ringLeft = hot ? A.rings.countBloodlust : A.rings.count; st.ringCd = 0; st.ringGaps = null;
      st.cd.rings = A.rings.cooldown;
      st.act = 'recover'; st.t = 0.6;
      break;
    }
    case 'feathers': {
      st.t -= dt;
      m.lockX = nx; m.lockY = ny; m.faceX = nx; m.faceY = ny;
      if (st.t > 0) break;
      throwFeathers(w, m, m.x, m.y, Math.atan2(ny, nx), hot ? A.feathers.countBloodlust : A.feathers.count, A.feathers.spread, false, hot ? A.feathers.scatterBloodlust : A.feathers.scatter);
      for (const mr of mirrors(m)) throwFeathers(w, m, mr.x, mr.y, Math.atan2(p.y - mr.y, p.x - mr.x), A.feathers.mirror, 0.7, true);
      st.cd.feathers = A.feathers.cooldown;
      st.act = 'recover'; st.t = 0.5;
      break;
    }
    case 'cross': {
      const c = st.cross!;
      st.t -= dt;
      if (st.t > 0) { fxGather(w.fx, m.x, m.y, 3, 'holy', 2); break; }
      if (st.t > -dt * 1.5) { fxFlash(w.fx, '#fff2c0', 0.25); fxPunch(w.fx, 0.35); audio.sfx('rail', 0.1); w.shake = Math.max(w.shake, 0.5); }
      c.ang += c.dir * c.spin * dt; c.hitT -= dt;
      const C = A.cross;
      // light along each beam
      for (let i = 0; i < c.arms; i++) if (Math.random() < dt * 30) {
        const a = c.ang + (i / c.arms) * Math.PI * 2, d = def.radius + Math.random() * C.len;
        fxV(w.fx, 'glow', m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, { vx: Math.cos(a) * 3, vy: Math.sin(a) * 3 - 0.5, life: 0.3, size: rand(0.3, 0.5), grow: -0.5, drag: 2, pal: PAL.holy });
      }
      if (Math.random() < dt * 6) fxLight(w.fx, m.x, m.y, 9, GOLD, 0.4, 0.35);
      if (c.hitT <= 0 && onBeams(p.x - m.x, p.y - m.y, c.ang, c.arms, C.len + def.radius, C.width / 2 + PR)) {
        if (w.hurtPlayer(dmgOf(atk, C.mult), m.x, m.y, false)) c.hitT = 0.6;
      }
      if (st.t <= -C.time) { st.cross = null; st.cd.cross = C.cooldown; st.act = 'recover'; st.t = 0.7; }
      break;
    }
    case 'absolution': {
      const B = A.absolution;
      st.t -= dt;
      st.absK = Math.min(1, 1 - st.t / B.charge);
      for (const s of st.shades) s.drop = Math.max(0, s.drop - dt);
      if (st.t > 0) {
        if (Math.random() < dt * 40) { const a = Math.random() * 7, rr = Math.sqrt(Math.random()) * B.r; fxV(w.fx, 'ember', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vy: -rand(1, 2.5), life: 0.8, size: 0.05, drag: 0.4, pal: PAL.holy }); }
        if (st.t < 1 && Math.random() < 0.3) w.shake = Math.max(w.shake, 0.15);
        break;
      }
      // the blast lasts a moment, so a single dash can't skip it
      if (st.t > -dt * 1.5) {
        fxFlash(w.fx, '#fffbe8', 0.85); fxPunch(w.fx, 0.8); w.shake = Math.max(w.shake, 1);
        fxRing(w.fx, m.x, m.y, B.r, GOLD, 0.7, 0.5);
        fxLight(w.fx, m.x, m.y, B.r * 1.4, PALE, 1.2, 0.8);
        audio.sfx('boom'); audio.sfx('rail', 0.1);
      }
      const inShade = st.shades.some((s) => Math.hypot(p.x - s.x, p.y - s.y) <= (hot ? B.shadeRBloodlust : B.shadeR) - PR * 0.3);
      if (!inShade && Math.hypot(p.x - m.x, p.y - m.y) <= B.r) w.hurtPlayer(dmgOf(atk, B.mult), m.x, m.y, true);
      if (st.t <= -B.blast) { st.shades = []; st.absK = 0; st.cd.absolution = B.cooldown; st.act = 'recover'; st.t = 0.9; m.state = 'chase'; }
      break;
    }
  }
}

function startAbsolution(w: World, m: Monster) {
  const st = m.aurael!, B = A.absolution, n = m.enraged ? B.shadesBloodlust : B.shades;
  st.act = 'absolution'; st.t = B.charge; st.absK = 0; st.shades = [];
  for (let tries = 0; st.shades.length < n && tries < 200; tries++) {
    const a = Math.random() * Math.PI * 2, d = rand(B.minD, B.maxD);
    const x = m.x + Math.cos(a) * d, y = m.y + Math.sin(a) * d;
    if (x < 1.5 || y < 1.5 || x > MAP_SIZE - 1.5 || y > MAP_SIZE - 1.5) continue;
    if (st.shades.some((s) => Math.hypot(s.x - x, s.y - y) < 4)) continue;
    st.shades.push({ x, y, drop: 0.9 + st.shades.length * 0.15 });
  }
  w.banner = { text: 'ABSOLUTION', sub: 'FIND THE SHADE', color: PALE, life: 2.4 };
  audio.sfx('warning'); audio.sfx('roar', 0.5);
}

/** Is (x, y), relative to the centre, on one of `arms` beams starting at angle `ang`? */
function onBeams(x: number, y: number, ang: number, arms: number, len: number, half: number) {
  for (let i = 0; i < arms; i++) {
    const a = ang + (i / arms) * Math.PI * 2, cx = Math.cos(a), cy = Math.sin(a);
    const along = x * cx + y * cy, perp = Math.abs(-x * cy + y * cx);
    if (along >= 0 && along <= len && perp <= half) return true;
  }
  return false;
}

function castLances(w: World, m: Monster, count: number) {
  const st = m.aurael!, L = A.lances;
  for (let i = 0; i < count; i++) st.lances.push({ x: 0, y: 0, t: L.warn, warn: L.warn, delay: i * L.gap, aim: Math.random() < L.leadChance && i > 0 ? 'lead' : 'on', active: false });
  for (let i = 0; i < mirrors(m).length * L.mirror; i++) st.lances.push({ x: 0, y: 0, t: L.warn, warn: L.warn, delay: 0.15 + (i % L.mirror) * L.gap * 2, aim: 'near', active: false });
  fxGather(w.fx, m.x, m.y - m.def.radius, 2, 'holy', 6);
  audio.sfx('warning', 0.25);
}

function throwFeathers(w: World, m: Monster, x: number, y: number, ang: number, n: number, spread: number, diag: boolean, scatter = 0) {
  const st = m.aurael!, F = A.feathers, p = w.p;
  for (let i = 0; i < n + scatter; i++) {
    let tx: number, ty: number;
    if (i < n) { // the fan at you
      const a = ang + (n > 1 ? (i / (n - 1) - 0.5) * spread : 0) + rand(-0.04, 0.04);
      const d = rand(F.minD, F.maxD);
      tx = x + Math.cos(a) * d; ty = y + Math.sin(a) * d;
    } else { // the rest rain all over the field around you
      const a = Math.random() * Math.PI * 2, d = F.scatterMin + Math.sqrt(Math.random()) * (F.scatterR - F.scatterMin);
      tx = p.x + Math.cos(a) * d; ty = p.y + Math.sin(a) * d;
    }
    tx = clamp(tx, 1, MAP_SIZE - 1); ty = clamp(ty, 1, MAP_SIZE - 1);
    const a = Math.atan2(ty - y, tx - x);
    st.feathers.push({ x, y, tx, ty, vx: Math.cos(a) * F.speed, vy: Math.sin(a) * F.speed, stuck: false, fuse: F.fuse + i * F.stagger, hit: false, diag: (i % 2 === 1) !== diag, boom: 0 });
  }
  audio.sfx('slash', 0.15);
}

function updateLances(w: World, m: Monster, dt: number, atk: number) {
  const st = m.aurael!, p = w.p, L = A.lances;
  st.lances = st.lances.filter((q) => {
    if (!q.active) {
      if ((q.delay -= dt) > 0) return true;
      q.active = true;
      if (q.aim === 'lead') { q.x = p.x + st.pvx * q.warn * 0.8; q.y = p.y + st.pvy * q.warn * 0.8; }
      else if (q.aim === 'near') { const a = Math.random() * 7, d = rand(0.8, 3); q.x = p.x + Math.cos(a) * d; q.y = p.y + Math.sin(a) * d; }
      else { q.x = p.x + rand(-0.25, 0.25); q.y = p.y + rand(-0.25, 0.25); }
      q.x = clamp(q.x, 1, MAP_SIZE - 1); q.y = clamp(q.y, 1, MAP_SIZE - 1);
      return true;
    }
    if ((q.t -= dt) > 0) return true;
    if (Math.hypot(p.x - q.x, p.y - q.y) <= L.r + PR) w.hurtPlayer(dmgOf(atk, L.mult), q.x, q.y, false);
    fxExplode(w.fx, q.x, q.y, L.r * 0.8, 'holy', { debris: 3, smoke: 2, sparks: 14, up: 0.6 });
    fxDecal(w.fx, q.x, q.y, L.r * 0.8, 'crack', '#ffd96a', 4);
    fxLight(w.fx, q.x, q.y, 4, GOLD, 0.5, 0.6);
    w.shake = Math.max(w.shake, 0.22);
    audio.sfx('slam', 0.08);
    return false;
  });
}

function updateRings(w: World, m: Monster, dt: number, atk: number) {
  const st = m.aurael!, p = w.p, R = A.rings;
  if (st.ringLeft > 0 && (st.ringCd -= dt) <= 0) {
    st.ringLeft--; st.ringCd = R.every;
    // the first ring opens toward you; each next one's gaps drift only a little from the last
    let gaps: number[];
    if (!st.ringGaps) {
      const g0 = Math.atan2(p.y - m.y, p.x - m.x) + rand(-R.aimJitter, R.aimJitter);
      gaps = [];
      for (let i = 0; i < R.gaps; i++) gaps.push(g0 + (i / R.gaps) * Math.PI * 2);
    } else {
      const d = rand(R.driftMin, R.drift) * (Math.random() < 0.5 ? -1 : 1);
      gaps = st.ringGaps.map((g) => g + d);
    }
    st.ringGaps = gaps;
    st.rings.push({ x: m.x, y: m.y, r: 0.5, gaps, hit: false });
    fxFlash(w.fx, '#fff2c0', 0.1);
    audio.sfx('rail', 0.12);
  }
  st.rings = st.rings.filter((g) => {
    g.r += R.speed * dt;
    if (!g.hit) {
      const d = Math.hypot(p.x - g.x, p.y - g.y);
      if (Math.abs(d - g.r) <= R.width / 2 + PR * 0.8) {
        const a = Math.atan2(p.y - g.y, p.x - g.x), half = (R.gapW / 2) / Math.max(1, g.r);
        const inGap = g.gaps.some((ga) => Math.abs(Math.atan2(Math.sin(a - ga), Math.cos(a - ga))) <= half);
        if (!inGap && w.hurtPlayer(dmgOf(atk, R.mult), g.x, g.y, false)) g.hit = true;
      }
    }
    return g.r < R.max;
  });
}

/** Heaven's Grasp: stay too far for a moment and hands rise under you, then grab and drag you back. */
function updateGrasp(w: World, m: Monster, dt: number, atk: number, dist: number) {
  const st = m.aurael!, p = w.p, G = A.grasp, g = st.grasp;
  st.graspCd -= dt;
  const can = st.act !== 'fall' && st.act !== 'paradise' && !m.hidden && p.hp > 0;
  if (!g) {
    st.farT = can && dist > G.dist ? st.farT + dt : 0;
    if (st.farT >= G.delay && st.graspCd <= 0) {
      st.grasp = { t: 0, x: p.x, y: p.y, pull: false, pullT: 0 }; st.farT = 0;
      audio.sfx('warning', 0.35);
    }
    return;
  }
  if (!can) { st.grasp = null; st.graspCd = G.cooldown; return; }
  const col = st.phase === 1 ? PAL.holy : PAL.blood;
  if (!g.pull) {
    // the hands follow you up out of the ground: come back in time and they sink again
    g.t += dt; g.x = p.x; g.y = p.y;
    if (Math.random() < dt * 30) fxV(w.fx, 'ember', p.x + rand(-0.7, 0.7), p.y + rand(-0.4, 0.4), { vy: -rand(1, 2.5), life: 0.5, size: 0.05, drag: 0.4, pal: col });
    if (dist <= G.dist - 0.5) { st.grasp = null; st.graspCd = 0.8; return; }
    if (g.t < G.warn) return;
    g.pull = true; g.pullT = 0;
    w.crushPlayer(dmgOf(atk, G.mult));
    fxExplode(w.fx, p.x, p.y, 0.9, st.phase === 1 ? 'holy' : 'blood', { debris: 6, smoke: 3, sparks: 16, up: 0.5 });
    fxDecal(w.fx, p.x, p.y, 0.9, 'crack', st.phase === 1 ? '#ffd96a' : '#ff2a4a', 5);
    w.shake = Math.max(w.shake, 0.5);
    audio.sfx('slam', 0.2);
    return;
  }
  // dragged back toward it
  g.pullT += dt;
  p.rootT = Math.max(p.rootT, 0.15); p.dashT = 0; p.kbT = 0;
  const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 1;
  if (d <= G.pullTo + 0.05 || g.pullT >= G.maxPull) { st.grasp = null; st.graspCd = G.cooldown; p.rootT = 0.1; return; }
  const step = Math.min(d - G.pullTo, G.pullSpeed * dt);
  p.x = clamp(p.x + (dx / d) * step, PR, MAP_SIZE - PR); p.y = clamp(p.y + (dy / d) * step, PR, MAP_SIZE - PR);
  g.x = p.x; g.y = p.y;
  if (Math.random() < dt * 40) fxV(w.fx, 'glow', p.x + rand(-0.3, 0.3), p.y + rand(-0.2, 0.2), { vx: -(dx / d) * 2, vy: -(dy / d) * 2, life: 0.35, size: rand(0.2, 0.35), grow: -0.5, drag: 2, pal: col });
}

/** One hand reaching up out of the ground (fingers up), `k` 0..1 how far out. */
function hand(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, tilt: number, k: number, fill: string, edge: string, grip: number) {
  if (k <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt); ctx.scale(s, s);
  ctx.beginPath(); ctx.rect(-1, -3, 2, 3); ctx.clip(); // under the ground line it's hidden
  ctx.translate(0, (1 - k) * 2.2);
  ctx.shadowColor = edge; ctx.shadowBlur = 10;
  ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 0.06; ctx.lineCap = 'round';
  // forearm and palm
  ctx.beginPath(); ctx.moveTo(-0.16, 0.2); ctx.lineTo(-0.2, -0.75); ctx.quadraticCurveTo(-0.26, -1.15, -0.1, -1.22); ctx.lineTo(0.14, -1.22); ctx.quadraticCurveTo(0.28, -1.1, 0.2, -0.75); ctx.lineTo(0.16, 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
  // fingers: open while rising, curled shut once they grip
  ctx.lineWidth = 0.09;
  for (let i = 0; i < 4; i++) {
    const fx = -0.15 + i * 0.1, len = [0.34, 0.42, 0.4, 0.3][i], c = grip * (0.9 + i * 0.05);
    ctx.beginPath(); ctx.moveTo(fx, -1.2); ctx.quadraticCurveTo(fx + (i - 1.5) * 0.06, -1.2 - len, fx + c * 0.22, -1.2 - len * (1 - c * 0.7)); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(-0.2, -0.9); ctx.quadraticCurveTo(-0.38, -1.05, -0.36 + grip * 0.2, -1.2); ctx.stroke(); // thumb
  ctx.restore();
}

/** Heaven's Grasp: the rune under you, the hands, and the tether while it drags you. */
function drawGrasp(ctx: CanvasRenderingContext2D, m: Monster, ground: boolean) {
  const st = m.aurael!, g = st.grasp;
  if (!g) return;
  const now = performance.now() / 1000, holy = st.phase === 1, G = A.grasp;
  const rgb = holy ? '255,214,110' : '255,40,80';
  const fill = holy ? '#fff2cc' : '#1a0610', edge = holy ? '#ffd96a' : '#ff2a4a';
  const k = g.pull ? 1 : Math.min(1, g.t / G.warn);
  if (ground) {
    ctx.save(); ctx.translate(g.x, g.y); ctx.scale(1, 0.55);
    ctx.fillStyle = `rgba(${rgb},${0.12 + 0.2 * k})`; ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(${rgb},${0.5 + 0.4 * Math.sin(now * 14)})`; ctx.lineWidth = 0.07;
    ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, 7); ctx.stroke();
    ctx.rotate(now * (holy ? 1.5 : -1.5));
    ctx.beginPath(); ctx.arc(0, 0, 1.15, 0, 7); ctx.stroke();
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ctx.moveTo(Math.cos(a) * 1.15, Math.sin(a) * 1.15); ctx.lineTo(Math.cos(a + 2.1) * 1.15, Math.sin(a + 2.1) * 1.15); } ctx.stroke();
    ctx.restore();
    if (!g.pull) {
      // a crack of light running from it to you
      ctx.strokeStyle = `rgba(${rgb},${0.15 + 0.35 * k})`; ctx.lineWidth = 0.05; ctx.setLineDash([0.3, 0.25]); ctx.lineDashOffset = -now * 3;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(g.x, g.y); ctx.stroke(); ctx.setLineDash([]);
    }
    return;
  }
  // tether while dragging
  if (g.pull) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(${rgb},0.35)`; ctx.lineWidth = 0.35;
    ctx.beginPath(); ctx.moveTo(m.x, m.y - m.def.radius * 0.5); ctx.lineTo(g.x, g.y - 0.3); ctx.stroke();
    ctx.strokeStyle = holy ? 'rgba(255,250,225,0.9)' : 'rgba(255,120,150,0.9)'; ctx.lineWidth = 0.08;
    ctx.beginPath(); ctx.moveTo(m.x, m.y - m.def.radius * 0.5); ctx.lineTo(g.x, g.y - 0.3); ctx.stroke();
    ctx.restore();
  }
  const grip = g.pull ? 1 : 0;
  // four hands: two at the back reaching over you, two in front
  const spots = g.pull ? [[-0.55, -0.05, 0.55], [0.55, -0.05, -0.55], [-0.38, 0.5, 0.3], [0.38, 0.5, -0.3]] : [[-1.05, 0, 0.3], [1.05, 0, -0.3], [-0.55, 0.55, 0.15], [0.55, 0.55, -0.15]];
  for (let i = 0; i < 4; i++) {
    const [ox, oy, tilt] = spots[i], ki = Math.max(0, Math.min(1, k * 1.25 - i * 0.08));
    hand(ctx, g.x + ox, g.y + oy, i < 2 ? 0.78 : 0.9, tilt + Math.sin(now * 8 + i) * 0.05, ki, fill, edge, grip);
  }
}

function updateFeathers(w: World, m: Monster, dt: number, atk: number) {
  const st = m.aurael!, p = w.p, F = A.feathers;
  st.feathers = st.feathers.filter((f) => {
    if (f.boom > 0) { f.boom -= dt; return f.boom > 0; }
    if (!f.stuck) {
      const step = F.speed * dt, rx = f.tx - f.x, ry = f.ty - f.y, rd = Math.hypot(rx, ry);
      if (rd <= step) { f.x = f.tx; f.y = f.ty; f.stuck = true; fxV(w.fx, 'debris', f.x, f.y, { vz: 2, life: 0.4, size: 0.08, pal: PAL.holy }); }
      else { f.x += (rx / rd) * step; f.y += (ry / rd) * step; }
      if (!f.hit && Math.hypot(p.x - f.x, p.y - f.y) <= 0.35 + PR) { f.hit = true; w.hurtPlayer(dmgOf(atk, F.flyMult), f.x, f.y, false); }
      return true;
    }
    if ((f.fuse -= dt) > 0) return true;
    // burst into a + (or an x)
    const rx = p.x - f.x, ry = p.y - f.y;
    const c = f.diag ? Math.SQRT1_2 : 1, s = f.diag ? Math.SQRT1_2 : 0;
    const u = rx * c + ry * s, v = -rx * s + ry * c, half = F.armW / 2 + PR;
    if ((Math.abs(u) <= F.arm && Math.abs(v) <= half) || (Math.abs(v) <= F.arm && Math.abs(u) <= half)) w.hurtPlayer(dmgOf(atk, F.mult), f.x, f.y, false);
    for (let i = 0; i < 4; i++) {
      const a = (f.diag ? Math.PI / 4 : 0) + (i * Math.PI) / 2;
      for (let j = 0; j < 3; j++) fxV(w.fx, 'glow', f.x + Math.cos(a) * F.arm * rand(0.1, 1), f.y + Math.sin(a) * F.arm * rand(0.1, 1), { vx: Math.cos(a) * 2, vy: Math.sin(a) * 2, life: 0.3, size: rand(0.3, 0.45), grow: -0.6, drag: 3, pal: PAL.holy });
    }
    fxLight(w.fx, f.x, f.y, 3.5, GOLD, 0.35, 0.5);
    audio.sfx('hit', 0.1);
    f.boom = 0.25;
    return true;
  });
}

// ======================================================================= the fall
function updateFall(w: World, m: Monster, dt: number) {
  const st = m.aurael!, F = A.fall;
  const t0 = st.fallT; st.fallT += dt;
  const crackEnd = F.slain + F.crack, crash = crackEnd + F.crash;
  if (st.fallT < F.slain) {
    if (Math.random() < dt * 20) fxV(w.fx, 'ember', m.x + rand(-2, 2), m.y + rand(-1.5, 1), { vy: -rand(0.5, 1.5), life: 1.2, size: 0.05, drag: 0.3, pal: PAL.holy });
  } else if (st.fallT < crackEnd) {
    const k = (st.fallT - F.slain) / F.crack;
    w.shake = Math.max(w.shake, 0.1 + 0.5 * k);
    if (Math.random() < dt * (10 + 40 * k)) fxV(w.fx, 'shard', m.x + rand(-1.5, 1.5), m.y - rand(0, 2), { vx: rand(-1.5, 1.5), vy: rand(-0.5, 1.5), life: rand(0.8, 1.3), size: rand(0.12, 0.22), drag: 0.6, pal: ['#2a0a18', '#120408', '#000'] });
    if (Math.random() < dt * 20 * k) fxV(w.fx, 'ember', m.x + rand(-1, 1), m.y - rand(0.5, 2), { vx: rand(-1, 1), vy: rand(-1, 1), life: 0.6, size: 0.05, drag: 0.5, pal: PAL.blood });
    if (t0 < F.slain) { audio.sfx('warning'); fxRing(w.fx, m.x, m.y - 1.6, 1.4, CRIMSON, 0.5, 0.12); }
  }
  if (t0 < crash && st.fallT >= crash) {
    // it hits the ground
    fxExplode(w.fx, m.x, m.y, 3.2, 'void', { debris: 24, smoke: 18, sparks: 30, up: 1.2 });
    fxExplode(w.fx, m.x, m.y, 2, 'blood', { smoke: 0, ring: false, up: 0.6 });
    fxRing(w.fx, m.x, m.y, 12, CRIMSON, 0.9, 0.4);
    fxRing(w.fx, m.x, m.y, 7, DUSK, 0.7, 0.3);
    fxDecal(w.fx, m.x, m.y, 4, 'crack', '#ff2a4a', 12);
    fxDecal(w.fx, m.x, m.y, 3.4, 'scorch', 'rgba(10,2,6,0.85)', 12);
    fxFlash(w.fx, '#3a0010', 0.6);
    fxPunch(w.fx, 1);
    fxLight(w.fx, m.x, m.y, 10, CRIMSON, 1.4, 0.6);
    w.shake = 1.3;
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(2, 7);
      fxV(w.fx, 'shard', m.x, m.y - 0.5, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: rand(1, 1.8), size: rand(0.14, 0.26), drag: 1.5, pal: i % 3 ? ['#2a0a18', '#120408', '#000'] : PAL.holy });
    }
    m.def = { ...MONSTERS.aurael, title: 'Aurael, the Fallen', epithet: 'Heaven cast me down. Now I drag it down with me.', color: '#2a0a18' };
    fxIntro(w.fx, 'AURAEL, THE FALLEN', 'Heaven cast me down. Now I drag it down with me.', CRIMSON);
    audio.sfx('roar'); audio.sfx('boom');
    audio.music('fallen');
    markSeenKey('aurael:fallen'); // Game Info shows its second form from now on
    if (w.nightmare) markSeenKey('nm:aurael:fallen');
  }
  if (st.fallT >= crash) {
    const k = Math.min(1, (st.fallT - crash) / F.rise);
    m.hp = Math.max(m.hp, Math.round(1 + (m.maxHp - 1) * k));
    if (k >= 1) {
      st.phase = 2; st.act = 'recover'; st.t = 0.6; m.state = 'chase'; m.enraged = false;
      st.cd = { dive: A.dive.first, judgment: A.judgment.first, halo: A.halo.first, storm: A.storm.first, sin: A.sin.first };
      m.atkCd = 1;
    }
  }
}

// ======================================================================= form 2
function updateForm2(w: World, m: Monster, dt: number, atk: number, dist: number, nx: number, ny: number) {
  const st = m.aurael!, def = m.def, p = w.p, hot = m.enraged;
  // Paradise Lost starts as soon as it can (not mid-dive)
  if (hot && !st.paraDone && !st.para && (st.act === '' || st.act === 'recover' || st.act === 'talon' || st.act === 'storm' || st.act === 'judgment' || st.act === 'halo')) startParadise(w, m);
  // Mark of Sin can be cast while doing anything else
  if (st.cd.sin <= 0 && st.sinT <= 0 && !st.sin && !m.hidden && st.act !== 'paradise' && st.act !== 'stun') {
    st.sinT = A.sin.time; st.cd.sin = A.sin.cooldown;
    w.addText(p.x, p.y - 1.1, 'MARKED', CRIMSON);
    fxRing(w.fx, p.x, p.y, 1.6, CRIMSON, 0.5, 0.12);
    audio.sfx('warning', 0.3);
  }
  const gap = dist - def.radius - PR;
  switch (st.act) {
    case '': {
      m.faceX = nx; m.faceY = ny;
      if (st.next) { const l = st.next; st.next = null; castLight(w, m, l); break; }
      if (st.cd.dive <= 0) {
        st.act = 'rise'; st.t = A.dive.rise; st.dives = hot ? A.dive.countBloodlust : A.dive.count;
        w.banner = { text: 'FALLEN DIVE', sub: '', color: CRIMSON, life: 1.4 };
        audio.sfx('roar', 0.5);
        break;
      }
      if (st.cd.storm <= 0 && dist < 10) { st.act = 'storm'; st.t = A.storm.windup; st.stormAng = Math.random() * 7; st.stormCd = 0; audio.sfx('warning', 0.3); break; }
      if (st.cd.judgment <= 0) { st.act = 'judgment'; st.t = A.judgment.windup; m.lockX = nx; m.lockY = ny; break; }
      if (st.cd.halo <= 0 && dist < 13) { st.act = 'halo'; st.t = A.halo.windup; m.lockX = nx; m.lockY = ny; break; }
      if (gap <= A.talon.triggerGap && m.atkCd <= 0) { st.act = 'talon'; st.t = A.talon.windup; st.step = 0; st.side = Math.random() < 0.5 ? 1 : -1; m.lockX = nx; m.lockY = ny; break; }
      if (gap > A.talon.triggerGap * 0.6) {
        const sp = A.speed2 * (hot ? A.speedBloodlust : 1);
        m.x += nx * sp * dt; m.y += ny * sp * dt;
      }
      break;
    }
    case 'recover': {
      if ((st.t -= dt) <= 0) st.act = '';
      break;
    }
    case 'talon': {
      st.t -= dt;
      if (st.t > 0) break;
      const T = A.talon, ang = Math.atan2(m.lockY, m.lockX);
      const front = nx * m.lockX + ny * m.lockY;
      if (dist <= def.radius + T.reach + PR && (front >= Math.cos(T.halfAngle) || dist <= def.radius + PR + 0.2)) w.hurtPlayer(dmgOf(atk, T.mult), m.x, m.y, true);
      fxSlash(w.fx, m.x, m.y, ang + st.side * 0.15, def.radius + T.reach, T.halfAngle * 2, st.step ? '#ff6a8a' : CRIMSON, 0.3, 0.7);
      for (let i = 0; i < 18; i++) {
        const a = ang + rand(-T.halfAngle, T.halfAngle), rr = def.radius + rand(0.4, T.reach);
        fxV(w.fx, 'streak', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(a) * rand(5, 10), vy: Math.sin(a) * rand(5, 10), life: rand(0.2, 0.35), size: 0.06, drag: 3, pal: PAL.blood });
      }
      audio.sfx('slash', 0.1);
      if (st.step === 0) { st.step = 1; st.t = T.second; st.side = -st.side; m.lockX = nx; m.lockY = ny; }
      else { st.act = 'recover'; st.t = T.recover; m.atkCd = T.cooldown; }
      break;
    }
    case 'rise': {
      st.t -= dt;
      fxGather(w.fx, m.x, m.y, 2, 'void', 3);
      if (st.t > 0) break;
      leap(w, m);
      break;
    }
    case 'hunt': {
      const D = A.dive;
      st.t -= dt;
      if (st.t > D.lock) { // the shadow chases you, then stops
        const sx = p.x - st.shX, sy = p.y - st.shY, sd = Math.hypot(sx, sy);
        const step = Math.min(sd, D.speed * dt);
        if (sd > 0.01) { st.shX += (sx / sd) * step; st.shY += (sy / sd) * step; }
      }
      if (st.t > 0) break;
      // crash
      m.x = st.shX; m.y = st.shY; m.hidden = false; m.state = 'chase';
      if (Math.hypot(p.x - m.x, p.y - m.y) <= D.r + PR) w.hurtPlayer(dmgOf(atk, D.mult), m.x, m.y, true);
      addPit(m, m.x, m.y, D.pitR, D.pitLife);
      fxExplode(w.fx, m.x, m.y, D.r * 0.9, 'void', { debris: 12, smoke: 10, sparks: 20, up: 1 });
      fxExplode(w.fx, m.x, m.y, D.r * 0.5, 'blood', { smoke: 0, ring: false });
      fxRing(w.fx, m.x, m.y, D.r + 2, CRIMSON, 0.5, 0.3);
      fxDecal(w.fx, m.x, m.y, D.r, 'crack', '#ff2a4a', 8);
      fxLight(w.fx, m.x, m.y, 6, CRIMSON, 0.6, 0.5);
      fxPunch(w.fx, 0.6);
      w.shake = Math.max(w.shake, 0.8);
      audio.sfx('boom');
      if (--st.dives > 0) { st.act = 'rise'; st.t = D.gap; }
      else { st.act = 'recover'; st.t = 0.8; st.cd.dive = D.cooldown; afterDark(m); }
      break;
    }
    case 'storm': {
      const S = A.storm;
      st.t -= dt;
      if (st.t > 0) { fxGather(w.fx, m.x, m.y, 2.5, 'void', 3); break; }
      st.stormAng += S.spin * dt;
      if ((st.stormCd -= dt) <= 0) {
        st.stormCd = S.every;
        for (let i = 0; i < S.arms; i++) for (const dir of [1, -1]) {
          const a = dir * st.stormAng + (i / S.arms) * Math.PI * 2 + (dir < 0 ? Math.PI / S.arms : 0);
          w.acids.push({ x: m.x + Math.cos(a) * def.radius, y: m.y + Math.sin(a) * def.radius, vx: Math.cos(a) * S.speed, vy: Math.sin(a) * S.speed, dist: 0, maxDist: S.range, dmg: dmgOf(atk, S.mult), radius: S.radius, color: dir > 0 ? '#c03a6a' : '#8a3aff' });
        }
      }
      if (st.t <= -S.time) { st.act = 'recover'; st.t = 0.6; st.cd.storm = S.cooldown; afterDark(m); }
      break;
    }
    case 'judgment': {
      const J = A.judgment;
      st.t -= dt;
      fxGather(w.fx, m.x, m.y + def.radius * 0.6, 2, 'blood', 2);
      if (st.t > 0) break;
      const base = Math.atan2(m.lockY, m.lockX);
      for (let i = 0; i < J.lines; i++) st.tears.push({ x: m.x, y: m.y, ang: base + (i - (J.lines - 1) / 2) * J.spread, left: J.len, acc: J.step });
      w.shake = Math.max(w.shake, 0.4);
      audio.sfx('slam', 0.1);
      st.act = 'recover'; st.t = 0.5; st.cd.judgment = J.cooldown; afterDark(m);
      break;
    }
    case 'halo': {
      const H = A.halo;
      st.t -= dt;
      if (st.t > 0) break;
      const base = Math.atan2(m.lockY, m.lockX);
      for (let i = 0; i < H.count; i++) {
        const a = base + (i - (H.count - 1) / 2) * H.spread;
        st.shards.push({ x: m.x, y: m.y - def.radius * 0.9, vx: Math.cos(a) * H.speed, vy: Math.sin(a) * H.speed, back: false, hit: false, t: H.life, spin: Math.random() * 7 });
      }
      audio.sfx('slash', 0.1);
      st.act = 'recover'; st.t = 0.5; st.cd.halo = H.cooldown; afterDark(m);
      break;
    }
    case 'paradise': updateParadise(w, m, dt); break;
    case 'stun': {
      st.t -= dt;
      if (Math.random() < dt * 10) fxV(w.fx, 'ember', m.x + rand(-1, 1), m.y - rand(0, 1.5), { vy: -1, life: 0.6, size: 0.05, pal: PAL.holy });
      if (st.t <= 0) { st.act = 'recover'; st.t = 0.3; }
      break;
    }
  }
}

/** After Paradise Lost, every dark skill is followed by a light one. */
function afterDark(m: Monster) {
  const st = m.aurael!;
  if (st.paraDone) st.next = (['lances', 'rings', 'feathers'] as Light[])[Math.floor(Math.random() * 3)];
}

function castLight(w: World, m: Monster, l: Light) {
  const st = m.aurael!, p = w.p;
  if (l === 'lances') { castLances(w, m, A.lances.count); st.act = 'recover'; st.t = 0.4; }
  else if (l === 'rings') { st.ringLeft = 2; st.ringCd = 0.3; st.ringGaps = null; st.act = 'recover'; st.t = 0.6; audio.sfx('warning', 0.3); }
  else { throwFeathers(w, m, m.x, m.y, Math.atan2(p.y - m.y, p.x - m.x), A.feathers.count, A.feathers.spread, false, A.feathers.scatter); st.act = 'recover'; st.t = 0.5; }
}

function leap(w: World, m: Monster) {
  const st = m.aurael!, p = w.p;
  fxExplode(w.fx, m.x, m.y, 1.4, 'void', { debris: 6, smoke: 8, up: 1.5 });
  for (let i = 0; i < 10; i++) fxV(w.fx, 'shard', m.x + rand(-1, 1), m.y, { vx: rand(-1, 1), vy: -rand(3, 7), life: 1, size: 0.18, drag: 0.8, pal: ['#2a0a18', '#120408', '#000'] });
  m.hidden = true; m.state = 'fade';
  // the shadow starts a little away from you
  const a = Math.random() * Math.PI * 2;
  st.shX = clamp(p.x + Math.cos(a) * 3, 1, MAP_SIZE - 1); st.shY = clamp(p.y + Math.sin(a) * 3, 1, MAP_SIZE - 1);
  st.act = 'hunt'; st.t = A.dive.hunt + A.dive.lock;
  audio.sfx('vanish');
}

function addPit(m: Monster, x: number, y: number, r: number, life: number) {
  const st = m.aurael!;
  st.pits.push({ x: clamp(x, 0.5, MAP_SIZE - 0.5), y: clamp(y, 0.5, MAP_SIZE - 0.5), r, t: life, life });
  if (st.pits.length > A.pit.max) st.pits.shift();
}

function startParadise(w: World, m: Monster) {
  const st = m.aurael!, P = A.paradise;
  st.act = 'paradise'; st.para = { t: 0, R: P.startR, lanceCd: 1, spikeCd: 1.5, tick: 0 };
  st.next = null; st.tears = [];
  m.state = 'nova'; // can't be hurt while it holds the sky up
  w.banner = { text: 'PARADISE LOST', sub: 'SURVIVE', color: CRIMSON, life: 3 };
  fxFlash(w.fx, '#2a0010', 0.5);
  fxRing(w.fx, m.x, m.y, P.startR, CRIMSON, 1, 0.4);
  w.shake = 1;
  audio.sfx('roar'); audio.sfx('warning');
}

function updateParadise(w: World, m: Monster, dt: number) {
  const st = m.aurael!, pa = st.para!, P = A.paradise, p = w.p, atk = bossAtk(m, w.stage);
  pa.t += dt;
  const t1 = P.rise, t2 = t1 + P.close, t3 = t2 + P.hold, t4 = t3 + P.open;
  pa.R = pa.t < t1 ? P.startR : pa.t < t2 ? P.startR - (P.startR - P.minR) * ((pa.t - t1) / P.close) : pa.t < t3 ? P.minR : P.minR + (P.startR - P.minR) * Math.min(1, (pa.t - t3) / P.open);
  if (Math.random() < 0.5) w.shake = Math.max(w.shake, 0.15);
  // the edge of the dark crumbles
  for (let i = 0; i < 3; i++) if (Math.random() < dt * 30) {
    const a = Math.random() * Math.PI * 2;
    fxV(w.fx, 'shard', m.x + Math.cos(a) * pa.R, m.y + Math.sin(a) * pa.R, { vx: -Math.cos(a) * 1.5, vy: -Math.sin(a) * 1.5 - 0.5, life: 0.9, size: rand(0.12, 0.22), drag: 1, pal: ['#2a0a18', '#120408', '#000'] });
  }
  // standing in the dark burns
  if (Math.hypot(p.x - m.x, p.y - m.y) > pa.R - PR * 0.5 && (pa.tick -= dt) <= 0) { pa.tick = P.tick; w.burnPlayer(dmgOf(atk, P.mult)); }
  if (pa.t > t1 && pa.t < t3) {
    if ((pa.lanceCd -= dt) <= 0) { pa.lanceCd = P.lanceEvery; st.lances.push({ x: 0, y: 0, t: A.lances.warn, warn: A.lances.warn, delay: 0, aim: Math.random() < 0.5 ? 'on' : 'lead', active: false }); }
    if ((pa.spikeCd -= dt) <= 0) {
      pa.spikeCd = P.spikeEvery;
      const a = Math.random() * Math.PI * 2;
      st.tears.push({ x: m.x + Math.cos(a) * pa.R * 0.9, y: m.y + Math.sin(a) * pa.R * 0.9, ang: Math.atan2(p.y - m.y - Math.sin(a) * pa.R * 0.9, p.x - m.x - Math.cos(a) * pa.R * 0.9), left: pa.R * 2, acc: A.judgment.step });
    }
  }
  if (pa.t >= t4) {
    st.para = null; st.paraDone = true; m.state = 'chase';
    st.act = 'stun'; st.t = P.stun;
    w.banner = { text: 'SURVIVED', sub: '', color: '#ffd27a', life: 1.6 };
    fxRing(w.fx, m.x, m.y, P.startR, GOLD, 0.8, 0.3);
    audio.sfx('pickup');
  }
}

/** Dark fire, the tears and their spikes, halo shards, Mark of Sin. */
function updateDark(w: World, m: Monster, dt: number, atk: number) {
  const st = m.aurael!, p = w.p;
  for (const f of st.pits) {
    f.t -= dt;
    if (Math.random() < dt * 6 * f.r) {
      const a = Math.random() * 7, rr = Math.sqrt(Math.random()) * f.r * 0.8;
      fxV(w.fx, 'glow', f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr * 0.7, { vx: rand(-0.3, 0.3), vy: -rand(1.2, 2.2), life: rand(0.4, 0.6), size: rand(0.3, 0.5) * f.r, grow: -0.5, drag: 1, pal: PAL.void });
    }
  }
  st.pits = st.pits.filter((f) => f.t > 0);
  if (st.burnT <= 0 && st.pits.some((f) => Math.hypot(p.x - f.x, p.y - f.y) <= f.r + PR * 0.3)) { st.burnT = A.pit.tick; w.burnPlayer(dmgOf(atk, A.pit.mult)); }

  const J = A.judgment;
  for (const tr of st.tears) {
    const want = Math.atan2(p.y - tr.y, p.x - tr.x);
    let d = want - tr.ang; d = Math.atan2(Math.sin(d), Math.cos(d));
    tr.ang += clamp(d, -J.turn * dt, J.turn * dt);
    const step = J.speed * dt;
    tr.x += Math.cos(tr.ang) * step; tr.y += Math.sin(tr.ang) * step; tr.left -= step; tr.acc -= step;
    if (tr.acc <= 0) { tr.acc += J.step; st.spikes.push({ x: tr.x, y: tr.y, t: J.warn, boom: 0 }); }
    if (Math.random() < 0.5) fxV(w.fx, 'debris', tr.x, tr.y, { vx: rand(-1, 1), vy: rand(-1, 1), vz: rand(1, 3), life: 0.5, size: 0.08, pal: PAL.void });
  }
  st.tears = st.tears.filter((tr) => tr.left > 0 && tr.x > 0 && tr.y > 0 && tr.x < MAP_SIZE && tr.y < MAP_SIZE);
  st.spikes = st.spikes.filter((s) => {
    if (s.boom > 0) { s.boom -= dt; return s.boom > 0; }
    if ((s.t -= dt) > 0) return true;
    if (Math.hypot(p.x - s.x, p.y - s.y) <= J.r + PR) w.hurtPlayer(dmgOf(atk, J.mult), s.x, s.y, false);
    for (let i = 0; i < 3; i++) fxV(w.fx, 'shard', s.x, s.y, { vx: rand(-1, 1), vy: -rand(2, 4), life: 0.5, size: 0.18, drag: 1, pal: PAL.void });
    s.boom = 0.35;
    return true;
  });
  if (st.spikes.some((s) => s.boom > 0.33)) audio.sfx('hit', 0.06);

  const H = A.halo;
  st.shards = st.shards.filter((s) => {
    s.t -= dt; s.spin += dt * 14;
    if (!s.back) {
      const v = Math.hypot(s.vx, s.vy), nv = Math.max(0, v - H.decel * dt);
      if (nv <= 0.5) { s.back = true; s.hit = false; }
      else { s.vx *= nv / v; s.vy *= nv / v; }
    } else { // home back to it, faster and faster
      const bx = m.x - s.x, by = m.y - s.y, bd = Math.hypot(bx, by) || 1, v = Math.min(H.backMax, Math.hypot(s.vx, s.vy) + H.decel * 1.4 * dt);
      s.vx = (bx / bd) * v; s.vy = (by / bd) * v;
      if (bd < m.def.radius) return false;
    }
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (!s.hit && Math.hypot(p.x - s.x, p.y - s.y) <= H.r + PR) { s.hit = true; w.hurtPlayer(dmgOf(atk, H.mult), s.x, s.y, false); }
    if (Math.random() < 0.6) fxV(w.fx, 'glow', s.x, s.y, { life: 0.25, size: 0.3, grow: -0.8, pal: PAL.blood });
    return s.t > 0;
  });

  const S = A.sin;
  if (st.sinT > 0) {
    st.sinT -= dt;
    if (st.sinT <= 0) { st.sin = { x: p.x, y: p.y, t: S.warn }; audio.sfx('warning', 0.3); }
  }
  if (st.sin && (st.sin.t -= dt) <= 0) {
    const s = st.sin; st.sin = null;
    if (Math.hypot(p.x - s.x, p.y - s.y) <= S.r + PR) w.hurtPlayer(dmgOf(atk, S.mult), s.x, s.y, true);
    fxExplode(w.fx, s.x, s.y, S.r * 0.8, 'blood', { debris: 6, smoke: 6, sparks: 20, up: 0.8 });
    fxRing(w.fx, s.x, s.y, S.r + 1, CRIMSON, 0.4, 0.25);
    fxLight(w.fx, s.x, s.y, 5, CRIMSON, 0.5, 0.5);
    w.shake = Math.max(w.shake, 0.5);
    audio.sfx('boom', 0.1);
  }
}

/** Status line under the boss bar. */
export function auraelStatus(m: Monster): { text: string; f: number; color: string } | null {
  const st = m.aurael;
  if (!st) return null;
  if (st.act === 'paradise' && st.para) { const P = A.paradise, T = P.rise + P.close + P.hold + P.open; return { text: `PARADISE LOST · SURVIVE ${Math.max(0, T - st.para.t).toFixed(1)}s`, f: 1 - st.para.t / T, color: '#ff6a8a' }; }
  if (st.grasp) return st.grasp.pull ? { text: "HEAVEN'S GRASP", f: 1, color: st.phase === 1 ? GOLD : '#ff6a8a' } : { text: "HEAVEN'S GRASP · GET CLOSER", f: 1 - st.grasp.t / A.grasp.warn, color: st.phase === 1 ? GOLD : '#ff6a8a' };
  if (st.act === 'stun') return { text: 'EXHAUSTED', f: st.t / A.paradise.stun, color: '#ffd27a' };
  if (st.act === 'absolution') return { text: 'ABSOLUTION · FIND THE SHADE', f: Math.max(0, st.t / A.absolution.charge), color: PALE };
  if (m.hidden && st.act === 'hunt') return { text: 'FALLEN DIVE', f: 1, color: '#ff6a8a' };
  return null;
}

/** Text under the boss bar while enraged. */
export function auraelRage(m: Monster) { return m.aurael?.phase === 2 ? 'PARADISE LOST' : 'CHOIR OF HEAVEN'; }

// ======================================================================= drawing
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Everything on the floor: warnings, shade, dark fire, the closing dark. */
export function drawAuraelGround(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.aurael;
  if (!st) return;
  const now = performance.now() / 1000, r = m.def.radius;
  ctx.save();
  // Paradise Lost: the dark outside the circle
  if (st.para) {
    const R = st.para.R;
    ctx.fillStyle = 'rgba(8,0,6,0.82)';
    ctx.beginPath(); ctx.arc(m.x, m.y, R + 40, 0, 7); ctx.arc(m.x, m.y, R, 0, 7, true); ctx.fill();
    const g = ctx.createRadialGradient(m.x, m.y, Math.max(0.1, R - 1.2), m.x, m.y, R + 0.6);
    g.addColorStop(0, 'rgba(255,40,80,0)'); g.addColorStop(0.65, 'rgba(255,40,80,0.35)'); g.addColorStop(1, 'rgba(20,0,10,0.8)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, R + 0.6, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(255,60,100,${0.6 + 0.3 * Math.sin(now * 10)})`; ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.stroke();
  }
  // dark fire
  for (const f of st.pits) {
    const a = Math.min(1, (f.life - f.t) / 0.25) * Math.min(1, f.t / 0.8);
    ctx.fillStyle = `rgba(6,0,4,${0.6 * a})`; ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * 1.05, f.r * 0.85, 0, 0, 7); ctx.fill();
    const R = f.r * (1 + 0.05 * Math.sin(now * 6 + f.x));
    const g = ctx.createRadialGradient(f.x, f.y, R * 0.1, f.x, f.y, R);
    g.addColorStop(0, `rgba(200,80,255,${0.5 * a})`); g.addColorStop(0.5, `rgba(140,20,90,${0.45 * a})`); g.addColorStop(1, 'rgba(40,0,30,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, R, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(220,90,255,${0.45 * a})`;
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + f.y, tx = f.x + Math.cos(ang) * R * 0.5, ty = f.y + Math.sin(ang) * R * 0.45, h = R * (0.35 + 0.2 * Math.sin(now * 9 + i * 2 + f.x));
      ctx.beginPath(); ctx.moveTo(tx - R * 0.12, ty); ctx.quadraticCurveTo(tx, ty - h * 1.4, tx + R * 0.12, ty); ctx.fill();
    }
  }
  // Absolution: the field fills with light; the shade under each feather stays dark
  if (st.act === 'absolution') {
    const B = A.absolution, k = st.absK, blast = st.t <= 0, sr = m.enraged ? B.shadeRBloodlust : B.shadeR;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(m.x, m.y, 0.5, m.x, m.y, B.r);
    g.addColorStop(0, `rgba(255,244,200,${blast ? 0.9 : 0.15 + 0.5 * k * k})`); g.addColorStop(0.8, `rgba(255,220,130,${blast ? 0.7 : 0.1 + 0.42 * k * k})`); g.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, B.r, 0, 7); ctx.fill();
    // shafts of light falling from the sky, more and more of them
    for (let i = 0; i < 18; i++) {
      const a = hash(i * 3.7) * Math.PI * 2, d = Math.sqrt(hash(i * 9.1)) * B.r, on = hash(i * 1.3 + Math.floor(now * 3)) < 0.25 + 0.6 * k;
      if (!on) continue;
      const sx = m.x + Math.cos(a) * d, sy = m.y + Math.sin(a) * d;
      const sg = ctx.createLinearGradient(sx, sy - 6, sx, sy);
      sg.addColorStop(0, 'rgba(255,240,190,0)'); sg.addColorStop(1, `rgba(255,240,190,${0.25 + 0.35 * k})`);
      ctx.fillStyle = sg; ctx.fillRect(sx - 0.35, sy - 6, 0.7, 6);
    }
    ctx.restore();
    ctx.strokeStyle = `rgba(255,230,150,${0.6 + 0.4 * Math.abs(Math.sin(now * (4 + 10 * k)))})`; ctx.lineWidth = 0.14;
    ctx.beginPath(); ctx.arc(m.x, m.y, B.r, 0, 7); ctx.stroke();
    for (const s of st.shades) {
      const land = s.drop <= 0 ? 1 : 0.35;
      ctx.fillStyle = `rgba(4,6,22,${0.55 + 0.35 * land})`;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, sr, sr * 0.82, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(150,200,255,${0.5 + 0.5 * land})`; ctx.lineWidth = 0.1;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, sr, sr * 0.82, 0, 0, 7); ctx.stroke();
      ctx.strokeStyle = `rgba(150,200,255,${0.3 * land})`; ctx.lineWidth = 0.04; ctx.setLineDash([0.25, 0.2]);
      ctx.beginPath(); ctx.ellipse(s.x, s.y, sr * 0.65, sr * 0.53, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // Judgment Lances: a closing ring and a sigil where each falls
  for (const q of st.lances) {
    if (!q.active) continue;
    const k = 1 - q.t / q.warn, R = A.lances.r;
    ctx.fillStyle = `rgba(255,220,120,${0.1 + 0.2 * k})`; ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(255,240,180,${0.15 + 0.3 * k})`; ctx.beginPath(); ctx.arc(q.x, q.y, R * k, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(255,236,160,${0.5 + 0.5 * k})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, 7); ctx.stroke();
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(now * 2);
    ctx.beginPath(); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; ctx.moveTo(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3); ctx.lineTo(Math.cos(a) * R * 0.85, Math.sin(a) * R * 0.85); } ctx.stroke();
    ctx.restore();
  }
  drawGrasp(ctx, m, true);
  // feathers stuck in the ground: the + they'll burst into
  const F = A.feathers;
  for (const f of st.feathers) {
    if (!f.stuck || f.boom > 0) continue;
    const k = 1 - Math.max(0, f.fuse) / F.fuse;
    ctx.save(); ctx.translate(f.x, f.y); if (f.diag) ctx.rotate(Math.PI / 4);
    ctx.fillStyle = `rgba(255,220,120,${0.08 + 0.22 * k})`;
    ctx.fillRect(-F.arm, -F.armW / 2, F.arm * 2, F.armW); ctx.fillRect(-F.armW / 2, -F.arm, F.armW, F.arm * 2);
    ctx.strokeStyle = `rgba(255,236,160,${0.25 + 0.6 * k})`; ctx.lineWidth = 0.04;
    ctx.strokeRect(-F.arm, -F.armW / 2, F.arm * 2, F.armW); ctx.strokeRect(-F.armW / 2, -F.arm, F.armW, F.arm * 2);
    ctx.restore();
  }
  // Cross of Heaven wind-up: thin lines where the beams will be
  if (st.act === 'cross' && st.cross && st.t > 0) {
    const c = st.cross, k = 1 - st.t / A.cross.windup, L = A.cross.len + r;
    ctx.strokeStyle = `rgba(255,230,150,${0.3 + 0.6 * k})`; ctx.lineWidth = A.cross.width * (0.15 + 0.85 * k);
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < c.arms; i++) { const a = c.ang + (i / c.arms) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + Math.cos(a) * L, m.y + Math.sin(a) * L); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  // Fallen Dive: the shadow, and the ring once it has locked on
  if (st.act === 'hunt') {
    const D = A.dive, locked = st.t <= D.lock, k = locked ? 1 - st.t / D.lock : 0;
    ctx.fillStyle = `rgba(0,0,0,${0.35 + 0.35 * k})`;
    ctx.beginPath(); ctx.ellipse(st.shX, st.shY, D.r * (0.5 + 0.5 * k), D.r * (0.35 + 0.4 * k), 0, 0, 7); ctx.fill();
    if (locked) {
      ctx.strokeStyle = `rgba(255,60,100,${0.6 + 0.4 * Math.abs(Math.sin(now * 20))})`; ctx.lineWidth = 0.1;
      ctx.beginPath(); ctx.arc(st.shX, st.shY, D.r, 0, 7); ctx.stroke();
      ctx.fillStyle = `rgba(255,30,70,${0.15 + 0.25 * k})`; ctx.beginPath(); ctx.arc(st.shX, st.shY, D.r * k, 0, 7); ctx.fill();
    }
  }
  // Inverted Judgment: the torn ground and spike marks
  for (const s of st.spikes) {
    if (s.boom > 0) continue;
    const k = 1 - s.t / A.judgment.warn, R = A.judgment.r;
    ctx.fillStyle = `rgba(30,0,20,${0.4 + 0.3 * k})`; ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(200,60,255,${0.4 + 0.6 * k})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(s.x, s.y, R * (0.4 + 0.6 * k), 0, 7); ctx.stroke();
  }
  // Mark of Sin dropped on the ground
  if (st.sin) {
    const S = A.sin, k = 1 - st.sin.t / S.warn;
    ctx.fillStyle = `rgba(255,30,70,${0.12 + 0.25 * k})`; ctx.beginPath(); ctx.arc(st.sin.x, st.sin.y, S.r, 0, 7); ctx.fill();
    sigil(ctx, st.sin.x, st.sin.y, S.r, now * 3, `rgba(255,70,110,${0.6 + 0.4 * k})`);
  }
  // Fallen Talon wind-up
  if (st.act === 'talon') {
    const T = A.talon, ang = Math.atan2(m.lockY, m.lockX), k = 1 - st.t / (st.step ? T.second : T.windup);
    ctx.fillStyle = `rgba(255,30,70,${0.12 + 0.3 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, r + T.reach, ang - T.halfAngle, ang + T.halfAngle); ctx.closePath(); ctx.fill();
  }
  // Feather Volley / Judgment / Halo aim
  if ((st.act === 'feathers' || st.act === 'judgment' || st.act === 'halo') && st.t > 0) {
    const ang = Math.atan2(m.lockY, m.lockX), dark = st.act !== 'feathers';
    ctx.strokeStyle = dark ? 'rgba(255,60,110,0.45)' : 'rgba(255,230,150,0.45)'; ctx.lineWidth = 0.06; ctx.setLineDash([0.3, 0.25]);
    const spread = st.act === 'feathers' ? (m.enraged ? 1 : 0.5) * A.feathers.spread : st.act === 'judgment' ? A.judgment.spread : A.halo.spread;
    for (const o of [-1, 0, 1]) { const a = ang + o * spread; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + Math.cos(a) * 8, m.y + Math.sin(a) * 8); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function sigil(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, rot: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.strokeStyle = color; ctx.lineWidth = 0.06;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.78, 0, 7); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) { const a = (i * 4 * Math.PI) / 5 - Math.PI / 2; const px = Math.cos(a) * R * 0.75, py = Math.sin(a) * R * 0.75; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
  ctx.stroke();
  ctx.restore();
}

/** Things above everyone: rings, beams, falling lances, feathers, shards, spikes, the Choir, the Mark on you. */
export function drawAuraelAir(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.aurael;
  if (!st) return;
  const now = performance.now() / 1000, r = m.def.radius;
  ctx.save();
  // Choir of Heaven
  for (const mr of mirrors(m)) {
    ctx.save(); ctx.globalAlpha = 0.38 + 0.1 * Math.sin(now * 3); ctx.globalCompositeOperation = 'lighter';
    drawBody(ctx, m, mr.x, mr.y + Math.sin(now * 2 + mr.x) * 0.08, false, 0, true);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'lighter';
  // Halo Rings
  const R = A.rings;
  for (const g of st.rings) {
    const half = (R.gapW / 2) / Math.max(1, g.r), fade = Math.min(1, (R.max - g.r) / 3);
    const sorted = [...g.gaps].map((a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)).sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      const a0 = sorted[i] + half, a1 = (i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2) - half;
      if (a1 <= a0) continue;
      ctx.strokeStyle = `rgba(255,200,90,${0.35 * fade})`; ctx.lineWidth = R.width * 1.8;
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r, a0, a1); ctx.stroke();
      ctx.strokeStyle = `rgba(255,245,200,${0.85 * fade})`; ctx.lineWidth = R.width * 0.55;
      ctx.beginPath(); ctx.arc(g.x, g.y, g.r, a0, a1); ctx.stroke();
    }
  }
  // Cross of Heaven beams
  if (st.act === 'cross' && st.cross && st.t <= 0) {
    const c = st.cross, L = A.cross.len + r, W = A.cross.width;
    for (let i = 0; i < c.arms; i++) {
      const a = c.ang + (i / c.arms) * Math.PI * 2;
      ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(a);
      const g = ctx.createLinearGradient(0, 0, L, 0);
      g.addColorStop(0, 'rgba(255,250,220,0.9)'); g.addColorStop(0.6, 'rgba(255,210,110,0.6)'); g.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = g;
      const wv = W * (0.9 + 0.1 * Math.sin(now * 30 + i));
      ctx.fillRect(r * 0.4, -wv / 2, L, wv);
      ctx.fillStyle = 'rgba(255,255,240,0.7)'; ctx.fillRect(r * 0.4, -wv * 0.15, L * 0.85, wv * 0.3);
      ctx.restore();
    }
  }
  // falling lances (last 0.3 s)
  for (const q of st.lances) {
    if (!q.active || q.t > 0.3) continue;
    const k = q.t / 0.3, top = q.y - 9 * k - 0.3;
    const g = ctx.createLinearGradient(q.x, top - 3, q.x, top);
    g.addColorStop(0, 'rgba(255,220,120,0)'); g.addColorStop(1, 'rgba(255,250,220,0.95)');
    ctx.strokeStyle = g; ctx.lineWidth = 0.28; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(q.x, top - 3); ctx.lineTo(q.x, top); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,240,0.95)';
    ctx.beginPath(); ctx.moveTo(q.x - 0.22, top - 0.1); ctx.lineTo(q.x, top + 0.55); ctx.lineTo(q.x + 0.22, top - 0.1); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  drawGrasp(ctx, m, false);
  // feathers
  for (const f of st.feathers) {
    if (f.boom > 0) { // the + bursting
      const k = f.boom / 0.25, F = A.feathers;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(f.x, f.y); if (f.diag) ctx.rotate(Math.PI / 4);
      ctx.fillStyle = `rgba(255,240,190,${0.8 * k})`;
      ctx.fillRect(-F.arm, -F.armW / 2, F.arm * 2, F.armW); ctx.fillRect(-F.armW / 2, -F.arm, F.armW, F.arm * 2);
      ctx.restore();
      continue;
    }
    const a = Math.atan2(f.vy, f.vx);
    feather(ctx, f.x, f.y - (f.stuck ? A.feathers.size * 0.42 : 0), f.stuck ? -Math.PI / 2 + 0.25 : a, A.feathers.size, '#fffaf0', GOLD, f.stuck && f.fuse < 0.35 ? 0.6 + 0.4 * Math.sin(now * 40) : 0);
  }
  // Absolution: feathers drifting down onto the shade spots
  if (st.act === 'absolution') for (const s of st.shades) {
    const h = s.drop * 6;
    feather(ctx, s.x + Math.sin(now * 3 + s.x) * 0.3 * Math.min(1, s.drop), s.y - 0.3 - h, -Math.PI / 2 + 0.3 * Math.sin(now * 2 + s.y), 0.9, '#fffaf0', '#9ab0ff', 0);
  }
  // spikes erupting
  for (const s of st.spikes) {
    if (s.boom <= 0) continue;
    const k = s.boom / 0.35, h = 1.6 * Math.sin(k * Math.PI);
    ctx.fillStyle = '#1a0612';
    for (const o of [-0.3, 0, 0.3]) { ctx.beginPath(); ctx.moveTo(s.x + o - 0.16, s.y); ctx.lineTo(s.x + o * 1.3, s.y - h * (o ? 0.7 : 1)); ctx.lineTo(s.x + o + 0.16, s.y); ctx.fill(); }
    ctx.strokeStyle = `rgba(220,80,255,${0.8 * k})`; ctx.lineWidth = 0.04;
    ctx.beginPath(); ctx.moveTo(s.x - 0.16, s.y); ctx.lineTo(s.x, s.y - h); ctx.lineTo(s.x + 0.16, s.y); ctx.stroke();
  }
  // Broken Halo shards
  for (const s of st.shards) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.spin);
    ctx.shadowColor = CRIMSON; ctx.shadowBlur = 12;
    ctx.strokeStyle = '#ffb0c0'; ctx.lineWidth = 0.14; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 0.45, 0, Math.PI * 0.9); ctx.stroke();
    ctx.strokeStyle = CRIMSON; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(0, 0, 0.45, 0, Math.PI * 0.9); ctx.stroke();
    ctx.restore();
  }
  // Mark of Sin on the player
  if (st.sinT > 0) {
    const k = 1 - st.sinT / A.sin.time;
    sigil(ctx, st.px, st.py, 0.9, -now * (2 + 6 * k), `rgba(255,60,100,${0.55 + 0.4 * Math.abs(Math.sin(now * (4 + 12 * k)))})`);
  }
  ctx.restore();
}

/** A single feather. `glow` > 0 flashes it white. */
function feather(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, fill: string, edge: string, glow: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.shadowColor = edge; ctx.shadowBlur = 8;
  ctx.fillStyle = glow > 0 ? '#ffffff' : fill;
  ctx.beginPath(); ctx.moveTo(len * 0.5, 0);
  ctx.quadraticCurveTo(0, -len * 0.22, -len * 0.5, -len * 0.04); ctx.lineTo(-len * 0.5, len * 0.04);
  ctx.quadraticCurveTo(0, len * 0.22, len * 0.5, 0); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = edge; ctx.lineWidth = 0.025;
  ctx.beginPath(); ctx.moveTo(-len * 0.6, 0); ctx.lineTo(len * 0.45, 0); ctx.stroke();
  ctx.restore();
}

/** The boss. */
export function drawAurael(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.aurael;
  if (m.hidden || !st) return;
  const F = A.fall;
  let y = m.y + Math.sin(m.wobble) * 0.08, alpha = 1, crack = 0;
  let fallen = st.phase === 2;
  if (st.act === 'fall') {
    const c0 = F.slain, c1 = F.slain + F.crack;
    if (st.fallT > c0 && st.fallT < c1) { crack = (st.fallT - c0) / F.crack; y -= crack * 0.9; }
    if (st.fallT >= c1) fallen = true;
    if (st.fallT >= c1 + F.crash) { const k = Math.min(1, (st.fallT - c1 - F.crash) / F.rise); y -= k * 0.3; alpha = 0.6 + 0.4 * k; }
  }
  if (st.act === 'paradise') y -= 0.6;
  if (st.act === 'stun') alpha = 0.8;
  ctx.save(); ctx.globalAlpha = alpha;
  drawBody(ctx, m, m.x, y, fallen, crack, false);
  ctx.restore();
}

/** Body of the Seraph (or the Fallen) at (x, y). `ghost`: a Choir image (no ground glow). */
function drawBody(ctx: CanvasRenderingContext2D, m: Monster, x: number, y: number, fallen: boolean, crack: number, ghost: boolean) {
  const st = m.aurael!, r = m.def.radius, now = performance.now() / 1000, hot = m.enraged;
  const flash = m.flash > 0;
  const casting = st.act === 'rings' || st.act === 'cross' || st.act === 'absolution' || st.act === 'cast' || st.act === 'paradise' || st.act === 'storm';
  const raise = casting ? 1 : st.act === 'feathers' || st.act === 'halo' || st.act === 'judgment' ? 0.6 : 0;
  // light (or dark) pooled on the ground under it
  if (!ghost) {
    // (drawn as a circle squashed flat, so the glow fades evenly to its rim)
    const gy = y + r * 1.15;
    ctx.save(); ctx.translate(x, gy); ctx.scale(1, 0.38);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.9);
    if (fallen) { g.addColorStop(0, 'rgba(120,10,40,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
    else { g.addColorStop(0, 'rgba(255,225,150,0.5)'); g.addColorStop(0.5, 'rgba(255,210,120,0.18)'); g.addColorStop(1, 'rgba(255,200,100,0)'); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * 1.9, 0, 7); ctx.fill();
    ctx.restore();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(x, y - r * 0.3, r * 0.3, x, y - r * 0.3, r * 3.2);
    if (fallen) { aura.addColorStop(0, `rgba(160,20,60,${hot ? 0.35 : 0.22})`); aura.addColorStop(1, 'rgba(60,0,30,0)'); }
    else { aura.addColorStop(0, `rgba(255,230,160,${0.14 + 0.05 * Math.sin(now * 3)})`); aura.addColorStop(1, 'rgba(255,200,100,0)'); }
    ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(x, y - r * 0.3, r * 3.2, 0, 7); ctx.fill();
    ctx.restore();
  }
  if (!ghost) backdrop(ctx, x, y, r, fallen, hot, now, crack);
  orbiters(ctx, x, y, r, fallen, hot, now, true);
  // six wings in three pairs (the lowest wraps the body); the Fallen's are black and torn
  const beat = Math.sin(now * (fallen ? 3.4 : 2.2)) * 0.12 + raise * 0.18;
  const pairs: [number, number, number][] = [[-1.05, 2.4, 8], [-0.35, 2.75, 9], [0.45, 1.9, 7]]; // base angle (up = -), length, feathers
  pairs.forEach(([base, len, n], pi) => {
    for (const s of [-1, 1]) {
      const sx = x + s * r * 0.35, sy = y - r * 0.55;
      const a0 = base - beat * (pi === 0 ? 1.2 : 0.8);
      for (let i = 0; i < n; i++) {
        if (fallen && hash(pi * 31 + i * 7 + (s > 0 ? 3 : 0)) < 0.28) continue; // torn gaps
        const t = i / (n - 1), a = a0 + (t - 0.5) * 1.0, fl = len * r * (0.55 + 0.45 * Math.sin(t * Math.PI * 0.9 + 0.3)) * (fallen && pi === 2 ? 0.7 : 1);
        const ang = s > 0 ? a : Math.PI - a;
        const fx = sx + Math.cos(ang) * fl * 0.5, fy = sy + Math.sin(ang) * fl * 0.5;
        const fill = flash ? '#ffffff' : fallen ? (crack > 0 ? '#2a0a18' : i % 2 ? '#1c0a12' : '#2a0e1a') : i % 2 ? '#fffaf0' : '#f6ecd0';
        const edge = fallen ? (hot ? '#ff2a4a' : '#7a1430') : '#e8b84a';
        ctx.save(); ctx.translate(fx, fy); ctx.rotate(ang);
        ctx.fillStyle = fill;
        ctx.beginPath(); ctx.moveTo(fl * 0.5, 0); ctx.quadraticCurveTo(fl * 0.1, -r * 0.3, -fl * 0.5, -r * 0.07); ctx.lineTo(-fl * 0.5, r * 0.07); ctx.quadraticCurveTo(fl * 0.1, r * 0.3, fl * 0.5, 0); ctx.fill();
        ctx.strokeStyle = edge; ctx.lineWidth = 0.03; ctx.stroke();
        if (!flash) { // glowing tips: gold on the Seraph, embers on the Fallen
          ctx.fillStyle = fallen ? (hot ? 'rgba(255,60,90,0.9)' : 'rgba(200,30,60,0.75)') : 'rgba(255,214,110,0.85)';
          ctx.beginPath(); ctx.moveTo(fl * 0.5, 0); ctx.quadraticCurveTo(fl * 0.32, -r * 0.1, fl * 0.2, -r * 0.03); ctx.lineTo(fl * 0.2, r * 0.03); ctx.quadraticCurveTo(fl * 0.32, r * 0.1, fl * 0.5, 0); ctx.fill();
        }
        ctx.restore();
      }
      // a bright (or bloody) bone along the top of the wing
      ctx.strokeStyle = fallen ? 'rgba(255,40,80,0.5)' : 'rgba(255,230,150,0.7)'; ctx.lineWidth = 0.06;
      const ta = s > 0 ? a0 - 0.45 : Math.PI - (a0 - 0.45);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx + Math.cos(ta) * len * r * 0.5, sy + Math.sin(ta) * len * r * 0.5 - r * 0.2, sx + Math.cos(ta) * len * r * 0.95, sy + Math.sin(ta) * len * r * 0.95); ctx.stroke();
    }
  });
  // robe: a long flowing gown
  const sway = Math.sin(now * 1.6) * r * 0.08;
  const rg = ctx.createLinearGradient(x, y - r * 0.6, x, y + r * 1.25);
  if (flash) { rg.addColorStop(0, '#fff'); rg.addColorStop(1, '#ffe8d0'); }
  else if (fallen) { rg.addColorStop(0, '#2a1420'); rg.addColorStop(1, '#0a0206'); }
  else { rg.addColorStop(0, '#fffdf4'); rg.addColorStop(0.7, '#f2e2b8'); rg.addColorStop(1, 'rgba(240,210,140,0.2)'); }
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.34, y - r * 0.55);
  ctx.quadraticCurveTo(x - r * 0.55, y + r * 0.3, x - r * 0.75 + sway, y + r * 1.2);
  for (let i = 0; i <= 6; i++) ctx.lineTo(x - r * 0.75 + sway + (r * 1.5 * i) / 6, y + r * (1.2 + (fallen ? (i % 2 ? -0.18 : 0.05) : (i % 2 ? 0.05 : -0.03))));
  ctx.quadraticCurveTo(x + r * 0.55, y + r * 0.3, x + r * 0.34, y - r * 0.55);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = fallen ? 'rgba(255,40,80,0.35)' : 'rgba(200,150,60,0.5)'; ctx.lineWidth = 0.04; ctx.stroke();
  // folds (gold trim / bleeding cracks)
  ctx.strokeStyle = fallen ? `rgba(255,40,80,${0.5 + 0.3 * Math.sin(now * 5)})` : 'rgba(210,170,80,0.55)'; ctx.lineWidth = 0.035;
  for (const o of [-0.35, 0, 0.35]) { ctx.beginPath(); ctx.moveTo(x + o * r * 0.5, y - r * 0.2); ctx.quadraticCurveTo(x + o * r * 0.9 + sway, y + r * 0.6, x + o * r * 1.4 + sway, y + r * 1.15); ctx.stroke(); }
  if (!fallen) { ctx.strokeStyle = '#e8b84a'; ctx.lineWidth = 0.06; ctx.beginPath(); ctx.moveTo(x - r * 0.38, y - r * 0.1); ctx.lineTo(x + r * 0.38, y - r * 0.1); ctx.stroke(); }
  // arms: folded in prayer, raised to the sky when casting
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const shx = x + s * r * 0.32, shy = y - r * 0.45;
    const hx = raise ? x + s * r * 0.55 : x + s * r * 0.06, hy = raise ? y - r * (1.3 + 0.3 * raise) : y - r * 0.05;
    ctx.strokeStyle = flash ? '#fff' : fallen ? '#2a1420' : '#f6ecd0'; ctx.lineWidth = r * 0.2;
    ctx.beginPath(); ctx.moveTo(shx, shy); ctx.quadraticCurveTo(shx + s * r * 0.3, (shy + hy) / 2, hx, hy); ctx.stroke();
    ctx.fillStyle = fallen ? '#c8a8b0' : '#fff0dc';
    ctx.beginPath(); ctx.arc(hx, hy, r * 0.09, 0, 7); ctx.fill();
    if (fallen) { // talons
      ctx.strokeStyle = '#ff6a8a'; ctx.lineWidth = 0.03;
      for (const k of [-0.4, 0, 0.4]) { ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(-Math.PI / 2 + k + s * 0.3) * 0.25, hy + Math.sin(-Math.PI / 2 + k + s * 0.3) * 0.25 + (raise ? 0 : 0.4)); ctx.stroke(); }
    }
  }
  if (raise && !fallen) { // light gathering between the hands
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createRadialGradient(x, y - r * 1.6, 0, x, y - r * 1.6, r * 0.6);
    lg.addColorStop(0, 'rgba(255,255,230,0.9)'); lg.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(x, y - r * 1.6, r * 0.6, 0, 7); ctx.fill();
    ctx.restore();
  }
  // head: long hair, a veil over the eyes (torn on the Fallen, eyes burning red)
  const hx = x, hy = y - r * 0.82;
  ctx.fillStyle = fallen ? '#1a0a10' : '#f0d898';
  ctx.beginPath(); ctx.moveTo(hx - r * 0.28, hy - r * 0.05);
  ctx.quadraticCurveTo(hx - r * 0.42, hy + r * 0.5, hx - r * 0.3 + sway, hy + r * 0.75); ctx.lineTo(hx + r * 0.3 + sway, hy + r * 0.75);
  ctx.quadraticCurveTo(hx + r * 0.42, hy + r * 0.5, hx + r * 0.28, hy - r * 0.05); ctx.closePath(); ctx.fill();
  ctx.fillStyle = flash ? '#fff' : fallen ? '#b8a0a8' : '#fff2e0';
  ctx.beginPath(); ctx.ellipse(hx, hy, r * 0.24, r * 0.28, 0, 0, 7); ctx.fill();
  ctx.fillStyle = fallen ? '#1a0a10' : '#f0d898';
  ctx.beginPath(); ctx.ellipse(hx, hy - r * 0.16, r * 0.27, r * 0.16, 0, Math.PI, Math.PI * 2); ctx.fill();
  if (!fallen) {
    ctx.fillStyle = '#e8b84a'; ctx.fillRect(hx - r * 0.25, hy - r * 0.04, r * 0.5, r * 0.09); // blindfold
    ctx.strokeStyle = 'rgba(255,240,200,0.8)'; ctx.lineWidth = 0.02;
    ctx.beginPath(); ctx.moveTo(hx - r * 0.25, hy + r * 0.005); ctx.lineTo(hx + r * 0.25, hy + r * 0.005); ctx.stroke();
  } else {
    ctx.fillStyle = '#5a0a1a'; ctx.fillRect(hx - r * 0.25, hy - r * 0.04, r * 0.18, r * 0.09); // what's left of it
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.shadowColor = CRIMSON; ctx.shadowBlur = 14;
    ctx.fillStyle = hot ? '#ffd0d8' : '#ff4a6a';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(hx + s * r * 0.1, hy, r * 0.05, r * 0.025, s * 0.25, 0, 7); ctx.fill(); }
    // tears of light running down (what's left of the angel)
    ctx.strokeStyle = 'rgba(255,80,110,0.6)'; ctx.lineWidth = 0.025;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(hx + s * r * 0.1, hy + r * 0.03); ctx.lineTo(hx + s * r * 0.11, hy + r * 0.24); ctx.stroke(); }
    ctx.restore();
  }
  // halo: a ring of light with turning rays; cracks during the fall; broken shards orbiting on the Fallen
  const hy2 = hy - r * 0.48;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  if (!fallen) {
    ctx.shadowColor = GOLD; ctx.shadowBlur = 18;
    ctx.strokeStyle = crack > 0 ? `rgba(255,${230 - 160 * crack},${150 - 100 * crack},0.95)` : 'rgba(255,236,160,0.95)'; ctx.lineWidth = 0.1;
    const gaps = Math.floor(crack * 6);
    for (let i = 0; i < 12; i++) {
      if (i < gaps * 2 && i % 2 === 0) continue;
      const a0 = (i / 12) * Math.PI * 2, a1 = a0 + Math.PI / 6 - (crack > 0 ? 0.08 : 0);
      ctx.beginPath(); ctx.ellipse(hx, hy2, r * 0.42, r * 0.14, 0, a0, a1); ctx.stroke();
    }
    ctx.shadowBlur = 0;
    if (!crack) for (let i = 0; i < 12; i++) { // rays
      const a = (i / 12) * Math.PI * 2 + now * 0.4, l = r * (0.7 + 0.15 * Math.sin(now * 3 + i));
      ctx.strokeStyle = 'rgba(255,230,150,0.25)'; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.moveTo(hx + Math.cos(a) * r * 0.45, hy2 + Math.sin(a) * r * 0.2); ctx.lineTo(hx + Math.cos(a) * l * 1.4, hy2 + Math.sin(a) * l * 0.7); ctx.stroke();
    }
  } else {
    ctx.shadowColor = CRIMSON; ctx.shadowBlur = 14;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + now * (hot ? 1.4 : 0.7), ox = Math.cos(a) * r * 0.55, oy = Math.sin(a) * r * 0.2;
      ctx.strokeStyle = `rgba(255,${60 + 40 * Math.sin(now * 4 + i)},90,0.85)`; ctx.lineWidth = 0.08;
      ctx.beginPath(); ctx.ellipse(hx + ox, hy2 + oy - 0.1 * Math.sin(now * 2 + i), r * 0.16, r * 0.06, a, 0, Math.PI * 0.8); ctx.stroke();
    }
  }
  ctx.restore();
  orbiters(ctx, x, y, r, fallen, hot, now, false);
}

/** Behind the body: the Seraph's sun, god rays, a pillar of light and a turning seal; the Fallen's black sun,
 * a crimson corona, a mantle of dark flame and an inverted seal. */
function backdrop(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fallen: boolean, hot: boolean, now: number, crack: number) {
  const cx = x, cy = y - r * 0.85;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  if (!fallen) {
    const fade = 1 - crack;
    // a pillar of light from the sky
    // (a soft cone: narrow up high, widening onto it, feathered sides from stacked layers)
    const top = cy - 14, bot = y + r * 0.4;
    const pg = ctx.createLinearGradient(cx, top, cx, bot);
    pg.addColorStop(0, 'rgba(255,240,190,0)'); pg.addColorStop(0.55, `rgba(255,236,170,${0.06 * fade})`); pg.addColorStop(0.85, `rgba(255,236,170,${0.08 * fade})`); pg.addColorStop(1, 'rgba(255,236,170,0)');
    ctx.fillStyle = pg;
    for (const k of [1, 0.66, 0.36]) {
      const wt = r * 0.32 * k, wb = r * 1.15 * k;
      ctx.beginPath(); ctx.moveTo(cx - wt, top); ctx.lineTo(cx + wt, top); ctx.lineTo(cx + wb, bot); ctx.lineTo(cx - wb, bot); ctx.closePath(); ctx.fill();
    }
    // god rays turning slowly
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + now * 0.12, len = r * (3.4 + 1.3 * Math.sin(now * 1.3 + i * 2.1)) * (hot ? 1.2 : 1), w = 0.07 + 0.05 * (i % 3);
      const g = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, len);
      g.addColorStop(0, `rgba(255,240,190,${0.13 * fade})`); g.addColorStop(1, 'rgba(255,200,100,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, len, a - w, a + w); ctx.closePath(); ctx.fill();
    }
    // the sun behind it
    const sg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 2.3);
    sg.addColorStop(0, `rgba(255,250,225,${0.3 * fade})`); sg.addColorStop(0.35, `rgba(255,224,140,${0.16 * fade})`); sg.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(cx, cy, r * 2.3, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    seal(ctx, cx, cy, r * 1.75, now * 0.25, `rgba(255,220,130,${0.55 * fade})`, 12);
    seal(ctx, cx, cy, r * 1.25, -now * 0.4, `rgba(255,236,170,${0.4 * fade})`, 8);
  } else {
    // crimson corona around a black sun
    const cg = ctx.createRadialGradient(cx, cy, r * 1.0, cx, cy, r * 2.6);
    cg.addColorStop(0, `rgba(255,40,80,${hot ? 0.7 : 0.5})`); cg.addColorStop(0.3, 'rgba(160,10,50,0.3)'); cg.addColorStop(1, 'rgba(60,0,30,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, r * 2.6, 0, 7); ctx.fill();
    for (let i = 0; i < 14; i++) { // flares licking off the corona
      const a = (i / 14) * Math.PI * 2 - now * 0.3, l = r * (1.6 + 0.6 * Math.abs(Math.sin(now * 2.3 + i * 1.7))) * (hot ? 1.25 : 1);
      ctx.strokeStyle = `rgba(255,${50 + 40 * Math.sin(i)},90,0.35)`; ctx.lineWidth = 0.09;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 1.05, cy + Math.sin(a) * r * 1.05); ctx.quadraticCurveTo(cx + Math.cos(a + 0.15) * l * 0.85, cy + Math.sin(a + 0.15) * l * 0.85, cx + Math.cos(a + 0.05) * l, cy + Math.sin(a + 0.05) * l); ctx.stroke();
    }
    // a mantle of dark flame rising off its back
    for (let i = 0; i < 11; i++) {
      const a = -Math.PI / 2 + (i - 5) * 0.28, fl = 0.75 + 0.25 * Math.sin(now * 9 + i * 2.1);
      const fx0 = x + Math.cos(a) * r * 0.7, fy0 = y - r * 0.2 + Math.sin(a) * r * 0.5, h = r * (1.1 + 0.6 * fl) * (hot ? 1.4 : 1);
      const g = ctx.createLinearGradient(fx0, fy0, fx0, fy0 - h);
      g.addColorStop(0, `rgba(180,40,255,${0.4 * fl})`); g.addColorStop(0.5, `rgba(200,20,80,${0.3 * fl})`); g.addColorStop(1, 'rgba(60,0,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(fx0 - r * 0.2, fy0); ctx.quadraticCurveTo(fx0 + Math.sin(now * 6 + i) * r * 0.25, fy0 - h * 1.2, fx0 + r * 0.2, fy0); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#050002'; ctx.beginPath(); ctx.arc(cx, cy, r * 1.0, 0, 7); ctx.fill(); // the black sun
    ctx.strokeStyle = `rgba(255,70,110,${0.6 + 0.3 * Math.sin(now * 5)})`; ctx.lineWidth = 0.06; ctx.stroke();
    seal(ctx, cx, cy, r * 1.85, -now * 0.35, `rgba(255,50,90,${hot ? 0.6 : 0.4})`, 9);
  }
  ctx.restore();
}

/** Drawn over the fog (form 2 dims the field): the Fallen's corona, seal and eyes still show in the dark. */
export function drawAuraelGlow(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.aurael;
  if (!st || m.hidden || (st.phase !== 2 && !(st.act === 'fall' && st.fallT >= A.fall.slain + A.fall.crack))) return;
  const now = performance.now() / 1000, r = m.def.radius, hot = m.enraged;
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.08 - (st.act === 'paradise' ? 0.6 : 0), cx = x, cy = y - r * 0.85;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const cg = ctx.createRadialGradient(cx, cy, r * 0.95, cx, cy, r * 2.4);
  cg.addColorStop(0, `rgba(255,40,80,${hot ? 0.3 : 0.2})`); cg.addColorStop(0.35, 'rgba(140,10,50,0.1)'); cg.addColorStop(1, 'rgba(60,0,30,0)');
  ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, r * 2.4, 0, 7); ctx.fill();
  seal(ctx, cx, cy, r * 1.85, -now * 0.35, `rgba(255,50,90,${hot ? 0.3 : 0.18})`, 9);
  const hy = y - r * 0.82;
  ctx.fillStyle = hot ? '#ffd0d8' : '#ff4a6a';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * r * 0.1, hy, r * 0.06, r * 0.03, s * 0.25, 0, 7); ctx.fill(); }
  // Broken Halo shards fly far into the dark: keep them visible there
  ctx.lineCap = 'round';
  for (const s of st.shards) {
    ctx.strokeStyle = 'rgba(255,60,100,0.55)'; ctx.lineWidth = 0.3;
    ctx.beginPath(); ctx.arc(s.x, s.y, 0.45, s.spin, s.spin + Math.PI * 0.9); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,190,205,0.8)'; ctx.lineWidth = 0.08;
    ctx.beginPath(); ctx.arc(s.x, s.y, 0.45, s.spin, s.spin + Math.PI * 0.9); ctx.stroke();
  }
  ctx.restore();
}

/** A turning magic seal: two rings, rune ticks, and a star between them. */
function seal(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, rot: number, color: string, n: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, 0.92);
  ctx.strokeStyle = color; ctx.lineWidth = 0.045;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.88, 0, 7); ctx.stroke();
  for (let i = 0; i < n * 3; i++) { const a = (i / (n * 3)) * Math.PI * 2, l = i % 3 === 0 ? 0.78 : 0.84; ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * 0.88, Math.sin(a) * R * 0.88); ctx.lineTo(Math.cos(a) * R * l, Math.sin(a) * R * l); ctx.stroke(); }
  ctx.beginPath();
  for (let i = 0; i <= n; i++) { const a = (i * 2 * Math.PI * Math.floor(n / 2 - 1)) / n; const px = Math.cos(a) * R * 0.78, py = Math.sin(a) * R * 0.78; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
  ctx.globalAlpha *= 0.5; ctx.stroke();
  ctx.restore();
}

/** Feathers orbiting it (white and gold, or black and crimson); `back` draws the half behind the body. */
function orbiters(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fallen: boolean, hot: boolean, now: number, back: boolean) {
  const n = fallen ? 9 : 8, sp = fallen ? (hot ? 1.3 : 0.9) : 0.45;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + now * sp * (fallen ? -1 : 1);
    if ((Math.sin(a) < 0) !== back) continue;
    const ox = x + Math.cos(a) * r * 2.1, oy = y - r * 0.3 + Math.sin(a) * r * 0.75 + Math.sin(now * 2 + i) * 0.12;
    feather(ctx, ox, oy, a + Math.PI / 2 + Math.sin(now * 3 + i) * 0.3, r * 0.42, fallen ? '#1c0a12' : '#fffaf0', fallen ? '#ff2a4a' : GOLD, 0);
  }
}
