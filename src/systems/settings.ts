// Player settings, kept in this browser only.

export type Speed = 'slow' | 'normal' | 'fast';
export type Motion = 'system' | 'reduced' | 'full';

export interface Settings {
  /** 0 to 100; 0 is silent. */
  volume: number;
  speed: Speed;
  motion: Motion;
}

/** Multipliers: how long rivals think, and how fast the table animates. */
export const PACE: Record<Speed, { wait: number; motion: number }> = {
  slow: { wait: 1.8, motion: 0.8 },
  normal: { wait: 1, motion: 1 },
  fast: { wait: 0.45, motion: 1.7 },
};

const KEY = 'legacy-break:settings';
const DEFAULTS: Settings = { volume: 80, speed: 'normal', motion: 'system' };

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> | null;
    const volume = Number(raw?.volume ?? DEFAULTS.volume);
    return {
      volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, volume)) : DEFAULTS.volume,
      speed: raw?.speed && raw.speed in PACE ? raw.speed : DEFAULTS.speed,
      motion: raw?.motion && ['system', 'reduced', 'full'].includes(raw.motion) ? raw.motion : DEFAULTS.motion,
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
