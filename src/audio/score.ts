import { note, room, Synth } from './Synth';

// Original score in D minor. `table` always plays; `combat` is a second layer at the same tempo and
// length that fades in over it, so short fights never cut the tune. `showdown` is the boss theme.

export type Track = 'table' | 'combat' | 'showdown';
export const TRACKS: Track[] = ['table', 'combat', 'showdown'];

const BARS = 16;
const BPM: Record<Track, number> = { table: 112, combat: 112, showdown: 144 };
const RATE = 32000;
/** Ring-out rendered after each bar; the longest note lasts one bar. */
const TAIL = 3.5;

/** Semitones above D, as [root, third, fifth]. */
const CH = {
  Dm: [0, 3, 7], F: [3, 7, 10], Gm: [5, 8, 12], A: [7, 11, 14], Bb: [-4, 0, 3], C: [-2, 2, 5], Eb: [1, 5, 8],
} as const;
type Chord = keyof typeof CH;
/** Sevenths that stay in key. */
const SEVENTH: Record<Chord, number> = { Dm: 10, F: 14, Gm: 15, A: 17, Bb: 7, C: 8, Eb: 12 };
const CITY: Chord[] = ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Dm', 'Gm', 'A', 'F', 'C', 'Gm', 'Dm', 'Bb', 'C', 'A', 'A'];
const RIFT: Chord[] = ['Dm', 'Dm', 'Eb', 'Dm', 'Dm', 'Dm', 'Eb', 'F', 'Gm', 'Eb', 'Dm', 'Dm', 'Bb', 'Eb', 'A', 'A'];

/** Lead line: [bar, step of 16, length in steps, semitones above D4]. */
type Line = [bar: number, step: number, len: number, semi: number][];
const HERO: Line = [
  [8, 0, 6, 10], [8, 6, 2, 7], [8, 8, 8, 12], [9, 0, 4, 10], [9, 4, 4, 8], [9, 8, 8, 5],
  [10, 0, 6, 8], [10, 6, 2, 10], [10, 8, 8, 12], [11, 0, 12, 7],
  [12, 0, 6, 8], [12, 6, 2, 7], [12, 8, 8, 3], [13, 0, 4, 5], [13, 4, 4, 7], [13, 8, 8, 10], [14, 0, 16, 12], [15, 0, 10, 11],
];
const MENACE: Line = [
  [0, 0, 10, 0], [0, 12, 4, 1], [1, 0, 12, -5], [2, 0, 10, 1], [2, 12, 4, 5], [3, 0, 12, 0],
  [4, 0, 10, 0], [4, 12, 4, 1], [5, 0, 12, 7], [6, 0, 8, 8], [6, 8, 8, 5], [7, 0, 12, 3],
  [8, 0, 8, 12], [8, 8, 8, 8], [9, 0, 8, 13], [9, 8, 8, 8], [10, 0, 16, 12], [11, 0, 8, 7],
  [12, 0, 8, 3], [12, 8, 8, 8], [13, 0, 16, 13], [14, 0, 16, 14], [15, 0, 12, 11],
];

const barSeconds = (track: Track): number => 240 / BPM[track];


/**
 * Render one loop, bar by bar: a single long render holds every note of the song at once and takes
 * ten times as long. Ring-outs spill into the next bar and wrap from the last one to the first, so
 * the loop has no seam.
 */
export async function renderTrack(track: Track): Promise<AudioBuffer> {
  const bar = barSeconds(track);
  const len = Math.round(BARS * bar * RATE);
  const loop = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: RATE });
  const sides = [loop.getChannelData(0), loop.getChannelData(1)];
  for (let b = 0; b < BARS; b++) {
    await new Promise((r) => setTimeout(r, 8)); // let frames through
    const ctx = new OfflineAudioContext(2, Math.ceil((bar + TAIL) * RATE), RATE);
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    dry.connect(ctx.destination);
    wet.connect(room(ctx, 1.6)).connect(ctx.destination);
    const band = ctx.createGain(); // pitched parts: dry plus room
    band.connect(dry);
    band.connect(wet);
    SCORE[track](new Synth(ctx, dry), new Synth(ctx, band), b);
    const raw = await ctx.startRendering();
    const from = Math.round(b * bar * RATE);
    for (let c = 0; c < 2; c++) {
      const d = raw.getChannelData(c);
      for (let i = 0; i < d.length; i++) sides[c][(from + i) % len] += d[i];
    }
  }
  // even loudness across tracks, with the drum peaks rounded off
  let sum = 0;
  for (const d of sides) for (let i = 0; i < len; i++) sum += d[i] * d[i];
  const drive = 0.2 / Math.sqrt(sum / (2 * len));
  for (const d of sides) for (let i = 0; i < len; i++) d[i] = 0.8 * Math.tanh(d[i] * drive);
  return loop;
}

const kick = (s: Synth, at: number, vol = 0.7): void => s.thump(150, 46, { at, dur: 0.24, vol });
const snare = (s: Synth, at: number, vol = 0.4): void => {
  s.thump(240, 170, { at, dur: 0.1, vol: vol * 0.7 });
  s.noise({ at, dur: 0.17, filter: 'highpass', f: 1600, vol });
};
const hat = (s: Synth, at: number, vol = 0.1, open = false): void => s.noise({ at, dur: open ? 0.2 : 0.045, filter: 'highpass', f: 7500, vol, pan: 0.2 });
const tom = (s: Synth, at: number, f: number, vol = 0.5): void => s.thump(f * 1.7, f, { at, dur: 0.28, vol });
const crash = (s: Synth, at: number, vol = 0.2): void => s.noise({ at, dur: 1.5, filter: 'highpass', f: 4800, vol, pan: -0.25 });

function lead(s: Synth, line: Line, b: number, bar: number, shift: number, vol: number, cut: number): void {
  for (const [at, step, n, semi] of line)
    if (at === b)
      s.tone(note(semi + shift), { at: (step / 16) * bar, dur: (n / 16) * bar, vol, type: 'sawtooth', voices: 3, spread: 18, attack: 0.03, hold: 0.7, lp: cut * 0.5, lpTo: cut, vib: 9 });
}

/** The city between calls: walking funk bass, electric piano, brushed beat, the hero line in half the loop. */
function scoreTable(drums: Synth, keys: Synth, b: number): void {
  const bar = barSeconds('table');
  const st = bar / 16;
  const name = CITY[b];
  const [root, third, fifth] = CH[name];
  const low = root > 4 ? root - 24 : root - 12;
  for (const [step, semi, n] of [[0, 0, 3], [3, 0, 2], [6, 12, 1.5], [8, 0, 2], [10, 7, 2], [13, SEVENTH[name] - root, 1], [14, 12, 2]])
    keys.tone(note(low - 12 + semi), { at: step * st, dur: n * st * 1.1, vol: 0.26, type: 'sawtooth', hold: 0.5, lp: 1900, lpTo: 420, q: 3 });
  for (const [step, vol] of [[0, 0.26], [7, 0.18], [10, 0.22]])
    [root, third, fifth, SEVENTH[name]].forEach((n, i) => keys.tone(note(n), { at: step * st, dur: 0.75, vol: vol * 0.8, type: 'sine', fm: [2, 320], pan: (i - 1.5) * 0.28 }));
  [root, fifth].forEach((n, i) => keys.tone(note(n), {  dur: bar, vol: 0.1, type: 'sawtooth', voices: 4, spread: 30, attack: 0.35, hold: 0.8, lp: 1900, pan: i ? 0.4 : -0.4 }));
  kick(drums, 0, 0.34);
  kick(drums, 7 * st, 0.22);
  kick(drums, 10 * st, 0.28);
  snare(drums, 4 * st, 0.2);
  snare(drums, 12 * st, 0.24);
  for (let i = 0; i < 16; i += 2) hat(drums, i * st, i % 4 ? 0.09 : 0.05, i === 14 && b % 2 === 1);
  if (b % 8 === 7) [13, 14, 15].forEach((i, k) => tom(drums, i * st, 170 - k * 35, 0.3));
  lead(keys, HERO, b, bar, 0, 0.24, 4200);
}

/** Fight layer, no melody of its own: big drums, chugging low strings, brass hits. */
function scoreCombat(drums: Synth, keys: Synth, b: number): void {
  const bar = barSeconds('combat');
  const st = bar / 16;
  const fuzz = keys.ctx.createWaveShaper();
  fuzz.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 5));
  const amp = keys.ctx.createBiquadFilter();
  amp.type = 'lowpass';
  amp.frequency.value = 3800;
  const level = keys.ctx.createGain();
  level.gain.value = 0.3;
  const guitar = new Synth(keys.ctx, fuzz);
  fuzz.connect(amp).connect(level).connect(drums.ctx.destination);
  const name = CITY[b];
  const [root, third, fifth] = CH[name];
  const low = (root > 4 ? root - 12 : root) - 12;
  for (const i of [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15]) {
    const open = i % 8 === 0;
    for (const n of [low, low + 7]) guitar.tone(note(n), { at: i * st, dur: open ? st * 1.9 : st * 0.8, vol: 0.28, type: 'sawtooth', lp: open ? 4200 : 1700 });
  }
  for (const [step, n] of b % 2 ? [[0, 2], [6, 1.5], [10, 1.5], [14, 2]] : [[3, 1.5], [6, 3]])
    [root, third, fifth].forEach((semi, i) => keys.tone(note(semi), { at: step * st, dur: n * st, vol: 0.3, type: 'sawtooth', voices: 3, attack: 0.012, hold: 0.6, lp: 1800, lpTo: 5000, pan: (i - 1) * 0.35 }));
  for (const i of [0, 3, 8, 10, 11]) kick(drums, i * st, 0.4);
  snare(drums, 4 * st, 0.5);
  snare(drums, 12 * st, 0.55);
  for (let i = 0; i < 16; i += 2) hat(drums, i * st, 0.13, i % 8 === 6);
  if (b % 4 === 0) crash(drums, 0, 0.22);
  if (b % 8 === 7) [10, 11, 12, 13, 14, 15].forEach((i, k) => tom(drums, i * st, 200 - k * 20, 0.5));
}

/** Colonel Rift: faster, a half-step menace under war drums, choir-like pads, the low brass line on top. */
function scoreShowdown(drums: Synth, keys: Synth, b: number): void {
  const bar = barSeconds('showdown');
  const st = bar / 16;
  const name = RIFT[b];
  const [root, third, fifth] = CH[name];
  const low = root > 4 ? root - 36 : root - 24;
  for (let i = 0; i < 16; i += 2)
    keys.tone(note(low + (i === 6 || i === 14 ? 12 : 0)), { at: i * st, dur: st * 1.7, vol: 0.3, type: 'sawtooth', voices: 2, spread: 12, hold: 0.4, lp: 2600, lpTo: 500, q: 2 });
  [root, third, fifth].forEach((n, i) => keys.tone(note(n), {  dur: bar * 1.02, vol: 0.13, type: 'sawtooth', voices: 5, spread: 44, attack: 0.12, hold: 0.85, lp: 2600, pan: (i - 1) * 0.5 }));
  const arp = [root, fifth, root + 12, third + 12];
  if (b >= 8) for (let i = 0; i < 16; i++) keys.tone(note(arp[i % 4] + 12), { at: i * st, dur: st * 0.9, vol: 0.08, type: 'square', lp: 4200, pan: i % 2 ? 0.5 : -0.5 });
  for (const i of [0, 4, 6, 8, 12, 14]) kick(drums, i * st, 0.4);
  snare(drums, 4 * st, 0.48);
  snare(drums, 12 * st, 0.52);
  for (let i = 0; i < 16; i++) hat(drums, i * st, i % 2 ? 0.06 : 0.12);
  tom(drums, 10 * st, 95, 0.5);
  tom(drums, 11 * st, 80, 0.5);
  if (b % 4 === 0) crash(drums, 0, 0.24);
  if (b % 4 === 3) [12, 13, 14, 15].forEach((i, k) => tom(drums, i * st, 190 - k * 28, 0.6));
  lead(keys, MENACE, b, bar, 0, 0.2, 3600);
}

const SCORE: Record<Track, (drums: Synth, keys: Synth, bar: number) => void> = { table: scoreTable, combat: scoreCombat, showdown: scoreShowdown };
