// Game orchestration: main loop, spawning, bullets, level-ups, camera, fog and HUD.
// Player / monster / boss / card logic lives in their own modules.
import { drawSoul, drawWisp, drawWraithGlow } from './wraith';
import { drawPyreAir, drawPyreGround } from './pyre';
import { drawMirthAir, drawMirthGround, mirthBullet, mirthStatus } from './mirth';
import { auraelStatus, drawAuraelAir, drawAuraelGlow, drawAuraelGround, startFall } from './aurael';
import { audio } from '../audio';
import { drawNmAir, drawNmGround, drawNmRim, nmStatus } from './nightmare';
import { forceEclipse, startSupernova, twinWarded } from './twins';
import { FxState, createFx, drawAirFx, drawBossBar, drawGroundFx, drawLightFx, drawScreenFx, fxFlash, fxRing, fxV, tint, updateFx } from './bossfx';
import { markCardPicked, markEventSeen, markSeen, markSeenKey } from './seen';
import { drawBoss, drawSummon, gaugeNeed, onBossKilled, startBossSummon, updateBoss, updateSummon } from './boss';
import { Card, dotFrac, rollCards } from './card';
import { DRAKE, EVENTS, PERKS } from './config';
import { EventHost, MapEvents, PickKind, shrineChoices } from './events';
import { ClassKit, SKILL_LABEL, SkillHost } from './skills';
import { DEV_HOTKEYS, DevOptions, stageFor } from './dev';
import {
  MONSTER_EXP, AURAEL, BOSS, CASUAL, CHALLENGE, challengeScore, CLASSES, ClassId, classStats, RUSH_ROSTER, BOSS_RUSH, CHAPTERS, DIFFICULTY, PYRE, STATUS, DROPS, DropKind, GameMode, LEVELUP_GRACE, NIGHTMARE, PLAYER_SKILL, REAPER, TWINS, WARDEN, WRAITH, MAP_SIZE, MONSTERS, MonsterKind, PLAYER_BASE, SPAWN, SPAWN_RING, START, TILE, computeScore, expToNext, rushScore,
} from './config';
import { Input } from './input';
import { getAutoAim, getDevice } from './device';
import { Monster, createMonster, drawMonster, pickKind, separate, shieldBlocks, silence, updateMonster } from './monster';
import { Bullet, Player, createPlayer, critChance, damagePlayer, drawPlayer, shotDmg, updatePlayer } from './player';
import { Acid, Banner, Flame, FloatText, Particle, Point, Summon, clamp, rand } from './world';

export interface GameStats {
  /** Run ended from the pause menu instead of by dying. */
  surrendered?: boolean;
  /** Boss Rush: every boss beaten. */
  cleared?: boolean;
  exp: number;
  kills: number;
  level: number;
  seconds: number;
  score: number;
  /** Stage reached (1 = never beat a boss). */
  stage: number;
  mode: GameMode;
}

export interface GameCallbacks {
  /**
   * A pick screen. `canReroll`: the one free reroll of this level-up hasn't been used yet.
   * `kind`: a level-up, a bonus card from a Supply Drop / the Golden Wisp, or the Shrine's blessings (can be skipped).
   */
  onLevelUp(choices: Card[], level: number, player: Player, canReroll: boolean, kind: PickKind): void;
  onPause(paused: boolean): void;
  onGameOver(stats: GameStats): void;
}

type GameState = 'running' | 'levelup' | 'paused' | 'over';

const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

export class Game implements EventHost, SkillHost {
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private raf = 0;
  private last = 0;
  private destroyed = false;
  private w = 0; private h = 0; private dpr = 1;
  private zoom = 1;
  /** Touch controls (mobile): analog stick, Dash / Skill buttons, auto-aim and auto-fire. */
  mobile = false;
  /** Mobile: aim + fire by themselves (a setting; never against the Mirthmaker, whose games need real aim). */
  autoAim = false;
  /** Mobile auto-aim: what it's shooting at. */
  private aimTarget: Monster | null = null;

  state: GameState = 'running';
  // --- World (shared with player/monster/boss modules)
  p: Player = createPlayer();
  monsters: Monster[] = [];
  acids: Acid[] = [];
  flames: Flame[] = [];
  /** Items on the ground. */
  private drops: { x: number; y: number; kind: DropKind; t: number }[] = [];
  particles: Particle[] = [];
  stage = 1;
  gauge = 0;
  readonly nightmare: boolean;
  /** Casual: the player takes a fraction of all damage. */
  readonly casual: boolean;
  readonly rush: boolean;
  readonly challenge: boolean;
  /** Boss Rush: seconds until the next boss (or until the win screen after the last one). */
  private rushBreak = 0;
  boss: Monster | null = null;
  summon: Summon | null = null;
  shake = 0;
  banner: Banner | null = null;
  fx: FxState = createFx();
  /** Boss HP shown by the lagging 'recent damage' part of each boss bar. */
  private bossTrail = new WeakMap<Monster, number>();

  private bullets: Bullet[] = [];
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
  private choices: Card[] = [];
  /** This level-up's reroll was used. */
  private rerolled = false;
  /** What the open pick screen is for, and bonus card picks waiting their turn. */
  private pickKind: PickKind = 'level';
  private bonusQueue: ('supply' | 'wisp')[] = [];
  // --- map events (Supply Drop, Shrine, Blackout / Blood Moon / Golden Wisp)
  readonly events = new MapEvents(this);
  /** Class skills (E) and passives that act on the world. */
  readonly kit = new ClassKit(this);
  /** A boss was being summoned / fought last frame (to clear the map once when one comes). */
  private wasBossPhase = false;
  /** Chapter cleared (its last boss is down): time left before the run ends. */
  private chapterEnd = 0;
  private chapterDone = false;
  // --- card effects in the world
  private flares: { x0: number; y0: number; x: number; y: number; t: number }[] = [];
  private fires: { x: number; y: number; t: number; cd: number }[] = [];
  private ice: { x: number; y: number; t: number }[] = [];
  private decoy: { x: number; y: number; t: number } | null = null;
  private booms: { x: number; y: number; r: number; dmg: number; ice: boolean }[] = [];
  private bladeCd = new Map<number, number>();
  private decoyGuard = false;
  private wasDashing = false;
  private fogCv: HTMLCanvasElement | null = null;
  /** Seconds left of the post-level-up freeze (monsters/projectiles don't act). */
  private freeze = 0;
  // --- developer mode
  private god = false;
  private devDmgTaken = 0;
  private bossFightT = 0;
  private seenBosses = new WeakSet<Monster>();

  constructor(private canvas: HTMLCanvasElement, private cb: GameCallbacks, readonly mode: GameMode = 'normal', readonly dev: DevOptions | null = null, cls: ClassId = 'gunner') {
    this.p = createPlayer(cls);
    this.nightmare = mode === 'nightmare' || mode === 'bossrush_nm';
    this.casual = mode === 'casual';
    this.challenge = mode === 'challenge';
    this.rush = mode === 'bossrush' || mode === 'bossrush_nm' || this.challenge; // Boss Rush Nightmare: Boss Rush under Nightmare rules; Challenge: Boss Rush in pairs
    this.ctx = canvas.getContext('2d')!;
    this.input = new Input(canvas);
    this.setMobile(getDevice() === 'mobile');
    window.addEventListener('resize', this.resize);
    window.visualViewport?.addEventListener('resize', this.resize);
    document.addEventListener('fullscreenchange', this.resize);
    window.addEventListener('blur', this.onBlur);
    this.resize();
    this.zoom = this.targetZoom();
    if (dev) this.applyDev(dev);
    else if (this.rush) { this.rushBuild(); startBossSummon(this); }
    else for (let i = 0; i < 6; i++) this.spawn('zombie');
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    this.destroyed = true;
    this.monsters.forEach(silence);
    cancelAnimationFrame(this.raf);
    this.input.destroy();
    window.removeEventListener('resize', this.resize);
    window.visualViewport?.removeEventListener('resize', this.resize);
    document.removeEventListener('fullscreenchange', this.resize);
    window.removeEventListener('blur', this.onBlur);
  }

  /** The chapter's last boss is down: the field goes quiet, then the run ends as a clear. */
  private clearChapter() {
    const C = CHAPTERS[0];
    this.chapterDone = true; this.chapterEnd = 5;
    this.banner = { text: `CHAPTER ${C.id} CLEAR`, sub: C.name.toUpperCase(), color: '#ffd27a', life: 4.8 };
    for (const o of this.monsters) if (!o.def.boss && o.hp > 0) { o.hp = 0; silence(o); this.burst(o.x, o.y, '#ffd27a', 6); }
    this.drops.length = 0;
  }

  get stats(): GameStats {
    const cleared = this.challenge ? this.stage > CHALLENGE.pairs.length : this.rush ? this.stage > RUSH_ROSTER.length : this.chapterDone;
    const score = this.challenge ? challengeScore(this.kills, this.elapsed, cleared) : this.rush ? rushScore(this.stage - 1, this.elapsed, cleared) : computeScore(this.exp, this.elapsed);
    return { exp: this.exp, kills: this.kills, level: this.level, seconds: Math.floor(this.elapsed), score, stage: this.stage, mode: this.mode, ...(cleared ? { cleared } : {}) };
  }

  /** Boss Rush: set the build for the boss of the current stage; HP carries over with a partial heal. */
  private rushBuild() {
    const p = this.p, before = p.maxHp, first = this.stage === 1;
    const presets = this.challenge ? CHALLENGE.presets : BOSS_RUSH.presets;
    Object.assign(p, classStats(p.cls, presets[Math.min(this.stage, presets.length) - 1]));
    if (first) { p.hp = p.maxHp; return; }
    const gain = Math.max(0, p.maxHp - before) + p.maxHp * (this.challenge ? CHALLENGE.heal : BOSS_RUSH.heal);
    const hp0 = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + gain);
    this.addText(p.x, p.y - 1.1, `+${Math.ceil(p.hp - hp0)} HP · POWER UP`, '#7dffb0');
    for (let i = 0; i < 16; i++) this.burst(p.x, p.y, '#7dffb0', 1);
  }

  /** The bosses that get an HP bar: the current one, or in Challenge both of the pair (Luna shares Sol's bar). */
  private barBosses(): Monster[] {
    if (!this.boss) return [];
    if (!this.challenge) return [this.boss];
    return this.monsters.filter((m) => m.def.boss && m.hp > 0 && m.kind !== 'luna');
  }

  /** Ends the run now (pause menu "give up"): reported like a death, so the score is still saved. */
  surrender() {
    if (this.state === 'over') return;
    this.state = 'over';
    this.monsters.forEach(silence);
    this.cb.onGameOver({ ...this.stats, surrendered: true });
  }

  setPaused(paused: boolean) {
    if (paused && this.state === 'running') { this.state = 'paused'; this.input.releaseTouches(); this.cb.onPause(true); }
    else if (!paused && this.state === 'paused') { this.state = 'running'; this.input.clearPressed(); this.input.releaseTouches(); this.last = performance.now(); this.cb.onPause(false); }
  }

  chooseUpgrade(index: number) {
    if (this.state !== 'levelup') return;
    const c = this.choices[index];
    if (!c) return;
    c.apply(this.p, (n) => { this.p.hp = Math.min(this.p.maxHp, this.p.hp + n); });
    if (this.pickKind === 'shrine') {
      this.noteEvent(c.id); // a blessing taken
      this.events.consumeShrine();
      audio.sfx('levelup');
    } else {
      this.taken[c.id] = (this.taken[c.id] ?? 0) + (c.rarity === 'rare' ? 2 : 1);
      if (!this.dev) markCardPicked(c.id);
      this.addText(this.p.x, this.p.y - 0.8, c.name, c.rarity === 'legendary' ? '#ffd23c' : c.rarity === 'rare' ? '#bfe6ff' : '#9ef');
    }
    if (this.pickKind === 'level') this.pendingLevels--;
    this.nextPick();
  }

  /** Shrine: walk away without a blessing (it stays until the next boss). */
  skipShrine() {
    if (this.state !== 'levelup' || this.pickKind !== 'shrine') return;
    this.events.skipShrine();
    this.nextPick();
  }

  /** Opens the next waiting pick screen (level-ups first), or resumes the game. */
  private nextPick() {
    if (this.pendingLevels > 0) this.openLevelUp();
    else if (this.bonusQueue.length) this.openBonus(this.bonusQueue.shift()!);
    else {
      this.state = 'running';
      this.freeze = LEVELUP_GRACE; // give the player a moment before monsters act again
      this.input.clearPressed();
      this.input.releaseTouches(); // a thumb still down from before the cards can't leave the stick stuck
      this.last = performance.now();
    }
  }

  // ---------------------------------------------------------------- map events (EventHost)
  bonusPick(kind: 'supply' | 'wisp') { this.bonusQueue.push(kind); }
  castSkill() { this.kit.cast(); }
  expNeed() { return expToNext(this.level); }
  noteEvent(id: string) { if (!this.dev) markEventSeen(id); }

  private openBonus(kind: 'supply' | 'wisp') {
    this.choices = rollCards(this.p, this.taken, 3, { nightmare: this.nightmare, stage: this.stage });
    if (!this.choices.length) { this.nextPick(); return; }
    this.pickKind = kind;
    this.state = 'levelup';
    this.input.clearPressed();
    this.input.releaseTouches();
    this.cb.onLevelUp(this.choices, this.level, this.p, false, kind);
  }

  openShrine() {
    this.choices = shrineChoices(this.p, this.nightmare, (what) => this.addText(this.p.x, this.p.y - 0.8, what, '#7fffe9'));
    if (!this.choices.length) { this.events.skipShrine(); return; }
    this.pickKind = 'shrine';
    this.state = 'levelup';
    this.input.clearPressed();
    this.input.releaseTouches();
    audio.sfx('levelup');
    this.cb.onLevelUp(this.choices, this.level, this.p, false, 'shrine');
  }

  /** A boss is coming: wipe the map of everything that isn't part of the fight. */
  private clearForBoss() {
    this.events.clear();
    this.kit.clear();
    this.drops = [];
    this.fires = []; this.ice = []; this.flares = []; this.booms = []; this.flames = [];
    this.decoy = null;
    this.particles = this.particles.filter((q) => q.life < 0.3);
    this.texts = [];
    this.fx.decals.length = 0;
  }

  // ---------------------------------------------------------------- developer mode
  private applyDev(d: DevOptions) {
    Object.assign(this.p, classStats(this.p.cls, d.stats)); // dev stats are Gunner numbers, scaled to the class
    this.p.hp = this.p.maxHp;
    this.god = d.god;
    if (this.challenge) { // dev Challenge: straight into the chosen pair
      this.stage = Math.max(1, Math.min(CHALLENGE.pairs.length, d.challenge ?? 1));
      startBossSummon(this);
    } else if (d.boss) {
      this.stage = stageFor(d.boss, d.loop);
      startBossSummon(this);
    } else {
      this.stage = Math.max(1, Math.floor(d.stage));
      for (let i = 0; i < 6; i++) this.spawn('zombie');
    }
  }

  private devKeys() {
    const k = (c: string) => this.input.consume(c);
    if (k('KeyG')) { this.god = !this.god; this.addText(this.p.x, this.p.y - 1, this.god ? 'GOD ON' : 'GOD OFF', '#ffd27a'); }
    if (k('KeyH')) this.p.hp = this.p.maxHp;
    if (k('KeyB') && !this.boss && !this.summon) startBossSummon(this);
    if (k('KeyK') && this.boss) { const b = this.boss; b.hp = 0; this.kill(b); this.monsters = this.monsters.filter((m) => m.hp > 0); }
    if (k('KeyL')) { this.levelExp = 0; this.level++; this.pendingLevels++; }
    if (k('KeyX') && this.boss) forceEclipse(this, this.boss);
    if (!this.boss && !this.summon && !this.rush) {
      if (k('KeyN')) this.events.devSupply();
      if (k('KeyM')) this.events.devEvent();
      if (k('KeyJ')) this.events.spawnShrine(1.2);
    }
  }

  // ---------------------------------------------------------------- World API
  /** World API: lowest vision cap set this frame (Lantern Wraith). */
  lightCap = Infinity;
  /** Vision actually shown, eased toward min(vision, lightCap). */
  light = PLAYER_BASE.vision;

  cursePlayer(t: number) {
    if (this.state !== 'running') return;
    const p = this.p;
    if (p.curseT <= 0) { this.addText(p.x, p.y - 1, 'CURSED', '#c58bff'); for (let i = 0; i < 10; i++) this.burst(p.x, p.y, '#9a6bff', 1); }
    p.curseT = Math.max(p.curseT, t);
  }

  /** Damage the player actually takes (Casual cuts it down). */
  private dmgTaken(dmg: number) {
    if (this.p.cls === 'vanguard') dmg = Math.max(0.1, Math.round(dmg * (1 - CLASSES.vanguard.armor) * 10) / 10); // Iron Skin
    return this.casual ? Math.max(0.1, Math.round(dmg * CASUAL.dmgTaken * 10) / 10) : dmg;
  }

  burnPlayer(dmg: number) {
    if (this.state !== 'running') return;
    dmg = this.dmgTaken(dmg);
    const p = this.p;
    if (p.dashT > 0 || p.shieldT > 0) return;
    const before = p.hp;
    p.hp -= dmg;
    if (this.dev) this.devDmgTaken += before - p.hp;
    if (this.god) p.hp = p.maxHp;
    this.addText(p.x + rand(-0.3, 0.3), p.y - 0.6, '-' + dmg, '#ff9a3c');
    for (let i = 0; i < 4; i++) this.particles.push({ x: p.x + rand(-0.25, 0.25), y: p.y + rand(-0.2, 0.2), vx: rand(-0.4, 0.4), vy: rand(-2.2, -1), life: 0.4, max: 0.4, color: i % 2 ? '#ff7a2a' : '#ffd23c', size: 0.1 });
  }

  ignitePlayer(dmg: number) {
    if (this.state !== 'running' || this.decoyGuard) return;
    const p = this.p;
    if (p.dashT > 0 || p.shieldT > 0) return;
    if (p.igniteT <= 0) { p.igniteCd = DRAKE.ignite.every; p.igniteDmg = 0; this.addText(p.x, p.y - 1, 'IGNITED', '#ff8a3c'); }
    p.igniteT = DRAKE.ignite.time;
    p.igniteDmg = Math.max(p.igniteDmg, dmg);
  }

  /** Ember Drake fire on the ground (fades) and the Ignite it gives. */
  private updateFlames(dt: number) {
    const p = this.p, I = DRAKE.ignite;
    for (const f of this.flames) {
      f.t -= dt;
      if (Math.hypot(p.x - f.x, p.y - f.y) < DRAKE.fireR + PLAYER_BASE.radius * 0.4) this.ignitePlayer(f.dmg);
      if (Math.random() < 0.12) fxV(this.fx, 'glow', f.x + rand(-0.35, 0.35), f.y + rand(-0.3, 0.3), { vz: rand(0.8, 1.6), life: 0.45, size: rand(0.2, 0.32), drag: 3 });
    }
    this.flames = this.flames.filter((f) => f.t > 0);
    if (p.igniteT > 0) {
      p.igniteT -= dt; p.igniteCd -= dt;
      if (p.igniteCd <= 0) {
        p.igniteCd += I.every;
        const before = p.hp, d = Math.max(0.1, Math.round(this.dmgTaken(p.igniteDmg) * 10) / 10);
        p.hp -= d;
        if (this.dev) this.devDmgTaken += before - p.hp;
        if (this.god) p.hp = p.maxHp;
        this.addText(p.x + rand(-0.3, 0.3), p.y - 0.6, '-' + d, '#ff8a3c');
      }
      if (p.igniteT <= 0) p.igniteDmg = 0;
    }
  }

  crushPlayer(dmg: number) {
    if (this.state !== 'running') return;
    dmg = this.dmgTaken(dmg);
    const p = this.p, before = p.hp;
    p.hp = Math.max(Math.min(1, p.hp), p.hp - dmg); // can't kill outright
    if (this.dev) this.devDmgTaken += before - p.hp;
    if (this.god) p.hp = p.maxHp;
    p.iframes = PLAYER_BASE.iframes;
    this.shake = Math.max(this.shake, 1);
    this.addText(p.x, p.y - 0.6, '-' + dmg, '#ff2a2a');
    this.burst(p.x, p.y, '#ff5a5a', 20);
    audio.sfx('hurt');
  }

  hurtPlayer(dmg: number, fromX: number, fromY: number, knockback: boolean): boolean {
    if (this.state !== 'running' || this.freeze > 0 || this.decoyGuard) return false;
    const before = this.p.hp;
    const hit = damagePlayer(this, this.dmgTaken(dmg), fromX, fromY, knockback);
    if (hit) this.events.onHurt();
    if (hit && this.dev) this.devDmgTaken += before - this.p.hp;
    if (hit && this.p.thorns) this.thorns();
    if (this.god) this.p.hp = this.p.maxHp; // damage still shows and is counted, but you never die
    return hit;
  }

  /** Picks a spot on the ring just outside the player's vision. */
  ringPoint(radius: number): Point | null {
    for (let tries = 0; tries < 20; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(SPAWN_RING.min, SPAWN_RING.max) + (this.p.vision - PLAYER_BASE.vision);
      const x = this.p.x + Math.cos(a) * r, y = this.p.y + Math.sin(a) * r;
      if (x < radius || y < radius || x > MAP_SIZE - radius || y > MAP_SIZE - radius) continue;
      return { x, y };
    }
    return null;
  }

  spawn(kind: MonsterKind, at?: Point): Monster | null {
    const pt = at ?? this.ringPoint(MONSTERS[kind].radius);
    if (!pt) return null;
    const m = createMonster(this.nextId++, kind, pt.x, pt.y);
    if (this.nightmare) { // tougher everything except speed (boss HP/EXP are set again in updateSummon)
      const k = m.def.boss ? NIGHTMARE.bossMult : NIGHTMARE.monsterMult;
      m.maxHp = m.hp = Math.round(m.hp * k);
      m.dmg = Math.max(1, Math.round(m.dmg * k));
      m.expValue = Math.round(m.expValue * k);
    }
    this.monsters.push(m);
    return m;
  }

  burst(x: number, y: number, color: string, n = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(1, 5);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.2, 0.5), max: 0.5, color, size: rand(0.05, 0.12) });
    }
  }

  addText(x: number, y: number, text: string, color: string) {
    this.texts.push({ x: x + rand(-0.15, 0.15), y, text, color, life: 0.8 });
  }

  // ---------------------------------------------------------------- loop
  private onBlur = () => this.setPaused(true);

  private resize = () => {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    // the canvas's own size: on phones that's the visible area (the browser bars come and go)
    this.w = this.canvas.clientWidth || window.innerWidth; this.h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  };

  /** Switches between keyboard + mouse and touch controls (also from Settings mid-run). */
  setMobile(on: boolean) {
    this.mobile = on;
    this.autoAim = getAutoAim();
    this.input.setTouch(on);
    this.aimTarget = null;
  }

  /**
   * Mobile aim, in tiles from the player: the right thumb's drag when there is one, else the nearest monster
   * in range (fires at it); with nothing in range it holds fire.
   */
  private touchAim(): { x: number; y: number } {
    const p = this.p, input = this.input, v = input.aimVec();
    // the right thumb aims and fires (pushed further = further for aimed skills such as the Volley)
    if (v) { this.aimTarget = null; input.mouseDown = true; const d = 2 + 8 * v.k; return { x: v.x * d, y: v.y * d }; }
    if (!this.autoAim || this.monsters.some((m) => m.kind === 'mirth')) {
      this.aimTarget = null; input.mouseDown = false;
      return { x: p.aimX * Math.max(1, p.aimDist), y: p.aimY * Math.max(1, p.aimDist) };
    }
    const range = Math.min(p.bulletRange, this.light + 2.5);
    const cur = this.aimTarget;
    let best: Monster | null = null, bd = Infinity;
    for (const m of this.monsters) {
      if (m.hp <= 0 || m.hidden || m.veiled || m.kind === 'wisp') continue;
      let d = Math.hypot(m.x - p.x, m.y - p.y) - m.def.radius;
      if (d > range) continue;
      if (m === cur) d -= 1.5; // stick to the current target a little (no flicking between two)
      if (d < bd) { bd = d; best = m; }
    }
    this.aimTarget = best;
    input.mouseDown = !!best;
    return best ? { x: best.x - p.x, y: best.y - p.y } : { x: p.aimX * Math.max(1, p.aimDist), y: p.aimY * Math.max(1, p.aimDist) };
  }

  /** Where the on-screen buttons go (bottom right, thumb-sized for the screen). */
  private layoutTouch() {
    const { w, h } = this, u = clamp(Math.min(w, h) / 9, 40, 62);
    this.input.buttons = [
      { code: 'ShiftLeft', x: w - u * 1.6, y: h - u * 1.75, r: u * 0.95 },
      { code: 'KeyE', x: w - u * 3.5, y: h - u * 1.25, r: u * 0.72 },
      { code: 'Escape', x: w - 16 - Math.min(140, w * 0.2) / 2, y: 16 + Math.min(140, w * 0.2) + u * 0.7, r: u * 0.55 }, // under the minimap
    ];
  }

  /** Mobile: the stick, the buttons (with cooldowns) and the auto-aim reticle. */
  private drawTouch(toSX: (x: number) => number, toSY: (y: number) => number) {
    const { ctx, p, input } = this, R = Input.STICK_R, now = performance.now();
    ctx.save();
    // auto-aim reticle
    const t = this.aimTarget;
    if (t && t.hp > 0 && this.state === 'running') {
      const x = toSX(t.x), y = toSY(t.y), r = t.def.radius * TILE * this.zoom + 8;
      ctx.strokeStyle = 'rgba(255,90,90,0.85)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = now / 600 + (i * Math.PI) / 2; ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.arc(x, y, r, a, a + 0.6); }
      ctx.stroke();
    }
    // analog stick (a faint one where it usually sits when not touched)
    const s = input.stick;
    const ox = s ? s.ox : 40 + R * 1.3, oy = s ? s.oy : this.h - 50 - R * 1.3;
    let kx = 0, ky = 0;
    if (s) { kx = s.x - s.ox; ky = s.y - s.oy; const l = Math.hypot(kx, ky); if (l > R) { kx *= R / l; ky *= R / l; } }
    ctx.globalAlpha = s ? 0.9 : 0.35;
    ctx.fillStyle = 'rgba(20,24,32,0.45)'; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, R, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(220,230,255,0.55)';
    ctx.beginPath(); ctx.arc(ox + kx, oy + ky, R * 0.42, 0, 7); ctx.fill();
    // right thumb: the aim stick (a faint one, left of the buttons, when not touched and auto-aim is off)
    const a = input.aimDrag, manual = !this.autoAim || this.monsters.some((m) => m.kind === 'mirth');
    if (a || manual) {
      const u = clamp(Math.min(this.w, this.h) / 9, 40, 62);
      const ax = a ? a.ox : this.w - u * 4.4 - R, ay = a ? a.oy : this.h - 50 - R * 1.3 - u * 0.6;
      let qx = 0, qy = 0;
      if (a) { qx = a.x - a.ox; qy = a.y - a.oy; const l = Math.hypot(qx, qy); if (l > R) { qx *= R / l; qy *= R / l; } }
      ctx.globalAlpha = a ? 0.9 : 0.3;
      ctx.fillStyle = 'rgba(40,14,18,0.45)'; ctx.strokeStyle = 'rgba(255,130,130,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ax, ay, R, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,150,150,0.6)';
      ctx.beginPath(); ctx.arc(ax + qx, ay + qy, R * 0.42, 0, 7); ctx.fill();
      if (!a) { ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('AIM', ax, ay); }
    }
    ctx.globalAlpha = 1;
    // buttons
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const b of input.buttons) {
      const held = input.held.has(b.code);
      let fill = 'rgba(20,24,32,0.55)', f = 1, label = '', sub = '', locked = false, glow = '';
      if (b.code === 'ShiftLeft') {
        const ready = p.dashCd <= 0; f = ready ? 1 : 1 - p.dashCd / p.dashCdMax;
        fill = ready ? 'rgba(42,111,176,0.75)' : 'rgba(27,38,51,0.7)'; label = 'DASH'; sub = ready ? (p.dashStock > 1 ? `×${p.dashStock}` : '') : p.dashCd.toFixed(1);
        locked = p.curseT > 0 || p.rootT > 0;
      } else if (b.code === 'KeyE') {
        const ready = p.skillCd <= 0; f = ready ? 1 : 1 - p.skillCd / p.skillMax;
        fill = ready ? 'rgba(19,112,122,0.75)' : 'rgba(20,38,42,0.7)'; label = SKILL_LABEL[CLASSES[p.cls].skill.id]; sub = ready ? '' : Math.ceil(p.skillCd).toString();
        locked = p.curseT > 0; if (ready) glow = `rgba(140,245,255,${0.5 + 0.5 * Math.sin(now / 200)})`;
      } else { label = 'II'; }
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (held ? 0.92 : 1), 0, 7); ctx.fill();
      if (f < 1) { // cooldown sweep
        ctx.strokeStyle = 'rgba(140,200,255,0.8)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r - 3, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = glow || 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (held ? 0.92 : 1), 0, 7); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(b.r * (b.code === 'Escape' ? 0.6 : 0.36))}px system-ui, sans-serif`;
      ctx.fillText(label, b.x, b.y - (sub ? b.r * 0.18 : 0));
      if (sub) { ctx.font = `bold ${Math.round(b.r * 0.3)}px system-ui, sans-serif`; ctx.fillText(sub, b.x, b.y + b.r * 0.28); }
      if (locked) { ctx.fillStyle = 'rgba(60,20,90,0.75)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); ctx.fillStyle = '#e8d8ff'; ctx.font = `bold ${Math.round(b.r * 0.6)}px system-ui, sans-serif`; ctx.fillText('☠', b.x, b.y); }
    }
    ctx.restore();
  }

  private targetZoom() {
    return clamp(Math.min(this.w, this.h) / 2 / ((this.p.vision + 1.5) * TILE), 0.45, 1.6);
  }

  private loop = (now: number) => {
    if (this.destroyed) return;
    // schedule first so one bad frame can never stop the loop
    this.raf = requestAnimationFrame(this.loop);
    // the first rAF timestamp can be slightly older than performance.now() from the constructor → never go negative
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    if (this.state === 'levelup' && this.pickKind === 'shrine' && this.input.consume('Escape')) this.skipShrine();
    if (this.input.consume('Escape') || this.input.consume('KeyP')) {
      if (this.state === 'running') this.setPaused(true);
      else if (this.state === 'paused') this.setPaused(false);
    }
    if (this.state === 'levelup') {
      for (let i = 0; i < this.choices.length; i++) if (this.input.consume('Digit' + (i + 1)) || this.input.consume('Numpad' + (i + 1))) { this.chooseUpgrade(i); break; }
      if (this.state === 'levelup' && this.input.consume('KeyR')) this.reroll();
    }
    if (this.dev && this.state === 'running') this.devKeys();
    if (this.state === 'running') this.update(dt);
    else this.updateFx(dt * 0.2);
    this.zoom += (this.targetZoom() - this.zoom) * Math.min(1, dt * 3);
    this.render();
  };

  private difficulty() {
    const dist = Math.hypot(this.p.x - START.x, this.p.y - START.y);
    return this.elapsed / DIFFICULTY.timeDiv + dist / DIFFICULTY.distDiv + (this.stage - 1) * DIFFICULTY.perStage;
  }

  // ---------------------------------------------------------------- update
  private update(dt: number) {
    const p = this.p;
    this.elapsed += dt;

    const S = TILE * this.zoom;
    const aim = this.mobile ? this.touchAim() : { x: (this.input.mouseX - this.w / 2) / S, y: (this.input.mouseY - this.h / 2) / S };
    updatePlayer(this, this.input, aim.x, aim.y, dt, this.bullets);

    const frozen = this.freeze > 0;
    if (frozen) this.freeze -= dt;

    if (!frozen) {
      // spawning (none during a boss fight)
      const d = this.difficulty();
      const bossPhase = !!(this.boss || this.summon) || this.chapterDone;
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && !bossPhase && !this.rush) {
        const S = this.stage >= SPAWN.lateFrom ? SPAWN.late : SPAWN; // slower growth from stage 4 on
        const BM = EVENTS.map.bloodmoon, blood = this.events.bloodMoon();
        this.spawnTimer = S.interval(d) / (blood ? BM.spawn : 1);
        const maxAlive = Math.round(S.maxAlive(d) * (blood ? BM.alive : 1));
        const batch = S.batch(d);
        for (let i = 0; i < batch && this.monsters.length < maxAlive; i++) this.spawn(pickKind(this.elapsed, d, this.stage, this.monsters));
      }
      if (!bossPhase && !this.rush && this.gauge >= gaugeNeed(this.stage)) startBossSummon(this);
      if (this.chapterDone && (this.chapterEnd -= dt) <= 0) { this.state = 'over'; this.monsters.forEach(silence); this.cb.onGameOver(this.stats); return; }
      if (this.rush && this.rushBreak > 0 && (this.rushBreak -= dt) <= 0) {
        if (this.stage > (this.challenge ? CHALLENGE.pairs.length : RUSH_ROSTER.length)) { this.state = 'over'; this.monsters.forEach(silence); this.cb.onGameOver(this.stats); return; }
        this.rushBuild();
        startBossSummon(this);
      }
      updateSummon(this, dt);
      const nowBoss = !!(this.boss || this.summon);
      if (nowBoss && !this.wasBossPhase) this.clearForBoss();
      this.wasBossPhase = nowBoss;

      this.lightCap = Infinity;
      // Afterimage: regular monsters chase the decoy instead (and can't hurt you while doing it)
      const dec = this.decoy && this.decoy.t > 0 ? this.decoy : null;
      const bloodMoon = this.events.bloodMoon();
      for (const m of this.monsters) {
        const x0 = m.x, y0 = m.y;
        if (m.def.boss) updateBoss(this, m, dt);
        else if (dec) {
          const px = p.x, py = p.y;
          p.x = dec.x; p.y = dec.y; this.decoyGuard = true;
          updateMonster(this, m, dt);
          this.decoyGuard = false; p.x = px; p.y = py;
        } else updateMonster(this, m, dt);
        // Frost: scale this frame's movement down (not teleports)
        if (m.slowT > 0) {
          const mx = m.x - x0, my = m.y - y0;
          if (mx * mx + my * my < 1) { m.x = x0 + mx * (1 - m.slow); m.y = y0 + my * (1 - m.slow); }
        }
        if (bloodMoon && !m.def.boss) { // Blood Moon: monsters move faster
          const mx = m.x - x0, my = m.y - y0;
          if (mx * mx + my * my < 1) { m.x = x0 + mx * EVENTS.map.bloodmoon.speed; m.y = y0 + my * EVENTS.map.bloodmoon.speed; }
        }
      }
      separate(this);
      this.updateStatus(dt);
      this.updatePerks(dt);
      this.kit.update(dt);
      this.events.update(dt);
      const lightTarget = Math.min(this.p.vision + (this.p.familiar ? PERKS.familiar.light : 0) + (this.p.sightT > 0 ? EVENTS.supply.sight : 0), this.lightCap);
      this.light += (lightTarget - this.light) * Math.min(1, dt * (lightTarget < this.light ? 4 : 2));
      // bestiary: a monster counts as met once it is on screen
      for (const m of this.monsters) {
        if (!m.hidden && (m.def.boss || Math.hypot(m.x - this.p.x, m.y - this.p.y) < this.p.vision)) markSeen(m.kind);
        if (this.nightmare && m.def.boss && !m.hidden) markSeenKey('nm:' + m.kind); // Game Info's Nightmare page
      }
      this.updateAcid(dt);
      this.updateFlames(dt);
    }
    this.updateBullets(dt);
    this.updateDrops(dt);
    updateFx(this.fx, dt);
    for (const b of this.barBosses()) { const t = this.bossTrail.get(b) ?? b.hp; this.bossTrail.set(b, Math.max(b.hp, t - Math.max(b.maxHp * 0.25, t - b.hp) * dt * 1.5)); }
    this.updateFx(dt);
    if (this.dev) {
      for (const b of this.barBosses()) if (!this.seenBosses.has(b)) {
        // a new boss just arrived: apply the HP multiplier and restart the fight timer
        this.seenBosses.add(b);
        if (b.kind !== 'mirth') b.maxHp = b.hp = Math.max(1, Math.round(b.maxHp * this.dev.bossHpMult)); // its HP is its 4 games
        this.bossFightT = 0; this.devDmgTaken = 0;
      }
      if (this.boss) this.bossFightT += dt;
    }

    // recycle monsters left far behind
    this.monsters = this.monsters.filter((m) => {
      const keep = m.def.boss || Math.hypot(m.x - p.x, m.y - p.y) < 32;
      if (!keep) silence(m);
      return keep;
    });
    if (this.banner && (this.banner.life -= dt) <= 0) this.banner = null;

    if (p.hp <= 0 && p.secondWind && p.windStage !== this.stage) { // Second Wind: once per stage
      p.windStage = this.stage;
      p.hp = Math.max(1, Math.ceil(p.maxHp * PERKS.secondWind));
      p.iframes = 2;
      this.banner = { text: 'SECOND WIND', sub: '', color: '#ffd23c', life: 2 };
      fxFlash(this.fx, '#fff3c0', 0.5);
      fxRing(this.fx, p.x, p.y, 6, '#ffd23c', 0.6, 0.3);
      for (let i = 0; i < 40; i++) this.burst(p.x, p.y, i % 2 ? '#ffd23c' : '#ffffff', 1);
      for (const m of this.monsters) if (!m.def.boss) { const d = Math.hypot(m.x - p.x, m.y - p.y) || 1; if (d < 4) { m.x += (m.x - p.x) / d * (4 - d); m.y += (m.y - p.y) / d * (4 - d); } }
      audio.sfx('levelup');
    }
    if (p.hp <= 0) {
      p.hp = 0;
      this.state = 'over';
      for (let i = 0; i < 40; i++) this.burst(p.x, p.y, '#4aa3ff');
      this.cb.onGameOver(this.stats);
    } else if (this.pendingLevels > 0) {
      this.openLevelUp();
    } else if (this.bonusQueue.length && this.state === 'running') {
      this.openBonus(this.bonusQueue.shift()!);
    }
  }

  private updateBullets(dt: number) {
    const out: Bullet[] = [];
    for (const b of this.bullets) {
      const sx = b.vx * dt, sy = b.vy * dt;
      if (b.rail && !b.wake) { b.wake = { x0: b.x, y0: b.y, x1: b.x, y1: b.y, t: PLAYER_SKILL.wake }; this.railWakes.push(b.wake); }
      if (this.p.homing && !b.rail && !b.lance && !b.aux) this.steer(b, dt);
      b.x += sx; b.y += sy; b.dist += Math.hypot(sx, sy);
      if (b.scorch) { // Scorched Rail: fire patches along the path
        b.sd = (b.sd ?? 0) - Math.hypot(sx, sy);
        if (b.sd <= 0) { b.sd += PERKS.scorch.every; this.fires.push({ x: b.x, y: b.y, t: PERKS.scorch.life, cd: 0.2 }); }
      }
      if (b.wake) { b.wake.x1 = b.x; b.wake.y1 = b.y; b.wake.t = PLAYER_SKILL.wake; } // stays lit while the shot flies
      let alive = b.dist < b.maxDist && b.x > 0 && b.y > 0 && b.x < MAP_SIZE && b.y < MAP_SIZE;
      if (!alive) { this.burst(b.x, b.y, '#ffd27a', 3); continue; }
      // Mirthmaker: nothing hurts it, but its games use your shots (hats, passing the bomb, paper clowns)
      if (!b.aux && this.boss?.kind === 'mirth' && mirthBullet(this, this.boss, b.x - sx, b.y - sy, b.x, b.y)) continue;
      // Aegis Husk shields break ordinary bullets (Rail Cannon shots punch through)
      if (!b.rail && !b.lance) {
        const wall = this.monsters.find((m) => m.kind === 'aegis' && m.hp > 0 && shieldBlocks(m, b.x - sx, b.y - sy, b.x, b.y));
        if (wall) {
          for (let i = 0; i < 5; i++) this.burst(b.x, b.y, i % 2 ? '#bfe6ff' : '#ffffff', 1);
          audio.sfx('block', 0.05);
          continue;
        }
      }
      for (const m of this.monsters) {
        if (m.hp <= 0 || m.hidden || m.kind === 'mirth' || b.hit.has(m.id)) continue;
        const r = m.def.radius + (b.size ?? 0.12);
        if (Math.abs(m.x - b.x) > r || Math.abs(m.y - b.y) > r) continue;
        if (Math.hypot(m.x - b.x, m.y - b.y) > r) continue;
        b.hit.add(m.id);
        // Twin Ward: the shielded twin shrugs it off (a Rail shot carries on through)
        if (twinWarded(m)) {
          for (let i = 0; i < 5; i++) this.burst(b.x, b.y, i % 2 ? '#8ff4ff' : '#ffffff', 1);
          m.flash = 0.05;
          audio.sfx('block', 0.05);
          if (b.rail || b.lance) continue;
          alive = false; break;
        }
        // twins share one HP pool (on Sol); a stunned pair after a broken eclipse takes extra damage
        const owner = m.link ?? m;
        let dmg = owner.vuln > 0 ? Math.round(b.dmg * TWINS.eclipse.vulnMult * 10) / 10 : b.dmg;
        if (m.markT > 0) dmg = Math.round(dmg * PERKS.mark.mult * 10) / 10; // Hunter's Mark
        if (this.p.cls === 'ranger' && !b.aux && !b.shard) { // Hunter's Eye: the further the shot flew, the harder it hits
          const E = CLASSES.ranger.eye;
          dmg = Math.round(dmg * (1 + E.bonus * clamp((b.dist - E.near) / (E.far - E.near), 0, 1)) * 10) / 10;
        }
        const crit = Math.random() < critChance(this.p);
        if (crit) dmg = Math.round(dmg * STATUS.crit.mult * 10) / 10;
        // shields soak hits instead of HP: the Reaper's Veil and the Eclipse core
        const shielded = owner.veiled || owner.state === 'core' || owner.state === 'nova';
        if (owner.state === 'nova') dmg = 0; // Supernova: the twins take nothing
        else if (owner.veiled) owner.veilLeft -= dmg;
        else if (owner.state === 'core') owner.coreLeft -= 1; // the eclipse core counts hits, not damage
        else owner.hp -= dmg;
        m.flash = 0.1;
        // tiny hit-push except heavy monsters
        if (m.kind !== 'brute' && !m.def.boss && m.state !== 'dash') { m.x += b.vx * 0.006; m.y += b.vy * 0.006; }
        audio.sfx('hit', 0.04);
        this.addText(m.x, m.y - m.def.radius, crit ? `${dmg}!` : String(dmg), crit ? '#ffe14a' : shielded ? '#6ff0e0' : owner.vuln > 0 ? '#ffd27a' : '#fff');
        this.burst(b.x, b.y, m.def.boss ? '#ffe6b0' : m.def.color, 3); // bosses spark (their dark body colours read as glitches)
        if (crit) for (let i = 0; i < 6; i++) this.burst(b.x, b.y, '#ffe14a', 1);
        if (b.rail) { // Rail Cannon punching through: a shock ring and sparks flung along the shot
          fxRing(this.fx, m.x, m.y, m.def.radius + 1.4, '#8ff4ff', 0.3, 0.16);
          const l = Math.hypot(b.vx, b.vy);
          for (let i = 0; i < 12; i++) {
            const a = Math.atan2(b.vy, b.vx) + rand(-0.9, 0.9), v = rand(3, 9);
            this.particles.push({ x: m.x - (b.vx / l) * 0.2, y: m.y - (b.vy / l) * 0.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.3, max: 0.3, color: i % 2 ? '#ffffff' : '#8ff4ff', size: 0.14 });
          }
        }
        if (!shielded) this.onHit(m, dmg);
        // Storm of Blades: a crit shatters into shards
        if (crit && this.p.storm && !b.rail && !b.lance && !b.shard && !b.aux) {
          const St = PERKS.storm;
          for (let i = 0; i < St.shards; i++) {
            const a = Math.random() * Math.PI * 2;
            this.bullets.push({ x: m.x, y: m.y, vx: Math.cos(a) * 14, vy: Math.sin(a) * 14, dist: 0, maxDist: St.range, dmg: Math.max(0.1, Math.round(dmg * St.mult * 10) / 10), pierce: 0, hit: new Set([m.id]), shard: true, aux: '#ffe14a' });
          }
        }
        if (owner.hp <= 0) this.kill(owner);
        if (b.pierce-- <= 0) {
          // Ricochet: bounce on to the nearest enemy it hasn't hit yet
          const next = (b.bounce ?? 0) > 0 ? this.nearest(m.x, m.y, PERKS.ricochet.range, (o) => !b.hit.has(o.id)) : null;
          if (next) {
            const d = Math.hypot(next.x - m.x, next.y - m.y) || 1, sp = Math.hypot(b.vx, b.vy);
            b.x = m.x; b.y = m.y; b.vx = (next.x - m.x) / d * sp; b.vy = (next.y - m.y) / d * sp;
            b.bounce!--; b.pierce = 0; b.dist = 0; b.maxDist = PERKS.ricochet.range + 1;
            b.dmg = Math.max(0.1, Math.round(b.dmg * PERKS.ricochet.mult * 10) / 10);
            this.burst(m.x, m.y, '#ffe28a', 3);
            break;
          }
          alive = false; break;
        }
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
      if (Math.random() < 0.4) this.particles.push({ x: a.x, y: a.y, vx: rand(-0.3, 0.3), vy: rand(-0.3, 0.3), life: 0.3, max: 0.3, color: a.color, size: 0.06 });
      if (this.boss && Math.random() < 0.45) fxV(this.fx, 'glow', a.x, a.y, { vx: a.vx * 0.15, vy: a.vy * 0.15, life: 0.25, size: a.radius * 1.7, grow: -a.radius * 4, drag: 3, pal: tint(a.color) }); // boss shots leave a glowing wake
      if (Math.hypot(a.x - p.x, a.y - p.y) < a.radius + PLAYER_BASE.radius) {
        if (this.hurtPlayer(a.dmg, a.x, a.y, false)) { if (a.curse) this.cursePlayer(WRAITH.curse.time); this.burst(a.x, a.y, a.color, 10); return false; }
      }
      if (a.dist > a.maxDist || a.x < 0 || a.y < 0 || a.x > MAP_SIZE || a.y > MAP_SIZE) { this.burst(a.x, a.y, a.color, 6); return false; }
      return true;
    });
  }

  private updateDrops(dt: number) {
    const p = this.p;
    this.drops = this.drops.filter((d) => {
      d.t -= dt;
      if (Math.hypot(d.x - p.x, d.y - p.y) <= DROPS.pickup) {
        if (d.kind === 'heal') {
          const before = p.hp;
          p.hp = Math.min(p.maxHp, p.hp + DROPS.heal);
          this.addText(p.x, p.y - 0.8, `+${Math.ceil(p.hp - before)} HP`, '#7dffb0');
        } else if (d.kind === 'shield') {
          p.shieldT = DROPS.shield;
          this.addText(p.x, p.y - 0.8, `SHIELD ${DROPS.shield}s`, '#8ff4ff');
        } else {
          p.hasteT = DROPS.haste.time;
          this.addText(p.x, p.y - 0.8, `SPEED +${Math.round((DROPS.haste.mult - 1) * 100)}%`, '#ffd23c');
        }
        this.burst(d.x, d.y, DROP_STYLE[d.kind].color, 12);
        audio.sfx('pickup');
        return false;
      }
      return d.t > 0;
    });
  }

  // ---------------------------------------------------------------- on-hit effects (cards)
  /** Lightning arcs being drawn (world space). */
  private arcs: { x1: number; y1: number; x2: number; y2: number; t: number }[] = [];
  /** Rail Cannon wakes being drawn (they outlive the shot and fade). */
  private railWakes: NonNullable<Bullet['wake']>[] = [];

  /** A bullet hit `m` for `dmg` (not a shield): Poison, Burn, Frost and Chain Lightning. */
  private onHit(m: Monster, dmg: number) {
    const p = this.p, S = STATUS;
    if (p.poison > 0) {
      if (m.poisonT <= 0) m.poisonCd = S.tick;
      m.poisonT = S.time; m.poisonStacks = Math.min(S.poisonStacks, m.poisonStacks + 1);
    }
    if (p.burn > 0 && m.kind !== 'pyre') { // the Pyre Tyrant is immune to Burn
      if (m.burnT <= 0) m.burnCd = S.tick;
      m.burnT = S.time;
    }
    if (p.frost > 0) {
      m.slowT = S.frost.time;
      m.slow = (S.frost.base + S.frost.per * (p.frost - 1)) * (m.def.boss ? S.frost.bossMult : 1);
    }
    if (p.chain > 0 && Math.random() < S.chain.base + S.chain.per * (p.chain - 1) + (p.shatter ? PERKS.shatter.chance : 0)) this.chainLightning(m, dmg);
  }

  private chainLightning(from: Monster, dmg: number) {
    const C = STATUS.chain, src = from.link ?? from;
    const near = this.monsters
      .filter((o) => o.hp > 0 && !o.hidden && o.kind !== 'mirth' && !twinWarded(o) && (o.link ?? o) !== src && Math.hypot(o.x - from.x, o.y - from.y) <= C.range + o.def.radius)
      .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))
      .slice(0, C.targets);
    if (!near.length) return;
    const d = Math.max(0.1, Math.round(dmg * C.mult * 10) / 10);
    let px = from.x, py = from.y;
    for (const o of near) {
      const owner = o.link ?? o;
      if (owner.hp <= 0) continue;
      this.arcs.push({ x1: px, y1: py, x2: o.x, y2: o.y, t: 0.2 });
      px = o.x; py = o.y;
      // Shatter Storm: lightning on a frozen enemy shatters it
      if (this.p.shatter && o.slowT > 0) this.booms.push({ x: o.x, y: o.y, r: PERKS.shatter.r, dmg: this.p.dmg * PERKS.shatter.mult, ice: true });
      o.flash = 0.1;
      if (owner.veiled) owner.veilLeft -= d;
      else if (owner.state !== 'core' && owner.state !== 'nova') owner.hp -= d;
      this.addText(o.x, o.y - o.def.radius, String(d), '#8fe8ff');
      if (owner.hp <= 0) this.kill(owner);
    }
    audio.sfx('rail', 0.12);
  }

  /** Poison / Burn ticks and the little particles that show each effect. */
  private updateStatus(dt: number) {
    const p = this.p, S = STATUS;
    const tick = (m: Monster, frac: number, color: string) => {
      const owner = m.link ?? m;
      if (owner.hp <= 0 || owner.veiled || owner.state === 'core' || owner.state === 'nova' || m.hidden || twinWarded(m)) return; // shields block it
      const d = Math.max(0.1, Math.round(p.dmg * frac * 10) / 10);
      owner.hp -= d;
      this.addText(m.x + rand(-0.3, 0.3), m.y - m.def.radius - 0.2, String(d), color);
      if (owner.hp <= 0) this.kill(owner);
    };
    for (const m of this.monsters) {
      if (m.hp <= 0) continue;
      if (m.slowT > 0) {
        m.slowT -= dt;
        if (Math.random() < 0.15) this.particles.push({ x: m.x + rand(-0.4, 0.4), y: m.y + rand(-0.4, 0.4), vx: 0, vy: 0.4, life: 0.5, max: 0.5, color: '#bfeaff', size: 0.08 });
      }
      if (m.poisonT > 0) {
        m.poisonT -= dt; m.poisonCd -= dt;
        if (m.poisonCd <= 0) { m.poisonCd += S.tick * (p.plague ? PERKS.plague.tickMult : 1); tick(m, dotFrac(p.poison) * m.poisonStacks, '#8dff5a'); }
        if (m.poisonT <= 0) m.poisonStacks = 0;
        if (Math.random() < 0.12 * m.poisonStacks) this.particles.push({ x: m.x + rand(-0.4, 0.4), y: m.y + rand(-0.3, 0.3), vx: rand(-0.2, 0.2), vy: -1, life: 0.6, max: 0.6, color: '#7dff4a', size: 0.09 });
      }
      if (m.burnT > 0) {
        m.burnT -= dt; m.burnCd -= dt;
        if (m.burnCd <= 0) { m.burnCd += S.tick * (p.plague ? PERKS.plague.tickMult : 1); tick(m, dotFrac(p.burn), '#ff9a3c'); }
        if (Math.random() < 0.35) this.particles.push({ x: m.x + rand(-0.4, 0.4), y: m.y + rand(-0.2, 0.3), vx: rand(-0.3, 0.3), vy: rand(-2, -1), life: 0.4, max: 0.4, color: Math.random() < 0.5 ? '#ff7a2a' : '#ffd23c', size: 0.11 });
      }
    }
    this.monsters = this.monsters.filter((m) => m.hp > 0);
  }

  private updateFx(dt: number) {
    this.shake = Math.max(0, this.shake - dt);
    this.arcs = this.arcs.filter((a) => (a.t -= dt) > 0);
    this.railWakes = this.railWakes.filter((r) => (r.t -= dt) > 0);
    this.particles = this.particles.filter((q) => {
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92;
      return q.life > 0;
    });
    this.texts = this.texts.filter((t) => { t.life -= dt; t.y -= dt * 0.8; return t.life > 0; });
  }

  slay(m: Monster) {
    if (m.hp > 0) m.hp = 0;
    this.kill(m);
    this.monsters = this.monsters.filter((o) => o.hp > 0);
  }

  gainExp(n: number, x: number, y: number) {
    this.exp += n;
    if (this.rush) return;
    this.levelExp += n;
    this.addText(x, y, `+${n} EXP`, '#7dffb0');
    while (this.levelExp >= expToNext(this.level)) {
      this.levelExp -= expToNext(this.level);
      this.level++;
      this.pendingLevels++;
    }
  }

  private kill(m: Monster) {
    if (m.kind === 'sol' && startSupernova(this, m)) return; // the twins' death throes come first
    if (m.kind === 'aurael' && startFall(this, m)) return; // the Seraph only pretends to die
    silence(m);
    // a burning monster sets the ones next to it alight
    if (m.burnT > 0 && this.p.burn > 0) {
      for (const o of this.monsters) {
        if (o === m || o.hp <= 0 || o.hidden || o.kind === 'pyre' || o.kind === 'mirth' || Math.hypot(o.x - m.x, o.y - m.y) > STATUS.burnSpread + o.def.radius) continue;
        if (o.burnT <= 0) o.burnCd = STATUS.tick;
        o.burnT = STATUS.time;
      }
      for (let i = 0; i < 14; i++) this.particles.push({ x: m.x, y: m.y, vx: rand(-4, 4), vy: rand(-4, 4), life: 0.4, max: 0.4, color: i % 2 ? '#ff8a3a' : '#ffd23c', size: 0.14 });
    }
    if (m.kind === 'soul') { for (let i = 0; i < 10; i++) this.burst(m.x, m.y, i % 2 ? '#d0b8ff' : '#ffffff', 1); this.addText(m.x, m.y - 0.5, 'FREED', '#d0b8ff'); audio.sfx('kill', 0.05); return; }
    if (m.kind === 'wisp') { for (let i = 0; i < 8; i++) this.burst(m.x, m.y, '#bfe8ff', 1); audio.sfx('kill', 0.05); return; } // no kill / EXP / drop
    if (m.kind === 'gate') { for (let i = 0; i < 24; i++) this.burst(m.x, m.y, i % 2 ? '#ff7a1a' : '#ffe9a0', 1); this.addText(m.x, m.y - 1, 'GATE SEALED', '#ffb347'); audio.sfx('boom'); return; }
    this.onKillPerks(m);
    if (!this.rush || m.def.boss) this.kills++; // Boss Rush counts bosses only (Hellgate drakes don't)
    const xp = m.def.boss ? m.expValue : Math.round(m.expValue * this.p.expMult * this.events.expMult()); // Hunter's Oath, Blackout
    this.exp += xp;
    if (!this.rush) { // no level-ups in Boss Rush; later stages give regular monsters more level EXP (random rounding keeps small kills fair)
      const raw = (m.def.boss ? xp : xp * (1 + MONSTER_EXP.perStage * (this.stage - 1))) * (this.nightmare ? NIGHTMARE.levelExp : 1);
      const lv = Math.floor(raw) + (Math.random() < raw - Math.floor(raw) ? 1 : 0);
      this.levelExp += lv;
      this.addText(m.x, m.y - 0.3, '+' + lv + ' EXP', '#7dffb0');
    }
    for (let i = 0; i < 14; i++) this.burst(m.x, m.y, m.def.color, 1);
    audio.sfx('kill', 0.05);
    if (m.def.boss) { onBossKilled(this, m); if (this.rush) { if (!this.boss) this.rushBreak = this.challenge ? CHALLENGE.break : BOSS_RUSH.break; } else if (m.kind === CHAPTERS[0].bosses[CHAPTERS[0].bosses.length - 1]) this.clearChapter(); else if (!this.boss) { this.events.spawnShrine(); this.spawnTimer = Math.max(0, this.spawnTimer) + EVENTS.shrine.calm; } }
    else if (Math.random() < DROPS.chance * (this.events.bloodMoon() ? EVENTS.map.bloodmoon.drops : 1)) {
      const kinds: DropKind[] = ['heal', 'shield', 'haste'];
      this.drops.push({ x: m.x, y: m.y, kind: kinds[Math.floor(Math.random() * kinds.length)], t: DROPS.life });
    }
    else if (!this.boss && !this.summon) this.gauge = Math.min(gaugeNeed(this.stage), this.gauge + m.def.gauge);
    while (this.levelExp >= expToNext(this.level)) {
      this.levelExp -= expToNext(this.level);
      this.level++;
      this.pendingLevels++;
    }
  }

  private openLevelUp() {
    if (this.chapterDone) { this.pendingLevels = 0; return; } // the chapter is over: no more cards
    this.choices = rollCards(this.p, this.taken, 4, { nightmare: this.nightmare, stage: this.stage });
    if (!this.choices.length) { this.pendingLevels = 0; return; }
    this.state = 'levelup';
    this.pickKind = 'level';
    this.rerolled = false;
    this.input.clearPressed();
    this.input.releaseTouches();
    audio.sfx('levelup');
    this.cb.onLevelUp(this.choices, this.level - this.pendingLevels + 1, this.p, true, 'level');
  }

  /** The one free reroll per level-up: four new cards. */
  reroll() {
    if (this.state !== 'levelup' || this.rerolled || this.pickKind !== 'level') return;
    this.rerolled = true;
    this.choices = rollCards(this.p, this.taken, 4, { nightmare: this.nightmare, stage: this.stage });
    audio.sfx('click');
    this.cb.onLevelUp(this.choices, this.level - this.pendingLevels + 1, this.p, false, 'level');
  }

  // ---------------------------------------------------------------- newer card effects
  /** Nearest live, visible, hittable monster to (x, y) within `range` (Mirthmaker and warded twins excluded). */
  private nearest(x: number, y: number, range: number, ok: (m: Monster) => boolean = () => true): Monster | null {
    let best: Monster | null = null, bd = range;
    for (const m of this.monsters) {
      if (m.hp <= 0 || m.hidden || m.kind === 'mirth' || twinWarded(m) || !ok(m)) continue;
      const d = Math.hypot(m.x - x, m.y - y) - m.def.radius;
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }

  /** Damage from a card effect (blades, explosions, fire, light...): respects shields, Mark, broken-eclipse bonus. */
  zap(m: Monster, dmg: number, color: string): boolean {
    const owner = m.link ?? m;
    if (m.hp <= 0 || owner.hp <= 0 || m.hidden || m.kind === 'mirth' || twinWarded(m) || owner.state === 'core' || owner.state === 'nova') return false;
    let d = dmg * (owner.vuln > 0 ? TWINS.eclipse.vulnMult : 1) * (m.markT > 0 ? PERKS.mark.mult : 1);
    d = Math.max(0.1, Math.round(d * 10) / 10);
    if (owner.veiled) owner.veilLeft -= d; else owner.hp -= d;
    m.flash = 0.1;
    this.addText(m.x, m.y - m.def.radius, String(d), color);
    if (owner.hp <= 0) this.kill(owner);
    return true;
  }

  /** Homing: turn a bullet a little toward the nearest enemy ahead of it. */
  private steer(b: Bullet, dt: number) {
    const sp = Math.hypot(b.vx, b.vy) || 1, ux = b.vx / sp, uy = b.vy / sp;
    const t = this.nearest(b.x, b.y, PERKS.homing.range, (m) => !b.hit.has(m.id) && ((m.x - b.x) * ux + (m.y - b.y) * uy) > 0.3 * Math.hypot(m.x - b.x, m.y - b.y));
    if (!t) return;
    const want = Math.atan2(t.y - b.y, t.x - b.x), cur = Math.atan2(uy, ux);
    const diff = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
    const a = cur + clamp(diff, -PERKS.homing.turn * this.p.homing * dt, PERKS.homing.turn * this.p.homing * dt);
    b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp;
  }

  /** Thorns: spikes all round when you get hit. */
  private thorns() {
    const p = this.p, T = PERKS.thorns, n = T.count + T.per * (p.thorns - 1), off = Math.random();
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2;
      this.bullets.push({ x: p.x, y: p.y, vx: Math.cos(a) * 12, vy: Math.sin(a) * 12, dist: 0, maxDist: T.range, dmg: Math.max(0.1, Math.round(p.dmg * T.mult * 10) / 10), pierce: 1, hit: new Set(), aux: '#ff9ec0' });
    }
    fxRing(this.fx, p.x, p.y, 2.2, '#ff9ec0', 0.3, 0.14);
  }

  /** Something died: Explosive Rounds, Leech, Soul Battery, Plague Fire spread. */
  private onKillPerks(m: Monster) {
    const p = this.p;
    if (p.battery) p.skillCd -= PERKS.battery * p.battery;
    if (m.def.boss) return;
    if (p.explosive) {
      const E = PERKS.explosive;
      this.booms.push({ x: m.x, y: m.y, r: E.r + E.rPer * (p.explosive - 1), dmg: p.dmg * (E.mult + E.multPer * (p.explosive - 1)), ice: false });
    }
    if (p.leech && ++p.leechN >= PERKS.leech.kills[p.leech - 1]) {
      p.leechN = 0;
      if (p.hp < p.maxHp) { p.hp = Math.min(p.maxHp, p.hp + 1); this.addText(p.x, p.y - 0.8, '+1 HP', '#ff9ec0'); }
    }
    if (p.plague && m.poisonT > 0) { // Plague Fire: poison jumps to the ones nearby
      for (const o of this.monsters) {
        if (o === m || o.hp <= 0 || o.hidden || o.kind === 'mirth' || Math.hypot(o.x - m.x, o.y - m.y) > PERKS.plague.spread + o.def.radius) continue;
        if (o.poisonT <= 0) o.poisonCd = STATUS.tick;
        o.poisonT = STATUS.time; o.poisonStacks = Math.max(o.poisonStacks, Math.min(STATUS.poisonStacks, m.poisonStacks));
      }
      for (let i = 0; i < 10; i++) this.particles.push({ x: m.x, y: m.y, vx: rand(-3, 3), vy: rand(-3, 3), life: 0.4, max: 0.4, color: '#7dff4a', size: 0.12 });
    }
  }

  /** Per-frame card effects: Barrier, dash tricks, fire, ice, explosions, flares, light, blades, drone, familiar. */
  private updatePerks(dt: number) {
    const p = this.p, P = PERKS;
    // Barrier recharge
    if (p.barrier) {
      const max = p.bulwark ? P.bulwark.stock : 1;
      if (p.barrierStock < max) {
        p.barrierCd -= dt;
        if (p.barrierCd <= 0) { p.barrierStock++; p.barrierCd = p.barrierStock < max ? P.barrier.recharge[p.barrier - 1] * (p.bulwark ? P.bulwark.recharge : 1) : 0; }
      }
    }
    // dash tricks
    const dashing = p.dashT > 0;
    const dashAt = (x: number, y: number) => {
      if (p.frostTrail) this.ice.push({ x, y, t: P.frostTrail.life });
      if (p.phaseDash) for (const m of this.monsters) {
        if (p.dashHits.has(m.id) || Math.hypot(m.x - x, m.y - y) > m.def.radius + PLAYER_BASE.radius + 0.25) continue;
        if (this.zap(m, p.dmg * P.phase.mult * p.phaseDash, '#8ff4ff')) { p.dashHits.add(m.id); this.burst(m.x, m.y, '#8ff4ff', 6); }
      }
    };
    if (dashing && !this.wasDashing) {
      if (p.afterimage) this.decoy = { x: p.dashX0, y: p.dashY0, t: P.afterimage.life };
      if (p.blink) { // the warp happened in one step: sweep the whole line
        const len = Math.hypot(p.x - p.dashX0, p.y - p.dashY0), n = Math.max(1, Math.ceil(len / 0.4));
        for (let i = 0; i <= n; i++) dashAt(p.dashX0 + (p.x - p.dashX0) * i / n, p.dashY0 + (p.y - p.dashY0) * i / n);
      }
    }
    if (dashing && !p.blink) dashAt(p.x, p.y);
    this.wasDashing = dashing;
    if (this.decoy && (this.decoy.t -= dt) <= 0) this.decoy = null;
    // Frost Trail
    this.ice = this.ice.filter((q) => (q.t -= dt) > 0);
    if (this.ice.length) for (const m of this.monsters) {
      if (this.ice.some((q) => Math.hypot(m.x - q.x, m.y - q.y) < P.frostTrail.r + m.def.radius * 0.5)) {
        const s = P.frostTrail.slow * (m.def.boss ? STATUS.frost.bossMult : 1);
        m.slow = m.slowT > 0 ? Math.max(m.slow, s) : s; m.slowT = Math.max(m.slowT, 0.3);
      }
    }
    // Scorched Rail fire
    for (const f of this.fires) {
      f.t -= dt; f.cd -= dt;
      if (f.cd <= 0) {
        f.cd += P.scorch.tick;
        for (const m of this.monsters) if (Math.hypot(m.x - f.x, m.y - f.y) < P.scorch.r + m.def.radius * 0.6) this.zap(m, p.dmg * P.scorch.mult, '#ff9a3c');
      }
      if (Math.random() < 0.3) this.particles.push({ x: f.x + rand(-0.4, 0.4), y: f.y + rand(-0.3, 0.3), vx: rand(-0.3, 0.3), vy: rand(-2, -1), life: 0.4, max: 0.4, color: Math.random() < 0.5 ? '#ff7a2a' : '#ffd23c', size: 0.1 });
    }
    this.fires = this.fires.filter((f) => f.t > 0);
    // explosions (Explosive Rounds, Shatter Storm): chain reactions go off a frame later
    const booms = this.booms; this.booms = [];
    for (const e of booms) {
      fxRing(this.fx, e.x, e.y, e.r * 1.3, e.ice ? '#bfeaff' : '#ffb03a', 0.3, 0.18);
      for (let i = 0; i < 14; i++) { const a = Math.random() * Math.PI * 2, v = rand(2, 6); this.particles.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, color: e.ice ? (i % 2 ? '#ffffff' : '#9fe0ff') : (i % 2 ? '#ffd23c' : '#ff6a1a'), size: 0.12 }); }
      audio.sfx(e.ice ? 'block' : 'boom', 0.12);
      for (const m of this.monsters) if (Math.hypot(m.x - e.x, m.y - e.y) < e.r + m.def.radius) this.zap(m, e.dmg, e.ice ? '#bfeaff' : '#ffb03a');
    }
    // Flare: an automatic flare lights up a spot ahead
    if (p.flare) {
      p.flareCd -= dt;
      if (p.flareCd <= 0) {
        p.flareCd = P.flare.every[p.flare - 1];
        this.flares.push({ x0: p.x, y0: p.y, x: clamp(p.x + p.aimX * P.flare.dist, 1, MAP_SIZE - 1), y: clamp(p.y + p.aimY * P.flare.dist, 1, MAP_SIZE - 1), t: P.flare.life + P.flare.fly });
        audio.sfx('dash', 0.2);
      }
    }
    this.flares = this.flares.filter((f) => (f.t -= dt) > 0);
    for (const f of this.flares) if (f.t < P.flare.life) for (const m of this.monsters) if (Math.hypot(m.x - f.x, m.y - f.y) < P.flare.r) markSeen(m.kind);
    // light edge: Searing Light + Hunter's Mark
    const L = this.light;
    if (p.searing) p.searCd -= dt;
    const sear = p.searing && p.searCd <= 0;
    if (sear) p.searCd = P.searing.every;
    for (const m of this.monsters) {
      const d = Math.hypot(m.x - p.x, m.y - p.y), lit = d < L;
      if (p.mark && lit && !m.lit && !m.def.boss) m.markT = P.mark.time;
      m.lit = lit; m.markT -= dt;
      if (sear && d > L - P.searing.band && d < L + 0.5) this.zap(m, p.dmg * P.searing.mult * p.searing, '#ffd27a');
    }
    // Orbit Blades
    if (p.orbit) {
      p.orbitAng += P.orbit.spin * dt;
      for (const [id, t] of this.bladeCd) if (t - dt <= 0) this.bladeCd.delete(id); else this.bladeCd.set(id, t - dt);
      const n = p.orbit + 1;
      for (let i = 0; i < n; i++) {
        const a = p.orbitAng + (i / n) * Math.PI * 2, bx = p.x + Math.cos(a) * P.orbit.r, by = p.y + Math.sin(a) * P.orbit.r;
        for (const m of this.monsters) {
          if (this.bladeCd.has(m.id) || Math.hypot(m.x - bx, m.y - by) > m.def.radius + P.orbit.hitR) continue;
          if (this.zap(m, p.dmg * P.orbit.mult, '#e8e8f0')) { this.bladeCd.set(m.id, P.orbit.every); this.burst(bx, by, '#ffffff', 3); audio.sfx('slash', 0.08); }
        }
      }
    }
    // Drone: hovers behind your shoulder and shoots the nearest enemy
    if (p.drone) {
      const tx = p.x - p.aimX * 0.9 - p.aimY * 0.7, ty = p.y - p.aimY * 0.9 + p.aimX * 0.7;
      p.droneX += (tx - p.droneX) * Math.min(1, dt * 6); p.droneY += (ty - p.droneY) * Math.min(1, dt * 6);
      p.droneCd -= dt;
      const t = p.droneCd <= 0 ? this.nearest(p.droneX, p.droneY, Math.min(L, p.vision)) : null;
      if (t) {
        p.droneCd = P.drone.every[p.drone - 1];
        this.auxShot(p.droneX, p.droneY, t, p.dmg * P.drone.mult, '#8ff4ff');
      }
    }
    // Wisp Familiar: circles close, lights the dark a bit more, shoots (Reaper's Veil first)
    if (p.familiar) {
      p.famAng += dt * 2;
      p.famCd -= dt;
      if (p.famCd <= 0) {
        const fx = p.x + Math.cos(p.famAng) * 0.9, fy = p.y + Math.sin(p.famAng) * 0.9;
        const veiled = this.monsters.find((m) => m.veiled && m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) < L + 2);
        const t = veiled ?? this.nearest(fx, fy, Math.min(L, p.vision));
        if (t) { p.famCd = P.familiar.every; this.auxShot(fx, fy, t, p.dmg * P.familiar.mult, '#d8b8ff'); }
      }
    }
    this.monsters = this.monsters.filter((m) => m.hp > 0);
  }

  /** A shot from a card helper (drone, familiar) at monster `t`. */
  private auxShot(x: number, y: number, t: Monster, dmg: number, color: string) {
    const d = Math.hypot(t.x - x, t.y - y) || 1, sp = 16;
    this.bullets.push({ x, y, vx: (t.x - x) / d * sp, vy: (t.y - y) / d * sp, dist: 0, maxDist: d + 3, dmg: Math.max(0.1, Math.round(dmg * 10) / 10), pierce: 0, hit: new Set(), aux: color });
    audio.sfx('shoot', 0.12);
  }

  // ---------------------------------------------------------------- render
  private render() {
    const { ctx, p, dpr, w, h } = this;
    const S = TILE * this.zoom * (1 + 0.035 * this.fx.punch);
    const sh = this.shake > 0 ? this.shake * 0.25 : 0;
    const camX = p.x + rand(-sh, sh), camY = p.y + rand(-sh, sh);
    const toSX = (x: number) => (x - camX) * S + w / 2;
    const toSY = (y: number) => (y - camY) * S + h / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#030407';
    ctx.fillRect(0, 0, w, h);

    // world space: 1 unit = 1 tile
    ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * (w / 2 - camX * S), dpr * (h / 2 - camY * S));
    this.drawGround();
    drawGroundFx(ctx, this.fx);
    for (const m of this.monsters) if (m.kind === 'pyre') drawPyreGround(ctx, m);
    for (const m of this.monsters) if (m.kind === 'mirth') drawMirthGround(ctx, m);
    for (const m of this.monsters) if (m.kind === 'aurael') drawAuraelGround(ctx, m);
    if (this.nightmare) for (const m of this.monsters) if (m.def.boss) drawNmGround(ctx, m); // Nightmare aura + skill telegraphs
    this.drawPerkGround();
    this.events.drawGround(ctx);

    const L = this.light;
    const FL = PERKS.flare;
    const litFlares = this.flares.filter((f) => f.t < FL.life);
    const visible = (x: number, y: number, r = 0) => Math.hypot(x - p.x, y - p.y) < L + 1 + r || litFlares.some((f) => Math.hypot(x - f.x, y - f.y) < FL.r + r);

    // acid
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const a of this.acids) {
      if (!visible(a.x, a.y)) continue;
      // glow halo and a short streak behind the shot (visual only)
      const sp = Math.hypot(a.vx, a.vy) || 1, tl = Math.min(0.9, sp * 0.06);
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = a.color; ctx.lineWidth = a.radius * 1.4;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x - (a.vx / sp) * tl, a.y - (a.vy / sp) * tl); ctx.stroke();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = a.color; ctx.beginPath(); ctx.arc(a.x, a.y, a.radius * 2, 0, 7); ctx.fill();
    }
    ctx.restore();
    for (const a of this.acids) {
      if (!visible(a.x, a.y)) continue;
      ctx.fillStyle = a.color; ctx.beginPath(); ctx.arc(a.x, a.y, a.radius, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(a.x - a.radius * 0.2, a.y - a.radius * 0.2, a.radius * 0.4, 0, 7); ctx.fill();
    }

    // item drops
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const d of this.drops) {
      if (!visible(d.x, d.y)) continue;
      if (d.t < 3 && Math.floor(d.t * 8) % 2 === 0) continue; // blink before vanishing
      const st = DROP_STYLE[d.kind], bob = Math.sin(performance.now() / 250 + d.x) * 0.08;
      const g = ctx.createRadialGradient(d.x, d.y + bob, 0.05, d.x, d.y + bob, 0.7);
      g.addColorStop(0, st.glow); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(d.x, d.y + bob, 0.7, 0, 7); ctx.fill();
      ctx.strokeStyle = st.color; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.arc(d.x, d.y + bob, 0.36, 0, 7); ctx.stroke();
      ctx.font = '0.45px system-ui, sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText(st.icon, d.x, d.y + bob + 0.02);
    }

    if (this.summon) { drawSummon(ctx, this.summon); if (this.summon.also) drawSummon(ctx, { ...this.summon, ...this.summon.also }); }
    // monsters
    const frozen = this.freeze > 0 && this.state === 'running';
    for (const m of this.monsters) {
      if (!m.def.boss && m.kind !== 'wisp' && m.kind !== 'soul' && !visible(m.x, m.y, m.def.radius)) continue;
      if (m.def.boss) drawBoss(ctx, m); else drawMonster(ctx, m);
      if (m.markT > 0) { // Hunter's Mark reticle
        const r = m.def.radius + 0.25, a = performance.now() / 300;
        ctx.strokeStyle = `rgba(255,120,120,${Math.min(1, m.markT * 2) * 0.9})`; ctx.lineWidth = 0.05;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(m.x, m.y, r, a + i * Math.PI / 2, a + i * Math.PI / 2 + 0.8); ctx.stroke(); }
      }
      if (frozen) { // icy tint while frozen after level up
        ctx.fillStyle = 'rgba(140,200,255,0.35)';
        ctx.beginPath(); ctx.arc(m.x, m.y, m.def.radius * 1.05, 0, 7); ctx.fill();
      }
    }

    // Rail Cannon wakes: a wide glowing beam along the shot's path with energy twisting round it
    if (this.railWakes.length) {
      const S = PLAYER_SKILL, now = performance.now();
      ctx.save();
      ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'lighter';
      for (const r of this.railWakes) {
        const k = Math.min(1, r.t / S.wake), dx = r.x1 - r.x0, dy = r.y1 - r.y0, len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux, wd = S.size * (0.5 + 0.5 * k);
        const line = (w: number, col: string) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(r.x0, r.y0); ctx.lineTo(r.x1, r.y1); ctx.stroke(); };
        line(wd * 3.4, `rgba(60,180,255,${0.16 * k})`);
        line(wd * 1.9, `rgba(110,230,255,${0.35 * k})`);
        line(wd * 0.9, `rgba(170,250,255,${0.7 * k})`);
        line(wd * 0.35, `rgba(255,255,255,${k})`);
        // twin helix
        ctx.lineWidth = 0.06;
        for (const ph of [0, Math.PI]) {
          ctx.strokeStyle = ph ? `rgba(255,255,255,${0.75 * k})` : `rgba(120,240,255,${0.85 * k})`;
          ctx.beginPath();
          for (let s = 0; s <= len; s += 0.2) {
            const o = Math.sin(s * 2.2 - now / 45 + ph) * wd * 1.1;
            const x = r.x0 + ux * s + nx * o, y = r.y0 + uy * s + ny * o;
            if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        // rings pulsing out along the beam as it fades
        ctx.strokeStyle = `rgba(160,245,255,${0.5 * k})`; ctx.lineWidth = 0.05;
        for (let s = ((now / 30) % 1.6); s < len; s += 1.6) {
          const cx = r.x0 + ux * s, cy = r.y0 + uy * s;
          ctx.beginPath(); ctx.ellipse(cx, cy, wd * 0.35, wd * 1.4 * (1.2 - 0.2 * k), Math.atan2(uy, ux), 0, 7); ctx.stroke();
        }
      }
      ctx.restore();
    }

    // lightning arcs (Chain Lightning)
    if (this.arcs.length) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const a of this.arcs) {
        const k = a.t / 0.2, n = 6;
        ctx.beginPath(); ctx.moveTo(a.x1, a.y1);
        for (let i = 1; i < n; i++) {
          const f = i / n, j = 0.35 * (Math.random() - 0.5);
          ctx.lineTo(a.x1 + (a.x2 - a.x1) * f - (a.y2 - a.y1) * j / 4, a.y1 + (a.y2 - a.y1) * f + (a.x2 - a.x1) * j / 4);
        }
        ctx.lineTo(a.x2, a.y2);
        ctx.shadowColor = '#7fe8ff'; ctx.shadowBlur = 14;
        ctx.strokeStyle = `rgba(127,232,255,${0.9 * k})`; ctx.lineWidth = 0.14; ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = `rgba(255,255,255,${k})`; ctx.lineWidth = 0.05; ctx.stroke();
      }
      ctx.restore();
    }
    // bullets
    ctx.lineCap = 'round';
    for (const b of this.bullets) {
      const l = Math.hypot(b.vx, b.vy);
      if (b.rail) { // Rail Cannon: a blazing slug at the head of its wake
        const S = PLAYER_SKILL, ux = b.vx / l, uy = b.vy / l;
        const tail = Math.min(b.dist, 2.5), tx = b.x - ux * tail, ty = b.y - uy * tail;
        ctx.save();
        ctx.shadowColor = '#7fe8ff'; ctx.shadowBlur = 24;
        ctx.strokeStyle = '#8ff4ff'; ctx.lineWidth = S.size * 1.3;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = S.size * 0.55;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
        // bright core + a bow wave in front
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(b.x, b.y, S.size * 0.8, 0, 7); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(200,250,255,0.8)'; ctx.lineWidth = 0.07;
        const ang = Math.atan2(uy, ux);
        ctx.beginPath(); ctx.arc(b.x - ux * 0.2, b.y - uy * 0.2, S.size * 1.6, ang - 1.1, ang + 1.1); ctx.stroke();
        ctx.restore();
        for (let i = 0; i < 2; i++) {
          const s = rand(-1, 1);
          this.particles.push({ x: b.x - uy * s * S.size, y: b.y + ux * s * S.size, vx: -ux * rand(1, 4) - uy * s * 2, vy: -uy * rand(1, 4) + ux * s * 2, life: 0.3, max: 0.3, color: i ? '#9ff' : '#fff', size: 0.12 });
        }
        continue;
      }
      if (b.lance) { // Lancer: a slim rail streak
        const tail = Math.min(b.dist, 1.8);
        ctx.save(); ctx.shadowColor = '#7fe8ff'; ctx.shadowBlur = 12;
        ctx.strokeStyle = '#8ff4ff'; ctx.lineWidth = 0.22;
        ctx.beginPath(); ctx.moveTo(b.x - (b.vx / l) * tail, b.y - (b.vy / l) * tail); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.08; ctx.stroke();
        ctx.restore();
        continue;
      }
      ctx.strokeStyle = b.aux ?? '#ffe28a'; ctx.lineWidth = b.aux ? 0.1 : 0.12;
      ctx.beginPath(); ctx.moveTo(b.x - (b.vx / l) * 0.35, b.y - (b.vy / l) * 0.35); ctx.lineTo(b.x, b.y); ctx.stroke();
    }

    drawAirFx(ctx, this.fx);
    if (this.state !== 'over') drawPlayer(ctx, p);
    if (this.state !== 'over') this.drawPerkAir();
    this.events.drawAir(ctx);
    this.kit.draw(ctx);
    for (const m of this.monsters) if (m.kind === 'pyre') drawPyreAir(ctx, m);
    for (const m of this.monsters) if (m.kind === 'mirth') drawMirthAir(ctx, m);
    for (const m of this.monsters) if (m.kind === 'aurael') drawAuraelAir(ctx, m);
    if (frozen) { // shrinking ring = time left before monsters move again
      ctx.strokeStyle = 'rgba(140,200,255,0.8)'; ctx.lineWidth = 0.07;
      ctx.beginPath(); ctx.arc(p.x, p.y, 0.6 + 1.4 * (this.freeze / LEVELUP_GRACE), 0, 7); ctx.stroke();
    }

    // particles
    for (const q of this.particles) {
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;

    // fog of war
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const psx = toSX(p.x), psy = toSY(p.y), R = L * S;
    if (!litFlares.length) {
      const fog = ctx.createRadialGradient(psx, psy, R * 0.55, psx, psy, R);
      fog.addColorStop(0, 'rgba(3,4,7,0)');
      fog.addColorStop(0.6, 'rgba(3,4,7,0.55)');
      fog.addColorStop(1, 'rgba(3,4,7,1)');
      ctx.fillStyle = fog;
      ctx.fillRect(0, 0, w, h);
    } else { // flares punch extra holes in the fog: draw it on its own layer
      const fc = this.fogCv ??= document.createElement('canvas');
      if (fc.width !== this.canvas.width || fc.height !== this.canvas.height) { fc.width = this.canvas.width; fc.height = this.canvas.height; }
      const f = fc.getContext('2d')!;
      f.setTransform(dpr, 0, 0, dpr, 0, 0);
      f.globalCompositeOperation = 'source-over'; f.clearRect(0, 0, w, h);
      f.fillStyle = 'rgb(3,4,7)'; f.fillRect(0, 0, w, h);
      f.globalCompositeOperation = 'destination-out';
      const hole = (x: number, y: number, r: number, a: number) => {
        const g = f.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a})`); g.addColorStop(0.82, `rgba(0,0,0,${0.45 * a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        f.fillStyle = g; f.beginPath(); f.arc(x, y, r, 0, 7); f.fill();
      };
      hole(psx, psy, R, 1);
      for (const fl of litFlares) hole(toSX(fl.x), toSY(fl.y), FL.r * S, Math.min(1, fl.t / 0.6));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(fc, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // in the dark (Lantern Wraith), glowing things still show through the fog
    if (L < p.vision - 0.3) {
      ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * (w / 2 - camX * S), dpr * (h / 2 - camY * S));
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const a of this.acids) {
        if (Math.hypot(a.x - p.x, a.y - p.y) > p.vision + 1) continue;
        ctx.globalAlpha = 0.35; ctx.fillStyle = a.color; ctx.beginPath(); ctx.arc(a.x, a.y, a.radius * 2, 0, 7); ctx.fill();
        ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(a.x, a.y, a.radius * 0.8, 0, 7); ctx.fill();
      }
      ctx.restore();
      for (const m of this.monsters) {
        if (m.kind === 'wisp') drawWisp(ctx, m, true);
        else if (m.kind === 'soul') drawSoul(ctx, m);
        else if (m.kind === 'wraith') drawWraithGlow(ctx, m);
        else if (m.kind === 'aurael') drawAuraelGlow(ctx, m);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // map events: beams and glows show through the fog
    ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * (w / 2 - camX * S), dpr * (h / 2 - camY * S));
    this.events.drawGlow(ctx);
    if (this.nightmare) for (const m of this.monsters) if (m.def.boss) { drawNmAir(ctx, m); drawNmRim(ctx, m); } // Nightmare skills show through the dark
    drawLightFx(ctx, this.fx);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.events.drawScreen(ctx, w, h, toSX, toSY);
    drawScreenFx(ctx, this.fx, w, h, this.boss, !!this.boss && (this.boss.state === 'gather' || this.boss.state === 'core'));
    const pyre = this.monsters.find((m) => m.kind === 'pyre' && m.hp > 0);
    if (pyre?.pyre && (pyre.pyre.act === 'rain' || pyre.pyre.act === 'sink')) { // the sky burns during Rain of Ruin
      ctx.fillStyle = `rgba(150,30,0,${0.16 + 0.06 * Math.sin(performance.now() / 160)})`; ctx.fillRect(0, 0, w, h);
    }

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

    if (this.mobile) { this.layoutTouch(); if (this.state === 'running') this.drawTouch(toSX, toSY); }
    // crosshair
    if (this.state === 'running' && !this.mobile) {
      const cx = this.input.mouseX, cy = this.input.mouseY;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.moveTo(cx - 13, cy); ctx.lineTo(cx - 4, cy); ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 13, cy);
      ctx.moveTo(cx, cy - 13); ctx.lineTo(cx, cy - 4); ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 13);
      ctx.stroke();
    }
  }

  /** Card effects on the ground: frost trail, fire patches, flare light, the Afterimage decoy. */
  private drawPerkGround() {
    const { ctx } = this, now = performance.now();
    for (const q of this.ice) {
      const a = Math.min(1, q.t / 0.6);
      ctx.fillStyle = `rgba(160,225,255,${0.22 * a})`; ctx.beginPath(); ctx.arc(q.x, q.y, PERKS.frostTrail.r, 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(230,250,255,${0.35 * a})`; ctx.lineWidth = 0.03;
      for (let i = 0; i < 3; i++) { const b = (q.x * 7 + q.y * 3 + i * 2.1) % 6.28; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x + Math.cos(b) * 0.55, q.y + Math.sin(b) * 0.55); ctx.stroke(); }
    }
    for (const f of this.fires) {
      const a = Math.min(1, f.t / 0.6), fl = 0.85 + 0.15 * Math.sin(now / 90 + f.x * 5);
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, PERKS.scorch.r * fl);
      g.addColorStop(0, `rgba(255,210,90,${0.55 * a})`); g.addColorStop(0.5, `rgba(255,110,30,${0.4 * a})`); g.addColorStop(1, 'rgba(120,20,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, PERKS.scorch.r * fl, 0, 7); ctx.fill();
    }
    for (const f of this.flames) { // Ember Drake fire: a flickering blaze that dies down to embers
      const a = Math.min(1, f.t / 0.8) * Math.min(1, (f.max - f.t) * 8), fl = 0.85 + 0.15 * Math.sin(now / 70 + f.x * 7 + f.y * 3), R = DRAKE.fireR * fl;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, R);
      g.addColorStop(0, `rgba(255,200,80,${0.6 * a})`); g.addColorStop(0.55, `rgba(240,80,20,${0.45 * a})`); g.addColorStop(1, 'rgba(90,10,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, R, 0, 7); ctx.fill();
      // licking tongues of flame
      ctx.fillStyle = `rgba(255,170,60,${0.7 * a})`;
      for (let i = 0; i < 3; i++) {
        const ox = Math.sin(f.x * 13 + i * 2.1) * R * 0.5, oy = Math.cos(f.y * 11 + i * 1.7) * R * 0.35, h = R * (0.5 + 0.25 * Math.sin(now / 60 + i * 2 + f.x));
        ctx.beginPath(); ctx.moveTo(f.x + ox - 0.1, f.y + oy); ctx.quadraticCurveTo(f.x + ox - 0.05, f.y + oy - h * 0.6, f.x + ox, f.y + oy - h); ctx.quadraticCurveTo(f.x + ox + 0.05, f.y + oy - h * 0.6, f.x + ox + 0.1, f.y + oy); ctx.closePath(); ctx.fill();
      }
    }
    for (const f of this.flares) {
      if (f.t >= PERKS.flare.life) continue;
      const a = Math.min(1, f.t / 0.6);
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, PERKS.flare.r);
      g.addColorStop(0, `rgba(255,170,120,${0.28 * a})`); g.addColorStop(1, 'rgba(255,120,80,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, PERKS.flare.r, 0, 7); ctx.fill();
    }
    if (this.decoy) { // Afterimage: a fading ghost of you
      const d = this.decoy, a = Math.min(1, d.t / 0.4) * (0.5 + 0.15 * Math.sin(now / 60));
      ctx.save(); ctx.globalAlpha = a;
      ctx.shadowColor = '#8fd8ff'; ctx.shadowBlur = 14;
      ctx.fillStyle = 'rgba(140,215,255,0.55)'; ctx.beginPath(); ctx.ellipse(d.x, d.y, PLAYER_BASE.radius * 0.8, PLAYER_BASE.radius * 1.05, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(220,240,255,0.7)'; ctx.beginPath(); ctx.arc(d.x, d.y, PLAYER_BASE.radius * 0.5, 0, 7); ctx.fill();
      ctx.restore();
    }
  }

  /** Card helpers in the air: flares in flight and burning, orbit blades, the drone, the familiar. */
  private drawPerkAir() {
    const { ctx, p } = this, now = performance.now(), P = PERKS;
    for (const f of this.flares) {
      const k = clamp(1 - (f.t - P.flare.life) / P.flare.fly, 0, 1); // 0 → 1 while flying
      const x = f.x0 + (f.x - f.x0) * k, y = f.y0 + (f.y - f.y0) * k - Math.sin(k * Math.PI) * 1.2;
      ctx.save(); ctx.shadowColor = '#ff8a5a'; ctx.shadowBlur = 18;
      ctx.fillStyle = '#fff0d0'; ctx.beginPath(); ctx.arc(x, y, k < 1 ? 0.14 : 0.18 + 0.04 * Math.sin(now / 50), 0, 7); ctx.fill();
      ctx.restore();
      if (k >= 1 && Math.random() < 0.5) this.particles.push({ x: f.x + rand(-0.1, 0.1), y: f.y, vx: rand(-0.6, 0.6), vy: rand(-1.5, -0.4), life: 0.5, max: 0.5, color: Math.random() < 0.5 ? '#ffb08a' : '#fff0d0', size: 0.07 });
    }
    if (p.orbit) {
      const n = p.orbit + 1;
      ctx.save(); ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 8;
      for (let i = 0; i < n; i++) {
        const a = p.orbitAng + (i / n) * Math.PI * 2, bx = p.x + Math.cos(a) * P.orbit.r, by = p.y + Math.sin(a) * P.orbit.r;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(a + now / 80);
        ctx.fillStyle = '#e8ecf4'; ctx.strokeStyle = '#6b7488'; ctx.lineWidth = 0.03;
        ctx.beginPath(); ctx.moveTo(0, -0.34); ctx.lineTo(0.1, 0); ctx.lineTo(0, 0.34); ctx.lineTo(-0.1, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
    if (p.drone) {
      const x = p.droneX, y = p.droneY + Math.sin(now / 200) * 0.06;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(p.droneX, p.droneY + 0.45, 0.22, 0.08, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(200,230,255,0.6)'; ctx.lineWidth = 0.03;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * 0.24, y - 0.08, 0.16, 0.04, 0, 0, 7); ctx.stroke(); }
      ctx.fillStyle = '#4a5468'; ctx.beginPath(); ctx.arc(x, y, 0.17, 0, 7); ctx.fill();
      ctx.strokeStyle = '#8ff4ff'; ctx.lineWidth = 0.035; ctx.stroke();
      ctx.save(); ctx.shadowColor = '#8ff4ff'; ctx.shadowBlur = 8;
      ctx.fillStyle = '#8ff4ff'; ctx.beginPath(); ctx.arc(x + p.aimX * 0.07, y + p.aimY * 0.07, 0.06, 0, 7); ctx.fill();
      ctx.restore();
    }
    if (p.familiar) {
      const x = p.x + Math.cos(p.famAng) * 0.9, y = p.y + Math.sin(p.famAng) * 0.9 - 0.3;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(x, y, 0, x, y, 0.6);
      g.addColorStop(0, 'rgba(230,210,255,0.9)'); g.addColorStop(0.4, 'rgba(180,140,255,0.4)'); g.addColorStop(1, 'rgba(120,80,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 0.6, 0, 7); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 0.08, 0, 7); ctx.fill();
      if (Math.random() < 0.3) this.particles.push({ x, y, vx: rand(-0.3, 0.3), vy: rand(-0.8, -0.2), life: 0.4, max: 0.4, color: '#d8b8ff', size: 0.06 });
    }
  }

  private drawGround() {
    const { ctx, p } = this;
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
  }

  private drawHud() {
    const { ctx, p, w, h } = this;
    const hs = this.shake > 0.3 ? this.shake * 6 : 0; // UI shakes on big impacts (boss summon)
    ctx.setTransform(this.dpr, 0, 0, this.dpr, this.dpr * rand(-hs, hs), this.dpr * rand(-hs, hs));
    ctx.textBaseline = 'middle';

    // HP + EXP
    const pad = 16, bw = Math.min(260, w * 0.35);
    if (this.nightmare) {
      panel(ctx, pad - 8, pad + 60, 118, 22);
      ctx.fillStyle = '#ff4d5e'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText('☠ NIGHTMARE', pad, pad + 72);
    }
    // active item buffs
    let bx = pad - 8 + (this.nightmare ? 126 : 0);
    for (const [t, max, kind] of [[p.shieldT, DROPS.shield, 'shield'], [p.hasteT, DROPS.haste.time, 'haste']] as [number, number, DropKind][]) {
      if (t <= 0) continue;
      const st = DROP_STYLE[kind];
      panel(ctx, bx, pad + 60, 74, 22);
      ctx.fillStyle = st.color; ctx.fillRect(bx + 4, pad + 78, 66 * (t / max), 2);
      ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
      ctx.fillText(`${st.icon} ${t.toFixed(1)}s`, bx + 8, pad + 71);
      bx += 80;
    }
    for (const [t, label, color] of [[p.frenzyT, '🔥', '#ff8a5a'], [p.overT, '⚡', '#7fe8ff'], [p.sightT, '👁', '#c9b0ff']] as [number, string, string][]) {
      if (t <= 0) continue;
      panel(ctx, bx, pad + 60, 74, 22);
      ctx.fillStyle = color; ctx.fillRect(bx + 4, pad + 78, 66 * (t / EVENTS.supply.buff), 2);
      ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
      ctx.fillText(`${label} ${t.toFixed(1)}s`, bx + 8, pad + 71);
      bx += 80;
    }
    for (const [t, max, label, color] of [[p.curseT, WRAITH.curse.time, '☠ CURSE', '#c58bff'], [p.rootT, WRAITH.hands.root, '✋ ROOT', '#8fd8ff'], [p.igniteT, DRAKE.ignite.time, '🔥 BURN', '#ff8a3c']] as [number, number, string, string][]) {
      if (t <= 0) continue;
      panel(ctx, bx, pad + 60, 104, 22);
      ctx.fillStyle = color; ctx.fillRect(bx + 4, pad + 78, 96 * Math.min(1, t / max), 2);
      ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(`${label} ${t.toFixed(1)}s`, bx + 8, pad + 71);
      bx += 110;
    }
    panel(ctx, pad - 8, pad - 8, bw + 16, 64);
    bar(ctx, pad, pad, bw, 18, p.hp / p.maxHp, '#e5484d', '#3a1214');
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(`HP ${Math.max(0, Math.ceil(p.hp))} / ${p.maxHp}`, pad + 6, pad + 9);
    const need = expToNext(this.level);
    if (this.challenge) { // pairs beaten so far
      const n = CHALLENGE.pairs.length;
      bar(ctx, pad, pad + 26, bw, 14, (this.stage - 1) / n, '#c4223b', '#2a0a10');
      ctx.fillStyle = '#fff';
      ctx.fillText(`☠ CHALLENGE  ·  ${Math.min(this.stage - 1, n)} / ${n}`, pad + 6, pad + 33);
    } else if (this.rush) { // no levels in Boss Rush: show how far through the roster you are
      bar(ctx, pad, pad + 26, bw, 14, (this.stage - 1) / RUSH_ROSTER.length, '#8a5cff', '#1a1030');
      ctx.fillStyle = '#fff';
      ctx.fillText(`⚔ BOSS RUSH  ·  ${Math.min(this.stage - 1, RUSH_ROSTER.length)} / ${RUSH_ROSTER.length}`, pad + 6, pad + 33);
    } else {
      bar(ctx, pad, pad + 26, bw, 14, this.levelExp / need, '#3fd17a', '#0f2a1a');
      ctx.fillStyle = '#fff';
      ctx.fillText(`Lv ${this.level}  ·  ${this.levelExp} / ${need} EXP`, pad + 6, pad + 33);
    }

    // stage gauge / boss HP (top center)
    ctx.textAlign = 'center';
    const gw = Math.min(480, w * 0.5), gx = w / 2 - gw / 2, gy = pad;
    if (!this.boss) panel(ctx, gx - 10, gy - 8, gw + 20, 72);
    ctx.font = 'bold 12px system-ui, sans-serif';
    const bars = this.barBosses(), barH = 56;
    let shieldY = gy + 84 + Math.max(0, bars.length - 1) * barH;
    bars.forEach((b, i) => {
      const by = gy + i * barH;
      // phase marks on the bar: Bloodlust threshold (+ Eclipse thresholds for the twins)
      const marks = [this.nightmare ? NIGHTMARE.bloodlustHp : b.kind === 'warden' ? WARDEN.bloodlust.hpFrac : b.kind === 'reaper' ? REAPER.bloodlust.hpFrac : b.kind === 'sol' ? TWINS.bloodlust.hpFrac : b.kind === 'wraith' ? WRAITH.bloodlust.hpFrac : b.kind === 'pyre' ? PYRE.bloodlust.hpFrac : b.kind === 'aurael' ? AURAEL.bloodlust.hpFrac : BOSS.bloodlust.hpFrac];
      if (b.kind === 'sol') marks.push(...TWINS.eclipse.at.filter((f) => f > marks[0])); // no eclipse once Solar Flare starts
      if (b.kind === 'mirth') marks.splice(0, 1, ...Array.from({ length: b.maxHp - 1 }, (_, i) => (i + 1) / b.maxHp)); // one notch per card
      drawBossBar(ctx, b, `${this.challenge ? 'PAIR' : 'STAGE'} ${this.stage}`, this.bossTrail.get(b) ?? b.hp, w / 2, by, gw, marks);
      ctx.font = 'bold 12px system-ui, sans-serif';
      // shield panel under the bar: Reaper's Veil / Eclipse core
      const shield = nmStatus(b) ?? (b.veiled ? { text: 'VEILED', f: b.veilLeft / (b.maxHp * REAPER.veil.breakFrac), color: '#6ff0e0' }
        : b.state === 'core' ? { text: `TOTAL ECLIPSE · ${Math.max(0, b.coreLeft)} · ${Math.max(0, b.t).toFixed(1)}s`, f: b.coreLeft / b.coreMax, color: '#7dffb0' }
        : b.kind === 'pyre' && b.hidden ? { text: 'RAIN OF RUIN', f: 1, color: '#ff7a2a' }
        : b.kind === 'mirth' ? mirthStatus(b)
        : b.kind === 'aurael' ? auraelStatus(b)
        : b.vuln > 0 ? { text: 'ECLIPSE BROKEN', f: b.vuln / TWINS.eclipse.stun, color: '#ffd27a' }
        : b.kind === 'sol' && b.nova ? { text: `SUPERNOVA · SURVIVE ${Math.max(0, b.nova.t).toFixed(1)}s`, f: b.nova.t / (TWINS.supernova.gather + TWINS.supernova.time), color: '#fff3c0' }
        : b.kind === 'sol' && b.ward ? { text: `TWIN WARD · SHOOT ${b.ward === 1 ? 'LUNA' : 'SOL'}`, f: b.wardT / b.wardMax, color: '#8ff4ff' }
        : null);
      if (shield) {
        panel(ctx, gx + gw * 0.15, shieldY, gw * 0.7, 34);
        ctx.fillStyle = shield.color; ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.fillText(shield.text, w / 2, shieldY + 11);
        bar(ctx, gx + gw * 0.2, shieldY + 20, gw * 0.6, 7, shield.f, shield.color, '#0d2524');
        ctx.font = 'bold 12px system-ui, sans-serif';
        shieldY += 40;
      }
    });
    if (!bars.length && this.summon) {
      const blink = Math.sin(performance.now() / 80) > 0;
      ctx.fillStyle = blink ? '#ff4d5e' : '#fff';
      ctx.fillText('⚠ BOSS SUMMONING ⚠', w / 2, gy + 4);
      bar(ctx, gx, gy + 13, gw, 16, 1, '#ff4d5e', '#2a0a10');
    } else if (!bars.length && this.rush) {
      const total = this.challenge ? CHALLENGE.pairs.length : RUSH_ROSTER.length, label = this.challenge ? 'CHALLENGE' : 'BOSS RUSH', ic = this.challenge ? '☠' : '⚔';
      const done = this.stage > total;
      ctx.fillStyle = '#ffd27a';
      ctx.fillText(done ? `${ic} ${label} CLEARED ${ic}` : `${ic} ${label} · ${this.stage - 1} / ${total}`, w / 2, gy + 4);
      bar(ctx, gx, gy + 13, gw, 16, (this.stage - 1) / total, '#e0a020', '#2a1e08');
      ctx.fillStyle = '#fff';
      ctx.fillText(done ? 'CLEARED!' : `NEXT ${this.challenge ? 'PAIR' : 'BOSS'} ${Math.max(0, this.rushBreak).toFixed(1)}s`, w / 2, gy + 21);
    } else if (!bars.length) {
      const f = this.gauge / gaugeNeed(this.stage);
      ctx.fillStyle = '#ffd27a';
      ctx.fillText(`STAGE ${this.stage}`, w / 2, gy + 4);
      bar(ctx, gx, gy + 13, gw, 16, f, f > 0.85 ? '#ff7a3a' : '#e0a020', '#2a1e08');
      // tick marks every 25%
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      for (let i = 1; i < 4; i++) ctx.fillRect(gx + (gw * i) / 4 - 1, gy + 13, 2, 16);
      ctx.fillStyle = '#fff'; ctx.fillText(`${Math.floor(f * 100)}%`, w / 2, gy + 21);
      // boss skull at the end of the bar — glows as the gauge nears full
      const near = clamp((f - 0.6) / 0.4, 0, 1);
      const pulse = near > 0 ? 0.5 + 0.5 * Math.sin(performance.now() / (220 - 140 * near)) : 0;
      const sx = gx + gw + 2, sy = gy + 21;
      ctx.fillStyle = `rgba(255,60,60,${0.15 + 0.5 * near * pulse})`;
      ctx.beginPath(); ctx.arc(sx, sy, 15, 0, 7); ctx.fill();
      ctx.font = '20px system-ui, sans-serif';
      ctx.globalAlpha = 0.45 + 0.55 * near;
      ctx.fillText('💀', sx, sy + 1);
      ctx.globalAlpha = 1;
      ctx.font = 'bold 12px system-ui, sans-serif';
    }
    const t = Math.floor(this.elapsed), infoY = bars.length ? gy + 68 + (bars.length - 1) * barH : gy + 46;
    ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, w / 2 - 70, infoY);
    ctx.fillStyle = '#ffd27a';
    ctx.fillText(`SCORE ${this.stats.score.toLocaleString()}`, w / 2 + 50, infoY);
    const chip = this.events.hudChip();
    if (chip) {
      ctx.font = 'bold 13px system-ui, sans-serif';
      const cw = ctx.measureText(chip.text).width + 24, cy = infoY + 16;
      panel(ctx, w / 2 - cw / 2, cy, cw, 24);
      ctx.fillStyle = chip.color; ctx.fillRect(w / 2 - cw / 2 + 6, cy + 20, (cw - 12) * chip.frac, 2);
      ctx.textAlign = 'center'; ctx.fillText(chip.text, w / 2, cy + 11);
    }

    // minimap
    const mm = Math.min(140, w * 0.2), mx = w - mm - pad, my = pad;
    panel(ctx, mx - 6, my - 6, mm + 12, mm + 12);
    ctx.fillStyle = '#101418'; ctx.fillRect(mx, my, mm, mm);
    const k = mm / MAP_SIZE;
    ctx.fillStyle = 'rgba(120,170,255,0.6)'; ctx.fillRect(mx + START.x * k - 2, my + START.y * k - 2, 4, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(mx + p.x * k, my + p.y * k, p.vision * k, 0, 7); ctx.stroke();
    ctx.fillStyle = '#4aa3ff'; ctx.beginPath(); ctx.arc(mx + p.x * k, my + p.y * k, 3, 0, 7); ctx.fill();
    const marks: { x: number; y: number }[] = this.summon ? [this.summon, ...(this.summon.also ? [this.summon.also] : [])] : this.monsters.filter((m) => m.def.boss && !m.veiled && !m.hidden);
    ctx.fillStyle = Math.sin(performance.now() / 120) > 0 ? '#ff3344' : '#aa1122';
    for (const bp of marks) { ctx.beginPath(); ctx.arc(mx + bp.x * k, my + bp.y * k, 5, 0, 7); ctx.fill(); }
    for (const e of this.events.marks()) {
      ctx.fillStyle = e.color; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(performance.now() / 200);
      ctx.beginPath(); ctx.arc(mx + e.x * k, my + e.y * k, 4, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // bottom-left: dash + skill + info (mobile: the buttons are on the right; just the info, above the stick)
    if (this.mobile) {
      const iy = h - Input.STICK_R * 2.6 - 70;
      panel(ctx, pad - 8, iy - 8, 150, 50);
      ctx.textAlign = 'left'; ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#ddd';
      const threat = Math.floor(this.difficulty() * 2) + 1;
      ctx.fillText(`☠ Kills ${this.kills}`, pad, iy + 10);
      ctx.fillStyle = threat >= 6 ? '#ff6b6b' : threat >= 3 ? '#ffc46b' : '#9fe0a0';
      ctx.fillText(`⚠ Threat Lv ${threat}`, pad, iy + 30);
      if (this.dev) this.drawDevHud();
      return;
    }
    const by = h - pad - 52;
    panel(ctx, pad - 8, by - 8, 302, 60);
    const ready = p.dashCd <= 0;
    ctx.fillStyle = ready ? '#2a6fb0' : '#1b2633'; ctx.fillRect(pad, by, 44, 44);
    if (!ready) { ctx.fillStyle = '#2a6fb0'; const f = 1 - p.dashCd / p.dashCdMax; ctx.fillRect(pad, by + 44 * (1 - f), 44, 44 * f); }
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('SHIFT/R', pad + 22, by + 15);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(ready ? 'DASH' : p.dashCd.toFixed(1), pad + 22, by + 31);
    // E: Rail Cannon
    const sx = pad + 52, sReady = p.skillCd <= 0;
    ctx.fillStyle = sReady ? '#13707a' : '#14262a'; ctx.fillRect(sx, by, 44, 44);
    if (!sReady) { ctx.fillStyle = '#13707a'; const f = 1 - p.skillCd / p.skillMax; ctx.fillRect(sx, by + 44 * (1 - f), 44, 44 * f); }
    if (sReady) { ctx.strokeStyle = `rgba(140,245,255,${0.5 + 0.5 * Math.sin(performance.now() / 200)})`; ctx.lineWidth = 2; ctx.strokeRect(sx + 1, by + 1, 42, 42); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('E', sx + 22, by + 15);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(sReady ? SKILL_LABEL[CLASSES[p.cls].skill.id] : Math.ceil(p.skillCd).toString(), sx + 22, by + 31);
    // Curse locks both (Root locks Dash)
    for (const [x0, locked] of [[pad, p.curseT > 0 || p.rootT > 0], [sx, p.curseT > 0]] as [number, boolean][]) {
      if (!locked) continue;
      ctx.fillStyle = 'rgba(60,20,90,0.8)'; ctx.fillRect(x0, by, 44, 44);
      ctx.strokeStyle = '#c58bff'; ctx.lineWidth = 2; ctx.strokeRect(x0 + 1, by + 1, 42, 42);
      ctx.fillStyle = '#e8d8ff'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.fillText('☠', x0 + 22, by + 22);
      ctx.font = 'bold 12px system-ui, sans-serif';
    }
    ctx.textAlign = 'left'; ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#ddd';
    const threat = Math.floor(this.difficulty() * 2) + 1;
    ctx.fillText(`☠ Kills ${this.kills}`, pad + 108, by + 12);
    ctx.fillStyle = threat >= 6 ? '#ff6b6b' : threat >= 3 ? '#ffc46b' : '#9fe0a0';
    ctx.fillText(`⚠ Threat Lv ${threat}`, pad + 108, by + 32);
    if (this.dev) this.drawDevHud();
  }

  private drawDevHud() {
    const { ctx, p, w, h } = this;
    const lines = [
      `GOD ${this.god ? 'ON' : 'OFF'} · ATK ${p.dmg} (${shotDmg(p)}/นัด) · FireRate ${p.fireRate.toFixed(1)} · Shots ${p.multishot}`,
      `Boss fight ${this.bossFightT.toFixed(1)}s · Damage taken ${this.devDmgTaken}${this.boss ? ` · Boss HP ${Math.ceil(this.boss.hp)}/${this.boss.maxHp}` : ''}`,
      ...[DEV_HOTKEYS.slice(0, 5), DEV_HOTKEYS.slice(5)].map((ks) => ks.map(([key, , short]) => `[${key}] ${short}`).join('  ')),
    ];
    const bw = 430, bh = 18 + lines.length * 18, x = w - bw - 16, y = h - bh - 16;
    panel(ctx, x, y, bw, bh);
    ctx.textAlign = 'left'; ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillStyle = '#ffb347'; ctx.fillText('🛠 DEV MODE · ไม่บันทึกคะแนน', x + 10, y + 12);
    ctx.font = '12px ui-monospace, monospace';
    lines.forEach((l, i) => { ctx.fillStyle = i >= 2 ? '#9aa' : '#eee'; ctx.fillText(l, x + 10, y + 30 + i * 18); });
  }
}

const DROP_STYLE: Record<DropKind, { icon: string; color: string; glow: string }> = {
  heal: { icon: '❤', color: '#ff6b7a', glow: 'rgba(255,90,110,0.55)' },
  shield: { icon: '🛡', color: '#8ff4ff', glow: 'rgba(120,230,255,0.5)' },
  haste: { icon: '👟', color: '#ffd23c', glow: 'rgba(255,210,60,0.5)' },
};

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(8,10,16,0.65)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, f: number, fg: string, bg: string) {
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fg; ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
