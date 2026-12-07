// Skill cards offered on level up. The full 50-card set from the requirement will live here.
import { PLAYER_BASE, STATUS } from './config';

export interface PlayerStats {
  maxHp: number;
  speed: number;
  dmg: number;
  fireRate: number;
  bulletSpeed: number;
  bulletRange: number;
  vision: number;
  dashCooldown: number;
  /** Dash length in tiles. */
  dashDist: number;
  multishot: number;
  pierce: number;
  /** Critical chance (0–1): a crit deals ×2. */
  crit: number;
  /** On-hit effect card levels (0 = not owned). */
  poison: number;
  burn: number;
  frost: number;
  chain: number;
}

/**
 * Hard limits for each upgradable stat. A card stops appearing once its stat reaches the cap,
 * and an upgrade never pushes a stat past it. dashCooldown is a minimum (lower = better).
 * Max HP and ATK have no cap.
 */
export const STAT_CAPS = {
  maxHp: Infinity,
  speed: PLAYER_BASE.speed * 1.4, // +40%
  dmg: Infinity,
  fireRate: 6,
  bulletSpeed: 20,
  bulletRange: 19,
  vision: PLAYER_BASE.vision + 2, // more zooms the view out too far
  dashCooldown: 0.9, // minimum
  dashDist: 1.8,
  multishot: 4,
  pierce: 3,
  crit: STATUS.crit.max,
  poison: 3,
  burn: 3,
  frost: 3,
  chain: 3,
};

/** What a card is about; picks its colours and art on the level-up screen. */
export type CardKind = 'fire' | 'poison' | 'frost' | 'lightning' | 'offense' | 'mobility' | 'survival' | 'vision';
export const CARD_KIND: Record<string, CardKind> = {
  burn: 'fire', poison: 'poison', frost: 'frost', chain: 'lightning',
  dmg: 'offense', firerate: 'offense', bulletspeed: 'offense', multishot: 'offense', pierce: 'offense', crit: 'offense',
  speed: 'mobility', dashcd: 'mobility', dashdist: 'mobility',
  maxhp: 'survival', heal: 'survival',
  vision: 'vision',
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
type Perk = 'poison' | 'burn' | 'frost' | 'chain';
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** Per-tick damage of Poison / Burn at a card level, as a fraction of ATK. */
export const dotFrac = (lvl: number) => STATUS.dotBase + STATUS.dotPer * (lvl - 1);

/** A card that unlocks an on-hit effect and makes it stronger each time it's picked again (max 3). */
function perk(id: string, icon: string, name: string, desc: string, stat: Perk, value: (lvl: number) => string): Card {
  const cap = STAT_CAPS[stat];
  return {
    id, icon, name, desc,
    available: (s) => s[stat] < cap,
    apply: (s) => { s[stat] = Math.min(cap, s[stat] + 1); },
    preview: (s) => `${s[stat] ? value(s[stat]) : 'ยังไม่มี'} → ${value(s[stat] + 1)} (Lv ${s[stat] + 1}/${cap})`,
  };
}
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** A card that raises one stat (added or multiplied), clamped to its cap. */
function up(id: string, icon: string, name: string, desc: string, stat: UpStat, f: (v: number) => number,
  extra?: (s: PlayerStats, heal: (n: number) => void, gained: number) => void): Card {
  const cap = STAT_CAPS[stat];
  const next = (s: PlayerStats) => Math.min(cap, f(s[stat]));
  return {
    id, icon, name, desc,
    available: (s) => s[stat] < cap - 1e-6,
    apply: (s, heal) => { const before = s[stat]; s[stat] = Math.max(s[stat], next(s)); extra?.(s, heal, s[stat] - before); },
    preview: (s) => `${fmt(s[stat])} → ${fmt(next(s))}${Number.isFinite(cap) ? ` (max ${fmt(cap)})` : ''}`,
  };
}

export const CARDS: Card[] = [
  up('vision', '👁', 'Night Eyes', 'ระยะมองเห็น +1 ช่อง', 'vision', (v) => v + 1),
  up('dmg', '💥', 'Heavy Rounds', 'พลังโจมตีกระสุน +1', 'dmg', (v) => v + 1),
  up('firerate', '🔥', 'Rapid Fire', 'อัตรายิง +20%', 'fireRate', (v) => v * 1.2),
  up('bulletspeed', '➶', 'Velocity', 'ความเร็วกระสุน +25% และระยะยิง +2', 'bulletSpeed', (v) => v * 1.25,
    (s) => { s.bulletRange = Math.min(STAT_CAPS.bulletRange, s.bulletRange + 2); }),
  {
    ...up('multishot', '⋔', 'Split Shot', 'ยิงเพิ่ม +1 นัดต่อครั้ง (กระจาย) แต่ดาเมจทุกนัด −20%', 'multishot', (v) => v + 1),
    preview: (s) => {
      const per = (n: number) => fmt(Math.round(s.dmg * PLAYER_BASE.splitFalloff ** (n - 1) * 10) / 10);
      const n = s.multishot, m = Math.min(STAT_CAPS.multishot, n + 1);
      return `${n}×${per(n)} → ${m}×${per(m)} (max ${STAT_CAPS.multishot} นัด)`;
    },
  },
  up('pierce', '➹', 'Piercing', 'กระสุนทะลุศัตรูได้ +1 ตัว', 'pierce', (v) => v + 1),
  up('speed', '👟', 'Swift Feet', 'ความเร็วเคลื่อนที่ +10%', 'speed', (v) => v + PLAYER_BASE.speed * 0.1),
  // the extra max HP comes filled: current HP rises by the same amount
  up('maxhp', '❤', 'Vitality', 'HP สูงสุด +5 และ HP ปัจจุบัน +5', 'maxHp', (v) => v + 5, (_s, heal, gained) => heal(gained)),
  {
    id: 'dashcd', icon: '⚡', name: 'Quick Step', desc: 'คูลดาวน์ Dash −20%',
    available: (s) => s.dashCooldown > STAT_CAPS.dashCooldown + 1e-6,
    apply: (s) => { s.dashCooldown = Math.max(STAT_CAPS.dashCooldown, s.dashCooldown * 0.8); },
    preview: (s) => `${s.dashCooldown.toFixed(2)}s → ${Math.max(STAT_CAPS.dashCooldown, s.dashCooldown * 0.8).toFixed(2)}s (min ${STAT_CAPS.dashCooldown}s)`,
  },
  {
    id: 'crit', icon: '🎯', name: 'Critical Eye', desc: 'โอกาสคริติคอล +5% (คริ = ดาเมจ ×2)',
    available: (s) => s.crit < STAT_CAPS.crit - 1e-6,
    apply: (s) => { s.crit = Math.min(STAT_CAPS.crit, Math.round((s.crit + STATUS.crit.per) * 100) / 100); },
    preview: (s) => `${pct(s.crit)} → ${pct(Math.min(STAT_CAPS.crit, s.crit + STATUS.crit.per))} (max ${pct(STAT_CAPS.crit)})`,
  },
  perk('poison', '☠', 'Venom Rounds', 'กระสุนติดพิษ: ดาเมจทุก 2 วิ นาน 10 วิ · ซ้อนได้ 3 ชั้น', 'poison', (l) => `${pct(dotFrac(l))} ATK/2วิ`),
  perk('burn', '🔥', 'Incendiary Rounds', 'กระสุนติดไฟ: ดาเมจทุก 2 วิ นาน 10 วิ · ตายแล้วไฟลามไปตัวข้างๆ', 'burn', (l) => `${pct(dotFrac(l))} ATK/2วิ`),
  perk('frost', '❄', 'Frost Rounds', 'ยิงโดนแล้วศัตรูเคลื่อนที่ช้าลง 2 วิ (บอสโดนครึ่งเดียว)', 'frost', (l) => `ช้าลง ${pct(STATUS.frost.base + STATUS.frost.per * (l - 1))}`),
  perk('chain', '⚡', 'Chain Lightning', 'ยิงโดนมีโอกาสปล่อยสายฟ้าไปศัตรูใกล้ๆ 2 ตัว (ดาเมจ 50%)', 'chain', (l) => `โอกาส ${pct(STATUS.chain.base + STATUS.chain.per * (l - 1))}`),
  up('dashdist', '💨', 'Long Dash', 'ระยะ Dash +0.1 ช่อง', 'dashDist', (v) => Math.round((v + 0.1) * 10) / 10),
  // only offered when the player is missing HP
  { id: 'heal', icon: '✚', name: 'First Aid', desc: 'ฟื้น HP 50% ของสูงสุด', available: (s) => s.hp < s.maxHp, apply: (s, heal) => { heal(Math.ceil(s.maxHp / 2)); } },
];

/**
 * How strongly a card you've picked less often is favoured: each pick it trails the
 * most-picked upgrade adds this much weight (base weight 1). Never a guarantee.
 * e.g. picks HP 2, ATK 3, Speed 0 → weights HP 1.8, ATK 1, Speed 3.4.
 */
const CATCH_UP = 0.8;

/**
 * Draws `n` different cards whose stat isn't capped yet and that are currently useful.
 * `taken` = how many times each card was picked this run; stats you've neglected show up more,
 * so a run drifts toward a balanced build instead of one stat over and over.
 */
export function rollCards(player: PlayerStats & { hp: number }, taken: Record<string, number>, n = 3, noHeal = false): Card[] {
  const pool = CARDS.filter((c) => (!c.available || c.available(player)) && !(noHeal && c.id === 'heal'));
  const upgrades = pool.filter((c) => c.id !== 'heal');
  const most = Math.max(0, ...upgrades.map((c) => taken[c.id] ?? 0));
  const weight = (c: Card) => {
    if (c.id === 'heal') return 0.5 + 2.5 * (1 - player.hp / player.maxHp); // more likely the more HP you're missing
    return 1 + CATCH_UP * (most - (taken[c.id] ?? 0));
  };
  const out: Card[] = [];
  while (out.length < n && pool.length) {
    let r = Math.random() * pool.reduce((s, c) => s + weight(c), 0);
    let i = 0;
    while (i < pool.length - 1 && (r -= weight(pool[i])) > 0) i++;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
