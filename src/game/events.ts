// Map events: Supply Drops, the Shrine after each boss, and timed Map Events
// (Blackout, Blood Moon, Golden Wisp). Never in Boss Rush; everything is cleared when a boss is summoned.
import { audio } from '../audio';
import { fxFlash, fxRing } from './bossfx';
import { Card, randomRares } from './card';
import { EVENTS, MAP_SIZE, MonsterKind } from './config';
import type { Player } from './player';
import { World, clamp, rand } from './world';

export type PickKind = 'level' | 'supply' | 'wisp' | 'shrine';
export type MapEventKind = 'blackout' | 'bloodmoon' | 'goldwisp';
type Loot = keyof typeof EVENTS.supply.loot;

/** What the events need from the Game besides the shared World. */
export interface EventHost extends World {
  /** Queues a 3-card pick that isn't a level-up. */
  bonusPick(kind: 'supply' | 'wisp'): void;
  /** Opens the Shrine's blessings. */
  openShrine(): void;
  /** EXP needed for the current level. */
  expNeed(): number;
  readonly casual: boolean;
  /** An event (or the Shrine) showed up: remember it for Game Info. */
  noteEvent(id: string): void;
}

/** Every map event, for the Events list in Game Info. */
export const EVENT_INFO: { id: string; name: string; icon: string; color: string; desc: string }[] = [
  { id: 'supply', name: 'Supply Drop', icon: '🎁', color: '#ffd24a', desc: 'ของขวัญตกจากฟ้าในความมืด ตามลำแสงไปยืนเปิด แล้วรับของสุ่ม' },
  { id: 'shrine', name: 'Shrine', icon: '🗿', color: '#4fd1c5', desc: 'รูปปั้นที่ปรากฏหลังชนะบอส ให้เลือกรับพร 1 อย่างแลกกับบางสิ่ง หรือไม่รับก็ได้' },
  { id: 'blackout', name: 'Blackout', icon: '🌑', color: '#9aa8ff', desc: 'ความมืดปกคลุม มองเห็นได้น้อยลง แต่ได้ EXP มากขึ้น' },
  { id: 'bloodmoon', name: 'Blood Moon', icon: '🩸', color: '#ff4d5e', desc: 'มอนสเตอร์คลั่ง มาเยอะขึ้นและเร็วขึ้น แต่ดรอปไอเทมบ่อยขึ้น' },
  { id: 'goldwisp', name: 'Golden Wisp', icon: '✨', color: '#ffd24a', desc: 'ดวงไฟทองวิ่งหนีอยู่ในแมพ ไล่จับให้ทันเพื่อรับการ์ดโบนัส' },
];

interface Supply { x: number; y: number; t: number; landed: boolean; open: number; life: number }
interface Shrine { x: number; y: number; t: number; near: number; armed: boolean }
interface Wisp { x: number; y: number; vx: number; vy: number; rest: number; restT: number; trail: { x: number; y: number }[] }
interface MapEvent { kind: MapEventKind; t: number; max: number; wisp?: Wisp }

const E = EVENTS;
const SUPPLY_GOLD = '#ffd24a';
const SHRINE_JADE = '#4fd1c5';
const EVENT_STYLE: Record<MapEventKind, { name: string; sub: string; icon: string; color: string }> = {
  blackout: { name: 'BLACKOUT', sub: `DARKNESS FALLS · EXP ×${E.map.blackout.exp}`, icon: '🌑', color: '#9aa8ff' },
  bloodmoon: { name: 'BLOOD MOON', sub: 'MONSTERS FRENZIED · MORE DROPS', icon: '🩸', color: '#ff4d5e' },
  goldwisp: { name: 'GOLDEN WISP', sub: 'CATCH IT!', icon: '✨', color: '#ffd24a' },
};

export class MapEvents {
  supply: Supply | null = null;
  shrine: Shrine | null = null;
  event: MapEvent | null = null;
  private supplyCd: number = E.supply.first;
  private eventCd: number = E.map.first;
  private lastEvent: MapEventKind | null = null;

  constructor(private w: EventHost) {}

  private get freq() { return this.w.nightmare ? 1.25 : this.w.casual ? 0.75 : 1; }

  /** Boss summoned: the map is cleared of everything event-related. */
  clear() {
    this.supply = null; this.shrine = null; this.event = null;
  }

  // ------------------------------------------------------------ hooks for the Game
  /** EXP multiplier from events (Blackout). */
  expMult() { return this.event?.kind === 'blackout' ? E.map.blackout.exp : 1; }
  /** Blood Moon: spawn faster / more monsters alive / faster monsters / more drops. */
  bloodMoon() { return this.event?.kind === 'bloodmoon'; }
  /** The player got hit: opening a Supply Drop starts over. */
  onHurt() { if (this.supply) this.supply.open = 0; }
  /** A blessing was taken: the Shrine crumbles. */
  consumeShrine() {
    const s = this.shrine;
    if (!s) return;
    for (let i = 0; i < 30; i++) this.w.burst(s.x, s.y - 0.4, i % 2 ? SHRINE_JADE : '#9a9a9a', 1);
    fxRing(this.w.fx, s.x, s.y, 3, SHRINE_JADE, 0.6, 0.2);
    this.shrine = null;
  }
  /** Skipped: the Shrine stays, and opens again once you step away and come back. */
  skipShrine() { if (this.shrine) { this.shrine.armed = false; this.shrine.near = 0; } }

  /** A boss died: a Shrine rises a few tiles from the player, toward the middle of the map. */
  spawnShrine(dist: number = E.shrine.dist) {
    if (this.w.rush) return;
    const p = this.w.p, c = MAP_SIZE / 2;
    let a = Math.atan2(c - p.y, c - p.x);
    if (Math.hypot(c - p.x, c - p.y) < 1) a = Math.random() * Math.PI * 2;
    const x = clamp(p.x + Math.cos(a) * dist, 3, MAP_SIZE - 3), y = clamp(p.y + Math.sin(a) * dist, 3, MAP_SIZE - 3);
    this.shrine = { x, y, t: 0, near: 0, armed: true };
    this.w.noteEvent('shrine');
    fxRing(this.w.fx, x, y, 3.5, SHRINE_JADE, 0.8, 0.25);
  }

  // ------------------------------------------------------------ dev hotkeys
  devSupply() { if (!this.supply) this.callSupply(); }
  private devNext = 0;
  devEvent() {
    const order: MapEventKind[] = ['blackout', 'bloodmoon', 'goldwisp'];
    this.lastEvent = null; this.event = null;
    this.startEvent(order[this.devNext++ % 3]);
  }

  // ------------------------------------------------------------ update
  update(dt: number) {
    const w = this.w;
    if (w.rush) return;
    const bossPhase = !!(w.boss || w.summon);
    if (!bossPhase) {
      if (!this.supply && (this.supplyCd -= dt) <= 0) this.callSupply();
      if (!this.event && (this.eventCd -= dt) <= 0) this.startEvent();
    }
    this.updateSupply(dt);
    this.updateShrine(dt);
    this.updateEvent(dt);
  }

  private spot(min: number, max: number) {
    const p = this.w.p;
    let best = { x: p.x, y: p.y }, bestD = -1;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, d = rand(min, max);
      const x = clamp(p.x + Math.cos(a) * d, 3, MAP_SIZE - 3), y = clamp(p.y + Math.sin(a) * d, 3, MAP_SIZE - 3);
      const got = Math.hypot(x - p.x, y - p.y);
      if (got >= min) return { x, y };
      if (got > bestD) { bestD = got; best = { x, y }; }
    }
    return best;
  }

  // ------------------------------------------------------------ Supply Drop
  private callSupply() {
    const at = this.spot(E.supply.dist[0], E.supply.dist[1]);
    this.supply = { ...at, t: 0, landed: false, open: 0, life: E.supply.life };
    this.w.noteEvent('supply');
    this.supplyCd = rand(E.supply.every[0], E.supply.every[1]) * this.freq;
    audio.sfx('warning', 0.4);
  }

  private updateSupply(dt: number) {
    const s = this.supply, w = this.w, p = w.p;
    if (!s) return;
    s.t += dt;
    if (!s.landed) {
      if (s.t < E.supply.fall) return;
      s.landed = true;
      w.shake = Math.max(w.shake, 0.4);
      fxRing(w.fx, s.x, s.y, 3, SUPPLY_GOLD, 0.6, 0.25);
      for (let i = 0; i < 24; i++) w.burst(s.x, s.y, i % 2 ? SUPPLY_GOLD : '#8a6a3a', 1);
      // the noise draws monsters to it
      const kinds: MonsterKind[] = ['zombie', 'zombie', 'sprinter'];
      const n = E.supply.guards + (w.nightmare ? 2 : 0);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, d = rand(4, 6);
        w.spawn(kinds[i % kinds.length], { x: clamp(s.x + Math.cos(a) * d, 1, MAP_SIZE - 1), y: clamp(s.y + Math.sin(a) * d, 1, MAP_SIZE - 1) });
      }
      audio.sfx('slam', 0.5);
      return;
    }
    if ((s.life -= dt) <= 0) {
      for (let i = 0; i < 16; i++) w.burst(s.x, s.y, '#8a6a3a', 1);
      this.supply = null;
      return;
    }
    if (Math.hypot(p.x - s.x, p.y - s.y) <= E.supply.radius) s.open += dt;
    else s.open = Math.max(0, s.open - dt * 2);
    if (s.open >= E.supply.open) this.openSupply(s);
  }

  private openSupply(s: Supply) {
    const w = this.w, p = w.p, L = E.supply;
    this.supply = null;
    const weights = { ...L.loot };
    if (w.nightmare) weights.heal = 0; // no healing in Nightmare
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    let r = Math.random() * total, got: Loot = 'card';
    for (const [k, v] of Object.entries(weights) as [Loot, number][]) { if ((r -= v) <= 0) { got = k; break; } }
    fxRing(w.fx, s.x, s.y, 4, SUPPLY_GOLD, 0.7, 0.3);
    for (let i = 0; i < 40; i++) w.particles.push({ x: s.x, y: s.y - 0.2, vx: rand(-5, 5), vy: rand(-7, 1), life: 0.8, max: 0.8, color: ['#ffd24a', '#ff6b9a', '#7fe8ff', '#fff'][i % 4], size: 0.12 });
    audio.sfx('levelup', 0.6);
    switch (got) {
      case 'card': w.addText(p.x, p.y - 0.9, 'SUPPLY: CARD', SUPPLY_GOLD); w.bonusPick('supply'); break;
      case 'heal': {
        const before = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + Math.ceil(p.maxHp * L.heal));
        w.addText(p.x, p.y - 0.9, `+${Math.ceil(p.hp - before)} HP`, '#7dffb0');
        break;
      }
      case 'exp': w.gainExp(Math.max(5, Math.round(w.expNeed() * L.exp)), p.x, p.y - 0.9); break;
      case 'frenzy': p.frenzyT = L.buff; w.addText(p.x, p.y - 0.9, 'FRENZY', '#ff8a5a'); break;
      case 'overcharge': p.overT = L.buff; p.skillCd = 0; w.addText(p.x, p.y - 0.9, 'OVERCHARGE', '#7fe8ff'); break;
      case 'sight': p.sightT = L.buff; w.addText(p.x, p.y - 0.9, 'FAR SIGHT', '#c9b0ff'); break;
    }
  }

  // ------------------------------------------------------------ Shrine
  private updateShrine(dt: number) {
    const s = this.shrine, p = this.w.p;
    if (!s) return;
    s.t += dt;
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    if (!s.armed) { if (d > E.shrine.rearm) s.armed = true; return; }
    if (d <= E.shrine.radius) s.near += dt; else s.near = Math.max(0, s.near - dt * 2);
    if (s.near >= E.shrine.hold) { s.near = 0; s.armed = false; this.w.openShrine(); }
  }

  // ------------------------------------------------------------ Map events
  private startEvent(force?: MapEventKind) {
    const kinds = (['blackout', 'bloodmoon', 'goldwisp'] as MapEventKind[]).filter((k) => k !== this.lastEvent);
    const kind = force ?? kinds[Math.floor(Math.random() * kinds.length)];
    this.lastEvent = kind;
    const max = E.map[kind].time;
    this.event = { kind, t: max, max };
    this.w.noteEvent(kind);
    this.eventCd = rand(E.map.every[0], E.map.every[1]) * this.freq;
    const st = EVENT_STYLE[kind];
    this.w.banner = { text: st.name, sub: st.sub, color: st.color, life: 2.6 };
    if (kind === 'goldwisp') {
      const at = this.spot(E.map.goldwisp.dist[0], E.map.goldwisp.dist[1]);
      this.event.wisp = { ...at, vx: 0, vy: 0, rest: rand(E.map.goldwisp.rest[0], E.map.goldwisp.rest[1]), restT: 0, trail: [] };
    }
    if (kind === 'bloodmoon') fxFlash(this.w.fx, '#ff2233', 0.35);
    audio.sfx('warning', 0.5);
  }

  private updateEvent(dt: number) {
    const ev = this.event, w = this.w;
    if (!ev) return;
    ev.t -= dt;
    if (ev.kind === 'blackout') w.lightCap = Math.min(w.lightCap, w.p.vision * E.map.blackout.light);
    if (ev.wisp) this.updateWisp(ev.wisp, dt);
    if (ev.t <= 0) {
      if (ev.wisp) { for (let i = 0; i < 16; i++) w.burst(ev.wisp.x, ev.wisp.y, SUPPLY_GOLD, 1); w.addText(ev.wisp.x, ev.wisp.y - 0.6, 'ESCAPED', '#bba060'); }
      this.event = null;
    }
  }

  private updateWisp(o: Wisp, dt: number) {
    const w = this.w, p = w.p, G = E.map.goldwisp;
    const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy) || 1;
    if (d <= G.catch) { // caught!
      fxRing(w.fx, o.x, o.y, 4, SUPPLY_GOLD, 0.7, 0.3);
      fxFlash(w.fx, '#fff3c0', 0.3);
      for (let i = 0; i < 40; i++) w.burst(o.x, o.y, i % 2 ? SUPPLY_GOLD : '#ffffff', 1);
      w.addText(p.x, p.y - 0.9, 'CAUGHT!', SUPPLY_GOLD);
      w.gainExp(Math.max(5, Math.round(w.expNeed() * G.exp)), o.x, o.y - 0.5);
      this.event = null;
      audio.sfx('levelup', 0.7);
      w.bonusPick('wisp');
      return;
    }
    // it runs away, but tires every few seconds
    if (o.restT > 0) o.restT -= dt;
    else if ((o.rest -= dt) <= 0) { o.restT = G.restFor; o.rest = rand(G.rest[0], G.rest[1]); }
    let tx = 0, ty = 0;
    const sp = p.speed * G.speed;
    if (o.restT <= 0 && d < G.flee) {
      tx = dx / d; ty = dy / d;
      const wob = Math.sin(performance.now() / 300 + o.x) * 0.5; // a little zig-zag
      tx += -dy / d * wob; ty += dx / d * wob;
      // slide along the edge instead of getting stuck in it
      const m = 2.5;
      if ((o.x < m && tx < 0) || (o.x > MAP_SIZE - m && tx > 0)) { tx = 0; ty = Math.sign(ty || (o.y < MAP_SIZE / 2 ? 1 : -1)); }
      if ((o.y < m && ty < 0) || (o.y > MAP_SIZE - m && ty > 0)) { ty = 0; tx = Math.sign(tx || (o.x < MAP_SIZE / 2 ? 1 : -1)); }
      const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    } else if (o.restT <= 0) { // idle drift
      const a = performance.now() / 900 + o.y; tx = Math.cos(a) * 0.3; ty = Math.sin(a) * 0.3;
    }
    o.vx += (tx * sp - o.vx) * Math.min(1, dt * 6);
    o.vy += (ty * sp - o.vy) * Math.min(1, dt * 6);
    o.x = clamp(o.x + o.vx * dt, 1, MAP_SIZE - 1); o.y = clamp(o.y + o.vy * dt, 1, MAP_SIZE - 1);
    o.trail.unshift({ x: o.x, y: o.y }); if (o.trail.length > 10) o.trail.pop();
    if (Math.random() < 0.4) w.particles.push({ x: o.x + rand(-0.15, 0.15), y: o.y + rand(-0.15, 0.15), vx: rand(-0.4, 0.4), vy: rand(-1, -0.2), life: 0.6, max: 0.6, color: Math.random() < 0.5 ? SUPPLY_GOLD : '#fff6c8', size: 0.08 });
  }

  // ------------------------------------------------------------ drawing (world space unless noted)
  /** Under everything: landing marker, the crate's shadow, the Shrine's halo. */
  drawGround(ctx: CanvasRenderingContext2D) {
    const now = performance.now(), s = this.supply;
    if (s) {
      if (!s.landed) {
        const k = s.t / E.supply.fall;
        ctx.strokeStyle = `rgba(255,210,74,${0.4 + 0.4 * k})`; ctx.lineWidth = 0.06;
        ctx.beginPath(); ctx.arc(s.x, s.y, 1.6 - k * 0.9, 0, 7); ctx.stroke();
        ctx.fillStyle = `rgba(0,0,0,${0.15 + 0.3 * k})`; ctx.beginPath(); ctx.ellipse(s.x, s.y + 0.3, 0.3 + 0.3 * k, 0.12 + 0.1 * k, 0, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255,210,74,0.12)'; ctx.beginPath(); ctx.arc(s.x, s.y, E.supply.radius, 0, 7); ctx.fill();
        ctx.strokeStyle = `rgba(255,210,74,${0.35 + 0.2 * Math.sin(now / 200)})`; ctx.lineWidth = 0.04; ctx.setLineDash([0.2, 0.15]);
        ctx.beginPath(); ctx.arc(s.x, s.y, E.supply.radius, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    const sh = this.shrine;
    if (sh) {
      const g = ctx.createRadialGradient(sh.x, sh.y, 0, sh.x, sh.y, E.shrine.radius + 0.4);
      g.addColorStop(0, 'rgba(79,209,197,0.28)'); g.addColorStop(1, 'rgba(79,209,197,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sh.x, sh.y, E.shrine.radius + 0.4, 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(160,255,240,${sh.armed ? 0.35 + 0.2 * Math.sin(now / 300) : 0.12})`; ctx.lineWidth = 0.04;
      ctx.beginPath(); ctx.arc(sh.x, sh.y, E.shrine.radius, 0, 7); ctx.stroke();
      // runes around the circle
      ctx.fillStyle = 'rgba(160,255,240,0.5)';
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + now / 4000; ctx.fillRect(sh.x + Math.cos(a) * E.shrine.radius - 0.05, sh.y + Math.sin(a) * E.shrine.radius - 0.05, 0.1, 0.1); }
    }
  }

  /** The crate, the Shrine statue, the wisp (hidden by the fog like everything else). */
  drawAir(ctx: CanvasRenderingContext2D) {
    const now = performance.now(), s = this.supply;
    if (s) {
      const h = s.landed ? 0 : (1 - s.t / E.supply.fall) * 9; // falls from the sky
      const blink = s.landed && s.life < 5 && Math.floor(s.life * 6) % 2 === 0;
      if (!blink) drawGift(ctx, s.x, s.y - h, now);
      if (s.landed && s.open > 0) { // opening progress
        ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.14;
        ctx.beginPath(); ctx.arc(s.x, s.y, 0.75, 0, 7); ctx.stroke();
        ctx.strokeStyle = SUPPLY_GOLD; ctx.lineWidth = 0.1;
        ctx.beginPath(); ctx.arc(s.x, s.y, 0.75, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (s.open / E.supply.open)); ctx.stroke();
      }
    }
    const sh = this.shrine;
    if (sh) {
      drawStatue(ctx, sh.x, sh.y, Math.min(1, sh.t / 0.8), sh.armed, now);
      if (sh.near > 0) {
        ctx.strokeStyle = '#a0fff0'; ctx.lineWidth = 0.1;
        ctx.beginPath(); ctx.arc(sh.x, sh.y - 0.4, 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (sh.near / E.shrine.hold)); ctx.stroke();
      }
    }
    const o = this.event?.wisp;
    if (o) {
      for (let i = o.trail.length - 1; i > 0; i--) {
        const q = o.trail[i];
        ctx.fillStyle = `rgba(255,210,74,${0.35 * (1 - i / o.trail.length)})`;
        ctx.beginPath(); ctx.arc(q.x, q.y, 0.22 * (1 - i / o.trail.length), 0, 7); ctx.fill();
      }
      const bob = Math.sin(now / 150) * 0.05;
      ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(o.x, o.y + bob, 0.26, 0, 7); ctx.fill();
      ctx.strokeStyle = SUPPLY_GOLD; ctx.lineWidth = 0.06; ctx.stroke();
      ctx.fillStyle = '#6a4a00';
      for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(o.x + sx * 0.08 + o.vx * 0.01, o.y + bob - 0.03, 0.04, 0, 7); ctx.fill(); }
    }
  }

  /** Drawn over the fog: the beams and glows that guide you to things in the dark. */
  drawGlow(ctx: CanvasRenderingContext2D) {
    const now = performance.now();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const s = this.supply;
    if (s) {
      const falling = !s.landed, k = falling ? s.t / E.supply.fall : 1;
      const wBeam = falling ? 0.5 + 0.4 * k : 0.28 + 0.06 * Math.sin(now / 180);
      const a = falling ? 0.5 + 0.4 * k : s.life < 5 ? 0.25 : 0.4;
      const g = ctx.createLinearGradient(s.x, s.y - 14, s.x, s.y);
      g.addColorStop(0, 'rgba(255,210,74,0)'); g.addColorStop(1, `rgba(255,220,120,${a})`);
      ctx.fillStyle = g; ctx.fillRect(s.x - wBeam / 2, s.y - 14, wBeam, 14);
      const h = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, 1.2);
      h.addColorStop(0, `rgba(255,220,120,${a * 0.9})`); h.addColorStop(1, 'rgba(255,210,74,0)');
      ctx.fillStyle = h; ctx.beginPath(); ctx.arc(s.x, s.y, 1.2, 0, 7); ctx.fill();
    }
    const sh = this.shrine;
    if (sh) {
      const a = (sh.armed ? 0.3 : 0.12) + 0.08 * Math.sin(now / 400);
      const g = ctx.createLinearGradient(sh.x, sh.y - 10, sh.x, sh.y);
      g.addColorStop(0, 'rgba(79,209,197,0)'); g.addColorStop(1, `rgba(140,255,240,${a})`);
      ctx.fillStyle = g; ctx.fillRect(sh.x - 0.2, sh.y - 10, 0.4, 10);
      const h = ctx.createRadialGradient(sh.x, sh.y - 1.1, 0, sh.x, sh.y - 1.1, 0.8);
      h.addColorStop(0, `rgba(160,255,240,${a + 0.3})`); h.addColorStop(1, 'rgba(79,209,197,0)');
      ctx.fillStyle = h; ctx.beginPath(); ctx.arc(sh.x, sh.y - 1.1, 0.8, 0, 7); ctx.fill();
    }
    const o = this.event?.wisp;
    if (o) {
      const h = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, 1.1);
      h.addColorStop(0, 'rgba(255,230,140,0.85)'); h.addColorStop(0.4, 'rgba(255,200,60,0.35)'); h.addColorStop(1, 'rgba(255,200,60,0)');
      ctx.fillStyle = h; ctx.beginPath(); ctx.arc(o.x, o.y, 1.1, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  /** Screen space: Blood Moon tint and arrows at the screen edge pointing to things off screen. */
  drawScreen(ctx: CanvasRenderingContext2D, w: number, h: number, toSX: (x: number) => number, toSY: (y: number) => number) {
    if (this.event?.kind === 'bloodmoon') {
      const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.75);
      vg.addColorStop(0, 'rgba(120,0,10,0.08)'); vg.addColorStop(1, `rgba(150,0,20,${0.32 + 0.06 * Math.sin(performance.now() / 400)})`);
      ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    }
    const marks: [number, number, string][] = [];
    if (this.supply) marks.push([this.supply.x, this.supply.y, SUPPLY_GOLD]);
    if (this.shrine) marks.push([this.shrine.x, this.shrine.y, SHRINE_JADE]);
    if (this.event?.wisp) marks.push([this.event.wisp.x, this.event.wisp.y, '#fff1a0']);
    const m = 34, cx = w / 2, cy = h / 2;
    for (const [x, y, color] of marks) {
      const sx = toSX(x), sy = toSY(y);
      if (sx > m && sx < w - m && sy > m && sy < h - m) continue; // on screen: the beam shows it
      const dx = sx - cx, dy = sy - cy;
      const k = Math.min((cx - m) / Math.abs(dx || 1e-6), (cy - m) / Math.abs(dy || 1e-6));
      const ax = cx + dx * k, ay = cy + dy * k, a = Math.atan2(dy, dx);
      const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 160);
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
      ctx.globalAlpha = pulse; ctx.shadowColor = color; ctx.shadowBlur = 12;
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  /** Minimap dots. */
  marks(): { x: number; y: number; color: string }[] {
    const out: { x: number; y: number; color: string }[] = [];
    if (this.supply) out.push({ x: this.supply.x, y: this.supply.y, color: SUPPLY_GOLD });
    if (this.shrine) out.push({ x: this.shrine.x, y: this.shrine.y, color: SHRINE_JADE });
    if (this.event?.wisp) out.push({ x: this.event.wisp.x, y: this.event.wisp.y, color: '#fff1a0' });
    return out;
  }

  /** The running map event, for the HUD. */
  hudChip(): { text: string; color: string; frac: number } | null {
    const ev = this.event;
    if (!ev) return null;
    const st = EVENT_STYLE[ev.kind];
    return { text: `${st.icon} ${st.name} · ${Math.ceil(ev.t)}s`, color: st.color, frac: ev.t / ev.max };
  }
}

/** A gift box with a ribbon and bow. */
function drawGift(ctx: CanvasRenderingContext2D, x: number, y: number, now: number) {
  const s = 0.42, bob = Math.sin(now / 300) * 0.02;
  y += bob;
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x, y + s + 0.06, s * 1.1, 0.12, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.shadowColor = SUPPLY_GOLD; ctx.shadowBlur = 16;
  ctx.fillStyle = '#c8324a'; ctx.fillRect(x - s, y - s * 0.6, s * 2, s * 1.6);
  ctx.restore();
  ctx.fillStyle = '#e04860'; ctx.fillRect(x - s * 1.1, y - s * 0.85, s * 2.2, s * 0.4); // lid
  ctx.fillStyle = SUPPLY_GOLD;
  ctx.fillRect(x - s * 0.15, y - s * 0.85, s * 0.3, s * 1.85); // ribbon
  ctx.fillRect(x - s, y + s * 0.15, s * 2, s * 0.22);
  ctx.strokeStyle = SUPPLY_GOLD; ctx.lineWidth = 0.07; // bow
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + sx * s * 0.35, y - s * 1.05, s * 0.35, s * 0.2, sx * 0.5, 0, 7); ctx.stroke(); }
  ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(x, y - s * 0.95, 0.06, 0, 7); ctx.fill();
}

/** The Shrine: a stone statue holding a glowing orb. `rise` 0 → 1 as it comes out of the ground. */
function drawStatue(ctx: CanvasRenderingContext2D, x: number, y: number, rise: number, armed: boolean, now: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x - 2, y - 4, 4, 4.45); ctx.clip(); // hide what's still underground
  ctx.translate(0, (1 - rise) * 1.8);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(x, y + 0.35, 0.7, 0.18, 0, 0, 7); ctx.fill();
  // plinth
  ctx.fillStyle = '#4a5058'; ctx.fillRect(x - 0.6, y, 1.2, 0.35);
  ctx.fillStyle = '#5d646e'; ctx.fillRect(x - 0.5, y - 0.15, 1, 0.18);
  // robed figure
  ctx.fillStyle = '#6f7782';
  ctx.beginPath(); ctx.moveTo(x - 0.42, y - 0.15); ctx.quadraticCurveTo(x - 0.3, y - 0.9, x - 0.2, y - 1.05); ctx.lineTo(x + 0.2, y - 1.05); ctx.quadraticCurveTo(x + 0.3, y - 0.9, x + 0.42, y - 0.15); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7d8691'; ctx.beginPath(); ctx.arc(x, y - 1.2, 0.18, 0, 7); ctx.fill(); // hooded head
  ctx.fillStyle = '#3c4249'; ctx.beginPath(); ctx.ellipse(x, y - 1.17, 0.1, 0.12, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#5a616b'; ctx.lineWidth = 0.05; // folds
  ctx.beginPath(); ctx.moveTo(x - 0.1, y - 0.85); ctx.lineTo(x - 0.16, y - 0.2); ctx.moveTo(x + 0.1, y - 0.85); ctx.lineTo(x + 0.16, y - 0.2); ctx.stroke();
  // arms raised, holding the orb
  ctx.strokeStyle = '#6f7782'; ctx.lineWidth = 0.1; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 0.2, y - 0.85); ctx.lineTo(x - 0.2, y - 1.45); ctx.moveTo(x + 0.2, y - 0.85); ctx.lineTo(x + 0.2, y - 1.45); ctx.stroke();
  const pulse = armed ? 0.75 + 0.25 * Math.sin(now / 250) : 0.35;
  ctx.shadowColor = '#7fffe9'; ctx.shadowBlur = 18 * pulse;
  ctx.fillStyle = `rgba(160,255,240,${pulse})`; ctx.beginPath(); ctx.arc(x, y - 1.62, 0.2, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - 0.05, y - 1.67, 0.06, 0, 7); ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------ Shrine blessings
type Bless = { id: string; name: string; desc: string; ok(p: Player, nightmare: boolean): boolean; apply(p: Player, nightmare: boolean): string };
const cut = (p: Player, n: number) => { p.maxHp = Math.max(1, p.maxHp - n); p.hp = Math.min(p.hp, p.maxHp); };
const BLESSINGS: Bless[] = [
  { id: 'sh_blood', name: 'Blood Pact', desc: 'ATK +2 · แลกกับ HP สูงสุด −5', ok: (p) => p.maxHp >= 15,
    apply: (p) => { cut(p, 5); p.dmg += 2; return 'ATK +2'; } },
  { id: 'sh_glass', name: 'Glass Heart', desc: 'คริติคอล +15% (เกินเพดานการ์ดได้) · แลกกับ HP สูงสุด −20%', ok: (p) => p.maxHp >= 15,
    apply: (p) => { cut(p, Math.round(p.maxHp * 0.2)); p.crit += 0.15; return 'CRIT +15%'; } },
  { id: 'sh_iron', name: 'Iron Oath', desc: 'HP สูงสุด +15 (HP ปัจจุบัน +15) · แลกกับความเร็ว −10%', ok: (p) => p.speed > 2.4,
    apply: (p) => { p.speed *= 0.9; p.maxHp += 15; p.hp += 15; return 'MAX HP +15'; } },
  { id: 'sh_hunter', name: "Hunter's Oath", desc: 'EXP ที่ได้ +30% ตลอดเกม · แลกกับระยะมองเห็น −1', ok: (p) => p.vision > 6 && p.expMult < 2,
    apply: (p) => { p.vision -= 1; p.expMult += 0.3; return 'EXP +30%'; } },
  { id: 'sh_wild', name: 'Wildfire', desc: 'อัตรายิง +25% (เกินเพดานการ์ดได้) · แลกกับ ATK −1', ok: (p) => p.dmg >= 3,
    apply: (p) => { p.dmg -= 1; p.fireRate *= 1.25; return 'FIRE RATE +25%'; } },
  { id: 'sh_gamble', name: "Gambler's Idol", desc: 'ได้การ์ดสุ่ม 2 ใบแบบ Rare ทันที · แลกกับ HP ปัจจุบันครึ่งหนึ่ง', ok: (p) => p.hp >= 6,
    apply: (p, nm) => { p.hp = Math.max(1, Math.floor(p.hp / 2)); return randomRares(p, 2, nm, (h) => { p.hp = Math.min(p.maxHp, p.hp + h); }).join(' + '); } },
  { id: 'sh_swift', name: 'Swift Oath', desc: 'คูลดาวน์ Dash −25% (เกินเพดานการ์ดได้) · แลกกับ HP สูงสุด −5', ok: (p) => p.maxHp >= 15 && p.dashCooldown > 0.3,
    apply: (p) => { cut(p, 5); p.dashCooldown *= 0.75; return 'DASH CD −25%'; } },
  { id: 'sh_phantom', name: 'Phantom Oath', desc: 'ได้ Second Wind (ตายแล้วฟื้น 1 ครั้งต่อด่าน) · แลกกับ HP สูงสุด −10', ok: (p) => !p.secondWind && p.maxHp >= 20,
    apply: (p) => { cut(p, 10); p.secondWind = 1; return 'SECOND WIND'; } },
  { id: 'sh_moon', name: 'Moonlit Blessing', desc: 'ฟื้น HP เต็ม · ไม่มีราคาที่ต้องจ่าย', ok: (p, nm) => !nm && p.hp < p.maxHp,
    apply: (p) => { p.hp = p.maxHp; return 'FULL HP'; } },
  { id: 'sh_rail', name: 'Rail Saint', desc: 'คูลดาวน์ Rail Cannon −30% · แลกกับความเร็ว −5%', ok: (p) => p.railMult > 0.5 && p.speed > 2.4,
    apply: (p) => { p.speed *= 0.95; p.railMult *= 0.7; return 'RAIL CD −30%'; } },
];

/** Every blessing, for the Shrine list in Game Info. */
export const BLESSING_INFO = BLESSINGS.map(({ id, name, desc }) => ({ id, name, desc }));

/** Four blessings the player can take right now (as cards for the pick screen). */
export function shrineChoices(p: Player, nightmare: boolean, onTaken: (what: string) => void): Card[] {
  const pool = BLESSINGS.filter((b) => b.ok(p, nightmare));
  const out: Card[] = [];
  while (out.length < 4 && pool.length) {
    const b = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    out.push({ id: b.id, name: b.name, desc: b.desc, kind: 'shrine', rarity: 'common', apply: (s) => onTaken(b.apply(s as Player, nightmare)) });
  }
  return out;
}
