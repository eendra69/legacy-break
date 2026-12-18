import type { Origin } from '../rules/types';

/** Hero ID candidates. Each has one passive ability (rules/origins.ts); gender is never a rule. */
export type HeroId = Origin;
export type HeroLook = 'm' | 'f';

export interface HeroPick {
  id: HeroId;
  look: HeroLook;
}

export interface HeroInfo {
  id: HeroId;
  letter: string;
  title: string;
  blurb: string;
  color: { base: string; mid: string };
  /** Vertical focus of the portrait crop (0 = top, 1 = bottom). */
  focus: number;
}

export const HEROES: HeroInfo[] = [
  { id: 'legacy', letter: 'A', title: 'Child of a Lost Hero', blurb: 'Wears the suit of a parent who vanished on Blackout Day.', color: { base: '#a3101f', mid: '#ff4a3d' }, focus: 0.36 },
  { id: 'sidekick', letter: 'B', title: 'Former Sidekick', blurb: 'Wants out of a missing mentor’s shadow.', color: { base: '#1452c8', mid: '#3d9cff' }, focus: 0.36 },
  { id: 'awakened', letter: 'C', title: 'Awakened in the Blackout', blurb: 'Powers flared up out of nowhere on the night of Blackout Day.', color: { base: '#c26a00', mid: '#ffb020' }, focus: 0.36 },
  { id: 'kph', letter: 'D', title: 'HOC Experiment', blurb: 'Out to prove they are not a weapon.', color: { base: '#2c3a4e', mid: '#6b7f99' }, focus: 0.34 },
];

export const HERO_BY_ID = Object.fromEntries(HEROES.map((h) => [h.id, h])) as Record<HeroId, HeroInfo>;

export function heroKey(p: HeroPick): string {
  return `hero_${p.id}_${p.look}`;
}

export function heroUrl(p: HeroPick): string {
  return `${import.meta.env.BASE_URL}heroes/${heroKey(p)}.webp`;
}

/** The human keeps their pick; rivals take the other candidates in order, with a seeded look. */
export function assignHeroes(players: number, human: HeroPick, seed: number): HeroPick[] {
  const rest = HEROES.map((h) => h.id).filter((id) => id !== human.id);
  return [human, ...rest.slice(0, players - 1).map((id, i): HeroPick => ({ id, look: (seed >>> i) & 1 ? 'f' : 'm' }))];
}
