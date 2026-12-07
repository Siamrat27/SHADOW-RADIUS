// Level-up card art: one SVG illustration per card, themed by the card's kind.
import type { CardKind } from './game/card';

/** Colours for each kind of card: main, light, dark. */
export const KIND_THEME: Record<CardKind, { label: string; c: string; c2: string; dk: string }> = {
  fire: { label: 'FIRE', c: '#ff6a1a', c2: '#ffd36a', dk: '#3a1206' },
  poison: { label: 'POISON', c: '#5fdc3a', c2: '#d6ff8a', dk: '#0f2a08' },
  frost: { label: 'FROST', c: '#5cc8ff', c2: '#e2f7ff', dk: '#08223a' },
  lightning: { label: 'LIGHTNING', c: '#ffd23a', c2: '#fffbd0', dk: '#2e2506' },
  offense: { label: 'OFFENSE', c: '#ff4258', c2: '#ffc0c8', dk: '#33080f' },
  mobility: { label: 'MOBILITY', c: '#36d6b8', c2: '#c8fff2', dk: '#06302a' },
  survival: { label: 'SURVIVAL', c: '#ff6b9a', c2: '#ffd6e4', dk: '#3a0a1c' },
  vision: { label: 'VISION', c: '#b48cff', c2: '#ece2ff', dk: '#1e1240' },
};

/** The SVG for a card (falls back to a plain star). */
export function cardArt(id: string, kind: CardKind): string {
  const t = KIND_THEME[kind], g = `g-${id}`, r = `r-${id}`;
  const defs = `<defs>
    <linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.c2}"/><stop offset="1" stop-color="${t.c}"/></linearGradient>
    <radialGradient id="${r}" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="${t.c2}"/><stop offset=".55" stop-color="${t.c}"/><stop offset="1" stop-color="${t.dk}"/></radialGradient>
  </defs>`;
  const G = `url(#${g})`, R = `url(#${r})`, L = t.c2, C = t.c, D = t.dk;
  const body = (ART[id] ?? ART.star)(G, R, L, C, D);
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${defs}${body}</svg>`;
}

type Painter = (G: string, R: string, L: string, C: string, D: string) => string;

/** A bullet pointing right, centred on (x, y). */
const bullet = (x: number, y: number, s: number, G: string, D: string, L: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M-16 -7 H6 Q18 -7 20 0 Q18 7 6 7 H-16 Z" fill="${G}" stroke="${D}" stroke-width="2"/>
    <rect x="-20" y="-8" width="6" height="16" rx="1.5" fill="${D}" stroke="${L}" stroke-width="1.5"/>
    <path d="M-10 -4 H8" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".7"/>
  </g>`;

const ART: Record<string, Painter> = {
  star: (G, _R, _L, _C, D) => `<path d="M50 12 L60 40 L90 40 L66 58 L75 88 L50 70 L25 88 L34 58 L10 40 L40 40Z" fill="${G}" stroke="${D}" stroke-width="3"/>`,

  vision: (G, R, L, C, D) => `
    ${[-60, -30, 0, 30, 60].map((a) => `<line x1="50" y1="50" x2="${50 + Math.sin((a * Math.PI) / 180) * 46}" y2="${50 - Math.cos((a * Math.PI) / 180) * 46}" stroke="${L}" stroke-width="2.5" stroke-linecap="round" opacity=".55"/>`).join('')}
    <path d="M8 54 Q50 14 92 54 Q50 92 8 54Z" fill="${D}" stroke="${G}" stroke-width="4"/>
    <circle cx="50" cy="54" r="20" fill="${R}" stroke="${L}" stroke-width="2"/>
    <ellipse cx="50" cy="54" rx="5" ry="13" fill="${D}"/>
    <circle cx="43" cy="46" r="4.5" fill="#fff"/>
    <path d="M14 54 Q50 24 86 54" fill="none" stroke="${C}" stroke-width="1.5" opacity=".6"/>`,

  dmg: (G, _R, L, C, D) => `
    <circle cx="66" cy="50" r="24" fill="none" stroke="${C}" stroke-width="2" stroke-dasharray="4 5" opacity=".7"/>
    ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="${66 + Math.cos((a * Math.PI) / 180) * 14}" y1="${50 + Math.sin((a * Math.PI) / 180) * 14}" x2="${66 + Math.cos((a * Math.PI) / 180) * 30}" y2="${50 + Math.sin((a * Math.PI) / 180) * 30}" stroke="${L}" stroke-width="3" stroke-linecap="round"/>`).join('')}
    <circle cx="66" cy="50" r="9" fill="#fff" opacity=".9"/>
    ${bullet(38, 50, 1.45, G, D, L)}`,

  firerate: (G, _R, L, _C, D) => `
    ${[24, 50, 76].map((y, i) => `<line x1="${6 + i * 4}" y1="${y}" x2="${30 + i * 4}" y2="${y}" stroke="${L}" stroke-width="3" stroke-linecap="round" opacity=".6"/>`).join('')}
    ${bullet(58, 24, 1, G, D, L)}${bullet(66, 50, 1, G, D, L)}${bullet(58, 76, 1, G, D, L)}`,

  bulletspeed: (G, _R, L, C, D) => `
    ${[30, 42, 58, 70].map((y, i) => `<path d="M${4 + i * 3} ${y} H${44 - (i % 2) * 8}" stroke="${i % 2 ? C : L}" stroke-width="${i % 2 ? 2 : 3}" stroke-linecap="round" opacity=".8"/>`).join('')}
    <path d="M30 50 Q46 34 60 36" fill="none" stroke="${L}" stroke-width="2" opacity=".5"/>
    <path d="M30 50 Q46 66 60 64" fill="none" stroke="${L}" stroke-width="2" opacity=".5"/>
    ${bullet(66, 50, 1.4, G, D, L)}`,

  multishot: (G, _R, L, C, D) => `
    <circle cx="16" cy="50" r="7" fill="${L}"/><circle cx="16" cy="50" r="12" fill="none" stroke="${C}" stroke-width="2" opacity=".7"/>
    ${[-28, 0, 28].map((a) => `<g transform="rotate(${a} 16 50)"><line x1="26" y1="50" x2="54" y2="50" stroke="${L}" stroke-width="2" stroke-dasharray="3 4" opacity=".7"/>${bullet(72, 50, 0.9, G, D, L)}</g>`).join('')}`,

  pierce: (G, R, L, C, D) => `
    ${[34, 58, 82].map((x) => `<ellipse cx="${x}" cy="50" rx="7" ry="20" fill="${D}" stroke="${C}" stroke-width="3"/><ellipse cx="${x}" cy="50" rx="3" ry="8" fill="${R}"/>`).join('')}
    <path d="M6 50 H88" stroke="${L}" stroke-width="5" stroke-linecap="round"/>
    <path d="M86 38 L98 50 L86 62 Z" fill="${G}" stroke="${D}" stroke-width="2"/>
    <path d="M16 50 L6 41 M16 50 L6 59 M24 50 L14 41 M24 50 L14 59" stroke="${L}" stroke-width="3" stroke-linecap="round"/>`,

  speed: (G, _R, L, C, D) => `
    ${[30, 46, 62].map((y, i) => `<line x1="${6 + i * 5}" y1="${y}" x2="${28 + i * 5}" y2="${y}" stroke="${L}" stroke-width="3" stroke-linecap="round" opacity=".7"/>`).join('')}
    <path d="M34 26 Q38 18 48 20 L60 24 Q64 40 76 46 L88 52 Q94 56 92 64 L90 70 H34 Z" fill="${G}" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M34 70 H92" stroke="${D}" stroke-width="6" stroke-linecap="round"/>
    <path d="M48 36 L58 34 M52 44 L62 42" stroke="${D}" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M30 30 Q14 26 18 14 Q28 22 36 24 Z" fill="${L}" stroke="${C}" stroke-width="2"/>`,

  maxhp: (G, R, L, _C, D) => `
    <path d="M50 86 C14 62 8 38 22 26 C34 16 46 22 50 32 C54 22 66 16 78 26 C92 38 86 62 50 86Z" fill="${R}" stroke="${D}" stroke-width="3"/>
    <path d="M28 32 Q34 24 42 28" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".75"/>
    <rect x="44" y="36" width="12" height="32" rx="2" fill="#fff"/><rect x="34" y="46" width="32" height="12" rx="2" fill="#fff"/>
    <circle cx="80" cy="20" r="11" fill="${G}" stroke="${D}" stroke-width="2"/><path d="M80 14 V26 M74 20 H86" stroke="${D}" stroke-width="3" stroke-linecap="round"/>`,

  heal: (G, R, L, _C, D) => `
    <rect x="16" y="28" width="68" height="52" rx="8" fill="${R}" stroke="${D}" stroke-width="3"/>
    <path d="M38 28 V20 Q38 16 42 16 H58 Q62 16 62 20 V28" fill="none" stroke="${L}" stroke-width="4"/>
    <rect x="44" y="38" width="12" height="32" rx="2" fill="#fff"/><rect x="34" y="48" width="32" height="12" rx="2" fill="#fff"/>
    <path d="M22 34 H40" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".5"/>
    ${[[12, 18], [88, 22], [90, 74]].map(([x, y]) => `<path d="M${x} ${y - 6} V${y + 6} M${x - 6} ${y} H${x + 6}" stroke="${G}" stroke-width="3" stroke-linecap="round"/>`).join('')}`,

  dashcd: (G, R, L, C, D) => `
    <circle cx="50" cy="52" r="32" fill="${D}" stroke="${G}" stroke-width="5"/>
    <path d="M50 52 L50 20 A32 32 0 0 1 80 42 Z" fill="${R}" opacity=".85"/>
    <line x1="50" y1="52" x2="50" y2="30" stroke="${L}" stroke-width="4" stroke-linecap="round"/>
    <line x1="50" y1="52" x2="66" y2="60" stroke="${L}" stroke-width="4" stroke-linecap="round"/>
    <circle cx="50" cy="52" r="4" fill="#fff"/>
    <path d="M40 10 H60 M50 10 V18" stroke="${C}" stroke-width="5" stroke-linecap="round"/>
    <path d="M58 64 L70 50 H62 L72 34" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`,

  dashdist: (G, _R, L, C, D) => `
    ${[16, 32, 48].map((x, i) => `<circle cx="${x}" cy="56" r="${8 + i * 2}" fill="${C}" opacity="${0.2 + i * 0.2}"/>`).join('')}
    <path d="M8 56 H70" stroke="${L}" stroke-width="3" stroke-dasharray="6 6" stroke-linecap="round"/>
    <circle cx="74" cy="56" r="14" fill="${G}" stroke="${D}" stroke-width="3"/>
    <circle cx="78" cy="52" r="4" fill="#fff"/>
    <path d="M54 30 Q70 22 90 30" fill="none" stroke="${L}" stroke-width="3" stroke-linecap="round"/>
    <path d="M84 24 L92 31 L82 34" fill="none" stroke="${L}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,

  crit: (G, R, L, C, D) => `
    <circle cx="50" cy="50" r="34" fill="none" stroke="${C}" stroke-width="3"/>
    <circle cx="50" cy="50" r="22" fill="${D}" stroke="${G}" stroke-width="4"/>
    <circle cx="50" cy="50" r="9" fill="${R}" stroke="${L}" stroke-width="2"/>
    <path d="M50 6 V24 M50 76 V94 M6 50 H24 M76 50 H94" stroke="${L}" stroke-width="4" stroke-linecap="round"/>
    <path d="M62 38 L84 16 M76 16 H84 V24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="50" cy="50" r="3" fill="#fff"/>`,

  poison: (G, R, L, C, D) => `
    <path d="M40 10 H60 V30 L78 72 Q82 88 66 88 H34 Q18 88 22 72 L40 30 Z" fill="${D}" stroke="${G}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M30 60 Q50 54 70 60 L76 74 Q78 84 66 84 H34 Q22 84 24 74 Z" fill="${R}"/>
    <rect x="36" y="6" width="28" height="8" rx="2" fill="${C}" stroke="${D}" stroke-width="2"/>
    <circle cx="42" cy="70" r="5" fill="${D}"/><circle cx="58" cy="70" r="5" fill="${D}"/><path d="M46 78 H54" stroke="${D}" stroke-width="3"/>
    <circle cx="36" cy="52" r="3" fill="${L}" opacity=".8"/><circle cx="62" cy="44" r="4" fill="${L}" opacity=".7"/><circle cx="52" cy="36" r="2.5" fill="${L}" opacity=".6"/>
    <path d="M44 34 L36 52" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".4"/>`,

  burn: (G, R, L, C, D) => `
    <path d="M50 94 C24 94 16 72 24 54 C28 44 34 42 34 30 C44 36 46 46 44 54 C52 44 54 28 48 8 C70 20 84 44 80 66 C78 84 66 94 50 94Z" fill="${R}" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M50 90 C36 90 32 78 36 68 C40 60 44 58 44 50 C52 56 54 64 52 70 C58 64 60 56 58 46 C68 56 72 68 68 78 C64 86 58 90 50 90Z" fill="${G}"/>
    <path d="M50 88 C44 88 42 82 44 76 C46 72 50 70 50 66 C56 72 58 80 54 86 Z" fill="#fff" opacity=".85"/>
    <circle cx="22" cy="30" r="2.5" fill="${L}"/><circle cx="80" cy="24" r="2" fill="${L}"/><circle cx="86" cy="44" r="2.5" fill="${C}"/>`,

  frost: (G, _R, L, C, D) => `
    <g stroke-linecap="round">
      ${[0, 60, 120].map((a) => `<g transform="rotate(${a} 50 50)">
        <line x1="50" y1="8" x2="50" y2="92" stroke="${D}" stroke-width="10"/>
        <line x1="50" y1="8" x2="50" y2="92" stroke="${G}" stroke-width="6"/>
        <path d="M40 18 L50 28 L60 18 M40 82 L50 72 L60 82" fill="none" stroke="${L}" stroke-width="4"/>
        <path d="M43 34 L50 40 L57 34 M43 66 L50 60 L57 66" fill="none" stroke="${C}" stroke-width="3"/>
      </g>`).join('')}
    </g>
    <path d="M50 38 L60 50 L50 62 L40 50 Z" fill="#fff" stroke="${C}" stroke-width="2"/>`,

  chain: (G, R, L, C, D) => `
    <circle cx="22" cy="78" r="10" fill="${R}" stroke="${D}" stroke-width="2"/>
    <circle cx="80" cy="24" r="8" fill="${R}" stroke="${D}" stroke-width="2"/>
    <circle cx="84" cy="80" r="7" fill="${R}" stroke="${D}" stroke-width="2"/>
    <path d="M58 6 L30 50 H48 L36 94 L74 40 H54 L70 6 Z" fill="${G}" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M60 12 L40 46" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>
    <path d="M62 44 Q72 34 80 24 M58 60 Q74 66 84 80" fill="none" stroke="${L}" stroke-width="2.5" stroke-dasharray="4 3" opacity=".9"/>
    <path d="M30 56 Q24 66 22 78" fill="none" stroke="${C}" stroke-width="2.5" stroke-dasharray="4 3"/>`,
};
