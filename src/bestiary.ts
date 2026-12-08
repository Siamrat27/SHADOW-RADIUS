// Bestiary data and live portraits. Portraits use the game's own drawing code; monsters the player
// hasn't met are drawn as a black silhouette with no information.
import { drawBoss } from './game/boss';
import { BOSS_ROSTER, BossKind, MONSTERS, MonsterKind, NIGHTMARE, UNLOCKS } from './game/config';
import { createMonster, drawMonster } from './game/monster';
import { isSeen, isSeenKey } from './game/seen';
import { auraelOpeners } from './game/aurael';
import { drawNmGround, drawNmRim } from './game/nightmare';

export interface Skill { name: string; desc: string; }
export interface Entry {
  kind: MonsterKind;
  /** Extra kinds that count as "met" for this entry (e.g. Luna for the twins). */
  also?: MonsterKind[];
  name: string; title?: string; epithet?: string;
  hp: number; atk: number; speed: number; exp: number;
  atkText?: string; speedText?: string;
  /** Where it is found, shown once met (e.g. "ตั้งแต่ Stage 4"). */
  where: string;
  skills: Skill[];
  /** Skills only shown once `secretKey` has been seen (a hidden second form). */
  secret?: Skill[]; secretKey?: string;
  /** Bosses: the extra move it only uses in Nightmare (not made yet = an empty slot in Game Info). */
  nmSkill?: Skill;
}

/** Kinds that unlock by play time within a stage rather than by stage. */
const TIMED: Partial<Record<MonsterKind, string>> = { sprinter: 'ตั้งแต่ Stage 1 เมื่อเล่นไปสักพัก', spitter: 'ตั้งแต่ Stage 1 เมื่อเล่นไปสักพัก', brute: 'ตั้งแต่ Stage 1 เมื่อเล่นไปสักพัก' };

function whereFound(kind: MonsterKind): string {
  const d = MONSTERS[kind];
  if (d.boss) return `บอสประจำ Stage ${BOSS_ROSTER.indexOf(kind as BossKind) + 1}`;
  if (TIMED[kind]) return TIMED[kind]!;
  const u = UNLOCKS.find((q) => q.kind === kind);
  const st = u?.minStage ?? 1;
  const after = st > 1 ? MONSTERS[BOSS_ROSTER[(st - 2) % BOSS_ROSTER.length]] : null;
  return `ตั้งแต่ Stage ${st}` + (after ? ` (หลังชนะ ${after.title ?? after.name})` : '');
}

const mk = (kind: MonsterKind, skills: Skill[], extra: Partial<Entry> = {}): Entry => {
  const d = MONSTERS[kind];
  return { kind, name: d.name, title: d.title, epithet: d.epithet, hp: d.hp, atk: d.dmg, speed: d.speed, exp: d.exp, skills, where: whereFound(kind), ...extra };
};

export const REGULAR: Entry[] = [
  mk('zombie', [{ name: 'ตะปบ', desc: 'เดินเข้าหาแล้วตะปบ มักมาเป็นฝูง' }]),
  mk('sprinter', [{ name: 'Dash', desc: 'สั่นตัวเตือนแล้วพุ่งเข้าใส่' }]),
  mk('brute', [
    { name: 'Knockback', desc: 'ทุบหนักจนกระเด็น' },
    { name: 'หนังหนา', desc: 'ถึกกว่ามอนสเตอร์ทั่วไป' },
  ]),
  mk('spitter', [{ name: 'Acid Spit', desc: 'ถ่มกรดใส่จากระยะไกล' }]),
  mk('bomber', [
    { name: 'Self-Destruct', desc: 'วิ่งเข้ามาจุดชนวนแล้วระเบิดตัวเอง' },
    { name: 'ไม่ได้ EXP', desc: 'ถ้ามันระเบิดเองจะไม่ได้ EXP' },
  ]),
  mk('thornback', [
    { name: 'Thorn Burst', desc: 'ยิงหนามออกรอบตัว' },
    { name: 'กระดองหนา', desc: 'เดินช้าแต่ถึกมาก' },
  ]),
  mk('aegis', [
    { name: 'Shield Wall', desc: 'โล่ด้านหน้ากันกระสุน และหันตามคุณ' },
    { name: 'Shield Slam', desc: 'กระแทกโล่ลงพื้นจนกระเด็น' },
  ]),
  mk('drake', [
    { name: 'Flame Breath', desc: 'พ่นไฟเป็นแนวยาว 7 ช่องข้างหน้า พื้นที่โดนไฟจะลุกไหม้ 3 วินาที' },
    { name: 'ติดไฟ', desc: 'โดนไฟหรือเดินผ่านพื้นที่ไฟลุก จะติดไฟ เสีย 20% ของ ATK ทุก 2 วินาที นาน 10 วินาที (Dash ผ่านได้)' },
  ]),
];

export const BOSSES: Entry[] = [
  mk('juggernaut', [
    { name: 'Cleave', desc: 'ฟันกวาดด้านหน้า' },
    { name: 'Rampage Dash', desc: 'พุ่งชนต่อเนื่อง' },
    { name: 'Seismic Slam', desc: 'ทุบพื้นรอบตัว' },
    { name: 'Bloodlust', desc: 'คลั่งเมื่อใกล้ตาย' },
  ]),
  mk('warden', [
    { name: 'Orb Nova', desc: 'ยิงลูกพลังออกรอบทิศ' },
    { name: 'Abyss Beam', desc: 'ยิงเลเซอร์ที่หมุนตามคุณ' },
    { name: 'Bloodlust', desc: 'คลั่งเมื่อใกล้ตาย' },
  ]),
  mk('reaper', [
    { name: 'Reaper Sweep', desc: 'ฟันเคียวกวาดวงกว้าง' },
    { name: 'Shadow Step', desc: 'หายตัวไปโผล่ตรงไหนก็ได้รอบตัวคุณ แล้วฟันทันที' },
    { name: 'Veil', desc: 'ล่องหนและไม่รับดาเมจ' },
    { name: 'Bloodlust', desc: 'คลั่งเมื่อใกล้ตาย' },
  ]),
  mk('sol', [
    { name: 'HP ร่วม · Twin Ward', desc: 'สองตัวใช้ HP ร่วมกัน และผลัดกันมีโล่' },
    { name: 'Twin Fang · Solar Lunge', desc: 'Sol ฟันประชิดและพุ่งชน' },
    { name: 'Moon Bolt · Crescent Rain', desc: 'Luna ยิงจากระยะไกลและเรียกเศษจันทร์ตกใส่' },
    { name: 'Total Eclipse', desc: 'รวมร่างเป็นแกนที่กำลังจะระเบิด' },
    { name: 'Solar Flare', desc: 'คลั่งเมื่อใกล้ตาย' },
    { name: 'Supernova', desc: 'ดิ้นรนครั้งสุดท้ายก่อนตาย' },
  ], {
    name: 'Sol & Luna', also: ['luna'],
    atkText: `${MONSTERS.sol.dmg} / ${MONSTERS.luna.dmg}`, speedText: `${MONSTERS.sol.speed} / ${MONSTERS.luna.speed}`,
  }),
  mk('wraith', [
    { name: 'คำสาป', desc: 'ดวงวิญญาณของมันสาปให้คุณควบคุมตัวเองไม่ได้' },
    { name: 'Soul Flame', desc: 'ยิงเปลวไฟวิญญาณจากตะเกียง' },
    { name: 'Phantom Glide', desc: 'ลอยพุ่งไปดักหน้า' },
    { name: 'Snuff the Light', desc: 'ดูดแสงจนมองไม่เห็น' },
    { name: 'Wisp Swarm', desc: 'ปล่อยดวงวิญญาณลอยตามมาระเบิดใส่' },
    { name: 'Grasping Dead', desc: 'มือคนตายโผล่จากพื้นมาจับตัว' },
    { name: 'Soul Chain', desc: 'ล่ามโซ่ลากคุณเข้าหา' },
    { name: 'Lantern Sweep', desc: 'กวาดลำแสงตะเกียงรอบตัว' },
    { name: 'Soul Harvest', desc: 'เรียกวิญญาณมาฟื้นพลังให้ตัวเอง' },
    { name: 'Last Light', desc: 'ดับแสงทั้งฉากเมื่อใกล้ตาย' },
  ]),
  mk('pyre', [
    { name: 'พื้นไฟ', desc: 'ทุกท่าทิ้งไฟไว้บนพื้น' },
    { name: 'Infernal Claw', desc: 'ตะปบไฟระยะประชิด' },
    { name: 'Brimstone Orb', desc: 'ขว้างลูกไฟจากระยะไกล' },
    { name: 'Hellfire Breath', desc: 'พ่นไฟเป็นแนวยาว' },
    { name: 'Rain of Ruin', desc: 'จมหายลงพื้นแล้วเรียกฝนอุกกาบาต' },
    { name: 'Eruption', desc: 'ทำให้ไฟบนพื้นระเบิด' },
    { name: 'Inferno', desc: 'ลุกเป็นไฟเมื่อใกล้ตาย' },
  ]),
  mk('mirth', [
    { name: 'House Rules', desc: 'ทำร้ายมันไม่ได้ ต้องชนะเกมของมัน' },
    { name: 'Floor Dance', desc: 'เกมเต้นบนกระดานที่ระเบิดได้' },
    { name: 'Shell Game', desc: 'เกมทายว่าไพ่อยู่ใต้หมวกใบไหน' },
    { name: 'Hot Potato', desc: 'เกมโยนระเบิดกลับไปกลับมา' },
    { name: 'All In', desc: 'เดิมพันครั้งสุดท้าย' },
  ]),
  mk('aurael', [
    { name: 'Radiant Bolt', desc: 'ยิงลูกแสงเป็นพัด' },
    { name: 'Judgment Lances', desc: 'หอกแสงตกจากฟ้าใส่จุดที่คุณยืนทีละเล่ม' },
    { name: 'Halo Rings', desc: 'วงแหวนแสงขยายออกจากตัว วิ่งเข้าช่องว่างให้ทัน' },
    { name: 'Feather Volley', desc: 'ขนนกปักพื้นแล้วระเบิดเป็นแสงรูป + และ x สลับกัน' },
    { name: 'Cross of Heaven', desc: 'ลำแสงหมุนรอบตัว' },
    { name: 'Absolution', desc: 'แสงกลืนทั้งสนาม หลบเข้าเงาขนนกให้ทัน' },
    { name: "Heaven's Grasp", desc: 'ถ้าหนีห่างเกินไป มือจากพื้นจะจับ ลากกลับมาหาบอส และโดนดาเมจที่หลบไม่ได้' },
    { name: 'Choir of Heaven', desc: 'เงาสะท้อนสองร่างมาร่ายเวทพร้อมกันเมื่อใกล้ตาย' },
  ], {
    secretKey: 'aurael:fallen',
    secret: [
      { name: 'ร่างที่ตกสวรรค์', desc: 'ฟื้นคืนเต็มหลอดหลังแสร้งตาย และฉากจะมืดลง' },
      { name: 'Fallen Dive', desc: 'โจนขึ้นฟ้า เงาไล่ตามคุณแล้วดิ่งลงมา ทิ้งไฟดำไว้' },
      { name: 'Inverted Judgment', desc: 'พื้นแตกเป็นแนวไล่ตามคุณ หนามมืดผุดขึ้นตามแนว' },
      { name: 'Broken Halo', desc: 'ขว้างเศษวงแหวนที่แตก แล้วมันจะบินกลับ' },
      { name: 'Black Feather Storm', desc: 'พายุขนนกดำหมุนเป็นเกลียวสองทาง' },
      { name: 'Mark of Sin', desc: 'ประทับตราบนตัวคุณ แล้วระเบิดตรงจุดที่คุณยืน' },
      { name: 'Paradise Lost', desc: 'ความมืดบีบสนามเข้ามา รอดให้ได้ แล้วมันจะใช้แสงสลับความมืดไม่หยุด' },
    ],
  }),
];

/** Each boss's Nightmare-only skill (Game Info's Nightmare page). */
const NM_SKILLS: Partial<Record<MonsterKind, Skill>> = {
  juggernaut: { name: 'Titan Fall', desc: 'กระโดดหายขึ้นฟ้า เงาไล่ตามคุณ แล้วหยุดนิ่งครู่หนึ่งก่อนกระแทกลงมา หินแตกพุ่งออกเป็นรูปดาว 8 ทิศ' },
  warden: { name: 'Maelstrom', desc: 'หลุมดำดูดคุณเข้าหาตัว 4 วินาที ระหว่างนั้นลูกพลังหมุนเป็นเกลียวออกมา ถ้าถูกดูดถึงตัวจะโดนหนัก (Dash ช่วยหนีได้)' },
  reaper: { name: 'Phantom Harvest', desc: 'เงา 4 ตนล้อมคุณ 4 ทิศ แสดงแนวเคียวไว้ก่อน แล้วฟันทีละตนตามเข็มนาฬิกา จุดที่เพิ่งฟันไปคือที่ปลอดภัย' },
  sol: { name: 'Binary Orbit', desc: 'Sol กับ Luna ผูกกันด้วยสายเพลิงแล้วหมุนรอบจุดหนึ่ง กวาดทั้งวง Dash ข้ามสายหรืออยู่นอกวง' },
  wraith: { name: 'Pale Procession', desc: 'กำแพงวิญญาณ 3 แถวเดินผ่านความมืด แต่ละแถวมีช่องว่างเดียวที่มีตะเกียงส่องไว้ และอยู่คนละตำแหน่ง' },
  pyre: { name: 'Hellgate', desc: 'เปิดประตูนรก 2 บาน ปล่อย Ember Drake ออกมาเรื่อย ๆ จนกว่าจะยิงประตูพัง' },
  mirth: { name: 'Copycat', desc: 'เกมใหม่: ช่องบนกระดานจะสว่างตามลำดับ เดินไปเหยียบให้ถูกลำดับ (3 → 5 ช่อง) เหยียบผิดช่องจะระเบิด' },
  aurael: { name: 'Scales of Judgment', desc: '(ร่างตกสวรรค์) เส้นหมุนแบ่งสนามเป็นฝั่งแสงกับฝั่งมืด แต่ละครั้งจะประกาศว่าฝั่งไหนโดนพิพากษา ข้ามเส้นให้ทัน' },
};
for (const e of BOSSES) e.nmSkill = NM_SKILLS[e.kind];

/** The skills an entry shows right now (secret ones once revealed; on the Nightmare page, revealed in Nightmare). */
export const entrySkills = (e: Entry, nm = false) => (e.secret && e.secretKey && isSeenKey((nm ? 'nm:' : '') + e.secretKey) ? [...e.skills, ...e.secret] : e.skills);

/** Met at all (Normal page), or met in Nightmare (Nightmare page, bosses). */
export const entrySeen = (e: Entry, nm = false) => nm
  ? [e.kind, ...(e.also ?? [])].some((k) => isSeenKey('nm:' + k))
  : isSeen(e.kind) || !!e.also?.some(isSeen);

/** A boss entry with its Nightmare numbers: HP / ATK / EXP × bossMult (the Mirthmaker's HP is its games: 4, Nightmare adds Copycat). */
export function nightmareEntry(e: Entry): Entry {
  const k = NIGHTMARE.bossMult;
  const scale = (t?: string) => t?.replace(/\d+(\.\d+)?/g, (n) => String(Math.round(Number(n) * k)));
  return { ...e, hp: e.kind === 'mirth' ? e.hp + 1 : e.hp * k, atk: e.atk * k, exp: e.exp * k, atkText: scale(e.atkText) };
}

// ------------------------------------------------------------------ portraits
/** Draws one frame of an entry's portrait. `view` = world units across the canvas. */
/** `nm`: the Nightmare look (red aura, spike ring, crimson rim, in Bloodlust). */
function drawPortrait(ctx: CanvasRenderingContext2D, e: Entry, w: number, h: number, silhouette: boolean, scratch: HTMLCanvasElement, nm = false) {
  const boss = !!MONSTERS[e.kind].boss;
  const r = MONSTERS[e.kind].radius;
  const view = e.kind === 'sol' ? 7.5 : e.kind === 'aurael' ? r * 7.4 : boss ? r * 4.6 : r * 4.2;
  const S = w / view;
  scratch.width = w; scratch.height = h;
  const g = scratch.getContext('2d')!;
  g.setTransform(S, 0, 0, S, w / 2, h / 2 + (boss ? 0 : r * 0.15 * S));
  const mons = portraitMonsters(e, nm && boss);
  if (nm && boss && !silhouette) for (const m of mons) drawNmGround(g, m);
  for (const m of mons) (boss ? drawBoss : drawMonster)(g, m);
  if (nm && boss && !silhouette) for (const m of mons) drawNmRim(g, m, 2.5);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (silhouette) {
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#050608'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
  }
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  if (silhouette) { ctx.shadowColor = 'rgba(196,34,59,0.8)'; ctx.shadowBlur = 10; }
  ctx.drawImage(scratch, 0, 0);
  ctx.restore();
}

const cache = new Map<string, ReturnType<typeof createMonster>[]>();
function portraitMonsters(e: Entry, nm = false) {
  const key = (nm ? 'nm:' : '') + e.kind;
  let list = cache.get(key);
  if (!list) {
    if (e.kind === 'sol') {
      const sol = createMonster(1, 'sol', -1.9, 0.3), luna = createMonster(2, 'luna', 2.0, -0.4);
      sol.partner = luna; luna.link = sol;
      sol.faceX = 0.6; sol.faceY = 0.8; luna.faceX = -0.6; luna.faceY = 0.8;
      list = [luna, sol];
    } else {
      const m = createMonster(1, e.kind, 0, e.kind === 'aurael' ? 0.35 : 0);
      m.faceX = 0.6; m.faceY = 0.8;
      if (e.kind === 'aurael') auraelOpeners(m);
      list = [m];
    }
    if (nm && e.kind !== 'aurael' && e.kind !== 'mirth') for (const m of list) m.enraged = true; // its Bloodlust look
    cache.set(key, list);
  }
  // Nightmare page: Aurael in its Fallen form (where its Nightmare skill is) once met there
  if (nm && e.kind === 'aurael' && list[0].aurael) list[0].aurael.phase = isSeenKey('nm:aurael:fallen') ? 2 : 1;
  {
  }
  for (const m of list) m.wobble += 0.05;
  return list;
}

/** Animates every `canvas[data-portrait]` inside `root` until they leave the page. */
export function animatePortraits(root: HTMLElement, entries: Entry[], nm = false) {
  const canvases = Array.from(root.querySelectorAll<HTMLCanvasElement>('canvas[data-portrait]'));
  const scratch = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const c of canvases) { c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr; }
  const tick = () => {
    if (!canvases.some((c) => c.isConnected)) return;
    for (const c of canvases) {
      const e = entries.find((x) => x.kind === c.dataset.portrait);
      if (e) drawPortrait(c.getContext('2d')!, e, c.width, c.height, !entrySeen(e, nm), scratch, nm);
    }
    requestAnimationFrame(tick);
  };
  tick();
}
