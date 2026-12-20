import type { CueName } from './cues';
import type { Track } from './score';
import { note, type Synth } from './Synth';

export type Mood = 'title' | 'table' | 'combat' | 'showdown';

export const audioUrl = (name: string): string => `./audio/${name}.mp3`;

interface Song {
  /** Seconds the loop jumps between. Same beat, same instruments on both sides, or the song's own ending. */
  loop: [from: number, to: number];
  /** Seconds per bar, so a song that was interrupted picks up on a bar line. */
  bar: number;
  level: number;
  /** Always opens on its first bar instead of picking up where it left off. */
  restart?: boolean;
  /** Synthesised track that stands in when the recording cannot be loaded. */
  spare: Track;
}

/** Recorded music, made with Gemini. */
export const SONGS: Record<Mood, Song> = {
  title: { loop: [0, 78.9], bar: 240 / 110, level: 0.66, restart: true, spare: 'table' },
  table: { loop: [17.05, 145.05], bar: 240 / 90, level: 0.6, spare: 'table' },
  combat: { loop: [36.5885, 36.5885 + 45 * (240 / 110)], bar: 240 / 110, level: 0.72, spare: 'combat' },
  showdown: { loop: [0, 121.6], bar: 240 / 144, level: 0.78, restart: true, spare: 'showdown' },
};

export interface Take {
  /** Where the sound starts in the file, seconds. */
  from: number;
  dur: number;
  /** Fade at the end, seconds. */
  fade: number;
  /** Fade at the start, for takes cut out of a running sound. */
  rise?: number;
  /** Peak level it is mixed to. */
  level: number;
  /** Synthesised layer on top, for recordings that lack a hit of their own. */
  layer?: (s: Synth) => void;
  /** Saturation of take and layer together; 0 or absent leaves them clean. */
  drive?: number;
}

/** Recorded effects. Every other effect, and any of these that fails to load, is synthesised in `cues.ts`. */
export const TAKES: Partial<Record<CueName, Take>> = {
  power: { from: 0.1, dur: 1.9, fade: 0.8, level: 0.3 },
  team: { from: 0.08, dur: 1.8, fade: 0.7, level: 0.42 },
  yourTurn: { from: 0.09, dur: 2.1, fade: 0.9, level: 0.48 },
  win: { from: 0.09, dur: 2.35, fade: 0.8, level: 0.78 },
  loss: { from: 0.1, dur: 1.7, fade: 0.35, level: 0.7 },
  alarm: { from: 0.093, dur: 2.35, fade: 0.25, level: 0.4 },
  clash: { from: 0.099, dur: 0.97, fade: 0.15, level: 0.8 },
  ko: { from: 0.02, dur: 1.1, fade: 0.4, level: 0.85 },
  trap: { from: 0.095, dur: 1.15, fade: 0.4, level: 0.36 },
  chaosUp: {
    from: 0.102, dur: 1.15, fade: 0.25, level: 0.48, drive: 1.8,
    // the street cracks, a growl climbs, and it cracks again with the second hit of the recording
    layer: (s) => {
      for (const [at, vol] of [[0.01, 0.8], [0.77, 1]]) {
        s.noise({ at, dur: 0.05, filter: 'highpass', f: 2400, vol });
        s.noise({ at, dur: 0.22, f: 900, to: 240, q: 0.7, vol: vol * 0.8 });
        s.thump(210, 40, { at, dur: 0.34, vol: vol * 0.9 });
      }
      s.tone(note(-18), { at: 0.05, dur: 0.74, to: note(-5), vol: 0.5, type: 'sawtooth', voices: 4, spread: 70, attack: 0.1, hold: 0.85, lp: 500, lpTo: 3800, q: 5 });
      for (const at of [0.8, 0.86, 0.95]) s.noise({ at, dur: 0.03, f: 4200, q: 2, vol: 0.5 });
    },
  },
  boss: { from: 0.095, dur: 2.8, fade: 0.8, level: 0.85 },
  victory: { from: 0.088, dur: 5.6, fade: 1.2, level: 0.7 },
  defeat: { from: 0.088, dur: 3.8, fade: 0.6, level: 0.52 },
  yes: { from: 0.083, dur: 1.1, fade: 0.3, level: 0.4 },
  no: { from: 0.095, dur: 1.45, fade: 0.2, level: 0.5 },
  boostHero: { from: 0.087, dur: 1.1, fade: 0.2, level: 0.4 },
  boostVillain: { from: 0.102, dur: 0.73, fade: 0.1, level: 0.3 },
  chaosDown: {
    from: 0.104, dur: 1.6, fade: 0.7, level: 0.56, drive: 1.3,
    // a gate slams shut under the rising strings, with bells on the same chord
    layer: (s) => {
      s.noise({ dur: 0.04, filter: 'highpass', f: 2600, vol: 0.6 });
      s.thump(190, 58, { dur: 0.3, vol: 0.9 });
      for (const [f, vol] of [[1480, 0.2], [2350, 0.14]]) s.tone(f, { dur: 0.22, vol, type: 'sine' });
      [8, 12, 15, 20].forEach((n, i) => s.tone(note(n), { at: 0.1 + i * 0.07, dur: i === 3 ? 0.9 : 0.35, vol: 0.26, type: 'sine', fm: [3.01, note(n) * 0.9] }));
    },
  },
  dash: { from: 0.093, dur: 1.65, fade: 0.5, rise: 0.12, level: 0.5 },
  flip: { from: 0.1, dur: 0.95, fade: 0.3, level: 0.34 },
  radio: {
    from: 0.104, dur: 0.72, fade: 0.05, level: 0.32,
    // the recording is the static; the call tone comes out of it
    layer: (s) => {
      s.tone(1180, { at: 0.3, dur: 0.11, vol: 0.5, type: 'square', hold: 0.8, lp: 3000 });
      s.tone(1480, { at: 0.45, dur: 0.17, vol: 0.5, type: 'square', hold: 0.7, lp: 3000 });
    },
  },
  lightning: {
    from: 0.089, dur: 1.4, fade: 0.5, level: 0.48, drive: 1.6,
    // a dry crack in front and the roll of thunder under it
    layer: (s) => {
      for (const at of [0, 0.05, 0.12, 0.16]) s.noise({ at, dur: 0.07, filter: 'highpass', f: 2600, vol: 1 });
      s.thump(160, 36, { dur: 0.5, vol: 0.9 });
      s.noise({ at: 0.04, dur: 1.2, filter: 'lowpass', f: 900, to: 90, vol: 1 });
    },
  },
  rankUp: { from: 0.08, dur: 2.2, fade: 0.6, level: 1 },
};
