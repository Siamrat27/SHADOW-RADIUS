// Bestiary data and live portraits. Portraits use the game's own drawing code; monsters the player
// hasn't met are drawn as a black silhouette with no information.
import { drawBoss } from './game/boss';
import { MONSTERS, MonsterKind } from './game/config';
import { createMonster, drawMonster } from './game/monster';
import { isSeen } from './game/seen';

export interface Skill { name: string; desc: string; }
export interface Entry {
  kind: MonsterKind;
  /** Extra kinds that count as "met" for this entry (e.g. Luna for the twins). */
  also?: MonsterKind[];
  name: string; title?: string; epithet?: string;
  hp: number; atk: number; speed: number; exp: number;
  atkText?: string; speedText?: string;
  skills: Skill[];
}

const mk = (kind: MonsterKind, skills: Skill[], extra: Partial<Entry> = {}): Entry => {
  const d = MONSTERS[kind];
  return { kind, name: d.name, title: d.title, epithet: d.epithet, hp: d.hp, atk: d.dmg, speed: d.speed, exp: d.exp, skills, ...extra };
};

export const REGULAR: Entry[] = [
  mk('zombie', [{ name: 'ตะปบ', desc: 'เดินเข้าหาช้าๆ แล้วตะปบเมื่ออยู่ประชิด มาเป็นฝูง อย่าปล่อยให้ล้อม' }]),
  mk('sprinter', [{ name: 'Dash', desc: 'เมื่อเข้าใกล้ราว 3 ช่อง จะสั่นตัวเตือนแล้วพุ่งตรงเข้าใส่ หลบออกด้านข้าง' }]),
  mk('brute', [
    { name: 'Knockback', desc: 'ง้างหมัดช้า แต่ทุบแรงและกระเด็นถอยหลัง 2 ช่อง' },
    { name: 'หนังหนา', desc: 'HP สูงมาก ใช้กระสุนเยอะกว่าจะล้ม' },
  ]),
  mk('spitter', [{ name: 'Acid Spit', desc: 'ยืนห่างแล้วถ่มกรดจากระยะ 5 ช่อง กรดบินช้า เดินหลบได้' }]),
  mk('bomber', [
    { name: 'Self-Destruct', desc: 'วิ่งเร็วมากมาหยุดข้างตัว จุดชนวน 2 วิ แล้วระเบิดรอบตัว 2 ช่อง' },
    { name: 'ไม่ได้ EXP', desc: 'ถ้าปล่อยให้ระเบิดเองจะไม่ได้ EXP ต้องยิงให้ตายก่อน' },
  ]),
  mk('thornback', [
    { name: 'Thorn Burst', desc: 'พองหนามแล้วยิงหนาม 10 ทิศรอบตัวทุก 1.5 วิ ช่องว่างจะขยับทุกชุด' },
    { name: 'กระดองหนา', desc: 'เดินช้ามากแต่ถึกสุดในบรรดามอนทั่วไป เข้าไปยิงใกล้ๆ ระวังหนาม' },
  ]),
  mk('aegis', [
    { name: 'Shield Wall', desc: 'โล่หินด้านหน้า (กว้างราว 120°) ทำให้กระสุนแตก รวมถึงกระสุนที่ยิงไปหามอนตัวอื่นข้างหลังมันด้วย โล่หันตามคุณช้าๆ วิ่งอ้อมไปยิงด้านข้างหรือด้านหลัง' },
    { name: 'Shield Slam', desc: 'ง้าง 0.8 วิ แล้วกระแทกพื้นเป็นวงรอบตัว 2.2 ช่อง กระเด็นถอยหลัง ระหว่างง้างโล่จะไม่หัน เป็นจังหวะอ้อมหลัง' },
    { name: 'จุดอ่อน', desc: 'Rail Cannon ยิงทะลุโล่ได้ พิษ ไฟ และสายฟ้าลามไม่สนโล่ น้ำแข็งทำให้โล่หันช้าลง' },
  ]),
];

export const BOSSES: Entry[] = [
  mk('juggernaut', [
    { name: 'Cleave', desc: 'ฟันรูปพัดกว้างด้านหน้า' },
    { name: 'Rampage Dash', desc: 'เล็งแล้วพุ่งชนต่อเนื่อง 3 ครั้ง' },
    { name: 'Seismic Slam', desc: 'ชาร์จแล้วทุบพื้นเป็นวง 7×7 ช่องรอบตัว' },
    { name: 'Bloodlust', desc: 'HP ต่ำกว่า 30% ใช้ Rampage Dash พุ่งชนไม่หยุดจนกว่าจะตาย' },
  ]),
  mk('warden', [
    { name: 'Orb Nova', desc: 'ยิงลูกพลัง 16 ลูกออกรอบทิศ' },
    { name: 'Abyss Beam', desc: 'เตือนแล้วยิงเลเซอร์ยาวที่หมุนตามตัวคุณช้าๆ 3 วินาที' },
    { name: 'Bloodlust', desc: 'Orb Nova กลายเป็นเกลียว 4 แขนที่ยิงไม่หยุด' },
  ]),
  mk('reaper', [
    { name: 'Reaper Sweep', desc: 'ง้างเคียว 1.5 วิ (ตอนล่องหนแค่ 1.1 วิ) แล้วฟันครึ่งวงกลมรัศมี 9 ช่อง วิ่งไปอยู่ข้างหลังมัน' },
    { name: 'Shadow Step', desc: 'หายตัวไปโผล่ข้างหลังคุณ แล้วฟันทันที' },
    { name: 'Veil', desc: 'ล่องหนและไม่รับดาเมจ จนกว่าจะยิงโดนสะสมมากพอ' },
    { name: 'Bloodlust', desc: 'ใช้ Shadow Step ถี่ขึ้นมาก และเคลื่อนที่เร็วขึ้น' },
  ]),
  mk('sol', [
    { name: 'HP ร่วม · Twin Ward', desc: 'Sol (ประชิด) กับ Luna (ระยะไกล) ใช้หลอด HP เดียวกัน แต่จะมีโล่อยู่บนตัวใดตัวหนึ่งเสมอ ต้องยิงอีกตัว โล่สลับไปมาทุก 7–9 วิ' },
    { name: 'Twin Fang · Solar Lunge', desc: 'Sol ฟันรูปพัด 2 ครั้งติด และพุ่งตรงไกล 6 ช่อง' },
    { name: 'Moon Bolt · Crescent Rain', desc: 'Luna ยิง 3 นัดกระจาย และเรียกเศษจันทร์ตกใส่จุดที่คุณยืน' },
    { name: 'Total Eclipse', desc: 'ที่ HP 70 / 40% รวมร่างเป็นแกน ยิงให้โดนครบก่อนหมดเวลา ไม่งั้นโดน Eclipse Burst 80% HP' },
    { name: 'Supernova', desc: 'เมื่อ HP หมด จะค้างไว้ที่ 1 แล้วรวมร่าง ยิงลำแสงรอบตัวเป็นชุดๆ 5 วิ และไม่รับดาเมจ รอดให้ได้ แล้วมันจะระเบิดตัวเองตาย' },
    { name: 'Solar Flare', desc: 'HP ต่ำกว่า 30% Sol ใช้ Solar Lunge พุ่งตรงไกล 6 ช่องต่อกันไม่หยุด Luna เร็วขึ้น 50% และยิง Moon Bolt ถี่ขึ้น 30% และจะไม่มี Total Eclipse อีก' },
  ], {
    name: 'Sol & Luna', also: ['luna'],
    atkText: `${MONSTERS.sol.dmg} / ${MONSTERS.luna.dmg}`, speedText: `${MONSTERS.sol.speed} / ${MONSTERS.luna.speed}`,
  }),
  mk('wraith', [
    { name: 'คำสาป', desc: 'โดนดวงวิญญาณตัวเล็ก (Wisp) ระเบิดใส่จะติดคำสาป 3 วิ: ปุ่มเดินสลับซ้าย-ขวา บน-ล่าง และใช้ Dash / Rail Cannon ไม่ได้' },
    { name: 'Soul Flame', desc: 'ยิงเปลวไฟวิญญาณ 3 ลูกจากตะเกียง ลูกหนึ่งเล็งที่ตัว อีกสองลูกยิงดักทางที่กำลังเดินไป' },
    { name: 'Phantom Glide', desc: 'ถ้าวิ่งวนรอบตัวมัน มันจะลอยพุ่งไปดักหน้า ชนแล้วโดนดาเมจ' },
    { name: 'Snuff the Light', desc: 'ดูดแสง ระยะมองเห็นเหลือ 4 ช่อง 5 วินาที' },
    { name: 'Wisp Swarm', desc: 'ปล่อยดวงวิญญาณ 6 ดวงลอยตาม แตะแล้วระเบิด ยิงนัดเดียวดับ' },
    { name: 'Grasping Dead', desc: 'มือคนตายโผล่จากพื้นใต้ตัวและตามทางที่กำลังเดินไป โดนแล้วติดอยู่กับที่ครึ่งวินาที' },
    { name: 'Soul Chain', desc: 'เล็งโซ่ดักหน้าแล้วลากเข้าหาตัว กด Dash เพื่อหลุด หรือเดินสวนแรงดึงไว้' },
    { name: 'Lantern Sweep', desc: 'ลำแสงตะเกียง 3 สายหมุนรอบตัว 1.6 วินาที หลบได้โดยเข้าไปชิดตัวมัน (วงสีเขียว) หรือถอยออกไกลเกิน 10 ช่อง' },
    { name: 'Soul Harvest', desc: 'วิญญาณ 4 ดวงลอยวนรอบตัว (6 ดวงตอน Last Light) ยิงดวงละ 2 นัดให้หลุดพ้น ถ้าไม่ทันใน 7.8 วิ จะถูกดูดกลับไปฮีลบอสดวงละ 2%' },
    { name: 'Last Light', desc: 'HP ต่ำกว่า 30% ทั้งฉากมืดถาวร ดวงวิญญาณเกิดไม่หยุด ยิงมันให้หนักเพื่อจุดตะเกียงชั่วคราว' },
  ]),
  mk('pyre', [
    { name: 'พื้นไฟ', desc: 'ทุกท่าทิ้งพื้นไฟไว้ 5 วิ ยืนอยู่ในไฟโดนเผาทุก 0.5 วิ (Dash ผ่านได้โดยไม่โดน) · ไม่ติดสถานะไฟจากการ์ด' },
    { name: 'Infernal Claw', desc: 'อยู่ใกล้: ตะปบไฟรูปพัด 2 ครั้งติด' },
    { name: 'Brimstone Orb', desc: 'อยู่ไกล: ขว้างลูกไฟโค้งไปตกจุดที่มีวงเตือน แตกเป็นแอ่งไฟ' },
    { name: 'Hellfire Breath', desc: 'ง้าง 1 วิ แล้วพ่นไฟเป็นแนวกว้าง 3 ช่องยาว 12 ช่อง แนวนั้นติดไฟต่อ' },
    { name: 'Rain of Ruin', desc: 'จมหายลงพื้น (จอสั่น ฟ้าแดง) อุกกาบาตหลายขนาดตกลงมา บางลูกตกใส่คุณ บางลูกตกดักทางที่คุณกำลังวิ่งไป แล้วมันตกลงมาเองเป็นลูกสุดท้ายที่ใหญ่ที่สุด' },
    { name: 'Eruption', desc: 'กระทืบพื้น พื้นไฟทุกจุดและวงรอบตัวมันระเบิดเป็นเสาเพลิง' },
    { name: 'Inferno', desc: 'HP ต่ำกว่า 30%: ร่างลุกเป็นไฟ เข้าใกล้แล้วโดนเผา พ่นไฟ 2 ทิศ ไม่ใช้ Rain of Ruin แบบหายตัวแล้ว แต่อุกกาบาตตกลงมาไม่หยุดขณะที่มันยังสู้อยู่ในสนาม ไฟอยู่นาน 8 วิ' },
  ]),
  mk('mirth', [
    { name: 'House Rules', desc: 'ไม่รับดาเมจจากอะไรเลย HP 4 คือไพ่ 4 ใบ ชนะเกมได้ 1 เกม ไพ่แตก 1 ใบ และฟื้น HP 20% เกม 1–3 สุ่มลำดับ ชนะเกมไหนแบบไม่โดนเลยได้ EXP โบนัส (PERFECT)' },
    { name: 'Floor Dance', desc: 'ช่องบนกระดานเรืองแสงเป็นลายต่างๆ แล้วระเบิด (แถว เฉียง ตาหมากรุก วงกระเพื่อม เกลียว ดาว หน้ากาก…) รอดครบ 30 วิ (โดนแค่เสีย HP เวลาไม่ถอย)' },
    { name: 'Shell Game', desc: 'ไพ่ราชาถูกซ่อนใต้หมวก หมวกสลับกัน แล้วยิงหมวกที่ไพ่อยู่ ถูก 3 รอบชนะ ผิดหมวกระเบิดเป็นไพ่รอบทิศ (ยิ่งพลาดติดกัน รอบถัดไปยิ่งง่ายขึ้น) รอบสุดท้ายมีหมวกเงาแยกตัวออกมาหลอก' },
    { name: 'Hot Potato', desc: 'ระเบิดติดตัวคุณ ยิงโดนตัวบอสเพื่อส่งคืนก่อนชนวนหมด ส่งคืนครบ 6 ครั้งมันรับพลาดเอง ชนวนสั้นลงเรื่อยๆ มีตุ๊กตากระดาษกับพัดไพ่คอยบัง ระเบิดใส่คุณ = เสีย HP 25% และนับถอยหลัง 2 ครั้ง' },
    { name: 'All In', desc: 'ไพ่ใบสุดท้าย: เล่น 2 เกมพร้อมกัน (Floor Dance + Hot Potato แล้ว Floor Dance + Shell Game) ปิดท้ายด้วย Floor Dance เร็วสุด 15 วิ และโกงทุก 12 วิ: ดับไฟ หรือเร่งเกม' },
  ]),
];

export const entrySeen = (e: Entry) => isSeen(e.kind) || !!e.also?.some(isSeen);

// ------------------------------------------------------------------ portraits
/** Draws one frame of an entry's portrait. `view` = world units across the canvas. */
function drawPortrait(ctx: CanvasRenderingContext2D, e: Entry, w: number, h: number, silhouette: boolean, scratch: HTMLCanvasElement) {
  const boss = !!MONSTERS[e.kind].boss;
  const r = MONSTERS[e.kind].radius;
  const view = e.kind === 'sol' ? 7.5 : boss ? r * 4.6 : r * 4.2;
  const S = w / view;
  scratch.width = w; scratch.height = h;
  const g = scratch.getContext('2d')!;
  g.setTransform(S, 0, 0, S, w / 2, h / 2 + (boss ? 0 : r * 0.15 * S));
  const mons = portraitMonsters(e);
  for (const m of mons) (boss ? drawBoss : drawMonster)(g, m);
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

const cache = new Map<MonsterKind, ReturnType<typeof createMonster>[]>();
function portraitMonsters(e: Entry) {
  let list = cache.get(e.kind);
  if (!list) {
    if (e.kind === 'sol') {
      const sol = createMonster(1, 'sol', -1.9, 0.3), luna = createMonster(2, 'luna', 2.0, -0.4);
      sol.partner = luna; luna.link = sol;
      sol.faceX = 0.6; sol.faceY = 0.8; luna.faceX = -0.6; luna.faceY = 0.8;
      list = [luna, sol];
    } else {
      const m = createMonster(1, e.kind, 0, 0);
      m.faceX = 0.6; m.faceY = 0.8;
      list = [m];
    }
    cache.set(e.kind, list);
  }
  for (const m of list) m.wobble += 0.05;
  return list;
}

/** Animates every `canvas[data-portrait]` inside `root` until they leave the page. */
export function animatePortraits(root: HTMLElement, entries: Entry[]) {
  const canvases = Array.from(root.querySelectorAll<HTMLCanvasElement>('canvas[data-portrait]'));
  const scratch = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const c of canvases) { c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr; }
  const tick = () => {
    if (!canvases.some((c) => c.isConnected)) return;
    for (const c of canvases) {
      const e = entries.find((x) => x.kind === c.dataset.portrait);
      if (e) drawPortrait(c.getContext('2d')!, e, c.width, c.height, !entrySeen(e), scratch);
    }
    requestAnimationFrame(tick);
  };
  tick();
}
