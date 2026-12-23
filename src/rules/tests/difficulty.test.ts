import { describe, expect, it } from 'vitest';
import { RIVAL_BOT, type Difficulty } from '../bots';
import { CARD_BY_ID } from '../cards';
import { apply, checkInvariants, createGame, DEFAULT_CONFIG, whoActs } from '../engine';
import { cleanGame, give, run, stackAlarm } from './helpers';

/** Player 0 is a person who wins a fight; player 1 holds a card that would turn it. */
function spoil(level: Difficulty, person: boolean, rank: number) {
  const s = cleanGame();
  s.players[0].isBot = !person;
  s.players[0].rank = rank;
  s.players[1].rank = 5;
  give(s, 1, 't_faith'); // the fighter's Rank does not count
  stackAlarm(s, 'v_preman');
  const st = run(s, { t: 'kick', p: 0, district: 'harbor' }, { t: 'pass', p: 0 }).state;
  return RIVAL_BOT[level](st, 1).t;
}

describe('difficulty', () => {
  it('Colonel Rift has the Level his card shows', () => {
    expect(CARD_BY_ID.b_rift.level).toBe(DEFAULT_CONFIG.bossLevel);
  });

  it('Very Hard rivals spoil the fight of the person, not of each other', () => {
    expect(spoil('veryHard', true, 2)).toBe('trap');
    expect(spoil('veryHard', false, 2)).toBe('pass');
  });

  it.each(['normal', 'hard', 'veryHard'] as const)('%s rivals play whole matches by the rules', (level) => {
    for (let seed = 1; seed <= 25; seed++) {
      let s = createGame({ seed, players: [0, 1, 2, 3].slice(0, 3 + (seed % 2)).map((i) => ({ name: `P${i}`, isBot: i > 0 })) });
      for (let k = 0; k < 20000 && whoActs(s) !== null; k++) {
        const p = whoActs(s)!;
        s = apply(s, RIVAL_BOT[level](s, p)).state; // throws on an illegal move
        if (seed <= 3) checkInvariants(s);
      }
      expect(s.winner, `seed ${seed}`).not.toBeNull();
    }
  }, 60_000);
});
