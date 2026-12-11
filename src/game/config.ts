export const TILE = 32; // pixels per tile (world units are tiles)
export const MAP_SIZE = 100;
export const START = { x: 50, y: 50 };

export const PLAYER_BASE = {
  hp: 20,
  speed: 3, // tiles / s
  dmg: 2, // ATK per bullet

  fireRate: 3, // shots / s
  bulletSpeed: 12, // tiles / s
  bulletRange: 13, // tiles
  vision: 10, // tiles
  radius: 0.35,
  iframes: 0.5, // s of invulnerability after being hit
  dashDist: 1.5, // tiles
  dashTime: 0.12, // s
  dashCooldown: 1.5, // s
  multishot: 1,
  splitFalloff: 0.8, // each extra Split Shot bullet: every bullet deals ×0.8 (1 → 100%, 2 → 80% each, 3 → 64% each)
  pierce: 0,
};

/**
 * On-hit effects from cards (each card can be picked up to 3 times; Critical up to 30%).
 * Poison and Burn: a tick of `dotBase` × ATK every `tick` s for `time` s (+`dotPer` per extra card).
 * Poison stacks up to `poisonStacks` times on one target; Burn doesn't stack but spreads `burnSpread` tiles when the target dies.
 */
export const STATUS = {
  tick: 2, time: 10,
  dotBase: 0.1, dotPer: 0.05,
  poisonStacks: 3,
  burnSpread: 2.5,
  frost: { base: 0.2, per: 0.1, time: 2, bossMult: 0.5 }, // slow (fraction of speed), bosses get half
  chain: { base: 0.15, per: 0.1, range: 4, targets: 2, mult: 0.5 }, // chance, jumps to nearby enemies for mult × damage
  crit: { per: 0.05, max: 0.3, mult: 2 },
};

/**
 * Effects of the newer level-up cards (levels come from PlayerStats; "lvl" = how many times it was picked).
 * Damage numbers are × the player's ATK.
 */
export const PERKS = {
  ricochet: { range: 6, mult: 0.8 }, // bounces after its last hit to the nearest other enemy, ×mult damage each bounce
  explosive: { r: 1.5, rPer: 0.3, mult: 0.6, multPer: 0.25 }, // a killed monster blows up
  homing: { turn: 2.2, range: 5 }, // rad/s per level
  overheat: { build: 3, per: 0.4 }, // s of holding fire to reach full heat; +fire rate per level at full heat
  capacitor: 0.8, // Rail cooldown × this per level
  splitRail: { spread: 0.2, sideMult: 0.6 },
  scorch: { every: 0.6, life: 3, r: 0.8, tick: 0.5, mult: 0.35 },
  battery: 0.3, // s off the Rail cooldown per kill per level
  phase: { mult: 2 }, // × level
  frostTrail: { life: 2.5, r: 0.75, slow: 0.5 },
  afterimage: { life: 1.2 },
  doubleDash: { reserveMult: 1.5 }, // the spare dash recharges this much slower than a normal dash
  barrier: { recharge: [30, 21] },
  secondWind: 0.3,
  thorns: { count: 8, per: 4, mult: 0.8, range: 5 },
  leech: { kills: [25, 15] },
  flare: { every: [10, 7], dist: 9, r: 4.5, life: 4.5, fly: 0.35 },
  searing: { band: 2.5, every: 1, mult: 0.3 },
  mark: { time: 2, mult: 1.3 },
  orbit: { r: 1.7, spin: 3.2, hitR: 0.45, every: 0.45, mult: 0.8 },
  drone: { every: [0.8, 0.55], mult: 0.7 },
  familiar: { light: 1.5, every: 1.4, mult: 0.9 },
  // evolutions (Legendary)
  plague: { tickMult: 0.5, spread: 2.5 },
  shatter: { chance: 0.15, r: 1.6, mult: 1.5 },
  lancer: { every: 5, mult: 2, size: 0.35 },
  storm: { shards: 3, mult: 0.5, range: 4 },
  blink: { distMult: 1.6, iframes: 0.4 },
  bulwark: { recharge: 0.5, stock: 2 },
};

/** Item drops from regular monsters killed by the player (not bosses, not self-destructing Bombers). */
/**
 * Player classes. Gunner is the original kit and is always open; the others unlock (for a logged-in player)
 * once Stage 5 has been cleared in Normal — the same server flag that opens Nightmare.
 * `base` overrides PLAYER_BASE; card caps and Boss Rush builds scale with the class (see classStats).
 */
export type ClassId = 'gunner' | 'vanguard' | 'ranger' | 'lantern';
export const CLASS_ORDER: ClassId[] = ['gunner', 'vanguard', 'ranger', 'lantern'];
export const CLASSES = {
  gunner: {
    name: 'Gunner', icon: '🔫', color: '#4aa3ff', body: '#2f78c4', pad: '#4f9be8',
    base: {} as Partial<typeof PLAYER_BASE>,
    skill: { id: 'rail', name: 'Rail Cannon', cooldown: 15 },
    steady: { still: 0.5, crit: 0.1 }, // Steady Aim: standing still this long → +crit
  },
  vanguard: {
    name: 'Vanguard', icon: '🛡', color: '#ffae4a', body: '#8a5a2a', pad: '#c98a44',
    base: { hp: 30, speed: 2.7, fireRate: 2.2, bulletSpeed: 11, bulletRange: 6.5, multishot: 3 } as Partial<typeof PLAYER_BASE>,
    spread: 0.3, // shotgun pellets, wider than the Gunner's 0.14
    armor: 0.15, // Iron Skin: damage taken −15%
    skill: { id: 'shockwave', name: 'Shockwave', cooldown: 10, r: 4.2, mult: 3, push: 2.6, stun: 0.9 },
  },
  ranger: {
    name: 'Ranger', icon: '🏹', color: '#6ee07a', body: '#2f6a3a', pad: '#4f9a5a',
    base: { hp: 14, speed: 3.5, vision: 11, bulletSpeed: 15, bulletRange: 16, dashCooldown: 1.2 } as Partial<typeof PLAYER_BASE>,
    eye: { near: 3, far: 9, bonus: 0.4 }, // Hunter's Eye: +0% at `near` tiles travelled → +bonus at `far`
    skill: { id: 'volley', name: 'Volley', cooldown: 12, range: 11, delay: 0.45, arrows: 16, time: 0.6, r: 2.4, hitR: 0.7, mult: 1.1 },
  },
  lantern: {
    name: 'Lantern Keeper', icon: '🏮', color: '#ffd24a', body: '#8a6a1a', pad: '#d0a640',
    base: { hp: 20, dmg: 1.6, vision: 12 } as Partial<typeof PLAYER_BASE>,
    radiance: { every: 1, mult: 0.25, band: 2.5, edgeMult: 0.55 }, // in the light: mult × ATK/s; in the outer band: edgeMult
    skill: { id: 'flash', name: 'Flash', cooldown: 12, mult: 2.5, stun: 1.2 },
  },
};

/** Stats that scale with the class's ratio to PLAYER_BASE (the rest shift by the difference). */
const CLASS_RATIO = new Set(['maxHp', 'hp', 'dmg', 'fireRate', 'bulletSpeed', 'speed', 'bulletRange', 'dashCooldown']);
/** The class's base value for a PlayerStats key (maxHp ↔ hp). */
export function classBase(cls: ClassId, key: string): number | undefined {
  const b = CLASSES[cls].base as Record<string, number>, k = key === 'maxHp' ? 'hp' : key;
  const P = PLAYER_BASE as unknown as Record<string, number>;
  return b[k] ?? P[k];
}
/** Converts values tuned for the Gunner (Boss Rush builds, card caps) to `cls`. */
export function classStats<T extends object>(cls: ClassId, stats: T): T {
  const out = { ...stats } as Record<string, number>;
  const P = PLAYER_BASE as unknown as Record<string, number>;
  for (const [k, v] of Object.entries(stats) as [string, number][]) {
    const pk = k === 'maxHp' ? 'hp' : k, g = P[pk], c = classBase(cls, k);
    if (g === undefined || c === undefined || c === g || !Number.isFinite(v)) continue;
    out[k] = CLASS_RATIO.has(k) ? Math.round(v * (c / g) * 100) / 100 : v + (c - g);
  }
  return out as T;
}

/**
 * Map events (Normal / Nightmare / Casual; never in Boss Rush, never during a boss).
 * Supply Drop: a gift falls somewhere in the dark; stand on it to open it.
 * Shrine: appears after each boss; offers one of 4 blessings (each with a price), or none.
 * Map events: a timed twist on the stage.
 */
export const EVENTS = {
  supply: {
    first: 45, every: [60, 90] as [number, number], // s between drops (×1.25 Nightmare, ×0.75 Casual)
    dist: [8, 15] as [number, number], // tiles from the player
    fall: 1.6, // s of beam before it lands
    open: 1, // s standing on it to open (a hit resets it)
    radius: 1.4, life: 30, // s it stays after landing
    guards: 3, // monsters that come for it when it lands (+2 in Nightmare)
    /** Reward weights. */
    loot: { card: 30, heal: 20, exp: 20, frenzy: 10, overcharge: 10, sight: 10 },
    heal: 0.3, // of max HP
    exp: 0.6, // of the EXP needed for the current level
    buff: 15, // s
    frenzy: 1.5, // fire rate ×
    overcharge: 3, // Rail Cannon recharges this much faster
    sight: 3, // + vision
  },
  shrine: { dist: 4, radius: 1.5, hold: 0.4, rearm: 2.4, calm: 3 }, // calm: extra s before monsters spawn again after a boss, to reach the Shrine
  map: {
    first: 100, every: [110, 150] as [number, number],
    blackout: { time: 30, light: 0.55, exp: 2 },
    bloodmoon: { time: 30, spawn: 1.6, alive: 1.3, speed: 1.2, drops: 3 },
    goldwisp: { time: 25, dist: [10, 13] as [number, number], speed: 0.8, flee: 7, rest: [3.5, 5] as [number, number], restFor: 0.6, catch: 0.9, exp: 0.3 },
  },
};

export type DropKind = 'heal' | 'shield' | 'haste';
export const DROPS = {
  chance: 0.03,
  life: 15, // s on the ground before it fades (blinks the last 3 s)
  pickup: 0.75, // tiles
  heal: 5, // HP
  shield: 10, // s of blocking every hit (Eclipse Burst still goes through)
  haste: { time: 5, mult: 1.5 },
};

/** Player skill (E): Rail Cannon — a heavy shot that pierces every monster in its path. */
export const PLAYER_SKILL = { name: 'Rail Cannon', cooldown: 15, dmgMult: 6.5, speed: 22, range: 22, size: 0.7, wake: 0.45 };

export type MonsterKind = 'zombie' | 'sprinter' | 'brute' | 'spitter' | 'bomber' | 'thornback' | 'aegis' | 'drake' | 'juggernaut' | 'warden' | 'reaper' | 'sol' | 'luna' | 'wraith' | 'wisp' | 'soul' | 'pyre' | 'mirth' | 'aurael' | 'gate';
/** Kinds that start a boss fight (Luna arrives with Sol). */
export type BossKind = 'juggernaut' | 'warden' | 'reaper' | 'sol' | 'wraith' | 'pyre' | 'mirth' | 'aurael';

export interface MonsterDef {
  name: string;
  // The 5 standard stats from the requirement
  speed: number;
  dmg: number;
  hp: number;
  exp: number;
  gauge: number; // Stage Phase Gauge points on kill
  skill: string | null;
  // Implementation details
  radius: number;
  color: string;
  attackRange: number; // tiles from body edge (melee) or center (ranged)
  windup: number; // s telegraph before an attack lands
  cooldown: number; // s between attacks
  boss?: boolean;
  /** Name shown on the boss bar / banner when it differs from `name` (twin bosses). */
  title?: string;
  /** Boss intro subtitle. */
  epithet?: string;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  zombie: { name: 'Zombie', speed: 1, dmg: 1, hp: 5, exp: 1, gauge: 1, skill: null, radius: 0.38, color: '#5f8f4c', attackRange: 1, windup: 0.45, cooldown: 1.0 },
  sprinter: { name: 'Sprinter', speed: 5, dmg: 1, hp: 3, exp: 2, gauge: 2, skill: 'Dash', radius: 0.32, color: '#d6b43c', attackRange: 1, windup: 0.3, cooldown: 0.9 },
  brute: { name: 'Brute', speed: 0.5, dmg: 3, hp: 20, exp: 5, gauge: 5, skill: 'Knockback', radius: 0.66, color: '#8a3f74', attackRange: 1, windup: 0.8, cooldown: 1.6 },
  spitter: { name: 'Spitter', speed: 1.5, dmg: 2, hp: 4, exp: 3, gauge: 3, skill: 'Acid Spit', radius: 0.36, color: '#93d94f', attackRange: 5, windup: 0.6, cooldown: 2.2 },
  // Very slow and tough; fires a ring of thorns around itself every 1.5 s (windup + cooldown). Appears from stage 4.
  thornback: { name: 'Thornback', speed: 0.35, dmg: 2, hp: 30, exp: 6, gauge: 5, skill: 'Thorn Burst', radius: 0.62, color: '#5a6b3a', attackRange: 10, windup: 0.4, cooldown: 1.1 },
  // Carries a stone shield that blocks bullets from the front (see AEGIS); slams the ground around itself. From stage 7.
  aegis: { name: 'Aegis Husk', speed: 0.8, dmg: 3, hp: 26, exp: 8, gauge: 5, skill: 'Shield Wall / Shield Slam', radius: 0.58, color: '#5d6b78', attackRange: 2.2, windup: 0.8, cooldown: 5 },
  // Fast and tough; breathes a 7-tile jet of fire that leaves the ground burning (see DRAKE). From stage 8 (after the Mirthmaker).
  drake: { name: 'Ember Drake', speed: 3, dmg: 6, hp: 70, exp: 12, gauge: 6, skill: 'Flame Breath', radius: 0.7, color: '#a8402a', attackRange: 7, windup: 0.9, cooldown: 4.5 },
  // Rushes next to you, then explodes after a 2 s fuse (2-tile radius). Self-destruct gives no EXP.
  bomber: { name: 'Bomber', speed: 10, dmg: 10, hp: 1, exp: 4, gauge: 3, skill: 'Self-Destruct', radius: 0.34, color: '#e0632a', attackRange: 2, windup: 2, cooldown: 0 },
  // Stage 1 boss — Body Size 3x3 (radius 1.5)
  juggernaut: { name: 'Dread Juggernaut', speed: 3, dmg: 5, hp: 200, exp: 50, gauge: 0, skill: 'Cleave / Rampage Dash / Seismic Slam / Bloodlust', radius: 1.5, color: '#5b3a2e', attackRange: 1, windup: 0.6, cooldown: 1.2, boss: true, epithet: 'ป้อมปราการเดินได้ ผู้บดขยี้ทุกสิ่ง' },
  // Stage 2 boss — slow, tanky, hits hard. Body Size ~3x3
  // Stage 3 boss — fast hunter: scythe sweeps, teleports around you, turns invisible
  reaper: { name: 'Hollow Reaper', speed: 3.2, dmg: 8, hp: 700, exp: 150, gauge: 0, skill: 'Reaper Sweep / Shadow Step / Veil / Bloodlust', radius: 1.2, color: '#1d2b2e', attackRange: 0, windup: 0, cooldown: 0, boss: true, epithet: 'ผู้เก็บเกี่ยววิญญาณจากเงามืด' },
  // Stage 4 boss — Eclipse Twins. One shared HP pool (stored on Sol); hit either twin.
  sol: { name: 'Sol', title: 'Eclipse Twins', epithet: 'สุริยะและจันทรา ผู้กลืนกินแสงสุดท้าย', speed: 3, dmg: 9, hp: 1600, exp: 200, gauge: 0, skill: 'HP ร่วม · Twin Ward / Twin Fang / Solar Lunge / Total Eclipse / Solar Flare / Supernova', radius: 1.2, color: '#c98a1e', attackRange: 0, windup: 0, cooldown: 0, boss: true },
  luna: { name: 'Luna', title: 'Eclipse Twins', speed: 1.8, dmg: 6, hp: 1600, exp: 0, gauge: 0, skill: 'HP ร่วม · Twin Ward / Moon Bolt / Crescent Rain / Total Eclipse / Solar Flare', radius: 1.0, color: '#8f86c9', attackRange: 0, windup: 0, cooldown: 0, boss: true },
  // Stage 5 boss — floats at range, steals your light, its wisps curse you
  pyre: { name: 'Pyre Tyrant', speed: 2.4, dmg: 10, hp: 3000, exp: 300, gauge: 0, skill: 'Infernal Claw / Brimstone Orb / Hellfire Breath / Rain of Ruin / Eruption / Inferno', radius: 1.5, color: '#3a1a10', attackRange: 0, windup: 0, cooldown: 0, boss: true, epithet: 'เจ้าแห่งเพลิงนรก ผู้แผดเผาทุกสิ่งให้เหลือเพียงเถ้า' },
  wraith: { name: 'Lantern Wraith', speed: 2.2, dmg: 8, hp: 2200, exp: 250, gauge: 0, skill: 'Soul Flame / Phantom Glide / Snuff the Light / Wisp Swarm / Grasping Dead / Soul Chain / Lantern Sweep / Soul Harvest / Last Light', radius: 1.2, color: '#9fc4d8', attackRange: 0, windup: 0, cooldown: 0, boss: true, epithet: 'ผู้ถือตะเกียงดวงสุดท้าย ที่ดับแสงของทุกชีวิต' },
  // Stage 7 boss — can't be hurt at all: its 4 HP are 4 games, and you win a game to break one (see MIRTH, mirth.ts)
  mirth: { name: 'Mirthmaker', speed: 0, dmg: 10, hp: 4, exp: 350, gauge: 0, skill: 'House Rules / Floor Dance / Shell Game / Hot Potato / All In', radius: 1.1, color: '#5a2a6e', attackRange: 0, windup: 0, cooldown: 0, boss: true, epithet: 'ราชาแห่งเกม ผู้ไม่เคยแพ้ใครสักเกม' },
  // Stage 8 boss, the end of the first chapter — two forms, one bar shown (see AURAEL, aurael.ts). HP is per form.
  aurael: { name: 'Aurael', title: 'Aurael, the Last Seraph', speed: 1.6, dmg: 11, hp: 4000, exp: 450, gauge: 0, skill: 'Judgment Lances / Halo Rings / Feather Volley / Cross of Heaven / Absolution / Heaven\'s Grasp / Choir of Heaven · Fallen: Fallen Dive / Inverted Judgment / Broken Halo / Black Feather Storm / Mark of Sin / Paradise Lost', radius: 1.8, color: '#f4e6c0', attackRange: 0, windup: 0, cooldown: 0, boss: true, epithet: 'แสงสุดท้ายแห่งสวรรค์' },
  // Lantern Wraith's summon: drifts after you and bursts on contact; one shot kills it. Gives nothing.
  soul: { name: 'Lost Soul', speed: 0, dmg: 0, hp: 1, exp: 0, gauge: 0, skill: null, radius: 0.4, color: '#d0b8ff', attackRange: 0, windup: 0, cooldown: 0 },
  // Pyre Tyrant's Hellgate (Nightmare): stands still and lets Ember Drakes through until shot shut. Gives nothing.
  gate: { name: 'Hellgate', speed: 0, dmg: 0, hp: 200, exp: 0, gauge: 0, skill: null, radius: 0.95, color: '#ff4a1a', attackRange: 0, windup: 0, cooldown: 0 },
  wisp: { name: 'Wisp', speed: 2.4, dmg: 4, hp: 1, exp: 0, gauge: 0, skill: null, radius: 0.3, color: '#bfe8ff', attackRange: 0, windup: 0, cooldown: 0 },
  warden: { name: 'Abyss Warden', speed: 1.2, dmg: 7, hp: 400, exp: 100, gauge: 0, skill: 'Orb Nova / Abyss Beam / Bloodlust', radius: 1.6, color: '#2b2350', attackRange: 0, windup: 0, cooldown: 0, boss: true, epithet: 'ดวงตาแห่งห้วงเหว ผู้จ้องมองไม่เคยหลับ' },
};

/** Boss for each stage; after the list ends it loops, getting stronger each loop. */
export const BOSS_ROSTER: BossKind[] = ['juggernaut', 'warden', 'reaper', 'sol', 'wraith', 'pyre', 'mirth', 'aurael'];
/** Game version shown on the main menu (keep in step with package.json). */
export const GAME_VERSION = '1.0';

/**
 * Chapters: each is a set of stages ending with its last boss; beating that boss ends the run (CHAPTER CLEAR).
 * Every boss and monster in the game so far belongs to Chapter 1. `open`: playable yet.
 */
export const CHAPTERS = [
  { id: 1, name: 'The Last Light', th: 'แสงสุดท้าย', desc: '', bosses: BOSS_ROSTER, open: true },
  { id: 2, name: '???', th: 'เร็ว ๆ นี้', desc: '', bosses: [] as BossKind[], open: false },
  { id: 3, name: '???', th: 'เร็ว ๆ นี้', desc: '', bosses: [] as BossKind[], open: false },
];
/** Boss Rush fights these (a fixed list, so adding a boss to the roster doesn't change Rush scores until it's added here). */
export const RUSH_ROSTER: BossKind[] = ['juggernaut', 'warden', 'reaper', 'sol', 'wraith', 'pyre', 'mirth', 'aurael'];

/** Stage Phase Gauge, boss scaling and Dread Juggernaut skills. DMG = ATK × multiplier. */
export const BOSS = {
  gaugeBase: 30, // gauge points to fill in stage 1 (~55 s of zombie kills)
  // gauge needed = gaugeBase × (1 + gaugeGrowth·n + gaugeCurve·n²), n = stage − 1. Grows faster each stage
  // because the player kills faster and more as the build gets stronger: 30, 78, 144, 228, 330, 450 …
  gaugeGrowth: 1.3,
  gaugeCurve: 0.3,
  hpGrowth: 0.6, // +60% HP each time the roster loops
  atkGrowth: 2, // +2 ATK each time the roster loops
  expGrowth: 50,
  summonDelay: 1.6, // s of summoning circle before the boss appears
  summonDist: 7, // tiles from the player (inside vision, so you see it arrive)
  leashDist: 20, // teleports back near the player if left this far behind
  /** Fan-shaped swing: reach = tiles past the body edge, halfAngle in radians (55° each side). */
  cleave: { length: 2, halfAngle: 0.96, mult: 1.0, windup: 0.6, cooldown: 1.2 },
  rampage: { count: 3, mult: 1.4, telegraph: 0.9, retarget: 0.5, speed: 16, overshoot: 8, minDist: 4, cooldown: 9 },
  // Seismic Slam area widened from the spec's 5x5 to 7x7 (the 3x3 body only left 1 tile of reach)
  slam: { size: 7, mult: 1.8, charge: 1.3, triggerDist: 4.5, cooldown: 7 },
  // Bloodlust: Rampage Dash over and over (re-aiming for rampage.retarget s between charges) until it dies
  bloodlust: { hpFrac: 0.3, speedMult: 1.5 },
};

/** Abyss Warden (stage 2). Nova and Beam run on separate timers, so they can overlap. */
export const WARDEN = {
  keepDist: 4, // stops approaching inside this range
  nova: { count: 16, mult: 0.6, speed: 5, radius: 0.26, windup: 0.5, cooldown: 3.2, range: 14, maxDist: 14 },
  // turnRate: how fast the beam follows you (rad/s). lockTime: aim freezes this long before firing so you can step out
  beam: { warn: 1.1, lockTime: 0.45, duration: 3, mult: 0.6, tick: 0.4, turnRate: 0.36, width: 0.8, cooldown: 8, range: 18, maxLen: 40 },
  // Bloodlust: Orb Nova becomes a non-stop spiral until death
  bloodlust: { hpFrac: 0.3, every: 0.22, arms: 4, spin: 0.33 },
};

/** Hollow Reaper (stage 3). */
export const REAPER = {
  // Skill 1: big half-circle scythe sweep in front of it
  // long charge, big radius (was 4.5 tiles / 0.75 s)
  sweep: { radius: 9, mult: 1.0, windup: 1.5, recover: 0.4, cooldown: 1.8, triggerDist: 7 },
  // Skill 2: fades out, reappears at a random spot `behind` tiles from the player and sweeps at once
  step: { fade: 0.3, behind: 2.4, windup: 1.5, cooldown: 7, first: 4 },
  // Skill 3: invisible and immune to HP damage until hits totalling breakFrac of its max HP land
  // windup: Sweep / Shadow Step charge while veiled (faster than the visible 1.5 s)
  veil: { breakFrac: 0.07, cooldown: 14, first: 8, windup: 1.1 },
  // Bloodlust: Shadow Step far more often, Veil comes back 30% sooner (veilCooldown, was 14 s), moves faster
  bloodlust: { hpFrac: 0.3, stepCooldown: 2.2, veilCooldown: 9.8, speedMult: 1.6 },
};

/** Eclipse Twins (stage 4): Sol fights up close, Luna shoots from range. */
export const TWINS = {
  sol: {
    fang: { reach: 2.4, halfAngle: 1.05, mult: 1.0, windup: 0.6, second: 0.35, triggerGap: 1.6, recover: 0.5, cooldown: 1.4 },
    lunge: { telegraph: 0.8, speed: 14, dist: 6, mult: 1.2, minDist: 5, maxDist: 12, recover: 0.6, cooldown: 6 },
  },
  luna: {
    keepMin: 7, keepMax: 9,
    bolt: { count: 3, spread: 0.22, speed: 8, radius: 0.25, mult: 0.8, windup: 0.4, cooldown: 2.2, maxDist: 16 },
    rain: { marks: 4, spread: 2.5, radius: 1.3, delay: 1.2, mult: 1.0, cooldown: 6 },
  },
  // Total Eclipse — the twins merge into a core; break its shield in time or eat Eclipse Burst
  eclipse: {
    at: [0.7, 0.4], // HP fractions (never during Solar Flare)
    gatherSpeed: 8, gatherMax: 2,
    // core shield = number of HITS: ~70% of the shots you can fire in the channel time (set from your fire rate),
    // so steady fire breaks it just in time whatever your ATK, with a little slack for dodging
    channel: 4, hitFrac: 0.7, minHits: 6,
    ring: { every: 0.55, count: 12, speed: 4.5, mult: 0.6 }, // core fires rings to harass you
    burstFrac: 0.8, // Eclipse Burst: 80% of your max HP, ignores dash, never kills outright (leaves 1 HP)
    stun: 5, vulnMult: 1.5, // broken core: both stunned and take +50% damage
  },
  // Twin Ward: one twin at a time is shielded (bullets do nothing to it), so you have to hit the other one.
  // Starts on a random twin, then swaps back and forth; `warn` s before a swap both shields flicker.
  // Off while the twins merge for Total Eclipse and while they're stunned after it breaks.
  ward: { first: 3, min: 7, max: 9.5, warn: 1.2 },
  // Solar Flare (HP < 30%, replaces Bloodlust; no Total Eclipse in this phase):
  // Sol does nothing but Solar Lunge (6 tiles), one after another; Luna moves 50% faster and fires Moon Bolt 30% more often.
  // Supernova — instead of dying, the twins hang on at 1 HP, merge and fire volleys of light rays for `time` s
  // while taking no damage; survive it and they blow themselves up (harmless) and you win.
  // Every `every` s it throws `per` rays in random directions; with `aimChance` one of them is aimed right at you,
  // and with `leadChance` another cuts you off (aimed where you'll be in warn × leadMin..leadMax s, at most leadMaxDist away).
  // Each ray: `warn` s thin warning line, then `fire` s live beam.
  supernova: { gather: 0.7, time: 5, every: 0.2, per: 2, aimChance: 0.3, leadChance: 0.3, leadMin: 0.7, leadMax: 1.2, leadMaxDist: 4, warn: 0.6, fire: 0.3, width: 0.6, len: 24, mult: 0.8 },
  bloodlust: { hpFrac: 0.3, speedMult: 1.5, boltRate: 1.3, telegraph: 0.8, lock: 0.35, recover: 0.5 },
};

/** Game modes. Nightmare unlocks after clearing Stage 5 in Normal once (checked on the server). */
export type GameMode = 'normal' | 'nightmare' | 'bossrush' | 'bossrush_nm' | 'challenge' | 'casual';
/** Casual: everything like Normal, but the player takes only `dmgTaken` of all damage. No scores are saved. */
export const CASUAL = { dmgTaken: 0.1 };

/**
 * Boss Rush: every boss back to back (RUSH_ROSTER), no regular monsters and no level-ups.
 * Before each boss your build is set to `presets[i]` — about what a Normal run has by then, a little under,
 * so it isn't a walkover. HP carries over: after a boss you get back `heal` of max HP (plus any max HP the next preset adds).
 */
export const BOSS_RUSH = {
  break: 4, // s between bosses
  heal: 0.4,
  presets: [
    { maxHp: 22, dmg: 3, fireRate: 3.6, speed: 3.3, multishot: 1, pierce: 0, vision: 10, dashCooldown: 1.5, bulletSpeed: 12, bulletRange: 13 }, // Juggernaut
    { maxHp: 25, dmg: 4, fireRate: 3.6, speed: 3.3, multishot: 2, pierce: 0, vision: 11, dashCooldown: 1.2, bulletSpeed: 15, bulletRange: 15 }, // Warden
    { maxHp: 28, dmg: 5, fireRate: 4.0, speed: 3.6, multishot: 2, pierce: 1, vision: 11, dashCooldown: 1.2, bulletSpeed: 15, bulletRange: 15 }, // Reaper
    { maxHp: 31, dmg: 5, fireRate: 4.8, speed: 3.9, multishot: 2, pierce: 1, vision: 12, dashCooldown: 1.0, bulletSpeed: 15, bulletRange: 15 }, // Eclipse Twins
    { maxHp: 34, dmg: 6, fireRate: 5.2, speed: 4.2, multishot: 3, pierce: 2, vision: 12, dashCooldown: 1.0, bulletSpeed: 18.8, bulletRange: 17 }, // Lantern Wraith
    { maxHp: 37, dmg: 7, fireRate: 5.6, speed: 4.4, multishot: 3, pierce: 2, vision: 12, dashCooldown: 0.9, bulletSpeed: 18.8, bulletRange: 17 }, // Pyre Tyrant
    { maxHp: 40, dmg: 8, fireRate: 6.0, speed: 4.5, multishot: 3, pierce: 3, vision: 12, dashCooldown: 0.9, bulletSpeed: 20, bulletRange: 19 }, // Mirthmaker
    { maxHp: 43, dmg: 9, fireRate: 6.4, speed: 4.6, multishot: 3, pierce: 3, vision: 12, dashCooldown: 0.85, bulletSpeed: 21, bulletRange: 19 }, // Aurael
  ],
};

/**
 * Challenge: Boss Rush rules (no regular monsters, no level-ups, a set build per round), but two bosses
 * at once. Fixed pairs, easiest first; Mirthmaker sits this one out. The first of a pair sets the music.
 * Unlocked by clearing Chapter 1 in Normal.
 */
export const CHALLENGE = {
  // `tune`: HP / ATK set for that pair, so the weaker boss of a pair stays a threat for the whole fight
  pairs: [
    { bosses: ['warden', 'juggernaut'] as BossKind[], name: 'WARDEN × JUGGERNAUT', tune: { warden: { hp: 700 }, juggernaut: { hp: 500 } } },
    { bosses: ['wraith', 'reaper'] as BossKind[], name: 'WRAITH × REAPER', tune: { reaper: { hp: 1400 } } },
    { bosses: ['pyre', 'sol'] as BossKind[], name: 'TYRANT × TWINS', tune: {} },
    { bosses: ['aurael', 'juggernaut'] as BossKind[], name: 'SERAPH × JUGGERNAUT', tune: { juggernaut: { hp: 2000, dmg: 9 } } },
  ] as { bosses: BossKind[]; name: string; tune: Partial<Record<BossKind, { hp?: number; dmg?: number }>> }[],
  break: 5, // s between pairs
  heal: 0.5, // of max HP, between pairs
  presets: [ // the build for each pair: Boss Rush's build for the harder boss of the pair
    { maxHp: 25, dmg: 4, fireRate: 3.6, speed: 3.3, multishot: 2, pierce: 0, vision: 11, dashCooldown: 1.2, bulletSpeed: 15, bulletRange: 15 },
    { maxHp: 34, dmg: 6, fireRate: 5.2, speed: 4.2, multishot: 3, pierce: 2, vision: 12, dashCooldown: 1.0, bulletSpeed: 18.8, bulletRange: 17 },
    { maxHp: 37, dmg: 7, fireRate: 5.6, speed: 4.4, multishot: 3, pierce: 2, vision: 12, dashCooldown: 0.9, bulletSpeed: 18.8, bulletRange: 17 },
    { maxHp: 43, dmg: 9, fireRate: 6.4, speed: 4.6, multishot: 3, pierce: 3, vision: 12, dashCooldown: 0.85, bulletSpeed: 21, bulletRange: 19 },
  ],
};
/** Coins (score / 10 per saved run) open a mode outright, besides its unlock condition. Same prices on the server. */
export const UNLOCK_PRICE = { nightmare: 5000, bossrush: 5000, bossrush_nm: 10000, challenge: 20000 };
export const COINS_PER_SCORE = 0.1;

/** Challenge score: 1000 per boss beaten (8 in all), plus a speed bonus (1500 − seconds) for clearing every pair. Same formula on the server. */
export function challengeScore(bosses: number, seconds: number, cleared: boolean): number {
  return bosses * 1000 + (cleared ? Math.max(0, 1500 - Math.floor(seconds)) : 0);
}

/** Boss Rush score: 1000 per boss beaten, plus a speed bonus (1200 − seconds) for clearing all of them. Same formula on the server. */
export function rushScore(bosses: number, seconds: number, cleared: boolean): number {
  return bosses * 1000 + (cleared ? Math.max(0, 1200 - Math.floor(seconds)) : 0);
}
export const NIGHTMARE = {
  monsterMult: 1.5, // regular monsters: HP, ATK, EXP (not speed)
  bossMult: 2, // bosses: HP, ATK, EXP (not speed)
  // cards: Rare far more often (base + grow per stage, up to max; Normal is 12% + 2%/stage up to 30%),
  // a ready evolution (Legendary) is always offered — two if two are ready — and Second Wind turns up more
  rare: { base: 0.35, grow: 0.04, max: 0.65 }, evoChance: 1, evoTwo: 0.6, secondWind: 1.2,
  levelExp: 1.6, // level-up EXP from every kill on top of that, so your stats keep up with the bosses (score EXP is unchanged)
  bloodlustHp: 0.5, // bosses enter Bloodlust at 50% HP
  bossHeal: 0.5, // beating a boss heals this much of max HP (Normal: all of it)
};

/**
 * Nightmare-only boss skills (nightmare.ts): one per boss, used in Bloodlust (Aurael: in its Fallen form).
 * `first` s after it unlocks, then every `cd` s once the boss is free. `mult` × the boss's ATK.
 */
export const NM_SKILL = {
  first: 1.5,
  // Juggernaut — Titan Fall: leaps out of sight, its shadow hunts you, stops, then it lands; rocks fly out in a star
  titan: { cd: 13, rise: 0.5, track: 1.6, trackSpeed: 7, lock: 0.55, r: 3.2, mult: 1.6, shards: 8, shardSpeed: 9, shardDist: 10, shardR: 0.45, shardMult: 0.7, recover: 0.8 },
  // Warden — Maelstrom: a black hole at its body drags you in while orbs spiral out
  maelstrom: { cd: 15, windup: 0.8, time: 4, pull: 2.6, touchMult: 1.2, every: 0.12, arms: 2, spin: 2.4, orbSpeed: 5.5, orbDist: 16, orbR: 0.35, orbMult: 0.6 },
  // Reaper — Phantom Harvest: 4 phantoms ring you, then slash one by one, clockwise
  harvest: { cd: 14, cast: 0.6, dist: 3.2, r: 4.2, half: 0.87, windup: 0.9, stagger: 0.45, mult: 1.1 },
  // Twins — Binary Orbit: chained by a burning tether, they circle a point and sweep it
  orbit: { cd: 15, move: 0.8, time: 5, R: 5, wobble: 1.5, spin: 0.9, tick: 0.4, mult: 0.5, width: 0.35 },
  // Wraith — Pale Procession: walls of ghosts march across the dark, one lantern-lit gap each
  procession: { cd: 16, cast: 0.8, walls: 3, every: 1.6, start: 11, speed: 3.6, len: 26, gap: 2.6, mult: 1.0 },
  // Pyre — Hellgate: two gates that keep letting Ember Drakes out until you shoot them shut
  hellgate: { cd: 20, cast: 1, dist: 7, every: 5, max: 3 },
  // Aurael (Fallen) — Scales of Judgment: a turning line splits light from dark; one side is judged at a time
  scales: { cd: 16, cast: 1, time: 9, spin: 0.25, at: [2.5, 5.5, 8.5], warn: 1.3, reach: 20, mult: 1.2 },
};

/** Spawn pacing (d = difficulty). Lower numbers = calmer. No regular spawns during a boss fight. */
/**
 * Spawning by difficulty d: every `interval` s a batch of `batch` monsters, up to `maxAlive` alive.
 * From stage `lateFrom` on the `late` formulas are used: they grow more slowly with d (fewer monsters late).
 */
export const SPAWN = {
  interval: (d: number) => Math.max(0.45, 2.8 / (1 + 0.4 * d)),
  maxAlive: (d: number) => Math.min(110, 8 + 9 * d),
  batch: (d: number) => 1 + Math.floor(d / 2),
  lateFrom: 4,
  late: {
    interval: (d: number) => Math.max(0.6, 2.8 / (1 + 0.3 * d)),
    maxAlive: (d: number) => Math.min(48, 11 + 3.4 * d),
    batch: (d: number) => 1 + Math.floor(d / 3),
  },
};

/**
 * Ember Drake's Flame Breath: when you are within `trigger` tiles it rears up (windup, aim locks for the last
 * `lockAt` s), then a jet of fire shoots `range` tiles ahead over `jet` s (hits for its ATK + Ignite).
 * The jet leaves fire patches (radius `fireR`, every `fireStep` tiles) burning for `fireLife` s.
 * Ignite: touching the jet or a patch burns you for `ignite.mult` × ATK every `ignite.every` s for `ignite.time` s
 * (touching fire again refreshes the time). Dash and the item shield keep you from catching fire.
 */
export const DRAKE = {
  trigger: 6.5, keep: 3.5, lockAt: 0.3, range: 7, halfWidth: 0.55, jet: 0.4, recover: 0.5,
  fireR: 0.62, fireStep: 0.8, fireLife: 3,
  ignite: { mult: 0.2, every: 2, time: 10 },
};

/** Sprinter skill: telegraphs (delay) before dashing so the player can react. */
/** Bomber: stops this close to you (tiles between bodies), then lights the fuse (windup) and blasts attackRange tiles. */
export const BOMBER = { stopGap: 0.5 };

/**
 * Lantern Wraith (stage 5). Its wisps apply Curse on contact:
 * movement is mirrored (left/right and up/down swap) and Dash / Rail Cannon can't be used.
 */
export const WRAITH = {
  keepMin: 5, keepMax: 8, // floats at this range, drifting sideways
  curse: { time: 3 },
  // basic attack: a slow fan of soul flames from the lantern
  bolt: { every: 2.8, count: 3, spread: 0.3, speed: 5.5, radius: 0.26, mult: 0.5, maxDist: 14, range: 13 },
  // Snuff the Light: your vision shrinks to `light` tiles for `time` s
  snuff: { first: 6, cooldown: 15, time: 5, light: 4 },
  // Wisp Swarm: `count` wisps that drift after you and burst on contact (1 HP each)
  wisps: { first: 3, cooldown: 11, count: 6, mult: 0.8, life: 12, max: 12 },
  // Grasping Dead: hands burst from the ground under you and around you after `delay`; a hit roots you
  hands: { first: 5, cooldown: 7, marks: 5, spread: 2.6, radius: 1.1, delay: 1.0, mult: 1.0, root: 0.5 },
  // Soul Chain: aims a chain (locks `lock` s before it flies), then drags you toward it.
  // Pull is slower than walking, so you can hold your ground; Dash snaps it; it snaps by itself after `time`.
  chain: { first: 9, cooldown: 10, aim: 0.9, lock: 0.3, range: 12, width: 0.8, pull: 2.2, time: 2.5, mult: 1.2 },
  // Phantom Glide: when you run around it, it glides ahead of you to cut you off (touching it hurts)
  glide: { first: 7, cooldown: 6, warn: 0.35, speed: 8.5, time: 0.7, ahead: 3.5, minSpeed: 1.5, mult: 0.8 },
  // Lantern Sweep: three beams of lantern light rotate around it; safe right next to it or far away
  sweep: { first: 12, cooldown: 13, warn: 0.9, time: 1.6, turn: 0.75, inner: 2, outer: 10, width: 0.6, mult: 0.9 },
  // Soul Harvest: lost souls orbit it; any not shot down in `time` s fly back and heal it `heal` of max HP each
  souls: { first: 15, cooldown: 16, count: 4, countBloodlust: 6, orbit: 2.6, turn: 1.2, time: 7.8, hits: 2, heal: 0.02, returnSpeed: 9 },
  // Bloodlust "Last Light": permanent darkness; hurting it enough relights the lantern for a while
  bloodlust: { hpFrac: 0.3, light: 3.5, speedMult: 1.3, wispEvery: 3.2, wispCount: 2, flareFrac: 0.04, flareTime: 4 },
};

/**
 * Pyre Tyrant (stage 6). Every attack leaves burning ground: standing in it burns you a little every
 * `fire.tick` s (no invulnerability frames either way; Dash passes through). It is immune to Burn.
 */
export const PYRE = {
  fire: { tick: 0.5, mult: 0.15, life: 5, lifeBloodlust: 8, max: 80 },
  // basic, close: two fiery claw swipes (fan in front)
  claw: { reach: 2.4, halfAngle: 1.05, mult: 1.0, windup: 0.55, second: 0.35, recover: 0.45, cooldown: 1.6, triggerGap: 1.4 },
  // basic, at range: a lobbed fireball that bursts where it lands (marked) into a small fire
  orb: { every: 2.4, minDist: 4.5, range: 13, flight: 1.0, radius: 1.2, mult: 0.8, fireR: 1.1, fireLife: 3 },
  // Skill 1: a 3-wide, `length`-long jet of flame in front; the line burns for fire.life s
  breath: { first: 5, cooldown: 9, windup: 1.0, lock: 0.51, length: 12, width: 3, mult: 1.2, jet: 0.4, fireR: 1.5, gap: 0.6 },
  // Skill 2: sinks into the ground (shaking the screen), meteors of random size rain down for `span` s
  // (`aimedFrac` of them land on you), then it crashes down on you as the last, biggest meteor
  rain: {
    first: 12, cooldown: 24, cooldownBloodlust: 16, sink: 0.9, count: 17, countBloodlust: 17, span: 4.2, aimedFrac: 0.35, area: 8,
    // each aimed meteor has `leadChance` to land where you're heading instead (your velocity × a random share of its fall time)
    leadChance: 0.5, leadMin: 0.6, leadMax: 1.0, leadMaxDist: 5,
    sizes: [
      { r: 1.0, mult: 0.8, warn: 0.72, weight: 0.5 },
      { r: 1.8, mult: 1.2, warn: 0.96, weight: 0.35 },
      { r: 2.8, mult: 1.8, warn: 1.28, weight: 0.15 },
    ],
    final: { r: 3.2, mult: 2.0, warn: 1.26, delay: 0.42 },
  },
  // Eruption: stomps; every burning patch (and a ring at its feet) bursts into a pillar of fire
  eruption: { first: 9, cooldown: 11, windup: 0.9, pillar: 0.7, mult: 0.9, minFires: 3, ring: 3.5, ringCount: 8, ringR: 1.1 },
  // Bloodlust "Inferno": body ablaze (standing next to it burns), double breath, longer fires, and instead of the
  // usual Rain of Ruin it stays on the field while meteors keep falling: `count` every `every` s, `aimed` of them on you
  inferno: { every: 1.6, count: 2, aimed: 1 },
  bloodlust: { hpFrac: 0.3, aura: 2.2, speedMult: 1.25, breathSpread: 0.52, breathDelay: 0.75 }, // breathDelay: warning time before the second jet (was 0.45)
};

/**
 * Aurael (stage 8), the end of chapter 1. Form 1 "the Last Seraph" fights with light, keeps its distance and fills
 * the field with patterns; at 0 HP it fakes a death ("SERAPH SLAIN"), falls, and comes back at full HP as
 * "the Fallen": hunts you in the dark (vision capped), dives from the sky, tears the ground. Each form has its own
 * Bloodlust at `hpFrac`: Choir of Heaven (two mirror images cast with it) and Paradise Lost (the field collapses once,
 * then it chains light and dark skills). DMG = ATK × mult.
 */
export const AURAEL = {
  bloodlust: { hpFrac: 0.3 },
  /** Form 1 keeps between keepMin and keepMax tiles from you, circling. */
  keepMin: 5.5, keepMax: 8.5,
  /** Basic, form 1: a fan of light orbs. */
  bolt: { every: 2.2, count: 3, spread: 0.32, speed: 8, mult: 0.6, radius: 0.32, range: 16 },
  /** Lances of light fall one after another on where you are (some on where you're heading). */
  lances: { first: 2.5, cooldown: 7, count: 6, countBloodlust: 8, gap: 0.28, warn: 0.85, r: 1.15, mult: 0.9, leadChance: 0.4, mirror: 2 },
  /** Rings of light expand from it, each with gaps you have to run through. */
  rings: { first: 6, cooldown: 9.5, windup: 0.8, count: 3, countBloodlust: 4, every: 0.75, speed: 5.2, width: 0.5, gaps: 2, gapW: 3.0, drift: 0.42, driftMin: 0.18, aimJitter: 0.25, max: 18, mult: 0.9 },
  /** A wide fan of feathers at you plus more scattered all over the field; each sticks in the ground, then bursts into a + or an x. */
  feathers: { first: 4, cooldown: 8, windup: 0.6, count: 5, countBloodlust: 6, scatter: 9, scatterBloodlust: 12, scatterR: 14, scatterMin: 3, spread: 2.1, speed: 13, minD: 3, maxD: 10, fuse: 1.1, stagger: 0.05, arm: 3.9, armW: 0.85, size: 0.95, mult: 0.8, flyMult: 0.5, mirror: 3 },
  /** Heaven's Grasp: run too far from it and hands rise under you, hit you (can't be dodged) and drag you back. */
  grasp: { dist: 12.5, delay: 0.4, warn: 0.6, pullTo: 6.5, pullSpeed: 16, maxPull: 1.5, mult: 1.1, cooldown: 3 },
  /** Four (eight in Choir) beams turning around it; it holds still. */
  cross: { first: 10, cooldown: 15, windup: 1.1, time: 4.2, arms: 4, armsBloodlust: 6, len: 15, width: 1.1, spin: 0.62, spinBloodlust: 0.5, mult: 0.7 },
  /** Absolution: the whole field around it goes white; only the shade under the falling feathers is safe. */
  absolution: { first: 16, cooldown: 24, charge: 3.0, blast: 0.45, r: 15, shades: 4, shadesBloodlust: 3, shadeR: 1.35, shadeRBloodlust: 1.15, minD: 3.5, maxD: 9, mult: 2.0 },
  /** Choir of Heaven: two mirror images orbit it and cast with it. */
  choir: { dist: 6.5, spin: 0.35 },
  /** The fake death and the fall. */
  fall: { slain: 1.4, crack: 1.2, crash: 0.1, rise: 1.6 },
  // ---- form 2
  speed2: 3.1, speedBloodlust: 1.2,
  /** Vision is capped in form 2 (dim, not dark). */
  light: 7.5, lightBloodlust: 6.5,
  /** Basic, form 2: two talon swipes in front when close. */
  talon: { reach: 2.3, halfAngle: 1.0, mult: 1.0, windup: 0.45, second: 0.3, recover: 0.4, cooldown: 1.4, triggerGap: 1.4 },
  /** Leaps out of sight; its shadow hunts you, locks, and it crashes down (dark fire stays). */
  dive: { first: 3, cooldown: 10, count: 3, countBloodlust: 4, rise: 0.5, hunt: 1.0, lock: 0.45, speed: 9, r: 2.6, mult: 1.4, pitR: 1.7, pitLife: 5, gap: 0.25 },
  /** Dark fire: burns `mult` × ATK every `tick` s while you stand in it. */
  pit: { tick: 0.5, mult: 0.15, max: 12 },
  /** Three tears in the ground race toward you; spikes erupt along them. */
  judgment: { first: 6, cooldown: 8, windup: 0.5, lines: 3, spread: 0.38, speed: 10, step: 0.85, len: 15, warn: 0.42, r: 0.75, turn: 0.9, mult: 0.9 },
  /** Shards of its broken halo fly out and come back. */
  halo: { first: 5, cooldown: 9, windup: 0.45, count: 3, spread: 0.55, speed: 24, decel: 12, backMax: 28, r: 0.6, mult: 0.8, life: 7 },
  /** Black feathers spiral out in two arms each way. */
  storm: { first: 9, cooldown: 13, windup: 0.6, time: 2.4, every: 0.1, arms: 3, spin: 2.1, speed: 7, mult: 0.6, radius: 0.3, range: 15 },
  /** A sigil on you; after `time` it drops where you stand and bursts after `warn`. */
  sin: { first: 7, cooldown: 12, time: 3, warn: 0.65, r: 2.3, mult: 1.3 },
  /** Paradise Lost (once, when form 2's Bloodlust starts): it rises (can't be hurt), the dark closes in to `minR`
   * around it, holds, then opens again — standing in the dark burns; lances and spikes fall meanwhile. */
  paradise: { rise: 1.2, close: 4.5, hold: 3.5, open: 1, startR: 16, minR: 5.5, tick: 0.5, mult: 0.3, lanceEvery: 0.45, spikeEvery: 1.1, stun: 2.5 },
  /** After Paradise Lost: a light skill right after each dark one; cooldowns × cdMult. */
  combo: { cdMult: 0.75 },
};

/**
 * Mirthmaker (stage 7): takes no damage. Its HP is 4 cards; each won game breaks one. Games 1–3 come in a random
 * order (Floor Dance, Shell Game, Hot Potato), the last card is "All In": two games at once, then a final dance,
 * with a cheat every so often. The fight happens inside an `arena`×`arena` board around the middle of the map.
 * Nightmare: everything `nightmareSpeed`× faster, one more hat, more passes.
 */
export const MIRTH = {
  arena: 18, intro: 2.6, roulette: 2.8, won: 2.2, nightmareSpeed: 1.25,
  /** Winning a game without getting hit gives this much EXP. */
  perfectExp: 60,
  /** Each won game (but the last) heals this share of max HP. */
  heal: 0.2,
  // thrown cards (Shell Game / Hot Potato): a fan of `count` aimed at you
  card: { speed: 7, mult: 0.45, count: 3, spread: 0.32, radius: 0.22 },
  // Game 1: tiles light up, then blow `warn` s later. Survive `time` s (a hit only hurts; the clock keeps going).
  // Moves come every `every` s; both shrink from [start, end] over the game. Combined games (All In) use `light`× gaps.
  dance: { time: 30, mult: 0.5, every: [1.6, 0.95], warn: [1.32, 0.9], boom: 0.3, light: 1.7, final: 15, allin: 1.3, rush: 1.25 }, // allin: patterns this much further apart during All In; rush: how much the cheat speeds new patterns up (not the full rushMult)
  // Game 2: shuffle hats, shoot the one hiding the card. One entry per round.
  shell: {
    rounds: [{ hats: 3, swaps: 6, time: 0.55 }, { hats: 4, swaps: 8, time: 0.45 }, { hats: 5, swaps: 10, time: 0.46, fake: true }],
    // each miss in a row makes the retry easier: `swaps` fewer swaps (not below `minSwaps`), `slow` slower per swap
    // (up to `maxSlow`×), no double swaps, and no shadow hat from `noFakeAt` misses. A won round resets it.
    ease: { swaps: 2, minSwaps: 3, slow: 0.15, maxSlow: 1.6, noFakeAt: 2 },
    show: 1.5, pick: 7, reveal: 1.2, gap: 2.4, burst: 12, burstSpeed: 6, burstMult: 0.54, hatR: 0.8, cardEvery: 3.6,
  },
  // Game 3: shoot the boss to pass the bomb back before its fuse runs out. Fuse per pass (s), last value repeats.
  potato: {
    passes: 6, fuse: [6, 5, 4.5, 4, 3.5, 3], setback: 2, blastFrac: 0.225, fly: 0.45, hold: [1.1, 0.5],
    hop: [1.4, 0.85], hopDist: [5, 8], speed: 10, decoysAt: [2, 4], decoyR: 0.45, decoyRespawn: 3,
    // from `fanAt` passes a fan of cards (`fanArc` rad either side) spins around it at `fanSpin` rad/s: time your shots
    fanAt: 4, fanArc: 0.8, fanR: 1.7, fanSpin: 2.2, cardEvery: 3.2,
  },
  // Nightmare only — Copycat: a 3×3 grid of pads (`pad` tiles wide, `walk` tiles of walkway between). It lights a
  // sequence of pads (`show` s each, `gap` between), then you step on them in that order (a pad counts after `dwell` s
  // on it). A wrong pad blows up under you and the sequence plays again. One sequence per round, `rounds` = lengths.
  copy: { pad: 4, walk: 2, rounds: [3, 4, 5], show: 0.6, gap: 0.22, dwell: 0.18, pause: 1.1, mult: 0.63, cardEvery: 3.4 },
  // Last card: dance + potato (`passes`), dance + shell (`hats` × `rounds`), then the final dance. Cheats every `cheat` s.
  allin: { passes: 4, hats: 4, rounds: 2, swaps: 7, swapTime: 0.42, gap: 2, cheat: 12, dark: 2.2, darkR: 2.6, rush: 3, rushMult: 1.6 },
};

export const SPRINTER_DASH = { triggerRange: 3, telegraph: 0.6, speed: 11, duration: 0.3, recover: 0.5, cooldown: 3 };
export const BRUTE_KNOCKBACK = { dist: 2, time: 0.2 };
export const ACID = { speed: 6, radius: 0.22, maxDist: 6.5 };
/** Thornback's Thorn Burst: `count` thorns in a ring; each volley is turned half a gap so the safe lanes move. */
export const THORN = { count: 10, speed: 3.2, radius: 0.2, maxDist: 8 };

export const SPAWN_RING = { min: 11, max: 14 }; // always outside vision (> 10 tiles)

/** Difficulty d = elapsed / timeDiv + distance-from-start / distDiv + (stage - 1) × perStage. */
export const DIFFICULTY = { timeDiv: 60, distDiv: 40, perStage: 0.6 };

/**
 * When special monsters start appearing. A kind spawns only once BOTH the elapsed time (s)
 * and difficulty are reached, so the early game is plain zombies no matter how far you walk.
 * Weight vs. zombie (always 10) grows by `grow` per difficulty point up to `max`.
 */
export const UNLOCKS: { kind: MonsterKind; minTime: number; minD: number; minStage?: number; base: number; grow: number; max: number }[] = [
  { kind: 'sprinter', minTime: 45, minD: 1.0, base: 0.6, grow: 0.8, max: 3.5 },
  { kind: 'spitter', minTime: 75, minD: 1.5, base: 0.6, grow: 0.8, max: 3 },
  { kind: 'brute', minTime: 110, minD: 2.0, base: 0.4, grow: 0.6, max: 2.2 },
  { kind: 'bomber', minTime: 0, minD: 0, minStage: 3, base: 0.8, grow: 0.3, max: 1.8 },
  { kind: 'thornback', minTime: 0, minD: 0, minStage: 4, base: 0.5, grow: 0.15, max: 1 },
  { kind: 'drake', minTime: 0, minD: 0, minStage: 8, base: 0.4, grow: 0.1, max: 0.8 },
  { kind: 'aegis', minTime: 0, minD: 0, minStage: 7, base: 0.6, grow: 0.2, max: 1.4 },
];

/**
 * Most of each tough kind alive at once (regular spawns only): a kind at its cap is re-rolled as a zombie
 * or a sprinter, so heavy hitters stay spread out instead of arriving in packs.
 */
export const ALIVE_CAP: Partial<Record<MonsterKind, number>> = { brute: 5, spitter: 8, bomber: 4, thornback: 2, drake: 2, aegis: 3 };

/**
 * Aegis Husk's shield: an arc `shieldR` tiles out, `arc` rad either side of where it faces. It turns toward
 * you at `turn` rad/s (slower while frozen, not at all while slamming), and any bullet that meets it breaks —
 * also bullets aimed at monsters behind it. Rail Cannon shots go through. Poison, Burn and Chain Lightning ignore it.
 */
export const AEGIS = { arc: 1.05, shieldR: 0.95, band: 0.45, turn: 0.55 };

/** After picking a level-up card, monsters, projectiles and the boss stay frozen this long (s). */
export const LEVELUP_GRACE = 1;

/**
 * Experience needed to go from `level` to `level + 1`: 5 × level^1.4, × 0.9 × 0.9 (two 10% cuts) at every level
 * (flat, not compounding — there are many cards to collect). Still grows every level, since later
 * monsters and bosses give more EXP.
 */
export const EXP_DISCOUNT = 0.81;
/**
 * Regular monsters give more level-up EXP the later the stage: × (1 + perStage × (stage − 1)), so stage 7 is × 1.9.
 * Only for levelling: the score still counts each monster's base EXP, so old and new runs compare fairly.
 */
export const MONSTER_EXP = { perStage: 0.15 };
export function expToNext(level: number): number {
  return Math.round(5 * Math.pow(level, 1.4) * EXP_DISCOUNT);
}

/** Final score — must match sr_submit_score on the server. */
export function computeScore(exp: number, seconds: number): number {
  return exp * 10 + Math.floor(seconds);
}
