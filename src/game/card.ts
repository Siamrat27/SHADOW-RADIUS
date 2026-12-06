// Skill cards offered on level up. The full 50-card set from the requirement will live here.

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

export interface Card {
  id: string;
  icon: string;
  name: string;
  desc: string;
  max: number; // how many times it can be stacked
  /** Optional: only offer the card when this returns true. */
  available?(s: PlayerStats & { hp: number }): boolean;
  apply(s: PlayerStats, heal: (n: number) => void): void;
}

export const CARDS: Card[] = [
  { id: 'vision', icon: '👁', name: 'Night Eyes', desc: 'ระยะมองเห็น +2 ช่อง', max: 5, apply: (s) => { s.vision += 2; } },
  { id: 'dmg', icon: '💥', name: 'Heavy Rounds', desc: 'พลังโจมตีกระสุน +1', max: 8, apply: (s) => { s.dmg += 1; } },
  { id: 'firerate', icon: '🔥', name: 'Rapid Fire', desc: 'อัตรายิง +20%', max: 8, apply: (s) => { s.fireRate *= 1.2; } },
  { id: 'bulletspeed', icon: '➶', name: 'Velocity', desc: 'ความเร็วกระสุน +25% และระยะยิง +2', max: 5, apply: (s) => { s.bulletSpeed *= 1.25; s.bulletRange += 2; } },
  { id: 'multishot', icon: '⋔', name: 'Split Shot', desc: 'ยิงเพิ่ม +1 นัดต่อครั้ง (กระจาย)', max: 3, apply: (s) => { s.multishot += 1; } },
  { id: 'pierce', icon: '➹', name: 'Piercing', desc: 'กระสุนทะลุศัตรูได้ +1 ตัว', max: 3, apply: (s) => { s.pierce += 1; } },
  { id: 'speed', icon: '👟', name: 'Swift Feet', desc: 'ความเร็วเคลื่อนที่ +10%', max: 5, apply: (s) => { s.speed *= 1.1; } },
  { id: 'maxhp', icon: '❤', name: 'Vitality', desc: 'HP สูงสุด +3', max: 6, apply: (s) => { s.maxHp += 3; } },
  { id: 'dashcd', icon: '⚡', name: 'Quick Step', desc: 'คูลดาวน์ Dash −20%', max: 3, apply: (s) => { s.dashCooldown *= 0.8; } },
  // only offered when the player is missing HP
  { id: 'heal', icon: '✚', name: 'First Aid', desc: 'ฟื้น HP 50% ของสูงสุด', max: 99, available: (s) => s.hp < s.maxHp, apply: (s, heal) => { heal(Math.ceil(s.maxHp / 2)); } },
];

/** Draws `n` different cards that haven't hit their stack limit and are currently useful. */
export function rollCards(taken: Record<string, number>, player: PlayerStats & { hp: number }, n = 3): Card[] {
  const pool = CARDS.filter((c) => (taken[c.id] ?? 0) < c.max && (!c.available || c.available(player)));
  const out: Card[] = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
