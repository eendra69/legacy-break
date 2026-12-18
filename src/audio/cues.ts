import { note, type Synth } from './Synth';

interface Cue {
  /** Seconds, tail included. */
  dur: number;
  /** Peak level it is mixed to. */
  level: number;
  play(s: Synth): void;
}

const flick = (s: Synth, at = 0, pan = 0): void => {
  s.noise({ at, dur: 0.07, f: 1800, to: 5200, q: 0.9, vol: 0.5, attack: 0.02, pan });
  s.noise({ at: at + 0.05, dur: 0.03, f: 3400, q: 1.2, vol: 0.35, pan });
};
const slap = (s: Synth, at = 0, vol = 1): void => {
  s.thump(210, 90, { at, dur: 0.12, vol: 0.5 * vol });
  s.noise({ at, dur: 0.07, f: 1500, q: 0.6, vol: 0.5 * vol });
};
const boom = (s: Synth, at = 0, vol = 1): void => {
  s.thump(170, 38, { at, dur: 0.6, vol: 0.9 * vol });
  s.noise({ at, dur: 0.35, filter: 'lowpass', f: 2600, to: 180, vol: 0.7 * vol });
};
const brass = (s: Synth, semis: number[], at: number, dur: number, vol = 0.2): void =>
  semis.forEach((n, i) =>
    s.tone(note(n), { at, dur, vol, type: 'sawtooth', voices: 3, spread: 16, attack: 0.02, hold: 0.55, lp: 900, lpTo: 3800, pan: (i - 1) * 0.25 }),
  );
const bell = (s: Synth, semi: number, at = 0, dur = 0.5, vol = 0.2): void => s.tone(note(semi), { at, dur, vol, type: 'sine', fm: [3.01, note(semi) * 0.9] });

/** Every sound effect in the game. Comic timing: short, one clear idea each. */
export const CUES = {
  // ------------------------------------------------ interface and cards
  tick: { dur: 0.1, level: 0.16, play: (s) => { s.tone(1250, { dur: 0.05, vol: 0.3, to: 900 }); s.noise({ dur: 0.02, f: 4000, vol: 0.2 }); } },
  sample: { dur: 0.6, level: 0.5, play: (s) => { bell(s, 12, 0, 0.4); bell(s, 19, 0.09, 0.45); } },
  card: { dur: 0.18, level: 0.3, play: (s) => flick(s) },
  place: { dur: 0.25, level: 0.4, play: (s) => slap(s) },
  deal: { dur: 0.75, level: 0.34, play: (s) => { for (let i = 0; i < 8; i++) flick(s, i * 0.07, (i / 7 - 0.5) * 0.8); } },
  yourTurn: { dur: 0.8, level: 0.42, play: (s) => { bell(s, 7, 0, 0.35); bell(s, 12, 0.12, 0.6, 0.24); } },
  // ------------------------------------------------ what players do
  gear: { dur: 0.5, level: 0.38, play: (s) => { s.noise({ dur: 0.03, f: 2600, q: 3, vol: 0.6 }); for (const [f, v] of [[1730, 0.16], [2590, 0.12], [4110, 0.07]]) s.tone(f, { at: 0.07, dur: 0.28, vol: v, type: 'sine' }); s.noise({ at: 0.07, dur: 0.04, f: 3600, q: 2, vol: 0.7 }); } },
  power: { dur: 0.95, level: 0.42, play: (s) => { s.tone(note(-12), { dur: 0.55, to: note(7), vol: 0.22, type: 'sawtooth', voices: 3, spread: 26, attack: 0.15, lp: 500, lpTo: 5200, q: 4 }); [12, 16, 19, 24].forEach((n, i) => bell(s, n, 0.32 + i * 0.05, 0.4, 0.1)); } },
  team: { dur: 0.8, level: 0.42, play: (s) => { brass(s, [-5, 0, 4], 0, 0.16); brass(s, [0, 4, 7], 0.18, 0.45); } },
  flip: { dur: 0.45, level: 0.34, play: (s) => { s.noise({ dur: 0.28, f: 700, to: 4200, q: 1.4, vol: 0.6, attack: 0.12 }); s.tone(note(5), { at: 0.2, dur: 0.18, to: note(12), vol: 0.14 }); } },
  coins: { dur: 0.7, level: 0.36, play: (s) => [0, 0.06, 0.11, 0.19, 0.25].forEach((at, i) => s.tone([2637, 3136, 2793, 3520, 3951][i], { at, dur: 0.22, vol: 0.14, type: 'square', lp: 7000, pan: (i - 2) * 0.15 })) },
  trap: { dur: 0.75, level: 0.46, play: (s) => { s.noise({ dur: 0.03, f: 3200, q: 4, vol: 0.9 }); s.tone(note(6), { at: 0.06, dur: 0.5, to: note(-13), vol: 0.22, type: 'square', lp: 2600, lpTo: 500 }); s.noise({ at: 0.06, dur: 0.12, f: 900, q: 1, vol: 0.6 }); } },
  radio: { dur: 0.5, level: 0.32, play: (s) => { s.noise({ dur: 0.1, f: 2200, q: 2, vol: 0.4 }); s.tone(1180, { at: 0.1, dur: 0.09, vol: 0.18, type: 'square', hold: 0.8, lp: 3000 }); s.tone(1480, { at: 0.21, dur: 0.12, vol: 0.18, type: 'square', hold: 0.8, lp: 3000 }); } },
  yes: { dur: 0.6, level: 0.4, play: (s) => { bell(s, 7, 0, 0.25); bell(s, 14, 0.1, 0.4); } },
  no: { dur: 0.5, level: 0.36, play: (s) => { s.tone(note(-2), { dur: 0.16, vol: 0.2, type: 'square', hold: 0.7, lp: 1400 }); s.tone(note(-6), { at: 0.18, dur: 0.24, vol: 0.2, type: 'square', hold: 0.6, lp: 1200 }); } },
  scan: { dur: 0.7, level: 0.3, play: (s) => { s.tone(500, { dur: 0.45, to: 2300, vol: 0.16, type: 'sine', attack: 0.05, hold: 0.7, fm: [0.02, 60] }); s.tone(2300, { at: 0.48, dur: 0.14, vol: 0.14, type: 'sine' }); } },
  // ------------------------------------------------ the call and the fight (lined up with the effects)
  alarm: { dur: 0.95, level: 0.4, play: (s) => { for (const at of [0, 0.42]) { s.tone(620, { at, dur: 0.21, to: 930, vol: 0.2, type: 'sawtooth', voices: 2, hold: 0.8, lp: 2600 }); s.tone(930, { at: at + 0.21, dur: 0.21, to: 620, vol: 0.2, type: 'sawtooth', voices: 2, hold: 0.8, lp: 2600 }); } } },
  clash: { dur: 1.0, level: 0.8, play: (s) => { boom(s); brass(s, [-12, -5, 0], 0.01, 0.5, 0.16); s.noise({ dur: 0.7, filter: 'highpass', f: 5200, vol: 0.22 }); } },
  boostHero: { dur: 0.55, level: 0.56, play: (s) => { slap(s, 0, 1.3); s.tone(note(0), { at: 0.02, dur: 0.32, to: note(12), vol: 0.22, type: 'sawtooth', voices: 2, lp: 3600 }); } },
  boostVillain: { dur: 0.6, level: 0.56, play: (s) => { slap(s, 0, 1.3); s.tone(note(-11), { at: 0.02, dur: 0.42, to: note(-18), vol: 0.34, type: 'sawtooth', voices: 3, spread: 40, lp: 1500 }); } },
  win: { dur: 1.5, level: 0.78, play: (s) => { boom(s, 0.2, 0.8); brass(s, [0, 4, 7], 0.2, 0.15); brass(s, [2, 7, 10], 0.37, 0.15); brass(s, [4, 7, 12], 0.54, 0.75, 0.24); s.noise({ at: 0.54, dur: 0.8, filter: 'highpass', f: 5600, vol: 0.16 }); } },
  loss: { dur: 1.4, level: 0.7, play: (s) => { boom(s, 0, 0.9); brass(s, [1, -2, -5], 0.12, 0.26); brass(s, [-1, -4, -7], 0.4, 0.75); } },
  dice: { dur: 0.8, level: 0.46, play: (s) => [0, 0.09, 0.17, 0.3, 0.44, 0.56, 0.64].forEach((at, i) => { const v = 1 - i * 0.09; s.noise({ at, dur: 0.035, f: 2100 + (i % 3) * 500, q: 3, vol: 0.9 * v }); s.thump(520 - i * 18, 260, { at, dur: 0.05, vol: 0.3 * v }); }) },
  dash: { dur: 0.75, level: 0.5, play: (s) => { s.noise({ dur: 0.35, f: 600, to: 5200, q: 1.2, vol: 0.8, attack: 0.1 }); bell(s, 7, 0.22, 0.25, 0.16); bell(s, 12, 0.3, 0.4, 0.16); } },
  slash: { dur: 0.7, level: 0.64, play: (s) => { for (const at of [0, 0.07, 0.14]) s.noise({ at, dur: 0.14, f: 6500, to: 1400, q: 1.6, vol: 0.6 }); s.thump(190, 55, { at: 0.17, dur: 0.35, vol: 0.8 }); } },
  ko: { dur: 1.5, level: 0.85, play: (s) => { s.noise({ dur: 0.17, f: 500, to: 2600, q: 1, vol: 0.4, attack: 0.14 }); boom(s, 0.17, 1.2); s.tone(note(12), { at: 0.24, dur: 1.0, to: note(-24), vol: 0.2, type: 'square', lp: 2400, lpTo: 300, vib: 35 }); } },
  chaosUp: { dur: 0.9, level: 0.5, play: (s) => { s.noise({ dur: 0.7, filter: 'lowpass', f: 400, to: 1900, vol: 0.7, attack: 0.1 }); s.tone(note(-18), { dur: 0.6, to: note(-12), vol: 0.26, type: 'sawtooth', voices: 2, spread: 60, lp: 900 }); for (let i = 0; i < 6; i++) s.noise({ at: 0.1 + i * 0.09, dur: 0.02, f: 3000 + i * 300, q: 3, vol: 0.5 }); } },
  chaosDown: { dur: 1.0, level: 0.36, play: (s) => [0, 4, 7, 12].forEach((n, i) => bell(s, n, i * 0.07, 0.6, 0.12)) },
  rankUp: { dur: 0.95, level: 0.6, play: (s) => [0, 4, 7, 12].forEach((n, i) => s.tone(note(n + 12), { at: i * 0.075, dur: i === 3 ? 0.55 : 0.14, vol: 0.2, type: 'square', voices: 2, spread: 10, hold: 0.4, lp: 5200 })) },
  lightning: { dur: 1.2, level: 0.75, play: (s) => { for (const at of [0, 0.05, 0.12, 0.16]) s.noise({ at, dur: 0.06, filter: 'highpass', f: 2600, vol: 0.8 }); s.noise({ at: 0.05, dur: 1.0, filter: 'lowpass', f: 900, to: 90, vol: 0.9 }); } },
  boss: { dur: 2.6, level: 0.85, play: (s) => { s.noise({ dur: 0.5, f: 200, to: 3000, q: 0.8, vol: 0.4, attack: 0.45 }); boom(s, 0.5, 1.2); brass(s, [-24, -17, -12], 0.5, 1.7, 0.26); s.tone(note(-11), { at: 0.5, dur: 1.7, vol: 0.2, type: 'sawtooth', voices: 4, spread: 50, hold: 0.5, lp: 1300 }); } },
  victory: { dur: 4.2, level: 0.85, play: (s) => { const t = 0.16; brass(s, [0, 4, 7], 0, t); brass(s, [0, 4, 7], 0.2, t); brass(s, [2, 5, 9], 0.4, 0.34); brass(s, [5, 9, 12], 0.8, 0.34); brass(s, [4, 7, 12, 16], 1.2, 2.3, 0.24); s.tone(note(-24), { at: 1.2, dur: 2.3, vol: 0.3, type: 'sawtooth', lp: 500, hold: 0.6 }); for (const at of [0, 0.4, 0.8, 1.2]) boom(s, at, 0.5); s.noise({ at: 1.2, dur: 1.6, filter: 'highpass', f: 5000, vol: 0.2 }); } },
  defeat: { dur: 3.2, level: 0.7, play: (s) => { brass(s, [0, 3, 7], 0, 0.5); brass(s, [-2, 1, 5], 0.55, 0.5); brass(s, [-7, -4, 0], 1.1, 1.6); boom(s, 1.1, 0.7); } },
} satisfies Record<string, Cue>;

export type CueName = keyof typeof CUES;
