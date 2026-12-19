import { describe, expect, it } from 'vitest';
import { checkInvariants, createGame, heroTotal } from '../engine';
import type { GameState, Origin } from '../types';
import { cleanGame, passAll, run, stackAlarm } from './helpers';

const kick = { t: 'kick', p: 0, district: 'harbor' } as const;

function withOrigin(origin: Origin, pid = 0): GameState {
  const s = cleanGame();
  s.players[pid].origin = origin;
  return s;
}

describe('Hero ID abilities', () => {
  it('Inherited Arsenal: the legacy hero starts with 9 cards', () => {
    const s = createGame({
      seed: 3,
      players: (['legacy', 'sidekick', 'awakened', 'kph'] as Origin[]).map((origin, i) => ({ name: `P${i}`, isBot: true, origin })),
    });
    expect(s.players.map((p) => p.hand.length)).toEqual([9, 8, 8, 8]);
    checkInvariants(s);
  });

  it('Team Player: a sidekick who helps win draws 1 extra Arsenal card', () => {
    const s = withOrigin('sidekick', 1);
    stackAlarm(s, 'v_fixer'); // level 3 at the harbor, 2 loot
    let st = run(s, kick, { t: 'askHelp', p: 0, target: 1, share: 1 }, { t: 'answerHelp', p: 1, accept: true }).state;
    st = passAll(st).state;
    expect(st.players[0].rank).toBe(2);
    expect(st.players[1].hand).toHaveLength(2); // 1 promised + 1 Team Player
    expect(st.players[0].hand).toHaveLength(1);
    checkInvariants(st);
  });

  it('Unstable Surge: a tie or a 1-point loss becomes a win, once per combat, not in the Final Showdown', () => {
    for (const [level, won] of [[3, true], [4, true], [5, false]] as const) {
      const s = withOrigin('awakened');
      s.players[0].rank = 2; // 2 + 1 (Hero Mode) = 3
      stackAlarm(s, level === 3 ? 'v_fixer' : level === 4 ? 'v_drone' : 'v_driver');
      const st = passAll(run(s, kick).state).state;
      expect(st.players[0].rank).toBe(won ? 3 : 2);
      if (won) expect(st.log.some((l) => l.includes('Unstable Surge'))).toBe(true);
    }
    const plain = cleanGame();
    plain.players[0].rank = 2;
    stackAlarm(plain, 'v_fixer');
    expect(passAll(run(plain, kick).state).state.players[0].rank).toBe(2); // a tie is still a loss without it
  });

  it('Lab-Hardened: +1 against Tech villains, for fighter and helper; nothing against others', () => {
    const s = withOrigin('kph');
    stackAlarm(s, 'v_drone'); // Tech
    expect(heroTotal(run(s, kick).state)).toBe(1 + 1 + 1);
    const h = withOrigin('kph', 1);
    stackAlarm(h, 'v_drone');
    expect(heroTotal(run(h, kick, { t: 'askHelp', p: 0, target: 1, share: 1 }, { t: 'answerHelp', p: 1, accept: true }).state)).toBe(2 + 3);
    const n = withOrigin('kph');
    stackAlarm(n, 'v_penembak'); // not Tech
    expect(heroTotal(run(n, kick).state)).toBe(2);
  });
});
