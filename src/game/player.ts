// The player: stats, movement, dash, shooting, taking damage and drawing.
import { audio } from '../audio';
import { PERK_ZERO, STAT_CAPS, type PlayerStats } from './card';
import { BRUTE_KNOCKBACK, CLASSES, ClassId, DROPS, EVENTS, MAP_SIZE, PERKS, PLAYER_BASE, PLAYER_SKILL, START, classBase, classStats } from './config';
import type { Input } from './input';
import { PR, World, clamp, rand } from './world';
import { fxFlash, fxRing } from './bossfx';

export interface Player extends PlayerStats {
  x: number; y: number; hp: number;
  iframes: number; fireCd: number;
  dashCd: number; dashT: number; dashVx: number; dashVy: number;
  /** Rail Cannon (E) cooldown left, seconds. */
  skillCd: number;
  /** Item buffs: seconds left of the shield and of the speed boost. */
  shieldT: number; hasteT: number;
  /** Lantern Wraith: Curse (mirrored movement, no Dash / Rail) and Grasping Dead root, seconds left. */
  curseT: number; rootT: number;
  /** Ember Drake Ignite: time left, time to the next tick, damage per tick. */
  igniteT: number; igniteCd: number; igniteDmg: number;
  kbT: number; kbVx: number; kbVy: number;
  aimX: number; aimY: number; /** Cursor distance from the player, tiles. */ aimDist: number;
  // ---- card effects' running state
  /** Overheat: 0..1 from holding fire. */ heat: number;
  /** Lancer: volleys fired (every Nth is a lance). */ shotN: number;
  /** Dashes ready (Double Dash holds 2); where the current dash started; monsters a Phase Dash already hit. */
  dashStock: number; /** Full length of the current dash recharge (for the meters). */ dashCdMax: number; dashX0: number; dashY0: number; dashHits: Set<number>;
  /** Barrier: blocks ready and time to the next one. */ barrierStock: number; barrierCd: number;
  /** Second Wind: the stage it was used on (once per stage). */ windStage: number;
  leechN: number; flareCd: number; searCd: number; orbitAng: number;
  droneCd: number; droneX: number; droneY: number; famCd: number; famAng: number;
  // ---- map events
  /** Supply Drop buffs, seconds left: faster fire, faster Rail recharge, more vision. */ frenzyT: number; overT: number; sightT: number;
  /** Shrine: EXP multiplier and skill (E) cooldown multiplier. */ expMult: number; railMult: number;
  // ---- class
  cls: ClassId;
  /** Card caps for this class. */ caps: Record<keyof PlayerStats, number>;
  /** Full length of the current skill (E) cooldown (for the meter). */ skillMax: number;
  /** Gunner's Steady Aim: seconds standing still. */ stillT: number;
}

/** The skill (E) cooldown with cards and blessings. */
export const skillCooldown = (p: Player) => CLASSES[p.cls].skill.cooldown * PERKS.capacitor ** p.capacitor * p.railMult;
/** Crit chance right now (Gunner's Steady Aim adds some while standing still). */
export const critChance = (p: Player) => p.crit + (p.cls === 'gunner' && p.stillT >= CLASSES.gunner.steady.still ? CLASSES.gunner.steady.crit : 0);

export interface Bullet { x: number; y: number; vx: number; vy: number; dist: number; maxDist: number; dmg: number; pierce: number; hit: Set<number>;
  /** Rail Cannon shot: wider hitbox, drawn as a beam. */
  rail?: boolean;
  /** Hitbox added to a monster's radius (default 0.12). */
  size?: number;
  /** Lancer's mini-rail. */ lance?: boolean;
  /** Scorched Rail: leaves fire along its path. */ scorch?: boolean;
  /** Shot by a card effect (drone, familiar, thorns, shards): ignores Mirthmaker's games; colour. */ aux?: string;
  /** Storm of Blades shard (can't make more shards). */ shard?: boolean;
  /** Ricochet bounces left. */ bounce?: number;
  /** Scorched Rail: distance to the next fire patch. */ sd?: number;
  /** Rail Cannon: the glowing wake it leaves (start → where it is now); fades out after the shot ends. */
  wake?: { x0: number; y0: number; x1: number; y1: number; t: number }; }

export function createPlayer(cls: ClassId = 'gunner'): Player {
  const B = (k: string) => classBase(cls, k)!;
  return {
    x: START.x + 0.5, y: START.y + 0.5, hp: B('hp'),
    maxHp: B('hp'), speed: B('speed'), dmg: B('dmg'), fireRate: B('fireRate'),
    crit: 0, poison: 0, burn: 0, frost: 0, chain: 0, ...PERK_ZERO,
    heat: 0, shotN: 0, dashStock: 1, dashCdMax: 1, dashX0: 0, dashY0: 0, dashHits: new Set(), barrierStock: 0, barrierCd: 0, windStage: 0,
    leechN: 0, flareCd: 3, searCd: 0, orbitAng: 0, droneCd: 1, droneX: START.x, droneY: START.y, famCd: 1, famAng: 0,
    iframes: 0, fireCd: 0, dashCd: 0, skillCd: 0, shieldT: 0, hasteT: 0, curseT: 0, rootT: 0, igniteT: 0, igniteCd: 0, igniteDmg: 0, dashT: 0, dashVx: 0, dashVy: 0, kbT: 0, kbVx: 0, kbVy: 0,
    aimX: 1, aimY: 0, aimDist: 5,
    frenzyT: 0, overT: 0, sightT: 0, expMult: 1, railMult: 1,
    cls, caps: classStats(cls, STAT_CAPS), skillMax: CLASSES[cls].skill.cooldown, stillT: 0,
    bulletSpeed: B('bulletSpeed'), bulletRange: B('bulletRange'), vision: B('vision'),
    dashCooldown: B('dashCooldown'), dashDist: B('dashDist'), multishot: B('multishot'), pierce: B('pierce'),
  };
}

/**
 * Moves, dashes and shoots. `aimDx/aimDy` is the cursor offset from the player in tiles.
 * New bullets are pushed into `bullets`.
 */
export function updatePlayer(w: World, input: Input, aimDx: number, aimDy: number, dt: number, bullets: Bullet[]) {
  const p = w.p;
  const al = Math.hypot(aimDx, aimDy);
  if (al > 0.01) { p.aimX = aimDx / al; p.aimY = aimDy / al; }
  p.aimDist = al;

  // movement (8 directions, diagonals normalized)
  const axis = input.axis();
  const ml = Math.hypot(axis.x, axis.y);
  // dashes recharge one at a time (Double Dash holds two)
  const maxDash = p.doubleDash ? 2 : 1;
  // the first charge takes the normal cooldown; the spare one (Double Dash) takes reserveMult × as long
  const dashTime = (stock: number) => p.dashCooldown * (stock >= 1 ? PERKS.doubleDash.reserveMult : 1);
  if (p.dashStock < maxDash) { p.dashCd -= dt; if (p.dashCd <= 0) { p.dashStock++; if (p.dashStock < maxDash) { p.dashCdMax = dashTime(p.dashStock); p.dashCd += p.dashCdMax; } } }
  else p.dashCd = 0;
  p.frenzyT -= dt; p.overT -= dt; p.sightT -= dt;
  p.iframes -= dt; p.fireCd -= dt; p.skillCd -= dt * (p.overT > 0 ? EVENTS.supply.overcharge : 1); p.shieldT -= dt; p.hasteT -= dt; p.curseT -= dt; p.rootT -= dt;
  const cursed = p.curseT > 0, rooted = p.rootT > 0;
  // Curse mirrors movement; a root stops it
  const inv = cursed ? -1 : 1;
  const mx = rooted || !ml ? 0 : (axis.x / ml) * inv, my = rooted || !ml ? 0 : (axis.y / ml) * inv;
  const blocked = (code: string) => { w.addText(p.x, p.y - 0.7, code, '#c58bff'); audio.sfx('click', 0.3); };

  // Shift or right click: dash toward the movement direction (or the cursor when standing still)
  const dashPressed = ['ShiftLeft', 'ShiftRight', 'MouseRight'].map((k) => input.consume(k)).some(Boolean);
  if (dashPressed && (cursed || rooted)) blocked(cursed ? 'CURSED' : 'ROOTED');
  else if (dashPressed && p.dashStock > 0 && p.kbT <= 0) {
    const dx = mx || my ? mx : p.aimX, dy = mx || my ? my : p.aimY;
    if (p.dashStock === maxDash) { p.dashCdMax = dashTime(p.dashStock - 1); p.dashCd = p.dashCdMax; }
    else if (p.dashCd > p.dashCooldown) { // used the spare too: the charge now refilling is the first one
      p.dashCd -= p.dashCdMax - p.dashCooldown; p.dashCdMax = p.dashCooldown;
    }
    p.dashStock--;
    p.dashX0 = p.x; p.dashY0 = p.y; p.dashHits.clear();
    audio.sfx('dash');
    if (p.blink) { // Blink: an instant warp, a little further, with longer invulnerability
      const d = p.dashDist * PERKS.blink.distMult;
      for (let i = 0; i < 14; i++) w.particles.push({ x: p.x, y: p.y, vx: rand(-3, 3), vy: rand(-3, 3), life: 0.35, max: 0.35, color: i % 2 ? '#bff8ff' : '#7cf', size: 0.1 });
      fxRing(w.fx, p.x, p.y, 1.2, '#8ff4ff', 0.25, 0.1);
      p.x = clamp(p.x + dx * d, PR, MAP_SIZE - PR); p.y = clamp(p.y + dy * d, PR, MAP_SIZE - PR);
      fxRing(w.fx, p.x, p.y, 1.6, '#ffffff', 0.3, 0.12);
      p.iframes = Math.max(p.iframes, PERKS.blink.iframes);
      p.dashT = 0.04; p.dashVx = 0; p.dashVy = 0; // one frame of "dashing" so dash effects still trigger
    } else {
      const v = p.dashDist / PLAYER_BASE.dashTime;
      p.dashT = PLAYER_BASE.dashTime; p.dashVx = dx * v; p.dashVy = dy * v;
    }
    for (let i = 0; i < 8; i++) w.particles.push({ x: p.x, y: p.y, vx: -dx * rand(1, 4) + rand(-1, 1), vy: -dy * rand(1, 4) + rand(-1, 1), life: 0.3, max: 0.3, color: '#7cf', size: 0.08 });
  }
  if (p.dashT > 0) { p.dashT -= dt; p.x += p.dashVx * dt; p.y += p.dashVy * dt; }
  else if (p.kbT > 0) { p.kbT -= dt; p.x += p.kbVx * dt; p.y += p.kbVy * dt; }
  else {
    const sp = p.speed * (p.hasteT > 0 ? DROPS.haste.mult : 1);
    p.x += mx * sp * dt; p.y += my * sp * dt;
    if (p.hasteT > 0 && (mx || my) && Math.random() < 0.5) w.particles.push({ x: p.x - mx * 0.3, y: p.y - my * 0.3 + 0.2, vx: -mx + rand(-0.5, 0.5), vy: -my + rand(-0.5, 0.5), life: 0.3, max: 0.3, color: '#ffd23c', size: 0.09 });
  }
  p.x = clamp(p.x, PR, MAP_SIZE - PR);
  p.y = clamp(p.y, PR, MAP_SIZE - PR);

  // Gunner's Steady Aim: standing still (not dashing) builds up
  p.stillT = !mx && !my && p.dashT <= 0 ? p.stillT + dt : 0;

  // E: the class skill (Gunner: Rail Cannon — heavy shot that pierces everything)
  const railPressed = input.consume('KeyE');
  if (railPressed && cursed) blocked('CURSED');
  else if (railPressed && p.skillCd <= 0 && p.cls !== 'gunner') {
    p.skillCd = p.skillMax = skillCooldown(p);
    w.castSkill();
  } else if (railPressed && p.skillCd <= 0) {
    const S = PLAYER_SKILL, a = Math.atan2(p.aimY, p.aimX);
    p.skillCd = p.skillMax = skillCooldown(p);
    // Split Rail: two weaker side beams
    const beams = p.splitRail ? [[0, 1], [-PERKS.splitRail.spread, PERKS.splitRail.sideMult], [PERKS.splitRail.spread, PERKS.splitRail.sideMult]] : [[0, 1]];
    for (const [off, mult] of beams) {
      const b = a + off;
      bullets.push({
        x: p.x + Math.cos(b) * 0.5, y: p.y + Math.sin(b) * 0.5,
        vx: Math.cos(b) * S.speed, vy: Math.sin(b) * S.speed,
        dist: 0, maxDist: S.range, dmg: Math.round(p.dmg * S.dmgMult * mult), pierce: Infinity, hit: new Set(), rail: true, size: S.size,
        scorch: !!p.scorchRail,
      });
    }
    p.kbT = 0.1; p.kbVx = -Math.cos(a) * 7; p.kbVy = -Math.sin(a) * 7; // recoil
    w.shake = Math.max(w.shake, 0.45);
    audio.sfx('rail');
    // muzzle blast: a cone of sparks forward, a puff back past the gun, a shock ring and a flash
    const mx = p.x + Math.cos(a) * 0.6, my = p.y + Math.sin(a) * 0.6;
    for (let i = 0; i < 34; i++) {
      const s = rand(-0.5, 0.5), v = rand(3, 12);
      w.particles.push({ x: mx, y: my, vx: Math.cos(a + s) * v, vy: Math.sin(a + s) * v, life: 0.4, max: 0.4, color: i % 3 === 0 ? '#fff' : i % 3 === 1 ? '#9ff' : '#5fd8ff', size: rand(0.1, 0.2) });
    }
    for (let i = 0; i < 10; i++) {
      const s = rand(-1.2, 1.2), v = rand(1, 4);
      w.particles.push({ x: mx, y: my, vx: -Math.cos(a + s) * v, vy: -Math.sin(a + s) * v, life: 0.3, max: 0.3, color: '#bff8ff', size: 0.12 });
    }
    fxRing(w.fx, mx, my, 2.4, '#8ff4ff', 0.3, 0.22);
    fxRing(w.fx, mx, my, 1.2, '#ffffff', 0.2, 0.12);
    fxFlash(w.fx, '#bff8ff', 0.12);
  }

  // hold left click: shoot toward the cursor
  // Overheat: holding fire builds heat (faster shots); letting go cools it at once
  p.heat = input.mouseDown && p.overheat ? Math.min(1, p.heat + dt / PERKS.overheat.build) : 0;
  if (input.mouseDown && p.fireCd <= 0) {
    p.fireCd = 1 / (p.fireRate * (1 + p.heat * PERKS.overheat.per * p.overheat) * (p.frenzyT > 0 ? EVENTS.supply.frenzy : 1));
    audio.sfx('shoot', 0.05);
    const base = Math.atan2(p.aimY, p.aimX);
    const spread = p.cls === 'vanguard' ? CLASSES.vanguard.spread : 0.14; // the Vanguard fires a shotgun spread
    for (let i = 0; i < p.multishot; i++) {
      const a = base + (i - (p.multishot - 1) / 2) * spread;
      bullets.push({
        x: p.x + Math.cos(a) * 0.45, y: p.y + Math.sin(a) * 0.45,
        vx: Math.cos(a) * p.bulletSpeed, vy: Math.sin(a) * p.bulletSpeed,
        dist: 0, maxDist: p.bulletRange, dmg: shotDmg(p), pierce: p.pierce, hit: new Set(), bounce: p.ricochet,
      });
    }
    // Lancer: every Nth volley also fires a small rail
    if (p.lancer && ++p.shotN % PERKS.lancer.every === 0) {
      const L = PERKS.lancer;
      bullets.push({
        x: p.x + Math.cos(base) * 0.5, y: p.y + Math.sin(base) * 0.5,
        vx: Math.cos(base) * PLAYER_SKILL.speed, vy: Math.sin(base) * PLAYER_SKILL.speed,
        dist: 0, maxDist: p.bulletRange + 4, dmg: Math.round(p.dmg * L.mult * 10) / 10, pierce: Infinity, hit: new Set(), lance: true, size: L.size,
      });
      audio.sfx('rail', 0.15);
    }
    if (p.heat > 0.6 && Math.random() < 0.5) w.particles.push({ x: p.x + p.aimX * 0.7, y: p.y + p.aimY * 0.7, vx: rand(-1, 1), vy: rand(-2, -0.5), life: 0.3, max: 0.3, color: p.heat > 0.95 ? '#fff3c0' : '#ff8a3a', size: 0.08 });
  }
}

/** Applies damage unless the player is dashing or still invulnerable. Returns true if it landed. */
export function damagePlayer(w: World, dmg: number, fromX: number, fromY: number, knockback: boolean): boolean {
  const p = w.p;
  if (p.dashT > 0 || p.iframes > 0) return false;
  if (p.barrierStock > 0) { // Barrier card: blocks one hit, then recharges
    p.barrierStock--;
    if (p.barrierCd <= 0) p.barrierCd = PERKS.barrier.recharge[Math.max(0, p.barrier - 1)] * (p.bulwark ? PERKS.bulwark.recharge : 1);
    p.iframes = 0.4;
    w.addText(p.x, p.y - 0.6, 'BARRIER', '#ff9ec0');
    fxRing(w.fx, p.x, p.y, 1.6, '#ff9ec0', 0.3, 0.14);
    w.burst(p.x, p.y, '#ffd6e4', 10);
    audio.sfx('block', 0.1);
    return false;
  }
  if (p.shieldT > 0) { // item shield blocks the hit
    p.iframes = 0.25;
    w.addText(p.x, p.y - 0.6, 'BLOCK', '#8ff4ff');
    w.burst(p.x, p.y, '#8ff4ff', 6);
    audio.sfx('hit', 0.1);
    return false;
  }
  p.hp -= dmg;
  p.iframes = PLAYER_BASE.iframes;
  w.shake = Math.max(w.shake, 0.25);
  w.addText(p.x, p.y - 0.6, '-' + dmg, '#ff5a5a');
  w.burst(p.x, p.y, '#ff5a5a', 8);
  audio.sfx('hurt', 0.1);
  if (knockback) {
    let kx = p.x - fromX, ky = p.y - fromY;
    const l = Math.hypot(kx, ky) || 1; kx /= l; ky /= l;
    const v = BRUTE_KNOCKBACK.dist / BRUTE_KNOCKBACK.time;
    p.kbT = BRUTE_KNOCKBACK.time; p.kbVx = kx * v; p.kbVy = ky * v;
    w.shake = Math.max(w.shake, 0.4);
  }
  return true;
}

let lastX = 0, lastY = 0, stride = 0;

export function drawPlayer(ctx: CanvasRenderingContext2D, p: Player) {
  const blink = p.iframes > 0 && Math.floor(performance.now() / 60) % 2 === 0;
  // dash cooldown ring
  if (p.dashCd > 0) {
    ctx.strokeStyle = 'rgba(120,200,255,0.5)'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.dashCd / p.dashCdMax)); ctx.stroke();
  }
  if (p.doubleDash && p.dashStock > 0) { // Double Dash: a pip per dash ready
    ctx.fillStyle = '#8fd8ff';
    for (let i = 0; i < p.dashStock; i++) { ctx.beginPath(); ctx.arc(p.x - 0.12 + i * 0.24, p.y + PR + 0.32, 0.06, 0, 7); ctx.fill(); }
  }
  // Barrier: a pink hexagon shell per block ready
  if (p.barrierStock > 0) {
    const t = performance.now() / 1000;
    ctx.save();
    ctx.strokeStyle = `rgba(255,158,192,${0.45 + 0.2 * Math.sin(t * 3)})`; ctx.lineWidth = 0.045;
    for (let k = 0; k < p.barrierStock; k++) {
      const R = PR + 0.42 + k * 0.12;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const a = t * (k ? -0.8 : 0.8) + (i / 6) * Math.PI * 2; ctx.lineTo(p.x + Math.cos(a) * R, p.y + Math.sin(a) * R); }
      ctx.stroke();
    }
    ctx.restore();
  }
  // Overheat glow
  if (p.heat > 0.05) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,120,40,${0.18 * p.heat})`; ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.3, 0, 7); ctx.fill();
    ctx.restore();
  }
  // item shield bubble (flickers in its last 2 s)
  if (p.shieldT > 0 && (p.shieldT > 2 || Math.floor(performance.now() / 120) % 2 === 0)) {
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
    ctx.fillStyle = `rgba(120,230,255,${0.12 + 0.08 * pulse})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.35, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(160,245,255,${0.6 + 0.3 * pulse})`; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.35, 0, 7); ctx.stroke();
  }
  // Gunner's Steady Aim: a gold reticle while it's on
  if (p.cls === 'gunner' && p.stillT >= CLASSES.gunner.steady.still) {
    const a = Math.min(1, (p.stillT - CLASSES.gunner.steady.still) * 4), t = performance.now() / 400;
    ctx.strokeStyle = `rgba(255,220,120,${0.55 * a})`; ctx.lineWidth = 0.04;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.28, t + i * Math.PI / 2, t + i * Math.PI / 2 + 0.9); ctx.stroke(); }
  }
  // Ignite: flames licking up off the player
  if (p.igniteT > 0) {
    const t = performance.now() / 1000;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const ph = (t * 1.6 + i / 5) % 1, ox = Math.sin(i * 2.3 + t * 3) * PR * 0.7;
      ctx.globalAlpha = (1 - ph) * 0.7;
      ctx.fillStyle = ph < 0.4 ? '#ffc24a' : '#ff6a1a';
      ctx.beginPath(); ctx.arc(p.x + ox, p.y - ph * 0.7, 0.11 * (1 - ph * 0.6), 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  // Curse: violet runes circling the player; Root: ghostly hands gripping the feet
  if (p.curseT > 0) {
    const t = performance.now() / 1000;
    ctx.save();
    ctx.globalAlpha = Math.min(1, p.curseT * 2) * 0.85;
    ctx.strokeStyle = '#b68bff'; ctx.lineWidth = 0.04;
    ctx.setLineDash([0.12, 0.1]);
    ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.5, t * 2, t * 2 + 7); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#d8c2ff';
    for (let i = 0; i < 4; i++) { const a = -t * 3 + (i / 4) * Math.PI * 2; ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * (PR + 0.5), p.y + Math.sin(a) * (PR + 0.5), 0.06, 0, 7); ctx.fill(); }
    ctx.font = '0.4px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('☠', p.x, p.y - PR - 0.55 + Math.sin(t * 4) * 0.05);
    ctx.restore();
  }
  if (p.rootT > 0) {
    ctx.strokeStyle = 'rgba(220,215,240,0.85)'; ctx.lineWidth = 0.06; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4, bx = p.x + Math.cos(a) * PR * 1.2, by = p.y + 0.2 + Math.sin(a) * PR * 0.6;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - Math.cos(a) * 0.15, by - 0.3); ctx.stroke();
    }
  }
  // walk cycle from how far the player moved since the last frame
  const moved = Math.hypot(p.x - lastX, p.y - lastY);
  lastX = p.x; lastY = p.y;
  if (moved > 0.001 && moved < 1) stride += moved * 9;
  const now = performance.now() / 1000;
  const ax = p.aimX, ay = p.aimY, sx = -ay, sy = ax, ang = Math.atan2(ay, ax);
  const P = (f: number, s2: number): [number, number] => [p.x + ax * f + sx * s2, p.y + ay * f + sy * s2];
  const dot = (q: [number, number], rad: number, col: string) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(q[0], q[1], rad, 0, 7); ctx.fill(); };
  const dashing = p.dashT > 0;

  // dash afterimages
  if (dashing) {
    const v = Math.hypot(p.dashVx, p.dashVy) || 1;
    for (let i = 1; i <= 3; i++) {
      ctx.globalAlpha = 0.18 / i;
      dot([p.x - (p.dashVx / v) * 0.3 * i, p.y - (p.dashVy / v) * 0.3 * i], PR, '#8fd8ff');
    }
  }
  ctx.globalAlpha = blink ? 0.35 : 1;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 0.28, PR, PR * 0.45, 0, 0, 7); ctx.fill();
  // boots stepping
  const st = Math.sin(stride) * PR * 0.35;
  for (const sd of [-1, 1]) dot(P(st * sd, PR * 0.38 * sd), PR * 0.2, '#1b2433');
  // backpack
  ctx.fillStyle = '#2a3a52';
  ctx.save(); ctx.translate(...P(-PR * 0.62, 0)); ctx.rotate(ang);
  ctx.fillRect(-PR * 0.28, -PR * 0.5, PR * 0.5, PR * 1.0);
  ctx.fillStyle = '#7ee6ff'; ctx.fillRect(-PR * 0.2, -PR * 0.12, PR * 0.1, PR * 0.24); // status light
  ctx.restore();
  // armoured torso: wide across the shoulders
  ctx.save();
  const CL = CLASSES[p.cls];
  ctx.shadowColor = CL.color; ctx.shadowBlur = 8;
  ctx.fillStyle = dashing ? '#bfe8ff' : CL.body;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, PR * 0.72, PR * 1.02, ang, 0, 7); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#0a1f38'; ctx.lineWidth = 0.05;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, PR * 0.72, PR * 1.02, ang, 0, 7); ctx.stroke();
  // shoulder pads
  for (const sd of [-1, 1]) {
    dot(P(-PR * 0.05, PR * 0.72 * sd), PR * 0.3, CL.pad);
    ctx.strokeStyle = '#0a1f38'; ctx.lineWidth = 0.035; ctx.beginPath(); ctx.arc(...P(-PR * 0.05, PR * 0.72 * sd), PR * 0.3, 0, 7); ctx.stroke();
  }
  // rifle held in both hands
  const recoil = p.fireCd > 0 ? Math.max(0, p.fireCd * p.fireRate - 0.7) * 0.25 : 0;
  const g0 = P(PR * 0.1 - recoil, PR * 0.18), g1 = P(PR * 1.75 - recoil, PR * 0.18);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#151a22'; ctx.lineWidth = 0.13;
  ctx.beginPath(); ctx.moveTo(...g0); ctx.lineTo(...P(PR * 1.15 - recoil, PR * 0.18)); ctx.stroke();
  ctx.strokeStyle = '#9aa7b8'; ctx.lineWidth = 0.06;
  ctx.beginPath(); ctx.moveTo(...P(PR * 1.1 - recoil, PR * 0.18)); ctx.lineTo(...g1); ctx.stroke();
  ctx.fillStyle = '#7ee6ff'; ctx.beginPath(); ctx.arc(...P(PR * 0.7 - recoil, PR * 0.18), 0.03, 0, 7); ctx.fill(); // sight
  // gloves on the grip and the foregrip
  dot(P(PR * 0.45 - recoil, PR * 0.32), PR * 0.17, '#e0b48a');
  dot(P(PR * 1.0 - recoil, PR * 0.22), PR * 0.16, '#e0b48a');
  // muzzle flash right after a shot
  if (p.fireCd * p.fireRate > 0.75) {
    const mz = P(PR * 1.85, PR * 0.18), fl = 0.06 + 0.03 * Math.random();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    dot(mz, fl * 1.7, 'rgba(255,200,90,0.3)'); dot(mz, fl, '#fff3c0');
    ctx.restore();
  }
  // helmet + visor facing the aim
  const hp = P(PR * 0.08, 0);
  dot(hp, PR * 0.5, '#d7e3f2');
  ctx.strokeStyle = '#0a1f38'; ctx.lineWidth = 0.04; ctx.beginPath(); ctx.arc(hp[0], hp[1], PR * 0.5, 0, 7); ctx.stroke();
  ctx.strokeStyle = 'rgba(80,100,130,0.6)'; ctx.lineWidth = 0.025;
  ctx.beginPath(); ctx.moveTo(...P(-PR * 0.4, 0)); ctx.lineTo(...P(PR * 0.2, 0)); ctx.stroke(); // helmet ridge
  ctx.save();
  ctx.shadowColor = '#5fe0ff'; ctx.shadowBlur = 10;
  ctx.strokeStyle = `rgba(110,235,255,${0.85 + 0.15 * Math.sin(now * 3)})`; ctx.lineWidth = 0.08; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(hp[0], hp[1], PR * 0.38, ang - 0.75, ang + 0.75); ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** Damage of one normal bullet: Split Shot spreads your ATK over more bullets (×0.8 per extra bullet). */
export function shotDmg(p: { dmg: number; multishot: number }) {
  return Math.round(p.dmg * PLAYER_BASE.splitFalloff ** (p.multishot - 1) * 10) / 10;
}
