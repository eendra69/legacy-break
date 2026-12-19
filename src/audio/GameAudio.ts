import type { Action } from '../rules/types';
import { CUES, type CueName } from './cues';
import { renderTrack, type Track, TRACKS } from './score';
import { room, Synth } from './Synth';

export type Mood = Track;

const RATE = 32000;
/** Level of each layer per mood. The combat layer rides on the table music, in step with it. */
const MIX: Record<Mood, Record<Track, number>> = {
  table: { table: 0.9, combat: 0, showdown: 0 },
  combat: { table: 0.6, combat: 0.62, showdown: 0 },
  showdown: { table: 0, combat: 0, showdown: 0.85 },
};
/** Big moments push the music down for this many seconds. */
const DUCK: Partial<Record<CueName, number>> = { win: 0.9, loss: 0.9, ko: 1, boss: 2, victory: 3.6, defeat: 2.8 };

const ACTION_CUE: Partial<Record<Action['t'], CueName>> = {
  playItem: 'gear',
  equip: 'gear',
  unequip: 'gear',
  drop: 'flip',
  trade: 'radio',
  playUnit: 'team',
  playTeamUp: 'team',
  playPower: 'power',
  playAlly: 'team',
  flipSide: 'flip',
  sell: 'coins',
  trap: 'trap',
  kick: 'alarm',
  askHelp: 'radio',
  loot: 'card',
  lootPick: 'card',
  peekPick: 'card',
  giveAway: 'card',
  oneshot: 'card',
  enhance: 'card',
  wandering: 'card',
  scan: 'scan',
  passSpotlight: 'flip',
};

/** Let frames through between pieces of work. */
const breathe = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Layer {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * All game sound. Effects and music are synthesised once, off the main thread, into buffers; nothing
 * is downloaded. The browser lets audio start only after the first press or key.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private fx: GainNode | null = null;
  private music: GainNode | null = null;
  private duck: GainNode | null = null;
  private tone: BiquadFilterNode | null = null;
  private readonly cues = new Map<CueName, AudioBuffer>();
  private readonly loops = new Map<Track, AudioBuffer>();
  private readonly layers = new Map<Track, Layer>();
  private readonly last = new Map<CueName, number>();
  private fxLevel = 0;
  private musicLevel = 0;
  private mood: Mood = 'table';
  private hushed = false;
  private closed = false;
  private scoring = false;
  private cuesDone = false;
  /** How often each effect has played, for tests. */
  readonly played: Partial<Record<CueName, number>> = {};

  constructor() {
    window.addEventListener('pointerdown', this.unlock);
    window.addEventListener('keydown', this.unlock);
    document.addEventListener('visibilitychange', this.onHidden);
    void this.prepare();
  }

  // ------------------------------------------------------------ volumes

  /** Both 0 to 100. */
  setVolumes(effects: number, music: number): void {
    this.fxLevel = (effects / 100) ** 1.5;
    this.musicLevel = (music / 100) ** 1.5 * 1.1;
    this.ramp(this.fx?.gain, this.fxLevel, 0.02);
    this.ramp(this.music?.gain, this.musicLevel, 0.05);
    if (music > 0) void this.renderScore();
  }

  // ------------------------------------------------------------ effects

  play(name: CueName, volume = 1): void {
    this.played[name] = (this.played[name] ?? 0) + 1;
    const buffer = this.cues.get(name);
    if (!this.ctx || !this.fx || !buffer || !this.fxLevel || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < 0.05) return; // the same sound twice at once only gets louder
    this.last.set(name, now);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (['card', 'place', 'tick', 'gear'].includes(name)) src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(this.fx);
    src.start(now);
    const hold = DUCK[name];
    if (hold && this.duck) {
      const d = this.duck.gain;
      d.cancelScheduledValues(now);
      d.setTargetAtTime(0.3, now, 0.04);
      d.setTargetAtTime(1, now + hold, 0.35);
    }
  }

  /** The sound of a move itself; what it causes is cued by the table, in time with the animation. */
  onAction(a: Action, own: boolean): void {
    const cue = a.t === 'answerHelp' || a.t === 'answerTrade' ? (a.accept ? 'yes' : 'no') : ACTION_CUE[a.t];
    if (cue) this.play(cue, own ? 1 : 0.6);
  }

  // ------------------------------------------------------------ music

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    const entering = mood === 'showdown';
    const leaving = this.mood === 'showdown';
    this.mood = mood;
    if (entering) this.startLayer('showdown'); // the boss theme always opens on its first bar
    this.mix(entering || leaving ? 0.5 : mood === 'combat' ? 0.12 : 0.8);
  }

  /** Pause menu: the music moves behind a door. */
  setHushed(on: boolean): void {
    this.hushed = on;
    this.ramp(this.tone?.frequency, on ? 480 : 16000, 0.12);
  }

  get status(): { context: string; mood: Mood; cues: boolean; loops: number; playing: number } {
    return { context: this.ctx?.state ?? 'locked', mood: this.mood, cues: this.cues.size === Object.keys(CUES).length, loops: this.loops.size, playing: this.layers.size };
  }

  dispose(): void {
    this.closed = true;
    window.removeEventListener('pointerdown', this.unlock);
    window.removeEventListener('keydown', this.unlock);
    document.removeEventListener('visibilitychange', this.onHidden);
    void this.ctx?.close();
    this.ctx = null;
  }

  // ------------------------------------------------------------ plumbing

  private readonly unlock = (): void => {
    if (this.closed || !window.AudioContext) return;
    if (this.ctx) {
      if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume(); // a phone call can stop it
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -8;
    limit.ratio.value = 8;
    limit.attack.value = 0.003;
    limit.release.value = 0.16;
    const trim = ctx.createGain(); // the compressor adds gain of its own; keep the loudest pile-up under full scale
    trim.gain.value = 0.68;
    limit.connect(trim).connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.gain.value = this.fxLevel;
    this.fx.connect(limit);
    this.music = ctx.createGain();
    this.music.gain.value = this.musicLevel;
    this.duck = ctx.createGain();
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = this.hushed ? 480 : 16000;
    this.tone.connect(this.duck).connect(this.music).connect(limit);
    void ctx.resume();
    this.startMusic();
  };

  private readonly onHidden = (): void => {
    if (!this.ctx) return;
    void (document.hidden ? this.ctx.suspend() : this.ctx.resume());
  };

  private ramp(p: AudioParam | undefined, to: number, time: number): void {
    if (!p || !this.ctx) return;
    p.cancelScheduledValues(this.ctx.currentTime);
    p.setTargetAtTime(to, this.ctx.currentTime, time);
  }

  private mix(time: number): void {
    for (const [track, l] of this.layers) this.ramp(l.gain.gain, MIX[this.mood][track], time);
  }

  private startMusic(): void {
    if (!this.ctx || this.loops.size < TRACKS.length || this.layers.size) return;
    const at = this.ctx.currentTime + 0.08; // the two table layers must start on the same sample
    for (const track of TRACKS) this.startLayer(track, at);
    this.mix(0.6);
  }

  private startLayer(track: Track, at = 0): void {
    const buffer = this.loops.get(track);
    if (!this.ctx || !this.tone || !buffer) return;
    const old = this.layers.get(track);
    const gain = old?.gain ?? this.ctx.createGain();
    if (!old) {
      gain.gain.value = 0;
      gain.connect(this.tone);
    } else old.src.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain);
    src.start(at);
    this.layers.set(track, { src, gain });
  }

  /** Wait for the title to settle, then effects first, music after. */
  private async prepare(): Promise<void> {
    await breathe(600);
    await this.renderCues();
    this.cuesDone = true;
    if (this.musicLevel > 0) await this.renderScore();
  }

  private async renderScore(): Promise<void> {
    if (!this.cuesDone || this.scoring || !window.OfflineAudioContext) return;
    this.scoring = true;
    try {
      for (const track of TRACKS) {
        await breathe(30);
        if (this.closed) return;
        this.loops.set(track, await renderTrack(track));
      }
      this.startMusic();
    } catch (err) {
      console.warn('Music could not be rendered, playing without it', err);
    }
  }

  /** Each effect is levelled to its own peak, so the mix is set in one place: `CUES`. */
  private async renderCues(): Promise<void> {
    if (!window.OfflineAudioContext) return;
    try {
      for (const name of Object.keys(CUES) as CueName[]) {
        await breathe(8);
        const ctx = new OfflineAudioContext(2, Math.ceil(CUES[name].dur * RATE), RATE);
        const bus = ctx.createGain();
        const wet = ctx.createGain();
        wet.gain.value = 0.16;
        bus.connect(ctx.destination);
        bus.connect(wet).connect(room(ctx, 0.5)).connect(ctx.destination);
        CUES[name].play(new Synth(ctx, bus));
        const buf = await ctx.startRendering();
        if (this.closed) return;
        const sides = [buf.getChannelData(0), buf.getChannelData(1)];
        let peak = 1e-4;
        for (const d of sides) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        const gain = CUES[name].level / peak;
        const fade = 0.02 * RATE;
        for (const d of sides) for (let i = 0; i < d.length; i++) d[i] *= gain * Math.min(1, (d.length - 1 - i) / fade);
        this.cues.set(name, buf);
      }
    } catch (err) {
      console.warn('Sound effects could not be rendered, playing without them', err);
    }
  }

  /** For checks: everything that was rendered. */
  get buffers(): ReadonlyMap<string, AudioBuffer> {
    return new Map<string, AudioBuffer>([...this.cues, ...this.loops]);
  }
}
