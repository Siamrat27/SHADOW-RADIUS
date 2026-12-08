// Nightmare-only boss skills: one per boss, used once it is in Bloodlust (Aurael: in its Fallen form).
// updateNightmare runs before the boss's own AI; while a skill holds the boss (`hold`), its AI is skipped.
// Also the Nightmare look: a dark-red aura and a turning ring of spikes under every boss.
import { audio } from '../audio';
import { MAP_SIZE, NM_SKILL, WRAITH } from './config';
import { PAL, fxDecal, fxExplode, fxFlash, fxGather, fxGhost, fxLight, fxPunch, fxRing, fxSlash, fxV } from './bossfx';
import { bossAtk } from './boss';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';

type Act = '' | 'titan' | 'maelstrom' | 'harvest' | 'orbit' | 'procession' | 'hellgate' | 'scales';
interface Phantom { x: number; y: number; ang: number; t: number; done: boolean }
interface Wall { ox: number; oy: number; dx: number; dy: number; s: number; gap: number; hit: boolean }
interface Gate { g: Monster; t: number; drakes: Monster[] }

export interface NmState {
  act: Act; step: string; t: number; cd: number; time: number;
  /** Shadow / centre of the skill. */
  sx: number; sy: number;
  ang: number; tick: number;
  phantoms: Phantom[];
  walls: Wall[]; wallsLeft: number;
  gates: Gate[];
  /** Scales: verdicts given so far, the side being judged next (+1 light / -1 dark), the flash after one. */
  verdict: number; side: number; flashT: number; flashSide: number;
}

const S = NM_SKILL;
const dmgOf = (m: Monster, w: World, mult: number) => Math.max(1, Math.round(bossAtk(m, w.stage) * mult));
const inMap = (v: number, pad = 1.5) => clamp(v, pad, MAP_SIZE - pad);

function state(m: Monster): NmState {
  if (!m.nm) m.nm = { act: '', step: '', t: 0, cd: S.first, time: 0, sx: m.x, sy: m.y, ang: 0, tick: 0, phantoms: [], walls: [], wallsLeft: 0, gates: [], verdict: 0, side: 1, flashT: 0, flashSide: 1 };
  return m.nm;
}

/** Whether the boss is free to start its Nightmare skill (not in the middle of its own attacks). */
function ready(w: World, m: Monster): boolean {
  switch (m.kind) {
    case 'juggernaut': return m.state === 'chase' || m.state === 'recover' || m.state === 'telegraph'; // in Bloodlust it chains Rampage, so it may cut in
    case 'warden': return m.beamT <= 0 && m.beamWarn <= 0; // (novaWarn can stick once Bloodlust starts: the spiral replaces Orb Nova)
    case 'reaper': return m.state === 'chase' && !m.veiled && !m.hidden;
    case 'sol': return m.state === 'chase' && !m.nova && !!m.partner && !m.partner.hidden && m.partner.hp > 0 && m.vuln <= 0;
    case 'wraith': return m.state === 'chase' && m.glideT <= 0 && m.glideWarn <= 0 && m.chainT <= 0 && m.sweepT <= 0 && m.sweepWarn <= 0;
    case 'pyre': return !!m.pyre && m.pyre.act === '' && !m.hidden && !w.monsters.some((o) => o.kind === 'gate' && o.hp > 0);
    case 'aurael': return !!m.aurael && m.aurael.act === '' && !m.hidden && !m.aurael.para;
    default: return false;
  }
}

/** Unlocked: Bloodlust (Aurael: its Fallen form). */
const unlocked = (m: Monster) => (m.kind === 'aurael' ? m.aurael?.phase === 2 : m.enraged);

const START: Partial<Record<string, Act>> = { juggernaut: 'titan', warden: 'maelstrom', reaper: 'harvest', sol: 'orbit', wraith: 'procession', pyre: 'hellgate', aurael: 'scales' };

/** Runs the boss's Nightmare skill. Returns true while the skill holds the boss (its own AI is skipped). */
export function updateNightmare(w: World, m: Monster, dt: number): boolean {
  if (m.kind === 'luna') return m.link?.nm?.act === 'orbit'; // Sol moves both twins
  if (m.kind === 'mirth' || !START[m.kind]) return false;
  const st = state(m);
  st.flashT -= dt;
  updateWalls(w, m, st, dt);
  updateGates(w, st, dt);
  if (st.act === '') {
    if (!unlocked(m)) return false;
    if (m.kind === 'pyre' && st.gates.length) return false; // the gates have to be shut first
    if ((st.cd -= dt) > 0 || !ready(w, m)) return false;
    begin(w, m, st, START[m.kind]!);
  }
  switch (st.act) {
    case 'titan': return titan(w, m, st, dt);
    case 'maelstrom': return maelstrom(w, m, st, dt);
    case 'harvest': return harvest(w, m, st, dt);
    case 'orbit': return orbit(w, m, st, dt);
    case 'procession': return procession(w, m, st, dt);
    case 'hellgate': return hellgate(w, m, st, dt);
    case 'scales': return scales(w, m, st, dt);
  }
  return false;
}

function begin(w: World, m: Monster, st: NmState, act: Act) {
  const p = w.p;
  st.act = act; st.time = 0; st.tick = 0;
  const name: Record<string, string> = { titan: 'TITAN FALL', maelstrom: 'MAELSTROM', harvest: 'PHANTOM HARVEST', orbit: 'BINARY ORBIT', procession: 'PALE PROCESSION', hellgate: 'HELLGATE', scales: 'SCALES OF JUDGMENT' };
  w.banner = { text: name[act], sub: '', color: '#ff2a4a', life: 1.8 };
  audio.sfx('roar', 2);
  switch (act) {
    case 'titan': st.step = 'rise'; st.t = S.titan.rise; break;
    case 'maelstrom': st.step = 'windup'; st.t = S.maelstrom.windup; break;
    case 'harvest': {
      st.step = 'cast'; st.t = S.harvest.cast;
      st.sx = p.x; st.sy = p.y;
      break;
    }
    case 'orbit': {
      const O = S.orbit, pad = O.R + O.wobble + 1.5;
      st.step = 'move'; st.t = O.move;
      st.sx = clamp(p.x, pad, MAP_SIZE - pad); st.sy = clamp(p.y, pad, MAP_SIZE - pad);
      st.ang = Math.atan2(m.y - st.sy, m.x - st.sx);
      st.phantoms = [{ x: m.x, y: m.y, ang: 0, t: 0, done: false }, { x: m.partner!.x, y: m.partner!.y, ang: 0, t: 0, done: false }]; // where the twins started
      break;
    }
    case 'procession': st.step = 'cast'; st.t = S.procession.cast; st.wallsLeft = S.procession.walls; st.ang = Math.random() * Math.PI * 2; st.side = 0; break; // one heading for the whole procession
    case 'hellgate': {
      st.step = 'cast'; st.t = S.hellgate.cast;
      const a = Math.random() * Math.PI * 2, D = S.hellgate.dist;
      st.phantoms = [0, 1].map((i) => ({ x: inMap(p.x + Math.cos(a + i * Math.PI) * D, 3), y: inMap(p.y + Math.sin(a + i * Math.PI) * D, 3), ang: 0, t: 0, done: false }));
      break;
    }
    case 'scales': {
      st.step = 'cast'; st.t = S.scales.cast;
      st.sx = m.x; st.sy = m.y; st.ang = Math.random() * Math.PI; st.verdict = 0;
      break;
    }
  }
}

function end(st: NmState, cd: number) { st.act = ''; st.step = ''; st.cd = cd; st.phantoms = []; }

// ------------------------------------------------------------------ Juggernaut — Titan Fall
function titan(w: World, m: Monster, st: NmState, dt: number): boolean {
  const T = S.titan, p = w.p;
  st.t -= dt;
  if (st.step === 'rise') {
    if (Math.random() < 0.6) fxV(w.fx, 'smoke', m.x + rand(-1.2, 1.2), m.y + 1, { vx: rand(-1, 1), vy: -rand(0.5, 1.5), life: rand(0.6, 1), size: rand(0.4, 0.7), grow: 0.6, drag: 0.8, pal: PAL.steel });
    if (st.t <= 0) {
      fxGhost(w.fx, m.x, m.y, m.def.radius * 1.3, '#ff6a2a', 0.4);
      fxRing(w.fx, m.x, m.y, 4, '#ffb347', 0.5, 0.2);
      w.shake = Math.max(w.shake, 0.3);
      audio.sfx('dash');
      m.hidden = true; st.sx = m.x; st.sy = m.y;
      st.step = 'track'; st.t = T.track;
    }
  } else if (st.step === 'track') {
    // the shadow hunts you
    const dx = p.x - st.sx, dy = p.y - st.sy, d = Math.hypot(dx, dy);
    const v = Math.min(d, T.trackSpeed * dt);
    if (d > 0) { st.sx += (dx / d) * v; st.sy += (dy / d) * v; }
    if (st.t <= 0) { st.step = 'lock'; st.t = T.lock; audio.sfx('warning'); }
  } else if (st.step === 'lock') {
    if (st.t <= 0) {
      // lands
      m.x = st.sx; m.y = st.sy; m.hidden = false;
      if (Math.hypot(p.x - m.x, p.y - m.y) < T.r + PR) w.hurtPlayer(dmgOf(m, w, T.mult), m.x, m.y, true);
      fxExplode(w.fx, m.x, m.y, T.r, 'fire', { debris: 18, smoke: 12, sparks: 30, up: 1 });
      fxDecal(w.fx, m.x, m.y, T.r, 'crack', '#ff5a2a', 9);
      fxRing(w.fx, m.x, m.y, T.r + 1.5, '#ffb347', 0.6, 0.3);
      fxPunch(w.fx, 0.8);
      w.shake = Math.max(w.shake, 0.9);
      audio.sfx('slam');
      // rock shards in a star
      const a0 = Math.random() * Math.PI * 2;
      for (let i = 0; i < T.shards; i++) {
        const a = a0 + (i / T.shards) * Math.PI * 2;
        w.acids.push({ x: m.x + Math.cos(a) * m.def.radius, y: m.y + Math.sin(a) * m.def.radius, vx: Math.cos(a) * T.shardSpeed, vy: Math.sin(a) * T.shardSpeed, dist: 0, maxDist: T.shardDist, dmg: dmgOf(m, w, T.shardMult), radius: T.shardR, color: '#ff8a3a' });
      }
      st.step = 'recover'; st.t = T.recover;
    }
  } else if (st.t <= 0) { m.state = 'chase'; m.dashLeft = 0; end(st, T.cd); return false; }
  return true;
}

// ------------------------------------------------------------------ Warden — Maelstrom
function maelstrom(w: World, m: Monster, st: NmState, dt: number): boolean {
  const M = S.maelstrom, p = w.p;
  st.t -= dt;
  m.faceX = p.x - m.x; m.faceY = p.y - m.y;
  if (st.step === 'windup') {
    fxGather(w.fx, m.x, m.y, 4, 'void', 3);
    if (st.t <= 0) { st.step = 'pull'; st.t = M.time; st.ang = Math.random() * Math.PI * 2; fxRing(w.fx, m.x, m.y, 6, '#a868ff', 0.6, 0.3); audio.sfx('boom'); }
    return true;
  }
  if (st.t <= 0) { fxRing(w.fx, m.x, m.y, 5, '#d8b0ff', 0.5, 0.2); end(st, M.cd); return false; }
  // the pull (a dash still breaks free)
  const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy) || 0.001;
  const touch = m.def.radius + PR + 0.15;
  if (d > touch) {
    const v = Math.min(d - touch, M.pull * dt);
    p.x = clamp(p.x + (dx / d) * v, PR, MAP_SIZE - PR); p.y = clamp(p.y + (dy / d) * v, PR, MAP_SIZE - PR);
  } else w.hurtPlayer(dmgOf(m, w, M.touchMult), m.x, m.y, true);
  // swirling debris into the hole
  if (Math.random() < 0.7) {
    const a = Math.random() * Math.PI * 2, r = rand(4, 8);
    fxV(w.fx, 'glow', m.x + Math.cos(a) * r, m.y + Math.sin(a) * r, { vx: -Math.cos(a) * 5 - Math.sin(a) * 3, vy: -Math.sin(a) * 5 + Math.cos(a) * 3, life: 0.7, size: rand(0.12, 0.22), drag: 0.3, pal: PAL.void });
  }
  // spiral arms of orbs
  st.ang += M.spin * dt;
  if ((st.tick -= dt) <= 0) {
    st.tick = M.every;
    for (let k = 0; k < M.arms; k++) {
      const a = st.ang + (k / M.arms) * Math.PI * 2;
      w.acids.push({ x: m.x + Math.cos(a) * m.def.radius, y: m.y + Math.sin(a) * m.def.radius, vx: Math.cos(a) * M.orbSpeed, vy: Math.sin(a) * M.orbSpeed, dist: 0, maxDist: M.orbDist, dmg: dmgOf(m, w, M.orbMult), radius: M.orbR, color: '#b07aff' });
    }
  }
  return true;
}

// ------------------------------------------------------------------ Reaper — Phantom Harvest
function harvest(w: World, m: Monster, st: NmState, dt: number): boolean {
  const H = S.harvest, p = w.p;
  st.t -= dt;
  if (st.step === 'cast') {
    st.sx = p.x; st.sy = p.y; // follows you while it calls them
    if (st.t <= 0) {
      const a0 = Math.floor(Math.random() * 4) * (Math.PI / 2) + Math.PI / 4 * (Math.random() < 0.5 ? 1 : 0);
      st.phantoms = [0, 1, 2, 3].map((i) => {
        const a = a0 + i * (Math.PI / 2); // clockwise on screen (y points down)
        const x = st.sx + Math.cos(a) * H.dist, y = st.sy + Math.sin(a) * H.dist;
        fxGhost(w.fx, x, y, 1.1, '#6ff0e0', 0.5);
        return { x, y, ang: a + Math.PI, t: H.windup + i * H.stagger, done: false };
      });
      audio.sfx('vanish');
      st.step = 'slash'; st.t = H.windup + 3 * H.stagger + 0.5;
    }
    return true;
  }
  for (const ph of st.phantoms) {
    if (ph.done || (ph.t -= dt) > 0) continue;
    ph.done = true;
    fxSlash(w.fx, ph.x, ph.y, ph.ang, H.r, H.half * 2, '#6ff0e0', 0.3, 0.6);
    audio.sfx('slash');
    const dx = p.x - ph.x, dy = p.y - ph.y, d = Math.hypot(dx, dy);
    let da = Math.atan2(dy, dx) - ph.ang;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (d < H.r + PR && (Math.abs(da) < H.half || d < 0.9)) w.hurtPlayer(dmgOf(m, w, H.mult), ph.x, ph.y, true);
  }
  if (st.t <= 0) { end(st, H.cd); return false; }
  return true;
}

// ------------------------------------------------------------------ Twins — Binary Orbit
function orbit(w: World, m: Monster, st: NmState, dt: number): boolean {
  const O = S.orbit, luna = m.partner;
  if (!luna || luna.hp <= 0) { end(st, O.cd); return false; }
  st.t -= dt;
  const R = O.R + O.wobble * Math.sin(st.time * 1.3);
  const sx = st.sx + Math.cos(st.ang) * R, sy = st.sy + Math.sin(st.ang) * R;
  const lx = st.sx - Math.cos(st.ang) * R, ly = st.sy - Math.sin(st.ang) * R;
  if (st.step === 'move') {
    const k = 1 - Math.max(0, st.t) / O.move, e = k * k * (3 - 2 * k);
    const [a, b] = st.phantoms;
    m.x = a.x + (sx - a.x) * e; m.y = a.y + (sy - a.y) * e;
    luna.x = b.x + (lx - b.x) * e; luna.y = b.y + (ly - b.y) * e;
    if (st.t <= 0) { st.step = 'spin'; st.t = O.time; audio.sfx('boom'); fxRing(w.fx, st.sx, st.sy, O.R + 1, '#ffb02a', 0.6, 0.25); }
    return true;
  }
  st.time += dt;
  st.ang += O.spin * dt;
  m.x = sx; m.y = sy; luna.x = lx; luna.y = ly;
  m.faceX = -Math.cos(st.ang); m.faceY = -Math.sin(st.ang);
  luna.faceX = -m.faceX; luna.faceY = -m.faceY;
  // the tether burns whoever touches it (dash through it)
  const p = w.p, ux = lx - sx, uy = ly - sy, L2 = ux * ux + uy * uy || 1;
  const k = clamp(((p.x - sx) * ux + (p.y - sy) * uy) / L2, 0, 1);
  const d = Math.hypot(p.x - (sx + ux * k), p.y - (sy + uy * k));
  if ((st.tick -= dt) <= 0 && d < O.width + PR) { st.tick = O.tick; w.burnPlayer(dmgOf(m, w, O.mult)); }
  if (Math.random() < 0.8) {
    const t = Math.random();
    fxV(w.fx, 'ember', sx + ux * t, sy + uy * t, { vx: rand(-0.6, 0.6), vy: -rand(0.8, 2), life: rand(0.4, 0.7), size: rand(0.04, 0.07), drag: 0.5, pal: t < 0.5 ? PAL.fire : PAL.ice });
  }
  if (st.t <= 0) { end(st, O.cd); return false; }
  return true;
}

// ------------------------------------------------------------------ Wraith — Pale Procession
function procession(w: World, m: Monster, st: NmState, dt: number): boolean {
  const P = S.procession;
  st.t -= dt;
  w.lightCap = Math.min(w.lightCap, WRAITH.bloodlust.light); // the dark stays while it calls them
  if (st.t > 0) return true;
  if (st.wallsLeft > 0) {
    st.wallsLeft--;
    const p = w.p, dx = Math.cos(st.ang), dy = Math.sin(st.ang);
    // each gap well away from the last one
    let gap = rand(-5, 5);
    for (let i = 0; i < 8 && Math.abs(gap - st.side) < 3; i++) gap = rand(-5, 5);
    st.side = gap;
    st.walls.push({ ox: p.x - dx * P.start, oy: p.y - dy * P.start, dx, dy, s: 0, gap, hit: false });
    audio.sfx('vanish');
    st.t = P.every;
    return st.wallsLeft > 0;
  }
  end(st, P.cd);
  return false;
}

function updateWalls(w: World, m: Monster, st: NmState, dt: number) {
  if (!st.walls.length) return;
  const P = S.procession, p = w.p;
  for (const wl of st.walls) {
    wl.s += P.speed * dt;
    const rx = p.x - wl.ox, ry = p.y - wl.oy;
    const along = rx * wl.dx + ry * wl.dy - wl.s, u = -rx * wl.dy + ry * wl.dx;
    if (!wl.hit && Math.abs(along) < 0.45 + PR && Math.abs(u) < P.len / 2 && Math.abs(u - wl.gap) > P.gap / 2) {
      if (w.hurtPlayer(dmgOf(m, w, P.mult), p.x - wl.dx, p.y - wl.dy, true)) wl.hit = true;
    }
  }
  st.walls = st.walls.filter((wl) => wl.s < P.start * 2 + 2);
}

// ------------------------------------------------------------------ Pyre — Hellgate
function hellgate(w: World, m: Monster, st: NmState, dt: number): boolean {
  st.t -= dt;
  for (const ph of st.phantoms) fxGather(w.fx, ph.x, ph.y, 2, 'fire', 2);
  if (st.t <= 0) {
    for (const ph of st.phantoms) {
      const g = w.spawn('gate', { x: ph.x, y: ph.y });
      if (!g) continue;
      g.lockX = ph.x; g.lockY = ph.y;
      st.gates.push({ g, t: 1.2, drakes: [] });
      fxExplode(w.fx, ph.x, ph.y, 1.6, 'fire', { debris: 6, smoke: 6, sparks: 20, up: 0.6 });
      fxLight(w.fx, ph.x, ph.y, 5, '#ff5a1a', 0.8, 0.6);
    }
    w.shake = Math.max(w.shake, 0.5);
    audio.sfx('boom');
    end(st, S.hellgate.cd);
  }
  return false; // it keeps fighting while the gates open
}

function updateGates(w: World, st: NmState, dt: number) {
  if (!st.gates.length) return;
  const G = S.hellgate;
  st.gates = st.gates.filter((gt) => gt.g.hp > 0 && w.monsters.includes(gt.g));
  for (const gt of st.gates) {
    gt.g.x = gt.g.lockX; gt.g.y = gt.g.lockY;
    gt.drakes = gt.drakes.filter((d) => d.hp > 0 && w.monsters.includes(d));
    if ((gt.t -= dt) > 0 || gt.drakes.length >= G.max) continue;
    gt.t = G.every;
    const a = Math.random() * Math.PI * 2;
    const d = w.spawn('drake', { x: inMap(gt.g.x + Math.cos(a) * 1.4), y: inMap(gt.g.y + Math.sin(a) * 1.4) });
    if (d) { gt.drakes.push(d); fxExplode(w.fx, d.x, d.y, 1, 'fire', { debris: 0, smoke: 4, sparks: 12, up: 0.4 }); }
  }
}

/** A Hellgate (the monster): a burning ring with a hole into the fire. */
export function drawGate(ctx: CanvasRenderingContext2D, m: Monster) {
  const t = performance.now() / 1000, r = m.def.radius, f = m.flash > 0;
  const g = ctx.createRadialGradient(m.x, m.y, 0.1, m.x, m.y, r * 1.6);
  g.addColorStop(0, '#ffe9a0'); g.addColorStop(0.35, '#ff6a1a'); g.addColorStop(0.7, 'rgba(120,10,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, r * 1.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#120202'; ctx.beginPath(); ctx.ellipse(m.x, m.y, r * 0.62, r * 0.8, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = f ? '#fff' : '#ffb347'; ctx.lineWidth = 0.12;
  ctx.beginPath(); ctx.ellipse(m.x, m.y, r * 0.7, r * 0.9, 0, 0, 7); ctx.stroke();
  // runes turning round it
  ctx.fillStyle = '#ff5a1a';
  for (let i = 0; i < 8; i++) {
    const a = t * 1.2 + (i / 8) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(m.x + Math.cos(a) * r * 1.15, m.y + Math.sin(a) * r * 1.15, 0.08, 0, 7); ctx.fill();
  }
  // its HP
  const k = Math.max(0, m.hp / m.maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(m.x - 0.8, m.y - r - 0.55, 1.6, 0.16);
  ctx.fillStyle = '#ff7a1a'; ctx.fillRect(m.x - 0.8, m.y - r - 0.55, 1.6 * k, 0.16);
}

// ------------------------------------------------------------------ Aurael — Scales of Judgment
function scales(w: World, m: Monster, st: NmState, dt: number): boolean {
  const J = S.scales, p = w.p;
  st.t -= dt;
  if (st.step === 'cast') {
    fxGather(w.fx, st.sx, st.sy, 3, 'holy', 3);
    if (st.t <= 0) { st.step = 'turn'; st.t = J.time; st.time = 0; audio.sfx('boom'); fxRing(w.fx, st.sx, st.sy, 8, '#ffd96a', 0.7, 0.25); }
    return false;
  }
  st.time += dt;
  st.ang += J.spin * dt;
  const next = J.at[st.verdict];
  if (next !== undefined) {
    if (st.step === 'turn' && st.time >= next - J.warn) {
      // first verdict judges your side; the rest are a coin toss
      st.side = st.verdict === 0 ? sideOf(st, p.x, p.y) : Math.random() < 0.5 ? 1 : -1;
      st.step = 'warn';
      w.banner = { text: st.side > 0 ? 'LIGHT IS JUDGED' : 'DARK IS JUDGED', sub: st.side > 0 ? 'STAND IN THE DARK' : 'STAND IN THE LIGHT', color: st.side > 0 ? '#ffd96a' : '#b06bff', life: J.warn + 0.3 };
      audio.sfx('warning');
    } else if (st.step === 'warn' && st.time >= next) {
      st.step = 'turn'; st.verdict++;
      st.flashT = 0.5; st.flashSide = st.side;
      fxFlash(w.fx, st.side > 0 ? '#fff3c0' : '#2a0a30', 0.35);
      fxPunch(w.fx, 0.5);
      audio.sfx('slam');
      if (sideOf(st, p.x, p.y) === st.side && Math.hypot(p.x - st.sx, p.y - st.sy) < J.reach) w.hurtPlayer(dmgOf(m, w, J.mult), st.sx, st.sy, false);
    }
  }
  if (st.t <= 0) { end(st, J.cd); return false; }
  return false;
}

const sideOf = (st: NmState, x: number, y: number) => (Math.cos(st.ang) * (y - st.sy) - Math.sin(st.ang) * (x - st.sx) >= 0 ? 1 : -1);

// ------------------------------------------------------------------ drawing
/** Under the bosses: the Nightmare aura and every ground telegraph. */
export function drawNmGround(ctx: CanvasRenderingContext2D, m: Monster) {
  const t = performance.now() / 1000;
  if (!m.hidden && !m.veiled) {
    // the Nightmare look: dark-red pulse and a slowly turning ring of spikes
    const r = m.def.radius, pulse = 0.5 + 0.5 * Math.sin(t * 3 + m.id);
    const g = ctx.createRadialGradient(m.x, m.y + r * 0.3, r * 0.4, m.x, m.y + r * 0.3, r * 2.3);
    g.addColorStop(0, `rgba(140,0,20,${0.35 + 0.15 * pulse})`); g.addColorStop(0.6, 'rgba(90,0,10,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y + r * 0.3, r * 2.3, 0, 7); ctx.fill();
    const R = r * 1.55, n = 14, rot = t * (m.enraged ? 0.9 : 0.4);
    ctx.strokeStyle = `rgba(255,40,60,${0.35 + 0.25 * pulse})`; ctx.lineWidth = 0.06;
    ctx.beginPath();
    for (let i = 0; i <= n * 2; i++) {
      const a = rot + (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? R + 0.32 : R;
      const x = m.x + Math.cos(a) * rr, y = m.y + r * 0.3 + Math.sin(a) * rr * 0.55;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  const st = m.nm;
  if (!st) return;
  if (st.act === 'titan' && (st.step === 'track' || st.step === 'lock')) {
    const T = S.titan, k = st.step === 'lock' ? 1 - st.t / T.lock : 0;
    ctx.fillStyle = `rgba(0,0,0,${0.35 + 0.3 * k})`;
    ctx.beginPath(); ctx.ellipse(st.sx, st.sy, T.r * (0.6 + 0.4 * k), T.r * (0.35 + 0.25 * k), 0, 0, 7); ctx.fill();
    ctx.strokeStyle = st.step === 'lock' ? '#ff2a2a' : 'rgba(255,90,40,0.6)'; ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.arc(st.sx, st.sy, T.r, 0, 7); ctx.stroke();
    if (st.step === 'lock') { ctx.fillStyle = `rgba(255,30,30,${0.15 + 0.25 * k})`; ctx.beginPath(); ctx.arc(st.sx, st.sy, T.r * k, 0, 7); ctx.fill(); }
  }
  if (st.act === 'maelstrom') {
    const k = st.step === 'windup' ? 1 - st.t / S.maelstrom.windup : 1;
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(168,104,255,${0.18 * k})`; ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.arc(m.x, m.y, m.def.radius + 1 + ((t * 3 + i * 1.5) % 6), 0, 7); ctx.stroke();
    }
  }
  if (st.act === 'harvest' && st.step === 'slash') {
    const H = S.harvest;
    for (const ph of st.phantoms) {
      if (ph.done) continue;
      const k = clamp(1 - ph.t / (H.windup + 3 * H.stagger), 0, 1), soon = ph.t < 0.35;
      ctx.fillStyle = soon ? 'rgba(255,60,80,0.32)' : `rgba(111,240,224,${0.08 + 0.14 * k})`;
      ctx.beginPath(); ctx.moveTo(ph.x, ph.y); ctx.arc(ph.x, ph.y, H.r, ph.ang - H.half, ph.ang + H.half); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = soon ? '#ff4a5a' : 'rgba(111,240,224,0.6)'; ctx.lineWidth = 0.06; ctx.stroke();
    }
  }
  if (st.act === 'orbit') {
    const O = S.orbit, R = O.R + O.wobble;
    ctx.strokeStyle = 'rgba(255,176,42,0.35)'; ctx.lineWidth = 0.08; ctx.setLineDash([0.4, 0.3]);
    ctx.beginPath(); ctx.arc(st.sx, st.sy, R, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }
  if (st.act === 'hellgate') {
    const k = 1 - st.t / S.hellgate.cast;
    for (const ph of st.phantoms) {
      ctx.strokeStyle = `rgba(255,90,26,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.1;
      ctx.beginPath(); ctx.arc(ph.x, ph.y, 1.6 * k, 0, 7); ctx.stroke();
    }
  }
}

/** Above the fog: phantoms, the tether, the procession, the scales. */
export function drawNmAir(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.nm, t = performance.now() / 1000;
  if (!st) return;
  if (st.act === 'harvest' && st.step === 'slash') {
    for (const ph of st.phantoms) {
      if (ph.done) continue;
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = '#0c1a1c';
      ctx.beginPath(); ctx.arc(ph.x, ph.y - 0.3, 0.55, Math.PI, 0); ctx.lineTo(ph.x + 0.6, ph.y + 0.6); ctx.lineTo(ph.x - 0.6, ph.y + 0.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6ff0e0'; ctx.beginPath(); ctx.arc(ph.x - 0.15, ph.y - 0.35, 0.07, 0, 7); ctx.arc(ph.x + 0.15, ph.y - 0.35, 0.07, 0, 7); ctx.fill();
      ctx.strokeStyle = '#bfe8ff'; ctx.lineWidth = 0.08;
      ctx.beginPath(); ctx.arc(ph.x, ph.y, 0.95, ph.ang - 0.9, ph.ang + 0.3); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  if (st.act === 'orbit' && st.step === 'spin' && m.partner) {
    const a = m, b = m.partner;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,120,30,0.35)'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = '#ffe9a0'; ctx.lineWidth = 0.22 + 0.06 * Math.sin(t * 20);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.restore();
  }
  if (st.walls.length) {
    const P = S.procession;
    for (const wl of st.walls) {
      const cx = wl.ox + wl.dx * wl.s, cy = wl.oy + wl.dy * wl.s, px = -wl.dy, py = wl.dx;
      for (let u = -P.len / 2; u <= P.len / 2; u += 0.85) {
        if (Math.abs(u - wl.gap) < P.gap / 2) continue;
        const bob = Math.sin(t * 4 + u) * 0.08, x = cx + px * u, y = cy + py * u + bob;
        ctx.fillStyle = 'rgba(200,230,255,0.55)';
        ctx.beginPath(); ctx.arc(x, y - 0.15, 0.3, Math.PI, 0); ctx.lineTo(x + 0.3, y + 0.35); ctx.lineTo(x, y + 0.2); ctx.lineTo(x - 0.3, y + 0.35); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#0a1418'; ctx.fillRect(x - 0.12, y - 0.2, 0.06, 0.06); ctx.fillRect(x + 0.06, y - 0.2, 0.06, 0.06);
      }
      // the lantern over the gap
      const lx = cx + px * wl.gap, ly = cy + py * wl.gap;
      const g = ctx.createRadialGradient(lx, ly, 0.05, lx, ly, P.gap * 0.8);
      g.addColorStop(0, 'rgba(255,240,170,0.75)'); g.addColorStop(1, 'rgba(255,220,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, P.gap * 0.8, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffe9a0'; ctx.beginPath(); ctx.arc(lx, ly - 0.2, 0.14, 0, 7); ctx.fill();
    }
  }
  if (st.act === 'scales' && st.step !== 'cast') {
    const J = S.scales, c = Math.cos(st.ang), s = Math.sin(st.ang);
    for (const side of [1, -1]) {
      const warn = st.step === 'warn' && st.side === side, flash = st.flashT > 0 && st.flashSide === side;
      const base = side > 0 ? '255,217,106' : '120,40,170';
      const a = flash ? 0.45 * (st.flashT / 0.5) : warn ? 0.12 + 0.12 * (0.5 + 0.5 * Math.sin(t * 18)) : 0.06;
      ctx.fillStyle = `rgba(${base},${a})`;
      ctx.beginPath(); ctx.moveTo(st.sx, st.sy);
      // the half-disc on this side of the line (normal = (-s, c) for +1)
      const a0 = st.ang + (side > 0 ? 0 : Math.PI);
      ctx.arc(st.sx, st.sy, J.reach, a0, a0 + Math.PI); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#fff3c0'; ctx.lineWidth = 0.14;
    ctx.beginPath(); ctx.moveTo(st.sx - c * J.reach, st.sy - s * J.reach); ctx.lineTo(st.sx + c * J.reach, st.sy + s * J.reach); ctx.stroke();
    ctx.fillStyle = '#ffd96a'; ctx.beginPath(); ctx.arc(st.sx, st.sy, 0.3, 0, 7); ctx.fill();
  }
}

/** Nightmare rim: a faint crimson halo round the boss (`k` scales its strength). */
export function drawNmRim(ctx: CanvasRenderingContext2D, m: Monster, k = 1) {
  if (!m.def.boss || m.hidden || m.veiled) return;
  const r = m.def.radius, t = performance.now() / 1000;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(m.x, m.y, r * 0.7, m.x, m.y, r * 1.35);
  g.addColorStop(0, 'rgba(255,20,40,0)'); g.addColorStop(0.6, `rgba(255,20,40,${(0.12 + 0.06 * Math.sin(t * 4)) * k})`); g.addColorStop(1, 'rgba(255,20,40,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, r * 1.35, 0, 7); ctx.fill();
  ctx.restore();
}

/** The boss-bar status line while a Nightmare skill runs (null otherwise). */
export function nmStatus(m: Monster): { text: string; f: number; color: string } | null {
  const st = m.nm;
  if (!st) return null;
  const gates = st.gates.length;
  switch (st.act) {
    case 'titan': return { text: 'TITAN FALL', f: st.step === 'track' ? st.t / S.titan.track : 0, color: '#ff8a3a' };
    case 'maelstrom': return { text: `MAELSTROM · ${Math.max(0, st.t).toFixed(1)}s`, f: st.step === 'pull' ? st.t / S.maelstrom.time : 1, color: '#b07aff' };
    case 'harvest': return { text: 'PHANTOM HARVEST', f: st.phantoms.filter((p) => !p.done).length / 4, color: '#6ff0e0' };
    case 'orbit': return { text: `BINARY ORBIT · ${Math.max(0, st.step === 'spin' ? st.t : S.orbit.time).toFixed(1)}s`, f: st.step === 'spin' ? st.t / S.orbit.time : 1, color: '#ffb02a' };
    case 'scales': return { text: `SCALES OF JUDGMENT · ${st.verdict} / ${S.scales.at.length}`, f: 1 - st.verdict / S.scales.at.length, color: '#ffd96a' };
  }
  if (gates) return { text: `HELLGATE · ${gates} OPEN · SHOOT THEM SHUT`, f: gates / 2, color: '#ff7a1a' };
  if (st.walls.length) return { text: 'PALE PROCESSION', f: st.walls.length / S.procession.walls, color: '#bfe8ff' };
  return null;
}

/** Boss died: its gates close with it. */
export function nmBossDown(w: World, m: Monster) {
  const st = m.nm;
  for (const o of w.monsters) if (o.kind === 'gate') { o.hp = 0; fxExplode(w.fx, o.x, o.y, 1.2, 'fire', { debris: 0, smoke: 6, sparks: 14, up: 0.4 }); }
  if (st) { st.walls = []; st.gates = []; st.act = ''; }
  m.hidden = false;
}
