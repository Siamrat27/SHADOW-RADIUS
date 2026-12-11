// Developer test mode (admin accounts only): jump straight into a boss fight with custom stats.
// Dev runs never submit scores.
import { BOSS_ROSTER, BossKind, ClassId, PLAYER_BASE } from './config';
import { PERK_ZERO, type PlayerStats } from './card';

/** Every stat a card can change. */
export type DevStats = PlayerStats;

export interface DevOptions {
  /** Boss to fight right away, or null for a normal run from `stage`. */
  boss: BossKind | null;
  /** Roster loop (0 = first time the boss appears; each loop adds HP/ATK). */
  loop: number;
  /** Starting stage for a normal run (boss = null). */
  stage: number;
  god: boolean;
  /** Play the test run under Nightmare rules. */
  nightmare: boolean;
  /** Challenge test: which pair (1-4) to fight, 0 = off. */
  challenge?: number;
  bossHpMult: number;
  stats: DevStats;
  /** Class to play (stats above are Gunner numbers, scaled to it). */
  cls?: ClassId;
}

/** [key, description, short HUD label] */
export const DEV_HOTKEYS: [string, string, string][] = [
  ['G', 'God mode เปิด/ปิด', 'God'],
  ['B', 'เรียกบอสของ Stage นี้ทันที', 'Boss'],
  ['K', 'ฆ่าบอส (ไป Stage ถัดไป) · Sol & Luna เข้า Supernova ก่อน กดซ้ำเพื่อข้าม', 'Kill'],
  ['L', 'Level up +1 (เลือกการ์ด)', 'Lv+1'],
  ['H', 'ฟื้น HP เต็ม', 'Heal'],
  ['X', 'Eclipse Twins: ใช้ Total Eclipse ทันที', 'Eclipse'],
  ['N', 'Supply Drop ตกทันที', 'Supply'],
  ['M', 'เริ่ม Map Event ถัดไป (Blackout → Blood Moon → Golden Wisp)', 'Event'],
  ['J', 'เรียก Shrine ข้างตัว', 'Shrine'],
];

const KEY = 'sr_dev_options';

export function defaultDevOptions(): DevOptions {
  const b = PLAYER_BASE;
  return {
    boss: BOSS_ROSTER[0], loop: 0, stage: 1, god: true, nightmare: false, bossHpMult: 1,
    stats: {
      maxHp: b.hp, dmg: b.dmg, fireRate: b.fireRate, speed: b.speed, multishot: b.multishot, pierce: b.pierce, vision: b.vision,
      dashCooldown: b.dashCooldown, dashDist: b.dashDist, bulletSpeed: b.bulletSpeed, bulletRange: b.bulletRange,
      crit: 0, poison: 0, burn: 0, frost: 0, chain: 0, ...PERK_ZERO,
    },
  };
}

export function loadDevOptions(): DevOptions {
  const d = defaultDevOptions();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s === 'object') return { ...d, ...s, stats: { ...d.stats, ...(s.stats ?? {}) } };
  } catch { /* ignore */ }
  return d;
}

export function saveDevOptions(o: DevOptions) {
  localStorage.setItem(KEY, JSON.stringify(o));
}

/** Stage at which `boss` appears on roster loop `loop`. */
export function stageFor(boss: BossKind, loop: number) {
  return loop * BOSS_ROSTER.length + BOSS_ROSTER.indexOf(boss) + 1;
}
