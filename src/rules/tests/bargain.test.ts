import { describe, expect, it } from 'vitest';
import { heuristicBot } from '../bots';
import { checkInvariants, createGame, heroTotal, isLegal, legalActions, villainTotal, whoActs } from '../engine';
import type { Action, GameState } from '../types';
import { cleanGame, give, passAll, rngForDie, run, stackAlarm, take } from './helpers';

const kick = { t: 'kick', p: 0, district: 'harbor' } as const;
const put = (s: GameState, p: number, id: string, equipped = true): number => {
  const uid = take(s, id);
  s.players[p].items.push({ uid, equipped });
  return uid;
};
const has = (s: GameState, p: number, uid: number) => s.players[p].items.some((i) => i.uid === uid);
const kinds = (s: GameState, p: number) => new Set(legalActions(s, p).map((a) => a.t));

describe('trades', () => {
  it('a swap needs the other side to agree, and each item lands in the slot it frees', () => {
    const s = cleanGame();
    const mask = put(s, 0, 'i_topeng');
    const helm = put(s, 1, 'i_helm');
    const offer: Action = { t: 'trade', p: 0, target: 1, give: [mask], get: [helm] };
    let st = run(s, offer).state;
    expect(whoActs(st)).toBe(1);
    expect(has(run(st, { t: 'answerTrade', p: 1, accept: false }).state, 0, mask)).toBe(true);
    st = run(st, { t: 'answerTrade', p: 1, accept: true }).state;
    expect(st.players[0].items).toEqual([{ uid: helm, equipped: true }]);
    expect(st.players[1].items).toEqual([{ uid: mask, equipped: true }]);
    expect(st.phase).toBe('main');
    checkInvariants(st);
  });

  it('only table items, never in a fight, and three offers a turn', () => {
    const s = cleanGame();
    const mask = put(s, 0, 'i_topeng');
    const inHand = give(s, 0, 'i_helm');
    const gift: Action = { t: 'trade', p: 0, target: 1, give: [mask], get: [] };
    expect(isLegal(s, { t: 'trade', p: 0, target: 1, give: [inHand], get: [] })).toBe(false);
    expect(isLegal(s, { t: 'trade', p: 0, target: 1, give: [mask, mask], get: [] })).toBe(false);
    expect(isLegal(s, { t: 'trade', p: 0, target: 1, give: [], get: [] })).toBe(false);
    expect(isLegal(s, { t: 'trade', p: 1, target: 0, give: [], get: [mask] })).toBe(false); // not their turn
    let st = s;
    for (let i = 0; i < 3; i++) st = run(st, gift, { t: 'answerTrade', p: 1, accept: false }).state;
    expect(isLegal(st, gift)).toBe(false);
    stackAlarm(s, 'v_preman');
    expect(isLegal(run(s, kick).state, gift)).toBe(false);
  });

  it('bots take a good swap and turn down one that only feeds a leader', () => {
    const s = cleanGame();
    const mask = put(s, 0, 'i_topeng', false);
    const helm = put(s, 1, 'i_helm');
    expect(heuristicBot(run(s, { t: 'trade', p: 0, target: 1, give: [mask], get: [helm] }).state, 1)).toMatchObject({ accept: false });
    expect(heuristicBot(run(s, { t: 'trade', p: 0, target: 1, give: [mask], get: [] }).state, 1)).toMatchObject({ accept: true });
  });
});

describe('rewards for help', () => {
  it('any loot share plus an item, handed over only on a win', () => {
    for (const win of [true, false]) {
      const s = cleanGame();
      const shield = put(s, 0, 'i_shield');
      if (win) s.players[1].rank = 9;
      stackAlarm(s, 'v_null'); // 10, 3 loot
      const ask: Action = { t: 'askHelp', p: 0, target: 1, share: 1, items: [shield] };
      const st = passAll(run(s, kick, ask, { t: 'answerHelp', p: 1, accept: true }).state).state;
      expect(has(st, 1, shield)).toBe(win);
      expect(has(st, 0, shield)).toBe(!win);
      checkInvariants(st);
    }
  });

  it('a refusal names a price, and the same rival may be asked three times', () => {
    const s = cleanGame();
    s.players[0].rank = 4; // 3 ahead: two cards more
    stackAlarm(s, 'v_null');
    let st = run(s, kick).state;
    const shares = () => legalActions(st, 0).flatMap((a) => (a.t === 'askHelp' && a.target === 1 ? [a.share] : []));
    expect(shares()).toEqual([0, 1, 2, 3]);
    for (let i = 0; i < 3; i++) {
      st = run(st, { t: 'askHelp', p: 0, target: 1, share: 1 }).state;
      const no = heuristicBot(st, 1);
      expect(no).toMatchObject({ accept: false, want: 3 });
      st = run(st, no).state;
    }
    expect(shares()).toEqual([]);
  });
});

describe('selling and giving up cards', () => {
  it('the player picks what to sell, also worn gear, and 2000 gold buys 2 Ranks', () => {
    const s = cleanGame();
    const worn = put(s, 0, 'i_ion'); // 600
    const held = ['i_exo', 'i_bike', 'i_shield'].map((id) => give(s, 0, id)); // 600 600 500
    expect(isLegal(s, { t: 'sell', p: 0, uids: [worn] })).toBe(false);
    expect(run(s, { t: 'sell', p: 0, uids: [worn, held[0]] }).state.players[0].rank).toBe(2);
    const st = run(s, { t: 'sell', p: 0, uids: [worn, ...held] }).state;
    expect(st.players[0].rank).toBe(3);
    s.players[0].rank = 9;
    expect(isLegal(s, { t: 'sell', p: 0, uids: [worn, ...held] })).toBe(false);
  });

  it('a power can be given up for a better one', () => {
    const s = cleanGame();
    s.players[0].rank = 3;
    s.players[0].powers = [take(s, 'p_kilat')];
    const blast = give(s, 0, 'p_ledakan');
    expect(kinds(s, 0).has('playPower')).toBe(false);
    const st = run(s, heuristicBot(s, 0)).state;
    expect(st.players[0].powers).toEqual([]);
    expect(run(st, heuristicBot(st, 0)).state.players[0].powers).toEqual([blast]);
  });
});

describe('when cards may be played', () => {
  it('gear, powers and sales are open between the call and the search', () => {
    const s = cleanGame();
    give(s, 0, 'i_kevlar');
    give(s, 0, 'p_kilat');
    s.phase = 'troubleOrLoot';
    const open = kinds(s, 0);
    for (const t of ['playItem', 'playPower', 'loot'] as const) expect(open.has(t)).toBe(true);
    expect(open.has('kick') || open.has('endTurn')).toBe(false);
  });

  it("traps, level-ups and allies work in a rival's turn; other cards do not", () => {
    const s = cleanGame();
    const trap = give(s, 1, 't_bocor');
    give(s, 1, 'l_bus');
    give(s, 1, 'a_rook');
    give(s, 1, 'i_kevlar');
    s.players[0].rank = 4;
    expect([...kinds(s, 1)].sort()).toEqual(['levelUp', 'playAlly', 'trap']);
    const st = run(s, { t: 'trap', p: 1, uid: trap, target: 0 }).state;
    expect(st.players[0].rank).toBe(3);
    expect(whoActs(st)).toBe(0);
    s.players[1].ko = true;
    expect(legalActions(s, 1)).toEqual([]);
  });

  it('sacrificing an ally can take the helper along', () => {
    for (const saveHelper of [true, undefined]) {
      const s = cleanGame();
      s.players[0].ally = take(s, 'a_vox');
      s.rng = rngForDie(1);
      stackAlarm(s, 'v_kaiju');
      const fight = passAll(run(s, kick, { t: 'askHelp', p: 0, target: 1, share: 1 }, { t: 'answerHelp', p: 1, accept: true }).state).state;
      const a = legalActions(fight, 0).find((x) => x.t === 'flee' && x.method === 'sacrifice' && x.saveHelper === saveHelper)!;
      const st = run(fight, a).state;
      expect(st.combat === null).toBe(saveHelper === true);
    }
  });
});

describe('Notoriety as shipped', () => {
  it('adds 1 per Rank up to 5, so a bare Rank 9 hero still beats a Level 1 thug', () => {
    const { notoriety, notorietyCap } = createGame({ seed: 1, players: ['A', 'B', 'C'].map((name) => ({ name, isBot: true })) }).config;
    for (const [rank, extra] of [[1, 0], [4, 3], [6, 5], [9, 5]]) {
      const s = cleanGame(1, { notoriety, notorietyCap });
      s.players[0].rank = rank;
      stackAlarm(s, 'v_preman');
      const st = run(s, kick).state;
      expect(villainTotal(st)).toBe(1 + extra);
      if (rank === 9) expect(heroTotal(st)).toBeGreaterThan(villainTotal(st));
    }
  });
});
