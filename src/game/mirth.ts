// Stage 7 boss — Mirthmaker, the King of Games. It can't be hurt: its 4 HP are 4 cards, and you break one
// by beating it at a game.
//   House Rules (passive): immune to everything; shots at it are batted away.
//   Games 1–3, in a random order:
//     Floor Dance — patterns light up on the board and blow a moment later; survive long enough.
//     Shell Game  — the card goes under a hat, the hats shuffle, shoot the right one (3 rounds).
//     Hot Potato  — a bomb sticks to you; shoot the boss to pass it back before the fuse runs out.
//   Last card, "All In": dance + potato, dance + shell, then a final dance — and it cheats every few seconds.
// The fight happens on a square board in the middle of the map; you can't leave it until the game is over.
import { audio } from '../audio';
import { MAP_SIZE, MIRTH } from './config';
import { bossAtk } from './boss';
import { PAL, fxExplode, fxFlash, fxGhost, fxLight, fxPunch, fxRing, fxV, tint } from './bossfx';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';

type GameId = 'dance' | 'shell' | 'potato' | 'copy';
const NAMES: Record<GameId, string> = { dance: 'FLOOR DANCE', shell: 'SHELL GAME', potato: 'HOT POTATO', copy: 'COPYCAT' };
const GAME_COLOR: Record<GameId | 'allin', string> = { dance: '#ff5ad8', shell: '#ffd23c', potato: '#ff8a3a', copy: '#4fe0ff', allin: '#ff2a4a' };
/** The roulette wheel's slices (Nightmare adds Copycat). */
const wheelOf = (st: MirthState): (GameId | 'allin')[] => (st.order.includes('copy') ? ['dance', 'shell', 'potato', 'copy', 'allin'] : ['dance', 'shell', 'potato', 'allin']);
const PAD_COLORS = ['#ff4fd8', '#b06bff', '#ffd23c', '#4fe0ff', '#7dffb0', '#ff8a3a', '#ff5a7a', '#8fb8ff', '#f4f0a0'];
const TILE_COLORS = ['#ff4fd8', '#b06bff', '#ffd23c', '#4fe0ff'];

/** A shower of spinning confetti (visual only). */
function confetti(w: World, x: number, y: number, n: number, speed = 7, colors = TILE_COLORS) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = rand(speed * 0.3, speed);
    fxV(w.fx, 'shard', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.4, life: rand(0.7, 1.3), size: rand(0.08, 0.15), drag: 2.2, vr: rand(-16, 16), pal: tint(colors[i % colors.length]) });
  }
}

interface Move { name: string; tiles: Uint8Array; delay: number; t: number; warn: number; boom: number; fired: boolean; color: string }
interface Dance { t: number; el: number; goal: number; next: number; moves: Move[]; light: boolean; final: boolean; finale: number }
interface Round { hats: number; swaps: number; time: number; fake?: boolean }
interface Hat { slot: number; from: number; to: number; arc: number; real: boolean; fake: boolean; alive: boolean; lift: number }
interface Shell {
  rounds: Round[]; round: number; slots: number; hats: Hat[];
  phase: 'show' | 'shuffle' | 'pick' | 'reveal'; t: number;
  swapsLeft: number; swapT: number; swapDur: number; fakeDone: boolean;
  won: boolean; cardT: number;
  /** Misses in a row on this round, and the round as it's played after easing for them. */
  fails: number; cur: Round;
}
interface Bomb { holder: 'player' | 'boss' | 'fly'; to: 'player' | 'boss'; t: number; max: number; x: number; y: number; fx: number; fy: number }
interface Decoy { x: number; y: number; alive: boolean; t: number }
interface Potato { passes: number; need: number; bomb: Bomb; hopT: number; decoys: Decoy[]; fanAng: number; cardT: number }
/** Copycat: the pad sequence to repeat. `on`: pad lit right now (shown / stepped / blown) and how. */
interface Copy {
  round: number; seq: number[]; idx: number; phase: 'show' | 'input' | 'pause'; t: number;
  pad: number; dwell: number; armed: boolean; cardT: number;
  on: { pad: number; t: number; kind: 'show' | 'ok' | 'bad' }[];
}

export interface MirthState {
  /** Board centre and its top-left corner. */
  cx: number; cy: number; ox: number; oy: number;
  phase: 'intro' | 'roulette' | 'play' | 'won' | 'break';
  t: number;
  /** Games 1–3 in this fight's (random) order, and how many have been played. */
  order: GameId[]; played: number;
  next: GameId | 'allin';
  /** All In step (0–2), or -1. */
  allin: number;
  dance: Dance | null; shell: Shell | null; potato: Potato | null; copy: Copy | null;
  /** Got hit during the current game (no PERFECT). */
  hit: boolean; lastHp: number;
  cheatT: number; rushT: number; darkT: number;
  /** Where it's floating to. */
  bx: number; by: number;
  wheel: number; wheelTarget: number;
  mood: 'smile' | 'smirk' | 'annoyed' | 'angry'; moodT: number;
  parryT: number;
}

/** `nightmare`: a fifth card, Copycat, joins the games. */
export function mirthOpeners(m: Monster, nightmare = false) {
  const N = MIRTH.arena, c = MAP_SIZE / 2;
  const order: GameId[] = nightmare ? ['dance', 'shell', 'potato', 'copy'] : ['dance', 'shell', 'potato'];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  m.mirth = {
    cx: c, cy: c, ox: c - N / 2, oy: c - N / 2,
    phase: 'intro', t: MIRTH.intro, order, played: 0, next: order[0], allin: -1,
    dance: null, shell: null, potato: null, copy: null, hit: false, lastHp: Infinity,
    cheatT: MIRTH.allin.cheat, rushT: 0, darkT: 0,
    bx: c, by: c - 4, wheel: 0, wheelTarget: 0, mood: 'smile', moodT: 0, parryT: 0,
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => k * k * (3 - 2 * k);

/** Game speed: Nightmare and the "fast forward" cheat. */
function speedOf(w: World, st: MirthState) {
  return (w.nightmare ? MIRTH.nightmareSpeed : 1) * (st.rushT > 0 ? MIRTH.allin.rushMult : 1);
}

function setMood(st: MirthState, mood: MirthState['mood'], t = 1.2) { st.mood = mood; st.moodT = t; }

export function updateMirth(w: World, m: Monster, dt: number) {
  if (!m.mirth) mirthOpeners(m, w.nightmare);
  const st = m.mirth!, p = w.p, N = MIRTH.arena;
  // the board is the whole world for now
  p.x = clamp(p.x, st.ox + PR, st.ox + N - PR);
  p.y = clamp(p.y, st.oy + PR, st.oy + N - PR);
  if (p.hp < st.lastHp - 1e-6) st.hit = true;
  st.lastHp = p.hp;
  m.wobble += dt * 2;
  st.parryT -= dt; st.rushT -= dt; st.darkT -= dt;
  if ((st.moodT -= dt) <= 0) st.mood = m.enraged ? 'angry' : 'smile';
  if (st.darkT > 0) w.lightCap = Math.min(w.lightCap, MIRTH.allin.darkR);

  // float toward its spot
  const dx = st.bx - m.x, dy = st.by - m.y, d = Math.hypot(dx, dy);
  if (d > 0.01) { const step = Math.min(d, MIRTH.potato.speed * dt * (w.nightmare ? MIRTH.nightmareSpeed : 1)); m.x += (dx / d) * step; m.y += (dy / d) * step; }
  m.faceX = Math.sign(p.x - m.x) || 1; m.faceY = 0;

  const sp = speedOf(w, st);
  switch (st.phase) {
    case 'intro':
      st.t -= dt;
      if (st.t <= 0) startRoulette(w, m, st);
      break;
    case 'roulette': {
      st.t -= dt;
      const T = MIRTH.roulette, k = Math.max(0, st.t) / T;
      st.wheel = st.wheelTarget - 16 * k * k * T;
      if (Math.random() < 0.3) audio.sfx('click', 0.08);
      if (st.t <= 0) beginGame(w, m, st);
      break;
    }
    case 'won':
      st.t -= dt;
      if (st.t <= 0) {
        if (m.hp < 0.5) w.slay(m);
        else startRoulette(w, m, st);
      }
      break;
    case 'break':
      st.t -= dt;
      if (st.t <= 0) beginAllInStep(w, m, st);
      break;
    case 'play':
      play(w, m, st, dt, sp);
      break;
  }
}

function startRoulette(w: World, m: Monster, st: MirthState) {
  st.phase = 'roulette'; st.t = MIRTH.roulette;
  st.next = m.hp <= 1.5 ? 'allin' : st.order[Math.min(st.played, st.order.length - 1)];
  const wheel = wheelOf(st), s = (Math.PI * 2) / wheel.length, i = wheel.indexOf(st.next);
  st.wheelTarget = -Math.PI / 2 - (i + 0.5) * s;
  st.bx = st.cx; st.by = st.cy - 4;
  setMood(st, 'smirk', MIRTH.roulette);
  audio.sfx('warning', 0.3);
}

function beginGame(w: World, m: Monster, st: MirthState) {
  st.hit = false; st.lastHp = w.p.hp;
  st.phase = 'play';
  const g = st.next;
  if (g === 'allin') {
    m.enraged = true; // the theme's intense layer
    st.allin = 0; st.cheatT = MIRTH.allin.cheat;
    w.banner = { text: 'ALL IN', sub: '', color: GAME_COLOR.allin, life: 2.4 };
    w.shake = 0.8;
    fxFlash(w.fx, '#ff2a4a', 0.5);
    fxExplode(w.fx, m.x, m.y, 2, 'blood', { smoke: 8, sparks: 30, up: 0.4 });
    confetti(w, m.x, m.y - 0.5, 50, 10, ['#ff2a4a', '#ffd23c', '#1a1a1a', '#ffffff']);
    fxPunch(w.fx, 0.8);
    audio.sfx('roar');
    beginAllInStep(w, m, st);
    return;
  }
  st.played++;
  const n = m.maxHp - m.hp + 1;
  w.banner = { text: `GAME ${n} · ${NAMES[g]}`, sub: '', color: GAME_COLOR[g], life: 2.2 };
  confetti(w, m.x, m.y - 0.5, 30, 8, [GAME_COLOR[g], '#ffffff', '#ffd23c']);
  fxLight(w.fx, m.x, m.y, 8, GAME_COLOR[g], 0.6, 0.5);
  audio.sfx('levelup');
  if (g === 'dance') st.dance = newDance(MIRTH.dance.time, false, false);
  else if (g === 'shell') st.shell = newShell(MIRTH.shell.rounds.map((r) => ({ ...r, hats: r.hats + (w.nightmare ? 1 : 0) })));
  else if (g === 'copy') st.copy = newCopy(0);
  else st.potato = newPotato(m, MIRTH.potato.passes + (w.nightmare ? 2 : 0));
}

function beginAllInStep(w: World, m: Monster, st: MirthState) {
  const A = MIRTH.allin;
  st.phase = 'play';
  st.dance = st.shell = st.potato = st.copy = null;
  if (st.allin === 0) {
    st.dance = newDance(Infinity, true, false);
    st.potato = newPotato(m, A.passes + (w.nightmare ? 1 : 0));
  } else if (st.allin === 1) {
    st.dance = newDance(Infinity, true, false);
    st.shell = newShell(Array.from({ length: A.rounds }, () => ({ hats: A.hats + (w.nightmare ? 1 : 0), swaps: A.swaps, time: A.swapTime })));
  } else {
    st.dance = newDance(MIRTH.dance.final, false, true);
  }
  if (st.allin > 0) w.banner = { text: `ALL IN · ${st.allin + 1} / 3`, sub: '', color: GAME_COLOR.allin, life: 1.8 };
}

function play(w: World, m: Monster, st: MirthState, dt: number, sp: number) {
  if (st.allin >= 0 && (st.cheatT -= dt) <= 0) cheat(w, st);
  // where it floats: dancing in the middle, watching the hats from the top, or hopping around with the bomb
  if (st.potato) { /* updatePotato moves it */ }
  else if (st.shell) { st.bx = st.cx; st.by = st.cy - 6.5; }
  else { st.bx = st.cx; st.by = st.cy; }

  let dance = false, shell = false, potato = false, copy = false;
  if (st.copy) copy = updateCopy(w, m, st, dt, sp);
  if (st.dance) dance = updateDance(w, m, st, dt, sp);
  if (st.shell) shell = updateShell(w, m, st, dt, sp);
  if (st.potato) potato = updatePotato(w, m, st, dt, sp);

  if (st.allin < 0) {
    if (dance || shell || potato || copy) winGame(w, m, st);
  } else if ((st.allin === 0 && potato) || (st.allin === 1 && shell)) {
    st.allin++;
    st.dance = st.shell = st.potato = st.copy = null;
    for (const a of w.acids) w.burst(a.x, a.y, a.color, 3);
    w.acids.length = 0;
    st.phase = 'break'; st.t = MIRTH.allin.gap;
    setMood(st, 'annoyed', 2);
    fxFlash(w.fx, '#fff', 0.35);
    audio.sfx('bossdown');
  } else if (st.allin === 2 && dance) winGame(w, m, st);
}

function winGame(w: World, m: Monster, st: MirthState) {
  const p = w.p, perfect = !st.hit;
  st.dance = st.shell = st.potato = st.copy = null;
  st.allin = -1; st.rushT = 0; st.darkT = 0;
  for (const a of w.acids) w.burst(a.x, a.y, a.color, 3);
  w.acids.length = 0;
  // the last card leaves a sliver of HP so it stays on the board for its CHECKMATE moment (slain after)
  m.hp = Math.max(0.001, m.hp - 1); m.flash = 0.3;
  st.phase = 'won'; st.t = MIRTH.won;
  st.bx = st.cx; st.by = st.cy - 4;
  const last = m.hp < 0.5;
  setMood(st, last ? 'smile' : 'annoyed', MIRTH.won + 0.5);
  w.banner = { text: last ? 'CHECKMATE' : 'YOU WIN', sub: perfect ? 'PERFECT' : '', color: '#ffd27a', life: 2 };
  if (!last && p.hp < p.maxHp) {
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * MIRTH.heal);
    w.addText(p.x, p.y - 0.8, `+${Math.ceil(p.hp - before)} HP`, '#7dffb0');
    for (let i = 0; i < 12; i++) w.burst(p.x, p.y, '#7dffb0', 1);
  }
  if (perfect) w.gainExp(MIRTH.perfectExp * (w.nightmare ? 2 : 1), p.x, p.y - 1.2);
  // a card shatters off its chest
  confetti(w, m.x, m.y - 0.5, 70, 11);
  for (let i = 0; i < 16; i++) { // the card itself: white-and-pink shards
    const a = Math.random() * Math.PI * 2, v = rand(3, 8);
    fxV(w.fx, 'shard', m.x, m.y - 0.5, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: rand(0.6, 1), size: rand(0.18, 0.3), drag: 2.5, vr: rand(-12, 12), pal: PAL.candy });
  }
  fxLight(w.fx, m.x, m.y, 12, '#ffd27a', 1, 0.7);
  fxPunch(w.fx, 0.7);
  fxFlash(w.fx, '#fff', 0.5);
  fxRing(w.fx, m.x, m.y, 6, '#ffd27a', 0.7, 0.3);
  w.shake = 0.6;
  audio.sfx('bossdown');
}

function cheat(w: World, st: MirthState) {
  const A = MIRTH.allin;
  st.cheatT = A.cheat;
  const dark = Math.random() < 0.5;
  if (dark) st.darkT = A.dark;
  else st.rushT = A.rush;
  w.banner = { text: 'CHEAT!', sub: dark ? 'LIGHTS OUT' : 'FAST FORWARD', color: '#ff5ad8', life: 1.4 };
  setMood(st, 'smirk', 1.5);
  w.addText(w.p.x, w.p.y - 1, dark ? '●' : '»', '#ff5ad8');
  const p = w.p;
  if (dark) for (let i = 0; i < 18; i++) { const a = Math.random() * Math.PI * 2, d = rand(2, 5); fxV(w.fx, 'smoke', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, { vx: -Math.cos(a) * d, vy: -Math.sin(a) * d, life: 1.2, size: 0.9, grow: 0.6, drag: 1.8, pal: PAL.void }); }
  else for (let i = 0; i < 24; i++) { const y = p.y + rand(-6, 6); fxV(w.fx, 'streak', p.x - 9, y, { vx: rand(28, 40), vy: 0, life: 0.45, size: 0.05, drag: 0, pal: PAL.candy }); } // fast-forward lines
  fxPunch(w.fx, 0.35);
  audio.sfx('vanish');
}

/** A fan of cards thrown at the player. */
function throwCards(w: World, m: Monster, st: MirthState) {
  const C = MIRTH.card, p = w.p;
  const base = Math.atan2(p.y - m.y, p.x - m.x), dmg = Math.max(1, Math.round(bossAtk(m, w.stage) * C.mult));
  const v = C.speed * (w.nightmare ? MIRTH.nightmareSpeed : 1);
  for (let i = 0; i < C.count; i++) {
    const a = base + (i - (C.count - 1) / 2) * C.spread;
    w.acids.push({ x: m.x + Math.cos(a) * 1.1, y: m.y + Math.sin(a) * 1.1 - 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, dist: 0, maxDist: 16, dmg, radius: C.radius, color: '#ffe6f4' });
  }
  setMood(st, 'smirk', 0.6);
  confetti(w, m.x + Math.cos(base) * 1.1, m.y + Math.sin(base) * 1.1 - 0.4, 6, 4);
  audio.sfx('slash', 0.1);
}

// ------------------------------------------------------------------ Copycat (Nightmare)
/** Pad `k`'s top-left corner on the board (tiles from the board's corner). */
function padAt(k: number): [number, number] {
  const C = MIRTH.copy, step = C.pad + C.walk, o = (MIRTH.arena - (3 * C.pad + 2 * C.walk)) / 2;
  return [o + (k % 3) * step, o + Math.floor(k / 3) * step];
}

/** The pad under the player (-1 on the walkways). */
function padUnder(st: MirthState, x: number, y: number): number {
  const C = MIRTH.copy;
  for (let k = 0; k < 9; k++) {
    const [px, py] = padAt(k);
    if (x >= st.ox + px && x < st.ox + px + C.pad && y >= st.oy + py && y < st.oy + py + C.pad) return k;
  }
  return -1;
}

function copySeq(n: number): number[] {
  const s: number[] = [];
  while (s.length < n) { const k = Math.floor(Math.random() * 9); if (k !== s[s.length - 1]) s.push(k); }
  return s;
}

function newCopy(round: number, cardT = 2.5): Copy {
  return { round, seq: copySeq(MIRTH.copy.rounds[round]), idx: 0, phase: 'pause', t: 1.2, pad: -1, dwell: 0, armed: false, cardT, on: [] };
}

/** Returns true once every round is repeated right. */
function updateCopy(w: World, m: Monster, st: MirthState, dt: number, sp: number): boolean {
  const c = st.copy!, C = MIRTH.copy, p = w.p;
  for (const o of c.on) o.t -= dt;
  c.on = c.on.filter((o) => o.t > 0);
  c.t -= dt * sp;
  if (c.phase === 'pause') {
    st.bx = st.cx; st.by = st.cy;
    if (c.t <= 0) { c.phase = 'show'; c.t = 0.3; c.idx = 0; }
    return false;
  }
  if (c.phase === 'show') {
    // it dances the sequence: one pad at a time, from the middle of the board
    if (c.t <= 0) {
      if (c.idx >= c.seq.length) { c.phase = 'input'; c.idx = 0; c.pad = padUnder(st, p.x, p.y); c.armed = false; c.dwell = 0; setMood(st, 'smirk', 1); return false; }
      const k = c.seq[c.idx++];
      c.on.push({ pad: k, t: C.show / sp, kind: 'show' });
      c.t = C.show + C.gap;
      const [px, py] = padAt(k);
      st.bx = st.ox + px + C.pad / 2; st.by = st.oy + py + C.pad / 2 - 1.2;
      confetti(w, st.ox + px + C.pad / 2, st.oy + py + C.pad / 2, 10, 4, [PAD_COLORS[k], '#ffffff']);
      audio.sfx('pickup');
    }
    return false;
  }
  // input: walk the walkways, stop on each pad in turn
  if ((c.cardT -= dt * sp) <= 0) { c.cardT = C.cardEvery; throwCards(w, m, st); }
  st.bx = st.cx; st.by = st.cy - 7.5;
  const k = padUnder(st, p.x, p.y);
  if (k !== c.pad) { c.pad = k; c.dwell = 0; c.armed = k >= 0; }
  else if (c.armed && (c.dwell += dt) >= C.dwell) {
    c.armed = false; // has to leave this pad before it counts again
    const [px, py] = padAt(k), mx = st.ox + px + C.pad / 2, my = st.oy + py + C.pad / 2;
    if (k === c.seq[c.idx]) {
      c.idx++;
      c.on.push({ pad: k, t: 0.5, kind: 'ok' });
      fxLight(w.fx, mx, my, 4, PAD_COLORS[k], 0.4, 0.4);
      audio.sfx('levelup');
      if (c.idx >= c.seq.length) { // round done
        if (c.round + 1 >= C.rounds.length) return true;
        st.copy = newCopy(c.round + 1, c.cardT);
        w.addText(p.x, p.y - 1, `ROUND ${c.round + 2}`, '#4fe0ff');
        setMood(st, 'annoyed', 1.2);
      }
    } else {
      // wrong pad: it blows up under you, and the sequence plays again
      w.hurtPlayer(Math.max(1, Math.round(bossAtk(m, w.stage) * C.mult)), mx, my, false);
      c.on.push({ pad: k, t: 0.6, kind: 'bad' });
      fxExplode(w.fx, mx, my, 1.8, 'fire', { debris: 6, smoke: 4, sparks: 20, up: 0.5 });
      w.shake = Math.max(w.shake, 0.4);
      audio.sfx('boom');
      setMood(st, 'smile', 1.5);
      c.phase = 'pause'; c.t = C.pause; c.idx = 0;
    }
  }
  return false;
}

// ------------------------------------------------------------------ Floor Dance
function newDance(goal: number, light: boolean, final: boolean): Dance {
  return { t: 0, el: 0, goal, next: 0.9, moves: [], light, final, finale: 0 };
}

/** Returns true once the dance is survived. */
function updateDance(w: World, m: Monster, st: MirthState, dt: number, sp: number): boolean {
  const D = st.dance!, C = MIRTH.dance, p = w.p, N = MIRTH.arena;
  D.el += dt;
  if (!D.light) D.t += dt;
  const f = D.final ? clamp(0.65 + 0.35 * D.t / D.goal, 0, 1) : D.light ? clamp(D.el / 40, 0.2, 0.7) : clamp(D.t / D.goal, 0, 1);
  // All In's cheat (rush) brings new patterns only a little sooner (C.rush, not the full rushMult), and All In's dances come a little further apart
  if ((D.next -= dt * (st.rushT > 0 ? sp / MIRTH.allin.rushMult * C.rush : sp)) <= 0) {
    D.next = lerp(C.every[0], C.every[1], f) * (D.light ? C.light : 1) * (D.final ? 0.85 : 1) * (st.allin >= 0 ? C.allin : 1);
    const warn = lerp(C.warn[0], C.warn[1], f);
    const color = TILE_COLORS[Math.floor(Math.random() * TILE_COLORS.length)];
    for (const q of pattern(st, D, f, w)) {
      D.moves.push({ name: q.name ?? '', tiles: q.tiles, delay: q.delay, t: warn * (q.slow ?? 1), warn: warn * (q.slow ?? 1), boom: C.boom, fired: false, color });
    }
    setMood(st, Math.random() < 0.5 ? 'smirk' : 'smile', 0.5);
  }
  const atk = bossAtk(m, w.stage), dmg = Math.max(1, Math.round(atk * C.mult));
  for (const mv of D.moves) {
    if (mv.delay > 0) { mv.delay -= dt * sp; continue; }
    if (!mv.fired) {
      mv.t -= dt * sp;
      if (mv.t > 0) continue;
      mv.fired = true;
      // the player's centre (and a little around it) decides
      let hit = false;
      for (const [ex, ey] of [[0, 0], [-0.2, 0], [0.2, 0], [0, -0.2], [0, 0.2]]) {
        const i = Math.floor(p.x + ex - st.ox), j = Math.floor(p.y + ey - st.oy);
        if (i >= 0 && j >= 0 && i < N && j < N && mv.tiles[j * N + i]) { hit = true; break; }
      }
      if (hit) w.hurtPlayer(dmg, p.x, p.y, false);
      // sparks from a few of the tiles
      let n = 0;
      for (let k = 0; k < N * N && n < 26; k += 7) {
        if (!mv.tiles[k]) continue;
        n++;
        const tx = st.ox + (k % N) + 0.5, ty = st.oy + Math.floor(k / N) + 0.5;
        fxV(w.fx, 'glow', tx, ty, { vx: rand(-0.5, 0.5), vy: -rand(2.5, 4.5), life: rand(0.3, 0.45), size: rand(0.35, 0.55), grow: -0.7, drag: 1.5, pal: tint(mv.color) });
        fxV(w.fx, 'streak', tx, ty, { vx: rand(-3, 3), vy: -rand(5, 9), life: 0.3, size: 0.05, drag: 2, pal: tint(mv.color) });
        if (n % 6 === 1) fxLight(w.fx, tx, ty, 3, mv.color, 0.3, 0.35);
      }
      w.shake = Math.max(w.shake, 0.15);
      audio.sfx('slam', 0.12);
    } else mv.boom -= dt;
  }
  D.moves = D.moves.filter((mv) => !mv.fired || mv.boom > 0);
  return !D.light && D.t >= D.goal;
}

type Pat = { tiles: Uint8Array; delay: number; slow?: number; name?: string };

/** The next set of tiles to light up. Later in the dance: fancier, then the finale shapes. */
function pattern(st: MirthState, D: Dance, f: number, w: World): Pat[] {
  const N = MIRTH.arena, H = N / 2;
  const grid = (fn: (i: number, j: number, u: number, v: number) => boolean) => {
    const a = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (fn(i, j, i + 0.5 - H, j + 0.5 - H)) a[j * N + i] = 1;
    return a;
  };
  const ri = (n: number) => Math.floor(Math.random() * n);
  const basic = ['rows', 'cols', 'grid', 'diag', 'anti', 'checker'];
  const mid = ['ripple', 'spiral', 'cross', 'spot', 'checker1'];
  let pick: string;
  if ((D.final || f >= 0.8) && Math.random() < 0.45) pick = ['star', 'mask', 'islands'][D.finale++ % 3];
  else if (f < 0.33) pick = basic[ri(basic.length)];
  else pick = Math.random() < 0.6 ? mid[ri(mid.length)] : basic[ri(basic.length)];

  const pu = w.p.x - st.cx, pv = w.p.y - st.cy;
  const out = patternTiles(pick, grid, ri, pu, pv, H, N);
  for (const q of out) q.name = pick;
  return out;
}

function patternTiles(pick: string, grid: (fn: (i: number, j: number, u: number, v: number) => boolean) => Uint8Array, ri: (n: number) => number, pu: number, pv: number, H: number, N: number): Pat[] {
  switch (pick) {
    case 'rows': { const o = ri(4); return [{ tiles: grid((_i, j) => (j + o) % 4 < 2), delay: 0 }]; }
    case 'cols': { const o = ri(4); return [{ tiles: grid((i) => (i + o) % 4 < 2), delay: 0 }]; }
    case 'grid': { const a = ri(4), b = ri(4); return [{ tiles: grid((i, j) => (i + a) % 4 === 0 || (j + b) % 4 === 0), delay: 0 }]; }
    case 'diag': { const o = ri(5); return [{ tiles: grid((i, j) => (i + j + o) % 5 < 2), delay: 0 }]; }
    case 'anti': { const o = ri(5); return [{ tiles: grid((i, j) => (i - j + o + N * 5) % 5 < 2), delay: 0 }]; }
    case 'checker': { // 3×3 blocks, then the other colour
      const o = ri(3), par = ri(2);
      const t = (q: number) => grid((i, j) => (Math.floor((i + o) / 3) + Math.floor((j + o) / 3)) % 2 === q);
      return [{ tiles: t(par), delay: 0 }, { tiles: t(1 - par), delay: 0.8 }];
    }
    case 'checker1': { // 2×2 blocks, then the other colour
      const o = ri(2), par = ri(2);
      const t = (q: number) => grid((i, j) => (Math.floor((i + o) / 2) + Math.floor((j + o) / 2)) % 2 === q);
      return [{ tiles: t(par), delay: 0 }, { tiles: t(1 - par), delay: 0.7 }];
    }
    case 'ripple': // rings rolling outward from the middle
      return [0, 1, 2, 3].map((k) => ({ tiles: grid((_i, _j, u, v) => Math.floor(Math.hypot(u, v)) % 4 === k), delay: k * 0.3 }));
    case 'spiral': {
      const rot = Math.random(), dir = Math.random() < 0.5 ? 1 : -1;
      return [0, 1, 2].map((k) => ({
        tiles: grid((_i, _j, u, v) => {
          const a = (Math.atan2(v, u) / (Math.PI * 2)) * 3 * dir + Math.hypot(u, v) * 0.09 + rot + k * 0.12;
          return ((a % 1) + 1) % 1 < 0.28;
        }), delay: k * 0.35,
      }));
    }
    case 'cross':
      return [
        { tiles: grid((_i, _j, u, v) => Math.abs(u) < 1.6 || Math.abs(v) < 1.6), delay: 0 },
        { tiles: grid((_i, _j, u, v) => Math.abs(u - v) < 2.2 || Math.abs(u + v) < 2.2), delay: 0.8 },
      ];
    case 'spot': // where you stand, and its mirror image
      return [{ tiles: grid((_i, _j, u, v) => Math.hypot(u - pu, v - pv) < 2.2 || Math.hypot(u + pu, v + pv) < 2.2), delay: 0 }];
    case 'star': {
      const rot = Math.random();
      return [{
        tiles: grid((_i, _j, u, v) => {
          const x = ((Math.atan2(v, u) / (Math.PI * 2)) * 5 + rot) % 1, tri = Math.abs(((x + 1) % 1) - 0.5) * 2;
          return Math.hypot(u, v) <= H * (0.42 + 0.58 * tri);
        }), delay: 0, slow: 1.35,
      }];
    }
    case 'mask': // its own face: only the eyes (and the corners) are safe
      return [{
        tiles: grid((_i, _j, u, v) => (u / 8.2) ** 2 + (v / 7.6) ** 2 < 1 && Math.hypot(Math.abs(u) - 3.2, v + 2) > 1.7 && !(v > 2.6 && v < 4.2 && Math.abs(u) < 3.2 - (v - 2.6))),
        delay: 0, slow: 1.4,
      }];
    case 'islands': { // the whole floor but four little islands
      // one of them always within a short run of you
      const isl = [[clamp(pu + rand(-2, 2), 1 - H, H - 1), clamp(pv + rand(-2, 2), 1 - H, H - 1)], ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * rand(2, 6), b * rand(2, 6)])];
      return [{ tiles: grid((_i, _j, u, v) => !isl.some(([x, y]) => Math.abs(u - x) < 1.3 && Math.abs(v - y) < 1.3)), delay: 0, slow: 1.35 }];
    }
  }
  return [];
}

// ------------------------------------------------------------------ Shell Game
function newShell(rounds: Round[]): Shell {
  const sh: Shell = { rounds, round: 0, slots: 0, hats: [], phase: 'show', t: 0, swapsLeft: 0, swapT: 0, swapDur: 0, fakeDone: false, won: false, cardT: 1, fails: 0, cur: rounds[0] };
  setupRound(sh);
  return sh;
}

function setupRound(sh: Shell) {
  const B = sh.rounds[sh.round], E = MIRTH.shell.ease, f = sh.fails;
  const R: Round = {
    hats: B.hats,
    swaps: f ? Math.max(Math.min(E.minSwaps, B.swaps), B.swaps - E.swaps * f) : B.swaps,
    time: B.time * Math.min(E.maxSlow, 1 + E.slow * f),
    fake: B.fake && f < E.noFakeAt,
  };
  sh.cur = R;
  sh.slots = R.hats + (R.fake ? 1 : 0);
  const real = Math.floor(Math.random() * R.hats);
  sh.hats = Array.from({ length: R.hats }, (_, i) => ({ slot: i, from: i, to: i, arc: 0, real: i === real, fake: false, alive: true, lift: 1 }));
  sh.phase = 'show'; sh.t = MIRTH.shell.show; sh.swapsLeft = R.swaps; sh.swapT = 0; sh.fakeDone = false;
}

function slotPos(st: MirthState, sh: Shell, slot: number): [number, number] {
  return [st.cx + (slot - (sh.slots - 1) / 2) * MIRTH.shell.gap, st.cy - 2];
}

export function hatPos(st: MirthState, sh: Shell, h: Hat): [number, number] {
  const a = slotPos(st, sh, h.from), b = slotPos(st, sh, h.to);
  const k = sh.swapT > 0 && sh.swapDur > 0 ? ease(1 - sh.swapT / sh.swapDur) : 1;
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k) + h.arc * Math.sin(Math.PI * k)];
}

function updateShell(w: World, m: Monster, st: MirthState, dt: number, sp: number): boolean {
  const sh = st.shell!, C = MIRTH.shell, R = sh.cur;
  if (sh.phase === 'show' || sh.phase === 'shuffle') {
    // no cards while a Floor Dance runs at the same time (All In): dodging the tiles is enough
    if (!st.dance && (sh.cardT -= dt * sp) <= 0) { sh.cardT = C.cardEvery; throwCards(w, m, st); }
  }
  for (const h of sh.hats) h.lift = Math.max(0, h.lift - dt * 2.5);
  switch (sh.phase) {
    case 'show': // the card sits on top, then the hat drops over it
      sh.t -= dt;
      for (const h of sh.hats) h.lift = h.real ? Math.min(1, sh.t / (C.show * 0.5)) : 0;
      if (sh.t <= 0) { sh.phase = 'shuffle'; sh.swapT = 0; }
      break;
    case 'shuffle': {
      if (sh.swapT > 0) {
        sh.swapT -= dt * sp;
        if (sh.swapT > 0) break;
        for (const h of sh.hats) { h.slot = h.to; h.from = h.to; h.arc = 0; }
        sh.swapT = 0;
      }
      if (sh.swapsLeft <= 0) { sh.phase = 'pick'; sh.t = C.pick; audio.sfx('warning', 0.2); break; }
      sh.swapsLeft--;
      sh.swapDur = R.time;
      const alive = sh.hats.filter((h) => h.alive);
      // the shadow hat: halfway through, a copy peels off the real one and slides into the spare slot
      if (R.fake && !sh.fakeDone && sh.swapsLeft <= R.swaps / 2) {
        sh.fakeDone = true;
        const used = new Set(alive.map((h) => h.slot));
        let free = 0; while (used.has(free)) free++;
        const real = alive.find((h) => h.real)!;
        const fake: Hat = { slot: real.slot, from: real.slot, to: real.slot, arc: 0, real: false, fake: true, alive: true, lift: 0 };
        sh.hats.push(fake);
        const [mover, stay] = Math.random() < 0.5 ? [real, fake] : [fake, real];
        mover.to = free; mover.arc = 1.4; stay.arc = -0.5;
        sh.swapT = sh.swapDur = R.time * 1.4;
        audio.sfx('vanish', 0.1);
        break;
      }
      const pairs: [Hat, Hat][] = [];
      const pool = [...alive].sort(() => Math.random() - 0.5);
      pairs.push([pool[0], pool[1]]);
      if (sh.round > 0 && !sh.fails && pool.length >= 4 && Math.random() < 0.5) pairs.push([pool[2], pool[3]]);
      // with an empty slot about, sometimes a hat just slides into it
      for (const [a, b] of pairs) {
        a.to = b.slot; b.to = a.slot;
        const s = Math.random() < 0.5 ? 1 : -1;
        a.arc = 1.2 * s; b.arc = -1.2 * s;
      }
      sh.swapT = sh.swapDur;
      audio.sfx('dash', 0.05);
      break;
    }
    case 'pick':
      sh.t -= dt;
      if (sh.t <= 0) revealShell(w, m, st, null);
      break;
    case 'reveal':
      sh.t -= dt;
      if (sh.t > 0) break;
      if (sh.won) {
        sh.fails = 0;
        if (++sh.round >= sh.rounds.length) return true;
      } else sh.fails++;
      setupRound(sh);
      break;
  }
  return false;
}

/** A hat was shot (or time ran out: `picked` null). */
function revealShell(w: World, m: Monster, st: MirthState, picked: Hat | null) {
  const sh = st.shell!, C = MIRTH.shell;
  sh.phase = 'reveal'; sh.t = C.reveal;
  sh.won = !!picked?.real;
  const real = sh.hats.find((h) => h.real)!;
  real.lift = 1;
  const [rx, ry] = hatPos(st, sh, real);
  if (sh.won) {
    confetti(w, rx, ry - 0.6, 36, 8, ['#ffd23c', '#ffffff', '#ffb02e']);
    fxLight(w.fx, rx, ry, 5, '#ffd23c', 0.6, 0.6);
    w.addText(rx, ry - 1.4, sh.round + 1 >= sh.rounds.length ? 'WIN' : `${sh.round + 1} / ${sh.rounds.length}`, '#ffd23c');
    setMood(st, 'annoyed', 1.4);
    audio.sfx('pickup');
  } else {
    // the wrong hat bursts into cards
    const at = picked ?? real;
    const [x, y] = hatPos(st, sh, at);
    at.alive = at.real; // a wrong hat is gone for good this round
    const dmg = Math.max(1, Math.round(bossAtk(m, w.stage) * C.burstMult));
    for (let i = 0; i < C.burst; i++) {
      const a = (i / C.burst) * Math.PI * 2;
      w.acids.push({ x, y, vx: Math.cos(a) * C.burstSpeed, vy: Math.sin(a) * C.burstSpeed, dist: 0, maxDist: 12, dmg, radius: MIRTH.card.radius, color: '#ffe6f4' });
    }
    fxRing(w.fx, x, y, 2.5, '#ff5ad8', 0.4, 0.2);
    fxExplode(w.fx, x, y - 0.4, 0.9, 'candy', { smoke: 4, up: 0.4 });
    fxPunch(w.fx, 0.35);
    w.addText(x, y - 1.2, picked ? 'WRONG' : 'TIME', '#ff5ad8');
    setMood(st, 'smirk', 1.4);
    audio.sfx('boom', 0.1);
  }
}

// ------------------------------------------------------------------ Hot Potato
function newPotato(m: Monster, need: number): Potato {
  return {
    passes: 0, need,
    bomb: { holder: 'boss', to: 'player', t: 1.2, max: 1.2, x: m.x, y: m.y, fx: m.x, fy: m.y },
    hopT: 0, decoys: [], fanAng: 0, cardT: MIRTH.potato.cardEvery,
  };
}

function bombFuse(w: World, pt: Potato) {
  const F = MIRTH.potato.fuse;
  return F[Math.min(pt.passes, F.length - 1)];
}

/** Returns true when the bomb finally goes off in its hands. */
function updatePotato(w: World, m: Monster, st: MirthState, dt: number, sp: number): boolean {
  const pt = st.potato!, P = MIRTH.potato, p = w.p, b = pt.bomb, N = MIRTH.arena;
  const prog = pt.passes / pt.need;
  // hop around the board, keeping its distance
  if ((pt.hopT -= dt * sp) <= 0) {
    pt.hopT = lerp(P.hop[0], P.hop[1], prog);
    for (let tries = 0; tries < 24; tries++) {
      const x = st.ox + rand(2, N - 2), y = st.oy + rand(2, N - 2), d = Math.hypot(x - p.x, y - p.y);
      if (d < P.hopDist[0] || d > P.hopDist[1]) continue;
      if (pt.passes >= P.fanAt && Math.random() < 0.35) { // blink there
        fxGhost(w.fx, m.x, m.y, m.def.radius, '#ff5ad8', 0.4);
        m.x = x; m.y = y;
        audio.sfx('vanish', 0.2);
      }
      st.bx = x; st.by = y;
      break;
    }
  }
  // the paper clowns that stand in the way, and the fan of cards
  const want = pt.passes >= P.decoysAt[1] ? 3 : pt.passes >= P.decoysAt[0] ? 2 : 0;
  while (pt.decoys.length < want) pt.decoys.push({ x: m.x, y: m.y, alive: true, t: 0 });
  const a0 = Math.atan2(p.y - m.y, p.x - m.x);
  pt.decoys.forEach((d, i) => {
    if (!d.alive && (d.t -= dt) <= 0) d.alive = true;
    const a = a0 + (i - (pt.decoys.length - 1) / 2) * 0.62 + Math.sin(m.wobble * 1.5 + i) * 0.15;
    d.x = m.x + Math.cos(a) * 1.9; d.y = m.y + Math.sin(a) * 1.9;
  });
  pt.fanAng += P.fanSpin * sp * dt;

  switch (b.holder) {
    case 'boss': // juggling it
      b.x = m.x + Math.sin(m.wobble * 6) * 0.4; b.y = m.y - 1.7 - Math.abs(Math.cos(m.wobble * 6)) * 0.5;
      if ((b.t -= dt * sp) <= 0) { b.holder = 'fly'; b.to = 'player'; b.fx = b.x; b.fy = b.y; b.t = b.max = P.fly; setMood(st, 'smirk', 0.8); audio.sfx('spit', 0.1); }
      break;
    case 'fly': {
      b.t -= dt * sp;
      const tx = b.to === 'player' ? p.x : m.x, ty = b.to === 'player' ? p.y - 0.8 : m.y - 1.7;
      const k = 1 - Math.max(0, b.t) / b.max;
      b.x = lerp(b.fx, tx, k); b.y = lerp(b.fy, ty, k) - Math.sin(Math.PI * k) * 2;
      if (b.t > 0) break;
      if (b.to === 'player') { b.holder = 'player'; b.t = b.max = bombFuse(w, pt); }
      else {
        if (pt.passes >= pt.need) { blowUp(w, b.x, b.y); setMood(st, 'annoyed', 2); return true; }
        b.holder = 'boss'; b.t = b.max = lerp(P.hold[0], P.hold[1], prog);
      }
      break;
    }
    case 'player':
      b.x = p.x + Math.cos(m.wobble * 3) * 0.25; b.y = p.y - 0.85;
      { // the fuse spits sparks, faster as it burns down
        const left = Math.max(0, b.t) / b.max;
        if (Math.random() < 0.5 + 0.5 * (1 - left)) fxV(w.fx, 'streak', b.x + 0.15, b.y - 0.35, { vx: rand(-3, 3), vy: -rand(2, 5), life: 0.25, size: 0.05, drag: 2, pal: PAL.fire });
        if (left < 0.35 && Math.random() < 0.3) fxLight(w.fx, b.x, b.y, 2.5, '#ff5a2a', 0.15, 0.5);
      }
      if ((pt.cardT -= dt * sp) <= 0) { pt.cardT = P.cardEvery; throwCards(w, m, st); }
      if ((b.t -= dt * sp) <= 0) {
        // boom — it's on you
        blowUp(w, p.x, p.y);
        p.iframes = 0;
        w.hurtPlayer(Math.ceil(p.maxHp * P.blastFrac), p.x, p.y + 1, true);
        const lost = pt.passes - Math.max(0, pt.passes - P.setback);
        pt.passes -= lost;
        if (lost) w.addText(p.x, p.y - 1.4, `-${lost} PASS`, '#ff8a3a');
        b.holder = 'boss'; b.t = b.max = 1.6;
        setMood(st, 'smile', 1.5);
      }
      break;
  }
  return false;
}

function blowUp(w: World, x: number, y: number) {
  fxExplode(w.fx, x, y, 2, 'fire', { debris: 10, smoke: 10, sparks: 30, up: 1 });
  confetti(w, x, y, 24, 9);
  fxRing(w.fx, x, y, 3.5, '#ff8a3a', 0.45, 0.25);
  fxPunch(w.fx, 0.8);
  w.shake = Math.max(w.shake, 0.7);
  audio.sfx('boom');
}

function passBomb(w: World, st: MirthState, x: number, y: number) {
  const pt = st.potato!, b = pt.bomb;
  pt.passes++;
  b.holder = 'fly'; b.to = 'boss'; b.fx = b.x; b.fy = b.y; b.t = b.max = MIRTH.potato.fly;
  w.addText(x, y - 1.5, `PASS ${pt.passes} / ${pt.need}`, '#ffb15a');
  setMood(st, 'annoyed', 0.8);
  audio.sfx('pickup');
}

// ------------------------------------------------------------------ bullets
/** Distance from (cx, cy) to the segment (x0, y0)–(x1, y1). */
function segDist(cx: number, cy: number, x0: number, y0: number, x1: number, y1: number) {
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;
  const k = l2 > 0 ? clamp(((cx - x0) * dx + (cy - y0) * dy) / l2, 0, 1) : 0;
  return Math.hypot(x0 + dx * k - cx, y0 + dy * k - cy);
}

/** A player bullet moved from (x0, y0) to (x1, y1): does the Mirthmaker (or one of its games) take it? */
export function mirthBullet(w: World, m: Monster, x0: number, y0: number, x1: number, y1: number): boolean {
  const st = m.mirth;
  if (!st) return false;
  const sh = st.shell, pt = st.potato;
  if (sh && sh.phase === 'pick') {
    for (const h of sh.hats) {
      if (!h.alive) continue;
      const [x, y] = hatPos(st, sh, h);
      if (segDist(x, y - 0.4, x0, y0, x1, y1) > MIRTH.shell.hatR) continue;
      // the hat you're pointing at counts, so a multi-shot spread can't pick a neighbour by accident
      const p = w.p;
      let pick = h, best = Infinity;
      for (const o of sh.hats) {
        if (!o.alive) continue;
        const [ox, oy] = hatPos(st, sh, o), dx = ox - p.x, dy = oy - 0.4 - p.y;
        const along = dx * p.aimX + dy * p.aimY, off = Math.abs(dx * p.aimY - dy * p.aimX);
        if (along > 0 && off < best) { best = off; pick = o; }
      }
      w.burst(x, y, '#ffd23c', 4);
      revealShell(w, m, st, pick);
      return true;
    }
  }
  if (pt) {
    for (const d of pt.decoys) {
      if (!d.alive || segDist(d.x, d.y, x0, y0, x1, y1) > MIRTH.potato.decoyR) continue;
      d.alive = false; d.t = MIRTH.potato.decoyRespawn;
      for (let i = 0; i < 10; i++) w.burst(d.x, d.y, i % 2 ? '#fff4e0' : '#ff5ad8', 1);
      audio.sfx('hit', 0.04);
      return true;
    }
    if (pt.passes >= MIRTH.potato.fanAt) {
      const P = MIRTH.potato, n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.15));
      for (let i = 1; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n, d = Math.hypot(x - m.x, y - m.y);
        if (d <= m.def.radius) break;
        if (d > P.fanR + 0.12 || d < P.fanR - 0.45) continue;
        const a = Math.atan2(y - m.y, x - m.x) - pt.fanAng;
        if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > P.fanArc) continue;
        w.burst(x, y, '#ffe6f4', 3);
        audio.sfx('block', 0.05);
        return true;
      }
    }
  }
  if (segDist(m.x, m.y - 0.3, x0, y0, x1, y1) > m.def.radius + 0.12) return false;
  if (pt && pt.bomb.holder === 'player') { passBomb(w, st, m.x, m.y); return true; }
  // House Rules: batted away
  w.burst(x1, y1, '#ffe6f4', 3);
  if (st.parryT <= 0) {
    st.parryT = 0.5;
    w.addText(m.x + rand(-0.5, 0.5), m.y - m.def.radius - 0.9, 'NO EFFECT', '#d9c2ff');
    audio.sfx('block', 0.08);
  }
  return true;
}

/** Status line under the boss bar. */
export function mirthStatus(m: Monster): { text: string; f: number; color: string } | null {
  const st = m.mirth;
  if (!st) return null;
  if (st.phase === 'roulette' || st.phase === 'intro') return { text: 'NEXT GAME…', f: 1 - Math.max(0, st.t) / (st.phase === 'intro' ? MIRTH.intro : MIRTH.roulette), color: '#d9c2ff' };
  if (st.phase === 'won' || st.phase === 'break') return null;
  const parts: string[] = [];
  let f = 0;
  const D = st.dance, sh = st.shell, pt = st.potato, cp = st.copy;
  if (cp) { parts.push(`COPYCAT · ROUND ${cp.round + 1} / ${MIRTH.copy.rounds.length} · ${cp.phase === 'input' ? `STEP ${cp.idx} / ${cp.seq.length}` : 'WATCH'}`); f = (cp.round + (cp.phase === 'input' ? cp.idx / cp.seq.length : 0)) / MIRTH.copy.rounds.length; }
  if (pt) { parts.push(`HOT POTATO · ${pt.passes} / ${pt.need}`); f = pt.passes / pt.need; }
  if (sh) { parts.push(`SHELL GAME · ${sh.round} / ${sh.rounds.length}${sh.phase === 'pick' ? ` · ${Math.max(0, sh.t).toFixed(1)}s` : ''}`); f = sh.round / sh.rounds.length; }
  if (D && !D.light) { parts.push(`FLOOR DANCE · ${Math.max(0, D.goal - D.t).toFixed(1)}s`); f = D.t / D.goal; }
  if (st.allin >= 0) parts.unshift(`ALL IN ${st.allin + 1}/3`);
  return { text: parts.join('  ·  '), f, color: st.allin >= 0 ? '#ff5a7a' : GAME_COLOR[cp ? 'copy' : pt ? 'potato' : sh ? 'shell' : 'dance'] };
}

// ------------------------------------------------------------------ drawing
/** The board, the dance floor tiles, the hats and the paper clowns. */
export function drawMirthGround(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.mirth;
  if (!st) return;
  const N = MIRTH.arena, now = performance.now() / 1000;
  // the board
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    ctx.fillStyle = (i + j) % 2 ? 'rgba(40,10,60,0.32)' : 'rgba(255,220,255,0.05)';
    ctx.fillRect(st.ox + i, st.oy + j, 1, 1);
  }
  // marquee lights around the edge
  ctx.strokeStyle = m.enraged ? 'rgba(255,60,90,0.8)' : 'rgba(255,200,90,0.7)'; ctx.lineWidth = 0.12;
  ctx.strokeRect(st.ox - 0.1, st.oy - 0.1, N + 0.2, N + 0.2);
  for (let k = 0; k < N * 4; k++) {
    const side = Math.floor(k / N), s = k % N + 0.5;
    const x = side === 0 ? st.ox + s : side === 1 ? st.ox + N + 0.1 : side === 2 ? st.ox + N - s : st.ox - 0.1;
    const y = side === 0 ? st.oy - 0.1 : side === 1 ? st.oy + s : side === 2 ? st.oy + N + 0.1 : st.oy + N - s;
    const on = (k + Math.floor(now * 6)) % 3 === 0;
    ctx.fillStyle = on ? (m.enraged ? '#ff5a7a' : '#ffe9a0') : 'rgba(120,80,40,0.6)';
    ctx.beginPath(); ctx.arc(x, y, on ? 0.11 : 0.07, 0, 7); ctx.fill();
  }
  // dance tiles: a warning that fills in, then a flash
  const D = st.dance;
  if (D) {
    for (const mv of D.moves) {
      if (mv.delay > 0) continue;
      const k = mv.fired ? 1 : 1 - mv.t / mv.warn;
      const blink = !mv.fired && k > 0.75 && Math.sin(now * 40) > 0;
      ctx.fillStyle = mv.fired ? `rgba(255,255,255,${0.85 * (mv.boom / MIRTH.dance.boom)})` : mv.color;
      ctx.globalAlpha = mv.fired ? 1 : blink ? 0.75 : 0.2 + 0.45 * k;
      const ins = mv.fired ? 0 : 0.5 - 0.42 * k; // squares grow from the tile centre
      for (let q = 0; q < N * N; q++) {
        if (!mv.tiles[q]) continue;
        ctx.fillRect(st.ox + (q % N) + ins, st.oy + Math.floor(q / N) + ins, 1 - ins * 2, 1 - ins * 2);
      }
      ctx.globalAlpha = 1;
    }
  }
  // Copycat pads: dim islands; the one shown / stepped right / blown up lights
  const cp = st.copy;
  if (cp) {
    const C = MIRTH.copy;
    for (let k = 0; k < 9; k++) {
      const [px, py] = padAt(k), x = st.ox + px, y = st.oy + py;
      const lit = cp.on.find((o) => o.pad === k);
      ctx.fillStyle = lit ? (lit.kind === 'bad' ? '#ff2a2a' : PAD_COLORS[k]) : 'rgba(10,6,18,0.7)';
      ctx.globalAlpha = lit ? 0.35 + 0.5 * Math.min(1, lit.t * 3) : 1;
      ctx.fillRect(x, y, C.pad, C.pad);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PAD_COLORS[k]; ctx.lineWidth = lit ? 0.16 : 0.07;
      ctx.globalAlpha = lit ? 1 : 0.55;
      ctx.strokeRect(x + 0.08, y + 0.08, C.pad - 0.16, C.pad - 0.16);
      ctx.globalAlpha = 1;
      if (cp.phase === 'input' && cp.pad === k && cp.armed) { // stopping on it
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.1;
        ctx.beginPath(); ctx.arc(x + C.pad / 2, y + C.pad / 2, 1.1, -Math.PI / 2, -Math.PI / 2 + Math.min(1, cp.dwell / C.dwell) * Math.PI * 2); ctx.stroke();
      }
    }
    // pips: how far through the sequence
    for (let i = 0; i < cp.seq.length; i++) {
      const done = cp.phase === 'input' ? i < cp.idx : cp.phase === 'show' ? i < cp.idx : false;
      ctx.fillStyle = done ? '#4fe0ff' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(st.cx + (i - (cp.seq.length - 1) / 2) * 0.7, st.oy - 0.8, 0.2, 0, 7); ctx.fill();
    }
  }
  // hats
  const sh = st.shell;
  if (sh) {
    for (const h of sh.hats) {
      if (!h.alive) continue;
      const [x, y] = hatPos(st, sh, h);
      const bob = sh.phase === 'pick' ? Math.sin(now * 5 + h.slot) * 0.06 : 0;
      drawHat(ctx, x, y + bob, h.lift, h.real && h.lift > 0.05, h.fake ? 0.86 + 0.1 * Math.sin(now * 23) : 1, sh.phase === 'pick');
    }
  }
  // paper clowns
  const pt = st.potato;
  if (pt) for (const d of pt.decoys) if (d.alive) drawDecoy(ctx, d.x, d.y, now);
}

function drawHat(ctx: CanvasRenderingContext2D, x: number, y: number, lift: number, card: boolean, alpha: number, target: boolean) {
  const up = lift * 1.3;
  if (target) { // shoot me
    ctx.strokeStyle = 'rgba(255,210,60,0.55)'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(x, y - 0.4, MIRTH.shell.hatR, 0, 7); ctx.stroke();
  }
  ctx.save(); ctx.translate(x, y); ctx.scale(1.3, 1.3); ctx.translate(-x, -y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + 0.15, 0.62, 0.22, 0, 0, 7); ctx.fill();
  if (card) { // the king card underneath
    ctx.fillStyle = '#fff8ee'; ctx.fillRect(x - 0.22, y - 0.55, 0.44, 0.62);
    ctx.strokeStyle = '#c42a5a'; ctx.lineWidth = 0.03; ctx.strokeRect(x - 0.22, y - 0.55, 0.44, 0.62);
    ctx.fillStyle = '#c42a5a'; ctx.font = 'bold 0.32px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('K', x, y - 0.24);
  }
  ctx.globalAlpha = alpha;
  const hy = y - up;
  ctx.fillStyle = '#1c1024';
  ctx.beginPath(); ctx.ellipse(x, hy + 0.05, 0.62, 0.2, 0, 0, 7); ctx.fill(); // brim
  ctx.fillStyle = '#2a1636';
  ctx.beginPath(); ctx.moveTo(x - 0.42, hy + 0.02); ctx.lineTo(x - 0.36, hy - 0.85); ctx.lineTo(x + 0.36, hy - 0.85); ctx.lineTo(x + 0.42, hy + 0.02); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3a2048'; ctx.beginPath(); ctx.ellipse(x, hy - 0.85, 0.36, 0.11, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#ff5ad8'; ctx.fillRect(x - 0.41, hy - 0.22, 0.82, 0.12); // band
  ctx.fillStyle = '#ffd23c'; ctx.beginPath(); ctx.arc(x, hy - 0.16, 0.06, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawDecoy(ctx: CanvasRenderingContext2D, x: number, y: number, now: number) {
  const sway = Math.sin(now * 6 + x) * 0.08;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x, y + 0.42, 0.35, 0.12, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff4e0'; // flat paper body
  ctx.beginPath(); ctx.moveTo(x + sway, y - 0.5); ctx.lineTo(x + 0.3, y + 0.4); ctx.lineTo(x - 0.3, y + 0.4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#ff5ad8'; ctx.lineWidth = 0.03; ctx.stroke();
  ctx.fillStyle = '#fff4e0'; ctx.beginPath(); ctx.arc(x + sway, y - 0.55, 0.2, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff2a6a'; ctx.beginPath(); ctx.arc(x + sway, y - 0.52, 0.05, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2a1636'; ctx.lineWidth = 0.025;
  ctx.beginPath(); ctx.arc(x + sway, y - 0.5, 0.09, 0.3, Math.PI - 0.3); ctx.stroke();
}

/** The Mirthmaker: a floating harlequin puppet in a porcelain mask, with cards and dice circling it. */
export function drawMirth(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.mirth, r = m.def.radius, now = performance.now() / 1000;
  const hot = m.enraged, flash = m.flash > 0;
  const bob = Math.sin(m.wobble * 1.5) * 0.12;
  const x = m.x, y = m.y - 0.35 + bob;
  const dancing = !!st?.dance && !st.potato && !st.shell;
  const spin = dancing ? Math.sin(now * 4) * 0.25 : 0;
  // shadow on the floor
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 1.15, r * 0.9, r * 0.3, 0, 0, 7); ctx.fill();
  // marionette strings (one snapped in All In)
  ctx.strokeStyle = 'rgba(230,220,255,0.35)'; ctx.lineWidth = 0.02;
  const strings: [number, number][] = [[-0.85, -0.1], [0.85, -0.1], [0, -1.25], [-0.35, 0.95], [0.35, 0.95]];
  strings.forEach(([sx, sy], i) => {
    if (hot && i !== 2) return;
    ctx.beginPath(); ctx.moveTo(x + sx * r, y + sy * r); ctx.lineTo(x + sx * r * 0.4, y - 7); ctx.stroke();
  });
  // orbiting cards and dice (behind)
  const orbit = (front: boolean) => {
    for (let i = 0; i < 4; i++) {
      const a = now * 1.4 + (i / 4) * Math.PI * 2, z = Math.sin(a);
      if ((z > 0) !== front) continue;
      const ox = x + Math.cos(a) * r * 1.7, oy = y + z * r * 0.5 + 0.2;
      ctx.save(); ctx.translate(ox, oy); ctx.rotate(a * 0.7);
      if (i % 2) { ctx.fillStyle = '#fff8ee'; ctx.fillRect(-0.15, -0.21, 0.3, 0.42); ctx.fillStyle = i === 1 ? '#c42a5a' : '#2a1636'; ctx.font = 'bold 0.2px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(i === 1 ? '♥' : '♠', 0, 0); }
      else { ctx.fillStyle = '#f4f0ff'; ctx.fillRect(-0.14, -0.14, 0.28, 0.28); ctx.fillStyle = '#2a1636'; for (const [dx, dy] of [[-0.07, -0.07], [0.07, 0.07], [0, 0]]) { ctx.beginPath(); ctx.arc(dx, dy, 0.03, 0, 7); ctx.fill(); } }
      ctx.restore();
    }
  };
  orbit(false);
  ctx.save(); ctx.translate(x, y); ctx.rotate(spin * 0.3);
  // coat with a harlequin pattern
  const coat = new Path2D();
  coat.moveTo(-r * 0.55, -r * 0.35); coat.lineTo(r * 0.55, -r * 0.35); coat.lineTo(r * 0.95, r * 1.0); coat.lineTo(-r * 0.95, r * 1.0); coat.closePath();
  ctx.fillStyle = flash ? '#fff' : hot ? '#3a0a1a' : '#2a1636'; ctx.fill(coat);
  ctx.save(); ctx.clip(coat);
  for (let j = 0; j < 5; j++) for (let i = -4; i <= 4; i++) {
    if ((i + j) % 2) continue;
    const cx = i * r * 0.32, cy = -r * 0.35 + j * r * 0.34;
    ctx.fillStyle = flash ? '#fff' : hot ? '#a01a3a' : (i + j) % 4 ? '#5a2a6e' : '#c42a8a';
    ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.17); ctx.lineTo(cx + r * 0.16, cy); ctx.lineTo(cx, cy + r * 0.17); ctx.lineTo(cx - r * 0.16, cy); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = 0.05; ctx.stroke(coat);
  // zig-zag hem
  ctx.fillStyle = '#ffd23c';
  for (let i = 0; i < 6; i++) { const hx = -r * 0.95 + (i + 0.5) * (r * 1.9 / 6); ctx.beginPath(); ctx.moveTo(hx - 0.13, r); ctx.lineTo(hx, r + 0.16); ctx.lineTo(hx + 0.13, r); ctx.fill(); }
  // thin arms; the right one twirls the cane
  ctx.strokeStyle = flash ? '#fff' : '#1c1024'; ctx.lineWidth = 0.12; ctx.lineCap = 'round';
  const wave = Math.sin(m.wobble * 3) * 0.3;
  ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.2); ctx.quadraticCurveTo(-r * 1.1, r * 0.1, -r * 1.05, -r * 0.5 + wave); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(r * 0.5, -r * 0.2); ctx.quadraticCurveTo(r * 1.05, r * 0.2, r * 0.95, r * 0.45); ctx.stroke();
  ctx.fillStyle = '#f4f0ff';
  ctx.beginPath(); ctx.arc(-r * 1.05, -r * 0.5 + wave, 0.1, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(r * 0.95, r * 0.45, 0.1, 0, 7); ctx.fill();
  const ca = now * (dancing ? 6 : 1.5);
  ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = 0.06;
  ctx.beginPath(); ctx.moveTo(r * 0.95 - Math.cos(ca) * 0.6, r * 0.45 - Math.sin(ca) * 0.6); ctx.lineTo(r * 0.95 + Math.cos(ca) * 0.6, r * 0.45 + Math.sin(ca) * 0.6); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(r * 0.95 + Math.cos(ca) * 0.6 - 0.1, r * 0.45 + Math.sin(ca) * 0.6 - 0.1, 0.2, 0.2);
  // ruff collar
  ctx.fillStyle = flash ? '#fff' : '#f4eeff';
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2, rr = i % 2 ? r * 0.42 : r * 0.58; const px = Math.cos(a) * rr, py = -r * 0.42 + Math.sin(a) * rr * 0.35; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(80,40,100,0.6)'; ctx.lineWidth = 0.025; ctx.stroke();
  // jester hat: three floppy points with bells
  const hy = -r * 1.15;
  for (const sd of [-1, 0, 1]) {
    const sw = Math.sin(m.wobble * 2.5 + sd) * 0.12;
    const tipX = sd * r * 0.85 + sw, tipY = hy - (sd ? r * 0.25 : r * 0.75);
    ctx.fillStyle = flash ? '#fff' : sd === 0 ? (hot ? '#c41a3a' : '#c42a8a') : hot ? '#3a0a1a' : '#5a2a6e';
    ctx.beginPath(); ctx.moveTo(-r * 0.4, hy + r * 0.12); ctx.quadraticCurveTo(sd * r * 0.4, hy - r * 0.5, tipX, tipY); ctx.lineTo(r * 0.4, hy + r * 0.12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd23c'; ctx.beginPath(); ctx.arc(tipX, tipY, 0.09, 0, 7); ctx.fill();
  }
  // the porcelain mask
  const fy = -r * 0.78;
  const mg = ctx.createRadialGradient(-r * 0.12, fy - r * 0.15, 0.05, 0, fy, r * 0.5);
  mg.addColorStop(0, '#ffffff'); mg.addColorStop(1, flash ? '#fff' : '#e4dcef');
  ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(0, fy, r * 0.4, r * 0.47, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(60,30,80,0.5)'; ctx.lineWidth = 0.03; ctx.stroke();
  // cheek diamonds
  ctx.fillStyle = '#c42a8a';
  for (const sd of [-1, 1]) { const cx = sd * r * 0.22, cy = fy + r * 0.12; ctx.beginPath(); ctx.moveTo(cx, cy - 0.08); ctx.lineTo(cx + 0.05, cy); ctx.lineTo(cx, cy + 0.08); ctx.lineTo(cx - 0.05, cy); ctx.fill(); }
  const mood = st?.mood ?? 'smile';
  // eyes
  ctx.strokeStyle = '#1c1024'; ctx.lineWidth = 0.05; ctx.lineCap = 'round';
  for (const sd of [-1, 1]) {
    const ex = sd * r * 0.16, ey = fy - r * 0.1;
    ctx.beginPath();
    if (mood === 'smile') ctx.arc(ex, ey + 0.04, 0.08, Math.PI * 1.15, Math.PI * 1.85);
    else if (mood === 'smirk') { ctx.moveTo(ex - 0.08, ey - (sd > 0 ? 0.03 : 0)); ctx.lineTo(ex + 0.08, ey + (sd > 0 ? 0 : 0.03)); }
    else if (mood === 'annoyed') { ctx.moveTo(ex - 0.08, ey); ctx.lineTo(ex + 0.08, ey); }
    else { ctx.moveTo(ex - 0.08 * sd, ey - 0.06); ctx.lineTo(ex + 0.08 * sd, ey + 0.02); }
    ctx.stroke();
  }
  // mouth
  ctx.beginPath();
  if (mood === 'smile') ctx.arc(0, fy + r * 0.1, r * 0.2, 0.2, Math.PI - 0.2);
  else if (mood === 'smirk') { ctx.moveTo(-r * 0.15, fy + r * 0.22); ctx.quadraticCurveTo(r * 0.05, fy + r * 0.3, r * 0.2, fy + r * 0.12); }
  else if (mood === 'annoyed') { ctx.moveTo(-r * 0.14, fy + r * 0.24); ctx.lineTo(r * 0.14, fy + r * 0.22); }
  else ctx.arc(0, fy + r * 0.36, r * 0.16, Math.PI + 0.3, -0.3);
  ctx.stroke();
  if (hot) { // the mask cracks and a red eye glares through
    ctx.strokeStyle = '#1c1024'; ctx.lineWidth = 0.035;
    ctx.beginPath(); ctx.moveTo(r * 0.05, fy - r * 0.46); ctx.lineTo(r * 0.12, fy - r * 0.22); ctx.lineTo(r * 0.02, fy - r * 0.05); ctx.lineTo(r * 0.14, fy + r * 0.2); ctx.lineTo(r * 0.06, fy + r * 0.45); ctx.stroke();
    ctx.fillStyle = 'rgba(255,30,60,0.35)'; ctx.beginPath(); ctx.arc(r * 0.16, fy - r * 0.1, 0.16, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff2a4a'; ctx.beginPath(); ctx.arc(r * 0.16, fy - r * 0.1, 0.06, 0, 7); ctx.fill();
  }
  ctx.restore();
  orbit(true);
  // the fan of cards it hides behind (Hot Potato, later passes)
  const pt = st?.potato;
  if (pt && pt.passes >= MIRTH.potato.fanAt) {
    const P = MIRTH.potato;
    for (let i = 0; i < 7; i++) {
      const a = pt.fanAng - P.fanArc + (i / 6) * P.fanArc * 2;
      ctx.save(); ctx.translate(m.x + Math.cos(a) * P.fanR, m.y + Math.sin(a) * P.fanR); ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#fff8ee'; ctx.fillRect(-0.2, -0.28, 0.4, 0.56);
      ctx.strokeStyle = '#c42a5a'; ctx.lineWidth = 0.03; ctx.strokeRect(-0.2, -0.28, 0.4, 0.56);
      ctx.fillStyle = i % 2 ? '#c42a5a' : '#2a1636'; ctx.font = 'bold 0.22px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(i % 2 ? '♦' : '♣', 0, 0);
      ctx.restore();
    }
  }
}

/** Above everyone: the roulette wheel, the card on show and the bomb. */
export function drawMirthAir(ctx: CanvasRenderingContext2D, m: Monster) {
  const st = m.mirth;
  if (!st) return;
  const now = performance.now() / 1000;
  if (st.phase === 'roulette') {
    const wheel = wheelOf(st), x = m.x, y = m.y - 3.4, R = 1.15, s = (Math.PI * 2) / wheel.length;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc(x, y, R + 0.15, 0, 7); ctx.fill();
    wheel.forEach((g, i) => {
      ctx.fillStyle = GAME_COLOR[g];
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, st.wheel + i * s, st.wheel + (i + 1) * s); ctx.closePath(); ctx.fill();
      const a = st.wheel + (i + 0.5) * s;
      ctx.fillStyle = '#1c1024'; ctx.font = 'bold 0.36px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(g === 'dance' ? '✦' : g === 'shell' ? '♛' : g === 'potato' ? '✹' : g === 'copy' ? '◈' : '♠', x + Math.cos(a) * R * 0.62, y + Math.sin(a) * R * 0.62);
    });
    ctx.strokeStyle = '#ffd23c'; ctx.lineWidth = 0.08; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ffd23c'; ctx.beginPath(); ctx.arc(x, y, 0.14, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x, y - R + 0.25); ctx.lineTo(x - 0.18, y - R - 0.25); ctx.lineTo(x + 0.18, y - R - 0.25); ctx.closePath(); ctx.fill();
  }
  // the card on show above the hats
  const sh = st.shell;
  if (sh && sh.phase === 'show') {
    const real = sh.hats.find((h) => h.real)!;
    const [hx, hy] = hatPos(st, sh, real);
    const k = clamp(sh.t / MIRTH.shell.show, 0, 1), cy = hy - 0.6 - 1.4 * k;
    ctx.fillStyle = 'rgba(255,230,120,0.3)'; ctx.beginPath(); ctx.arc(hx, cy, 0.6, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff8ee'; ctx.fillRect(hx - 0.3, cy - 0.42, 0.6, 0.84);
    ctx.strokeStyle = '#c42a5a'; ctx.lineWidth = 0.04; ctx.strokeRect(hx - 0.3, cy - 0.42, 0.6, 0.84);
    ctx.fillStyle = '#c42a5a'; ctx.font = 'bold 0.45px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('K', hx, cy);
  }
  // the bomb
  const pt = st.potato;
  if (pt) {
    const b = pt.bomb, onYou = b.holder === 'player';
    if (onYou) { // fuse ring around you
      const k = Math.max(0, b.t) / b.max;
      ctx.strokeStyle = k < 0.3 && Math.sin(now * 30) > 0 ? '#fff' : '#ff8a3a'; ctx.lineWidth = 0.1;
      ctx.beginPath(); ctx.arc(b.x, b.y + 0.85, 0.85, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 0.36px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(Math.max(0, b.t).toFixed(1), b.x, b.y - 0.55);
    }
    const pulse = onYou && b.t < 1.5 ? 1 + 0.12 * Math.sin(now * 30) : 1, R = 0.32 * pulse;
    const g = ctx.createRadialGradient(b.x - 0.1, b.y - 0.1, 0.03, b.x, b.y, R);
    g.addColorStop(0, '#6a5a7a'); g.addColorStop(1, '#14101a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ff5ad8'; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.arc(b.x, b.y, R * 0.7, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(b.x, b.y - R); ctx.quadraticCurveTo(b.x + 0.12, b.y - R - 0.15, b.x + 0.05, b.y - R - 0.25); ctx.stroke();
    ctx.fillStyle = Math.sin(now * 40) > 0 ? '#fff3a0' : '#ffb347'; ctx.beginPath(); ctx.arc(b.x + 0.05, b.y - R - 0.27, 0.07, 0, 7); ctx.fill();
  }
}
