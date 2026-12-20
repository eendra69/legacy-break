import type { Action } from '../rules/types';
import { CUES, type CueName } from './cues';
import { audioUrl, type Mood, SONGS, type Take, TAKES } from './files';
import { renderTrack } from './score';
import { room, Synth } from './Synth';

const RATE = 32000;
/** Big moments push the music down for this many seconds. */
const DUCK: Partial<Record<CueName, number>> = { win: 1.8, loss: 1.3, ko: 1, boss: 2, victory: 4.6, defeat: 3, chaosUp: 0.9, chaosDown: 0.6 };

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

async function decode(url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.url}`);
  return new OfflineAudioContext(2, 1, RATE).decodeAudioData(await res.arrayBuffer());
}

/** Bring the loudest peak to `level` and fade the last `fade` seconds. */
function mixTo(sides: Float32Array[], level: number, fade: number): void {
  let peak = 1e-4;
  for (const d of sides) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const n = Math.max(1, fade * RATE);
  for (const d of sides) for (let i = 0; i < d.length; i++) d[i] *= (level / peak) * Math.min(1, (d.length - 1 - i) / n);
}

/** Cut the take out of its file, add its layer and bring it to level. */
export async function renderTake(url: string, take: Take): Promise<AudioBuffer> {
  const all = await decode(url);
  const len = Math.round(take.dur * RATE);
  const ctx = new OfflineAudioContext(2, len, RATE);
  const layer = ctx.createGain();
  layer.connect(ctx.destination);
  take.layer?.(new Synth(ctx, layer));
  const cue = await ctx.startRendering();
  const from = Math.round(take.from * RATE);
  const sides = [0, 1].map((c) => cue.getChannelData(c));
  const raw = sides.map((_, c) => all.getChannelData(Math.min(c, all.numberOfChannels - 1)).slice(from, from + len));
  mixTo(raw, 1, take.layer ? 0.05 : 0);
  sides.forEach((d, c) => raw[c].forEach((v, i) => (d[i] += v)));
  if (take.drive) for (const d of sides) for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * take.drive);
  if (take.rise) for (const d of sides) for (let i = 0; i < take.rise * RATE; i++) d[i] *= i / (take.rise * RATE);
  mixTo(sides, take.level, take.fade);
  return cue;
}

/** Let frames through between pieces of work. */
const breathe = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Loaded {
  buffer: AudioBuffer;
  loop: [from: number, to: number];
}

interface Playing {
  mood: Mood;
  src: AudioBufferSourceNode;
  gain: GainNode;
  /** Context time that matches second 0 of the song. */
  zero: number;
}

/** The songs worth keeping decoded in each mood: they are large, so the others are dropped. */
const KEEP: Record<Mood, Mood[]> = {
  title: ['title', 'table'],
  table: ['table', 'combat'],
  combat: ['combat', 'table'],
  showdown: ['showdown', 'table'],
};

/**
 * All game sound. Music and some effects are recordings (`files.ts`); the other effects, and whatever
 * cannot be downloaded, are synthesised off the main thread. The browser lets audio start only after
 * the first press or key.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private fx: GainNode | null = null;
  private music: GainNode | null = null;
  private duck: GainNode | null = null;
  private tone: BiquadFilterNode | null = null;
  private readonly cues = new Map<CueName, AudioBuffer>();
  private readonly songs = new Map<Mood, Loaded>();
  private readonly loading = new Map<Mood, Promise<void>>();
  private playing: Playing | null = null;
  /** Where each song was when it was last faded out. */
  private readonly left = new Map<Mood, number>();
  private takes = 0;
  private readonly last = new Map<CueName, number>();
  private fxLevel = 0;
  private musicLevel = 0;
  private mood: Mood = 'title';
  private hushed = false;
  private closed = false;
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
    if (music > 0) void this.fetchSongs();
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
    this.mood = mood;
    this.startSong();
    void this.fetchSongs();
  }

  /** Pause menu: the music moves behind a door. */
  setHushed(on: boolean): void {
    this.hushed = on;
    this.ramp(this.tone?.frequency, on ? 480 : 16000, 0.12);
  }

  get status(): { context: string; mood: Mood; cues: boolean; takes: number; songs: Mood[]; playing: Mood | null } {
    return { context: this.ctx?.state ?? 'locked', mood: this.mood, cues: this.cuesDone, takes: this.takes, songs: [...this.songs.keys()], playing: this.playing?.mood ?? null };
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
    this.startSong();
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

  /** Fade from whatever plays into the song of this mood; until that one is loaded, the old one goes on. */
  private startSong(): void {
    const song = this.songs.get(this.mood);
    if (!this.ctx || !this.tone || !song || this.playing?.mood === this.mood) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const fade = this.mood === 'showdown' ? 0.12 : this.mood === 'combat' ? 0.18 : 0.5;
    if (this.playing) {
      const { mood, src, gain, zero } = this.playing;
      const old = this.songs.get(mood)?.loop ?? [src.loopStart, src.loopEnd];
      let at = now - zero;
      if (at > old[1]) at = old[0] + ((at - old[1]) % (old[1] - old[0]));
      const bar = SONGS[mood].bar;
      this.left.set(mood, old[0] + Math.round((at - old[0]) / bar) * bar);
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, fade);
      src.stop(now + fade * 6);
    }
    const from = SONGS[this.mood].restart ? 0 : Math.max(0, this.left.get(this.mood) ?? 0) % song.loop[1];
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.setTargetAtTime(SONGS[this.mood].level, now, from ? fade : 0.02);
    gain.connect(this.tone);
    const src = ctx.createBufferSource();
    src.buffer = song.buffer;
    src.loop = true;
    [src.loopStart, src.loopEnd] = song.loop;
    src.connect(gain);
    src.onended = () => gain.disconnect();
    src.start(now, from);
    this.playing = { mood: this.mood, src, gain, zero: now - from };
  }

  /** Load the song of this mood, then the one likely to come next, and forget the rest. */
  private async fetchSongs(): Promise<void> {
    if (!this.cuesDone || this.musicLevel <= 0) return;
    const mood = this.mood;
    for (const want of KEEP[mood]) {
      if (this.closed || this.mood !== mood) return;
      await this.load(want);
    }
    if (this.mood === mood) for (const m of this.songs.keys()) if (!KEEP[mood].includes(m)) this.songs.delete(m);
  }

  private load(mood: Mood): Promise<void> {
    const busy = this.loading.get(mood);
    if (busy) return busy;
    if (this.songs.has(mood) || !window.OfflineAudioContext) return Promise.resolve();
    const { loop, spare } = SONGS[mood];
    const job = decode(audioUrl(mood))
      .then((buffer): Loaded => ({ buffer, loop }))
      .catch(async (err): Promise<Loaded> => {
        console.warn(`Music "${mood}" could not be loaded, using the synthesised one`, err);
        const buffer = await renderTrack(spare);
        return { buffer, loop: [0, buffer.duration] };
      })
      .then((song) => {
        if (this.closed) return;
        this.songs.set(mood, song);
        if (mood === this.mood) this.startSong();
      })
      .catch((err) => console.warn(`Music "${mood}" is off`, err))
      .finally(() => this.loading.delete(mood));
    this.loading.set(mood, job);
    return job;
  }

  /** Wait for the title to settle, then effects first, music after. */
  private async prepare(): Promise<void> {
    await breathe(600);
    await this.renderCues();
    this.cuesDone = true;
    await Promise.all([this.fetchTakes(), this.fetchSongs()]);
  }

  /** Recorded effects replace the synthesised ones as they arrive. */
  private async fetchTakes(): Promise<void> {
    if (!window.OfflineAudioContext) return;
    await Promise.all(
      (Object.keys(TAKES) as CueName[]).map(async (name) => {
        const take = TAKES[name]!;
        try {
          const cue = await renderTake(audioUrl(name), take);
          if (this.closed) return;
          this.cues.set(name, cue);
          this.takes++;
        } catch (err) {
          console.warn(`Sound "${name}" could not be loaded, keeping the synthesised one`, err);
        }
      }),
    );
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
        mixTo(sides, CUES[name].level, 0.02);
        this.cues.set(name, buf);
      }
    } catch (err) {
      console.warn('Sound effects could not be rendered, playing without them', err);
    }
  }

  /** For checks: everything that was rendered. */
  get buffers(): ReadonlyMap<string, AudioBuffer> {
    return new Map<string, AudioBuffer>([...this.cues, ...[...this.songs].map(([m, x]) => [`music-${m}`, x.buffer] as const)]);
  }
}
