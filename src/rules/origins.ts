import type { Origin } from './types';

/** The four Hero ID candidates and their passive abilities. Rules text lives here; the engine applies it. */
export interface OriginInfo {
  id: Origin;
  ability: string;
  text: string;
}

export const ORIGINS: Record<Origin, OriginInfo> = {
  legacy: { id: 'legacy', ability: 'Inherited Arsenal', text: 'Start the match with 1 extra Arsenal card.' },
  sidekick: { id: 'sidekick', ability: 'Team Player', text: 'When you help win a fight, draw 1 extra Arsenal card.' },
  awakened: { id: 'awakened', ability: 'Unstable Surge', text: 'If you tie or lose a fight by 1, you win it instead. Not in the Final Showdown.' },
  kph: { id: 'kph', ability: 'Lab-Hardened', text: '+1 in fights against Tech villains, as fighter or helper.' },
};

export const ORIGIN_IDS = Object.keys(ORIGINS) as Origin[];

/** A seeded, shuffled pick of n different Hero IDs (for bot tables and simulations). */
export function shuffledOrigins(seed: number, n: number): Origin[] {
  const ids = [...ORIGIN_IDS];
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = ids.length - 1; i > 0; i--) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const j = x % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, n);
}
