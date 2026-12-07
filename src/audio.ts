// Procedural audio: every sound effect and music track is synthesized with the Web Audio API,
// so there are no asset files to download and no licensing to worry about.

/** Boss themes are dense; play them a touch quieter than the rest. */
const BOSS_VOL = 0.85;

export type TrackName = 'menu' | 'battle' | 'juggernaut' | 'warden' | 'reaper' | 'twins' | 'wraith' | 'pyre' | 'mirth' | 'seraph' | 'fallen';
type Step = (this: AudioEngine, ctx: AudioContext, out: AudioNode, step: number, t: number, sd: number) => void;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const PREF_KEY = 'sr_audio_muted';
const VOL_KEY = 'sr_audio_volume';
const MUSIC_BASE = 0.32, SFX_BASE = 0.55;

function loadVolumes(): { music: number; sfx: number } {
  try {
    const v = JSON.parse(localStorage.getItem(VOL_KEY) ?? '{}');
    const ok = (x: unknown) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : 1);
    return { music: ok(v.music), sfx: ok(v.sfx) };
  } catch { return { music: 1, sfx: 1 }; }
}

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
  /** Player volume settings, 0..1 (Settings in the pause menu). */
  private vol = loadVolumes();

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
      this.musicBus = ctx.createGain(); this.musicBus.gain.value = MUSIC_BASE * this.vol.music; this.musicBus.connect(comp);
      this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = SFX_BASE * this.vol.sfx; this.sfxBus.connect(comp);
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

  get volume() { return { ...this.vol }; }

  /** Sets music or sound-effect volume (0..1) and remembers it. */
  setVolume(kind: 'music' | 'sfx', v: number) {
    this.vol[kind] = Math.min(1, Math.max(0, v));
    localStorage.setItem(VOL_KEY, JSON.stringify(this.vol));
    if (!this.ctx) return;
    const bus = kind === 'music' ? this.musicBus : this.sfxBus;
    bus.gain.setTargetAtTime((kind === 'music' ? MUSIC_BASE : SFX_BASE) * this.vol[kind], this.ctx.currentTime, 0.05);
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
    gain.gain.setTargetAtTime(TRACKS[name].vol ?? 1, ctx.currentTime, 0.4);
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
  /** Cinematic boom: falling sub, low rumble and a crash. */
  impact(t: number, out: AudioNode, v = 1) {
    this.osc('sine', 95, 28, t, 1.2, this.env(t, 0.9 * v, 0.003, 1.3, out));
    this.noiseHit(t, 0.7, 'lowpass', 380, 0.7 * v, out);
    this.crash(t, out, v);
  }
  crash(t: number, out: AudioNode, v = 1) { this.noiseHit(t, 1.5, 'highpass', 5200, 0.2 * v, out); }
  /** Brass section: detuned saws whose filter swells open, then settles. */
  brass(t: number, notes: number[], dur: number, out: AudioNode, v = 1) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(350, t);
    f.frequency.linearRampToValueAtTime(2600, t + Math.min(0.14, dur * 0.3));
    f.frequency.linearRampToValueAtTime(1100, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.055 * v, t + 0.05);
    g.gain.setValueAtTime(0.05 * v, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g); g.connect(out);
    for (const n of notes) for (const dt of [-9, 0, 9]) this.osc('sawtooth', midi(n), midi(n), t, dur, f, dt);
  }
  /** Choir: soft-attack voices, triangle + sawtooth, slightly detuned. */
  choir(t: number, notes: number[], dur: number, out: AudioNode, v = 1) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05 * v, t + dur * 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g); g.connect(out);
    for (const n of notes) { this.osc('triangle', midi(n), midi(n), t, dur, f, -6); this.osc('sawtooth', midi(n), midi(n), t, dur, f, 7); }
  }
  /** Build-up into the next phrase: rising noise plus a rising tone. */
  riser(t: number, dur: number, out: AudioNode, v = 1) {
    this.whoosh(t, dur, out, 0.8 * v);
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.04 * v, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    g.connect(out);
    this.osc('sawtooth', 110, 880, t, dur, g);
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
      case 'block': // bullet clanks off a shield
        this.osc('square', 1900, 1300, t, 0.07, this.env(t, 0.08, 0.001, 0.07, o));
        this.osc('triangle', 2800, 2600, t, 0.12, this.env(t, 0.06, 0.001, 0.12, o));
        break;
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

export type SfxName = 'shoot' | 'hit' | 'kill' | 'hurt' | 'dash' | 'spit' | 'levelup' | 'click' | 'roar' | 'slam' | 'warning' | 'boom' | 'slash' | 'vanish' | 'rail' | 'pickup' | 'bossdown' | 'gameover' | 'block';

// ------------------------------------------------------------ tracks (A minor, original patterns)
/** `vol` scales a track against the others (boss themes sit a little lower). */
const TRACKS: Record<TrackName, { bpm: number; step: Step; vol?: number }> = {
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
  // ---- Boss themes: cinematic boss-fight layers (impacts, taiko, string ostinato, brass, choir, risers)
  // on top of each boss's own character. Each reads `this.intense` (Bloodlust) to add a layer.

  // Dread Juggernaut — "Iron March": D Phrygian war machine. Taiko, anvils, distorted riff, brass wall.
  juggernaut: {
    bpm: 104, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const shift = [0, 0, 1, 0, 0, 0, 3, 1][bar];
      if (s === 0 && bar % 4 === 0) this.impact(t, out, 1);
      // taiko pattern
      const taiko: Record<number, number> = { 0: 1, 3: 0.7, 6: 0.9, 8: 1, 10: 0.7, 11: 0.6, 12: 0.9, 14: 0.8 };
      if (taiko[s]) { this.tom(t, s % 4 === 0 ? 31 : 38, out, taiko[s]); this.kick(t, out, taiko[s] * 0.9); }
      if (s === 4 || s === 12) this.snare(t, out, 1.1);
      if (bar % 4 === 3 && s >= 8) this.tom(t, 52 - (s - 8) * 2, out, 0.5 + (s - 8) * 0.08); // fill
      if (s === 0 || s === 8) this.clang(t, out, s ? 0.6 : 1);
      // driving 16th string ostinato
      const ost = [50, 50, 53, 50, 51, 50, 55, 53];
      this.pluck(t, ost[s % 8] + shift + 12, out, s % 4 === 0 ? 0.7 : 0.45, 'sawtooth');
      const riff = [38, 38, 41, 38, 43, 41, 38, 36];
      if (s % 2 === 0) this.bass(t, riff[s / 2] + shift, sd * 1.8, out, 1, true);
      // brass wall + choir
      if (s === 0) this.brass(t, [50 + shift, 57 + shift, 62 + shift], sd * 15, out, 1);
      if (s === 0 && bar % 2 === 0) this.choir(t, [62 + shift, 65 + shift, 69 + shift], sd * 32, out, 1);
      // heroic-menacing brass melody on the back half
      if (bar >= 4) {
        const mel: Record<number, number> = { 0: 74, 6: 75, 8: 74, 12: 72 };
        if (mel[s]) this.brass(t, [mel[s] + shift - 12, mel[s] + shift], sd * (s === 0 ? 5 : 3.5), out, 0.8);
      }
      if (bar === 7 && s === 0) this.riser(t, sd * 16, out, 1);
      if (hot) {
        if (s % 2 === 1) this.kick(t, out, 0.7);
        this.hat(t, out, 0.55, s % 4 === 2);
        if (s === 8) this.brass(t, [74 + shift, 81 + shift], sd * 6, out, 0.7);
      }
    },
  },

  // Abyss Warden — "Eye of the Deep": colossal horror. Half-time slam, heartbeat, tritone ostinato,
  // a vast dissonant choir and bells from the abyss.
  warden: {
    bpm: 128, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const chords = [[47, 50, 53], [48, 51, 54], [47, 50, 53], [45, 49, 53]];
      const ch = chords[Math.floor(bar / 2) % 4];
      if (s === 0 && bar % 4 === 0) this.impact(t, out, 1.1);
      // heartbeat kick + half-time slam
      if (s === 0 || s === 2 || s === 10) this.kick(t, out, s === 2 ? 0.7 : 1);
      if (s === 8) { this.snare(t, out, 1.2); this.tom(t, 33, out, 1); }
      if (bar % 4 === 3 && s >= 12) this.tom(t, 45 - (s - 12) * 3, out, 0.9);
      // tritone ostinato in the low strings
      const ost = [35, 35, 41, 35, 38, 35, 41, 40];
      if (s % 2 === 0) { this.pluck(t, ost[s / 2], out, 0.9, 'sawtooth'); this.bass(t, ost[s / 2] - 12, sd * 1.6, out, 0.8, true); }
      // vast choir + low drone
      if (s === 0 && bar % 2 === 0) { this.choir(t, [...ch, ch[0] + 12, ch[1] + 12], sd * 32, out, 1.3); this.bass(t, ch[0] - 24, sd * 32, out, 0.5); }
      // dissonant brass stabs
      if (s === 0 || (bar % 2 === 1 && s === 6)) this.brass(t, [ch[0], ch[0] + 6, ch[0] + 12], sd * 5, out, 0.9);
      // bells from the abyss
      const bells: Record<number, number> = { 4: 71, 7: 77, 11: 74, 14: 80 };
      if (bells[s] && (n * 7 + bar) % 3 !== 0) this.bell(t, bells[s], out, 0.8);
      if (s === 8 && bar % 2 === 1) this.whoosh(t, sd * 10, out, 0.4);
      if (bar === 7 && s === 0) this.riser(t, sd * 16, out, 1);
      if (hot) {
        if (s === 4 || s === 12) this.kick(t, out, 0.8);
        this.hat(t, out, s % 2 ? 0.3 : 0.55);
        const siren = [83, 82, 83, 84];
        if (s === 0) this.brass(t, [siren[bar % 4], siren[bar % 4] - 12], sd * 14, out, 0.6);
      }
    },
  },

  // Hollow Reaper — "Harvest of Shades": a grand danse macabre in E harmonic minor (bars of 12 = triplet feel).
  // Funeral bells, galloping strings, a tragic brass theme and choir; the clock keeps ticking.
  reaper: {
    bpm: 186, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 12) % 8, s = n % 12, hot = this.intense;
      const chords = [[52, 55, 59], [48, 52, 55], [45, 48, 52], [47, 51, 54]];
      const ch = chords[Math.floor(bar / 2) % 4];
      if (s === 0 && bar % 4 === 0) this.impact(t, out, 1);
      // heavy oom-pah-pah
      if (s === 0) { this.kick(t, out, 1.1); this.tom(t, ch[0] - 12, out, 0.9); this.bass(t, ch[0] - 12, sd * 4, out, 1, true); }
      if (s === 4 || s === 8) { this.snare(t, out, 0.6); for (const nt of ch) this.pluck(t, nt + 12, out, 0.55); }
      // galloping strings every step
      const arp = [ch[0] + 24, ch[1] + 24, ch[2] + 24, ch[1] + 24, ch[2] + 24, ch[0] + 36];
      this.pluck(t, arp[Math.floor(s / 2)] - (s % 2 ? 12 : 0), out, s % 2 ? 0.4 : 0.6, 'sawtooth');
      // tragic brass theme
      const theme = [76, 75, 76, 79, 77, 76, 75, 71];
      if (s === 0) this.brass(t, [theme[bar], theme[bar] - 12], sd * (bar % 2 ? 11 : 7), out, 0.9);
      if (s === 8 && bar % 2 === 0) this.brass(t, [theme[bar] - 1, theme[bar] - 13], sd * 4, out, 0.7);
      if (s === 0 && bar % 2 === 0) this.choir(t, [ch[0] + 12, ch[1] + 12, ch[2] + 12], sd * 24, out, 1.2);
      if (s === 0 && bar % 2 === 0) { this.bell(t, 40, out, 1.3); this.bell(t, 52, out, 0.9); }
      if (s % 3 === 0) this.tick(t, out, s % 6 === 0, 0.8);
      if (bar === 7 && s === 0) this.riser(t, sd * 12, out, 1);
      if (hot) {
        if (s % 3 === 0) this.kick(t, out, 0.8);
        if (s === 6) this.snare(t, out, 0.9);
        if (bar % 4 === 3 && s >= 6) this.snare(t, out, 0.4 + (s - 6) * 0.08);
        if (s % 2 === 1) this.pluck(t, arp[(s - 1) / 2] + 12, out, 0.35, 'triangle');
      }
    },
  },

  // Eclipse Twins — "Twin Eclipse": a fast, grand duel in F# minor. Sol's blazing saw lead calls,
  // Luna's cold bell lead answers, over brass hits, choir and a pumping bass.
  twins: {
    bpm: 168, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const root = [42, 42, 38, 40, 42, 42, 45, 44][bar];
      if (s === 0 && bar % 4 === 0) this.impact(t, out, 1);
      if (s % 4 === 0) this.kick(t, out, 1);
      if (s === 4 || s === 12) { this.snare(t, out, 1); this.tom(t, 40, out, 0.5); }
      if (bar % 4 === 3 && s >= 8) this.snare(t, out, 0.4 + (s - 8) * 0.08);
      this.hat(t, out, s % 2 ? 0.35 : 0.6, s % 4 === 2);
      if (s % 2 === 0) this.bass(t, root + (s % 4 === 2 ? 12 : 0), sd * 1.5, out, 0.95, true);
      // 16th string ostinato
      this.pluck(t, [root + 24, root + 27, root + 31, root + 27][s % 4], out, s % 4 === 0 ? 0.6 : 0.4, 'sawtooth');
      // syncopated brass hits
      if (s === 0 || s === 10) this.brass(t, [root + 12, root + 19, root + 24], sd * (s ? 5 : 7), out, 0.9);
      if (s === 0 && bar % 2 === 0) this.choir(t, [root + 24, root + 27, root + 31], sd * 32, out, 1.1);
      const sol: Record<number, number> = { 0: 66, 2: 69, 3: 71, 6: 73, 8: 71, 10: 69, 12: 66 };
      const luna: Record<number, number> = { 0: 78, 3: 76, 6: 73, 8: 76, 12: 81 };
      const up = bar >= 4 ? 2 : 0;
      if ((bar % 2 === 0 || hot) && sol[s]) this.lead(t, sol[s] + up, sd * 1.8, out, 0.7, 'sawtooth');
      if ((bar % 2 === 1 || hot) && luna[s]) { this.lead(t, luna[s] + up, sd * 2.5, out, 0.6, 'triangle'); this.bell(t, luna[s] + up + 12, out, 0.4); }
      if ((bar === 3 || bar === 7) && s === 0) this.riser(t, sd * 16, out, 0.9);
      if (hot && s % 2 === 1) this.kick(t, out, 0.45);
    },
  },

  // Lantern Wraith — "Last Lullaby": a music-box lullaby in C# minor over a slow, crushing half-time beat,
  // ghost choir and whispers. In Last Light the music box falls silent; low brass carries the tune instead.
  wraith: {
    bpm: 92, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const chords = [[49, 52, 56], [45, 49, 52], [42, 45, 49], [44, 48, 51]];
      const ch = chords[Math.floor(bar / 2) % 4];
      const mel = [[80, 0, 78, 76, 78, 0, 76, 73], [76, 0, 75, 73, 71, 0, 0, 0], [73, 0, 76, 80, 81, 0, 80, 78], [76, 0, 0, 0, 75, 0, 73, 0]][bar % 4];
      if (s === 0 && bar % 4 === 0) this.impact(t, out, 1);
      // half-time drums
      if (s === 0 || s === 6 || s === 10) this.kick(t, out, s ? 0.8 : 1.1);
      if (s === 8) { this.snare(t, out, 1.1); this.tom(t, 36, out, 0.8); }
      if (bar % 4 === 3 && s >= 12) this.tom(t, 48 - (s - 12) * 3, out, 0.8);
      // low string ostinato
      if (s % 2 === 0) this.pluck(t, (s % 4 === 0 ? ch[0] : ch[2]) - 12, out, 0.6, 'sawtooth');
      if (s === 0) this.bass(t, ch[0] - 24, sd * 16, out, 0.7);
      // ghost choir
      if (s === 0 && bar % 2 === 0) this.choir(t, [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24], sd * 32, out, 1.2);
      // the lullaby
      const note = s % 2 === 0 ? mel[s / 2] : 0;
      if (note) {
        if (!hot) { this.bell(t, note + 12, out, 0.9); if (bar >= 4) this.bell(t, note, out, 0.4); }
        else this.brass(t, [note - 24, note - 12], sd * 3, out, 0.7);
      }
      if (s === 4 && bar % 2 === 1) this.whoosh(t, sd * 12, out, hot ? 0.6 : 0.35);
      if (bar === 7 && s === 0) this.riser(t, sd * 16, out, 0.9);
      if (hot) {
        if (s === 2 || s === 14) this.kick(t, out, 0.7);
        if (s % 4 === 2) this.tick(t, out, false, 0.7);
        if (s === 12) this.whoosh(t, sd * 4, out, 0.4);
      }
    },
  },

  // Pyre Tyrant — "Hellfire March": a war march in E Phrygian (the flat second gives it its hellish bite).
  // War drums and tom rolls, gritty bass, brass stabs on the E–F clash and a doom choir. In Inferno:
  // double-time kicks, crashes and a screaming saw lead on top.
  pyre: {
    bpm: 144, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const roots = [40, 41, 40, 43, 40, 41, 38, 39];
      const root = roots[bar];
      const ch = [root + 12, root + 15, root + 19];
      if (s === 0 && bar % 4 === 0) { this.impact(t, out, 1.2); this.crash(t, out, 0.8); }
      // war drums
      if (s === 0 || s === 6 || s === 10) { this.kick(t, out, 1.2); this.tom(t, root, out, 0.9); }
      if (s === 4 || s === 12) { this.snare(t, out, 1); this.clang(t, out, 0.25); }
      if (bar % 2 === 1 && s >= 12) this.tom(t, root + 12 - (s - 12) * 2, out, 0.7);
      // grinding bass ostinato
      if (s % 2 === 0) this.bass(t, root - 12 + (s % 8 === 6 ? 1 : 0), sd * 2, out, 0.9, true);
      // brass stabs on the E–F clash
      if (s === 0) this.brass(t, [root + 12, root + 19, root + 24], sd * 6, out, 1);
      if (s === 8 && bar % 2 === 0) this.brass(t, [root + 13, root + 20], sd * 3, out, 0.8);
      if (s === 14) this.brass(t, [root + 13, root + 25], sd * 2, out, 0.6);
      // doom choir
      if (s === 0 && bar % 2 === 0) this.choir(t, ch, sd * 32, out, 1.2);
      // a menacing melody
      const mel = [64, 65, 67, 65, 64, 62, 64, 65];
      if (s === 2 || s === 10) this.lead(t, mel[(bar + (s === 10 ? 4 : 0)) % 8] + 12, sd * 3, out, 0.4, 'sawtooth');
      if (s % 4 === 2) this.tick(t, out, false, 0.6);
      if (bar === 7 && s === 0) this.riser(t, sd * 16, out, 1);
      if (hot) {
        if (s % 2 === 1) this.kick(t, out, 0.7);
        if (s === 8) this.crash(t, out, 0.5);
        if (s % 2 === 0) this.lead(t, [76, 77, 79, 77, 76, 74, 76, 79][s / 2] + (bar % 2 ? 1 : 0), sd * 1.8, out, 0.32, 'sawtooth');
        if (s % 4 === 0) this.hat(t, out, 1.2, true);
      }
    },
  },

  // Aurael, the Last Seraph — "Hymn of the Last Light": a battle against a god, in radiant D Lydian (the raised
  // fourth makes it shine). Taiko and timpani, a heroic 16th string ostinato, the hymn blared on brass in
  // octaves with bells over it, a vast choir and organ. Choir of Heaven: a second choir an octave up,
  // double kicks, crashes every bar and a bell cascade.
  seraph: {
    bpm: 132, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const chords = [[50, 54, 57], [52, 56, 59], [50, 54, 57], [47, 50, 54], [43, 47, 50], [52, 56, 59], [45, 49, 52], [45, 49, 52]];
      const ch = chords[bar];
      if (s === 0 && bar % 4 === 0) this.impact(t, out, 1.2);
      if (s === 0 && (bar % 2 === 0 || hot)) this.crash(t, out, 0.7);
      // taiko and timpani
      const taiko: Record<number, number> = { 0: 1, 3: 0.6, 6: 0.85, 8: 1, 11: 0.6, 14: 0.8 };
      if (taiko[s]) { this.tom(t, s % 8 === 0 ? ch[0] - 24 : ch[0] - 17, out, taiko[s]); this.kick(t, out, taiko[s] * 0.9); }
      if (s === 4 || s === 12) this.snare(t, out, 0.9);
      if (bar % 4 === 3 && s >= 8) this.tom(t, ch[0] - 12 + (s - 8) * 2, out, 0.45 + (s - 8) * 0.07); // timpani roll up
      // heroic string ostinato
      const ost = [0, 7, 12, 7, ch[1] - ch[0] + 12, 12, 7, 12];
      this.pluck(t, ch[0] + 12 + ost[s % 8], out, s % 4 === 0 ? 0.6 : 0.38, 'sawtooth');
      if (s % 2 === 0) this.bass(t, ch[0] - 12, sd * 1.8, out, 0.9);
      // organ, horns and a vast choir
      if (s === 0) { this.pad(t, ch.map((x) => x + 12), sd * 16, out, 0.7); this.brass(t, [ch[0] - 12, ch[0], ch[2]], sd * 14, out, 0.55); }
      if (s === 0 && bar % 2 === 0) this.choir(t, [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[0] + 24, ch[1] + 24], sd * 32, out, 1.5);
      // the hymn, on brass in octaves with bells above
      const mel = [[74, 0, 76, 78, 0, 0, 76, 0], [80, 0, 78, 76, 0, 0, 0, 0], [78, 0, 81, 0, 79, 0, 78, 76], [74, 0, 0, 0, 71, 0, 73, 0],
        [74, 0, 76, 78, 0, 0, 79, 0], [80, 0, 81, 80, 78, 0, 0, 0], [76, 0, 78, 76, 73, 0, 71, 0], [73, 0, 0, 0, 0, 0, 0, 0]][bar];
      const i = s / 2, note = s % 2 === 0 ? mel[i] : 0;
      if (note) {
        let len = 1;
        while (i + len < 8 && !mel[i + len]) len++;
        this.brass(t, [note - 24, note - 12], sd * 2 * len - 0.02, out, 0.95);
        this.bell(t, note + 12, out, 0.5);
      }
      if (bar === 7 && s === 0) this.riser(t, sd * 16, out, 1);
      if (hot) {
        if (s % 2 === 1) this.kick(t, out, 0.55);
        this.hat(t, out, s % 2 ? 0.35 : 0.6, s % 4 === 2);
        if (s === 0) this.choir(t, [ch[0] + 24, ch[1] + 24, ch[2] + 24], sd * 16, out, 1.2);
        if (s === 8) this.brass(t, [ch[0] + 12, ch[2] + 12, ch[0] + 24], sd * 6, out, 0.7);
        if (s % 4 === 1) this.bell(t, [ch[0], ch[1], ch[2], ch[1]][(s >> 2) % 4] + 36, out, 0.3);
      }
    },
  },

  // Aurael, the Fallen — "Requiem for the Fallen": the god turned wrathful, in D Phrygian. Relentless war drums,
  // a grinding 16th string ostinato on the flat second, a dissonant brass wall, a low chanting choir carrying the
  // hymn twisted into minor, and tolling bells. Paradise Lost: double-time kicks, snare rolls, crashes every bar
  // and the hymn screamed on a saw lead.
  fallen: {
    bpm: 158, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 16) % 8, s = n % 16, hot = this.intense;
      const roots = [38, 39, 38, 36, 34, 39, 37, 38];
      const root = roots[bar];
      if (s === 0 && bar % 2 === 0) this.impact(t, out, 1.3);
      if (s === 0 && (bar % 2 === 0 || hot)) this.crash(t, out, 0.8);
      // war drums
      if ([0, 2, 3, 6, 8, 10, 11, 14].includes(s)) { this.kick(t, out, s % 8 === 0 ? 1.2 : 0.8); if (s % 8 === 0) this.tom(t, root - 12, out, 1); }
      if (s === 4 || s === 12) { this.snare(t, out, 1.2); this.tom(t, root, out, 0.6); this.clang(t, out, 0.25); }
      if (bar % 2 === 1 && s >= 12) this.tom(t, root + 12 - (s - 12) * 3, out, 0.9);
      // grinding string ostinato and bass
      const ost = [0, 0, 1, 0, 3, 0, 1, 0, 7, 0, 1, 0, 5, 3, 1, 0];
      this.pluck(t, root + 12 + ost[s], out, s % 4 === 0 ? 0.65 : 0.42, 'sawtooth');
      if (s % 2 === 0) this.bass(t, root - 12 + (s % 8 === 6 ? 1 : 0), sd * 1.9, out, 1, true);
      // brass wall on the flat second
      if (s === 0) this.brass(t, [root, root + 7, root + 12, root + 13], sd * 6, out, 1.1);
      if (s === 6 || s === 10) this.brass(t, [root + 1, root + 13], sd * 2.5, out, 0.85);
      if (s === 14 && bar % 2 === 1) this.brass(t, [root + 13, root + 19, root + 25], sd * 2, out, 0.8);
      // the hymn as a low chant, choir in octaves
      const chant = [62, 63, 65, 63, 62, 60, 58, 62];
      if (s === 0 || s === 8) { const c = chant[(bar * 2 + s / 8) % 8]; this.choir(t, [c - 12, c, c + 7], sd * 8, out, 1.4); }
      if (s === 0 && bar % 2 === 0) this.choir(t, [root, root + 7], sd * 32, out, 1.1);
      // tolling bells
      if (s === 0) { this.bell(t, root + 24, out, 0.9); if (bar % 2 === 1) this.bell(t, root + 25, out, 0.6); }
      if (bar === 7 && s === 0) this.riser(t, sd * 16, out, 1.2);
      if (hot) {
        if (s % 2 === 1) this.kick(t, out, 0.75);
        if (bar % 4 === 3 && s >= 8) this.snare(t, out, 0.4 + (s - 8) * 0.09);
        if (s === 8) this.crash(t, out, 0.5);
        if (s % 2 === 0) this.lead(t, [74, 75, 77, 75, 74, 72, 70, 72][s / 2] + (bar % 2 ? 12 : 0), sd * 1.8, out, 0.32, 'sawtooth');
        if (s % 4 === 0) this.hat(t, out, 1.2, true);
      }
    },
  },

  // Mirthmaker — "Masquerade Waltz": a carnival waltz in D major (bars of 12 = 3/4). Oom-pah-pah bass and
  // plucked chords, a music-box melody and a wheezing accordion answer. All In turns it to D minor with a
  // pounding kick on every beat, brass stabs and a frantic arpeggio.
  mirth: {
    bpm: 150, vol: BOSS_VOL,
    step(_ctx, out, n, t, sd) {
      const bar = Math.floor(n / 12) % 8, s = n % 12, hot = this.intense;
      const major = [[50, 54, 57], [47, 50, 54], [43, 47, 50], [45, 49, 52], [50, 54, 57], [47, 50, 54], [52, 55, 59], [45, 49, 52]];
      const minor = [[50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52], [50, 53, 57], [48, 52, 55], [46, 50, 53], [45, 49, 52]];
      const ch = (hot ? minor : major)[bar];
      // oom-pah-pah
      if (s === 0) { this.bass(t, ch[0] - 12, sd * 4, out, 0.9); this.kick(t, out, hot ? 1.1 : 0.7); }
      if (s === 4 || s === 8) { for (const nt of ch) this.pluck(t, nt + 12, out, 0.45, 'triangle'); this.hat(t, out, 0.6); }
      if (s % 2 === 0) this.tick(t, out, s === 0, 0.35);
      // music-box melody (in thirds on the downbeats)
      const mel = [74, 73, 71, 69, 74, 76, 78, 76];
      const run = [[0, mel[bar]], [4, mel[bar] - 2], [8, mel[bar] - 3]];
      for (const [at, nt] of run) if (s === at) this.bell(t, nt + (hot ? (nt % 12 === 6 ? -1 : 0) : 0) + 12, out, 0.55);
      if (s === 10 && bar % 2 === 1) this.bell(t, mel[bar] + 14, out, 0.35);
      // accordion answer every other bar
      if (bar % 2 === 1 && s === 0) this.lead(t, ch[2] + 12, sd * 5, out, 0.28, 'square');
      if (bar % 2 === 1 && s === 6) this.lead(t, ch[1] + 12, sd * 5, out, 0.25, 'square');
      if (s === 0 && bar % 4 === 0) this.pad(t, ch.map((x) => x + 12), sd * 24, out, 0.6);
      if (bar === 7 && s === 0) this.riser(t, sd * 12, out, 0.7);
      if (hot) {
        if (s === 4 || s === 8) this.kick(t, out, 0.8);
        if (s === 0) this.brass(t, [ch[0] + 12, ch[2] + 12], sd * 3, out, 0.8);
        if (s === 0 && bar % 4 === 0) this.crash(t, out, 0.6);
        const arp = [ch[0] + 24, ch[1] + 24, ch[2] + 24, ch[1] + 24, ch[2] + 24, ch[0] + 36];
        if (s % 2 === 1) this.pluck(t, arp[(s - 1) / 2], out, 0.3, 'sawtooth');
        if (s === 6) this.snare(t, out, 0.6);
      }
    },
  },
};

export const audio = new AudioEngine();
