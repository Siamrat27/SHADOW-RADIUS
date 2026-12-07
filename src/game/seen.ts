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

/** Other things met, by key (e.g. a boss's hidden form). */
export function isSeenKey(key: string): boolean { return load().has(key); }
export function markSeenKey(key: string) { markSeen(key as MonsterKind); }

export function markSeen(kind: MonsterKind) {
  const s = load();
  if (s.has(kind)) return;
  s.add(kind);
  localStorage.setItem(KEY, JSON.stringify([...s]));
}

// Which cards this player has ever picked (for the card list in Game Info). Stored on this device.
const CARD_KEY = 'sr_cards';
let cards: Set<string> | null = null;

function loadCards(): Set<string> {
  if (!cards) {
    try { cards = new Set(JSON.parse(localStorage.getItem(CARD_KEY) ?? '[]')); } catch { cards = new Set(); }
  }
  return cards;
}

export function isCardPicked(id: string): boolean { return loadCards().has(id); }

export function markCardPicked(id: string) {
  const s = loadCards();
  if (s.has(id)) return;
  s.add(id);
  localStorage.setItem(CARD_KEY, JSON.stringify([...s]));
}

// Map events met and Shrine blessings taken (for the Events list in Game Info). Stored on this device.
const EVENT_KEY = 'sr_events';
let events: Set<string> | null = null;

function loadEvents(): Set<string> {
  if (!events) {
    try { events = new Set(JSON.parse(localStorage.getItem(EVENT_KEY) ?? '[]')); } catch { events = new Set(); }
  }
  return events;
}

export function isEventSeen(id: string): boolean { return loadEvents().has(id); }

export function markEventSeen(id: string) {
  const s = loadEvents();
  if (s.has(id)) return;
  s.add(id);
  localStorage.setItem(EVENT_KEY, JSON.stringify([...s]));
}
