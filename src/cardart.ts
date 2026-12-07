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
  rail: { label: 'SKILL E', c: '#3d7bff', c2: '#bfe0ff', dk: '#0a1638' },
  summon: { label: 'SUMMON', c: '#c9d2e3', c2: '#ffffff', dk: '#262a33' },
  legendary: { label: 'LEGENDARY', c: '#ffc23a', c2: '#fff1b0', dk: '#3a2706' },
  shrine: { label: 'SHRINE', c: '#4fd1c5', c2: '#d6fff9', dk: '#082624' },
};

/** The SVG for a card (falls back to a plain star). */
export function cardArt(id: string, kind: CardKind): string {
  const t = KIND_THEME[kind], g = `g-${id}`, r = `r-${id}`;
  const defs = `<defs>
    <linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.c2}"/><stop offset="1" stop-color="${t.c}"/></linearGradient>
    <radialGradient id="${r}" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="${t.c2}"/><stop offset=".55" stop-color="${t.c}"/><stop offset="1" stop-color="${t.dk}"/></radialGradient>
  </defs>`;
  const G = `url(#${g})`, R = `url(#${r})`, L = t.c2, C = t.c, D = t.dk;
  const body = (ART[id] ?? ART[SHRINE_ART[id]] ?? ART.star)(G, R, L, C, D);
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${defs}${body}</svg>`;
}

/** Shrine blessings reuse a card's picture in the Shrine's colours. */
const SHRINE_ART: Record<string, string> = {
  sh_blood: 'leech', sh_glass: 'crit', sh_iron: 'barrier', sh_hunter: 'mark', sh_wild: 'firerate',
  sh_gamble: 'storm', sh_swift: 'dashcd', sh_phantom: 'secondwind', sh_moon: 'heal', sh_rail: 'capacitor',
};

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

  ricochet: (G, R, L, C, D) => `
    <path d="M10 82 L46 30 L72 74 L92 22" fill="none" stroke="${L}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round"/>
    ${[[46, 30], [72, 74]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10" fill="${R}" stroke="${D}" stroke-width="2"/><circle cx="${x}" cy="${y}" r="15" fill="none" stroke="${C}" stroke-width="2" opacity=".6"/>`).join('')}
    <g transform="rotate(-68 86 30)">${bullet(86, 30, 0.8, G, D, L)}</g>`,

  explosive: (G, R, L, C, D) => `
    <path d="M50 8 L58 32 L84 18 L70 42 L94 52 L68 60 L80 86 L56 70 L46 94 L40 68 L14 80 L30 58 L6 46 L32 40 L20 16 L44 30 Z" fill="${R}" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="50" cy="51" r="14" fill="${G}"/><circle cx="50" cy="51" r="7" fill="#fff"/>
    ${[[16, 22], [86, 74], [84, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${L}"/>`).join('')}
    <circle cx="50" cy="51" r="40" fill="none" stroke="${C}" stroke-width="2" opacity=".4"/>`,

  homing: (G, R, L, C, D) => `
    <circle cx="78" cy="30" r="16" fill="none" stroke="${C}" stroke-width="2"/><circle cx="78" cy="30" r="9" fill="${R}" stroke="${D}" stroke-width="2"/>
    <path d="M78 8 V16 M78 44 V52 M56 30 H64 M92 30 H100" stroke="${L}" stroke-width="3" stroke-linecap="round"/>
    <path d="M10 86 Q20 40 60 44" fill="none" stroke="${L}" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round"/>
    <g transform="rotate(-30 62 42)">${bullet(62, 42, 0.8, G, D, L)}</g>`,

  overheat: (G, R, L, C, D) => `
    <rect x="12" y="40" width="58" height="22" rx="4" fill="${D}" stroke="${G}" stroke-width="3"/>
    ${[22, 32, 42, 52, 62].map((x, i) => `<rect x="${x - 3}" y="44" width="6" height="14" rx="1" fill="${i < 4 ? C : L}" opacity="${0.5 + i * 0.12}"/>`).join('')}
    <rect x="70" y="45" width="22" height="12" rx="2" fill="${R}" stroke="${D}" stroke-width="2"/>
    <path d="M30 34 Q26 26 32 20 Q36 26 34 32 M50 34 Q46 22 54 14 Q58 24 54 32" fill="${L}" stroke="${C}" stroke-width="1.5" opacity=".9"/>
    <path d="M14 76 H90" stroke="${C}" stroke-width="4" stroke-linecap="round"/><path d="M14 76 H72" stroke="${L}" stroke-width="4" stroke-linecap="round"/>`,

  capacitor: (G, R, L, C, D) => `
    <rect x="28" y="18" width="44" height="66" rx="8" fill="${D}" stroke="${G}" stroke-width="4"/>
    <rect x="40" y="10" width="20" height="9" rx="2" fill="${C}"/>
    <rect x="34" y="44" width="32" height="34" rx="3" fill="${R}"/>
    <path d="M54 24 L40 52 H52 L44 76 L62 46 H50 L58 24 Z" fill="#fff" stroke="${D}" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M16 30 V70 M84 30 V70" stroke="${L}" stroke-width="2" stroke-dasharray="3 5" opacity=".7"/>`,

  splitrail: (G, _R, L, C, D) => `
    <circle cx="14" cy="50" r="10" fill="${G}" stroke="${D}" stroke-width="2"/>
    ${[-22, 0, 22].map((a) => `<g transform="rotate(${a} 14 50)"><path d="M22 50 H96" stroke="${C}" stroke-width="${a ? 8 : 12}" stroke-linecap="round" opacity=".55"/><path d="M22 50 H96" stroke="${L}" stroke-width="${a ? 3 : 5}" stroke-linecap="round"/></g>`).join('')}
    <circle cx="14" cy="50" r="4" fill="#fff"/>`,

  scorchrail: (G, R, L, C, D) => `
    <path d="M6 44 H94" stroke="${C}" stroke-width="12" stroke-linecap="round" opacity=".5"/><path d="M6 44 H94" stroke="${L}" stroke-width="4" stroke-linecap="round"/>
    ${[22, 46, 70].map((x) => `<path d="M${x} 86 C${x - 10} 86 ${x - 12} 74 ${x - 6} 66 C${x - 3} 62 ${x - 2} 58 ${x} 52 C${x + 6} 60 ${x + 12} 70 ${x + 8} 80 C${x + 6} 85 ${x + 3} 86 ${x} 86Z" fill="#ff8a2a" stroke="#ffd36a" stroke-width="1.5"/>`).join('')}`,

  battery: (G, R, L, C, D) => `
    <path d="M50 10 C70 26 74 44 62 56 C58 60 56 66 60 74 C44 70 36 58 40 46 C30 50 28 60 30 66 C18 54 22 32 50 10Z" fill="${R}" stroke="${D}" stroke-width="2.5"/>
    <circle cx="50" cy="44" r="5" fill="#fff" opacity=".85"/>
    <path d="M24 82 A26 12 0 1 0 76 82" fill="none" stroke="${L}" stroke-width="3"/><path d="M70 74 L78 82 L68 86" fill="none" stroke="${L}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,

  phasedash: (G, R, L, C, D) => `
    <circle cx="50" cy="50" r="20" fill="${D}" stroke="${C}" stroke-width="2" stroke-dasharray="4 4"/>
    <path d="M38 40 L44 46 M56 40 L62 46 M44 64 Q50 58 56 64" stroke="${C}" stroke-width="3" stroke-linecap="round"/>
    <path d="M4 52 H96" stroke="${L}" stroke-width="5" stroke-linecap="round" opacity=".85"/>
    ${[14, 26].map((x) => `<circle cx="${x}" cy="52" r="${6 + x / 7}" fill="${C}" opacity=".3"/>`).join('')}
    <circle cx="84" cy="52" r="12" fill="${G}" stroke="${D}" stroke-width="2.5"/>
    <path d="M64 30 L72 38 M64 74 L72 66" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`,

  frosttrail: (G, R, L, C, D) => `
    <path d="M6 70 Q30 56 50 66 T94 58" fill="none" stroke="${C}" stroke-width="16" stroke-linecap="round" opacity=".35"/>
    ${[[18, 64], [42, 62], [66, 62]].map(([x, y]) => `<g transform="translate(${x} ${y})" stroke="${L}" stroke-width="2.5" stroke-linecap="round"><path d="M0 -9 V9 M-8 -4.5 L8 4.5 M-8 4.5 L8 -4.5"/></g>`).join('')}
    <circle cx="84" cy="40" r="13" fill="${G}" stroke="${D}" stroke-width="2.5"/><circle cx="88" cy="36" r="4" fill="#fff"/>
    <path d="M56 30 H72 M50 40 H68" stroke="${L}" stroke-width="3" stroke-linecap="round" opacity=".7"/>`,

  afterimage: (G, R, L, C, D) => `
    <g opacity=".45"><circle cx="34" cy="38" r="13" fill="${C}"/><path d="M16 84 Q18 56 34 54 Q50 56 52 84Z" fill="${C}"/></g>
    <g opacity=".25"><circle cx="20" cy="38" r="13" fill="${C}"/><path d="M2 84 Q4 56 20 54 Q36 56 38 84Z" fill="${C}"/></g>
    <circle cx="66" cy="36" r="14" fill="${G}" stroke="${D}" stroke-width="2.5"/><path d="M46 86 Q48 54 66 52 Q84 54 86 86Z" fill="${G}" stroke="${D}" stroke-width="2.5"/>
    <circle cx="70" cy="33" r="3.5" fill="#fff"/>`,

  doubledash: (G, R, L, C, D) => `
    ${[30, 62].map((y) => `<path d="M8 ${y} H58" stroke="${L}" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round"/><path d="M58 ${y - 14} L84 ${y} L58 ${y + 14} Z" fill="${G}" stroke="${D}" stroke-width="2.5" stroke-linejoin="round"/>`).join('')}
    <text x="80" y="92" font-size="20" font-weight="900" fill="#fff" stroke="${D}" stroke-width="1" text-anchor="middle" font-family="sans-serif">×2</text>`,

  barrier: (G, R, L, C, D) => `
    <path d="M50 8 L86 24 V50 Q86 78 50 94 Q14 78 14 50 V24 Z" fill="${R}" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M50 18 L76 30 V50 Q76 70 50 83 Q24 70 24 50 V30 Z" fill="none" stroke="${L}" stroke-width="2.5" opacity=".8"/>
    ${[[50, 38], [40, 56], [60, 56]].map(([x, y]) => `<path d="M${x} ${y - 9} L${x + 8} ${y - 4.5} V${y + 4.5} L${x} ${y + 9} L${x - 8} ${y + 4.5} V${y - 4.5} Z" fill="none" stroke="#fff" stroke-width="2" opacity=".75"/>`).join('')}`,

  thorns: (G, R, L, C, D) => `
    ${Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return `<path d="M${50 + c * 18 - s * 6} ${50 + s * 18 + c * 6} L${50 + c * 44} ${50 + s * 44} L${50 + c * 18 + s * 6} ${50 + s * 18 - c * 6} Z" fill="${G}" stroke="${D}" stroke-width="1.5"/>`; }).join('')}
    <circle cx="50" cy="50" r="20" fill="${R}" stroke="${D}" stroke-width="3"/>
    <path d="M50 60 C38 52 38 42 44 40 C48 39 50 42 50 44 C50 42 52 39 56 40 C62 42 62 52 50 60Z" fill="#fff"/>`,

  leech: (G, R, L, C, D) => `
    <path d="M50 10 C66 34 80 50 80 64 A30 30 0 0 1 20 64 C20 50 34 34 50 10Z" fill="${R}" stroke="${D}" stroke-width="3"/>
    <path d="M34 60 Q36 48 44 42" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/>
    <path d="M38 70 Q44 60 50 70 T62 70" fill="none" stroke="${D}" stroke-width="3" stroke-linecap="round"/>
    <path d="M84 16 V32 M76 24 H92" stroke="${L}" stroke-width="4" stroke-linecap="round"/>`,

  flare: (G, R, L, C, D) => `
    <path d="M14 88 Q30 30 72 26" fill="none" stroke="${L}" stroke-width="3" stroke-dasharray="4 5" stroke-linecap="round"/>
    <circle cx="72" cy="28" r="26" fill="${C}" opacity=".25"/><circle cx="72" cy="28" r="15" fill="${R}"/>
    ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="${72 + Math.cos((a * Math.PI) / 180) * 18}" y1="${28 + Math.sin((a * Math.PI) / 180) * 18}" x2="${72 + Math.cos((a * Math.PI) / 180) * 26}" y2="${28 + Math.sin((a * Math.PI) / 180) * 26}" stroke="${L}" stroke-width="3" stroke-linecap="round"/>`).join('')}
    <circle cx="72" cy="28" r="6" fill="#fff"/>
    <rect x="8" y="80" width="14" height="14" rx="2" fill="${G}" stroke="${D}" stroke-width="2"/>`,

  searing: (G, R, L, C, D) => `
    <circle cx="50" cy="50" r="40" fill="none" stroke="${C}" stroke-width="10" opacity=".3"/>
    <circle cx="50" cy="50" r="40" fill="none" stroke="${L}" stroke-width="3"/>
    <circle cx="50" cy="50" r="22" fill="${R}"/><circle cx="50" cy="50" r="9" fill="#fff"/>
    ${[[86, 30], [18, 74], [80, 80]].map(([x, y]) => `<path d="M${x} ${y + 8} C${x - 6} ${y + 8} ${x - 6} ${y} ${x} ${y - 8} C${x + 6} ${y} ${x + 6} ${y + 8} ${x} ${y + 8}Z" fill="#ff8a2a" stroke="#ffd36a" stroke-width="1.5"/>`).join('')}`,

  mark: (G, R, L, C, D) => `
    <circle cx="50" cy="52" r="20" fill="${D}" stroke="${C}" stroke-width="2"/>
    <path d="M42 46 L46 50 M58 46 L54 50 M44 60 Q50 56 56 60" stroke="${C}" stroke-width="3" stroke-linecap="round"/>
    ${[0, 90, 180, 270].map((a) => `<path d="M${50 + Math.cos(((a - 30) * Math.PI) / 180) * 34} ${52 + Math.sin(((a - 30) * Math.PI) / 180) * 34} A34 34 0 0 1 ${50 + Math.cos(((a + 30) * Math.PI) / 180) * 34} ${52 + Math.sin(((a + 30) * Math.PI) / 180) * 34}" fill="none" stroke="#ff7a7a" stroke-width="5" stroke-linecap="round"/>`).join('')}
    <path d="M50 4 V18 M50 86 V100 M2 52 H16 M84 52 H98" stroke="${L}" stroke-width="3" stroke-linecap="round"/>`,

  orbit: (G, R, L, C, D) => `
    <circle cx="50" cy="50" r="32" fill="none" stroke="${C}" stroke-width="2" stroke-dasharray="3 5" opacity=".7"/>
    <circle cx="50" cy="50" r="12" fill="${R}" stroke="${D}" stroke-width="2"/>
    ${[0, 120, 240].map((a) => `<g transform="rotate(${a} 50 50) translate(50 18) rotate(40)"><path d="M0 -13 L5 0 L0 13 L-5 0 Z" fill="${G}" stroke="${D}" stroke-width="2"/></g>`).join('')}`,

  drone: (G, R, L, C, D) => `
    <path d="M22 40 H78" stroke="${D}" stroke-width="5" stroke-linecap="round"/>
    ${[18, 82].map((x) => `<ellipse cx="${x}" cy="34" rx="16" ry="4" fill="none" stroke="${L}" stroke-width="2.5"/><rect x="${x - 3}" y="34" width="6" height="8" fill="${D}"/>`).join('')}
    <rect x="32" y="40" width="36" height="24" rx="10" fill="${G}" stroke="${D}" stroke-width="3"/>
    <circle cx="50" cy="52" r="7" fill="${D}"/><circle cx="50" cy="52" r="4" fill="#8ff4ff"/>
    <path d="M50 66 V92" stroke="#8ff4ff" stroke-width="3" stroke-dasharray="4 4" stroke-linecap="round"/>`,

  familiar: (G, R, L, C, D) => `
    <circle cx="50" cy="48" r="38" fill="${C}" opacity=".15"/><circle cx="50" cy="48" r="26" fill="${C}" opacity=".25"/>
    <path d="M50 14 C68 26 72 46 62 62 C58 70 52 74 50 86 C48 74 42 70 38 62 C28 46 32 26 50 14Z" fill="${R}" stroke="${L}" stroke-width="2"/>
    <circle cx="44" cy="46" r="3.5" fill="${D}"/><circle cx="56" cy="46" r="3.5" fill="${D}"/>
    <circle cx="20" cy="22" r="2.5" fill="${L}"/><circle cx="82" cy="30" r="2" fill="${L}"/><circle cx="78" cy="76" r="2.5" fill="${L}"/>`,

  secondwind: (G, R, L, C, D) => `
    <circle cx="50" cy="44" r="34" fill="${C}" opacity=".18"/>
    <path d="M50 10 C38 24 40 32 46 40 C30 38 18 48 20 62 C30 52 40 52 46 58 C34 66 34 80 44 90 C46 78 50 70 50 70 C50 70 54 78 56 90 C66 80 66 66 54 58 C60 52 70 52 80 62 C82 48 70 38 54 40 C60 32 62 24 50 10Z" fill="${G}" stroke="${D}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M44 48 H56 M50 42 V54" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`,

  plague: (G, R, L, C, D) => `
    <path d="M30 92 C10 92 6 74 12 60 C16 52 22 50 22 40 C30 46 32 54 30 60 C36 52 38 40 34 26 C50 36 58 54 54 72 C52 84 44 92 30 92Z" fill="#ff7a1a" stroke="#3a1206" stroke-width="2.5"/>
    <path d="M70 92 C90 92 94 74 88 60 C84 52 78 50 78 40 C70 46 68 54 70 60 C64 52 62 40 66 26 C50 36 42 54 46 72 C48 84 56 92 70 92Z" fill="#5fdc3a" stroke="#0f2a08" stroke-width="2.5"/>
    <circle cx="50" cy="20" r="12" fill="${G}" stroke="${D}" stroke-width="2"/><path d="M44 18 L48 22 M56 18 L52 22" stroke="${D}" stroke-width="2.5" stroke-linecap="round"/>`,

  shatter: (G, R, L, C, D) => `
    ${[0, 60, 120].map((a) => `<line x1="50" y1="14" x2="50" y2="86" transform="rotate(${a} 50 50)" stroke="#5cc8ff" stroke-width="6" stroke-linecap="round"/>`).join('')}
    <path d="M58 4 L36 48 H52 L40 96 L70 40 H54 L68 4 Z" fill="${G}" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    ${[[16, 18], [86, 22], [14, 80], [88, 78]].map(([x, y]) => `<path d="M${x} ${y - 6} L${x + 5} ${y} L${x} ${y + 6} L${x - 5} ${y} Z" fill="#e2f7ff"/>`).join('')}`,

  lancer: (G, R, L, C, D) => `
    <path d="M4 50 H96" stroke="#3d7bff" stroke-width="16" stroke-linecap="round" opacity=".35"/>
    <path d="M4 50 H96" stroke="#8ff4ff" stroke-width="7" stroke-linecap="round"/><path d="M4 50 H96" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
    ${[30, 54, 78].map((x) => `<ellipse cx="${x}" cy="50" rx="5" ry="18" fill="none" stroke="${L}" stroke-width="2.5"/>`).join('')}
    ${bullet(22, 22, 0.7, G, D, L)}${bullet(22, 78, 0.7, G, D, L)}`,

  storm: (G, R, L, C, D) => `
    <circle cx="50" cy="50" r="12" fill="#fff" stroke="${C}" stroke-width="3"/>
    ${Array.from({ length: 6 }, (_, i) => `<g transform="rotate(${i * 60} 50 50)"><path d="M50 34 L56 18 L50 4 L44 18 Z" fill="${G}" stroke="${D}" stroke-width="2"/></g>`).join('')}
    <path d="M50 50 L80 80" stroke="${L}" stroke-width="2" stroke-dasharray="3 4"/>`,

  blink: (G, R, L, C, D) => `
    <circle cx="22" cy="62" r="16" fill="none" stroke="${C}" stroke-width="3" stroke-dasharray="4 4"/><circle cx="22" cy="62" r="6" fill="${C}" opacity=".5"/>
    <circle cx="76" cy="38" r="18" fill="${R}" stroke="${D}" stroke-width="2.5"/><circle cx="76" cy="38" r="26" fill="none" stroke="${L}" stroke-width="2"/>
    <path d="M36 56 L46 50 M52 47 L60 43" stroke="${L}" stroke-width="4" stroke-linecap="round"/>
    ${[[60, 70], [88, 66], [62, 14]].map(([x, y]) => `<path d="M${x} ${y - 6} L${x + 2} ${y - 2} L${x + 6} ${y} L${x + 2} ${y + 2} L${x} ${y + 6} L${x - 2} ${y + 2} L${x - 6} ${y} L${x - 2} ${y - 2} Z" fill="#fff"/>`).join('')}`,

  bulwark: (G, R, L, C, D) => `
    <path d="M50 4 L90 22 V50 Q90 82 50 98 Q10 82 10 50 V22 Z" fill="${D}" stroke="${G}" stroke-width="4" stroke-linejoin="round"/>
    <path d="M50 16 L78 30 V50 Q78 74 50 86 Q22 74 22 50 V30 Z" fill="${R}" stroke="${L}" stroke-width="2"/>
    <path d="M50 70 C34 60 32 46 40 42 C45 40 49 43 50 46 C51 43 55 40 60 42 C68 46 66 60 50 70Z" fill="#ff6b9a" stroke="#fff" stroke-width="2"/>`,
};
