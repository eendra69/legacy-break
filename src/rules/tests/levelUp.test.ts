import { describe, expect, it } from 'vitest';
import { checkInvariants, legalActions } from '../engine';
import type { Action, GameState } from '../types';
import { cleanGame, give, run, take } from './helpers';

type LevelUp = Extract<Action, { t: 'levelUp' }>;
const plays = (s: GameState, pid: number) => legalActions(s, pid).filter((a): a is LevelUp => a.t === 'levelUp');

function bin(s: GameState, id: string): number {
  const uid = take(s, id);
  s.discards[id.startsWith('a_') ? 'arsenal' : 'alarm'].push(uid);
  return uid;
}

/** A clean game whose discards are back under the decks. */
function fresh(): GameState {
  const s = cleanGame();
  for (const d of ['alarm', 'arsenal'] as const) s.decks[d].unshift(...s.discards[d].splice(0));
  return s;
}

describe('level-up cards with a condition', () => {
  it('each unit fetches its own kind of card from the discards', () => {
    for (const [card, unit, pick] of [['l_bus', 'u_rescue', 'a_rook'], ['l_clip', 'u_support', 'p_field'], ['l_medal', 'u_strike', 't_bocor'], ['l_medal', 'u_recon', 't_bocor']]) {
      const s = fresh();
      const uid = give(s, 0, card);
      const want = bin(s, pick);
      expect(plays(s, 0).some((a) => a.fetch !== undefined), `${card} without a unit`).toBe(false);
      s.players[0].unit = take(s, unit);
      expect(plays(s, 0).filter((a) => a.target === 0).map((a) => a.fetch)).toEqual([want]);
      const st = run(s, { t: 'levelUp', p: 0, uid, target: 0, fetch: want }).state;
      expect(st.players[0].rank).toBe(2);
      expect(st.players[0].hand).toContain(want);
      checkInvariants(st);
    }
  });

  it('the wrong unit, an empty pile or another player’s Rank fetch nothing', () => {
    const s = fresh();
    give(s, 0, 'l_bus');
    s.players[0].unit = take(s, 'u_rescue');
    expect(plays(s, 0).filter((a) => a.target === 0).map((a) => a.fetch)).toEqual([undefined]);
    bin(s, 'a_rook');
    expect(plays(s, 0).filter((a) => a.target !== 0).every((a) => a.fetch === undefined)).toBe(true);
    s.players[0].unit = take(s, 'u_strike');
    expect(plays(s, 0).every((a) => a.fetch === undefined)).toBe(true);
  });

  it('Stolen Headline moves a Rank, never from Rank 1 and never to Rank 10', () => {
    const s = cleanGame();
    const uid = give(s, 0, 'l_steal');
    expect(plays(s, 0)).toEqual([]);
    s.players[1].rank = 5;
    expect(plays(s, 0).map((a) => a.target)).toEqual([1]);
    const st = run(s, { t: 'levelUp', p: 0, uid, target: 1 }).state;
    expect([st.players[0].rank, st.players[1].rank]).toEqual([2, 4]);
    checkInvariants(st);
    s.players[0].rank = s.config.maxRank - 1;
    expect(plays(s, 0)).toEqual([]);
  });
});
