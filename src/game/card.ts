// Skill cards offered on level up. The full 50-card set from the requirement will live here.
import { PLAYER_BASE } from './config';

export interface PlayerStats {
  maxHp: number;
  speed: number;
  dmg: number;
  fireRate: number;
  bulletSpeed: number;
  bulletRange: number;
  vision: number;
  dashCooldown: number;
  multishot: number;
  pierce: number;
}

/**
 * Hard limits for each upgradable stat. A card stops appearing once its stat reaches the cap,
 * and an upgrade never pushes a stat past it. dashCooldown is a minimum (lower = better).
 */
export const STAT_CAPS = {
  maxHp: 38,
  speed: PLAYER_BASE.speed * 1.4, // +40%
  dmg: 8,
  fireRate: 6,
  bulletSpeed: 20,
  bulletRange: 19,
  vision: 16,
  dashCooldown: 0.9, // minimum
  multishot: 4,
  pierce: 3,
};

export interface Card {
  id: string;
  icon: string;
  name: string;
  desc: string;
  /** Optional: only offer the card when this returns true. */
  available?(s: PlayerStats & { hp: number }): boolean;
  apply(s: PlayerStats, heal: (n: number) => void): void;
  /** Current → next value shown on the card, e.g. "3.0 → 3.3 (max 4.2)". */
  preview?(s: PlayerStats): string;
}

type UpStat = Exclude<keyof PlayerStats, 'dashCooldown'>;
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** A card that raises one stat (added or multiplied), clamped to its cap. */
function up(id: string, icon: string, name: string, desc: string, stat: UpStat, f: (v: number) => number, extra?: (s: PlayerStats) => void): Card {
  const cap = STAT_CAPS[stat];
  const next = (s: PlayerStats) => Math.min(cap, f(s[stat]));
  return {
    id, icon, name, desc,
    available: (s) => s[stat] < cap - 1e-6,
    apply: (s) => { s[stat] = Math.max(s[stat], next(s)); extra?.(s); },
    preview: (s) => `${fmt(s[stat])} → ${fmt(next(s))} (max ${fmt(cap)})`,
  };
}

export const CARDS: Card[] = [
  up('vision', '👁', 'Night Eyes', 'ระยะมองเห็น +2 ช่อง', 'vision', (v) => v + 2),
  up('dmg', '💥', 'Heavy Rounds', 'พลังโจมตีกระสุน +1', 'dmg', (v) => v + 1),
  up('firerate', '🔥', 'Rapid Fire', 'อัตรายิง +20%', 'fireRate', (v) => v * 1.2),
  up('bulletspeed', '➶', 'Velocity', 'ความเร็วกระสุน +25% และระยะยิง +2', 'bulletSpeed', (v) => v * 1.25,
    (s) => { s.bulletRange = Math.min(STAT_CAPS.bulletRange, s.bulletRange + 2); }),
  up('multishot', '⋔', 'Split Shot', 'ยิงเพิ่ม +1 นัดต่อครั้ง (กระจาย)', 'multishot', (v) => v + 1),
  up('pierce', '➹', 'Piercing', 'กระสุนทะลุศัตรูได้ +1 ตัว', 'pierce', (v) => v + 1),
  up('speed', '👟', 'Swift Feet', 'ความเร็วเคลื่อนที่ +10%', 'speed', (v) => v + PLAYER_BASE.speed * 0.1),
  up('maxhp', '❤', 'Vitality', 'HP สูงสุด +3', 'maxHp', (v) => v + 3),
  {
    id: 'dashcd', icon: '⚡', name: 'Quick Step', desc: 'คูลดาวน์ Dash −20%',
    available: (s) => s.dashCooldown > STAT_CAPS.dashCooldown + 1e-6,
    apply: (s) => { s.dashCooldown = Math.max(STAT_CAPS.dashCooldown, s.dashCooldown * 0.8); },
    preview: (s) => `${s.dashCooldown.toFixed(2)}s → ${Math.max(STAT_CAPS.dashCooldown, s.dashCooldown * 0.8).toFixed(2)}s (min ${STAT_CAPS.dashCooldown}s)`,
  },
  // only offered when the player is missing HP
  { id: 'heal', icon: '✚', name: 'First Aid', desc: 'ฟื้น HP 50% ของสูงสุด', available: (s) => s.hp < s.maxHp, apply: (s, heal) => { heal(Math.ceil(s.maxHp / 2)); } },
];

/** Draws `n` different cards whose stat isn't capped yet and that are currently useful. */
export function rollCards(player: PlayerStats & { hp: number }, n = 3): Card[] {
  const pool = CARDS.filter((c) => !c.available || c.available(player));
  const out: Card[] = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
