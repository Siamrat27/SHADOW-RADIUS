// Procedural audio: every sound effect and music track is synthesized with the Web Audio API,
// so there are no asset files to download and no licensing to worry about.

export type TrackName = 'menu' | 'battle' | 'juggernaut' | 'warden' | 'reaper' | 'twins';
type Step = (this: AudioEngine, ctx: AudioContext, out: AudioNode, step: number, t: number, sd: number) => void;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const PREF_KEY = 'sr_audio_muted';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private noise!: AudioBuffer;
  private dist!: WaveShaperNode;
  private muted = localStorage.getItem(PREF_KEY) === '1';
  private wanted: TrackName | null = null;
  private playing: { name: TrackName; gain: GainNode; timer: number } | null = null;
  private lastPlay: Record<string, number> = {};

  get isMuted() { return this.muted; }

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(ctx.destination);
      const comp = ctx.createDynamicsCompressor();
      comp.connect(this.master);
      this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.32; this.musicBus.connect(comp);
      this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 0.55; this.sfxBus.connect(comp);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.dist = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) { const x = (i / 512) - 1; curve[i] = Math.tanh(x * 4); }
      this.dist.curve = curve;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.wanted && this.playing?.name !== this.wanted) this.startTrack(this.wanted);
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(PREF_KEY, this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // ------------------------------------------------------------ music
  /** Bloodlust layer for the boss themes; reset whenever the track changes. */
  intense = false;

  music(name: TrackName | null) {
    if (this.wanted !== name) this.intense = false;
    this.wanted = name;
    if (!this.ctx) return;
    if (this.playing?.name === name) return;
    this.stopTrack();
    if (name) this.startTrack(name);
  }

  private stopTrack() {
    if (!this.playing || !this.ctx) return;
    const { gain, timer } = this.playing;
    clearInterval(timer);
    gain.gain.cancelScheduledValues(this.ctx.currentTime);
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    setTimeout(() => gain.disconnect(), 2000);
    this.playing = null;
  }

  private startTrack(name: TrackName) {
    const ctx = this.ctx!;
    this.stopTrack();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
    gain.connect(this.musicBus);
    const { bpm, step } = TRACKS[name];
    const sd = 60 / bpm / 4; // 16th note
    let n = 0;
    let next = ctx.currentTime + 0.1;
    const timer = window.setInterval(() => {
      while (next < ctx.currentTime + 0.2) {
        step.call(this, ctx, gain, n, next, sd);
        n++; next += sd;
      }
    }, 40);
    this.playing = { name, gain, timer };
  }

  // ------------------------------------------------------------ instruments
  env(t: number, peak: number, attack: number, decay: number, out: AudioNode) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(out);
    return g;
  }

  osc(type: OscillatorType, f0: number, f1: number, t: number, dur: number, out: AudioNode, detune = 0) {
    const o = this.ctx!.createOscillator();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    o.connect(out); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  noiseHit(t: number, dur: number, type: BiquadFilterType, freq: number, peak: number, out: AudioNode, q = 1) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    s.connect(f); f.connect(this.env(t, peak, 0.002, dur, out));
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
    return f;
  }

  kick(t: number, out: AudioNode, v = 1) { this.osc('sine', 160, 38, t, 0.16, this.env(t, 0.9 * v, 0.002, 0.28, out)); }
  snare(t: number, out: AudioNode, v = 1) {
    this.noiseHit(t, 0.16, 'highpass', 1200, 0.45 * v, out);
    this.osc('triangle', 200, 140, t, 0.08, this.env(t, 0.25 * v, 0.002, 0.08, out));
  }
  hat(t: number, out: AudioNode, v = 1, open = false) { this.noiseHit(t, open ? 0.14 : 0.035, 'highpass', 7500, 0.12 * v, out); }

  bass(t: number, note: number, dur: number, out: AudioNode, v = 1, gritty = false) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(gritty ? 1400 : 700, t); f.frequency.exponentialRampToValueAtTime(200, t + dur);
    const e = this.env(t, 0.35 * v, 0.005, dur, out);
    if (gritty) { const d = ctx.createWaveShaper(); d.curve = this.dist.curve; f.connect(d); d.connect(e); } else f.connect(e);
    this.osc('sawtooth', midi(note), midi(note), t, dur, f);
  }

  pad(t: number, notes: number[], dur: number, out: AudioNode, v = 1) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09 * v, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g); g.connect(out);
    for (const n of notes) for (const dt of [-8, 8]) this.osc('sawtooth', midi(n), midi(n), t, dur, f, dt);
  }

  /** War drum: pitched sine that drops onto the note. */
  tom(t: number, note: number, out: AudioNode, v = 1) {
    this.osc('sine', midi(note) * 1.8, midi(note), t, 0.3, this.env(t, 0.7 * v, 0.002, 0.35, out));
  }
  /** Anvil strike: inharmonic partials with a quick decay. */
  clang(t: number, out: AudioNode, v = 1) {
    for (const [f, d, a] of [[392, 0.7, 0.07], [1013, 0.45, 0.05], [1690, 0.3, 0.04], [2735, 0.2, 0.03]]) this.osc('sine', f, f, t, d, this.env(t, a * v, 0.001, d, out));
    this.noiseHit(t, 0.05, 'highpass', 3000, 0.15 * v, out);
  }
  /** Plucked string (harpsichord-ish): bright attack, filter closes fast. */
  pluck(t: number, note: number, out: AudioNode, v = 1, type: OscillatorType = 'square') {
    const f = this.ctx!.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(400, t + 0.3);
    f.connect(this.env(t, 0.08 * v, 0.002, 0.35, out));
    this.osc(type, midi(note), midi(note), t, 0.4, f);
  }
  /** Breathy noise sweeping upward, like a whisper passing by. */
  whoosh(t: number, dur: number, out: AudioNode, v = 1) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2500, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.2 * v, t + dur * 0.6); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  /** Clock tick / tock. */
  tick(t: number, out: AudioNode, hi: boolean, v = 1) {
    this.osc('sine', hi ? 2400 : 1800, hi ? 2400 : 1800, t, 0.02, this.env(t, 0.06 * v, 0.001, 0.025, out));
  }

  bell(t: number, note: number, out: AudioNode, v = 1) {
    this.osc('sine', midi(note), midi(note), t, 1.6, this.env(t, 0.14 * v, 0.005, 1.6, out));
    this.osc('sine', midi(note) * 2.01, midi(note) * 2.01, t, 0.6, this.env(t, 0.05 * v, 0.005, 0.6, out));
  }

  lead(t: number, note: number, dur: number, out: AudioNode, v = 1, type: OscillatorType = 'square') {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
    f.connect(this.env(t, 0.09 * v, 0.01, dur, out));
    this.osc(type, midi(note), midi(note), t, dur, f);
  }

  // ------------------------------------------------------------ sfx
  /**
   * Bomber fuse: beeps that speed up over `dur` seconds, on their own channel.
   * Returns a function that silences it at once (call it when the Bomber dies), or null if muted.
   */
  fuse(dur: number): (() => void) | null {
    const ctx = this.ctx;
    if (!ctx || this.muted) return null;
    const bus = ctx.createGain();
    bus.connect(this.sfxBus);
    const t = ctx.currentTime;
    let at = 0, gapS = 0.32;
    while (at < dur - 0.1) {
      this.osc('square', 1320, 1320, t + at, 0.05, this.env(t + at, 0.07, 0.002, 0.05, bus));
      at += gapS; gapS = Math.max(0.07, gapS * 0.78);
    }
    return () => { bus.gain.setValueAtTime(0, ctx.currentTime); bus.disconnect(); };
  }

  /** Plays a named effect; `gap` (s) throttles rapid repeats such as hits. */
  sfx(name: SfxName, gap = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    if (gap && (this.lastPlay[name] ?? -1) > t - gap) return;
    this.lastPlay[name] = t;
    const o = this.sfxBus;
    switch (name) {
      case 'shoot':
        this.osc('square', 1100, 180, t, 0.08, this.env(t, 0.12, 0.002, 0.08, o));
        this.noiseHit(t, 0.05, 'bandpass', 2500, 0.18, o, 0.8);
        break;
      case 'hit':
        this.osc('triangle', 320, 110, t, 0.06, this.env(t, 0.14, 0.002, 0.06, o));
        break;
      case 'kill':
        this.noiseHit(t, 0.18, 'lowpass', 900, 0.35, o);
        this.osc('sine', 220, 50, t, 0.18, this.env(t, 0.3, 0.003, 0.2, o));
        break;
      case 'hurt':
        this.osc('sawtooth', 220, 70, t, 0.25, this.env(t, 0.25, 0.003, 0.25, o));
        this.noiseHit(t, 0.12, 'lowpass', 1500, 0.3, o);
        break;
      case 'dash': {
        const f = this.noiseHit(t, 0.18, 'bandpass', 500, 0.35, o, 2);
        f.frequency.exponentialRampToValueAtTime(3000, t + 0.16);
        break;
      }
      case 'spit': {
        const f = this.noiseHit(t, 0.16, 'bandpass', 900, 0.25, o, 4);
        f.frequency.exponentialRampToValueAtTime(300, t + 0.15);
        break;
      }
      case 'levelup':
        [72, 76, 79, 84].forEach((n, i) => this.osc('triangle', midi(n), midi(n), t + i * 0.07, 0.3, this.env(t + i * 0.07, 0.18, 0.005, 0.3, o)));
        break;
      case 'click':
        this.osc('square', 660, 880, t, 0.04, this.env(t, 0.06, 0.002, 0.04, o));
        break;
      case 'roar': {
        const ctx2 = this.ctx!;
        const d = ctx2.createWaveShaper(); d.curve = this.dist.curve;
        const f = ctx2.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
        d.connect(f); f.connect(this.env(t, 0.5, 0.08, 1.4, o));
        this.osc('sawtooth', 110, 45, t, 1.4, d);
        this.osc('sawtooth', 116, 47, t, 1.4, d);
        this.noiseHit(t, 1.2, 'lowpass', 500, 0.3, o);
        break;
      }
      case 'slam':
        this.osc('sine', 120, 30, t, 0.4, this.env(t, 1, 0.003, 0.5, o));
        this.noiseHit(t, 0.4, 'lowpass', 700, 0.6, o);
        break;
      case 'warning':
        for (let i = 0; i < 3; i++) {
          this.osc('square', 880, 880, t + i * 0.36, 0.16, this.env(t + i * 0.36, 0.1, 0.005, 0.16, o));
          this.osc('square', 660, 660, t + i * 0.36 + 0.18, 0.16, this.env(t + i * 0.36 + 0.18, 0.1, 0.005, 0.16, o));
        }
        break;
      case 'slash': {
        const f = this.noiseHit(t, 0.28, 'bandpass', 3500, 0.5, o, 3);
        f.frequency.exponentialRampToValueAtTime(400, t + 0.25);
        this.osc('sawtooth', 300, 80, t, 0.2, this.env(t, 0.15, 0.003, 0.2, o));
        break;
      }
      case 'vanish': {
        const f = this.noiseHit(t, 0.5, 'bandpass', 400, 0.3, o, 6);
        f.frequency.exponentialRampToValueAtTime(4000, t + 0.45);
        this.osc('sine', 880, 220, t, 0.45, this.env(t, 0.12, 0.02, 0.45, o));
        break;
      }
      case 'rail': {
        this.osc('sawtooth', 1800, 90, t, 0.35, this.env(t, 0.35, 0.002, 0.4, o));
        this.osc('sine', 140, 40, t, 0.4, this.env(t, 0.8, 0.002, 0.45, o));
        const f = this.noiseHit(t, 0.3, 'bandpass', 5000, 0.5, o, 2);
        f.frequency.exponentialRampToValueAtTime(600, t + 0.28);
        break;
      }
      case 'pickup':
        [76, 83, 88].forEach((n, i) => this.osc('triangle', midi(n), midi(n), t + i * 0.05, 0.15, this.env(t + i * 0.05, 0.16, 0.003, 0.15, o)));
        break;
      case 'boom':
        this.osc('sine', 160, 28, t, 0.6, this.env(t, 1, 0.002, 0.6, o));
        this.noiseHit(t, 0.55, 'lowpass', 1400, 0.8, o);
        break;
      case 'bossdown':
        [57, 60, 64, 69, 72].forEach((n, i) => this.osc('sawtooth', midi(n), midi(n), t + i * 0.09, 0.5, this.env(t + i * 0.09, 0.12, 0.01, 0.5, o)));
        this.osc('sine', 100, 30, t, 0.8, this.env(t, 0.8, 0.003, 0.8, o));
        break;
      case 'gameover':
        [64, 60, 57, 52].forEach((n, i) => this.osc('triangle', midi(n), midi(n) * 0.97, t + i * 0.22, 0.4, this.env(t + i * 0.22, 0.2, 0.01, 0.4, o)));
        break;
    }
  }
}

export type SfxName = 'shoot' | 'hit' | 'kill' | 'hurt' | 'dash' | 'spit' | 'levelup' | 'click' | 'roar' | 'slam' | 'warning' | 'boom' | 'slash' | 'vanish' | 'rail' | 'pickup' | 'bossdown' | 'gameover';

// ------------------------------------------------------------ tracks (A minor, original patterns)
const TRACKS: Record<TrackName, { bpm: number; step: Step }> = {
  // Dark ambient: slow pads, low drone and a sparse bell arpeggio.
  menu: {
    bpm: 70,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 4, s = n % 16;
      const chords = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]];
      const ch = chords[bar];
      if (s === 0) {
        this.pad(t, ch, sd * 16 + 0.6, out);
        if (bar === 0) this.bass(t, 33, sd * 60, out, 0.5);
      }
      if ([0, 3, 6, 10, 13].includes(s) && Math.random() < 0.75) this.bell(t, ch[(s + bar) % 3] + 12 + (s > 8 ? 12 : 0), out, 0.8);
    },
  },
  // Driving combat loop.
  battle: {
    bpm: 124,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 4, s = n % 16;
      const roots = [45, 45, 41, 43];
      if (s % 4 === 0) this.kick(t, out);
      if (s === 4 || s === 12) this.snare(t, out, 0.8);
      if (s % 2 === 0) this.hat(t, out, 0.7, s % 4 === 2);
      if ([0, 2, 3, 6, 8, 10, 11, 14].includes(s)) this.bass(t, roots[bar] + (s === 3 || s === 11 ? 12 : 0), sd * 1.6, out, 0.9);
      if (bar % 2 === 1) {
        const mel: Record<number, number> = { 0: 69, 3: 72, 6: 71, 8: 67, 12: 64 };
        if (mel[s]) this.lead(t, mel[s] + (bar === 3 ? -2 : 0), sd * 2.5, out, 0.7);
      }
    },
  },
  // ---- Boss themes. Each reads `this.intense` (Bloodlust) to add a layer.

  // Dread Juggernaut — "Iron March": slow war-machine march in D Phrygian.
  // War drums, anvil strikes, distorted riff and low brass stabs.
  juggernaut: {
    bpm: 96,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const shift = [0, 0, 1, 0, 0, 0, 3, 1][bar];
      if (s === 0 || s === 8 || s === 6) this.kick(t, out, 1.1);
      if (s === 4 || s === 12) { this.snare(t, out, 1); this.tom(t, 33, out, 0.6); }
      if ([0, 3, 6, 10].includes(s)) this.tom(t, 38 + shift, out, 0.8);
      if ((bar === 3 || bar === 7) && s >= 12) this.tom(t, 50 - (s - 12) * 3, out, 0.9); // fill
      if (s === 0) this.clang(t, out, bar % 2 ? 0.7 : 1);
      const riff = [38, 38, 41, 38, 43, 41, 38, 36];
      if (s % 2 === 0) this.bass(t, riff[s / 2] + shift, sd * 1.8, out, 0.95, true);
      if (s === 0 && bar % 2 === 0) for (const nt of [50, 57]) this.lead(t, nt + shift, sd * 12, out, 0.55, 'sawtooth');
      if (s === 10 && bar % 2 === 1) for (const nt of [51, 58]) this.lead(t, nt + shift, sd * 4, out, 0.6, 'sawtooth');
      if (hot) {
        if (s % 2 === 1) this.kick(t, out, 0.55);
        this.hat(t, out, 0.5, s % 4 === 2);
        if (s === 8) this.lead(t, 74 + shift, sd * 6, out, 0.45, 'sawtooth');
      }
    },
  },

  // Abyss Warden — "Eye of the Deep": slow, eerie. Heartbeat, drone, a dissonant choir
  // and bells on a diminished scale, whispers sweeping past.
  warden: {
    bpm: 76,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 4, s = n % 16, hot = this.intense;
      const chords = [[47, 50, 53], [48, 51, 54], [47, 50, 53], [45, 49, 53]];
      if (s === 0) this.pad(t, chords[bar], sd * 16 + 0.8, out, 1.1);
      if (s === 0 && bar % 2 === 0) this.bass(t, 35, sd * 32, out, 0.6);
      if (s === 0) this.kick(t, out, 0.85);
      if (s === 2) this.kick(t, out, 0.55);
      const bells: Record<number, number> = { 4: 71, 7: 77, 11: 74, 14: 80 };
      if (bells[s] && (n * 7 + bar) % 5 !== 0) this.bell(t, bells[s] + (bar === 3 ? -2 : 0), out, 0.75);
      if (s === 8 && bar % 2 === 1) this.whoosh(t, sd * 10, out, 0.25);
      if (hot) {
        if (s === 8) this.kick(t, out, 0.85);
        if (s === 10) this.kick(t, out, 0.55);
        if (s % 2 === 0) this.tick(t, out, s % 4 === 0, 0.6);
        if (s === 12) this.lead(t, 83, sd * 3, out, 0.35, 'sawtooth');
      }
    },
  },

  // Hollow Reaper — "Harvest of Shades": a dark waltz in E harmonic minor.
  // Ticking clock, plucked harpsichord, a funeral bell tolling every few bars.
  // (bars of 12 steps = triplet feel)
  reaper: {
    bpm: 180,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 12) % 8, s = n % 12, hot = this.intense;
      const chords = [[52, 55, 59], [48, 52, 55], [45, 48, 52], [47, 51, 54]];
      const ch = chords[Math.floor(bar / 2) % 4];
      if (s === 0) this.bass(t, ch[0] - 12, sd * 4, out, 0.8);
      if (s === 4 || s === 8) for (const nt of ch) this.pluck(t, nt + 12, out, 0.5);
      if (s % 2 === 0) this.tick(t, out, s % 4 === 0, 0.7);
      if (s === 0 && bar % 4 === 0) { this.bell(t, 40, out, 1.2); this.bell(t, 52, out, 0.8); }
      if (bar % 2 === 1 || hot) {
        const arp = [ch[0] + 24, ch[1] + 24, ch[2] + 24, ch[1] + 24, ch[2] + 24, ch[0] + 36];
        if (s % 2 === 0) this.pluck(t, arp[s / 2], out, 0.55, 'triangle');
        if (hot && s % 2 === 1) this.pluck(t, arp[(s - 1) / 2] + 12, out, 0.35, 'triangle');
      }
      if (hot) {
        if (s % 3 === 0) this.kick(t, out, 0.8);
        if (s === 6) this.snare(t, out, 0.7);
      }
    },
  },

  // Eclipse Twins — "Twin Eclipse": a fast duel in F# minor. Sol's blazing saw lead calls,
  // Luna's cold bell-like lead answers; four-on-the-floor with an octave-pumping bass.
  twins: {
    bpm: 164,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      if (s % 4 === 0) this.kick(t, out, 1);
      if (s === 4 || s === 12) this.snare(t, out, 0.9);
      if (bar % 4 === 3 && s >= 12) this.snare(t, out, 0.5 + (s - 12) * 0.12);
      this.hat(t, out, s % 2 ? 0.35 : 0.6, s % 4 === 2);
      const root = [42, 42, 38, 40, 42, 42, 45, 44][bar];
      if (s % 2 === 0) this.bass(t, root + (s % 4 === 2 ? 12 : 0), sd * 1.5, out, 0.85, true);
      const sol: Record<number, number> = { 0: 66, 2: 69, 3: 71, 6: 73, 8: 71, 10: 69, 12: 66 };
      const luna: Record<number, number> = { 0: 78, 3: 76, 6: 73, 8: 76, 12: 81 };
      const up = bar >= 4 ? 2 : 0;
      if ((bar % 2 === 0 || hot) && sol[s]) this.lead(t, sol[s] + up, sd * 1.8, out, 0.55, 'sawtooth');
      if ((bar % 2 === 1 || hot) && luna[s]) { this.lead(t, luna[s] + up, sd * 2.5, out, 0.5, 'triangle'); this.bell(t, luna[s] + up + 12, out, 0.3); }
      if (s === 0 && bar % 4 === 0) this.pad(t, [root + 12, root + 15, root + 19], sd * 32, out, 0.8);
      if (hot && s % 2 === 1) this.pluck(t, [root + 24, root + 27, root + 31, root + 34][(s >> 1) % 4], out, 0.35, 'square');
    },
  },
};

export const audio = new AudioEngine();
