import type { Action, GameEvent } from '../rules/types';

// Small Web Audio synth for event-driven cues. No asset files.
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private level = 0.48;

  constructor() {
    const unlock = () => {
      this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  /** 0 to 100; 80 keeps the original mix. */
  setVolume(percent: number): void {
    this.level = percent * 0.006;
    if (this.ctx) this.master?.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.02);
  }

  /** Short blip to judge the volume by. */
  sample(): void {
    this.tone(784, 0.03, 0.22, 'triangle', 0.12);
  }

  private unlock(): void {
    if (this.ctx) return;
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.level;
    this.master.connect(this.ctx.destination);
    void this.ctx.resume();
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType = 'triangle', vol = 0.12, slideTo?: number): void {
    if (!this.ctx || !this.master || this.level === 0) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(at: number, dur: number, vol = 0.08, hp = 800): void {
    if (!this.ctx || !this.master || this.level === 0) return;
    const t = this.ctx.currentTime + at;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  onEvents(events: GameEvent[], action: Action): void {
    let played = false;
    for (const e of events) {
      switch (e.type) {
        case 'combatStart':
          this.tone(660, 0, 0.22, 'sawtooth', 0.06, 520);
          this.tone(880, 0.24, 0.22, 'sawtooth', 0.06, 700);
          played = true;
          break;
        case 'combatResult':
          if (e.won) [523, 659, 784].forEach((f, i) => this.tone(f, i * 0.08, 0.25, 'triangle', 0.1));
          else this.tone(300, 0, 0.45, 'sawtooth', 0.08, 120);
          played = true;
          break;
        case 'dice':
          for (let i = 0; i < 5; i++) this.noise(i * 0.09, 0.05, 0.07, 1500);
          this.tone(e.success ? 740 : 180, 0.5, 0.2, 'square', 0.05);
          played = true;
          break;
        case 'ko':
          this.tone(110, 0, 0.6, 'sine', 0.25, 40);
          this.noise(0, 0.3, 0.12, 200);
          played = true;
          break;
        case 'rankChange':
          if (e.to > e.from) this.tone(988, 0.3, 0.3, 'sine', 0.08, 1318);
          break;
        case 'chaos':
          if (e.to > e.from) this.tone(220, 0.1, 0.3, 'square', 0.04, 180);
          break;
        case 'win':
          [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.2 + i * 0.12, 0.4, 'triangle', 0.12));
          played = true;
          break;
      }
    }
    if (!played && action.t !== 'pass') this.noise(0, 0.06, 0.05, 2500);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
