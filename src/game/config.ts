export const TILE = 32; // pixels per tile (world units are tiles)
export const MAP_SIZE = 100;
export const START = { x: 50, y: 50 };

export const PLAYER_BASE = {
  hp: 10,
  speed: 3, // tiles / s
  dmg: 1,
  fireRate: 3, // shots / s
  bulletSpeed: 12, // tiles / s
  bulletRange: 13, // tiles
  vision: 10, // tiles
  radius: 0.35,
  iframes: 0.5, // s of invulnerability after being hit
  dashDist: 1, // tiles
  dashTime: 0.12, // s
  dashCooldown: 2, // s
  multishot: 1,
  pierce: 0,
};

export type MonsterKind = 'zombie' | 'sprinter' | 'brute' | 'spitter' | 'boss';

export interface MonsterDef {
  name: string;
  // The 5 standard stats from the requirement
  speed: number;
  dmg: number;
  hp: number;
  exp: number;
  skill: string | null;
  // Implementation details
  radius: number;
  color: string;
  attackRange: number; // tiles from body edge (melee) or center (ranged)
  windup: number; // s telegraph before an attack lands
  cooldown: number; // s between attacks
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  zombie: { name: 'Zombie', speed: 1, dmg: 1, hp: 5, exp: 1, skill: null, radius: 0.38, color: '#5f8f4c', attackRange: 1, windup: 0.45, cooldown: 1.0 },
  sprinter: { name: 'Sprinter', speed: 5, dmg: 1, hp: 3, exp: 2, skill: 'Dash', radius: 0.32, color: '#d6b43c', attackRange: 1, windup: 0.3, cooldown: 0.9 },
  brute: { name: 'Brute', speed: 0.5, dmg: 3, hp: 20, exp: 5, skill: 'Knockback', radius: 0.66, color: '#8a3f74', attackRange: 1, windup: 0.8, cooldown: 1.6 },
  spitter: { name: 'Spitter', speed: 1.5, dmg: 2, hp: 4, exp: 3, skill: 'Acid Spit', radius: 0.36, color: '#93d94f', attackRange: 5, windup: 0.6, cooldown: 2.2 },
  boss: { name: 'Abomination (BOSS)', speed: 1.3, dmg: 3, hp: 75, exp: 30, skill: 'Slam / Acid Nova / Summon', radius: 1.15, color: '#7a2034', attackRange: 2.8, windup: 1.0, cooldown: 3.2 },
};

/** Boss schedule & skills. HP / EXP grow with each boss you meet. */
export const BOSS = {
  firstAt: 50, // s — first boss appears early
  every: 100, // s after the previous boss dies
  hpGrowth: 0.6, // +60% HP per boss
  expGrowth: 15,
  slamRange: 2.8, slamWindup: 1.0,
  novaWindup: 0.8, novaCount: 12, novaDmg: 2, novaRange: 9,
  summonEvery: 10, summonCount: 3,
  leashDist: 18, // teleports back near the player if left this far behind
  healOnKill: 0.3, // fraction of max HP
};

/** Spawn pacing (d = difficulty). Lower numbers = calmer. */
export const SPAWN = {
  interval: (d: number) => Math.max(0.45, 2.8 / (1 + 0.4 * d)),
  maxAlive: (d: number) => Math.min(110, 8 + 9 * d),
  batch: (d: number) => 1 + Math.floor(d / 2),
  bossAliveFactor: 0.6, // fewer regular monsters while a boss is up
};

/** Sprinter skill: telegraphs (delay) before dashing so the player can react. */
export const SPRINTER_DASH = { triggerRange: 3, telegraph: 0.6, speed: 11, duration: 0.3, recover: 0.5, cooldown: 3 };
export const BRUTE_KNOCKBACK = { dist: 2, time: 0.2 };
export const ACID = { speed: 6, radius: 0.22, maxDist: 6.5 };

export const SPAWN_RING = { min: 11, max: 14 }; // always outside vision (> 10 tiles)

/** Difficulty d = elapsed / timeDiv + distance-from-start / distDiv. */
export const DIFFICULTY = { timeDiv: 60, distDiv: 40 };

/**
 * When special monsters start appearing. A kind spawns only once BOTH the elapsed time (s)
 * and difficulty are reached, so the early game is plain zombies no matter how far you walk.
 * Weight vs. zombie (always 10) grows by `grow` per difficulty point up to `max`.
 */
export const UNLOCKS: { kind: MonsterKind; minTime: number; minD: number; base: number; grow: number; max: number }[] = [
  { kind: 'sprinter', minTime: 45, minD: 1.0, base: 0.6, grow: 0.8, max: 3.5 },
  { kind: 'spitter', minTime: 75, minD: 1.5, base: 0.6, grow: 0.8, max: 3.5 },
  { kind: 'brute', minTime: 110, minD: 2.0, base: 0.4, grow: 0.6, max: 2.5 },
];

/** Experience needed to go from `level` to `level + 1`. */
export function expToNext(level: number): number {
  return Math.round(5 * Math.pow(level, 1.4));
}

/** Final score — must match sr_submit_score on the server. */
export function computeScore(exp: number, seconds: number): number {
  return exp * 10 + Math.floor(seconds);
}
