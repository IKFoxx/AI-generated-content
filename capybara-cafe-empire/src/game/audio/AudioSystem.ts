import type { Settings } from '../core/state';

type Sfx = 'click' | 'crit' | 'coin' | 'purchase' | 'deny' | 'serve' | 'achievement' | 'levelup' | 'golden' | 'cook';

/**
 * All audio is synthesised with the Web Audio API (original, no licensed files).
 * The AudioContext is created lazily on the first user gesture (autoplay-safe).
 * Music is a soft pentatonic loop scheduled with a single look-ahead timer.
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private sfx!: GainNode;
  private musicTimer: number | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private lastSfx = new Map<Sfx, number>();
  private settings: Settings;

  constructor(settings: Settings) {
    this.settings = settings;
  }

  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.music = this.ctx.createGain();
    this.sfx = this.ctx.createGain();
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.master.connect(this.ctx.destination);
    this.apply(this.settings);
    this.startMusic();
  }

  apply(settings: Settings): void {
    this.settings = settings;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.muted ? 0 : settings.master, t, 0.05);
    this.music.gain.setTargetAtTime(settings.music * 0.35, t, 0.05);
    this.sfx.gain.setTargetAtTime(settings.sfx * 0.6, t, 0.05);
  }

  /** Pause the music scheduler while the tab is hidden. */
  setHidden(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  private tone(freq: number, start: number, dur: number, type: OscillatorType, gain: number, dest: AudioNode, glideTo?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  play(name: Sfx, pitch = 1): void {
    if (!this.ctx || this.settings.muted) return;
    const now = this.ctx.currentTime;
    // throttle very frequent sounds so rapid clicking stays pleasant
    const minGap = name === 'click' || name === 'coin' ? 0.035 : 0.08;
    if (now - (this.lastSfx.get(name) ?? -1) < minGap) return;
    this.lastSfx.set(name, now);
    const out = this.sfx;
    switch (name) {
      case 'click':
        this.tone(520 * pitch, now, 0.09, 'triangle', 0.25, out, 760 * pitch);
        break;
      case 'crit':
        this.tone(660, now, 0.12, 'triangle', 0.3, out, 990);
        this.tone(990, now + 0.07, 0.18, 'sine', 0.25, out, 1320);
        break;
      case 'coin':
        this.tone(1320 * pitch, now, 0.07, 'square', 0.06, out);
        this.tone(1760 * pitch, now + 0.05, 0.12, 'square', 0.05, out);
        break;
      case 'purchase':
        [523, 659, 784].forEach((f, i) => this.tone(f, now + i * 0.06, 0.14, 'triangle', 0.22, out));
        break;
      case 'deny':
        this.tone(220, now, 0.15, 'sine', 0.2, out, 180);
        break;
      case 'serve':
        this.tone(880, now, 0.25, 'sine', 0.15, out);
        break;
      case 'cook':
        this.tone(300, now, 0.08, 'triangle', 0.1, out, 420);
        break;
      case 'achievement':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, now + i * 0.08, 0.25, 'triangle', 0.2, out));
        break;
      case 'levelup':
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, now + i * 0.07, 0.3, 'sine', 0.2, out));
        break;
      case 'golden':
        [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, now + i * 0.05, 0.3, 'sine', 0.16, out));
        break;
    }
  }

  private startMusic(): void {
    if (!this.ctx || this.musicTimer != null) return;
    this.nextNoteTime = this.ctx.currentTime + 0.2;
    // pentatonic in F, a lazy 84 bpm riverside stroll
    const melody = [0, 2, 4, 7, 4, 2, 9, 7, 4, 2, 0, -1, 2, 4, 2, -1];
    const scale = [349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99, 880.0, 1046.5, 1174.66];
    const bass = [174.61, 174.61, 146.83, 130.81];
    const beat = 60 / 84 / 2;
    this.musicTimer = window.setInterval(() => {
      const ctx = this.ctx!;
      while (this.nextNoteTime < ctx.currentTime + 0.4) {
        const i = this.step % melody.length;
        const n = melody[i];
        if (n >= 0) this.tone(scale[n], this.nextNoteTime, beat * 1.8, 'triangle', 0.12, this.music);
        if (i % 4 === 0) this.tone(bass[Math.floor(this.step / 4) % bass.length], this.nextNoteTime, beat * 3.6, 'sine', 0.18, this.music);
        this.nextNoteTime += beat;
        this.step++;
      }
    }, 150);
  }

  destroy(): void {
    if (this.musicTimer != null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}
