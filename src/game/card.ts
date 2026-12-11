// Skill cards offered on level up.
// Rarity: Common cards are the normal step; a Rare copy of a card does two steps at once (e.g. Vitality +5 → +10).
// Legendary cards are the evolutions (two maxed cards that combine) and Second Wind.
import { ClassId, NIGHTMARE, PERKS, PLAYER_BASE, STATUS } from './config';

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
  // ---- newer cards: their level (0 = not owned)
  ricochet: number; explosive: number; homing: number; overheat: number;
  capacitor: number; splitRail: number; scorchRail: number; battery: number;
  phaseDash: number; frostTrail: number; afterimage: number; doubleDash: number;
  barrier: number; secondWind: number; thorns: number; leech: number;
  flare: number; searing: number; mark: number;
  orbit: number; drone: number; familiar: number;
  // ---- evolutions (Legendary, 0 / 1)
  plague: number; shatter: number; lancer: number; storm: number; blink: number; bulwark: number;
}

/** The newer card levels, all at 0 (spread into a fresh player / dev defaults). */
export const PERK_ZERO = {
  ricochet: 0, explosive: 0, homing: 0, overheat: 0, capacitor: 0, splitRail: 0, scorchRail: 0, battery: 0,
  phaseDash: 0, frostTrail: 0, afterimage: 0, doubleDash: 0, barrier: 0, secondWind: 0, thorns: 0, leech: 0,
  flare: 0, searing: 0, mark: 0, orbit: 0, drone: 0, familiar: 0,
  plague: 0, shatter: 0, lancer: 0, storm: 0, blink: 0, bulwark: 0,
};

/**
 * Hard limits for each upgradable stat. A card stops appearing once its stat reaches the cap,
 * and an upgrade never pushes a stat past it. dashCooldown is a minimum (lower = better).
 * Max HP and ATK have no cap.
 */
export const STAT_CAPS: Record<keyof PlayerStats, number> = {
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
  poison: 3, burn: 3, frost: 3, chain: 3,
  ricochet: 3, explosive: 3, homing: 2, overheat: 2,
  capacitor: 3, splitRail: 1, scorchRail: 1, battery: 2,
  phaseDash: 2, frostTrail: 1, afterimage: 1, doubleDash: 1,
  barrier: 2, secondWind: 1, thorns: 2, leech: 2,
  flare: 2, searing: 2, mark: 1,
  orbit: 3, drone: 2, familiar: 1,
  plague: 1, shatter: 1, lancer: 1, storm: 1, blink: 1, bulwark: 1,
};

/** What a card is about; picks its colours and art on the level-up screen. */
export type CardKind = 'fire' | 'poison' | 'frost' | 'lightning' | 'offense' | 'rail' | 'mobility' | 'survival' | 'vision' | 'summon' | 'legendary' | 'shrine';
export type Rarity = 'common' | 'rare' | 'legendary';

/** A card as offered on screen (a Rare one is a Common card that does two steps). */
export interface Card {
  id: string;
  name: string;
  desc: string;
  kind: CardKind;
  rarity: Rarity;
  apply(s: PlayerStats, heal: (n: number) => void): void;
  /** Current → new value shown on the card, e.g. "3.0 → 3.6 (max 6)". */
  preview?(s: PlayerStats): string;
}

/** A player as the cards see it: stats, HP, and (in a game) the class and its card caps. */
type S = PlayerStats & { hp: number; cls?: ClassId; caps?: Record<keyof PlayerStats, number> };
/** The cap of `k` for this player's class (Gunner caps outside a game). */
const C = (s: PlayerStats & { caps?: Record<keyof PlayerStats, number> }, k: keyof PlayerStats) => s.caps?.[k] ?? STAT_CAPS[k];
interface CardDef {
  id: string;
  name: string;
  kind: CardKind;
  /** Description for `k` steps (1 = Common, 2 = Rare). */
  text: (k: number) => string;
  legendary?: boolean;
  /** Not offered in Nightmare. */
  noNightmare?: boolean;
  available(s: S): boolean;
  /** One step. */
  step(s: PlayerStats, heal: (n: number) => void): void;
  /** The value the preview shows, and the cap note after it. */
  show?(s: PlayerStats): string;
  cap?(s: PlayerStats & { caps?: Record<keyof PlayerStats, number> }): string | undefined;
  /** Only offered to these classes. */
  only?: ClassId[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
/** Per-tick damage of Poison / Burn at a card level, as a fraction of ATK. */
export const dotFrac = (lvl: number) => STATUS.dotBase + STATUS.dotPer * (lvl - 1);

type Num = keyof PlayerStats;
/** A card that raises one stat (added or multiplied), clamped to its cap. */
function up(id: string, name: string, kind: CardKind, text: (k: number) => string, stat: Num, f: (v: number) => number,
  extra?: (s: PlayerStats, heal: (n: number) => void, gained: number) => void): CardDef {
  return {
    id, name, kind, text,
    available: (s) => s[stat] < C(s, stat) - 1e-6,
    step: (s, heal) => { const before = s[stat]; s[stat] = Math.max(s[stat], Math.min(C(s, stat), f(s[stat]))); extra?.(s, heal, s[stat] - before); },
    show: (s) => fmt(s[stat]),
    cap: (s) => (Number.isFinite(C(s, stat)) ? `max ${fmt(C(s, stat))}` : undefined),
  };
}
/** A card with levels 1..cap (an effect that gets stronger each pick). `value` describes a level for the preview. */
function lvl(id: string, name: string, kind: CardKind, text: (k: number) => string, stat: Num, value?: (l: number) => string,
  more?: Partial<CardDef>): CardDef {
  return {
    id, name, kind, text,
    available: (s) => s[stat] < C(s, stat),
    step: (s) => { s[stat] = Math.min(C(s, stat), s[stat] + 1); },
    show: (s) => (s[stat] ? (value ? value(s[stat]) : `Lv ${s[stat]}`) : 'ยังไม่มี'),
    cap: (s) => (C(s, stat) > 1 ? `Lv max ${C(s, stat)}` : undefined),
    ...more,
  };
}
const x2 = (k: number, a: number) => fmt(Math.round(a * k * 100) / 100);

const DEFS: CardDef[] = [
  // ---------------------------------------------------------------- stats
  up('vision', 'Night Eyes', 'vision', (k) => `ระยะมองเห็น +${k} ช่อง`, 'vision', (v) => v + 1),
  up('dmg', 'Heavy Rounds', 'offense', (k) => `พลังโจมตีกระสุน +${k}`, 'dmg', (v) => v + 1),
  up('firerate', 'Rapid Fire', 'offense', (k) => `อัตรายิง +${k === 1 ? 20 : 44}%`, 'fireRate', (v) => v * 1.2),
  up('bulletspeed', 'Velocity', 'offense', (k) => `ความเร็วกระสุน +${k === 1 ? 25 : 56}% และระยะยิง +${2 * k}`, 'bulletSpeed', (v) => v * 1.25,
    (s) => { s.bulletRange = Math.min(C(s, 'bulletRange'), s.bulletRange + 2); }),
  {
    ...up('multishot', 'Split Shot', 'offense', (k) => `ยิงเพิ่ม +${k} นัดต่อครั้ง (กระจาย) แต่ดาเมจทุกนัด −20% ต่อนัดที่เพิ่ม`, 'multishot', (v) => v + 1),
    show: (s) => `${s.multishot}×${fmt(Math.round(s.dmg * PLAYER_BASE.splitFalloff ** (s.multishot - 1) * 10) / 10)}`,
    cap: (s) => `max ${C(s, 'multishot')} นัด`,
  },
  up('pierce', 'Piercing', 'offense', (k) => `กระสุนทะลุศัตรูได้ +${k} ตัว`, 'pierce', (v) => v + 1),
  up('speed', 'Swift Feet', 'mobility', (k) => `ความเร็วเคลื่อนที่ +${10 * k}%`, 'speed', (v) => v + PLAYER_BASE.speed * 0.1),
  // the extra max HP comes filled: current HP rises by the same amount
  up('maxhp', 'Vitality', 'survival', (k) => `HP สูงสุด +${5 * k} และ HP ปัจจุบัน +${5 * k}`, 'maxHp', (v) => v + 5, (_s, heal, gained) => heal(gained)),
  {
    id: 'dashcd', name: 'Quick Step', kind: 'mobility', text: (k) => `คูลดาวน์ Dash −${k === 1 ? 20 : 36}%`,
    available: (s) => s.dashCooldown > C(s, 'dashCooldown') + 1e-6,
    step: (s) => { s.dashCooldown = Math.max(C(s, 'dashCooldown'), s.dashCooldown * 0.8); },
    show: (s) => `${s.dashCooldown.toFixed(2)}s`, cap: (s) => `min ${fmt(C(s, 'dashCooldown'))}s`,
  },
  {
    id: 'crit', name: 'Critical Eye', kind: 'offense', text: (k) => `โอกาสคริติคอล +${5 * k}% (คริ = ดาเมจ ×2)`,
    available: (s) => s.crit < C(s, 'crit') - 1e-6,
    step: (s) => { s.crit = Math.min(C(s, 'crit'), Math.round((s.crit + STATUS.crit.per) * 100) / 100); },
    show: (s) => pct(s.crit), cap: (s) => `max ${pct(C(s, 'crit'))}`,
  },
  up('dashdist', 'Long Dash', 'mobility', (k) => `ระยะ Dash +${x2(k, 0.1)} ช่อง`, 'dashDist', (v) => Math.round((v + 0.1) * 10) / 10),
  // only offered when the player is missing HP
  {
    id: 'heal', name: 'First Aid', kind: 'survival', text: (k) => (k === 1 ? 'ฟื้น HP 50% ของสูงสุด' : 'ฟื้น HP เต็ม'),
    available: (s) => s.hp < s.maxHp, step: (s, heal) => heal(Math.ceil(s.maxHp / 2)),
  },
  // ---------------------------------------------------------------- elements
  lvl('poison', 'Venom Rounds', 'poison', (k) => `กระสุนติดพิษ ดาเมจต่อเนื่อง ซ้อนได้ 3 ชั้น${k > 1 ? ' · +2 Lv' : ''}`, 'poison', (l) => `${pct(dotFrac(l))} ATK/2วิ`),
  lvl('burn', 'Incendiary Rounds', 'fire', (k) => `กระสุนติดไฟ ดาเมจต่อเนื่อง ตายแล้วไฟลามไปตัวข้างๆ${k > 1 ? ' · +2 Lv' : ''}`, 'burn', (l) => `${pct(dotFrac(l))} ATK/2วิ`),
  lvl('frost', 'Frost Rounds', 'frost', (k) => `ยิงโดนแล้วศัตรูช้าลง (บอสโดนครึ่งเดียว)${k > 1 ? ' · +2 Lv' : ''}`, 'frost', (l) => `ช้าลง ${pct(STATUS.frost.base + STATUS.frost.per * (l - 1))}`),
  lvl('chain', 'Chain Lightning', 'lightning', (k) => `ยิงโดนมีโอกาสปล่อยสายฟ้าไปศัตรูใกล้ๆ 2 ตัว${k > 1 ? ' · +2 Lv' : ''}`, 'chain', (l) => `โอกาส ${pct(STATUS.chain.base + STATUS.chain.per * (l - 1))}`),
  // ---------------------------------------------------------------- offense
  lvl('ricochet', 'Ricochet', 'offense', (k) => `กระสุนเด้งต่อไปโดนศัตรูตัวใกล้ +${k} ครั้ง`, 'ricochet', (l) => `เด้ง ${l} ครั้ง`),
  lvl('explosive', 'Explosive Rounds', 'offense', (k) => `ศัตรูที่ตายจะระเบิดโดนตัวรอบข้าง${k > 1 ? ' · +2 Lv' : ''}`, 'explosive',
    (l) => `${pct(PERKS.explosive.mult + PERKS.explosive.multPer * (l - 1))} ATK`),
  lvl('homing', 'Homing', 'offense', (k) => `กระสุนเลี้ยวเข้าหาศัตรู${k > 1 ? ' แรงขึ้นมาก' : ''}`, 'homing'),
  lvl('overheat', 'Overheat', 'offense', (k) => `กดยิงค้างนานๆ ยิงเร็วขึ้นเรื่อยๆ${k > 1 ? ' · +2 Lv' : ''}`, 'overheat', (l) => `สูงสุด +${pct(PERKS.overheat.per * l)}`),
  // ---------------------------------------------------------------- rail cannon
  lvl('capacitor', 'Capacitor', 'rail', (k) => `คูลดาวน์สกิล E −${k === 1 ? 20 : 36}%`, 'capacitor', (l) => `×${fmt(Math.round(PERKS.capacitor ** l * 100) / 100)}`),
  lvl('splitrail', 'Split Rail', 'rail', () => 'Rail Cannon ยิงแตกเป็น 3 ลำแบบพัด', 'splitRail', undefined, { only: ['gunner'] }),
  lvl('scorchrail', 'Scorched Rail', 'rail', () => 'ทางที่ Rail Cannon วิ่งผ่านลุกเป็นไฟ', 'scorchRail', undefined, { only: ['gunner'] }),
  lvl('battery', 'Soul Battery', 'rail', (k) => `ฆ่าศัตรูแล้วลดคูลดาวน์สกิล E ${x2(k, PERKS.battery)} วิ`, 'battery', (l) => `−${fmt(PERKS.battery * l)} วิ/ตัว`),
  // ---------------------------------------------------------------- mobility
  lvl('phasedash', 'Phase Dash', 'mobility', (k) => `Dash ทะลุศัตรูแล้วทำดาเมจ${k > 1 ? ' · +2 Lv' : ''}`, 'phaseDash', (l) => `${PERKS.phase.mult * l}× ATK`),
  lvl('frosttrail', 'Frost Trail', 'mobility', () => 'Dash ทิ้งทางน้ำแข็งที่ทำให้ศัตรูช้าลง', 'frostTrail'),
  lvl('afterimage', 'Afterimage', 'mobility', () => 'Dash แล้วทิ้งเงาล่อให้มอนสเตอร์ไล่ตามแทนคุณ', 'afterimage'),
  lvl('doubledash', 'Double Dash', 'mobility', () => `Dash ได้ 2 ครั้งติดกัน (Dash สำรองฟื้นช้ากว่าปกติ ×${PERKS.doubleDash.reserveMult})`, 'doubleDash'),
  // ---------------------------------------------------------------- survival
  lvl('barrier', 'Barrier', 'survival', (k) => `โล่กันการโดนตี 1 ครั้ง ฟื้นเองเรื่อยๆ${k > 1 ? ' (ฟื้นเร็วขึ้น)' : ''}`, 'barrier', (l) => `ฟื้นทุก ${PERKS.barrier.recharge[l - 1]} วิ`),
  lvl('thorns', 'Thorns', 'survival', (k) => `โดนตีแล้วยิงหนามออกรอบตัว${k > 1 ? ' · +2 Lv' : ''}`, 'thorns', (l) => `${PERKS.thorns.count + PERKS.thorns.per * (l - 1)} หนาม`),
  lvl('leech', 'Leech', 'survival', (k) => `ฆ่าศัตรูครบจำนวนแล้วฟื้น HP 1${k > 1 ? ' (ถี่ขึ้น)' : ''}`, 'leech', (l) => `ทุก ${PERKS.leech.kills[l - 1]} ตัว`),
  // ---------------------------------------------------------------- vision
  lvl('flare', 'Flare', 'vision', (k) => `ยิงพลุส่องสว่างไปข้างหน้าอัตโนมัติ${k > 1 ? ' (ถี่ขึ้น)' : ''}`, 'flare', (l) => `ทุก ${PERKS.flare.every[l - 1]} วิ`),
  lvl('searing', 'Searing Light', 'vision', (k) => `ศัตรูที่ขอบแสงโดนเผาทีละน้อย${k > 1 ? ' · +2 Lv' : ''}`, 'searing', (l) => `${pct(PERKS.searing.mult * l)} ATK/วิ`),
  lvl('mark', "Hunter's Mark", 'vision', () => `ศัตรูที่เพิ่งเดินเข้าแสงรับดาเมจ +${pct(PERKS.mark.mult - 1)} ชั่วครู่`, 'mark'),
  // ---------------------------------------------------------------- summons
  lvl('orbit', 'Orbit Blades', 'summon', (k) => `ใบมีดลอยวนรอบตัว เฉือนศัตรูที่เข้าใกล้ (+${k} ใบ)`, 'orbit', (l) => `${l + 1} ใบ`),
  lvl('drone', 'Drone', 'summon', (k) => `โดรนยิงศัตรูตัวที่ใกล้ที่สุดให้เอง${k > 1 ? ' · +2 Lv' : ''}`, 'drone', (l) => `ยิงทุก ${PERKS.drone.every[l - 1]} วิ`),
  lvl('familiar', 'Wisp Familiar', 'summon', () => 'ดวงไฟติดตัว ขยายวงแสงและยิงศัตรูให้', 'familiar'),
  // ---------------------------------------------------------------- Legendary
  lvl('secondwind', 'Second Wind', 'legendary', () => `ตายแล้วฟื้นด้วย HP ${pct(PERKS.secondWind)} ได้ 1 ครั้งต่อด่าน`, 'secondWind', undefined, { legendary: true }),
  evo('plague', 'Plague Fire', 'Venom + Incendiary', 'พิษและไฟทำดาเมจถี่ขึ้นเท่าตัว และพิษลามเมื่อศัตรูตาย',
    (s) => s.poison >= C(s, 'poison') && s.burn >= C(s, 'burn')),
  evo('shatter', 'Shatter Storm', 'Frost + Chain', 'สายฟ้าลามบ่อยขึ้น และศัตรูที่ติดน้ำแข็งโดนสายฟ้าจะแตกระเบิด',
    (s) => s.frost >= C(s, 'frost') && s.chain >= C(s, 'chain')),
  evo('lancer', 'Lancer', 'Piercing + Velocity', `กระสุนทุกนัดที่ ${PERKS.lancer.every} กลายเป็นลำแสง Rail ลำเล็ก`,
    (s) => s.pierce >= C(s, 'pierce') && s.bulletSpeed >= C(s, 'bulletSpeed') - 1e-6),
  evo('storm', 'Storm of Blades', 'Split Shot + Critical', `คริแล้วกระสุนแตกเป็น ${PERKS.storm.shards} เศษพุ่งไปรอบๆ`,
    (s) => s.multishot >= C(s, 'multishot') && s.crit >= C(s, 'crit') - 1e-6),
  evo('blink', 'Blink', 'Quick Step + Long Dash', 'Dash กลายเป็นวาร์ป ไกลขึ้นและอมตะนานขึ้น',
    (s) => s.dashCooldown <= C(s, 'dashCooldown') + 1e-6 && s.dashDist >= C(s, 'dashDist') - 1e-6),
  evo('bulwark', 'Bulwark', 'Vitality ×5 + Barrier', 'โล่ Barrier ฟื้นเร็วขึ้นเท่าตัว และกันได้ 2 ครั้ง',
    (s) => s.maxHp >= PLAYER_BASE.hp + 25 && s.barrier >= 1),
];

/** An evolution: shows up (Legendary) once both cards in `recipe` are maxed. */
function evo(id: Num & string, name: string, recipe: string, desc: string, ready: (s: S) => boolean): CardDef {
  return {
    id, name, kind: 'legendary', legendary: true, text: () => `${recipe} → ${desc}`,
    available: (s) => !s[id] && ready(s),
    step: (s) => { s[id] = 1; },
  };
}

/** Applies `n` different random upgrades as Rare (two steps where possible); returns their names. For the Shrine. */
export function randomRares(player: S, n: number, nightmare: boolean, heal: (h: number) => void): string[] {
  const pool = DEFS.filter((d) => !d.legendary && d.id !== 'heal' && d.available(player) && !(nightmare && d.noNightmare) && (!d.only || d.only.includes(player.cls ?? 'gunner')));
  const out: string[] = [];
  while (out.length < n && pool.length) {
    const d = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    d.step(player, heal);
    if (d.available(player)) d.step(player, heal);
    out.push(d.name);
  }
  return out;
}

/** The perk cards' names by stat key (for the dev menu). */
export const PERK_NAMES = Object.fromEntries(Object.keys(PERK_ZERO).map((k) => [k, DEFS.find((d) => d.id === k.toLowerCase())?.name ?? k])) as Record<keyof typeof PERK_ZERO, string>;

/** Every card, for the card list in Game Info (text at one step; evolutions include their recipe). */
export const CARD_INFO: { id: string; name: string; kind: CardKind; desc: string }[] = DEFS.map((d) => ({ id: d.id, name: d.name, kind: d.kind, desc: d.text(1) }));

/** Every card id → its kind (for the art). */
export const CARD_KIND: Record<string, CardKind> = Object.fromEntries(DEFS.map((d) => [d.id, d.kind]));
const isEvo = (d: CardDef) => d.kind === 'legendary' && d.id !== 'secondwind';

/** Builds what goes on screen: `k` = 1 (Common / Legendary) or 2 (Rare: two steps). */
function make(d: CardDef, k: number): Card {
  const rarity: Rarity = d.legendary ? 'legendary' : k > 1 ? 'rare' : 'common';
  const apply = (s: PlayerStats, heal: (n: number) => void) => { for (let i = 0; i < k; i++) d.step(s, heal); };
  return {
    id: d.id, name: d.name, kind: d.kind, rarity, desc: d.text(k), apply,
    preview: d.show ? (s) => {
      const after = { ...s };
      apply(after, () => {});
      return `${d.show!(s)} → ${d.show!(after)}${d.cap?.(s) ? ` (${d.cap(s)})` : ''}`;
    } : undefined,
  };
}

/**
 * How strongly a card you've picked less often is favoured: each pick it trails the
 * most-picked upgrade adds this much weight (base weight 1). Never a guarantee.
 */
const CATCH_UP = 0.8;
/** Chance a card comes as Rare (two steps), growing a little each stage. */
const rareChance = (stage: number, nightmare = false) => nightmare
  ? Math.min(NIGHTMARE.rare.max, NIGHTMARE.rare.base + NIGHTMARE.rare.grow * (stage - 1))
  : Math.min(0.3, 0.12 + 0.02 * (stage - 1));

/**
 * Draws `n` different cards that are currently useful. Stats you've neglected show up more,
 * an evolution that's ready usually takes one slot, and some cards come as Rare.
 */
export function rollCards(player: S, taken: Record<string, number>, n: number, opt: { nightmare: boolean; stage: number }): Card[] {
  const ok = (d: CardDef) => d.available(player) && !(opt.nightmare && d.noNightmare) && (!d.only || d.only.includes(player.cls ?? 'gunner'));
  const evos = DEFS.filter((d) => isEvo(d) && ok(d));
  const pool = DEFS.filter((d) => !isEvo(d) && ok(d));
  const upgrades = pool.filter((d) => d.id !== 'heal');
  const most = Math.max(0, ...upgrades.map((d) => taken[d.id] ?? 0));
  const weight = (d: CardDef) => {
    if (d.id === 'heal') return 0.5 + 2.5 * (1 - player.hp / player.maxHp); // more likely the more HP you're missing
    if (d.id === 'secondwind') return opt.nightmare ? NIGHTMARE.secondWind : 0.35;
    return 1 + CATCH_UP * (most - (taken[d.id] ?? 0));
  };
  const out: Card[] = [];
  if (evos.length && Math.random() < (opt.nightmare ? NIGHTMARE.evoChance : 0.7)) {
    out.push(make(evos.splice(Math.floor(Math.random() * evos.length), 1)[0], 1));
    if (opt.nightmare && evos.length && Math.random() < NIGHTMARE.evoTwo) out.push(make(evos[Math.floor(Math.random() * evos.length)], 1)); // Nightmare: a second one
  }
  while (out.length < n && pool.length) {
    let r = Math.random() * pool.reduce((s, d) => s + weight(d), 0);
    let i = 0;
    while (i < pool.length - 1 && (r -= weight(pool[i])) > 0) i++;
    const d = pool.splice(i, 1)[0];
    // Rare = two steps at once; only if a second step is still possible
    let k = 1;
    if (!d.legendary && Math.random() < rareChance(opt.stage, opt.nightmare)) {
      const after = { ...player } as S;
      d.step(after, (h) => { after.hp = Math.min(after.maxHp, after.hp + h); });
      if (d.available(after) || d.id === 'heal') k = 2;
    }
    out.push(make(d, k));
  }
  return out;
}
