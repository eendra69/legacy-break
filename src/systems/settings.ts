// Player settings, kept in this browser only.

import { DIFFICULTY, type Difficulty } from '../rules/bots';

export type Speed = 'slow' | 'normal' | 'fast';
export type Motion = 'system' | 'reduced' | 'full';

export interface Settings {
  /** Sound effects, 0 to 100; 0 is silent. */
  volume: number;
  /** Music, 0 to 100; 0 is silent. */
  music: number;
  speed: Speed;
  motion: Motion;
  /** How well the rivals play; picked on the title screen. */
  difficulty: Difficulty;
}

/** Multipliers: how long rivals think, and how fast the table animates. */
export const PACE: Record<Speed, { wait: number; motion: number }> = {
  slow: { wait: 1.8, motion: 0.8 },
  normal: { wait: 1, motion: 1 },
  fast: { wait: 0.45, motion: 1.7 },
};

const KEY = 'legacy-break:settings';
const DEFAULTS: Settings = { volume: 80, music: 60, speed: 'normal', motion: 'system', difficulty: 'normal' };

const percent = (raw: unknown, fallback: number): number => {
  const n = Number(raw ?? fallback);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : fallback;
};

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> | null;
    return {
      volume: percent(raw?.volume, DEFAULTS.volume),
      music: percent(raw?.music, DEFAULTS.music),
      speed: raw?.speed && raw.speed in PACE ? raw.speed : DEFAULTS.speed,
      motion: raw?.motion && ['system', 'reduced', 'full'].includes(raw.motion) ? raw.motion : DEFAULTS.motion,
      difficulty: raw?.difficulty && Object.hasOwn(DIFFICULTY, raw.difficulty) ? raw.difficulty : DEFAULTS.difficulty,
    };
  } catch {
    return { ...DEFAULTS }; // damaged entry, or storage blocked by the browser
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage is blocked: the settings still hold until the page closes
  }
}
