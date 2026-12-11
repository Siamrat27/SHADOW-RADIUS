// Stage bosses: summon event, stage progression, and each boss's AI + drawing.
//   Stage 1 — Dread Juggernaut: Cleave, Rampage Dash, Seismic Slam, Bloodlust (+50% speed)
//   Stage 2 — Abyss Warden:     Orb Nova, Abyss Beam (can overlap), Bloodlust (non-stop orb spiral)
//   Stage 3 — Hollow Reaper:    see reaper.ts
//   Stage 4 — Eclipse Twins:    see twins.ts (two bodies, one HP pool on Sol)
//   Stage 5 — Lantern Wraith:   see wraith.ts
//   Stage 6 — Pyre Tyrant:      see pyre.ts
//   Stage 7 — Mirthmaker:       see mirth.ts (can't be hurt: win its games)
//   Stage 8 — Aurael:           see aurael.ts (two forms behind one bar; the end of chapter 1)
// After the roster ends it loops with stronger stats.
import { type TrackName, audio } from '../audio';
import { AURAEL, BOSS, BossKind, CHALLENGE, MAP_SIZE, MONSTERS, NIGHTMARE, PYRE, REAPER, RUSH_ROSTER, BOSS_ROSTER, TWINS, WARDEN, WRAITH } from './config';
import { drawLuna, drawSol, spawnLuna, updateLuna, updateSol } from './twins';
import { BOSS_PAL, PAL, fxDecal, fxExplode, fxFlash, fxGather, fxGhost, fxIntro, fxLight, fxPunch, fxRing, fxSlash, fxV } from './bossfx';
import { drawReaper, updateReaper } from './reaper';
import { drawWraith, updateWraith, wraithOpeners } from './wraith';
import { drawPyre, pyreOpeners, updatePyre } from './pyre';
import { drawMirth, mirthOpeners, updateMirth } from './mirth';
import { auraelOpeners, drawAurael, updateAurael } from './aurael';
import { type Monster, silence } from './monster';
import { nmBossDown, updateNightmare } from './nightmare';
import { PR, Summon, World, clamp, rand } from './world';

/** Accent colour per boss for the intro card. */
const BOSS_COLOR: Partial<Record<string, string>> = { juggernaut: '#ff6a3a', warden: '#b26bff', reaper: '#6ff0e0', sol: '#ffc24a', wraith: '#8fd8ff', pyre: '#ff6a1a', mirth: '#ff5ad8', aurael: '#ffd96a' };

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
  const pair = w.challenge ? CHALLENGE.pairs[Math.min(w.stage, CHALLENGE.pairs.length) - 1] : null;
  const kind = pair ? pair.bosses[0] : bossKindFor(w.stage);
  const p = w.p, R = BOSS.summonDist, r = MONSTERS[kind].radius + 0.5;
  // every boss fight starts in the middle of the map, so the boss never lands against an edge
  for (let i = 0; i < 16; i++) w.burst(p.x, p.y, '#ff4d5e', 1);
  p.x = p.y = MAP_SIZE / 2;
  p.dashT = 0; p.kbT = 0;
  fxRing(w.fx, p.x, p.y, 2.5, '#ff4d5e', 0.5, 0.2);
  for (let i = 0; i < 16; i++) w.burst(p.x, p.y, '#ffb347', 1);
  const a = Math.random() * Math.PI * 2;
  const x = p.x + Math.cos(a) * R, y = p.y + Math.sin(a) * R;
  w.summon = { x: clamp(x, r, MAP_SIZE - r), y: clamp(y, r, MAP_SIZE - r), t: BOSS.summonDelay, kind };
  if (pair) { // the second one comes in on the far side: the player starts caught between them
    const k2 = pair.bosses[1], r2 = MONSTERS[k2].radius + 0.5;
    w.summon.also = { x: clamp(p.x - Math.cos(a) * R, r2, MAP_SIZE - r2), y: clamp(p.y - Math.sin(a) * R, r2, MAP_SIZE - r2), kind: k2 };
  }
  w.shake = 1.2;
  w.banner = pair
    ? { text: '⚠ CHALLENGE ⚠', sub: `PAIR ${w.stage} / ${CHALLENGE.pairs.length} · ${pair.name}`, color: '#ff4d5e', life: 3 }
    : { text: '⚠ BOSS ⚠', sub: `STAGE ${w.stage} · ${(MONSTERS[kind].title ?? MONSTERS[kind].name).toUpperCase()}`, color: '#ff4d5e', life: 3 };
  audio.sfx('warning');
  audio.music(BOSS_THEME[kind]);
}

/** Each boss has its own theme song. */
const BOSS_THEME: Record<BossKind, TrackName> = { juggernaut: 'juggernaut', warden: 'warden', reaper: 'reaper', sol: 'twins', wraith: 'wraith', pyre: 'pyre', mirth: 'mirth', aurael: 'seraph' };

/** Counts the summoning circle down and brings the boss in when it finishes. */
export function updateSummon(w: World, dt: number) {
  const s = w.summon;
  if (!s) return;
  s.t -= dt;
  for (let i = 0; i < 3; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(0.5, 2.2);
    w.particles.push({ x: s.x + Math.cos(a) * r, y: s.y + Math.sin(a) * r, vx: -Math.cos(a) * 2, vy: -Math.sin(a) * 2 - 1, life: 0.5, max: 0.5, color: i ? '#ff3344' : '#ffb347', size: 0.12 });
  }
  if (s.also) for (let i = 0; i < 3; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(0.5, 2.2);
    w.particles.push({ x: s.also.x + Math.cos(a) * r, y: s.also.y + Math.sin(a) * r, vx: -Math.cos(a) * 2, vy: -Math.sin(a) * 2 - 1, life: 0.5, max: 0.5, color: i ? '#ff3344' : '#ffb347', size: 0.12 });
  }
  if (s.t > 0) return;
  w.summon = null;
  const m = bringBoss(w, s.kind ?? bossKindFor(w.stage), s.x, s.y);
  w.boss = m;
  if (s.also) {
    bringBoss(w, s.also.kind, s.also.x, s.also.y);
    const pair = CHALLENGE.pairs[Math.min(w.stage, CHALLENGE.pairs.length) - 1];
    fxIntro(w.fx, pair.name, `CHALLENGE · PAIR ${w.stage} / ${CHALLENGE.pairs.length}`, BOSS_COLOR[m.kind] ?? '#ff4d5e');
  } else fxIntro(w.fx, (m.def.title ?? m.def.name).toUpperCase(), m.def.epithet ?? '', BOSS_COLOR[m.kind] ?? '#ff4d5e');
  w.shake = 1.2;
  fxFlash(w.fx, '#fff', 0.6);
  audio.sfx('roar');
}

/** Puts one boss on the field at (x, y) with its stage stats and openers. */
function bringBoss(w: World, kind: BossKind, x: number, y: number): Monster {
  const s = { x, y };
  const m = w.spawn(kind, { x, y })!;
  const n = w.challenge ? 0 : bossLoop(w.stage);
  const mult = w.nightmare ? NIGHTMARE.bossMult : 1; // spawn() already doubled ATK in Nightmare
  m.maxHp = m.hp = Math.round(m.def.hp * (1 + BOSS.hpGrowth * n) * mult);
  m.expValue = Math.round((m.def.exp + BOSS.expGrowth * n) * mult);
  m.atkCd = 1; m.slamCd = 3; m.rampCd = 4; // Juggernaut openers
  m.novaCd = 1.5; m.beamCd = 4; // Warden openers
  m.stepCd = REAPER.step.first; m.veilCd = REAPER.veil.first; // Reaper openers
  if (m.kind === 'wraith') wraithOpeners(m);
  if (m.kind === 'pyre') pyreOpeners(m);
  if (m.kind === 'mirth') { m.maxHp = m.hp = m.def.hp + (w.nightmare ? 1 : 0); mirthOpeners(m, w.nightmare); } // always 4 games (Nightmare: 5, with Copycat)
  if (m.kind === 'aurael') auraelOpeners(m);
  const tune = w.challenge ? CHALLENGE.pairs[Math.min(w.stage, CHALLENGE.pairs.length) - 1].tune[kind] : undefined;
  if (tune?.hp) m.maxHp = m.hp = tune.hp;
  if (tune?.dmg) m.dmg = tune.dmg;
  m.faceX = Math.sign(w.p.x - s.x) || 1; m.faceY = 0;
  if (m.kind === 'sol') spawnLuna(w, m);
  fxRing(w.fx, s.x, s.y, 9, '#ff3344', 0.8, 0.3);
  fxRing(w.fx, s.x, s.y, 5, '#ffb347', 0.6, 0.2);
  fxDecal(w.fx, s.x, s.y, 3.2, 'crack', '#ff5a2a', 9);
  for (let i = 0; i < 50; i++) w.burst(s.x, s.y, i % 2 ? '#ff3344' : '#5b3a2e', 1);
  return m;
}

/** The other boss of a Challenge pair that's still fighting, if any (Luna rides on Sol). */
export function otherBoss(w: World, m: Monster): Monster | null {
  if (!w.challenge) return null;
  return w.monsters.find((o) => o !== m && o.def.boss && o.hp > 0 && o.kind !== 'luna' && o.link !== m) ?? null;
}

/** Boss died: next stage, gauge resets. */
export function onBossKilled(w: World, m: Monster) {
  const rest = otherBoss(w, m); // Challenge: the round goes on while its partner stands
  w.boss = rest;
  nmBossDown(w, m);
  if (!rest) w.stage++;
  fxFlash(w.fx, '#fff', 0.75);
  fxRing(w.fx, m.x, m.y, 12, '#ffd27a', 1, 0.35);
  fxRing(w.fx, m.x, m.y, 7, '#ff4d5e', 0.7, 0.25);
  fxDecal(w.fx, m.x, m.y, 3.5, 'scorch', 'rgba(20,8,4,0.85)', 10);
  // twin bosses die together
  // the Wraith's wisps fade with it, and its curse lifts
  if (m.kind === 'wraith' || !rest) for (const o of w.monsters) if (o.kind === 'wisp' || o.kind === 'soul') { o.hp = 0; for (let i = 0; i < 6; i++) w.burst(o.x, o.y, '#bfe8ff', 1); }
  w.p.curseT = 0; w.p.rootT = 0;
  for (const o of w.monsters) if (o.link === m) { o.hp = 0; for (let i = 0; i < 60; i++) w.burst(o.x, o.y, i % 2 ? o.def.color : '#ffd27a', 1); }
  // clear every projectile still in flight, with a small pop where each one was
  for (const a of w.acids) w.burst(a.x, a.y, a.color, 3);
  w.acids.length = 0;
  // victory reward: full heal (Nightmare: half of max HP; Boss Rush heals part of it between bosses instead)
  if (!w.rush) {
    const before = w.p.hp;
    w.p.hp = Math.min(w.p.maxHp, w.p.hp + w.p.maxHp * (w.nightmare ? NIGHTMARE.bossHeal : 1));
    const healed = Math.ceil(w.p.hp - before);
    if (healed > 0) w.addText(w.p.x, w.p.y - 1.1, `+${healed} HP`, '#7dffb0');
    for (let i = 0; i < 16; i++) w.burst(w.p.x, w.p.y, '#7dffb0', 1);
  }
  w.gauge = 0;
  for (let i = 0; i < 40; i++) w.burst(m.x, m.y, i % 2 ? m.def.color : '#ffd27a', 1);
  if (m.kind === 'aurael') { // the Fallen comes apart into feathers, black and white
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(2, 9);
      fxV(w.fx, 'shard', m.x, m.y - 0.6, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, life: rand(1.4, 2.4), size: rand(0.16, 0.3), drag: 1.2, pal: i % 2 ? PAL.holy : ['#2a0a18', '#120408', '#000'] });
    }
    fxExplode(w.fx, m.x, m.y, 3, 'void', { debris: 0, smoke: 12, sparks: 30, up: 1 });
  }
  const pal = m.kind === 'aurael' ? 'holy' : BOSS_PAL[m.kind] ?? 'fire'; // it comes apart in its own colours
  fxExplode(w.fx, m.x, m.y, m.def.radius * 2.2, pal, { debris: 18, smoke: 14, sparks: 50, up: 1 });
  fxExplode(w.fx, m.x, m.y, m.def.radius * 1.2, 'holy', { smoke: 0, ring: false });
  fxLight(w.fx, m.x, m.y, 16, PAL[pal][2], 1.6, 0.8);
  fxPunch(w.fx, 1);
  w.banner = w.challenge
    ? (rest
      ? { text: 'ONE DOWN', sub: `${(m.def.title ?? m.def.name).toUpperCase()} DEFEATED`, color: '#ffd27a', life: 2.5 }
      : w.stage > CHALLENGE.pairs.length
        ? { text: 'CHALLENGE CLEARED', sub: '', color: '#ffd27a', life: 4 }
        : { text: `PAIR ${w.stage - 1} / ${CHALLENGE.pairs.length}`, sub: 'BOTH DEFEATED', color: '#ffd27a', life: 3 })
    : w.rush
    ? (w.stage > RUSH_ROSTER.length
      ? { text: 'BOSS RUSH CLEARED', sub: '', color: '#ffd27a', life: 4 }
      : { text: `BOSS ${w.stage - 1} / ${RUSH_ROSTER.length}`, sub: 'BOSS DEFEATED', color: '#ffd27a', life: 3 })
    : { text: `STAGE ${w.stage}`, sub: `BOSS DEFEATED · +${m.expValue} EXP${w.nightmare ? ` · HP +${NIGHTMARE.bossHeal * 100}%` : ' · HP FULL'}`, color: '#ffd27a', life: 3 };
  w.shake = 0.5;
  audio.sfx('bossdown');
  if (!rest) audio.music('battle');
}

export function updateBoss(w: World, m: Monster, dt: number) {
  // Nightmare skill: while it holds the boss, the boss's own AI waits
  if (w.nightmare && updateNightmare(w, m, dt)) {
    m.flash -= dt;
    if (m.kind !== 'aurael') bossAura(w, m);
    m.x = clamp(m.x, m.def.radius, MAP_SIZE - m.def.radius);
    m.y = clamp(m.y, m.def.radius, MAP_SIZE - m.def.radius);
    return;
  }
  // left far behind: burrow and resurface near the player
  if (m.kind !== 'mirth' && Math.hypot(w.p.x - m.x, w.p.y - m.y) > BOSS.leashDist && m.state === 'chase' && m.beamT <= 0 && m.beamWarn <= 0) {
    const pt = w.ringPoint(m.def.radius);
    if (pt) { w.burst(m.x, m.y, m.def.color, 20); m.x = pt.x; m.y = pt.y; audio.sfx('roar', 3); }
  }
  m.flash -= dt;
  // Passive — Bloodlust (each boss reacts differently below). Luna follows Sol's shared HP.
  const enrageAt = m.kind === 'warden' ? WARDEN.bloodlust.hpFrac : m.kind === 'reaper' ? REAPER.bloodlust.hpFrac : m.kind === 'sol' ? TWINS.bloodlust.hpFrac : m.kind === 'wraith' ? WRAITH.bloodlust.hpFrac : m.kind === 'pyre' ? PYRE.bloodlust.hpFrac : m.kind === 'aurael' ? AURAEL.bloodlust.hpFrac : BOSS.bloodlust.hpFrac;
  if (m.kind !== 'mirth' && !m.link && !m.enraged && m.state !== 'nova' && m.hp < m.maxHp * (w.nightmare ? NIGHTMARE.bloodlustHp : enrageAt)) {
    m.enraged = true;
    w.banner = m.kind === 'wraith'
      ? { text: 'LAST LIGHT', sub: '', color: '#8fd8ff', life: 3 }
      : m.kind === 'pyre'
      ? { text: 'INFERNO', sub: '', color: '#ff7a1a', life: 3 }
      : m.kind === 'sol'
      ? { text: 'SOLAR FLARE', sub: '', color: '#ffb02a', life: 3 }
      : m.kind === 'aurael'
      ? (m.aurael?.phase === 2 ? { text: 'PARADISE LOST', sub: 'SURVIVE', color: '#ff2a4a', life: 3 } : { text: 'CHOIR OF HEAVEN', sub: '', color: '#ffd96a', life: 3 })
      : { text: 'BLOODLUST!', sub: '', color: '#ff2a2a', life: 2 };
    w.shake = 0.6;
    audio.sfx('roar');
  }
  if (!m.link) audio.intense = m.enraged; // Bloodlust adds a layer to the theme
  if (m.kind !== 'aurael') bossAura(w, m); // Aurael has its own (light / black feathers)
  if (m.kind === 'warden') updateWarden(w, m, dt);
  else if (m.kind === 'reaper') updateReaper(w, m, dt);
  else if (m.kind === 'sol') updateSol(w, m, dt);
  else if (m.kind === 'luna') updateLuna(w, m, dt);
  else if (m.kind === 'wraith') updateWraith(w, m, dt);
  else if (m.kind === 'pyre') updatePyre(w, m, dt);
  else if (m.kind === 'mirth') updateMirth(w, m, dt);
  else if (m.kind === 'aurael') updateAurael(w, m, dt);
  else { updateJuggernaut(w, m, dt); juggernautVents(w, m); }
  m.x = clamp(m.x, m.def.radius, MAP_SIZE - m.def.radius);
  m.y = clamp(m.y, m.def.radius, MAP_SIZE - m.def.radius);
}

/** Ambient smoke / embers rising off each boss (visual only). */
const AURA: Record<string, [string, string]> = {
  juggernaut: ['#2a1a12', '#ff6a2a'], warden: ['#2a1f55', '#d08bff'], reaper: ['#0a1214', '#6ff0e0'], sol: ['#6a3a08', '#ffd27a'], luna: ['#2a2450', '#e6e0ff'], wraith: ['#1a2a33', '#bfe8ff'], pyre: ['#2a0e06', '#ff7a1a'], mirth: ['#2a1035', '#ff7ad9'], aurael: ['#6a5a30', '#ffd96a'],
};
function bossAura(w: World, m: Monster) {
  if (m.hidden || m.veiled) return;
  const [smoke, ember] = AURA[m.kind] ?? ['#222', '#f44'];
  const r = m.def.radius;
  const pal = PAL[BOSS_PAL[m.kind] ?? 'fire'];
  if (Math.random() < 0.3) {
    const a = Math.random() * Math.PI * 2;
    fxV(w.fx, 'smoke', m.x + Math.cos(a) * r * 0.8, m.y + Math.sin(a) * r * 0.6, { vx: rand(-0.3, 0.3), vy: -rand(0.6, 1.3), life: rand(1, 1.5), size: rand(0.25, 0.4), grow: 0.45, drag: 0.6, pal });
  }
  if (Math.random() < (m.enraged ? 0.8 : w.nightmare ? 0.55 : 0.3)) {
    const a = Math.random() * Math.PI * 2;
    fxV(w.fx, 'ember', m.x + Math.cos(a) * r, m.y + Math.sin(a) * r * 0.7, { vx: rand(-0.5, 0.5), vy: -rand(1.2, 2.8), life: rand(0.7, 1.2), size: rand(0.03, 0.06), drag: 0.4, pal: m.enraged || w.nightmare ? PAL.blood : pal });
  }
  void smoke; void ember;
}

export function drawBoss(ctx: CanvasRenderingContext2D, m: Monster) {
  if (m.hidden && m.nm?.act === 'titan') return; // up in the air (Titan Fall)
  if (m.kind === 'warden') drawWarden(ctx, m);
  else if (m.kind === 'reaper') drawReaper(ctx, m);
  else if (m.kind === 'sol') drawSol(ctx, m);
  else if (m.kind === 'luna') drawLuna(ctx, m);
  else if (m.kind === 'wraith') drawWraith(ctx, m);
  else if (m.kind === 'pyre') drawPyre(ctx, m);
  else if (m.kind === 'mirth') drawMirth(ctx, m);
  else if (m.kind === 'aurael') drawAurael(ctx, m);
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
      if (m.enraged) {
        // Bloodlust: nothing but Rampage Dash, one charge after another until it dies
        m.state = 'telegraph'; m.t = B.rampage.telegraph; m.dashLeft = B.rampage.count;
        m.lockX = nx; m.lockY = ny; m.dashLen = dist + B.rampage.overshoot;
      } else if (m.slamCd <= 0 && dist <= B.slam.triggerDist) {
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
    case 'windup': { // Cleave: fan in front
      m.t -= dt;
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) {
        m.state = 'chase'; m.atkCd = B.cleave.cooldown;
        const C = B.cleave, front = (dx * m.lockX + dy * m.lockY) / dist;
        if (dist <= def.radius + C.length + PR && (front >= Math.cos(C.halfAngle) || dist <= def.radius + PR + 0.2)) {
          w.hurtPlayer(Math.round(atk * B.cleave.mult), m.x, m.y, false);
        }
        audio.sfx('hit');
        const la = Math.atan2(m.lockY, m.lockX);
        fxSlash(w.fx, m.x, m.y, la, def.radius + C.length * 0.95, C.halfAngle * 2, m.enraged ? '#ff5a3a' : '#ffb070', 0.25, 0.55);
        fxSlash(w.fx, m.x, m.y, la, def.radius + C.length * 0.55, C.halfAngle * 2, '#fff0d8', 0.2, 0.3);
        for (let i = 0; i < 22; i++) { // sparks off the blade, dust kicked up along the arc
          const a = la + rand(-C.halfAngle, C.halfAngle), rr = rand(def.radius, def.radius + C.length);
          if (i % 2) fxV(w.fx, 'streak', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(a) * rand(5, 11), vy: Math.sin(a) * rand(5, 11), life: rand(0.2, 0.35), size: 0.06, drag: 3, pal: PAL.steel });
          else fxV(w.fx, 'smoke', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(a) * 1.5, vy: Math.sin(a) * 1.5 - 0.3, life: 0.8, size: 0.3, grow: 0.6, drag: 2, pal: PAL.steel });
        }
        fxLight(w.fx, m.x + m.lockX * (def.radius + 1), m.y + m.lockY * (def.radius + 1), 3, '#ffb070', 0.3, 0.45);
        fxPunch(w.fx, 0.2);
      }
      break;
    }
    case 'telegraph': { // Rampage Dash aim
      m.t -= dt;
      if (m.t > 0.25) { m.lockX = nx; m.lockY = ny; m.dashLen = dist + B.rampage.overshoot; }
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t > 0 && Math.random() < 0.5) fxV(w.fx, 'smoke', m.x - m.lockX * def.radius + rand(-0.6, 0.6), m.y - m.lockY * def.radius + rand(-0.6, 0.6), { vx: -m.lockX * 2, vy: -m.lockY * 2 - 0.4, life: 0.7, size: 0.3, grow: 0.6, drag: 2, pal: PAL.steel }); // pawing the ground
      if (m.t <= 0) { m.state = 'dash'; m.t = m.dashLen / B.rampage.speed; m.dashHit = false; audio.sfx('dash'); fxPunch(w.fx, 0.25); }
      break;
    }
    case 'dash': {
      m.t -= dt;
      m.x += m.lockX * B.rampage.speed * dt; m.y += m.lockY * B.rampage.speed * dt;
      if (!m.dashHit && dist <= def.radius + PR + 0.1) {
        m.dashHit = true;
        w.hurtPlayer(Math.round(atk * B.rampage.mult), m.x, m.y, true);
      }
      for (const sd of [-1, 1]) { // dust and gravel thrown off both sides of the charge
        const bx = m.x - m.lockX * def.radius * 0.6 - m.lockY * sd * def.radius * 0.7, by = m.y - m.lockY * def.radius * 0.6 + m.lockX * sd * def.radius * 0.7;
        if (Math.random() < 0.7) fxV(w.fx, 'smoke', bx, by, { vx: -m.lockY * sd * 3 - m.lockX, vy: m.lockX * sd * 3 - m.lockY - 0.5, life: rand(0.6, 1), size: rand(0.3, 0.45), grow: 0.8, drag: 2.5, pal: PAL.steel });
        if (Math.random() < 0.15) fxV(w.fx, 'debris', bx, by, { vx: -m.lockY * sd * rand(2, 4), vy: m.lockX * sd * rand(2, 4), vz: rand(3, 6), life: 1, size: rand(0.07, 0.13), pal: PAL.steel });
      }
      if (m.enraged && Math.random() < 0.8) fxV(w.fx, 'glow', m.x - m.lockX * def.radius, m.y - m.lockY * def.radius, { vx: rand(-1, 1), vy: -rand(1, 2.5), life: 0.4, size: 0.5, grow: -0.6, drag: 2, pal: PAL.blood });
      if (Math.random() < 0.6) fxGhost(w.fx, m.x, m.y, def.radius, m.enraged ? '#ff3a1a' : '#a8502a', 0.3);
      const hitWall = m.x <= def.radius || m.y <= def.radius || m.x >= MAP_SIZE - def.radius || m.y >= MAP_SIZE - def.radius;
      if (hitWall) { w.shake = Math.max(w.shake, 0.3); fxRing(w.fx, m.x, m.y, 3, '#ffb070', 0.35); fxExplode(w.fx, m.x + m.lockX * def.radius, m.y + m.lockY * def.radius, 1, 'steel', { debris: 6, smoke: 5 }); fxPunch(w.fx, 0.4); }
      if (m.t <= 0 || hitWall) {
        if (m.enraged) m.dashLeft = Math.max(m.dashLeft, 2); // Bloodlust: never runs out of charges
        m.dashLeft--;
        if (m.dashLeft > 0) { m.state = 'telegraph'; m.t = B.rampage.retarget; }
        else { m.state = 'recover'; m.t = 0.9; m.rampCd = B.rampage.cooldown; }
      }
      break;
    }
    case 'slam': { // Seismic Slam: 5×5 around itself
      m.t -= dt;
      fxGather(w.fx, m.x, m.y, B.slam.size * 0.6, 'steel', 2);
      if (Math.random() < 0.3) fxV(w.fx, 'debris', m.x + rand(-2, 2), m.y + rand(-2, 2), { vz: rand(1.5, 3), life: 0.5, size: rand(0.05, 0.1), pal: PAL.steel }); // pebbles hop as the ground trembles
      if (m.t <= 0) {
        m.state = 'recover'; m.t = 0.5; m.slamCd = B.slam.cooldown;
        w.shake = Math.max(w.shake, 0.7);
        audio.sfx('slam');
        const h = B.slam.size / 2;
        fxRing(w.fx, m.x, m.y, h * 1.45, '#ffb070', 0.55, 0.35);
        fxRing(w.fx, m.x, m.y, h * 0.9, '#ff4a2a', 0.4, 0.25);
        fxDecal(w.fx, m.x, m.y, h, 'crack', '#ff6a2a', 8);
        fxFlash(w.fx, '#ff8a4a', 0.18);
        fxExplode(w.fx, m.x, m.y, 1.4, 'steel', { debris: 16, smoke: 4, up: 0.3 });
        for (let i = 0; i < 36; i++) { // a wall of dust rolling out over the square
          const e = rand(-h, h), side = Math.floor(Math.random() * 4);
          const px = side < 2 ? e : side === 2 ? -h : h, py = side < 2 ? (side ? h : -h) : e;
          fxV(w.fx, 'smoke', m.x + px * 0.6, m.y + py * 0.6, { vx: px * 2.2, vy: py * 2.2 - 0.3, life: rand(0.8, 1.3), size: rand(0.4, 0.6), grow: 0.9, drag: 3, pal: PAL.steel });
        }
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.4; fxV(w.fx, 'glow', m.x + Math.cos(a) * h * 0.7, m.y + Math.sin(a) * h * 0.7, { vy: -rand(1, 2), life: 0.5, size: 0.6, grow: -0.6, pal: PAL.fire }); }
        fxPunch(w.fx, 0.75);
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
  const now = performance.now();
  const spin = now / 400;
  // dark pool spreading under the circle
  const pool = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, R * 1.8);
  pool.addColorStop(0, `rgba(60,0,8,${0.5 + 0.4 * k})`); pool.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pool; ctx.beginPath(); ctx.arc(s.x, s.y, R * 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = `rgba(120,0,15,${0.25 + 0.35 * k})`;
  ctx.beginPath(); ctx.arc(s.x, s.y, R * k, 0, 7); ctx.fill();

  ctx.save();
  ctx.shadowColor = '#ff2a3a'; ctx.shadowBlur = 12;
  ctx.strokeStyle = `rgba(255,60,70,${0.5 + 0.5 * k})`; ctx.lineWidth = 0.08;
  ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, 7); ctx.stroke();
  // outer rune band, counter-rotating
  ctx.lineWidth = 0.04;
  ctx.beginPath(); ctx.arc(s.x, s.y, R * 1.25, 0, 7); ctx.stroke();
  for (let i = 0; i < 16; i++) {
    const a = -spin * 0.6 + (i / 16) * Math.PI * 2;
    const rx = s.x + Math.cos(a) * R * 1.125, ry = s.y + Math.sin(a) * R * 1.125;
    const t = a + Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(rx - Math.cos(t) * 0.12, ry - Math.sin(t) * 0.12);
    ctx.lineTo(rx + Math.cos(a) * 0.1, ry + Math.sin(a) * 0.1);
    ctx.lineTo(rx + Math.cos(t) * 0.12, ry + Math.sin(t) * 0.12);
    ctx.stroke();
  }
  // pentagram
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = spin + (i * 2 * Math.PI * 2) / 5;
    const px = s.x + Math.cos(a) * R * 0.92, py = s.y + Math.sin(a) * R * 0.92;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.stroke();
  ctx.restore();

  // pillar of red light rising as the summon completes
  if (k > 0.35) {
    const q = (k - 0.35) / 0.65, H = 7 * q, wdt = R * (0.25 + 0.5 * q);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beam = ctx.createLinearGradient(s.x, s.y, s.x, s.y - H);
    beam.addColorStop(0, `rgba(255,60,70,${0.55 * q})`); beam.addColorStop(1, 'rgba(255,60,70,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(s.x - wdt / 2, s.y - H, wdt, H);
    ctx.fillStyle = `rgba(255,220,220,${0.4 * q})`;
    ctx.fillRect(s.x - wdt / 8, s.y - H * 0.8, wdt / 4, H * 0.8);
    // embers sucked upward
    for (let i = 0; i < 10; i++) {
      const t = ((now / 900 + i * 0.13) % 1), ex = s.x + Math.sin(i * 12.9 + now / 300) * wdt * 0.6;
      ctx.fillStyle = `rgba(255,140,120,${(1 - t) * q})`;
      ctx.beginPath(); ctx.arc(ex, s.y - H * t, 0.06, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
}

/** Steam from the Juggernaut's back vents; fire in Bloodlust (visual only). */
export function juggernautVents(w: World, m: Monster) {
  if (m.kind !== 'juggernaut' || m.hidden) return;
  const r = m.def.radius, bx = m.x - m.faceX * r * 0.7, by = m.y - m.faceY * r * 0.7;
  for (const s of [-1, 1]) {
    if (Math.random() > (m.state === 'dash' ? 0.6 : 0.12)) continue;
    const vx = bx - m.faceY * s * r * 0.4, vy = by + m.faceX * s * r * 0.4;
    fxV(w.fx, m.enraged ? 'glow' : 'smoke', vx, vy, { vx: -m.faceX * 1.2 + rand(-0.3, 0.3), vy: -m.faceY * 1.2 - rand(1, 2), life: m.enraged ? 0.45 : 0.9, size: m.enraged ? 0.45 : 0.25, grow: m.enraged ? -0.5 : 0.7, drag: 1.5, pal: m.enraged ? PAL.blood : PAL.steel });
  }
}

function drawJuggernaut(ctx: CanvasRenderingContext2D, m: Monster) {
  const def = m.def, r = def.radius, B = BOSS, now = performance.now();
  // --- telegraphs on the ground (same areas as the hitboxes)
  if (m.state === 'windup') {
    const k = 1 - m.t / B.cleave.windup;
    const a = Math.atan2(m.lockY, m.lockX), ha = B.cleave.halfAngle, far = r + B.cleave.length;
    ctx.fillStyle = `rgba(255,40,40,${0.16 + 0.2 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, far, a - ha, a + ha); ctx.closePath(); ctx.fill();
    ctx.fillStyle = `rgba(255,60,40,${0.2 + 0.3 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, r + (far - r) * k, a - ha, a + ha); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,200,140,${0.4 + 0.6 * k})`; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, far, a - ha, a + ha); ctx.closePath(); ctx.stroke();
    // three claw marks raking forward
    ctx.strokeStyle = `rgba(255,230,200,${0.3 + 0.6 * k})`; ctx.lineWidth = 0.07; ctx.lineCap = 'round';
    for (const s of [-0.55, 0, 0.55]) {
      const ca = a + s * ha;
      ctx.beginPath(); ctx.moveTo(m.x + Math.cos(ca) * r, m.y + Math.sin(ca) * r);
      ctx.lineTo(m.x + Math.cos(ca) * (r + (far - r) * k), m.y + Math.sin(ca) * (r + (far - r) * k)); ctx.stroke();
    }
  }
  if (m.state === 'telegraph') {
    const total = m.dashLeft === B.rampage.count ? B.rampage.telegraph : B.rampage.retarget;
    const k = Math.min(1, 1 - m.t / total);
    ctx.strokeStyle = `rgba(255,60,40,${0.2 + 0.4 * k})`; ctx.lineWidth = r * 2;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * m.dashLen, m.y + m.lockY * m.dashLen); ctx.stroke();
    // chevrons racing along the charge path
    const sx = -m.lockY, sy = m.lockX, step = 1.4, off = (now / 1000 * 6) % step;
    ctx.strokeStyle = `rgba(255,210,120,${0.45 + 0.55 * k})`; ctx.lineWidth = 0.12; ctx.lineJoin = 'miter';
    for (let d = r + off; d < m.dashLen; d += step) {
      const cx = m.x + m.lockX * d, cy = m.y + m.lockY * d, w2 = r * 0.6;
      ctx.beginPath();
      ctx.moveTo(cx - m.lockX * 0.4 + sx * w2, cy - m.lockY * 0.4 + sy * w2); ctx.lineTo(cx, cy); ctx.lineTo(cx - m.lockX * 0.4 - sx * w2, cy - m.lockY * 0.4 - sy * w2);
      ctx.stroke();
    }
  }
  if (m.state === 'slam') {
    const k = 1 - m.t / B.slam.charge, h = B.slam.size / 2;
    ctx.fillStyle = `rgba(255,30,30,${0.12 + 0.25 * k})`;
    ctx.fillRect(m.x - h, m.y - h, h * 2, h * 2);
    ctx.fillStyle = `rgba(255,60,60,${0.25 + 0.3 * k})`;
    ctx.fillRect(m.x - h * k, m.y - h * k, h * 2 * k, h * 2 * k);
    ctx.strokeStyle = `rgba(255,${120 + 100 * k},90,0.95)`; ctx.lineWidth = 0.08 + 0.08 * k;
    ctx.strokeRect(m.x - h, m.y - h, h * 2, h * 2);
    // fissures spreading out from the boss as it charges
    ctx.strokeStyle = `rgba(255,170,60,${0.4 + 0.6 * k})`; ctx.lineWidth = 0.07;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.4, L = h * k * (0.8 + 0.2 * Math.sin(i * 3.1));
      ctx.beginPath(); ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x + Math.cos(a + 0.2) * L * 0.5, m.y + Math.sin(a + 0.2) * L * 0.5);
      ctx.lineTo(m.x + Math.cos(a) * L, m.y + Math.sin(a) * L); ctx.stroke();
    }
  }
  // --- body (3x3 armored siege brute)
  const shakeX = m.state === 'slam' ? rand(-0.08, 0.08) : 0;
  const lift = m.state === 'slam' ? -0.25 * (1 - m.t / B.slam.charge) : 0; // rears up before slamming
  const x = m.x + shakeX, y = m.y + Math.sin(m.wobble * 3) * 0.03 + lift;
  const glowA = m.enraged ? 0.45 + 0.2 * Math.sin(now / 90) : 0.18 + 0.06 * Math.sin(now / 400);
  const g = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.8);
  g.addColorStop(0, m.enraged ? `rgba(255,20,0,${glowA})` : `rgba(255,110,40,${glowA})`); g.addColorStop(1, 'rgba(255,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.8, r * 1.1, r * 0.45, 0, 0, 7); ctx.fill();
  const ang = Math.atan2(m.faceY, m.faceX);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  const flash = m.flash > 0;
  // fists with iron knuckles
  for (const s of [-1, 1]) {
    ctx.fillStyle = flash ? '#fff' : '#2e1d18';
    ctx.beginPath(); ctx.arc(r * 0.45, s * r * 0.98, r * 0.42, 0, 7); ctx.fill();
    ctx.fillStyle = flash ? '#fff' : '#8a8580';
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(r * 0.8, s * r * 0.98 + i * r * 0.18, r * 0.07, 0, 7); ctx.fill(); }
  }
  // spiked pauldrons
  ctx.fillStyle = flash ? '#fff' : '#4a4440';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(-r * 0.1, s * r * 0.72, r * 0.42, 0, 7); ctx.fill();
    ctx.fillStyle = flash ? '#fff' : '#cfc6b8';
    for (let i = 0; i < 3; i++) {
      const a = s * (Math.PI / 2) + (i - 1) * 0.6, bx = -r * 0.1 + Math.cos(a) * r * 0.38, by = s * r * 0.72 + Math.sin(a) * r * 0.38;
      ctx.beginPath(); ctx.moveTo(bx + Math.cos(a + 1.2) * 0.12, by + Math.sin(a + 1.2) * 0.12); ctx.lineTo(bx + Math.cos(a) * 0.38, by + Math.sin(a) * 0.38); ctx.lineTo(bx + Math.cos(a - 1.2) * 0.12, by + Math.sin(a - 1.2) * 0.12); ctx.fill();
    }
    ctx.fillStyle = flash ? '#fff' : '#4a4440';
  }
  // torso
  ctx.fillStyle = flash ? '#fff' : (m.enraged ? '#6a1e14' : def.color);
  ctx.beginPath(); ctx.roundRect(-r * 0.85, -r * 0.8, r * 1.7, r * 1.6, r * 0.35); ctx.fill();
  ctx.strokeStyle = '#140a07'; ctx.lineWidth = 0.09; ctx.stroke();
  // armor plates with rivets
  ctx.fillStyle = flash ? '#fff' : '#6d6560';
  ctx.beginPath(); ctx.roundRect(-r * 0.65, -r * 0.55, r * 0.55, r * 1.1, 0.08); ctx.fill();
  ctx.fillStyle = flash ? '#fff' : '#8f8680';
  ctx.beginPath(); ctx.roundRect(-r * 0.02, -r * 0.62, r * 0.38, r * 1.24, 0.08); ctx.fill();
  ctx.fillStyle = '#2a2420';
  for (const [px, py] of [[-0.55, -0.42], [-0.55, 0.42], [-0.2, -0.42], [-0.2, 0.42], [0.1, -0.5], [0.1, 0.5]]) { ctx.beginPath(); ctx.arc(px * r, py * r, 0.05, 0, 7); ctx.fill(); }
  // molten furnace core in the chest (glows hotter in Bloodlust)
  const heat = m.enraged ? 1 : 0.55 + 0.25 * Math.sin(now / 300);
  // heat bleeding through the seams between the plates
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(255,${90 + 90 * heat},30,${0.35 + 0.4 * heat})`; ctx.lineWidth = 0.05;
  ctx.beginPath(); ctx.moveTo(-r * 0.07, -r * 0.6); ctx.lineTo(-r * 0.07, r * 0.6); ctx.moveTo(-r * 0.68, -r * 0.6); ctx.lineTo(-r * 0.68, r * 0.6); ctx.stroke();
  ctx.restore();
  ctx.shadowColor = '#ff6a1a'; ctx.shadowBlur = 14;
  ctx.strokeStyle = `rgba(255,${140 + 80 * heat},40,${0.6 + 0.4 * heat})`; ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.moveTo(-r * 0.3, -r * 0.1); ctx.lineTo(-r * 0.12, 0.02); ctx.lineTo(-r * 0.35, r * 0.18);
  ctx.moveTo(-r * 0.12, 0.02); ctx.lineTo(r * 0.05, -r * 0.2);
  ctx.stroke();
  ctx.fillStyle = `rgba(255,${160 + 80 * heat},60,${0.7 + 0.3 * heat})`;
  ctx.beginPath(); ctx.arc(-r * 0.12, 0.02, r * 0.12, 0, 7); ctx.fill();
  ctx.shadowBlur = 0;
  // horns (curved)
  ctx.fillStyle = '#e6dccb';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(r * 0.45, s * r * 0.3);
    ctx.quadraticCurveTo(r * 1.0, s * r * 0.4, r * 1.25, s * r * 0.95);
    ctx.quadraticCurveTo(r * 0.85, s * r * 0.65, r * 0.55, s * r * 0.58);
    ctx.fill();
  }
  // helm visor + burning eyes
  ctx.fillStyle = '#1a1210'; ctx.beginPath(); ctx.roundRect(r * 0.42, -r * 0.34, r * 0.32, r * 0.68, 0.06); ctx.fill();
  const eye = m.state === 'chase' && !m.enraged ? '#ffb347' : '#ff2020';
  ctx.fillStyle = eye; ctx.shadowColor = eye; ctx.shadowBlur = 14;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(r * 0.62, s * r * 0.17, r * 0.06, r * 0.11, 0, 0, 7); ctx.fill(); }
  ctx.shadowBlur = 0;
  ctx.restore();
}

// ======================================================================= Abyss Warden
const ORB_COLOR = '#b26bff';
const hotColor = (m: Monster) => (m.enraged ? '#ff4d7a' : ORB_COLOR);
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
    fxGather(w.fx, m.x, m.y, def.radius * 2.6, 'void', 4);
    if (m.novaWarn <= 0) {
      const off = Math.random() * Math.PI * 2;
      for (let i = 0; i < W.nova.count; i++) fireOrb(w, m, off + (i / W.nova.count) * Math.PI * 2, orbDmg);
      audio.sfx('spit');
      fxRing(w.fx, m.x, m.y, 4, hotColor(m), 0.45, 0.25);
      fxExplode(w.fx, m.x, m.y, 1.1, 'void', { smoke: 3, sparks: 20, up: 0 });
      fxPunch(w.fx, 0.25);
    }
  } else if (m.novaCd <= 0 && dist < W.nova.range) {
    m.novaWarn = W.nova.windup;
    m.novaCd = W.nova.cooldown;
  }

  // ---- Skill 2: Abyss Beam — warns, then fires to the map edge for 3 s, turning after the player
  if (m.beamWarn > 0) {
    m.beamWarn -= dt;
    if (m.beamWarn > W.beam.lockTime) m.beamAng = toPlayer; // tracks you, then locks just before firing
    fxGather(w.fx, m.x + Math.cos(m.beamAng) * def.radius * 0.5, m.y + Math.sin(m.beamAng) * def.radius * 0.5, def.radius * 2.2, m.enraged ? 'blood' : 'void', 3);
    if (m.beamWarn <= 0) { m.beamT = W.beam.duration; m.beamTick = 0; audio.sfx('roar', 1); fxFlash(w.fx, m.enraged ? '#ff2a5a' : '#8a4aff', 0.22); fxRing(w.fx, m.x, m.y, 3.5, '#e0c2ff', 0.4); fxPunch(w.fx, 0.5); }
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
      // the beam scorches the ground where it ends
      const ex = m.x + bx * m.beamLen, ey = m.y + by * m.beamLen;
      if (Math.random() < dt * 4) fxDecal(w.fx, ex, ey, 0.9, 'scorch', 'rgba(40,10,60,0.8)', 4);
      const pal = m.enraged ? PAL.blood : PAL.void;
      for (let i = 0; i < 2; i++) fxV(w.fx, 'streak', ex, ey, { vx: rand(-7, 7) - bx * 4, vy: rand(-7, 7) - by * 4, life: rand(0.2, 0.35), size: 0.06, drag: 3, pal });
      fxV(w.fx, 'glow', ex, ey, { vx: rand(-1.5, 1.5), vy: -rand(0.5, 2), life: 0.35, size: rand(0.5, 0.8), grow: -0.8, drag: 2, pal });
      const e = m.beamLen * Math.random();
      fxV(w.fx, 'ember', m.x + bx * e, m.y + by * e, { vx: -by * rand(-1.5, 1.5), vy: bx * rand(-1.5, 1.5) - 0.5, life: 0.5, size: 0.05, drag: 1, pal });
    }
    if (Math.random() < dt * 20) { const e2 = m.beamLen * Math.random(); fxLight(w.fx, m.x + bx * e2, m.y + by * e2, 2.8, m.enraged ? '#ff2a5a' : '#8a4aff', 0.3, 0.4); }
    if (Math.random() < dt * 12) fxLight(w.fx, m.x + bx * m.beamLen, m.y + by * m.beamLen, 3.5, m.enraged ? '#ff2a5a' : '#a060ff', 0.25, 0.5);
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
    // two energy helices twisting around the beam
    const len = m.beamLen, bx = Math.cos(m.beamAng), by = Math.sin(m.beamAng), sx = -by, sy = bx;
    ctx.lineWidth = 0.07;
    for (const ph of [0, Math.PI]) {
      ctx.strokeStyle = hot ? 'rgba(255,160,190,0.8)' : 'rgba(220,190,255,0.8)';
      ctx.beginPath();
      for (let d = 0; d <= len; d += 0.35) {
        const o = Math.sin(d * 1.6 - now / 60 + ph) * W.beam.width * 0.75;
        const px = m.x + bx * d + sx * o, py = m.y + by * d + sy * o;
        if (d) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.stroke();
    }
    // muzzle bloom
    const mg = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, r * 1.6);
    mg.addColorStop(0, 'rgba(255,255,255,0.6)'); mg.addColorStop(1, 'rgba(160,90,255,0)');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(m.x, m.y, r * 1.6, 0, 7); ctx.fill();
  }

  // an abyss opening under it: spiral arms of darkness turning into a black core
  ctx.save();
  ctx.translate(m.x, m.y + r * 0.3);
  ctx.scale(1, 0.55);
  const pit = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.3);
  pit.addColorStop(0, 'rgba(0,0,0,0.85)'); pit.addColorStop(0.45, hot ? 'rgba(60,0,20,0.55)' : 'rgba(30,10,60,0.55)'); pit.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pit; ctx.beginPath(); ctx.arc(0, 0, r * 2.3, 0, 7); ctx.fill();
  ctx.rotate(-now / 900);
  ctx.strokeStyle = hot ? 'rgba(255,60,100,0.35)' : 'rgba(150,90,255,0.32)'; ctx.lineWidth = 0.12; ctx.lineCap = 'round';
  for (let arm = 0; arm < 5; arm++) {
    ctx.beginPath();
    for (let t = 0; t <= 1; t += 0.05) { const a = arm * (Math.PI * 2 / 5) + t * 3.4, rr = r * (0.3 + 1.9 * t); if (t) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.stroke();
  }
  ctx.restore();
  // rotating rune circle on the ground
  ctx.save();
  ctx.translate(m.x, m.y + r * 0.3);
  ctx.scale(1, 0.55);
  ctx.rotate(now / 2500);
  ctx.strokeStyle = hot ? 'rgba(255,60,100,0.5)' : 'rgba(150,100,255,0.45)'; ctx.lineWidth = 0.06;
  ctx.beginPath(); ctx.arc(0, 0, r * 1.75, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, 7); ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.save(); ctx.rotate(a); ctx.translate(r * 1.62, 0);
    ctx.beginPath(); ctx.moveTo(-0.08, -0.1); ctx.lineTo(0.08, 0); ctx.lineTo(-0.08, 0.1); ctx.moveTo(0, -0.12); ctx.lineTo(0, 0.12); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  // tentacles writhing under the body
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * 0.15 + (i / 6) * Math.PI * 0.7, sw = Math.sin(now / 380 + i * 1.3);
    const bx0 = x + Math.cos(a) * r * 0.6, by0 = y + Math.sin(a) * r * 0.6;
    const ex = x + Math.cos(a + sw * 0.25) * r * 1.9, ey = y + Math.sin(a + sw * 0.25) * r * 1.7 + 0.3;
    ctx.strokeStyle = hot ? '#3a0a18' : '#1a1430'; ctx.lineWidth = 0.26;
    ctx.beginPath(); ctx.moveTo(bx0, by0);
    ctx.quadraticCurveTo(x + Math.cos(a - sw * 0.4) * r * 1.4, y + Math.sin(a - sw * 0.4) * r * 1.3, ex, ey); ctx.stroke();
    ctx.strokeStyle = hot ? 'rgba(255,80,120,0.6)' : 'rgba(150,110,255,0.5)'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(bx0, by0);
    ctx.quadraticCurveTo(x + Math.cos(a - sw * 0.4) * r * 1.4, y + Math.sin(a - sw * 0.4) * r * 1.3, ex, ey); ctx.stroke();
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
  // bloodshot veins
  ctx.strokeStyle = hot ? 'rgba(220,20,50,0.75)' : 'rgba(170,40,80,0.55)'; ctx.lineWidth = 0.035;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3, ex = x + Math.cos(a) * r * 0.58, ey = y + Math.sin(a) * r * 0.38;
    ctx.beginPath(); ctx.moveTo(ex, ey);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.3) * r * 0.45, y + Math.sin(a + 0.3) * r * 0.3, x + Math.cos(a) * r * 0.32, y + Math.sin(a) * r * 0.22); ctx.stroke();
  }
  const ix = x + m.faceX * r * 0.18, iy = y + m.faceY * r * 0.12, ir = r * (0.3 + 0.08 * charge);
  const beamCharge = m.beamWarn > 0 ? 1 - m.beamWarn / W.beam.warn : m.beamT > 0 ? 1 : 0;
  const ig = ctx.createRadialGradient(ix, iy, 0, ix, iy, ir);
  ig.addColorStop(0, hot ? '#ff8aa0' : '#c8a0ff'); ig.addColorStop(0.55, hot ? '#d1123a' : '#5b2bd6'); ig.addColorStop(1, hot ? '#4a0010' : '#1a0850');
  ctx.fillStyle = ig;
  ctx.beginPath(); ctx.arc(ix, iy, ir, 0, 7); ctx.fill();
  // iris fibres
  ctx.strokeStyle = hot ? 'rgba(255,150,170,0.5)' : 'rgba(210,180,255,0.45)'; ctx.lineWidth = 0.025;
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2 + now / 3000; ctx.beginPath(); ctx.moveTo(ix + Math.cos(a) * ir * 0.35, iy + Math.sin(a) * ir * 0.35); ctx.lineTo(ix + Math.cos(a) * ir * 0.92, iy + Math.sin(a) * ir * 0.92); ctx.stroke(); }
  // slit pupil: narrows to a sliver as it charges
  ctx.fillStyle = '#0a0612'; ctx.beginPath(); ctx.ellipse(ix, iy, r * 0.07 * (1 - 0.6 * Math.max(charge, beamCharge)), r * 0.22, 0, 0, 7); ctx.fill();
  if (beamCharge > 0) { // the eye blazes before and during the beam
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const bg = ctx.createRadialGradient(ix, iy, 0, ix, iy, r * (0.6 + 0.6 * beamCharge));
    bg.addColorStop(0, `rgba(255,255,255,${0.7 * beamCharge})`); bg.addColorStop(0.4, hot ? `rgba(255,60,100,${0.5 * beamCharge})` : `rgba(160,90,255,${0.5 * beamCharge})`); bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(ix, iy, r * (0.6 + 0.6 * beamCharge), 0, 7); ctx.fill();
    ctx.restore();
  }
  // occasional slow blink (never while charging)
  const blink = charge === 0 && m.beamT <= 0 ? Math.max(0, Math.sin(now / 1700 + m.id) - 0.96) / 0.04 : 0;
  if (blink > 0) {
    ctx.fillStyle = m.def.color;
    ctx.beginPath(); ctx.ellipse(x, y - r * 0.42 * (1 - blink), r * 0.66, r * 0.44 * blink + 0.01, 0, 0, Math.PI); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.42 * (1 - blink), r * 0.66, r * 0.44 * blink + 0.01, 0, Math.PI, Math.PI * 2); ctx.fill();
  }
  if (charge > 0) {
    ctx.strokeStyle = `rgba(200,150,255,${0.4 + 0.6 * charge})`; ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.arc(x, y, r * (1 + 0.6 * charge), 0, 7); ctx.stroke();
  }
}
