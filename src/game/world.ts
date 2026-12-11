// Shared types and helpers used by player.ts, monster.ts and boss.ts.
// `World` is the slice of the Game those modules are allowed to touch.
import { BossKind, MonsterKind, PLAYER_BASE } from './config';
import type { Monster } from './monster';
import type { Player } from './player';
import type { FxState } from './bossfx';

export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; }
/** Hostile projectile (Spitter acid, boss orbs). */
export interface Acid { x: number; y: number; vx: number; vy: number; dist: number; maxDist: number; dmg: number; radius: number; color: string;
  /** Lantern Wraith shots: a hit also curses the player. */
  curse?: boolean; }
export interface FloatText { x: number; y: number; text: string; color: string; life: number; }
export interface Banner { text: string; sub: string; color: string; life: number; }
/** A boss coming in. Challenge mode summons a pair: `also` is the second circle. */
export interface Summon { x: number; y: number; t: number; kind?: BossKind; also?: { x: number; y: number; kind: BossKind } }
export interface Point { x: number; y: number; }
/** Ground set alight by an Ember Drake's breath: touching it ignites the player (`dmg` per Ignite tick). */
export interface Flame { x: number; y: number; t: number; max: number; dmg: number; }

export interface World {
  p: Player;
  monsters: Monster[];
  acids: Acid[];
  /** Ember Drake fire on the ground. */
  flames: Flame[];
  particles: Particle[];
  stage: number;
  /** Nightmare mode: tougher monsters and bosses, a boss heals only half. */
  nightmare: boolean;
  /** Boss Rush: bosses back to back, no regular monsters. */
  rush: boolean;
  /** Challenge: Boss Rush with two bosses at once (`boss` is the first one still standing). */
  challenge: boolean;
  gauge: number;
  boss: Monster | null;
  summon: Summon | null;
  shake: number;
  banner: Banner | null;
  /** Visual-only boss effects (rings, cracks, flashes …). */
  fx: FxState;
  /** Max vision this frame (Lantern Wraith darkness); reset to Infinity every frame before monsters update. */
  lightCap: number;
  /** Curse: mirrored movement, no Dash / Rail Cannon for `t` s. */
  cursePlayer(t: number): void;
  hurtPlayer(dmg: number, fromX: number, fromY: number, knockback: boolean): boolean;
  /** Pyre Tyrant ground fire: small damage that ignores (and doesn't give) invulnerability frames. Dash and the item shield avoid it. */
  burnPlayer(dmg: number): void;
  /** Ignite (Ember Drake): burns `dmg` every few s for a while; touching fire again refreshes it. Dash and the item shield avoid it. */
  ignitePlayer(dmg: number): void;
  /** Unavoidable hit (ignores dash / i-frames) that can't take the player below 1 HP. */
  crushPlayer(dmg: number): void;
  spawn(kind: MonsterKind, at?: Point): Monster | null;
  /** Kills `m` the normal way (EXP, boss defeated …). */
  slay(m: Monster): void;
  /** The class skill (E) for classes other than the Gunner (whose Rail Cannon lives in player.ts). */
  castSkill(): void;
  /** Bonus EXP (counts toward level-ups, not in Boss Rush). */
  gainExp(n: number, x: number, y: number): void;
  ringPoint(radius: number): Point | null;
  burst(x: number, y: number, color: string, n?: number): void;
  addText(x: number, y: number, text: string, color: string): void;
}

export const PR = PLAYER_BASE.radius;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
