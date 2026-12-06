import {
  ACID, BOSS, BRUTE_KNOCKBACK, DIFFICULTY, MAP_SIZE, SPAWN, UNLOCKS, MONSTERS, MonsterDef, MonsterKind, PLAYER_BASE, SPAWN_RING,
  SPRINTER_DASH, START, TILE, computeScore, expToNext,
} from './config';
import { Input } from './input';
import { audio } from '../audio';
import { PlayerStats, Upgrade, rollUpgrades } from './upgrades';

export interface GameStats {
  exp: number;
  kills: number;
  level: number;
  seconds: number;
  score: number;
}

export interface GameCallbacks {
  onLevelUp(choices: Upgrade[], level: number): void;
  onPause(paused: boolean): void;
  onGameOver(stats: GameStats): void;
}

type GameState = 'running' | 'levelup' | 'paused' | 'over';
type MonsterState = 'chase' | 'windup' | 'telegraph' | 'dash' | 'recover' | 'slam' | 'nova';

interface Player extends PlayerStats {
  x: number; y: number; hp: number;
  iframes: number; fireCd: number;
  dashCd: number; dashT: number; dashVx: number; dashVy: number;
  kbT: number; kbVx: number; kbVy: number;
  aimX: number; aimY: number;
}

interface Monster {
  id: number; kind: MonsterKind; def: MonsterDef;
  x: number; y: number; hp: number; maxHp: number; expValue: number;
  faceX: number; faceY: number;
  state: MonsterState; t: number;
  atkCd: number; dashCd: number; dashHit: boolean;
  lockX: number; lockY: number;
  flash: number; wobble: number;
}

interface Bullet { x: number; y: number; vx: number; vy: number; dist: number; maxDist: number; dmg: number; pierce: number; hit: Set<number>; }
interface Acid { x: number; y: number; vx: number; vy: number; dist: number; maxDist: number; dmg: number; }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; }
interface FloatText { x: number; y: number; text: string; color: string; life: number; }

const PR = PLAYER_BASE.radius;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

export class Game {
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private raf = 0;
  private last = 0;
  private destroyed = false;
  private w = 0; private h = 0; private dpr = 1;
  private zoom = 1;
  private shake = 0;

  state: GameState = 'running';
  private p: Player;
  private monsters: Monster[] = [];
  private bullets: Bullet[] = [];
  private acids: Acid[] = [];
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private nextId = 1;

  private elapsed = 0;
  private spawnTimer = 1.5;
  private exp = 0;
  private levelExp = 0;
  private level = 1;
  private kills = 0;
  private pendingLevels = 0;
  private taken: Record<string, number> = {};
  private choices: Upgrade[] = [];
  private boss: Monster | null = null;
  private bossCount = 0;
  private nextBossAt: number = BOSS.firstAt;
  private banner: { text: string; sub: string; color: string; life: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private cb: GameCallbacks) {
    this.ctx = canvas.getContext('2d')!;
    this.input = new Input(canvas);
    this.p = {
      x: START.x + 0.5, y: START.y + 0.5, hp: PLAYER_BASE.hp,
      maxHp: PLAYER_BASE.hp, speed: PLAYER_BASE.speed, dmg: PLAYER_BASE.dmg, fireRate: PLAYER_BASE.fireRate,
      bulletSpeed: PLAYER_BASE.bulletSpeed, bulletRange: PLAYER_BASE.bulletRange, vision: PLAYER_BASE.vision,
      dashCooldown: PLAYER_BASE.dashCooldown, multishot: PLAYER_BASE.multishot, pierce: PLAYER_BASE.pierce,
      iframes: 0, fireCd: 0, dashCd: 0, dashT: 0, dashVx: 0, dashVy: 0, kbT: 0, kbVx: 0, kbVy: 0,
      aimX: 1, aimY: 0,
    };
    window.addEventListener('resize', this.resize);
    window.addEventListener('blur', this.onBlur);
    this.resize();
    this.zoom = this.targetZoom();
    for (let i = 0; i < 6; i++) this.spawn('zombie');
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.input.destroy();
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('blur', this.onBlur);
  }

  get stats(): GameStats {
    return { exp: this.exp, kills: this.kills, level: this.level, seconds: Math.floor(this.elapsed), score: computeScore(this.exp, this.elapsed) };
  }

  setPaused(paused: boolean) {
    if (paused && this.state === 'running') { this.state = 'paused'; this.cb.onPause(true); }
    else if (!paused && this.state === 'paused') { this.state = 'running'; this.input.clearPressed(); this.last = performance.now(); this.cb.onPause(false); }
  }

  chooseUpgrade(index: number) {
    if (this.state !== 'levelup') return;
    const u = this.choices[index];
    if (!u) return;
    u.apply(this.p, (n) => { this.p.hp = Math.min(this.p.maxHp, this.p.hp + n); });
    this.taken[u.id] = (this.taken[u.id] ?? 0) + 1;
    this.addText(this.p.x, this.p.y - 0.8, u.name, '#9ef');
    this.pendingLevels--;
    if (this.pendingLevels > 0) this.openLevelUp();
    else { this.state = 'running'; this.input.clearPressed(); this.last = performance.now(); }
  }

  // ---------------------------------------------------------------- loop
  private onBlur = () => this.setPaused(true);

  private resize = () => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  };

  private targetZoom() {
    return clamp(Math.min(this.w, this.h) / 2 / ((this.p.vision + 1.5) * TILE), 0.45, 1.6);
  }

  private loop = (now: number) => {
    if (this.destroyed) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.input.consume('Escape') || this.input.consume('KeyP')) {
      if (this.state === 'running') this.setPaused(true);
      else if (this.state === 'paused') this.setPaused(false);
    }
    if (this.state === 'levelup') {
      for (let i = 0; i < 3; i++) if (this.input.consume('Digit' + (i + 1)) || this.input.consume('Numpad' + (i + 1))) { this.chooseUpgrade(i); break; }
    }
    if (this.state === 'running') this.update(dt);
    else this.updateFx(dt * 0.2);
    this.zoom += (this.targetZoom() - this.zoom) * Math.min(1, dt * 3);
    this.render();
    this.raf = requestAnimationFrame(this.loop);
  };

  private difficulty() {
    const dist = Math.hypot(this.p.x - START.x, this.p.y - START.y);
    return this.elapsed / DIFFICULTY.timeDiv + dist / DIFFICULTY.distDiv;
  }

  // ---------------------------------------------------------------- update
  private update(dt: number) {
    const p = this.p;
    this.elapsed += dt;

    // aim
    const S = TILE * this.zoom;
    const ax = (this.input.mouseX - this.w / 2) / S, ay = (this.input.mouseY - this.h / 2) / S;
    const al = Math.hypot(ax, ay);
    if (al > 0.01) { p.aimX = ax / al; p.aimY = ay / al; }

    // movement
    const axis = this.input.axis();
    const ml = Math.hypot(axis.x, axis.y);
    const mx = ml ? axis.x / ml : 0, my = ml ? axis.y / ml : 0;
    p.dashCd -= dt; p.iframes -= dt; p.fireCd -= dt;
    if ((this.input.consume('ShiftLeft') || this.input.consume('ShiftRight')) && p.dashCd <= 0 && p.kbT <= 0) {
      const dx = ml ? mx : p.aimX, dy = ml ? my : p.aimY;
      const v = PLAYER_BASE.dashDist / PLAYER_BASE.dashTime;
      p.dashT = PLAYER_BASE.dashTime; p.dashVx = dx * v; p.dashVy = dy * v;
      p.dashCd = p.dashCooldown;
      audio.sfx('dash');
      for (let i = 0; i < 8; i++) this.particles.push({ x: p.x, y: p.y, vx: -dx * rand(1, 4) + rand(-1, 1), vy: -dy * rand(1, 4) + rand(-1, 1), life: 0.3, max: 0.3, color: '#7cf', size: 0.08 });
    }
    if (p.dashT > 0) { p.dashT -= dt; p.x += p.dashVx * dt; p.y += p.dashVy * dt; }
    else if (p.kbT > 0) { p.kbT -= dt; p.x += p.kbVx * dt; p.y += p.kbVy * dt; }
    else { p.x += mx * p.speed * dt; p.y += my * p.speed * dt; }
    p.x = clamp(p.x, PR, MAP_SIZE - PR);
    p.y = clamp(p.y, PR, MAP_SIZE - PR);

    // shooting
    if (this.input.mouseDown && p.fireCd <= 0) {
      p.fireCd = 1 / p.fireRate;
      audio.sfx('shoot', 0.05);
      const base = Math.atan2(p.aimY, p.aimX);
      const spread = 0.14;
      for (let i = 0; i < p.multishot; i++) {
        const a = base + (i - (p.multishot - 1) / 2) * spread;
        this.bullets.push({
          x: p.x + Math.cos(a) * 0.45, y: p.y + Math.sin(a) * 0.45,
          vx: Math.cos(a) * p.bulletSpeed, vy: Math.sin(a) * p.bulletSpeed,
          dist: 0, maxDist: p.bulletRange, dmg: p.dmg, pierce: p.pierce, hit: new Set(),
        });
      }
    }

    // spawning
    const d = this.difficulty();
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = SPAWN.interval(d);
      const maxAlive = SPAWN.maxAlive(d) * (this.boss ? SPAWN.bossAliveFactor : 1);
      const batch = SPAWN.batch(d);
      for (let i = 0; i < batch && this.monsters.length < maxAlive; i++) this.spawn(this.pickKind(d));
    }
    if (!this.boss && this.elapsed >= this.nextBossAt) this.spawnBoss();

    for (const m of this.monsters) this.updateMonster(m, dt);
    this.separate();
    this.updateBullets(dt);
    this.updateAcid(dt);
    this.updateFx(dt);

    // recycle monsters left far behind
    this.monsters = this.monsters.filter((m) => m.kind === 'boss' || Math.hypot(m.x - p.x, m.y - p.y) < 32);
    if (this.banner && (this.banner.life -= dt) <= 0) this.banner = null;

    if (p.hp <= 0) {
      p.hp = 0;
      this.state = 'over';
      for (let i = 0; i < 40; i++) this.burst(p.x, p.y, '#4aa3ff');
      this.cb.onGameOver(this.stats);
    } else if (this.pendingLevels > 0) {
      this.openLevelUp();
    }
  }

  private pickKind(d: number): MonsterKind {
    const w: [MonsterKind, number][] = [['zombie', 10]];
    for (const u of UNLOCKS) {
      if (this.elapsed >= u.minTime && d >= u.minD) w.push([u.kind, Math.min(u.max, u.base + u.grow * (d - u.minD))]);
    }
    let r = Math.random() * w.reduce((s, [, v]) => s + v, 0);
    for (const [k, v] of w) { if ((r -= v) <= 0) return k; }
    return 'zombie';
  }

  /** Picks a spot on the ring just outside the player's vision. */
  private ringPoint(radius: number): { x: number; y: number } | null {
    for (let tries = 0; tries < 20; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(SPAWN_RING.min, SPAWN_RING.max) + (this.p.vision - PLAYER_BASE.vision);
      const x = this.p.x + Math.cos(a) * r, y = this.p.y + Math.sin(a) * r;
      if (x < radius || y < radius || x > MAP_SIZE - radius || y > MAP_SIZE - radius) continue;
      return { x, y };
    }
    return null;
  }

  private spawn(kind: MonsterKind, at?: { x: number; y: number }): Monster | null {
    const def = MONSTERS[kind];
    const pt = at ?? this.ringPoint(def.radius);
    if (!pt) return null;
    const m: Monster = {
      id: this.nextId++, kind, def, x: pt.x, y: pt.y, hp: def.hp, maxHp: def.hp, expValue: def.exp, faceX: 1, faceY: 0,
      state: 'chase', t: 0, atkCd: rand(0, 0.5), dashCd: rand(0.5, 1.5), dashHit: false,
      lockX: 1, lockY: 0, flash: 0, wobble: Math.random() * 10,
    };
    this.monsters.push(m);
    return m;
  }

  private spawnBoss() {
    const m = this.spawn('boss');
    if (!m) { this.nextBossAt = this.elapsed + 2; return; }
    this.bossCount++;
    m.maxHp = m.hp = Math.round(m.def.hp * (1 + BOSS.hpGrowth * (this.bossCount - 1)));
    m.expValue = m.def.exp + BOSS.expGrowth * (this.bossCount - 1);
    m.atkCd = 2; m.dashCd = BOSS.summonEvery;
    this.boss = m;
    this.banner = { text: '⚠ BOSS INCOMING ⚠', sub: `Abomination #${this.bossCount}`, color: '#ff4d5e', life: 3 };
    this.shake = 0.5;
    audio.sfx('warning');
    setTimeout(() => audio.sfx('roar'), 500);
    audio.music('boss');
  }

  private updateBoss(m: Monster, dt: number) {
    const p = this.p, def = m.def;
    let dx = p.x - m.x, dy = p.y - m.y;
    let dist = Math.hypot(dx, dy) || 0.0001;
    if (dist > BOSS.leashDist && m.state === 'chase') {
      // left far behind: burrow and resurface near the player
      const pt = this.ringPoint(def.radius);
      if (pt) { this.burst(m.x, m.y, def.color, 20); m.x = pt.x; m.y = pt.y; audio.sfx('roar', 3); }
      dx = p.x - m.x; dy = p.y - m.y; dist = Math.hypot(dx, dy) || 0.0001;
    }
    const nx = dx / dist, ny = dy / dist;
    m.atkCd -= dt; m.dashCd -= dt; m.flash -= dt; m.wobble += dt * 2;
    switch (m.state) {
      case 'chase':
        m.faceX = nx; m.faceY = ny;
        if (dist > def.radius + PR + 0.3) { m.x += nx * def.speed * dt; m.y += ny * def.speed * dt; }
        if (m.atkCd <= 0) {
          if (dist < BOSS.slamRange + 0.6) { m.state = 'slam'; m.t = BOSS.slamWindup; }
          else if (dist < BOSS.novaRange) { m.state = 'nova'; m.t = BOSS.novaWindup; }
        }
        if (m.dashCd <= 0) {
          m.dashCd = BOSS.summonEvery;
          for (let i = 0; i < BOSS.summonCount; i++) {
            const a = Math.random() * Math.PI * 2;
            this.spawn('zombie', { x: clamp(m.x + Math.cos(a) * 1.8, 1, MAP_SIZE - 1), y: clamp(m.y + Math.sin(a) * 1.8, 1, MAP_SIZE - 1) });
          }
          this.burst(m.x, m.y, '#5f8f4c', 16);
        }
        break;
      case 'slam':
        m.t -= dt;
        if (m.t <= 0) {
          m.state = 'chase'; m.atkCd = def.cooldown;
          this.shake = Math.max(this.shake, 0.35);
          audio.sfx('slam');
          for (let i = 0; i < 36; i++) {
            const a = (i / 36) * Math.PI * 2;
            this.particles.push({ x: m.x + Math.cos(a) * BOSS.slamRange, y: m.y + Math.sin(a) * BOSS.slamRange, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2, life: 0.4, max: 0.4, color: '#c9a27a', size: 0.14 });
          }
          if (dist <= BOSS.slamRange + PR) this.hurtPlayer(def.dmg, m.x, m.y, true);
        }
        break;
      case 'nova':
        m.t -= dt;
        if (m.t <= 0) {
          m.state = 'chase'; m.atkCd = def.cooldown;
          audio.sfx('spit');
          const off = Math.random() * Math.PI * 2;
          for (let i = 0; i < BOSS.novaCount; i++) {
            const a = off + (i / BOSS.novaCount) * Math.PI * 2;
            this.acids.push({ x: m.x + Math.cos(a) * def.radius, y: m.y + Math.sin(a) * def.radius, vx: Math.cos(a) * ACID.speed * 0.8, vy: Math.sin(a) * ACID.speed * 0.8, dist: 0, maxDist: 10, dmg: BOSS.novaDmg });
          }
        }
        break;
    }
    m.x = clamp(m.x, def.radius, MAP_SIZE - def.radius);
    m.y = clamp(m.y, def.radius, MAP_SIZE - def.radius);
  }

  private updateMonster(m: Monster, dt: number) {
    if (m.kind === 'boss') return this.updateBoss(m, dt);
    const p = this.p, def = m.def;
    const dx = p.x - m.x, dy = p.y - m.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    const nx = dx / dist, ny = dy / dist;
    const touch = def.radius + PR;
    m.atkCd -= dt; m.dashCd -= dt; m.flash -= dt; m.wobble += dt * def.speed * 3;

    const moveToward = (speed: number) => {
      m.x += nx * speed * dt; m.y += ny * speed * dt;
      m.faceX = nx; m.faceY = ny;
    };

    switch (m.state) {
      case 'chase': {
        m.faceX = nx; m.faceY = ny;
        if (m.kind === 'spitter') {
          if (dist <= def.attackRange) {
            if (m.atkCd <= 0) { m.state = 'windup'; m.t = def.windup; }
          } else moveToward(def.speed);
        } else if (m.kind === 'sprinter' && m.dashCd <= 0 && dist <= SPRINTER_DASH.triggerRange && dist > touch + 0.4) {
          m.state = 'telegraph'; m.t = SPRINTER_DASH.telegraph; m.lockX = nx; m.lockY = ny;
        } else if (dist <= touch + 0.45) {
          if (m.atkCd <= 0) { m.state = 'windup'; m.t = def.windup; m.lockX = nx; m.lockY = ny; }
        } else moveToward(def.speed);
        break;
      }
      case 'windup': {
        m.t -= dt;
        if (m.kind === 'spitter') { m.faceX = nx; m.faceY = ny; }
        if (m.t <= 0) {
          m.state = 'chase'; m.atkCd = def.cooldown;
          if (m.kind === 'spitter') {
            this.acids.push({ x: m.x + nx * def.radius, y: m.y + ny * def.radius, vx: nx * ACID.speed, vy: ny * ACID.speed, dist: 0, maxDist: ACID.maxDist, dmg: def.dmg });
            if (dist < p.vision) audio.sfx('spit', 0.1);
          } else {
            // melee: 1 tile reach in the locked facing direction
            const facingDot = nx * m.lockX + ny * m.lockY;
            if (dist <= touch + def.attackRange && facingDot > 0.35) {
              this.hurtPlayer(def.dmg, m.x, m.y, m.kind === 'brute');
            }
            m.faceX = m.lockX; m.faceY = m.lockY;
          }
        }
        break;
      }
      case 'telegraph': {
        m.t -= dt;
        if (m.t > 0.18) { m.lockX = nx; m.lockY = ny; }
        m.faceX = m.lockX; m.faceY = m.lockY;
        if (m.t <= 0) { m.state = 'dash'; m.t = SPRINTER_DASH.duration; m.dashHit = false; }
        break;
      }
      case 'dash': {
        m.t -= dt;
        m.x += m.lockX * SPRINTER_DASH.speed * dt; m.y += m.lockY * SPRINTER_DASH.speed * dt;
        if (!m.dashHit && Math.hypot(p.x - m.x, p.y - m.y) <= touch + 0.1) {
          m.dashHit = true;
          this.hurtPlayer(def.dmg, m.x, m.y, false);
        }
        if (Math.random() < 0.6) this.particles.push({ x: m.x, y: m.y, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), life: 0.25, max: 0.25, color: def.color, size: 0.1 });
        if (m.t <= 0) { m.state = 'recover'; m.t = SPRINTER_DASH.recover; m.dashCd = SPRINTER_DASH.cooldown; }
        break;
      }
      case 'recover': {
        m.t -= dt;
        if (m.t <= 0) { m.state = 'chase'; m.atkCd = Math.max(m.atkCd, 0.2); }
        break;
      }
    }
    m.x = clamp(m.x, def.radius, MAP_SIZE - def.radius);
    m.y = clamp(m.y, def.radius, MAP_SIZE - def.radius);
  }

  private separate() {
    const ms = this.monsters, p = this.p;
    for (let i = 0; i < ms.length; i++) {
      const a = ms[i];
      for (let j = i + 1; j < ms.length; j++) {
        const b = ms[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const r = a.def.radius + b.def.radius;
        if (Math.abs(dx) > r || Math.abs(dy) > r) continue;
        const d = Math.hypot(dx, dy);
        if (d >= r || d === 0) continue;
        const push = (r - d) / d;
        const wa = b.def.radius / r, wb = a.def.radius / r; // bigger monsters get pushed less
        a.x -= dx * push * wa; a.y -= dy * push * wa;
        b.x += dx * push * wb; b.y += dy * push * wb;
      }
      if (a.state === 'dash') continue;
      const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy), r = a.def.radius + PR;
      if (d < r && d > 0) { a.x += (dx / d) * (r - d); a.y += (dy / d) * (r - d); }
    }
  }

  private updateBullets(dt: number) {
    const out: Bullet[] = [];
    for (const b of this.bullets) {
      const sx = b.vx * dt, sy = b.vy * dt;
      b.x += sx; b.y += sy; b.dist += Math.hypot(sx, sy);
      let alive = b.dist < b.maxDist && b.x > 0 && b.y > 0 && b.x < MAP_SIZE && b.y < MAP_SIZE;
      if (!alive) { this.burst(b.x, b.y, '#ffd27a', 3); continue; }
      for (const m of this.monsters) {
        if (m.hp <= 0 || b.hit.has(m.id)) continue;
        const r = m.def.radius + 0.12;
        if (Math.abs(m.x - b.x) > r || Math.abs(m.y - b.y) > r) continue;
        if (Math.hypot(m.x - b.x, m.y - b.y) > r) continue;
        b.hit.add(m.id);
        m.hp -= b.dmg; m.flash = 0.1;
        // tiny hit-push except brutes
        if (m.kind !== 'brute' && m.kind !== 'boss' && m.state !== 'dash') { m.x += b.vx * 0.006; m.y += b.vy * 0.006; }
        audio.sfx('hit', 0.04);
        this.addText(m.x, m.y - m.def.radius, String(b.dmg), '#fff');
        this.burst(b.x, b.y, m.def.color, 3);
        if (m.hp <= 0) this.kill(m);
        if (b.pierce-- <= 0) { alive = false; break; }
      }
      if (alive) out.push(b);
    }
    this.bullets = out;
    this.monsters = this.monsters.filter((m) => m.hp > 0);
  }

  private updateAcid(dt: number) {
    const p = this.p;
    this.acids = this.acids.filter((a) => {
      a.x += a.vx * dt; a.y += a.vy * dt; a.dist += Math.hypot(a.vx, a.vy) * dt;
      if (Math.random() < 0.4) this.particles.push({ x: a.x, y: a.y, vx: rand(-0.3, 0.3), vy: rand(-0.3, 0.3), life: 0.3, max: 0.3, color: '#9f3', size: 0.06 });
      if (Math.hypot(a.x - p.x, a.y - p.y) < ACID.radius + PR) {
        if (this.hurtPlayer(a.dmg, a.x, a.y, false)) { this.burst(a.x, a.y, '#9f3', 10); return false; }
      }
      if (a.dist > a.maxDist || a.x < 0 || a.y < 0 || a.x > MAP_SIZE || a.y > MAP_SIZE) { this.burst(a.x, a.y, '#9f3', 6); return false; }
      return true;
    });
  }

  private updateFx(dt: number) {
    this.shake = Math.max(0, this.shake - dt);
    this.particles = this.particles.filter((q) => {
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92;
      return q.life > 0;
    });
    this.texts = this.texts.filter((t) => { t.life -= dt; t.y -= dt * 0.8; return t.life > 0; });
  }

  private hurtPlayer(dmg: number, fromX: number, fromY: number, knockback: boolean): boolean {
    const p = this.p;
    if (p.dashT > 0 || p.iframes > 0 || this.state !== 'running') return false;
    p.hp -= dmg;
    p.iframes = PLAYER_BASE.iframes;
    this.shake = 0.25;
    this.addText(p.x, p.y - 0.6, '-' + dmg, '#ff5a5a');
    this.burst(p.x, p.y, '#ff5a5a', 8);
    audio.sfx('hurt', 0.1);
    if (knockback) {
      let kx = p.x - fromX, ky = p.y - fromY;
      const l = Math.hypot(kx, ky) || 1; kx /= l; ky /= l;
      const v = BRUTE_KNOCKBACK.dist / BRUTE_KNOCKBACK.time;
      p.kbT = BRUTE_KNOCKBACK.time; p.kbVx = kx * v; p.kbVy = ky * v;
      this.shake = 0.4;
    }
    return true;
  }

  private kill(m: Monster) {
    this.kills++;
    this.exp += m.expValue;
    this.levelExp += m.expValue;
    this.addText(m.x, m.y - 0.3, '+' + m.expValue + ' EXP', '#7dffb0');
    for (let i = 0; i < 14; i++) this.burst(m.x, m.y, m.def.color, 1);
    audio.sfx('kill', 0.05);
    if (m.kind === 'boss') {
      this.boss = null;
      this.nextBossAt = this.elapsed + BOSS.every;
      for (let i = 0; i < 80; i++) this.burst(m.x, m.y, i % 2 ? m.def.color : '#ffd27a', 1);
      const heal = Math.ceil(this.p.maxHp * BOSS.healOnKill);
      this.p.hp = Math.min(this.p.maxHp, this.p.hp + heal);
      this.addText(this.p.x, this.p.y - 1, `+${heal} HP`, '#5fe08f');
      this.banner = { text: 'BOSS DEFEATED', sub: `+${m.expValue} EXP · ฟื้น ${heal} HP`, color: '#ffd27a', life: 3 };
      this.shake = 0.5;
      audio.sfx('bossdown');
      audio.music('battle');
    }
    while (this.levelExp >= expToNext(this.level)) {
      this.levelExp -= expToNext(this.level);
      this.level++;
      this.pendingLevels++;
    }
  }

  private openLevelUp() {
    this.choices = rollUpgrades(this.taken, 3);
    if (!this.choices.length) { this.pendingLevels = 0; return; }
    this.state = 'levelup';
    this.input.clearPressed();
    audio.sfx('levelup');
    this.cb.onLevelUp(this.choices, this.level - this.pendingLevels + 1);
  }

  private burst(x: number, y: number, color: string, n = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(1, 5);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.2, 0.5), max: 0.5, color, size: rand(0.05, 0.12) });
    }
  }

  private addText(x: number, y: number, text: string, color: string) {
    this.texts.push({ x: x + rand(-0.15, 0.15), y, text, color, life: 0.8 });
  }

  // ---------------------------------------------------------------- render
  private render() {
    const { ctx, p, dpr, w, h } = this;
    const S = TILE * this.zoom;
    const sh = this.shake > 0 ? this.shake * 0.25 : 0;
    const camX = p.x + rand(-sh, sh), camY = p.y + rand(-sh, sh);
    const toSX = (x: number) => (x - camX) * S + w / 2;
    const toSY = (y: number) => (y - camY) * S + h / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#030407';
    ctx.fillRect(0, 0, w, h);

    // world space: 1 unit = 1 tile
    ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * (w / 2 - camX * S), dpr * (h / 2 - camY * S));
    const V = p.vision + 2;
    const x0 = Math.floor(p.x - V), x1 = Math.ceil(p.x + V), y0 = Math.floor(p.y - V), y1 = Math.ceil(p.y + V);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const r = hash(tx, ty);
        if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) {
          ctx.fillStyle = r < 0.5 ? '#2a2630' : '#24212a';
          ctx.fillRect(tx, ty, 1.01, 1.01);
          ctx.fillStyle = '#3a3542';
          ctx.fillRect(tx + 0.05, ty + 0.05, 0.9, 0.4);
          ctx.fillRect(tx + (ty % 2 ? 0.5 : 0.05), ty + 0.55, 0.42, 0.4);
          continue;
        }
        const g = 34 + Math.floor(r * 10);
        ctx.fillStyle = `rgb(${g - 8},${g + 6},${g - 12})`;
        ctx.fillRect(tx, ty, 1.01, 1.01);
        if (r > 0.86) { ctx.fillStyle = 'rgba(90,110,60,0.35)'; ctx.fillRect(tx + r * 0.5, ty + 0.3, 0.12, 0.25); ctx.fillRect(tx + r * 0.5 + 0.18, ty + 0.4, 0.1, 0.2); }
        else if (r < 0.06) { ctx.fillStyle = 'rgba(20,20,20,0.5)'; ctx.beginPath(); ctx.arc(tx + 0.5, ty + 0.5, 0.15, 0, 7); ctx.fill(); }
      }
    }
    // start marker
    ctx.strokeStyle = 'rgba(120,170,255,0.25)'; ctx.lineWidth = 0.08;
    ctx.beginPath(); ctx.arc(START.x + 0.5, START.y + 0.5, 1.5, 0, Math.PI * 2); ctx.stroke();

    const visible = (x: number, y: number) => Math.hypot(x - p.x, y - p.y) < p.vision + 1;

    // acid
    for (const a of this.acids) {
      if (!visible(a.x, a.y)) continue;
      ctx.fillStyle = '#7fe02a'; ctx.beginPath(); ctx.arc(a.x, a.y, ACID.radius, 0, 7); ctx.fill();
      ctx.fillStyle = '#d9ff8a'; ctx.beginPath(); ctx.arc(a.x - 0.05, a.y - 0.05, ACID.radius * 0.4, 0, 7); ctx.fill();
    }

    // monsters
    for (const m of this.monsters) if (Math.hypot(m.x - p.x, m.y - p.y) < p.vision + 1 + m.def.radius) this.drawMonster(m);

    // bullets
    ctx.lineCap = 'round';
    for (const b of this.bullets) {
      const l = Math.hypot(b.vx, b.vy);
      ctx.strokeStyle = '#ffe28a'; ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.moveTo(b.x - (b.vx / l) * 0.35, b.y - (b.vy / l) * 0.35); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    // player
    this.drawPlayer();

    // particles
    for (const q of this.particles) {
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;

    // fog of war
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const psx = toSX(p.x), psy = toSY(p.y), R = p.vision * S;
    const fog = ctx.createRadialGradient(psx, psy, R * 0.55, psx, psy, R);
    fog.addColorStop(0, 'rgba(3,4,7,0)');
    fog.addColorStop(0.6, 'rgba(3,4,7,0.55)');
    fog.addColorStop(1, 'rgba(3,4,7,1)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, w, h);

    // low hp vignette
    if (p.hp / p.maxHp <= 0.3 && this.state !== 'over') {
      const pulse = 0.35 + 0.15 * Math.sin(performance.now() / 150);
      const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
      vg.addColorStop(0, 'rgba(180,0,0,0)'); vg.addColorStop(1, `rgba(180,0,0,${pulse})`);
      ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    }

    // floating texts
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(13 * Math.max(0.8, this.zoom))}px system-ui, sans-serif`;
    for (const t of this.texts) {
      if (!visible(t.x, t.y)) continue;
      ctx.globalAlpha = Math.min(1, t.life * 2);
      ctx.fillStyle = '#000'; ctx.fillText(t.text, toSX(t.x) + 1, toSY(t.y) + 1);
      ctx.fillStyle = t.color; ctx.fillText(t.text, toSX(t.x), toSY(t.y));
    }
    ctx.globalAlpha = 1;

    this.drawHud();
    if (this.banner) {
      const b = this.banner, a = Math.min(1, b.life * 2, (3 - b.life) * 4);
      ctx.globalAlpha = Math.max(0, a);
      ctx.textAlign = 'center';
      ctx.font = `900 ${Math.round(Math.min(56, w / 14))}px "Black Ops One", system-ui, sans-serif`;
      ctx.fillStyle = '#000'; ctx.fillText(b.text, w / 2 + 3, h * 0.3 + 3);
      ctx.fillStyle = b.color; ctx.fillText(b.text, w / 2, h * 0.3);
      ctx.font = '600 18px system-ui, sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText(b.sub, w / 2, h * 0.3 + 44);
      ctx.globalAlpha = 1;
    }

    // crosshair
    if (this.state === 'running') {
      const cx = this.input.mouseX, cy = this.input.mouseY;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.moveTo(cx - 13, cy); ctx.lineTo(cx - 4, cy); ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 13, cy);
      ctx.moveTo(cx, cy - 13); ctx.lineTo(cx, cy - 4); ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 13);
      ctx.stroke();
    }
  }

  private drawPlayer() {
    const { ctx, p } = this;
    if (this.state === 'over') return;
    const blink = p.iframes > 0 && Math.floor(performance.now() / 60) % 2 === 0;
    // dash cooldown ring
    if (p.dashCd > 0) {
      ctx.strokeStyle = 'rgba(120,200,255,0.5)'; ctx.lineWidth = 0.06;
      ctx.beginPath(); ctx.arc(p.x, p.y, PR + 0.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.dashCd / p.dashCooldown)); ctx.stroke();
    }
    ctx.globalAlpha = blink ? 0.35 : 1;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 0.28, PR, PR * 0.45, 0, 0, 7); ctx.fill();
    // gun
    ctx.strokeStyle = '#cfd8e6'; ctx.lineWidth = 0.16; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(p.x + p.aimX * 0.15, p.y + p.aimY * 0.15); ctx.lineTo(p.x + p.aimX * 0.62, p.y + p.aimY * 0.62); ctx.stroke();
    // body
    ctx.fillStyle = p.dashT > 0 ? '#bfe8ff' : '#3d8fe0';
    ctx.beginPath(); ctx.arc(p.x, p.y, PR, 0, 7); ctx.fill();
    ctx.strokeStyle = '#0d2a4a'; ctx.lineWidth = 0.06; ctx.stroke();
    ctx.fillStyle = '#9fd0ff'; ctx.beginPath(); ctx.arc(p.x + p.aimX * 0.13, p.y + p.aimY * 0.13, PR * 0.45, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawBoss(m: Monster) {
    const { ctx } = this;
    const def = m.def, r = def.radius;
    const pulse = 1 + Math.sin(m.wobble * 2) * 0.04;
    if (m.state === 'slam') {
      const k = 1 - m.t / BOSS.slamWindup;
      ctx.fillStyle = `rgba(255,40,40,${0.12 + 0.25 * k})`;
      ctx.beginPath(); ctx.arc(m.x, m.y, BOSS.slamRange, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,80,80,0.9)'; ctx.lineWidth = 0.08;
      ctx.beginPath(); ctx.arc(m.x, m.y, BOSS.slamRange * k, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(m.x, m.y, BOSS.slamRange, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.8, r * 1.1, r * 0.5, 0, 0, 7); ctx.fill();
    // spikes
    ctx.fillStyle = m.flash > 0 ? '#fff' : '#3d0f1a';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + m.wobble * 0.2;
      ctx.beginPath();
      ctx.moveTo(m.x + Math.cos(a - 0.2) * r * 0.9, m.y + Math.sin(a - 0.2) * r * 0.9);
      ctx.lineTo(m.x + Math.cos(a) * r * 1.35 * pulse, m.y + Math.sin(a) * r * 1.35 * pulse);
      ctx.lineTo(m.x + Math.cos(a + 0.2) * r * 0.9, m.y + Math.sin(a + 0.2) * r * 0.9);
      ctx.fill();
    }
    const g = ctx.createRadialGradient(m.x, m.y, r * 0.2, m.x, m.y, r * pulse);
    g.addColorStop(0, m.flash > 0 ? '#fff' : '#b8344d'); g.addColorStop(1, m.flash > 0 ? '#fcc' : def.color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m.x, m.y, r * pulse, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.07; ctx.stroke();
    if (m.state === 'nova') {
      const k = 1 - m.t / BOSS.novaWindup;
      ctx.fillStyle = `rgba(160,255,60,${0.3 + 0.5 * k})`;
      ctx.beginPath(); ctx.arc(m.x, m.y, r * 0.35 + r * 0.4 * k, 0, 7); ctx.fill();
    }
    // cluster of eyes facing the player
    const px = -m.faceY, py = m.faceX;
    const eyes: [number, number, number][] = [[0.55, -0.35, 0.13], [0.55, 0.35, 0.13], [0.3, 0, 0.17], [0.7, 0, 0.09], [0.15, -0.55, 0.08], [0.15, 0.55, 0.08]];
    const angry = m.state !== 'chase';
    for (const [f, s, er] of eyes) {
      const ex = m.x + m.faceX * r * f + px * r * s, ey = m.y + m.faceY * r * f + py * r * s;
      ctx.fillStyle = '#1a0006'; ctx.beginPath(); ctx.arc(ex, ey, r * er * 1.3, 0, 7); ctx.fill();
      ctx.fillStyle = angry ? '#ff2a2a' : '#ffcf4a'; ctx.beginPath(); ctx.arc(ex, ey, r * er, 0, 7); ctx.fill();
    }
  }

  private drawMonster(m: Monster) {
    if (m.kind === 'boss') return this.drawBoss(m);
    const { ctx } = this;
    const def = m.def, r = def.radius;
    const bob = Math.sin(m.wobble) * 0.03;
    const x = m.x, y = m.y + bob;

    // telegraphs
    if (m.state === 'windup' && m.kind !== 'spitter') {
      const k = 1 - m.t / def.windup;
      const a = Math.atan2(m.lockY, m.lockX);
      ctx.fillStyle = `rgba(255,40,40,${0.15 + 0.35 * k})`;
      ctx.beginPath(); ctx.moveTo(m.x, m.y);
      ctx.arc(m.x, m.y, r + def.attackRange * k + 0.05, a - 1.1, a + 1.1); ctx.closePath(); ctx.fill();
    }
    if (m.state === 'telegraph') {
      const k = 1 - m.t / SPRINTER_DASH.telegraph;
      const len = SPRINTER_DASH.speed * SPRINTER_DASH.duration;
      ctx.strokeStyle = `rgba(255,220,60,${0.25 + 0.55 * k})`; ctx.lineWidth = r * 2 * (0.4 + 0.6 * k);
      ctx.setLineDash([0.25, 0.18]);
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x + m.lockX * len, m.y + m.lockY * len); ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + r * 0.8, r, r * 0.45, 0, 0, 7); ctx.fill();

    const shakeX = m.state === 'telegraph' ? rand(-0.04, 0.04) : 0;
    const bx = x + shakeX;
    let color = def.color;
    if (m.flash > 0) color = '#ffffff';
    else if (m.state === 'recover') color = '#8c7a3a';

    // kind-specific extras (behind body)
    if (m.kind === 'spitter') {
      ctx.fillStyle = '#5e9e2a'; ctx.beginPath(); ctx.arc(bx - m.faceX * r * 0.6, y - m.faceY * r * 0.6, r * 0.75, 0, 7); ctx.fill();
    }
    if (m.kind === 'zombie' || m.kind === 'brute') {
      // arms reaching forward
      const px = -m.faceY, py = m.faceX;
      ctx.strokeStyle = m.flash > 0 ? '#fff' : shade(def.color, -25); ctx.lineWidth = r * 0.32; ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(bx + px * r * 0.6 * s, y + py * r * 0.6 * s);
        ctx.lineTo(bx + px * r * 0.55 * s + m.faceX * r * 1.15, y + py * r * 0.55 * s + m.faceY * r * 1.15);
        ctx.stroke();
      }
    }
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(bx, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.05; ctx.stroke();
    if (m.kind === 'brute') {
      ctx.fillStyle = '#d9cfc0';
      const px = -m.faceY, py = m.faceX;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(bx + px * r * 0.5 * s + m.faceX * r * 0.5, y + py * r * 0.5 * s + m.faceY * r * 0.5);
        ctx.lineTo(bx + px * r * 0.95 * s + m.faceX * r * 0.2, y + py * r * 0.95 * s + m.faceY * r * 0.2);
        ctx.lineTo(bx + px * r * 0.65 * s + m.faceX * r * 0.95, y + py * r * 0.65 * s + m.faceY * r * 0.95);
        ctx.fill();
      }
    }
    if (m.kind === 'spitter' && m.state === 'windup') {
      const k = 1 - m.t / def.windup;
      ctx.fillStyle = `rgba(180,255,60,${0.4 + 0.5 * k})`;
      ctx.beginPath(); ctx.arc(bx + m.faceX * r * 0.7, y + m.faceY * r * 0.7, r * 0.25 + r * 0.3 * k, 0, 7); ctx.fill();
    }
    // eyes
    const px = -m.faceY, py = m.faceX;
    const eyeColor = m.state === 'telegraph' || m.state === 'windup' ? '#ff3030' : '#ffeb8a';
    ctx.fillStyle = eyeColor;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(bx + m.faceX * r * 0.5 + px * r * 0.32 * s, y + m.faceY * r * 0.5 + py * r * 0.32 * s, r * 0.14, 0, 7);
      ctx.fill();
    }
    if (m.state === 'telegraph') {
      ctx.fillStyle = '#ffdc3c'; ctx.font = 'bold 0.7px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('!', bx, y - r - 0.25);
    }
    // hp bar
    if (m.hp < m.maxHp) {
      const bw = Math.max(0.7, r * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(m.x - bw / 2, m.y - r - 0.22, bw, 0.1);
      ctx.fillStyle = '#ff4d4d'; ctx.fillRect(m.x - bw / 2, m.y - r - 0.22, bw * Math.max(0, m.hp / m.maxHp), 0.1);
    }
  }

  private drawHud() {
    const { ctx, p, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textBaseline = 'middle';

    // HP
    const pad = 16, bw = Math.min(260, w * 0.35);
    panel(ctx, pad - 8, pad - 8, bw + 16, 64);
    bar(ctx, pad, pad, bw, 18, p.hp / p.maxHp, '#e5484d', '#3a1214');
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`HP ${Math.max(0, Math.ceil(p.hp))} / ${p.maxHp}`, pad + 6, pad + 9);
    const need = expToNext(this.level);
    bar(ctx, pad, pad + 26, bw, 14, this.levelExp / need, '#3fd17a', '#0f2a1a');
    ctx.fillText(`Lv ${this.level}  ·  ${this.levelExp} / ${need} EXP`, pad + 6, pad + 33);

    // time & score
    ctx.textAlign = 'center';
    const t = Math.floor(this.elapsed);
    panel(ctx, w / 2 - 90, pad - 8, 180, 56);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, w / 2, pad + 8);
    ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = '#ffd27a';
    ctx.fillText(`SCORE ${computeScore(this.exp, this.elapsed).toLocaleString()}`, w / 2, pad + 32);

    // minimap
    const mm = Math.min(140, w * 0.2), mx = w - mm - pad, my = pad;
    panel(ctx, mx - 6, my - 6, mm + 12, mm + 12);
    ctx.fillStyle = '#101418'; ctx.fillRect(mx, my, mm, mm);
    const k = mm / MAP_SIZE;
    ctx.fillStyle = 'rgba(120,170,255,0.6)'; ctx.fillRect(mx + START.x * k - 2, my + START.y * k - 2, 4, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(mx + p.x * k, my + p.y * k, p.vision * k, 0, 7); ctx.stroke();
    ctx.fillStyle = '#4aa3ff'; ctx.beginPath(); ctx.arc(mx + p.x * k, my + p.y * k, 3, 0, 7); ctx.fill();
    if (this.boss) {
      const bl = Math.sin(performance.now() / 120) > 0;
      ctx.fillStyle = bl ? '#ff3344' : '#aa1122';
      ctx.beginPath(); ctx.arc(mx + this.boss.x * k, my + this.boss.y * k, 4, 0, 7); ctx.fill();
      // boss health bar
      const bw2 = Math.min(420, w * 0.5), bx2 = w / 2 - bw2 / 2, by2 = pad + 58;
      panel(ctx, bx2 - 8, by2 - 6, bw2 + 16, 36);
      ctx.fillStyle = '#ff6b7a'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`ABOMINATION #${this.bossCount}`, w / 2, by2 + 4);
      bar(ctx, bx2, by2 + 12, bw2, 12, this.boss.hp / this.boss.maxHp, '#c4223b', '#2a0a10');
    } else if (this.nextBossAt - this.elapsed < 10 && this.state === 'running') {
      ctx.fillStyle = '#ff6b7a'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`☠ BOSS ใน ${Math.ceil(this.nextBossAt - this.elapsed)}`, w / 2, pad + 66);
    }

    // bottom-left: dash + info
    const by = h - pad - 52;
    panel(ctx, pad - 8, by - 8, 250, 60);
    const ready = p.dashCd <= 0;
    ctx.fillStyle = ready ? '#2a6fb0' : '#1b2633'; ctx.fillRect(pad, by, 44, 44);
    if (!ready) { ctx.fillStyle = '#2a6fb0'; const f = 1 - p.dashCd / p.dashCooldown; ctx.fillRect(pad, by + 44 * (1 - f), 44, 44 * f); }
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('SHIFT', pad + 22, by + 15);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(ready ? 'DASH' : p.dashCd.toFixed(1), pad + 22, by + 31);
    ctx.textAlign = 'left'; ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#ddd';
    const threat = Math.floor(this.difficulty() * 2) + 1;
    ctx.fillText(`☠ Kills ${this.kills}`, pad + 56, by + 12);
    ctx.fillStyle = threat >= 6 ? '#ff6b6b' : threat >= 3 ? '#ffc46b' : '#9fe0a0';
    ctx.fillText(`⚠ Threat Lv ${threat}`, pad + 56, by + 32);
  }
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(8,10,16,0.65)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, f: number, fg: string, bg: string) {
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fg; ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}
