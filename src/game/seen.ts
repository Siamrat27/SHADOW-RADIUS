// Which monsters this player has met (seen on screen at least once). Stored on this device.
import type { MonsterKind } from './config';

const KEY = 'sr_seen';
let seen: Set<string> | null = null;

function load(): Set<string> {
  if (!seen) {
    try { seen = new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { seen = new Set(); }
  }
  return seen;
}

export function isSeen(kind: MonsterKind): boolean { return load().has(kind); }

export function markSeen(kind: MonsterKind) {
  const s = load();
  if (s.has(kind)) return;
  s.add(kind);
  localStorage.setItem(KEY, JSON.stringify([...s]));
}
