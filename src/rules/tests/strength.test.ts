import { describe, expect, it } from 'vitest';
import { heuristicBot } from '../bots';
import { apply, createGame, fighterStrength, whoActs } from '../engine';
import { shuffledOrigins } from '../origins';
import { strengthParts } from '../strength';
import { cleanGame, take } from './helpers';

describe('strength breakdown', () => {
  it('names Rank, side, gear, each power and the ally', () => {
    const s = cleanGame();
    const p = s.players[0];
    p.rank = 4;
    p.side = 'hero';
    p.powers = [take(s, 'p_field')];
    p.ally = take(s, 'a_keystone');
    expect(strengthParts(s, 0)).toEqual({
      total: 8,
      parts: [
        { label: 'Rank', value: 4 },
        { label: 'Hero Mode', value: 1 },
        { label: 'Force Field', value: 1 },
        { label: 'Keystone', value: 2 },
      ],
    });
    p.side = 'civilian';
    expect(strengthParts(s, 0).parts).toContainEqual({ label: 'Secret Identity', value: -1 });
  });

  it('always adds up to the strength the fight uses, for every player, through whole matches', () => {
    let fights = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let s = createGame({ seed, players: shuffledOrigins(seed, 4).map((origin) => ({ name: origin, isBot: true, origin })) });
      for (let i = 0; i < 4000 && s.phase !== 'gameOver'; i++) {
        if (s.combat) fights++;
        for (const p of s.players) {
          const { total, parts } = strengthParts(s, p.id);
          expect(total).toBe(fighterStrength(s, p.id));
          expect(parts.reduce((t, x) => t + x.value, 0)).toBe(total);
          expect(parts.some((x) => x.label === 'Other')).toBe(false);
        }
        s = apply(s, heuristicBot(s, whoActs(s)!)).state;
      }
    }
    expect(fights).toBeGreaterThan(100);
  }, 30_000);
});
