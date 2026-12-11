import { BOSSES, Entry, REGULAR, animatePortraits, entrySeen, entrySkills, nightmareEntry } from './bestiary';
import './style.css';
import { api, ApiError, LockedMode, Me } from './api';
import { audio } from './audio';
import { Game, GameStats } from './game/game';
import { BOSS, BOSS_ROSTER, CASUAL, CHALLENGE, CHAPTERS, UNLOCK_PRICE, GAME_VERSION, CLASSES, CLASS_ORDER, ClassId, RUSH_ROSTER, BOSS_RUSH, BossKind, GameMode, MONSTERS, NIGHTMARE, PLAYER_BASE, classBase } from './game/config';
import { DEV_HOTKEYS, DevOptions, DevStats, defaultDevOptions, loadDevOptions, saveDevOptions, stageFor } from './game/dev';
import { MenuScene } from './menuScene';
import { CARD_INFO, CARD_KIND, CardKind, PERK_NAMES, STAT_CAPS } from './game/card';
import { isCardPicked, isEventSeen } from './game/seen';
import { BLESSING_INFO, EVENT_INFO } from './game/events';
import { KIND_THEME, cardArt } from './cardart';
import { Device, getAutoAim, getDevice, setAutoAim, setDevice } from './game/device';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;
const soundBtn = document.getElementById('sound') as HTMLButtonElement;
const scene = new MenuScene(canvas);

/** Logged-in user (token in localStorage) or guest (memory only — gone when they leave). */
type Session = { kind: 'user'; me: Me } | { kind: 'guest'; best: number; games: number } | null;
let session: Session = null;
let game: Game | null = null;
let runId: string | null = null;
/** Options of the current developer run (null = normal game). */
let currentDev: DevOptions | null = null;
let currentMode: GameMode = 'normal';
/** The class picked last (remembered on this device). */
let currentCls: ClassId = (() => { const c = localStorage.getItem('sr_class') as ClassId | null; return c && c in CLASSES ? c : 'gunner'; })();
/** Classes other than the Gunner: for a logged-in player who has cleared Stage 5 (the Nightmare unlock). */
const classesOpen = () => session?.kind === 'user' && !!session.me.nightmare_unlocked;
/** Set when the last submitted Normal run unlocked Nightmare. */
let justUnlocked = false;
let justUnlockedNmRush = false;
let justUnlockedChallenge = false;
let coinsEarned = 0;
/** A mode is open by its condition or by buying it with coins (`open` comes from the server; the flags are the fallback). */
function modeOpen(mode: LockedMode): boolean {
  if (session?.kind !== 'user') return false;
  const m = session.me, o = m.open?.[mode];
  if (o !== undefined) return o;
  return mode === 'bossrush_nm' ? !!m.nmrush_unlocked : mode === 'challenge' ? !!m.challenge_unlocked : !!m.nightmare_unlocked;
}
const isAdmin = () => session?.kind === 'user' && !!session.me.is_admin;

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const $ = <T extends HTMLElement>(sel: string) => ui.querySelector(sel) as T;

function show(html: string, cls = '') {
  ui.className = 'overlay ' + cls;
  ui.innerHTML = html;
  ui.hidden = false;
}
function hide() { ui.hidden = true; ui.innerHTML = ''; }

function stopGame() {
  game?.destroy();
  game = null;
  document.body.classList.remove('playing');
}

/** Screens outside of gameplay show the animated backdrop + menu music. */
function backdrop() {
  stopGame();
  scene.start();
  audio.music('menu');
}

// ------------------------------------------------------------------ audio wiring
const refreshSoundBtn = () => { soundBtn.textContent = audio.isMuted ? '🔇' : '🔊'; soundBtn.title = audio.isMuted ? 'เปิดเสียง (M)' : 'ปิดเสียง (M)'; };
refreshSoundBtn();
soundBtn.addEventListener('click', (e) => { e.stopPropagation(); audio.unlock(); audio.toggleMute(); refreshSoundBtn(); });
const unlock = () => audio.unlock();
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', (e) => {
  unlock();
  if (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)) { audio.toggleMute(); refreshSoundBtn(); }
});
ui.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button, a')) audio.sfx('click'); });

// ------------------------------------------------------------------ menu
/** How to play, for the chosen device. */
const controls = (d: Device = getDevice()) => d === 'pc' ? `
  <div class="controls">
    <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> เดิน</span>
    <span><kbd>คลิกค้าง</kbd> ยิง</span>
    <span><kbd>Shift</kbd> / <kbd>คลิกขวา</kbd> Dash</span>
    <span><kbd>E</kbd> สกิล</span>
    <span><kbd>Esc</kbd> พัก</span>
    <span><kbd>M</kbd> เสียง</span>
  </div>` : `
  <div class="controls">
    <span><kbd>จอซ้าย</kbd> analog เดิน</span>
    <span><kbd>DASH</kbd> <kbd>สกิล</kbd> ปุ่มขวาล่าง</span>
    <span><kbd>ลากจอขวา</kbd> เล็ง + ยิง${getAutoAim() ? ' (ปล่อยมือ = ยิงอัตโนมัติ)' : ''}</span>
    <span><kbd>II</kbd> พัก</span>
  </div>`;
/** Mobile: go fullscreen (no browser bars) and hold landscape where the browser allows it. Needs a tap to call it. */
function goFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (document.fullscreenElement) return;
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : (el.webkitRequestFullscreen?.(), undefined);
    Promise.resolve(p).then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => {});
  } catch { /* not supported (iPhone Safari): Add to Home Screen gives fullscreen instead */ }
}
const canFullscreen = () => !!(document.documentElement.requestFullscreen || (document.documentElement as unknown as { webkitRequestFullscreen?: unknown }).webkitRequestFullscreen);

/** The body gets `mobile` for touch controls (CSS hides what's in the way). */
const applyDevice = () => document.body.classList.toggle('mobile', getDevice() === 'mobile');
applyDevice();
// a phone turned upright mid-run: pause (the rotate hint covers the screen)
window.addEventListener('resize', () => {
  if (game && document.body.classList.contains('mobile') && window.innerHeight > window.innerWidth && window.innerWidth <= 700) game.setPaused(true);
});

/** The card list in Game Info: every card grouped by kind; ones never picked show as "?". */
const CARD_ORDER: CardKind[] = ['offense', 'rail', 'fire', 'poison', 'frost', 'lightning', 'mobility', 'survival', 'vision', 'summon', 'legendary'];
const KIND_TH: Record<CardKind, string> = {
  offense: 'โจมตี', rail: 'สกิล E', fire: 'ไฟ', poison: 'พิษ', frost: 'น้ำแข็ง', lightning: 'สายฟ้า',
  mobility: 'เคลื่อนที่', survival: 'เอาตัวรอด', vision: 'การมองเห็น', summon: 'ผู้ช่วย', legendary: 'การ์ดรวม & ตำนาน', shrine: 'แท่นบูชา',
};
function cardCodex() {
  return CARD_ORDER.map((kind) => {
    const list = CARD_INFO.filter((c) => c.kind === kind);
    if (!list.length) return '';
    const t = KIND_THEME[kind], got = list.filter((c) => isCardPicked(c.id)).length;
    return `
      <section class="codex-kind" style="--c:${t.c};--c2:${t.c2};--dk:${t.dk}">
        <h3><span class="tag">${t.label}</span>${KIND_TH[kind]} <small>${got}/${list.length}</small></h3>
        <div class="codex-grid">${list.map((c) => isCardPicked(c.id) ? `
          <div class="codex-card"><span class="art">${cardArt(c.id, kind)}</span><b>${esc(c.name)}</b><small>${esc(c.desc)}</small></div>` : `
          <div class="codex-card unknown"><span class="art"><span class="q">?</span></span><b>???</b><small>ยังไม่เคยเลือกการ์ดใบนี้</small></div>`).join('')}
        </div>
      </section>`;
  }).join('');
}

/** The Events list in Game Info: map events met, and Shrine blessings taken; the rest show as "?". */
function eventCodex() {
  const ev = EVENT_INFO.map((e) => isEventSeen(e.id) ? `
    <div class="codex-card" style="--c:${e.color};--c2:#fff;--dk:#151515"><span class="art"><span class="emoji">${e.icon}</span></span><b>${esc(e.name)}</b><small>${esc(e.desc)}</small></div>` : `
    <div class="codex-card unknown" style="--c:${e.color}"><span class="art"><span class="q">?</span></span><b>???</b><small>ยังไม่เคยพบ event นี้</small></div>`).join('');
  const t = KIND_THEME.shrine, got = BLESSING_INFO.filter((b) => isEventSeen(b.id)).length;
  const bless = BLESSING_INFO.map((b) => isEventSeen(b.id) ? `
    <div class="codex-card"><span class="art">${cardArt(b.id, 'shrine')}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>` : `
    <div class="codex-card unknown"><span class="art"><span class="q">?</span></span><b>???</b><small>ยังไม่เคยรับพรนี้</small></div>`).join('');
  return `
    <section class="codex-kind" style="--c:#ffd24a;--c2:#fff1b0;--dk:#2a2008">
      <h3><span class="tag">EVENT</span>Event ในแมพ <small>${EVENT_INFO.filter((e) => isEventSeen(e.id)).length}/${EVENT_INFO.length}</small></h3>
      <div class="codex-grid">${ev}</div>
    </section>
    <section class="codex-kind" style="--c:${t.c};--c2:${t.c2};--dk:${t.dk}">
      <h3><span class="tag">SHRINE</span>พรจาก Shrine <small>${got}/${BLESSING_INFO.length}</small></h3>
      <div class="codex-grid">${bless}</div>
    </section>`;
}

function bestiary(tab: 'regular' | 'boss' | 'card' | 'event' = 'regular', nm = false) {
  backdrop();
  nm = nm && tab === 'boss';
  const list = tab === 'regular' ? REGULAR : tab === 'boss' ? (nm ? BOSSES.map(nightmareEntry) : BOSSES) : [];
  const found = (l: Entry[], n = false) => l.filter((e) => entrySeen(e, n)).length;
  // bars: square-root scale against the strongest in this tab, so small values still show
  const max = { hp: 0, atk: 0, speed: 0, exp: 0 };
  for (const e of list) { max.hp = Math.max(max.hp, e.hp); max.atk = Math.max(max.atk, e.atk); max.speed = Math.max(max.speed, e.speed); max.exp = Math.max(max.exp, e.exp); }
  const bar = (label: string, cls: string, v: number, m: number, text?: string) => `
    <div class="bstat"><span>${label}</span><div class="bar ${cls}"><i style="width:${Math.max(6, Math.sqrt(v / m) * 100).toFixed(0)}%"></i></div><b>${text ?? v}</b></div>`;
  const card = (e: Entry) => {
    const seen = entrySeen(e, nm);
    const boss = !!MONSTERS[e.kind].boss;
    if (!seen) return `
      <div class="beast unknown${boss ? ' boss' : ''}">
        <div class="portrait"><canvas data-portrait="${e.kind}"></canvas><span class="q">?</span></div>
        <div class="info">
          <h3>???</h3>
          <p class="where">📍 พบได้: ?</p>
          <p class="muted small">${nm ? 'ยังไม่เคยเจอในโหมด Nightmare' : `ยังไม่เคยพบ${boss ? ' · เอาชนะด่านก่อนหน้าเพื่อเผชิญหน้า' : ' · ออกไปสำรวจให้ไกลขึ้น'}`}</p>
          <div class="bstats">${['HP', 'ATK', 'SPD', 'EXP'].map((l) => `<div class="bstat"><span>${l}</span><div class="bar"><i style="width:0"></i></div><b>?</b></div>`).join('')}</div>
        </div>
      </div>`;
    return `
      <div class="beast${boss ? ' boss' : ''}">
        <div class="portrait"><canvas data-portrait="${e.kind}"></canvas></div>
        <div class="info">
          <h3>${esc(e.name)}</h3>
          ${e.title && e.title !== e.name ? `<p class="title">${esc(e.title)}</p>` : ''}
          ${e.epithet ? `<p class="epithet">${esc(e.epithet)}</p>` : ''}
          <p class="where">📍 พบได้: ${esc(e.where)}</p>
          <div class="bstats">
            ${bar('HP', 'hp', e.hp, max.hp)}
            ${bar('ATK', 'atk', e.atk, max.atk, e.atkText)}
            ${bar('SPD', 'spd', e.speed, max.speed, e.speedText)}
            ${bar('EXP', 'exp', e.exp, max.exp)}
          </div>
        </div>
        <ul class="skills">${entrySkills(e, nm).map((s) => `<li><b>${esc(s.name)}</b><span>${esc(s.desc)}</span></li>`).join('')}${nm ? (e.nmSkill
          ? `<li class="nm-skill"><b>☠ ${esc(e.nmSkill.name)}</b><span>${esc(e.nmSkill.desc)}</span></li>`
          : '<li class="nm-skill empty"><b>☠ ท่าพิเศษ Nightmare</b><span>เร็ว ๆ นี้</span></li>') : ''}</ul>
      </div>`;
  };
  show(`
    <div class="card bestiary-card">
      <h2>📖 ข้อมูลเกม</h2>
      <div class="tabs">
        <button class="${tab === 'regular' ? 'sel' : ''}" data-tab="regular">มอนสเตอร์ทั่วไป <small>${found(REGULAR)}/${REGULAR.length}</small></button>
        <button class="${tab === 'boss' ? 'sel' : ''}" data-tab="boss">👑 บอส <small>${found(BOSSES)}/${BOSSES.length}</small></button>
        <button class="${tab === 'card' ? 'sel' : ''}" data-tab="card">🃏 การ์ด <small>${CARD_INFO.filter((c) => isCardPicked(c.id)).length}/${CARD_INFO.length}</small></button>
        <button class="${tab === 'event' ? 'sel' : ''}" data-tab="event">🎲 Event <small>${[...EVENT_INFO, ...BLESSING_INFO].filter((e) => isEventSeen(e.id)).length}/${EVENT_INFO.length + BLESSING_INFO.length}</small></button>
      </div>
      ${tab === 'event' ? `<div class="beasts codex">${eventCodex()}</div>
      <p class="muted small">Event จะไม่เกิดระหว่างสู้บอส และไม่มีในโหมด Boss Rush · Shrine ปรากฏหลังชนะบอสแต่ละตัว</p>` : tab === 'card' ? `<div class="beasts codex">${cardCodex()}</div>
      <p class="muted small">การ์ดที่เคยเลือกในเกมจะถูกบันทึกไว้ · Rare = ผล 2 ขั้นในใบเดียว · การ์ดรวมจะออกเมื่ออัปการ์ดตั้งต้นทั้งสองใบจนเต็ม</p>` : `
      ${tab === 'boss' ? `<div class="subtabs">
        <button class="${nm ? '' : 'sel'}" data-nm="0">Normal <small>${found(BOSSES)}/${BOSSES.length}</small></button>
        <button class="nm ${nm ? 'sel' : ''}" data-nm="1">☠ Nightmare <small>${found(BOSSES, true)}/${BOSSES.length}</small></button>
      </div>` : ''}
      <div class="beasts${nm ? ' nightmare' : ''}">${list.map(card).join('')}</div>
      <p class="muted small">${nm ? `ค่าพลังในโหมด Nightmare: HP / ATK / EXP ×${NIGHTMARE.bossMult} · Bloodlust ที่ ${NIGHTMARE.bloodlustHp * 100}% · บอสแต่ละตัวมีท่าพิเศษเพิ่ม 1 ท่า` : 'ค่าพลังพื้นฐานในโหมด Normal · บอสแข็งแกร่งขึ้นทุกครั้งที่วนรอบ'}</p>`}
      <button data-act="back">← กลับ</button>
    </div>`);
  ui.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => bestiary(b.dataset.tab as 'regular' | 'boss' | 'card' | 'event')));
  ui.querySelectorAll<HTMLButtonElement>('[data-nm]').forEach((b) => b.addEventListener('click', () => bestiary('boss', b.dataset.nm === '1')));
  $('[data-act=back]').addEventListener('click', () => menu());
  if (list.length) animatePortraits(ui, list, nm);
}

function menu() {
  backdrop();
  let who: string;
  let account: string;
  if (session?.kind === 'user') {
    const m = session.me;
    who = `<p class="who">เล่นในชื่อ <b>${esc(m.username)}</b> · <span class="coins">💰 ${(m.coins ?? 0).toLocaleString()}</span> · Best <b>${m.best_score.toLocaleString()}</b>${m.games ? ` · อันดับ <b>#${m.rank}</b>` : ''}${m.best_nightmare ? ` · ☠ <b>${m.best_nightmare.toLocaleString()}</b>` : ''}${m.best_bossrush ? ` · ⚔ <b>${m.best_bossrush.toLocaleString()}</b>` : ''}</p>`;
    account = `
      <div class="row">
        <button data-act="board">🏆 Leaderboard</button>
        <button class="ghost" data-act="logout">ออกจากระบบ</button>
      </div>
      ${m.is_admin ? '<button class="dev-btn wide" data-act="dev">🛠 DEV MODE</button>' : ''}`;
  } else {
    who = session?.kind === 'guest' && session.games
      ? `<p class="who">👻 Guest · Best รอบนี้ <b>${session.best.toLocaleString()}</b> <span class="muted">(ไม่บันทึก)</span></p>`
      : `<p class="who muted">เล่นได้ทันทีแบบ Guest — ไม่ต้องสมัคร</p>`;
    account = `
      <div class="divider"><span>อยากติด Leaderboard?</span></div>
      <div class="row">
        <button data-act="login">เข้าสู่ระบบ</button>
        <button data-act="register">สมัครสมาชิก</button>
      </div>
      <button class="ghost wide" data-act="board">🏆 ดู Leaderboard</button>`;
  }
  show(`
    <div class="card menu">
      <h1 class="logo"><span class="l1">SHADOW</span><span class="l2">RADIUS</span></h1>
      <p class="tag tagline">Something in the dark is watching you</p>
      <button class="play" data-act="play" autofocus><span>▶</span> PLAY</button>
      ${who}
      ${account}
      <div class="row">
        <button class="ghost" data-act="bestiary">📖 ข้อมูลเกม</button>
        <button class="ghost" data-act="settings">⚙ ตั้งค่า</button>
      </div>
      <p class="version">v${GAME_VERSION} · Chapter ${CHAPTERS[0].id}</p>
    </div>`);
  ui.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => b.addEventListener('click', () => onMenu(b.dataset.act!)));
}

async function onMenu(act: string) {
  switch (act) {
    case 'play':
      if (!session) session = { kind: 'guest', best: 0, games: 0 };
      return modeSelect();
    case 'dev': return isAdmin() ? devMenu() : menu();
    case 'board': return leaderboard();
    case 'bestiary': return bestiary();
    case 'settings': return settingsMenu(menu);
    case 'login': return authForm('login');
    case 'register': return authForm('register');
    case 'logout': await api.logout(); session = null; return menu();
  }
}

// ------------------------------------------------------------------ mode select (members)
function modeSelect() {
  backdrop();
  const m = session?.kind === 'user' ? session.me : null;
  const coins = m?.coins ?? 0;
  /** The other way in: spend coins (the button is greyed out until there are enough). */
  const buyRow = (mode: LockedMode) => `
          <div class="buy-row">
            <span class="or">หรือ</span>
            <button class="buy" data-buy="${mode}"${coins < UNLOCK_PRICE[mode] ? ' disabled' : ''}>💰 ปลดทันที ${UNLOCK_PRICE[mode].toLocaleString()}</button>
            <span class="have${coins < UNLOCK_PRICE[mode] ? '' : ' ok'}">มี ${coins.toLocaleString()}</span>
          </div>`;
  const pct = (k: number) => `+${Math.round((k - 1) * 100)}%`;
  const best = m?.best_stage ?? 0;
  const guestLock = (cls: string, name: string, how = 'แล้วผ่าน Stage 5 ในโหมด Normal 1 ครั้งเพื่อปลดล็อก') => `
      <div class="mode-card ${cls} locked">
        <div class="mode-art"><span class="mode-icon">🔒</span></div>
        <div class="mode-body">
          <span class="mode-name">${name}</span>
          <span class="mode-sub">สำหรับสมาชิกเท่านั้น</span>
          <p class="lock-hint"><b>Login เพื่อเล่นโหมดนี้</b><br><span class="muted small">${how}</span></p>
          <div class="lock-actions">
            <button class="primary" data-act="login">เข้าสู่ระบบ</button>
            <button data-act="register">สมัครสมาชิก</button>
          </div>
        </div>
      </div>`;
  const progressLock = (cls: string, name: string, buy: LockedMode, where = 'Normal', reached = best) => `
      <div class="mode-card ${cls} locked">
        <div class="mode-art"><span class="mode-icon">🔒</span></div>
        <div class="mode-body">
          <span class="mode-name">${name}</span>
          <span class="mode-sub">ยังไม่ปลดล็อก</span>
          <p class="lock-hint">ผ่าน <b>Stage 5</b> ในโหมด ${where} 1 ครั้ง เพื่อปลดล็อก</p>
          <div class="lock-progress"><i style="width:${Math.min(100, (reached / 6) * 100)}%"></i></div>
          <span class="lock-best">ดีที่สุดตอนนี้: Stage ${reached || '-'} / 6</span>
          ${buyRow(buy)}
        </div>
      </div>`;
  const bossrush = !m ? guestLock('bossrush', 'BOSS RUSH') : modeOpen('bossrush') ? `
      <button class="mode-card bossrush" data-mode="bossrush">
        <div class="mode-art"><span class="mode-icon">⚔</span></div>
        <div class="mode-body">
          <span class="mode-name">BOSS RUSH</span>
          <span class="mode-sub">Chapter 1 · สู้บอสทั้ง ${RUSH_ROSTER.length} ตัวติดกัน ไม่มีพัก</span>
          <ul>
            <li><b>ไม่มีมอนสเตอร์ทั่วไป</b> · ไม่ต้องเก็บเลเวล</li>
            <li>ค่าพลังปรับให้อัตโนมัติก่อนบอสแต่ละตัว</li>
            <li>HP ต่อเนื่อง · ฟื้น <b>${BOSS_RUSH.heal * 100}%</b> หลังล้มบอสแต่ละตัว</li>
            <li>ล้มครบ ${RUSH_ROSTER.length} ตัว = จบ · ยิ่งเร็วยิ่งได้คะแนน</li>
          </ul>
          <span class="mode-cta">ท้าบอส ▶</span>
        </div>
      </button>` : progressLock('bossrush', 'BOSS RUSH', 'bossrush');
  const nmRushOpen = modeOpen('bossrush_nm');
  const bossrushNm = !m ? guestLock('bossrush nmrush', 'BOSS RUSH ☠', 'แล้วผ่าน Stage 5 ในโหมด Nightmare 1 ครั้งเพื่อปลดล็อก') : nmRushOpen ? `
      <button class="mode-card bossrush nmrush" data-mode="bossrush_nm">
        <div class="mode-art"><span class="mode-icon">⚔</span><i class="drip"></i><i class="drip d2"></i></div>
        <div class="mode-body">
          <span class="mode-name">BOSS RUSH ☠</span>
          <span class="mode-sub">Chapter 1 · Boss Rush ในกฎ Nightmare</span>
          <ul>
            <li>บอส ${RUSH_ROSTER.length} ตัวติดกัน HP / ATK <b>×${NIGHTMARE.bossMult}</b></li>
            <li>Bloodlust ที่ <b>${NIGHTMARE.bloodlustHp * 100}%</b> · ท่าพิเศษ Nightmare ครบทุกตัว</li>
            <li>HP ต่อเนื่อง · ฟื้น <b>${BOSS_RUSH.heal * 100}%</b> หลังล้มบอสแต่ละตัว</li>
            <li>Leaderboard แยก · ยิ่งเร็วยิ่งได้คะแนน</li>
          </ul>
          <span class="mode-cta">ท้าฝันร้าย ▶</span>
        </div>
      </button>` : progressLock('bossrush nmrush', 'BOSS RUSH ☠', 'bossrush_nm', 'Nightmare', m?.best_stage_nightmare ?? 0);
  const chOpen = modeOpen('challenge');
  const chBest = Math.min(m?.best_stage ?? 0, 9);
  const challenge = !m ? guestLock('challenge', 'CHALLENGE', 'แล้วจบ Chapter 1 ในโหมด Normal เพื่อปลดล็อก') : chOpen ? `
      <button class="mode-card challenge" data-mode="challenge">
        <div class="mode-art"><span class="mode-icon">☠☠</span><i class="drip"></i><i class="drip d2"></i></div>
        <div class="mode-body">
          <span class="mode-name">CHALLENGE</span>
          <span class="mode-sub">Chapter 1 · บอส 2 ตัวพร้อมกัน · สำหรับคนที่ไม่กลัวความสิ้นหวัง</span>
          <ul>
            <li>บอสมา<b>เป็นคู่</b> ${CHALLENGE.pairs.length} คู่ติดกัน (ไม่มี Mirthmaker)</li>
            <li><b>ไม่มีมอนสเตอร์ทั่วไป</b> · ค่าพลังปรับให้ก่อนแต่ละคู่</li>
            <li>HP ต่อเนื่อง · ฟื้น <b>${CHALLENGE.heal * 100}%</b> หลังล้มแต่ละคู่</li>
            <li>Leaderboard แยก · ยิ่งเร็วยิ่งได้คะแนน</li>
          </ul>
          <span class="mode-cta">รับคำท้า ▶</span>
        </div>
      </button>` : `
      <div class="mode-card challenge locked">
        <div class="mode-art"><span class="mode-icon">🔒</span></div>
        <div class="mode-body">
          <span class="mode-name">CHALLENGE</span>
          <span class="mode-sub">ยังไม่ปลดล็อก</span>
          <p class="lock-hint">จบ <b>Chapter 1</b> (ล้มบอสตัวที่ 8) ในโหมด Normal เพื่อปลดล็อก</p>
          <div class="lock-progress"><i style="width:${Math.min(100, (chBest / 9) * 100)}%"></i></div>
          <span class="lock-best">ดีที่สุดตอนนี้: Stage ${chBest || '-'} / 9</span>
          ${buyRow('challenge')}
        </div>
      </div>`;
  const nightmare = !m ? guestLock('nightmare', 'NIGHTMARE') : modeOpen('nightmare') ? `
      <button class="mode-card nightmare" data-mode="nightmare">
        <div class="mode-art"><span class="mode-icon">☠</span><i class="drip"></i><i class="drip d2"></i><i class="drip d3"></i></div>
        <div class="mode-body">
          <span class="mode-name">NIGHTMARE</span>
          <span class="mode-sub">ฝันร้าย · สำหรับผู้รอดชีวิตตัวจริง</span>
          <ul>
            <li>มอนสเตอร์ HP / ATK <b>${pct(NIGHTMARE.monsterMult)}</b></li>
            <li>บอส HP / ATK <b>×${NIGHTMARE.bossMult}</b> · Bloodlust ที่ <b>${NIGHTMARE.bloodlustHp * 100}%</b></li>
            <li>ชนะบอสแล้วฟื้น HP <b>${NIGHTMARE.bossHeal * 100}%</b> · บอสมีท่าพิเศษเฉพาะ Nightmare</li>
            <li>EXP มากขึ้น · Leaderboard แยก</li>
            <li>ผ่าน Stage 5 เพื่อปลดล็อก <b>Boss Rush ☠</b></li>
          </ul>
          <span class="mode-cta">เข้าสู่ฝันร้าย ▶</span>
        </div>
      </button>` : progressLock('nightmare', 'NIGHTMARE', 'nightmare');
  show(`
    <div class="modes">
      <h2 class="modes-title">เลือกโหมด</h2>
      ${m ? `<p class="wallet">💰 <b>${coins.toLocaleString()}</b> <span class="muted small">· ได้เงิน = คะแนน ÷ 10 ทุกรอบที่บันทึก</span></p>` : ''}
      <div class="mode-scroll">
      <button class="mode-arrow prev" data-scroll="-1" aria-label="เลื่อนซ้าย">‹</button>
      <div class="mode-grid">
        <button class="mode-card normal" data-mode="normal">
          <div class="mode-art"><span class="mode-icon">🔦</span></div>
          <div class="mode-body">
            <span class="mode-name">NORMAL</span>
            <span class="mode-sub">โหมดปกติ · เอาชีวิตรอดในความมืด</span>
            <ul>
              <li>มอนสเตอร์และบอสค่าพลังปกติ</li>
              <li>ชนะบอสแล้ว <b>ฟื้น HP เต็ม</b></li>
              <li>มีการ์ด First Aid ช่วยฟื้น HP</li>
              <li>ผ่าน Stage 5 เพื่อปลดล็อก Nightmare และ Boss Rush</li>
              <li>จบ Chapter 1 เพื่อปลดล็อก <b>Challenge</b></li>
            </ul>
            <span class="mode-cta">เริ่มเล่น ▶</span>
          </div>
        </button>
        ${nightmare}
        ${bossrush}
        ${bossrushNm}
        ${challenge}
        <button class="mode-card casual" data-mode="casual">
          <div class="mode-art"><span class="mode-icon">🌙</span></div>
          <div class="mode-body">
            <span class="mode-name">CASUAL</span>
            <span class="mode-sub">สบายๆ · เล่นชิลล์ ลองบอส ฝึกมือ</span>
            <ul>
              <li>ได้รับดาเมจจากทุกอย่างแค่ <b>${Math.round(CASUAL.dmgTaken * 100)}%</b></li>
              <li>มอนสเตอร์ บอส และการ์ดเหมือน Normal</li>
              <li><b>ไม่บันทึกคะแนน</b> · ไม่มี Leaderboard · ไม่ได้เงิน</li>
              <li>ไม่นับปลดล็อก Nightmare และ Boss Rush</li>
            </ul>
            <span class="mode-cta">เล่นสบายๆ ▶</span>
          </div>
        </button>
      </div>
      <button class="mode-arrow next" data-scroll="1" aria-label="เลื่อนขวา">›</button>
      </div>
      <button class="ghost modes-back" data-act="back">← กลับเมนู</button>
    </div>`);
  ui.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => b.addEventListener('click', () => buyConfirm(b.dataset.buy as LockedMode)));
  ui.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => { const md = b.dataset.mode as GameMode; if (isRush(md)) classSelect(md); else chapterSelect(md); }));
  // the cards sit on a strip that scrolls sideways: arrows step one card, the mouse wheel scrolls it too
  const strip = $('.mode-grid') as HTMLElement;
  const arrows = ui.querySelectorAll<HTMLButtonElement>('[data-scroll]');
  const step = () => (strip.querySelector('.mode-card') as HTMLElement).offsetWidth + 20;
  const sync = () => arrows.forEach((a) => {
    const dir = Number(a.dataset.scroll);
    a.disabled = dir < 0 ? strip.scrollLeft <= 2 : strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 2;
  });
  arrows.forEach((a) => a.addEventListener('click', () => strip.scrollBy({ left: Number(a.dataset.scroll) * step(), behavior: 'smooth' })));
  strip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollBy({ left: e.deltaY }); } }, { passive: false });
  strip.addEventListener('scroll', sync);
  requestAnimationFrame(sync);
  $('[data-act=back]').addEventListener('click', menu);
  ui.querySelectorAll('.lock-actions [data-act=login]').forEach((b) => b.addEventListener('click', () => authForm('login')));
  ui.querySelectorAll('.lock-actions [data-act=register]').forEach((b) => b.addEventListener('click', () => authForm('register')));
}

const LOCKED_NAME: Record<LockedMode, string> = { nightmare: '☠ NIGHTMARE', bossrush: '⚔ BOSS RUSH', bossrush_nm: '⚔☠ BOSS RUSH NIGHTMARE', challenge: '☠☠ CHALLENGE' };

/** Spend coins on a mode: asks first, then opens it and goes back to the mode select. */
function buyConfirm(mode: LockedMode, error = '') {
  if (session?.kind !== 'user') return;
  const coins = session.me.coins ?? 0, price = UNLOCK_PRICE[mode];
  backdrop();
  show(`
    <div class="card buy-card">
      <h2>ปลดล็อกทันที</h2>
      <p class="buy-mode">${LOCKED_NAME[mode]}</p>
      <div class="buy-sum">
        <div><small>ราคา</small><b>💰 ${price.toLocaleString()}</b></div>
        <div><small>มีอยู่</small><b>💰 ${coins.toLocaleString()}</b></div>
        <div><small>เหลือหลังซื้อ</small><b>💰 ${Math.max(0, coins - price).toLocaleString()}</b></div>
      </div>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      <div class="row">
        <button class="primary" data-act="buy"${coins < price ? ' disabled' : ''}>ยืนยันปลดล็อก</button>
        <button class="ghost" data-act="back">ยกเลิก</button>
      </div>
    </div>`);
  $('[data-act=back]').addEventListener('click', modeSelect);
  $('[data-act=buy]').addEventListener('click', async (e) => {
    (e.currentTarget as HTMLButtonElement).disabled = true;
    try {
      await api.buyUnlock(mode);
      const me = await api.me();
      if (me && session?.kind === 'user') session.me = me;
      modeSelect();
    } catch (err) {
      buyConfirm(mode, (err as Error).message);
    }
  });
}

// ------------------------------------------------------------------ chapter select
const MODE_LABEL: Record<GameMode, string> = { normal: 'NORMAL', nightmare: 'NIGHTMARE', bossrush: 'BOSS RUSH', bossrush_nm: 'BOSS RUSH ☠ NIGHTMARE', challenge: 'CHALLENGE', casual: 'CASUAL' };
/** Boss Rush style modes: no chapter pick, scored by bosses beaten (8 in each). */
const isRush = (m: GameMode) => m === 'bossrush' || m === 'bossrush_nm' || m === 'challenge';
const RUSH_BOSSES = 8; // Boss Rush: the whole roster · Challenge: 4 pairs

/** Pick a chapter (Normal / Nightmare / Casual). Boss Rush skips this. */
function chapterSelect(mode: GameMode) {
  backdrop();
  const card = (c: typeof CHAPTERS[number]) => c.open ? `
      <button class="chapter-card" data-ch="${c.id}">
        <span class="ch-num">CHAPTER ${c.id}</span>
        <span class="ch-name">${esc(c.name)}</span>
        <span class="ch-th">${esc(c.th)}</span>
        ${c.desc ? `<p>${esc(c.desc)}</p>` : ''}
        <span class="mode-cta">เลือกบทนี้ ▶</span>
      </button>` : `
      <div class="chapter-card locked">
        <span class="ch-num">CHAPTER ${c.id}</span>
        <span class="ch-lock">🔒</span>
        <span class="ch-th">${esc(c.th)}</span>
      </div>`;
  show(`
    <div class="modes chapters">
      <h2 class="modes-title">เลือกบท</h2>
      <p class="muted">โหมด ${MODE_LABEL[mode]} · ล้มบอสตัวสุดท้ายของบทเพื่อจบบท</p>
      <div class="chapter-grid">${CHAPTERS.map(card).join('')}</div>
      <button class="ghost modes-back" data-act="back">← เลือกโหมด</button>
    </div>`);
  ui.querySelectorAll<HTMLButtonElement>('[data-ch]').forEach((b) => b.addEventListener('click', () => classSelect(mode)));
  $('[data-act=back]').addEventListener('click', modeSelect);
}

// ------------------------------------------------------------------ class select
const CLASS_TEXT: Record<ClassId, { role: string; skill: string; passive: string; passiveDesc: string }> = {
  gunner: { role: 'สมดุลทุกด้าน เหมาะกับทุกสถานการณ์', skill: 'ยิงลำแสงทะลุทุกอย่าง แรงมาก', passive: 'Steady Aim', passiveDesc: 'ยืนนิ่งครู่หนึ่ง โอกาสคริติคอล +10%' },
  vanguard: { role: 'แทงก์ระยะประชิด ทนทาน ยิงลูกซอง', skill: 'คลื่นกระแทกรอบตัว ผลักศัตรูกระเด็นและทำให้ชะงัก', passive: 'Iron Skin', passiveDesc: 'ได้รับดาเมจน้อยลง 15% · กระสุนลูกซองกระจาย 3 นัด ระยะสั้น' },
  ranger: { role: 'เร็ว มองไกล ยิงไกล แต่บอบบาง', skill: 'ยิงห่าธนูลงพื้นที่ที่เล็ง', passive: "Hunter's Eye", passiveDesc: 'กระสุนยิ่งพุ่งไปไกลยิ่งแรง (สูงสุด +40%) · Dash ฟื้นเร็ว' },
  lantern: { role: 'ผู้ถือตะเกียง แสงกว้าง แต่พลังโจมตีต่ำ', skill: 'ระเบิดแสง ทำดาเมจศัตรูทุกตัวในแสงและทำให้ชะงัก', passive: 'Radiance', passiveDesc: 'ศัตรูในแสงโดนเผาทีละน้อย ขอบแสงเผาแรงกว่า' },
};

function classSelect(mode: GameMode) {
  backdrop();
  const user = session?.kind === 'user', open = classesOpen();
  const best = user ? session!.kind === 'user' && session!.me.best_stage || 0 : 0;
  const bars: [string, string, number][] = [['HP', 'hp', 32], ['ATK', 'dmg', 2.4], ['ยิง/วิ', 'fireRate', 3.6], ['ความเร็ว', 'speed', 3.6], ['ระยะยิง', 'bulletRange', 17], ['แสง', 'vision', 12.5]];
  const card = (c: ClassId) => {
    const C = CLASSES[c], T = CLASS_TEXT[c], locked = c !== 'gunner' && !open;
    const stats = bars.map(([l, k, max]) => {
      const v = classBase(c, k)!;
      return `<div class="bstat"><span>${l}</span><div class="bar"><i style="width:${Math.min(100, (v / max) * 100).toFixed(0)}%;background:${C.color}"></i></div><b>${Math.round(v * 10) / 10}</b></div>`;
    }).join('');
    const lock = !locked ? '' : !user ? `
        <div class="class-lock"><span>🔒</span><p><b>Login เพื่อปลดล็อก</b><br><span class="muted small">แล้วผ่าน Stage 5 ด้วย Gunner ในโหมด Normal</span></p>
          <div class="lock-actions"><button type="button" class="primary" data-act="login">เข้าสู่ระบบ</button><button type="button" data-act="register">สมัครสมาชิก</button></div></div>`
      : `
        <div class="class-lock"><span>🔒</span><p>ผ่าน <b>Stage 5</b> ด้วย Gunner ในโหมด Normal เพื่อปลดล็อก</p>
          <div class="lock-progress"><i style="width:${Math.min(100, (best / 6) * 100)}%"></i></div><span class="lock-best">ดีที่สุดตอนนี้: Stage ${best || '-'} / 6</span></div>`;
    return `
      <${locked ? 'div' : 'button'} class="class-card${locked ? ' locked' : ''}${c === currentCls && !locked ? ' sel' : ''}" ${locked ? '' : `data-cls="${c}"`} style="--c:${C.color}">
        <div class="class-art"><span class="class-icon">${C.icon}</span></div>
        <div class="class-body">
          <span class="class-name">${C.name.toUpperCase()}</span>
          <span class="class-role">${T.role}</span>
          <div class="class-stats">${stats}</div>
          <div class="class-skill"><b><kbd>E</kbd> ${C.skill.name}</b><span>${T.skill}</span></div>
          <div class="class-skill passive"><b>◆ ${T.passive}</b><span>${T.passiveDesc}</span></div>
        </div>
        ${lock}
      </${locked ? 'div' : 'button'}>`;
  };
  const label = MODE_LABEL;
  show(`
    <div class="modes classes">
      <h2 class="modes-title">เลือก Class</h2>
      <p class="muted">โหมด ${label[mode]} · Chapter ${CHAPTERS[0].id} ${esc(CHAPTERS[0].name)} · การ์ดที่เกี่ยวกับ Rail Cannon ใช้กับสกิล E ของทุก class</p>
      <div class="class-grid">${CLASS_ORDER.map(card).join('')}</div>
      <button class="ghost modes-back" data-act="back">← เลือกโหมด</button>
    </div>`);
  ui.querySelectorAll<HTMLButtonElement>('[data-cls]').forEach((b) => b.addEventListener('click', () => {
    currentCls = b.dataset.cls as ClassId;
    localStorage.setItem('sr_class', currentCls);
    startGame(mode);
  }));
  $('[data-act=back]').addEventListener('click', () => (isRush(mode) ? modeSelect() : chapterSelect(mode)));
  ui.querySelectorAll('.class-lock [data-act=login]').forEach((b) => b.addEventListener('click', () => authForm('login')));
  ui.querySelectorAll('.class-lock [data-act=register]').forEach((b) => b.addEventListener('click', () => authForm('register')));
}

// ------------------------------------------------------------------ auth
function authForm(mode: 'login' | 'register', error = '') {
  backdrop();
  const reg = mode === 'register';
  show(`
    <form class="card auth" autocomplete="on">
      <h2>${reg ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ'}</h2>
      <label>Username<input name="username" required minlength="3" maxlength="16" pattern="[A-Za-z0-9_]{3,16}" autocomplete="username" placeholder="a-z, 0-9, _ (3–16 ตัว)"></label>
      <label>Password<input name="password" type="password" required minlength="6" maxlength="72" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      ${reg ? `
        <label>ยืนยัน Password<input name="password2" type="password" required minlength="6" maxlength="72" autocomplete="new-password"></label>
        <label>กันบอท: <b class="captcha-q">กำลังโหลด…</b> <button type="button" class="link" data-act="refresh">↻ ข้อใหม่</button>
          <input name="captcha" inputmode="numeric" required autocomplete="off" placeholder="คำตอบ"></label>` : ''}
      <p class="error">${esc(error)}</p>
      <div class="row">
        <button type="button" class="ghost" data-act="back">← กลับ</button>
        <button type="submit" class="primary">${reg ? 'สมัคร' : 'เข้าสู่ระบบ'}</button>
      </div>
      <p class="muted small">${reg ? 'มีบัญชีแล้ว? <a href="#" data-act="switch">เข้าสู่ระบบ</a>' : 'ยังไม่มีบัญชี? <a href="#" data-act="switch">สมัครสมาชิก</a>'}</p>
    </form>`);
  const form = $('form') as HTMLFormElement;
  const errEl = $('.error');
  let captchaId = '';
  const loadCaptcha = async () => {
    const q = $('.captcha-q');
    q.textContent = 'กำลังโหลด…';
    try { const c = await api.captcha(); captchaId = c.id; q.textContent = c.question; }
    catch (e) { q.textContent = '—'; errEl.textContent = (e as Error).message; }
  };
  if (reg) loadCaptcha();
  ($('input[name=username]') as HTMLInputElement).focus();
  $('[data-act=back]').addEventListener('click', menu);
  $('[data-act=switch]').addEventListener('click', (e) => { e.preventDefault(); authForm(reg ? 'login' : 'register'); });
  if (reg) $('[data-act=refresh]').addEventListener('click', loadCaptcha);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const username = String(fd.get('username')).trim();
    const password = String(fd.get('password'));
    errEl.textContent = '';
    if (reg && password !== fd.get('password2')) { errEl.textContent = 'Password ทั้งสองช่องไม่ตรงกัน'; return; }
    const btn = form.querySelector('button[type=submit]') as HTMLButtonElement;
    btn.disabled = true;
    try {
      if (reg) await api.register(username, password, captchaId, parseInt(String(fd.get('captcha')), 10));
      else await api.login(username, password);
      const me = await api.me();
      if (!me) throw new ApiError('เข้าสู่ระบบไม่สำเร็จ');
      session = { kind: 'user', me };
      menu();
    } catch (err) {
      errEl.textContent = err instanceof Error ? err.message : 'เกิดข้อผิดพลาด';
      btn.disabled = false;
      if (reg) { (form.elements.namedItem('captcha') as HTMLInputElement).value = ''; loadCaptcha(); }
    }
  });
}

// ------------------------------------------------------------------ developer menu (admin only)
/** [stat, label, step, min]: every stat a card can change (the label shows the card cap, if any). */
const STAT_FIELDS: [keyof DevStats, string, number, number][] = [
  ['maxHp', 'HP สูงสุด', 1, 1], ['dmg', 'ATK', 1, 0.1], ['fireRate', 'ยิง/วินาที', 0.1, 0.1], ['speed', 'ความเร็ว', 0.1, 0.1],
  ['multishot', 'กระสุน/ครั้ง', 1, 1], ['pierce', 'ทะลุ', 1, 0], ['bulletSpeed', 'ความเร็วกระสุน', 0.1, 1], ['bulletRange', 'ระยะยิง', 1, 1],
  ['vision', 'ระยะมอง', 1, 1], ['dashCooldown', 'Dash CD (s)', 0.1, 0.1], ['dashDist', 'ระยะ Dash', 0.1, 0.1], ['crit', 'คริ (0–1)', 0.05, 0],
  ['poison', 'Venom Lv', 1, 0], ['burn', 'Incendiary Lv', 1, 0], ['frost', 'Frost Lv', 1, 0], ['chain', 'Chain Lv', 1, 0],
];
/** The new perk / evolution cards, as levels (0 = not taken). */
const PERK_FIELDS = Object.keys(PERK_NAMES) as (keyof typeof PERK_NAMES)[];
const capText = (k: keyof DevStats) => {
  const c = STAT_CAPS[k];
  return Number.isFinite(c) ? ` <span class="muted">(${k === 'dashCooldown' ? 'min' : 'max'} ${Math.round(c * 100) / 100})</span>` : '';
};
/** Player builds for balance checks: a fresh start, then about what a Normal run has before each boss (Boss Rush presets). */
const PRESETS: Record<string, DevStats> = (() => {
  const base = defaultDevOptions().stats;
  const out: Record<string, DevStats> = { 'เริ่มเกม': base };
  BOSS_RUSH.presets.forEach((p, i) => { out[`ก่อน ${MONSTERS[RUSH_ROSTER[i]].title ?? MONSTERS[RUSH_ROSTER[i]].name}`] = { ...base, ...p }; });
  out['ก่อน Mirthmaker'] = { ...base, maxHp: 40, dmg: 8, fireRate: 6, speed: 4.4, multishot: 3, pierce: 3, vision: 12, dashCooldown: 0.9, bulletSpeed: 20, bulletRange: 19, crit: 0.1, burn: 1, frost: 1 };
  out['ก่อน Aurael'] = { ...base, maxHp: 44, dmg: 9, fireRate: 6.5, speed: 4.6, multishot: 3, pierce: 3, vision: 12, dashCooldown: 0.85, bulletSpeed: 21, bulletRange: 19, crit: 0.12, burn: 1, frost: 1 };
  return out;
})();

function devMenu() {
  backdrop();
  const o = loadDevOptions();
  const render = () => {
    const bossCards = [...BOSS_ROSTER, null].map((k) => {
      const sel = o.boss === k ? ' sel' : '';
      if (!k) return `<button type="button" class="boss-pick${sel}" data-boss=""><b>ไม่มีบอส</b><small>เล่นปกติเริ่มที่ Stage ที่เลือก</small></button>`;
      const d = MONSTERS[k];
      const nm = o.nightmare ? NIGHTMARE.bossMult : 1;
      const hp = Math.round(Math.round(d.hp * (1 + BOSS.hpGrowth * o.loop) * nm) * o.bossHpMult);
      const atk = d.dmg * nm + BOSS.atkGrowth * o.loop;
      return `<button type="button" class="boss-pick${sel}" data-boss="${k}"><i style="background:${d.color}"></i><b>${d.title ?? d.name}</b>
        <small>Stage ${stageFor(k, o.loop)} · HP ${hp} · ATK ${atk} · Speed ${d.speed}</small><small class="muted">${esc(d.skill ?? '')}</small></button>`;
    }).join('');
    show(`
      <form novalidate class="card dev">
        <h2>🛠 DEV MODE</h2>
        <p class="muted small">ทดสอบระบบและความสมดุล · รอบนี้ไม่บันทึกคะแนน</p>
        <h3>บอส</h3>
        <div class="boss-grid">${bossCards}</div>
        <div class="dev-row">
          ${o.boss ? `<label>รอบของบอส<select name="loop">${[0, 1, 2, 3, 4].map((l) => `<option value="${l}"${l === o.loop ? ' selected' : ''}>รอบ ${l + 1}${l ? ` (HP +${Math.round(BOSS.hpGrowth * l * 100)}%, ATK +${BOSS.atkGrowth * l})` : ' (ปกติ)'}</option>`).join('')}</select></label>`
            : `<label>เริ่มที่ Stage<input name="stage" type="number" min="1" max="50" step="1" value="${o.stage}"></label>`}
          <label>HP บอส ×<input name="bossHpMult" type="number" min="0.1" max="20" step="0.1" value="${o.bossHpMult}"></label>
          <label class="check"><input name="god" type="checkbox"${o.god ? ' checked' : ''}> HP ∞ (God mode)</label>
          <label class="check"><input name="nightmare" type="checkbox"${o.nightmare ? ' checked' : ''}> ☠ Nightmare</label>
          <label>Challenge<select name="challenge">${[0, ...CHALLENGE.pairs.map((_, i) => i + 1)].map((n) => `<option value="${n}"${n === (o.challenge ?? 0) ? ' selected' : ''}>${n ? `คู่ ${n} · ${CHALLENGE.pairs[n - 1].name}` : 'ปิด'}</option>`).join('')}</select></label>
          <label>Class<select name="cls">${CLASS_ORDER.map((c) => `<option value="${c}"${c === (o.cls ?? 'gunner') ? ' selected' : ''}>${CLASSES[c].icon} ${CLASSES[c].name}</option>`).join('')}</select></label>
        </div>
        <h3>ค่าพลังผู้เล่น</h3>
        <div class="row presets">${Object.keys(PRESETS).map((n) => `<button type="button" class="ghost" data-preset="${esc(n)}">${esc(n)}</button>`).join('')}</div>
        <div class="stat-grid">
          ${STAT_FIELDS.map(([key, label, step, min]) => `<label>${label}${capText(key)}<input name="${key}" type="number" min="${min}" step="${step}" value="${o.stats[key]}"></label>`).join('')}
        </div>
        <h3>การ์ดพิเศษ / Legendary (Lv · 0 = ไม่มี)</h3>
        <div class="stat-grid">
          ${PERK_FIELDS.map((key) => `<label>${esc(PERK_NAMES[key])} <span class="muted">(max ${STAT_CAPS[key]})</span><input name="${key}" type="number" min="0" max="${STAT_CAPS[key]}" step="1" value="${o.stats[key] ?? 0}"></label>`).join('')}
        </div>
        <p class="muted small">ค่าเริ่มต้นของเกม: HP ${PLAYER_BASE.hp} · ATK ${PLAYER_BASE.dmg} · ยิง ${PLAYER_BASE.fireRate}/s · ความเร็ว ${PLAYER_BASE.speed} · ระยะมอง ${PLAYER_BASE.vision} · Dash CD ${PLAYER_BASE.dashCooldown}s · ค่าในวงเล็บคือเพดานจากการ์ด (Dev ใส่เกินได้) · ค่าพลังทั้งหมดเป็นตัวเลขของ Gunner แล้วปรับตามสัดส่วนของ class ที่เลือกให้อัตโนมัติ</p>
        <button type="submit" class="play"><span>⚔</span> ${o.boss ? 'สู้บอสเลย' : 'เริ่มเล่น'}</button>
        <div class="hotkeys">${DEV_HOTKEYS.map(([k, d]) => `<span><kbd>${k}</kbd> ${esc(d)}</span>`).join('')}</div>
        <button type="button" class="ghost wide" data-act="back">← กลับเมนู</button>
      </form>`);
    const form = $('form') as HTMLFormElement;
    const read = () => {
      const fd = new FormData(form);
      const num = (k: string, def: number) => { const v = parseFloat(String(fd.get(k))); return Number.isFinite(v) ? v : def; };
      if (fd.has('loop')) o.loop = num('loop', 0);
      if (fd.has('stage')) o.stage = Math.max(1, Math.round(num('stage', 1)));
      o.bossHpMult = Math.max(0.1, num('bossHpMult', 1));
      o.god = fd.get('god') === 'on';
      o.nightmare = fd.get('nightmare') === 'on';
      o.challenge = Math.round(num('challenge', 0));
      o.cls = (fd.get('cls') as ClassId | null) ?? 'gunner';
      for (const [k, , , min] of STAT_FIELDS) o.stats[k] = Math.max(min, num(k, o.stats[k]));
      for (const k of PERK_FIELDS) o.stats[k] = Math.max(0, Math.min(STAT_CAPS[k], Math.round(num(k, o.stats[k] ?? 0))));
      saveDevOptions(o);
    };
    ui.querySelectorAll<HTMLButtonElement>('[data-boss]').forEach((b) => b.addEventListener('click', () => { read(); o.boss = (b.dataset.boss || null) as BossKind | null; render(); }));
    ui.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => b.addEventListener('click', () => { read(); o.stats = { ...PRESETS[b.dataset.preset!] }; saveDevOptions(o); render(); }));
    form.addEventListener('change', () => { read(); render(); });
    $('[data-act=back]').addEventListener('click', menu);
    form.addEventListener('submit', (e) => { e.preventDefault(); read(); startGame(o.challenge ? 'challenge' : o.nightmare ? 'nightmare' : 'normal', structuredClone(o)); });
  };
  render();
}

// ------------------------------------------------------------------ leaderboard
type BoardMode = Exclude<GameMode, 'casual'>; // Casual has no leaderboard
async function leaderboard(mode: BoardMode = 'normal') {
  const fromGameOver = !!game && !!lastStats;
  const label: Record<BoardMode, string> = { normal: 'Normal', nightmare: '☠ Nightmare', bossrush: '⚔ Boss Rush', bossrush_nm: '⚔☠ Boss Rush NM', challenge: '☠☠ Challenge' };
  const tabs = `<div class="tabs">${(['normal', 'nightmare', 'bossrush', 'bossrush_nm', 'challenge'] as BoardMode[]).map((t) => `<button class="${t === mode ? 'sel' : ''}" data-tab="${t}">${label[t]}</button>`).join('')}</div>`;
  const rush = isRush(mode);
  const wireTabs = () => ui.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => leaderboard(b.dataset.tab as BoardMode)));
  if (!fromGameOver) backdrop();
  const back = () => (fromGameOver && lastStats ? gameOverScreen(lastStats) : menu());
  show(`<div class="card board"><h2>🏆 Leaderboard</h2>${tabs}<p class="muted">กำลังโหลด…</p></div>`, fromGameOver ? 'dim' : '');
  try {
    const rows = await api.leaderboard(20, mode);
    const me = session?.kind === 'user' ? session.me.username : null;
    show(`
      <div class="card board">
        <h2>🏆 Leaderboard</h2>
        ${tabs}
        ${rows.length ? `<table>
          ${rush ? '<tr><th>#</th><th>ผู้เล่น</th><th>คะแนน</th><th>บอสที่ล้ม</th><th>เวลา</th></tr>' : '<tr><th>#</th><th>ผู้เล่น</th><th>คะแนน</th><th>Stage</th><th>เวลา</th><th>Kills</th><th>Lv</th></tr>'}
          ${rows.map((r) => `<tr class="${r.username === me ? 'me' : ''}"><td>${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</td><td>${esc(r.username)}</td><td><b>${r.score.toLocaleString()}</b></td>${rush
            ? `<td>${r.kills >= RUSH_BOSSES ? '✔ ' : ''}${r.kills} / ${RUSH_BOSSES}</td><td>${fmtTime(r.duration_s)}</td>`
            : `<td>${r.stage ?? '-'}</td><td>${fmtTime(r.duration_s)}</td><td>${r.kills}</td><td>${r.level}</td>`}</tr>`).join('')}
        </table>` : '<p class="muted">ยังไม่มีใครทำคะแนน เป็นคนแรกเลย!</p>'}
        <p class="muted small">Chapter ${CHAPTERS[0].id} · ${rush ? `คะแนน = บอสที่ล้ม × 1,000 + (ถ้าล้มครบ) โบนัสความเร็ว ${mode === 'challenge' ? '1,500' : '1,200'} − วินาที` : 'คะแนน = EXP × 10 + วินาทีที่รอด'} · แสดงคะแนนดีที่สุดของแต่ละคน</p>
        <button data-act="back">← กลับ</button>
      </div>`, fromGameOver ? 'dim' : '');
  } catch (e) {
    show(`<div class="card board"><h2>🏆 Leaderboard</h2>${tabs}<p class="error">${esc((e as Error).message)}</p><button data-act="back">← กลับ</button></div>`, fromGameOver ? 'dim' : '');
  }
  wireTabs();
  $('[data-act=back]').addEventListener('click', back);
}

// ------------------------------------------------------------------ game
let lastStats: GameStats | null = null;
let submitState: { status: 'saving' | 'saved' | 'error' | 'guest' | 'dev' | 'casual'; msg?: string } = { status: 'guest' };

function pauseMenu() {
  show(`
    <div class="card pause">
      <h2>⏸ พักเกม</h2>
      <div class="stack">
        <button class="primary" data-act="resume">เล่นต่อ${getDevice() === 'pc' ? ' (Esc)' : ''}</button>
        <button class="ghost" data-act="settings">⚙ ตั้งค่า</button>
        ${getDevice() === 'mobile' && canFullscreen() && !document.fullscreenElement ? '<button class="ghost" data-act="fullscreen">⛶ เต็มจอ</button>' : ''}
        <button class="ghost" data-act="quit">${currentDev ? '🛠 กลับ DEV MENU' : '🏳 ยอมแพ้ (บันทึกคะแนน)'}</button>
      </div>
      ${controls()}
    </div>`, 'dim');
  $('[data-act=resume]').addEventListener('click', () => game?.setPaused(false));
  $('[data-act=settings]').addEventListener('click', () => settingsMenu(pauseMenu));
  ui.querySelector('[data-act=fullscreen]')?.addEventListener('click', () => { goFullscreen(); setTimeout(pauseMenu, 400); });
  $('[data-act=quit]').addEventListener('click', () => {
    if (currentDev || !game) { if (currentDev) devMenu(); else menu(); return; }
    hide();
    game.surrender(); // ends the run like a death: stats are saved and the result screen shows
  });
}

/** Settings: volume, and PC or mobile controls (with how to play for that one). `back` returns where it came from. */
function settingsMenu(back: () => void) {
  const v = audio.volume, dev = getDevice(), inGame = back === pauseMenu;
  const row = (id: string, label: string, val: number) => `
    <label class="vol-row">
      <span>${label}</span>
      <input type="range" min="0" max="100" step="5" value="${Math.round(val * 100)}" data-vol="${id}">
      <b data-out="${id}">${Math.round(val * 100)}%</b>
    </label>`;
  show(`
    <div class="card pause settings">
      <h2>⚙ ตั้งค่า</h2>
      <div class="vol-list">
        ${row('music', '🎵 เพลง', v.music)}
        ${row('sfx', '💥 เสียงเอฟเฟกต์', v.sfx)}
      </div>
      <label class="vol-row check"><input type="checkbox" data-act="mute" ${audio.isMuted ? 'checked' : ''}> ปิดเสียงทั้งหมด${dev === 'pc' ? ' (M)' : ''}</label>
      <div class="device-pick">
        <span>อุปกรณ์</span>
        <button class="${dev === 'pc' ? 'sel' : ''}" data-device="pc">🖥 PC</button>
        <button class="${dev === 'mobile' ? 'sel' : ''}" data-device="mobile">📱 Mobile</button>
      </div>
      ${dev === 'mobile' ? `<div class="device-pick">
        <span>การยิง</span>
        <button class="${getAutoAim() ? '' : 'sel'}" data-auto="0">👆 ยิงเอง</button>
        <button class="${getAutoAim() ? 'sel' : ''}" data-auto="1">🎯 อัตโนมัติ</button>
      </div>
      <p class="muted small">อัตโนมัติ: เล็งและยิงตัวที่ใกล้สุดเอง (ลากจอขวาเพื่อเล็งเองได้) · ด่าน Mirthmaker ต้องยิงเองเสมอ</p>` : ''}
      ${controls(dev)}
      ${dev === 'mobile' ? '<p class="muted small">📌 เล่นเต็มจอ: Android เข้าเกมแล้วจะเต็มจอเอง · iPhone กด Share → Add to Home Screen แล้วเปิดจากไอคอน</p>' : ''}
      <p class="muted small">บันทึกไว้ในเครื่องนี้อัตโนมัติ</p>
      <div class="stack"><button class="primary" data-act="back">← กลับ</button></div>
    </div>`, inGame ? 'dim' : undefined);
  ui.querySelectorAll<HTMLButtonElement>('[data-device]').forEach((b) => b.addEventListener('click', () => {
    setDevice(b.dataset.device as Device);
    applyDevice();
    game?.setMobile(getDevice() === 'mobile');
    settingsMenu(back);
  }));
  ui.querySelectorAll<HTMLButtonElement>('[data-auto]').forEach((b) => b.addEventListener('click', () => {
    setAutoAim(b.dataset.auto === '1');
    game?.setMobile(getDevice() === 'mobile');
    settingsMenu(back);
  }));
  for (const el of Array.from(document.querySelectorAll<HTMLInputElement>('[data-vol]'))) {
    const kind = el.dataset.vol as 'music' | 'sfx';
    el.addEventListener('input', () => {
      audio.setVolume(kind, Number(el.value) / 100);
      $(`[data-out=${kind}]`).textContent = `${el.value}%`;
    });
    if (kind === 'sfx') el.addEventListener('change', () => audio.sfx('pickup'));
  }
  $<HTMLInputElement>('[data-act=mute]').addEventListener('change', () => { audio.toggleMute(); refreshSoundBtn(); });
  $('[data-act=back]').addEventListener('click', () => back());
}

function startGame(mode: GameMode = 'normal', dev: DevOptions | null = null) {
  if (dev && !isAdmin()) dev = null;
  if (mode !== 'normal' && mode !== 'casual' && !dev && !modeOpen(mode)) mode = 'normal';
  currentDev = dev;
  currentMode = mode;
  // the class: the dev menu's pick, else the last one chosen (Gunner unless the others are open)
  const cls: ClassId = dev ? dev.cls ?? 'gunner' : currentCls !== 'gunner' && !classesOpen() ? 'gunner' : currentCls;
  justUnlocked = false; justUnlockedNmRush = false; justUnlockedChallenge = false; coinsEarned = 0;
  if (getDevice() === 'mobile') goFullscreen();
  stopGame();
  scene.stop();
  hide();
  lastStats = null;
  document.body.classList.add('playing');
  audio.unlock();
  audio.music('battle');
  runId = null;
  if (session?.kind === 'user' && !dev && mode !== 'casual') { // Casual scores are never saved
    api.startRun(mode).then((id) => { runId = id; }).catch(() => { runId = null; });
  }
  game = new Game(canvas, {
    onLevelUp(choices, level, player, canReroll, kind) {
      const keys = choices.map((_, i) => i + 1).join(' / ');
      const touch = getDevice() === 'mobile';
      const head = kind === 'shrine' ? `<h2 class="shrine-title">SHRINE</h2><p class="muted">รับพรได้ 1 อย่าง แต่ทุกพรมีราคาที่ต้องจ่าย (${touch ? 'แตะการ์ด' : `กด ${keys}`}) · หรือเดินจากไปก็ได้</p>`
        : kind === 'supply' ? `<h2 class="supply-title">SUPPLY DROP</h2><p class="muted">การ์ดโบนัส เลือก 1 ใบ (${touch ? 'แตะการ์ด' : `กด ${keys}`})</p>`
        : kind === 'wisp' ? `<h2 class="supply-title">GOLDEN WISP</h2><p class="muted">จับได้แล้ว! การ์ดโบนัส เลือก 1 ใบ (${touch ? 'แตะการ์ด' : `กด ${keys}`})</p>`
        : `<h2>LEVEL UP! <span>Lv ${level}</span></h2><p class="muted">เลือกอัปเกรด 1 อย่าง (${touch ? 'แตะการ์ด' : `กด ${keys}`})</p>`;
      const side = kind === 'shrine' ? `<button class="reroll skip">✕ ไม่รับพร <kbd>Esc</kbd></button>`
        : kind === 'level' ? `<button class="reroll" ${canReroll ? '' : 'disabled'} title="สุ่มการ์ดใหม่ทั้ง 4 ใบ (1 ครั้งต่อการเลเวลอัป)">↻ สุ่มใหม่ <kbd>R</kbd><small>${canReroll ? 'เหลือ 1 ครั้ง' : 'ใช้แล้ว'}</small></button>` : '';
      show(`
        <div class="levelup pick-${kind}">
          ${head}
          <div class="choices">
            ${choices.map((c, i) => {
              const kind = c.kind ?? CARD_KIND[c.id] ?? 'offense', t = KIND_THEME[kind];
              const motes = Array.from({ length: 7 }, (_, j) => `<i style="left:${8 + j * 13}%;animation-delay:${(-j * 0.37).toFixed(2)}s;animation-duration:${(1.6 + (j % 3) * 0.5).toFixed(1)}s"></i>`).join('');
              const ribbon = c.rarity === 'rare' ? '<span class="rarity">RARE ×2</span>' : c.rarity === 'legendary' ? '<span class="rarity">★ LEGENDARY</span>' : '';
              return `<button class="choice k-${kind} r-${c.rarity}" data-i="${i}" style="--c:${t.c};--c2:${t.c2};--dk:${t.dk};animation-delay:${i * 70}ms">
                <kbd>${i + 1}</kbd><span class="tag">${t.label}</span>${ribbon}
                <span class="art"><span class="motes">${motes}</span>${cardArt(c.id, kind)}</span>
                <b>${esc(c.name)}</b><small>${esc(c.desc)}</small>${c.preview ? `<em class="preview">${esc(c.preview(player))}</em>` : ''}
              </button>`;
            }).join('')}
          </div>
        </div>
        ${side}`, 'dim');
      ui.querySelector<HTMLButtonElement>('.reroll')?.addEventListener('click', () => { if (kind === 'shrine') { game?.skipShrine(); hide(); } else game?.reroll(); });
      ui.querySelectorAll<HTMLButtonElement>('.choice').forEach((b) => b.addEventListener('click', () => { game?.chooseUpgrade(Number(b.dataset.i)); if (game?.state !== 'levelup') hide(); }));
      // keyboard choice is handled by the game; hide overlay once it resumes
      const poll = () => { if (!game) return; if (game.state === 'running') hide(); else if (game.state === 'levelup') requestAnimationFrame(poll); };
      requestAnimationFrame(poll);
    },
    onPause(paused) {
      if (!paused) { hide(); return; }
      pauseMenu();
    },
    onGameOver(stats) {
      lastStats = stats;
      audio.music(null);
      audio.sfx('gameover');
      if (currentDev) {
        submitState = { status: 'dev' };
      } else if (currentMode === 'casual') {
        submitState = { status: 'casual' };
      } else if (session?.kind === 'guest') {
        session.best = Math.max(session.best, stats.score);
        session.games++;
        submitState = { status: 'guest' };
      } else if (session?.kind === 'user') {
        submitState = { status: 'saving' };
        void submit(stats);
      }
      setTimeout(() => { if (lastStats === stats) gameOverScreen(stats); }, 900);
    },
  }, mode, dev, cls);
  if (dev && import.meta.env.DEV) (window as unknown as { __sr: Game }).__sr = game; // local dev server only: lets test scripts drive boss skills
}

async function submit(stats: GameStats) {
  try {
    // the run id request may still be in flight if the player died very fast
    for (let i = 0; i < 20 && !runId; i++) await new Promise((r) => setTimeout(r, 150));
    if (!runId) throw new ApiError('บันทึกไม่สำเร็จ (เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ตอนเริ่มเกม)');
    const res = await api.submitScore(runId, stats);
    runId = null;
    justUnlocked = !!res.unlocked_nightmare;
    justUnlockedNmRush = !!res.unlocked_nmrush;
    justUnlockedChallenge = !!res.unlocked_challenge;
    coinsEarned = res.coins_earned ?? 0;
    const me = await api.me();
    if (me && session?.kind === 'user') session.me = me;
    submitState = { status: 'saved' };
  } catch (e) {
    submitState = { status: 'error', msg: (e as Error).message };
  }
  if (lastStats === stats && ui.querySelector('.gameover')) gameOverScreen(stats);
}

function gameOverScreen(s: GameStats) {
  let saveLine = '';
  if (submitState.status === 'casual') saveLine = `<p class="muted">🌙 Casual · ไม่บันทึกคะแนน</p>`;
  else if (submitState.status === 'dev') saveLine = `<p class="muted">🛠 DEV run · ไม่บันทึกคะแนน</p>`;
  else if (submitState.status === 'guest') saveLine = `<p class="muted">👻 Guest ไม่บันทึกคะแนน · <a href="#" data-act="register">สมัครสมาชิก</a> เพื่อขึ้น Leaderboard</p>`;
  else if (submitState.status === 'saving') saveLine = `<p class="muted">กำลังบันทึกคะแนน…</p>`;
  else if (submitState.status === 'saved' && session?.kind === 'user') {
    const m = session.me;
    saveLine = s.mode === 'challenge'
      ? `<p class="ok">✓ บันทึกแล้ว · ☠☠ Best ${(m.best_challenge ?? 0).toLocaleString()}${s.score >= (m.best_challenge ?? 0) ? ' · <b>NEW BEST!</b>' : ''}</p>`
      : s.mode === 'bossrush_nm'
      ? `<p class="ok">✓ บันทึกแล้ว · ⚔☠ Best ${(m.best_bossrush_nm ?? 0).toLocaleString()}${s.score >= (m.best_bossrush_nm ?? 0) ? ' · <b>NEW BEST!</b>' : ''}</p>`
      : s.mode === 'bossrush'
      ? `<p class="ok">✓ บันทึกแล้ว · ⚔ Best ${(m.best_bossrush ?? 0).toLocaleString()}${s.score >= (m.best_bossrush ?? 0) ? ' · <b>NEW BEST!</b>' : ''}</p>`
      : s.mode === 'nightmare'
      ? `<p class="ok">✓ บันทึกแล้ว · ☠ Best ${(m.best_nightmare ?? 0).toLocaleString()}${s.score >= (m.best_nightmare ?? 0) ? ' · <b>NEW BEST!</b>' : ''}</p>`
      : `<p class="ok">✓ บันทึกแล้ว · Best ${m.best_score.toLocaleString()} · อันดับ #${m.rank}${s.score >= m.best_score ? ' · <b>NEW BEST!</b>' : ''}</p>`;
    if (coinsEarned > 0) saveLine += `<p class="coins-earned">💰 +${coinsEarned.toLocaleString()} <span class="muted">· มีทั้งหมด ${(m.coins ?? 0).toLocaleString()}</span></p>`;
    if (justUnlocked) saveLine += `<p class="unlock">☠ ปลดล็อกโหมด NIGHTMARE แล้ว!</p>`;
    if (justUnlockedNmRush) saveLine += `<p class="unlock">⚔☠ ปลดล็อกโหมด BOSS RUSH NIGHTMARE แล้ว!</p>`;
    if (justUnlockedChallenge) saveLine += `<p class="unlock">☠☠ ปลดล็อกโหมด CHALLENGE แล้ว!</p>`;
  } else saveLine = `<p class="error">${esc(submitState.msg ?? 'บันทึกไม่สำเร็จ')}</p>`;
  show(`
    <div class="card gameover">
      <h2${s.cleared ? ` class="win${!isRush(s.mode) ? ' ch' : ''}"` : ''}>${s.cleared ? (s.mode === 'challenge' ? 'CHALLENGE CLEARED' : isRush(s.mode) ? 'BOSS RUSH CLEARED' : `CHAPTER ${CHAPTERS[0].id} CLEAR`) : s.surrendered ? 'SURRENDERED' : 'YOU DIED'}</h2>
      ${s.cleared && !isRush(s.mode) ? `<p class="ch-clear">จบบทที่ ${CHAPTERS[0].id} · ${esc(CHAPTERS[0].th)} — ${esc(CHAPTERS[0].name)}</p>` : `<p class="ch-clear">Chapter ${CHAPTERS[0].id} · ${esc(CHAPTERS[0].name)}</p>`}
      ${s.mode === 'nightmare' ? '<p class="nm-tag">☠ NIGHTMARE</p>' : s.mode === 'bossrush_nm' ? '<p class="nm-tag">⚔☠ BOSS RUSH NIGHTMARE</p>' : s.mode === 'challenge' ? '<p class="nm-tag">☠☠ CHALLENGE</p>' : s.mode === 'bossrush' ? '<p class="nm-tag rush">⚔ BOSS RUSH</p>' : s.mode === 'casual' ? '<p class="nm-tag casual">🌙 CASUAL</p>' : ''}
      <div class="score">${s.score.toLocaleString()}</div>
      ${isRush(s.mode) ? `<div class="stats">
        <div><b>${s.mode === 'challenge' ? s.kills : s.stage - 1} / ${RUSH_BOSSES}</b><small>บอสที่ล้ม</small></div>
        <div><b>${fmtTime(s.seconds)}</b><small>เวลา</small></div>
      </div>` : `<div class="stats">
        <div><b>${fmtTime(s.seconds)}</b><small>เวลารอด</small></div>
        <div><b>${s.kills}</b><small>Kills</small></div>
        <div><b>${s.exp}</b><small>EXP</small></div>
        <div><b>${s.level}</b><small>Level</small></div>
        <div><b>${s.stage}</b><small>Stage</small></div>
      </div>`}
      ${saveLine}
      <button class="play" data-act="again"><span>↻</span> PLAY AGAIN</button>
      <div class="row">
        ${currentDev ? '<button class="dev-btn" data-act="dev">🛠 DEV MENU</button>' : '<button data-act="board">🏆 Leaderboard</button>'}
        <button class="ghost" data-act="menu">เมนูหลัก</button>
      </div>
    </div>`, 'dim');
  const dev = currentDev, mode = currentMode;
  $('[data-act=again]').addEventListener('click', () => startGame(mode, dev));
  ui.querySelector('[data-act=dev]')?.addEventListener('click', devMenu);
  ui.querySelector('[data-act=board]')?.addEventListener('click', () => leaderboard(mode === 'casual' ? 'normal' : mode));
  $('[data-act=menu]').addEventListener('click', menu);
  ui.querySelector('[data-act=register]')?.addEventListener('click', (e) => { e.preventDefault(); session = null; authForm('register'); });
}

// ------------------------------------------------------------------ boot
(async () => {
  menu(); // show the PLAY button immediately; account info fills in when ready
  try {
    const me = await api.me();
    // only adopt the account if the player hasn't already started a guest run
    if (me && !session) { session = { kind: 'user', me }; if (!game && ui.querySelector('.menu')) menu(); }
  } catch { /* offline: guest play still works */ }
})();
