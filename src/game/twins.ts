// Stage 4 boss — Eclipse Twins (Sol & Luna). One shared HP pool, stored on Sol; Luna.link = Sol.
//   Sol  (melee):  Twin Fang (two-hit cone), Solar Lunge (telegraphed charge)
//   Luna (ranged): keeps 7–9 tiles away, Moon Bolt (3-shot fan), Crescent Rain (delayed ground blasts)
//   Twin Ward: one twin at a time is shielded and shrugs off every hit; the shield swaps between them.
//   Total Eclipse at 70% / 40% HP: the twins merge into a core that fires bullets while it charges.
//     Break its shield in time → both stunned and take +50% damage. Fail → Eclipse Burst (80% max HP, non-lethal).
//   Supernova (at 0 HP): they hang on at 1 HP, merge, take no damage and fire ray volleys for 5 s, then blow up → win.
//   Solar Flare (30%, their Bloodlust): Sol lunges 6 tiles again and again; Luna moves 50% faster. No more eclipses.
import { audio } from '../audio';
import { MAP_SIZE, TWINS } from './config';
import { bossAtk } from './boss';
import type { Monster } from './monster';
import { PR, World, clamp, rand } from './world';
import { PAL, fxDecal, fxExplode, fxFlash, fxGather, fxGhost, fxLight, fxPunch, fxRing, fxSlash, fxV } from './bossfx';

const E = TWINS.eclipse, W = TWINS.ward, F = TWINS.bloodlust, N = TWINS.supernova;
const GOLD = '#ffc24a', SILVER = '#cfc8ff', WARD = '#8ff4ff';
const i2c = (a: number) => (Math.floor(a * 10) % 2 ? GOLD : SILVER);

/** Called right after Sol spawns: brings Luna in beside it and links the pair. */
export function spawnLuna(w: World, sol: Monster) {
  const a = Math.random() * Math.PI * 2;
  const r = TWINS.luna.keepMin * 0.5;
  const luna = w.spawn('luna', { x: clamp(sol.x + Math.cos(a) * r, 2, MAP_SIZE - 2), y: clamp(sol.y + Math.sin(a) * r, 2, MAP_SIZE - 2) });
  if (!luna) return;
  luna.link = sol; sol.partner = luna;
  luna.novaCd = 1.5; luna.beamCd = 3.5;
  sol.atkCd = 1; sol.rampCd = 3;
  sol.ward = 0; sol.wardT = W.first;
  for (let i = 0; i < 40; i++) w.burst(luna.x, luna.y, i % 2 ? SILVER : '#5b4fa0', 1);
}

/** Dev hotkey: start Total Eclipse right now. */
export function forceEclipse(w: World, sol: Monster) {
  if (sol.kind === 'sol' && ['chase', 'recover', 'windup'].includes(sol.state)) startGather(w, sol);
}

function shoot(w: World, x: number, y: number, a: number, speed: number, dmg: number, radius: number, color: string, maxDist = 16) {
  w.acids.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, dist: 0, maxDist, dmg, radius, color });
}

// ------------------------------------------------------------------ Twin Ward
/** True if this twin is behind the Twin Ward right now (hits on it do nothing). */
export function twinWarded(m: Monster): boolean {
  const sol = m.link ?? m;
  if (sol.kind !== 'sol' || !sol.ward) return false;
  return sol.ward === 1 ? m === sol : m !== sol;
}

function updateWard(w: World, sol: Monster, dt: number) {
  // off while merging / merged and while stunned after a broken eclipse
  if (sol.state === 'gather' || sol.state === 'core' || sol.state === 'nova' || sol.vuln > 0) {
    if (sol.ward) { sol.ward = 0; sol.wardT = 1.5; }
    return;
  }
  sol.wardT -= dt;
  if (sol.wardT > 0) return;
  sol.ward = sol.ward === 0 ? (Math.random() < 0.5 ? 1 : 2) : 3 - sol.ward;
  sol.wardT = sol.wardMax = rand(W.min, W.max);
  const who = sol.ward === 1 ? sol : sol.partner;
  if (who) {
    fxRing(w.fx, who.x, who.y, who.def.radius * 2.4, WARD, 0.45, 0.25);
    fxRing(w.fx, who.x, who.y, who.def.radius * 1.5, '#ffffff', 0.3, 0.15);
    for (let i = 0; i < 16; i++) w.burst(who.x, who.y, i % 2 ? WARD : '#ffffff', 1);
  }
  audio.sfx('block');
}

// ------------------------------------------------------------------ Supernova (death throes)
/** Called when Sol would die: starts Supernova and returns true, or false once it's over (so the kill goes through). */
export function startSupernova(w: World, sol: Monster): boolean {
  if (sol.state === 'nova') return false;
  sol.hp = 1; sol.state = 'nova'; sol.ward = 0; sol.vuln = 0; sol.enraged = true;
  sol.nova = { t: N.gather + N.time, next: N.gather, vol: 0, pvx: 0, pvy: 0, plx: NaN, ply: NaN, rays: [] };
  const luna = sol.partner;
  if (luna) { luna.state = 'nova'; luna.marks.length = 0; luna.novaWarn = 0; }
  w.banner = { text: 'SUPERNOVA', sub: '', color: '#fff3c0', life: 2.5 };
  w.shake = 0.8;
  fxFlash(w.fx, '#ffffff', 0.5);
  fxRing(w.fx, sol.x, sol.y, 8, GOLD, 0.8, 0.35);
  audio.sfx('roar'); audio.sfx('warning');
  return true;
}

function updateNova(w: World, sol: Monster, dt: number) {
  const nv = sol.nova!, luna = sol.partner, p = w.p;
  nv.t -= dt;
  sol.x = clamp(sol.x, 2, MAP_SIZE - 2); sol.y = clamp(sol.y, 2, MAP_SIZE - 2);
  // Luna flies into Sol, then they're one (snaps in once the gather time is up, whatever happens)
  if (luna && !luna.hidden) {
    const dx = sol.x - luna.x, dy = sol.y - luna.y, d = Math.hypot(dx, dy);
    const step = Math.max(d / Math.max(0.05, nv.t - N.time), 10) * dt;
    if (d <= step + 0.05 || nv.t <= N.time) {
      luna.hidden = true; luna.x = sol.x; luna.y = sol.y;
      fxExplode(w.fx, sol.x, sol.y, 1.8, 'holy', { smoke: 4, sparks: 30, up: 0 });
      fxExplode(w.fx, sol.x, sol.y, 1.2, 'ice', { smoke: 0, ring: false, up: 0 });
      fxPunch(w.fx, 0.6);
      fxRing(w.fx, sol.x, sol.y, 6, '#ffffff', 0.5, 0.3);
      w.shake = 0.6; audio.sfx('boom');
    } else { luna.x += (dx / d) * step; luna.y += (dy / d) * step; }
  }
  // track where the player is heading (smoothed, capped so a dash doesn't fling the aim)
  if (dt > 0 && Number.isFinite(nv.plx)) {
    const k = Math.min(1, dt * 6);
    nv.pvx += ((p.x - nv.plx) / dt - nv.pvx) * k; nv.pvy += ((p.y - nv.ply) / dt - nv.pvy) * k;
    const s = Math.hypot(nv.pvx, nv.pvy);
    if (s > 7) { nv.pvx *= 7 / s; nv.pvy *= 7 / s; }
  }
  nv.plx = p.x; nv.ply = p.y;
  // rapid-fire rays in random directions; now and then one is aimed straight at you, another cuts you off
  nv.next -= dt;
  while (nv.next <= 0 && nv.t > N.warn + N.fire) {
    nv.next += N.every;
    const aimed = Math.random() < N.aimChance ? 0 : -1, lead = Math.random() < N.leadChance ? 1 : -1;
    for (let i = 0; i < N.per; i++) {
      let a = Math.random() * Math.PI * 2;
      if (i === aimed) a = Math.atan2(p.y - sol.y, p.x - sol.x);
      else if (i === lead) {
        const f = N.warn * rand(N.leadMin, N.leadMax);
        let ax = nv.pvx * f, ay = nv.pvy * f;
        const d = Math.hypot(ax, ay);
        if (d > N.leadMaxDist) { ax *= N.leadMaxDist / d; ay *= N.leadMaxDist / d; }
        a = Math.atan2(p.y + ay - sol.y, p.x + ax - sol.x);
      }
      nv.rays.push({ a, t: N.warn + N.fire, hit: false });
    }
    nv.vol++;
    audio.sfx('warning', 0.3);
  }
  const atk = bossAtk(sol, w.stage);
  for (const r of nv.rays) {
    const was = r.t;
    r.t -= dt;
    if (was > N.fire && r.t <= N.fire) {
      fxRing(w.fx, sol.x, sol.y, 3, '#ffffff', 0.25, 0.15); audio.sfx('rail', 0.08);
      const c = Math.cos(r.a), s2 = Math.sin(r.a);
      for (let i = 0; i < 10; i++) { const d = Math.random() * N.len; fxV(w.fx, 'streak', sol.x + c * d, sol.y + s2 * d, { vx: c * rand(6, 14) + rand(-2, 2), vy: s2 * rand(6, 14) + rand(-2, 2), life: rand(0.2, 0.4), size: 0.06, drag: 3, pal: PAL.holy }); }
      for (let d = 2; d < N.len; d += 4) fxLight(w.fx, sol.x + c * d, sol.y + s2 * d, 2.6, '#ffd96a', 0.3, 0.4);
    }
    if (r.t <= N.fire && r.t > 0 && !r.hit) {
      const dx = p.x - sol.x, dy = p.y - sol.y, c = Math.cos(r.a), s = Math.sin(r.a);
      const along = dx * c + dy * s, perp = Math.abs(-dx * s + dy * c);
      if (along > 0 && along < N.len && perp <= N.width / 2 + PR) { r.hit = true; w.hurtPlayer(Math.max(1, Math.round(atk * N.mult)), sol.x, sol.y, false); }
    }
  }
  nv.rays = nv.rays.filter((r) => r.t > 0);
  for (let i = 0; i < 2; i++) { // a corona of solar flares lashing off the merged star
    const a = Math.random() * Math.PI * 2, v = rand(2, 6);
    fxV(w.fx, 'glow', sol.x + Math.cos(a) * 1.2, sol.y + Math.sin(a) * 1.2, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.55), size: rand(0.35, 0.6), grow: -0.6, drag: 3, pal: Math.random() < 0.7 ? PAL.holy : PAL.ice });
  }
  if (Math.random() < 0.15) fxLight(w.fx, sol.x, sol.y, 7, '#ffd96a', 0.35, 0.45);
  if (nv.t <= 0) {
    // self-destruct: all show, no damage
    fxExplode(w.fx, sol.x, sol.y, 5, 'holy', { debris: 20, smoke: 24, sparks: 80, up: 0.4 });
    fxExplode(w.fx, sol.x, sol.y, 3, 'ice', { smoke: 0, sparks: 40, up: 0.2 });
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; fxV(w.fx, 'glow', sol.x, sol.y, { vx: Math.cos(a) * 20, vy: Math.sin(a) * 20, life: 0.7, size: 1, grow: 1.5, drag: 2.6, pal: i % 2 ? PAL.holy : PAL.ice }); }
    fxLight(w.fx, sol.x, sol.y, 24, '#fff6c8', 2, 0.9);
    fxPunch(w.fx, 1);
    for (const [rad, life, col] of [[22, 1.3, GOLD], [15, 1.0, '#ffffff'], [9, 0.8, SILVER], [28, 1.6, '#ff9a3a']] as [number, number, string][]) fxRing(w.fx, sol.x, sol.y, rad, col, life, 0.6);
    fxDecal(w.fx, sol.x, sol.y, 7, 'scorch', 'rgba(15,6,0,0.9)', 10);
    fxDecal(w.fx, sol.x, sol.y, 8, 'crack', GOLD, 10);
    fxFlash(w.fx, '#ffffff', 1);
    w.shake = 1.5;
    audio.sfx('boom'); audio.sfx('bossdown');
    sol.nova = null; // state stays 'nova', so this slay goes through
    w.slay(sol);
  }
}

function drawNova(ctx: CanvasRenderingContext2D, m: Monster) {
  const nv = m.nova, now = performance.now();
  if (!nv) return;
  // rays: thin flickering warning, then a hot beam
  ctx.save();
  ctx.lineCap = 'round';
  for (const r of nv.rays) {
    const ex = m.x + Math.cos(r.a) * N.len, ey = m.y + Math.sin(r.a) * N.len;
    if (r.t > N.fire) {
      const k = 1 - (r.t - N.fire) / N.warn;
      ctx.strokeStyle = `rgba(255,230,150,${0.15 + 0.45 * k})`; ctx.lineWidth = 0.05 + 0.1 * k;
      ctx.setLineDash([0.4, 0.25]);
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const k = r.t / N.fire;
      ctx.shadowColor = GOLD; ctx.shadowBlur = 18;
      ctx.strokeStyle = `rgba(255,190,70,${0.5 * k + 0.2})`; ctx.lineWidth = N.width * 1.3;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,240,${0.6 * k + 0.3})`; ctx.lineWidth = N.width * 0.45;
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }
  ctx.restore();
  // a white-hot star that swells and throbs faster as the end nears
  const left = Math.max(0, Math.min(1, nv.t / (N.gather + N.time)));
  const R = 1.4 + 0.7 * (1 - left), throb = 1 + 0.08 * Math.sin(now / (40 + 140 * left));
  const g = ctx.createRadialGradient(m.x, m.y, R * 0.2, m.x, m.y, R * 3.2);
  g.addColorStop(0, 'rgba(255,255,240,0.95)'); g.addColorStop(0.3, 'rgba(255,200,90,0.6)'); g.addColorStop(0.65, 'rgba(190,170,255,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, R * 3.2, 0, 7); ctx.fill();
  ctx.save();
  ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 24;
  ctx.fillStyle = m.flash > 0 ? '#fff3c0' : '#fffbe8';
  ctx.beginPath(); ctx.arc(m.x, m.y, R * throb, 0, 7); ctx.fill();
  ctx.restore();
  // half sun / half moon inside it
  ctx.fillStyle = 'rgba(255,170,40,0.55)'; ctx.beginPath(); ctx.arc(m.x, m.y, R * 0.6, Math.PI / 2, Math.PI * 1.5); ctx.fill();
  ctx.fillStyle = 'rgba(150,140,230,0.55)'; ctx.beginPath(); ctx.arc(m.x, m.y, R * 0.6, -Math.PI / 2, Math.PI / 2); ctx.fill();
  // countdown ring
  ctx.strokeStyle = 'rgba(255,77,94,0.9)'; ctx.lineWidth = 0.1;
  ctx.beginPath(); ctx.arc(m.x, m.y, R + 0.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
}

// ------------------------------------------------------------------ Total Eclipse
function startGather(w: World, sol: Monster) {
  const luna = sol.partner;
  sol.ward = 0; sol.wardT = 1.5;
  sol.state = 'gather'; sol.t = E.gatherMax;
  if (luna) { luna.state = 'gather'; luna.marks.length = 0; }
  w.banner = { text: '⚠ TOTAL ECLIPSE ⚠', sub: '', color: '#ffc24a', life: 2.5 };
  w.shake = 0.6;
  const mx = luna ? (sol.x + luna.x) / 2 : sol.x, my = luna ? (sol.y + luna.y) / 2 : sol.y;
  fxRing(w.fx, mx, my, 7, GOLD, 0.9, 0.3);
  fxRing(w.fx, mx, my, 5, SILVER, 0.7, 0.2);
  fxFlash(w.fx, '#000000', 0.35);
  audio.sfx('warning');
}

function split(w: World, sol: Monster, stun: number) {
  const luna = sol.partner;
  sol.state = stun > 0 ? 'stun' : 'recover'; sol.t = stun > 0 ? stun : 0.6;
  if (luna) {
    luna.hidden = false;
    const a = Math.random() * Math.PI * 2;
    luna.x = clamp(sol.x + Math.cos(a) * 3, 2, MAP_SIZE - 2); luna.y = clamp(sol.y + Math.sin(a) * 3, 2, MAP_SIZE - 2);
    luna.state = sol.state; luna.t = sol.t;
    for (let i = 0; i < 25; i++) w.burst(luna.x, luna.y, SILVER, 1);
  }
  sol.eclipseIdx++;
  sol.atkCd = Math.max(sol.atkCd, 0.8);
}

/** Gather → core → (broken | Eclipse Burst). Returns true while the eclipse is in progress. */
function updateEclipse(w: World, sol: Monster, dt: number): boolean {
  const luna = sol.partner, p = w.p;
  if (sol.state === 'gather') {
    sol.t -= dt;
    const mx = luna ? (sol.x + luna.x) / 2 : sol.x, my = luna ? (sol.y + luna.y) / 2 : sol.y;
    for (const m of [sol, luna]) {
      if (!m) continue;
      const dx = mx - m.x, dy = my - m.y, d = Math.hypot(dx, dy);
      if (d > 0.05) { const step = Math.min(d, E.gatherSpeed * dt); m.x += (dx / d) * step; m.y += (dy / d) * step; }
    }
    fxGather(w.fx, mx, my, 6, 'holy', 2); fxGather(w.fx, mx, my, 6, 'void', 2); // light and dark drawn into one point
    const apart = luna ? Math.hypot(sol.x - luna.x, sol.y - luna.y) : 0;
    if (apart < 0.6 || sol.t <= 0) {
      sol.x = mx; sol.y = my;
      if (luna) { luna.hidden = true; luna.x = mx; luna.y = my; luna.state = 'core'; }
      sol.state = 'core'; sol.t = E.channel;
      // shield = hits: ~80% of the shots the player can fire during the channel
      sol.coreMax = sol.coreLeft = Math.max(E.minHits, Math.round(p.fireRate * E.channel * E.hitFrac));
      sol.spiralT = 0.3; sol.novaCd = 0.8; sol.spiralAng = Math.random() * 7;
      w.shake = 0.8;
      fxExplode(w.fx, mx, my, 2.2, 'holy', { smoke: 8, sparks: 30, up: 0 });
      fxExplode(w.fx, mx, my, 1.5, 'void', { smoke: 6, ring: false, up: 0 });
      fxPunch(w.fx, 0.8);
      fxRing(w.fx, mx, my, 9, GOLD, 0.8, 0.4);
      fxRing(w.fx, mx, my, 6, '#ffffff', 0.5, 0.15);
      fxDecal(w.fx, mx, my, 4, 'crack', GOLD, 8);
      fxDecal(w.fx, mx, my, 3.5, 'scorch', 'rgba(20,10,0,0.85)', 8);
      fxFlash(w.fx, GOLD, 0.4);
      audio.sfx('roar');
    }
    return true;
  }
  if (sol.state === 'core') {
    sol.t -= dt;
    const atk = bossAtk(sol, w.stage);
    // harassment: rotating rings only
    sol.spiralT -= dt;
    if (sol.spiralT <= 0) {
      sol.spiralT += E.ring.every;
      sol.spiralAng += 0.27;
      for (let i = 0; i < E.ring.count; i++) shoot(w, sol.x, sol.y, sol.spiralAng + (i / E.ring.count) * Math.PI * 2, E.ring.speed, Math.max(1, Math.round(atk * E.ring.mult)), 0.24, i % 2 ? GOLD : SILVER);
      fxRing(w.fx, sol.x, sol.y, 2.6, i2c(sol.spiralAng), 0.3, 0.12);
      audio.sfx('spit', 0.2);
    }
    if (Math.random() < 0.7) { // the eclipse corona: dark core, burning rim
      const a = Math.random() * Math.PI * 2;
      fxV(w.fx, 'glow', sol.x + Math.cos(a) * 1.5, sol.y + Math.sin(a) * 1.5, { vx: Math.cos(a + 1.2) * 3, vy: Math.sin(a + 1.2) * 3, life: 0.45, size: 0.45, grow: -0.6, drag: 2, pal: PAL.holy });
    }
    if (sol.coreLeft <= 0) {
      // broken in time
      w.banner = { text: 'ECLIPSE BROKEN', sub: '', color: '#7dffb0', life: 2 };
      for (let i = 0; i < 36; i++) { // the shell shatters
        const a = Math.random() * Math.PI * 2, v = rand(5, 12);
        fxV(w.fx, 'shard', sol.x + Math.cos(a) * 1.2, sol.y + Math.sin(a) * 1.2, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.6, 1), size: rand(0.12, 0.25), drag: 2.5, vr: rand(-14, 14), pal: i % 2 ? PAL.holy : PAL.ice });
      }
      fxLight(w.fx, sol.x, sol.y, 10, '#7dffb0', 0.8, 0.6);
      fxPunch(w.fx, 0.7);
      w.shake = 0.6;
      fxFlash(w.fx, '#ffffff', 0.55);
      fxRing(w.fx, sol.x, sol.y, 10, '#7dffb0', 0.8, 0.35);
      fxRing(w.fx, sol.x, sol.y, 6, GOLD, 0.6, 0.25);
      fxRing(w.fx, sol.x, sol.y, 3, '#ffffff', 0.4, 0.15);
      audio.sfx('bossdown');
      sol.vuln = E.stun;
      split(w, sol, E.stun);
    } else if (sol.t <= 0) {
      // Eclipse Burst
      w.crushPlayer(Math.ceil(p.maxHp * E.burstFrac));
      fxExplode(w.fx, sol.x, sol.y, 4.5, 'holy', { debris: 16, smoke: 20, sparks: 70, up: 0.3 });
      fxExplode(w.fx, sol.x, sol.y, 3, 'void', { smoke: 10, ring: false, up: 0 });
      for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; fxV(w.fx, 'glow', sol.x, sol.y, { vx: Math.cos(a) * 18, vy: Math.sin(a) * 18, life: 0.6, size: 0.9, grow: 1.4, drag: 2.6, pal: PAL.holy }); }
      fxLight(w.fx, sol.x, sol.y, 22, '#ffd96a', 1.6, 0.85);
      fxPunch(w.fx, 1);
      w.shake = 1.4;
      fxFlash(w.fx, '#ffffff', 1);
      for (const [rad, life, col] of [[18, 1.1, GOLD], [13, 0.9, '#ff4d5e'], [8, 0.7, '#ffffff'], [24, 1.4, SILVER]] as [number, number, string][]) fxRing(w.fx, sol.x, sol.y, rad, col, life, 0.6);
      fxDecal(w.fx, sol.x, sol.y, 7, 'scorch', 'rgba(15,6,0,0.9)', 10);
      fxDecal(w.fx, sol.x, sol.y, 8, 'crack', '#ff9a3a', 10);
      w.banner = { text: 'ECLIPSE BURST', sub: '', color: '#ff4d5e', life: 1.6 };
      audio.sfx('boom'); audio.sfx('roar');
      split(w, sol, 0);
    }
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ Sol (melee)
export function updateSol(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, S = TWINS.sol;
  m.atkCd -= dt; m.rampCd -= dt; m.vuln -= dt; m.wobble += dt * 3;
  if (m.state === 'nova') { if (m.nova) updateNova(w, m, dt); return; }
  updateWard(w, m, dt);
  if (updateEclipse(w, m, dt)) return;

  // Total Eclipse — never once Solar Flare has started
  const next = E.at[m.eclipseIdx];
  if (next !== undefined && !m.enraged && m.hp < m.maxHp * next && m.state !== 'dash' && m.state !== 'stun') { startGather(w, m); return; }

  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  const atk = bossAtk(m, w.stage);
  const speed = def.speed * (m.enraged ? TWINS.bloodlust.speedMult : 1);
  switch (m.state) {
    case 'chase': {
      m.faceX = nx; m.faceY = ny;
      const gap = dist - def.radius - PR;
      if (m.enraged) { // Solar Flare: nothing but Solar Lunge, back to back, from any range
        m.state = 'telegraph'; m.t = m.castT = F.telegraph; m.lockX = nx; m.lockY = ny;
      } else if (m.rampCd <= 0 && dist > S.lunge.minDist && dist < S.lunge.maxDist) {
        m.state = 'telegraph'; m.t = m.castT = S.lunge.telegraph; m.lockX = nx; m.lockY = ny;
      } else if (gap <= S.fang.triggerGap && m.atkCd <= 0) {
        m.state = 'windup'; m.t = m.castT = S.fang.windup; m.dashLeft = 2; m.lockX = nx; m.lockY = ny;
      } else { m.x += nx * speed * dt; m.y += ny * speed * dt; }
      break;
    }
    case 'windup': { // Twin Fang: two cone slashes
      m.t -= dt;
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t <= 0) {
        const reach = def.radius + S.fang.reach;
        if (dist <= reach + PR && (nx * m.lockX + ny * m.lockY >= Math.cos(S.fang.halfAngle) || dist <= def.radius + PR + 0.2)) {
          w.hurtPlayer(Math.round(atk * S.fang.mult), m.x, m.y, false);
        }
        const a0 = Math.atan2(m.lockY, m.lockX);
        const fp = m.enraged ? PAL.fire : PAL.holy;
        for (let i = 0; i < 20; i++) {
          const a = a0 + rand(-S.fang.halfAngle, S.fang.halfAngle), rr = rand(def.radius, reach);
          if (i % 2) fxV(w.fx, 'glow', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(a) * 3, vy: Math.sin(a) * 3 - 0.5, life: rand(0.25, 0.4), size: rand(0.25, 0.4), grow: -0.5, drag: 3, pal: fp });
          else fxV(w.fx, 'streak', m.x + Math.cos(a) * rr, m.y + Math.sin(a) * rr, { vx: Math.cos(a) * rand(5, 10), vy: Math.sin(a) * rand(5, 10), life: 0.3, size: 0.06, drag: 3, pal: fp });
        }
        fxLight(w.fx, m.x + m.lockX * reach * 0.6, m.y + m.lockY * reach * 0.6, 3, '#ffd96a', 0.3, 0.45);
        const fcol = m.enraged ? '#ff4d5e' : GOLD;
        fxSlash(w.fx, m.x, m.y, a0 + (m.dashLeft === 2 ? -0.15 : 0.15), reach, S.fang.halfAngle * 2, fcol, 0.25, 0.6);
        fxSlash(w.fx, m.x, m.y, a0, reach * 0.72, S.fang.halfAngle * 2, '#fff3c0', 0.2, 0.3);
        audio.sfx('slash', 0.1);
        m.dashLeft--;
        if (m.dashLeft > 0) { m.t = m.castT = S.fang.second; m.lockX = nx; m.lockY = ny; }
        else { m.state = 'recover'; m.t = S.fang.recover; m.atkCd = S.fang.cooldown; }
      }
      break;
    }
    case 'telegraph': { // Solar Lunge aim
      m.t -= dt;
      if (m.t > (m.enraged ? F.lock : 0.25)) { m.lockX = nx; m.lockY = ny; }
      m.faceX = m.lockX; m.faceY = m.lockY;
      if (m.t > 0) fxGather(w.fx, m.x, m.y, def.radius * 2.2, m.enraged ? 'fire' : 'holy', 2);
      if (m.t <= 0) {
        m.state = 'dash'; m.dashLen = 0; m.dashHit = false; audio.sfx('dash');
        fxPunch(w.fx, 0.3);
        fxRing(w.fx, m.x, m.y, 3, GOLD, 0.4, 0.25);
        fxFlash(w.fx, GOLD, 0.1);
      }
      break;
    }
    case 'dash': {
      const step = S.lunge.speed * dt;
      m.x += m.lockX * step; m.y += m.lockY * step; m.dashLen += step;
      if (!m.dashHit && Math.hypot(p.x - m.x, p.y - m.y) <= def.radius + PR + 0.1) {
        m.dashHit = true;
        w.hurtPlayer(Math.round(atk * S.lunge.mult), m.x, m.y, true);
      }
      for (let i = 0; i < 2; i++) fxV(w.fx, 'glow', m.x + rand(-0.4, 0.4), m.y + rand(-0.4, 0.4), { vx: -m.lockX * 3 + rand(-1, 1), vy: -m.lockY * 3 + rand(-1, 1) - 0.8, life: rand(0.3, 0.5), size: rand(0.4, 0.6), grow: -0.7, drag: 2, pal: m.enraged ? PAL.fire : PAL.holy }); // a comet's tail of sunfire
      fxGhost(w.fx, m.x, m.y, def.radius, m.enraged ? '#ff4d5e' : '#ff9a2a', 0.3);
      if (Math.random() < 0.25) fxDecal(w.fx, m.x + rand(-0.4, 0.4), m.y + rand(-0.4, 0.4), 1.1, 'scorch', 'rgba(40,14,0,0.7)', 3);
      const r = def.radius;
      if (m.dashLen >= S.lunge.dist || m.x <= r || m.y <= r || m.x >= MAP_SIZE - r || m.y >= MAP_SIZE - r) {
        m.state = 'recover'; m.t = m.enraged ? F.recover : S.lunge.recover; m.rampCd = S.lunge.cooldown;
        fxRing(w.fx, m.x, m.y, 3.5, GOLD, 0.45, 0.3);
      }
      break;
    }
    case 'recover': case 'stun': {
      m.t -= dt;
      if (m.t <= 0) m.state = 'chase';
      break;
    }
  }
}

// ------------------------------------------------------------------ Luna (ranged support)
export function updateLuna(w: World, m: Monster, dt: number) {
  const p = w.p, def = m.def, L = TWINS.luna;
  const sol = m.link;
  if (!sol || sol.hp <= 0) { m.hp = 0; return; }
  m.wobble += dt * 2;
  m.enraged = sol.enraged;
  const atk = bossAtk(m, w.stage);

  // Crescent Rain marks keep ticking even if Luna is busy
  for (const k of m.marks) k.t -= dt;
  m.marks = m.marks.filter((k) => {
    if (k.t > 0) return true;
    if (Math.hypot(p.x - k.x, p.y - k.y) <= L.rain.radius + PR) w.hurtPlayer(Math.round(atk * L.rain.mult), k.x, k.y, false);
    for (let i = 0; i < 8; i++) fxV(w.fx, 'glow', k.x + rand(-0.2, 0.2), k.y - rand(1, 5), { vx: 0, vy: 26, life: 0.2, size: 0.4, grow: -0.6, drag: 0, pal: PAL.ice }); // a shaft of moonlight driving down
    fxExplode(w.fx, k.x, k.y, L.rain.radius * 0.7, 'void', { smoke: 2, sparks: 10, ring: false, up: 0.2 });
    fxLight(w.fx, k.x, k.y, L.rain.radius * 3, '#a89cff', 0.4, 0.55);
    fxRing(w.fx, k.x, k.y, L.rain.radius * 1.5, SILVER, 0.4, 0.22);
    fxRing(w.fx, k.x, k.y, L.rain.radius * 0.9, '#7a6cff', 0.3, 0.15);
    fxDecal(w.fx, k.x, k.y, L.rain.radius * 0.9, 'crack', '#a89cff', 3);
    audio.sfx('slam', 0.15);
    return false;
  });

  if (m.state === 'gather' || m.state === 'core' || m.state === 'nova') return; // Sol drives the eclipse / Supernova
  if (m.state === 'stun' || m.state === 'recover') { m.t -= dt; if (m.t <= 0) m.state = 'chase'; return; }

  m.novaCd -= dt; m.beamCd -= dt;
  const dx = p.x - m.x, dy = p.y - m.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const nx = dx / dist, ny = dy / dist;
  m.faceX = nx; m.faceY = ny;
  const speed = def.speed * (m.enraged ? TWINS.bloodlust.speedMult : 1);
  // hold range and drift sideways
  let vx = 0, vy = 0;
  if (dist < L.keepMin) { vx -= nx; vy -= ny; } else if (dist > L.keepMax) { vx += nx; vy += ny; }
  const side = m.id % 2 ? 1 : -1;
  vx += -ny * side * 0.5; vy += nx * side * 0.5;
  m.x += vx * speed * dt; m.y += vy * speed * dt;

  // Moon Bolt
  if (m.novaWarn > 0) {
    m.novaWarn -= dt;
    fxGather(w.fx, m.x + nx * def.radius, m.y + ny * def.radius, 1.6, 'ice', 2);
    if (m.novaWarn <= 0) {
      const a0 = Math.atan2(dy, dx);
      for (let i = 0; i < L.bolt.count; i++) shoot(w, m.x + nx * def.radius, m.y + ny * def.radius, a0 + (i - (L.bolt.count - 1) / 2) * L.bolt.spread, L.bolt.speed, Math.max(1, Math.round(atk * L.bolt.mult)), L.bolt.radius, SILVER, L.bolt.maxDist);
      fxRing(w.fx, m.x + nx * def.radius, m.y + ny * def.radius, 1.4, SILVER, 0.25, 0.12);
      audio.sfx('spit', 0.1);
    }
  } else if (m.novaCd <= 0 && dist < L.bolt.maxDist) {
    m.novaWarn = L.bolt.windup; m.novaCd = L.bolt.cooldown / (m.enraged ? F.boltRate : 1); // Solar Flare: 30% more often
  }
  // Crescent Rain: one mark on you, the rest around you
  if (m.beamCd <= 0 && dist < 16) {
    m.beamCd = L.rain.cooldown;
    for (let i = 0; i < L.rain.marks; i++) {
      const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : rand(1.2, L.rain.spread);
      m.marks.push({ x: clamp(p.x + Math.cos(a) * r, 1, MAP_SIZE - 1), y: clamp(p.y + Math.sin(a) * r, 1, MAP_SIZE - 1), t: L.rain.delay + i * 0.08 });
    }
  }
}

// ------------------------------------------------------------------ drawing
export function drawSol(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, S = TWINS.sol, now = performance.now();
  const luna = m.partner;
  // tether between the twins
  if (luna && !luna.hidden && m.state !== 'core') {
    const pulse = 0.5 + 0.5 * Math.sin(now / 200);
    const gather = m.state === 'gather';
    ctx.strokeStyle = gather ? `rgba(255,220,120,${0.5 + 0.5 * pulse})` : `rgba(220,200,255,${0.12 + 0.1 * pulse})`;
    ctx.lineWidth = gather ? 0.25 : 0.06;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(luna.x, luna.y); ctx.stroke();
    // crackling arcs along the bond
    const dx = luna.x - m.x, dy = luna.y - m.y, len = Math.hypot(dx, dy) || 1;
    const qx = -dy / len, qy = dx / len, segs = Math.max(4, Math.round(len / 0.8));
    ctx.save();
    ctx.shadowColor = gather ? GOLD : SILVER; ctx.shadowBlur = 12;
    ctx.lineWidth = gather ? 0.1 : 0.04; ctx.lineJoin = 'round';
    for (let arc = 0; arc < (gather ? 3 : 1); arc++) {
      ctx.strokeStyle = arc % 2 ? `rgba(255,230,160,${0.5 + 0.4 * pulse})` : `rgba(230,220,255,${(gather ? 0.7 : 0.35) * (0.5 + 0.5 * pulse)})`;
      ctx.beginPath(); ctx.moveTo(m.x, m.y);
      for (let i = 1; i < segs; i++) {
        const t = i / segs, off = (Math.random() - 0.5) * (gather ? 0.9 : 0.5) * Math.sin(t * Math.PI);
        ctx.lineTo(m.x + dx * t + qx * off, m.y + dy * t + qy * off);
      }
      ctx.lineTo(luna.x, luna.y); ctx.stroke();
    }
    ctx.restore();
  }
  if (m.state === 'core') { drawCore(ctx, m); return; }
  if (m.state === 'nova' && luna?.hidden) { drawNova(ctx, m); return; }
  if (m.state === 'nova') drawNova(ctx, m);

  // telegraphs
  if (m.state === 'windup') {
    const k = 1 - m.t / m.castT, a = Math.atan2(m.lockY, m.lockX), reach = r + S.fang.reach;
    ctx.fillStyle = `rgba(255,60,40,${0.15 + 0.35 * k})`;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, reach, a - S.fang.halfAngle, a + S.fang.halfAngle); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(255,190,90,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(m.x, m.y, reach, a - S.fang.halfAngle, a + S.fang.halfAngle); ctx.stroke();
    ctx.strokeStyle = `rgba(255,230,150,${0.2 + 0.5 * k})`; ctx.lineWidth = 0.05;
    for (const off of [-0.5, 0, 0.5]) {
      const sa = a + off * S.fang.halfAngle;
      ctx.beginPath(); ctx.moveTo(m.x + Math.cos(sa) * r, m.y + Math.sin(sa) * r);
      ctx.lineTo(m.x + Math.cos(sa) * (r + (reach - r) * k), m.y + Math.sin(sa) * (r + (reach - r) * k)); ctx.stroke();
    }
  }
  if (m.state === 'telegraph') {
    const k = 1 - m.t / m.castT;
    ctx.strokeStyle = `rgba(255,170,40,${0.3 + 0.6 * k})`; ctx.lineWidth = r * 2 * (0.3 + 0.5 * k);
    ctx.setLineDash([0.4, 0.25]);
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * (S.lunge.dist + r), m.y + m.lockY * (S.lunge.dist + r)); ctx.stroke();
    ctx.setLineDash([]);
    const L2 = S.lunge.dist + r, hw = r * (0.6 + 0.4 * k);
    const lx = -m.lockY, ly = m.lockX;
    ctx.strokeStyle = `rgba(255,120,40,${0.4 + 0.5 * k})`; ctx.lineWidth = 0.05;
    for (const sd of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(m.x + lx * hw * sd, m.y + ly * hw * sd);
      ctx.lineTo(m.x + m.lockX * L2 + lx * hw * sd, m.y + m.lockY * L2 + ly * hw * sd); ctx.stroke();
    }
    ctx.strokeStyle = `rgba(255,240,200,${0.3 + 0.6 * k})`; ctx.lineWidth = 0.09;
    for (let i = 0; i < 5; i++) {
      const t = ((i / 5) + now / 500) % 1, cx = m.x + m.lockX * L2 * t, cy = m.y + m.lockY * L2 * t;
      ctx.beginPath();
      ctx.moveTo(cx + lx * hw * 0.6 - m.lockX * 0.4, cy + ly * hw * 0.6 - m.lockY * 0.4);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx - lx * hw * 0.6 - m.lockX * 0.4, cy - ly * hw * 0.6 - m.lockY * 0.4);
      ctx.stroke();
    }
  }
  // solar flare corona behind the body
  {
    const hot = m.enraged, fl = m.state === 'dash' || m.state === 'telegraph' ? 1.5 : 1;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + now / 1400;
      const l = r * (1.35 + 0.35 * Math.sin(now / 110 + i * 2.3)) * fl;
      const w0 = 0.2;
      ctx.fillStyle = hot ? 'rgba(255,60,60,0.35)' : 'rgba(255,150,40,0.35)';
      ctx.beginPath();
      ctx.moveTo(m.x + Math.cos(a - w0) * r * 0.9, m.y + Math.sin(a - w0) * r * 0.9);
      ctx.quadraticCurveTo(m.x + Math.cos(a) * l * 0.9, m.y + Math.sin(a) * l * 0.9 - 0.15, m.x + Math.cos(a) * l, m.y + Math.sin(a) * l);
      ctx.quadraticCurveTo(m.x + Math.cos(a) * l * 0.9, m.y + Math.sin(a) * l * 0.9 + 0.15, m.x + Math.cos(a + w0) * r * 0.9, m.y + Math.sin(a + w0) * r * 0.9);
      ctx.fill();
    }
    ctx.restore();
  }
  drawTwinBody(ctx, m, GOLD, '#7a4a0e', now);
  drawWard(ctx, m, now);
  // twin blades
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;
  ctx.save();
  ctx.shadowColor = m.enraged ? '#ff2a4a' : GOLD; ctx.shadowBlur = m.state === 'windup' ? 14 : 8;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const bx = m.x + px * r * 0.8 * s, by = m.y + py * r * 0.8 * s;
    const ex = bx + fx * r * 1.35 + px * r * 0.35 * s, ey = by + fy * r * 1.35 + py * r * 0.35 * s;
    ctx.strokeStyle = '#6a3c08'; ctx.lineWidth = 0.2;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = m.state === 'windup' ? '#fff3c0' : '#ffd77a'; ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
  }
  ctx.restore();
}

export function drawLuna(ctx: CanvasRenderingContext2D, m: Monster) {
  const r = m.def.radius, L = TWINS.luna, now = performance.now();
  // Crescent Rain marks
  for (const k of m.marks) {
    const f = clamp(1 - k.t / L.rain.delay, 0, 1);
    ctx.fillStyle = `rgba(140,120,255,${0.12 + 0.2 * f})`;
    ctx.beginPath(); ctx.arc(k.x, k.y, L.rain.radius, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(200,190,255,${0.25 + 0.3 * f})`;
    ctx.beginPath(); ctx.arc(k.x, k.y, L.rain.radius * f, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(220,210,255,0.8)'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.arc(k.x, k.y, L.rain.radius, 0, 7); ctx.stroke();
    // a crescent shard plunging from the sky onto the mark
    const h = (1 - f) * (1 - f) * 9;
    ctx.save();
    ctx.globalAlpha = Math.min(1, f * 2);
    ctx.strokeStyle = 'rgba(200,190,255,0.35)'; ctx.lineWidth = 0.12;
    ctx.beginPath(); ctx.moveTo(k.x, k.y - h - 1.6); ctx.lineTo(k.x, k.y - h); ctx.stroke();
    ctx.shadowColor = SILVER; ctx.shadowBlur = 12;
    ctx.fillStyle = '#eeeaff';
    ctx.beginPath(); ctx.arc(k.x, k.y - h, 0.38, 0, 7); ctx.fill();
    ctx.fillStyle = '#2a2350';
    ctx.beginPath(); ctx.arc(k.x + 0.16, k.y - h - 0.08, 0.32, 0, 7); ctx.fill();
    ctx.restore();
  }
  if (m.hidden) return;
  // cold halo with turning runes
  ctx.save();
  ctx.shadowColor = m.enraged ? '#ff4d6d' : SILVER; ctx.shadowBlur = 12;
  ctx.strokeStyle = m.enraged ? 'rgba(255,110,140,0.55)' : 'rgba(210,200,255,0.5)'; ctx.lineWidth = 0.05;
  ctx.beginPath(); ctx.arc(m.x, m.y, r * 1.75, 0, 7); ctx.stroke();
  ctx.setLineDash([0.15, 0.3]);
  ctx.beginPath(); ctx.arc(m.x, m.y, r * 2.0, now / 1500, now / 1500 + 7); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = m.enraged ? 'rgba(255,140,170,0.8)' : 'rgba(230,225,255,0.8)';
  for (let i = 0; i < 6; i++) {
    const a = -now / 1200 + (i / 6) * Math.PI * 2, rx = m.x + Math.cos(a) * r * 1.75, ry = m.y + Math.sin(a) * r * 1.75;
    ctx.beginPath(); ctx.moveTo(rx, ry - 0.14); ctx.lineTo(rx + 0.08, ry); ctx.lineTo(rx, ry + 0.14); ctx.lineTo(rx - 0.08, ry); ctx.fill();
  }
  ctx.restore();
  drawTwinBody(ctx, m, SILVER, '#3a3170', now);
  drawWard(ctx, m, now);
  // orbiting crescent + bolt charge
  const a = now / 500;
  ctx.fillStyle = m.enraged ? '#ff8aa8' : '#e6e0ff';
  const cx = m.x + Math.cos(a) * r * 1.5, cy = m.y + Math.sin(a) * r * 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, 0.3, 0, 7); ctx.fill();
  ctx.fillStyle = '#05070a'; ctx.beginPath(); ctx.arc(cx + 0.12, cy - 0.06, 0.26, 0, 7); ctx.fill();
  if (m.novaWarn > 0) {
    const k = 1 - m.novaWarn / L.bolt.windup;
    ctx.save();
    ctx.shadowColor = SILVER; ctx.shadowBlur = 14;
    ctx.fillStyle = `rgba(230,225,255,${0.4 + 0.5 * k})`;
    ctx.beginPath(); ctx.arc(m.x + m.faceX * r, m.y + m.faceY * r, 0.15 + 0.25 * k, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(200,190,255,${0.6 * k})`; ctx.lineWidth = 0.04;
    ctx.beginPath(); ctx.arc(m.x + m.faceX * r, m.y + m.faceY * r, 0.9 * (1 - k) + 0.3, 0, 7); ctx.stroke();
    ctx.restore();
  }
}

/** Twin Ward bubble on the shielded twin; just before a swap it flickers and a ring closes in on the other twin. */
function drawWard(ctx: CanvasRenderingContext2D, m: Monster, now: number) {
  const sol = m.link ?? m;
  if (!sol.ward || m.hidden) return;
  const R = m.def.radius * 1.5, warn = sol.wardT < W.warn;
  ctx.save();
  if (twinWarded(m)) {
    ctx.globalAlpha = warn ? (Math.sin(now / 50) > 0 ? 0.9 : 0.25) : 0.75 + 0.15 * Math.sin(now / 240);
    const g = ctx.createRadialGradient(m.x, m.y, R * 0.55, m.x, m.y, R);
    g.addColorStop(0, 'rgba(140,240,255,0)'); g.addColorStop(1, 'rgba(140,240,255,0.32)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, R, 0, 7); ctx.fill();
    ctx.shadowColor = WARD; ctx.shadowBlur = 14; ctx.strokeStyle = WARD; ctx.lineJoin = 'round';
    for (const [rad, spin, lw] of [[R, now / 1600, 0.08], [R * 0.86, -now / 1100, 0.035]] as [number, number, number][]) {
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const a = spin + (i / 6) * Math.PI * 2; ctx.lineTo(m.x + Math.cos(a) * rad, m.y + Math.sin(a) * rad); }
      ctx.stroke();
    }
  } else if (warn) {
    const k = 1 - sol.wardT / W.warn;
    ctx.strokeStyle = `rgba(140,240,255,${0.25 + 0.6 * k})`; ctx.lineWidth = 0.07;
    ctx.setLineDash([0.3, 0.2]);
    ctx.beginPath(); ctx.arc(m.x, m.y, R * (2.3 - 1.3 * k), now / 300, now / 300 + 7); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawTwinBody(ctx: CanvasRenderingContext2D, m: Monster, glow: string, dark: string, now: number) {
  const r = m.def.radius, hot = m.enraged;
  const x = m.x, y = m.y + Math.sin(m.wobble) * 0.06;
  const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 1.8);
  g.addColorStop(0, hot ? 'rgba(255,50,70,0.3)' : glow === GOLD ? 'rgba(255,190,70,0.25)' : 'rgba(180,170,255,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.9, r * 0.9, r * 0.35, 0, 0, 7); ctx.fill();
  ctx.fillStyle = m.flash > 0 ? '#fff' : m.def.color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = hot ? '#ff4d6d' : glow; ctx.lineWidth = 0.08; ctx.stroke();
  // emblem: sun rays for Sol, crescent for Luna
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, 7); ctx.fill();
  ctx.fillStyle = hot ? '#ff4d6d' : glow;
  if (m.kind === 'sol') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + now / 900;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75, 0.07, 0, 7); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(x, y, r * 0.35, 0, 7); ctx.fill();
    ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(x + r * 0.15, y - r * 0.08, r * 0.3, 0, 7); ctx.fill();
  }
  // eyes
  const fx = m.faceX, fy = m.faceY, px = -fy, py = fx;
  ctx.fillStyle = m.state === 'stun' ? '#888' : hot ? '#ff2a4a' : '#fff';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + fx * r * 0.6 + px * r * 0.25 * s, y + fy * r * 0.6 + py * r * 0.25 * s, r * 0.09, 0, 7); ctx.fill(); }
  // stunned: spinning stars
  if (m.state === 'stun') {
    ctx.fillStyle = '#ffe27a';
    for (let i = 0; i < 3; i++) {
      const a = now / 250 + (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.7, y - r * 1.15 + Math.sin(a) * 0.15, 0.09, 0, 7); ctx.fill();
    }
  }
}

function drawCore(ctx: CanvasRenderingContext2D, m: Monster) {
  const now = performance.now(), R = 1.6;
  const k = clamp(1 - m.t / E.channel, 0, 1); // charge progress
  // corona grows as it charges
  const g = ctx.createRadialGradient(m.x, m.y, R * 0.8, m.x, m.y, R * (2.2 + 1.5 * k));
  g.addColorStop(0, `rgba(255,200,80,${0.5 + 0.4 * k})`); g.addColorStop(0.5, 'rgba(180,160,255,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, R * (2.2 + 1.5 * k), 0, 7); ctx.fill();
  // corona spikes
  ctx.strokeStyle = 'rgba(255,220,140,0.8)'; ctx.lineWidth = 0.08;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + now / 600, l = R * (1.15 + 0.25 * Math.sin(now / 90 + i * 1.7));
    ctx.beginPath(); ctx.moveTo(m.x + Math.cos(a) * R, m.y + Math.sin(a) * R); ctx.lineTo(m.x + Math.cos(a) * l, m.y + Math.sin(a) * l); ctx.stroke();
  }
  // light being sucked into it
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39996 + now / 2000, t = ((now / 700 + i * 0.37) % 1);
    const d0 = R * (4.5 - 3.2 * t), d1 = d0 + 0.7;
    ctx.strokeStyle = i % 2 ? `rgba(255,200,90,${0.5 * t})` : `rgba(200,190,255,${0.5 * t})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(m.x + Math.cos(a) * d1, m.y + Math.sin(a) * d1); ctx.lineTo(m.x + Math.cos(a) * d0, m.y + Math.sin(a) * d0); ctx.stroke();
  }
  ctx.restore();
  // turning rune rings
  ctx.save();
  ctx.strokeStyle = `rgba(255,210,120,${0.4 + 0.4 * k})`; ctx.lineWidth = 0.05;
  for (const [rad, dir, n] of [[R * 2.1, 1, 12], [R * 2.6, -1, 18]] as [number, number, number][]) {
    ctx.beginPath(); ctx.arc(m.x, m.y, rad, 0, 7); ctx.stroke();
    for (let i = 0; i < n; i++) {
      const a = dir * now / 900 + (i / n) * Math.PI * 2;
      const rx = m.x + Math.cos(a) * rad, ry = m.y + Math.sin(a) * rad;
      ctx.beginPath(); ctx.moveTo(rx - Math.cos(a) * 0.2, ry - Math.sin(a) * 0.2); ctx.lineTo(rx + Math.cos(a) * 0.2, ry + Math.sin(a) * 0.2); ctx.stroke();
    }
  }
  ctx.restore();
  // black sun (throbs faster as the burst nears)
  const throb = 1 + 0.05 * Math.sin(now / (120 - 80 * k));
  ctx.save();
  ctx.shadowColor = GOLD; ctx.shadowBlur = 14;
  ctx.fillStyle = m.flash > 0 ? '#3a2a10' : '#05070a';
  ctx.beginPath(); ctx.arc(m.x, m.y, R * throb, 0, 7); ctx.fill();
  ctx.restore();
  // cracks spread across it as the shield fails
  const broken = 1 - clamp(m.coreLeft / m.coreMax, 0, 1);
  if (broken > 0) {
    ctx.strokeStyle = `rgba(160,255,200,${0.5 + 0.5 * broken})`; ctx.lineWidth = 0.05;
    const nc = Math.ceil(broken * 7);
    for (let i = 0; i < nc; i++) {
      let a = i * 0.9 + 0.3, d = 0, cx = m.x, cy = m.y;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      while (d < R * 0.95) { d += 0.3; a += Math.sin(i * 7 + d * 5) * 0.4; cx = m.x + Math.cos(a) * d; cy = m.y + Math.sin(a) * d; ctx.lineTo(cx, cy); }
      ctx.stroke();
    }
  }
  // shield ring (what's left to break)
  const shield = clamp(m.coreLeft / m.coreMax, 0, 1);
  ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = 0.18;
  ctx.beginPath(); ctx.arc(m.x, m.y, R + 0.25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shield); ctx.stroke();
  // countdown ring
  ctx.strokeStyle = 'rgba(255,77,94,0.9)'; ctx.lineWidth = 0.1;
  ctx.beginPath(); ctx.arc(m.x, m.y, R + 0.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k)); ctx.stroke();
}
