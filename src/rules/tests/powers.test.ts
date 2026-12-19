import { describe, expect, it } from 'vitest';
import { checkInvariants, fighterStrength, handLimitFor, legalActions, villainAbility } from '../engine';
import type { Action, GameState } from '../types';
import { cleanGame, give, rngForDie, run, stackAlarm, take } from './helpers';

const acts = (s: GameState, t: Action['t'], pid = 0) => legalActions(s, pid).filter((a) => a.t === t);

/** Player 0 with these powers, at a Rank that can hold them. */
function withPowers(...ids: string[]): GameState {
  const s = cleanGame();
  s.players[0].rank = 8;
  s.players[0].powers = ids.map((id) => take(s, id));
  return s;
}

function fight(s: GameState, villain: string): GameState {
  const uid = stackAlarm(s, villain);
  const st = run(s, { t: 'kick', p: 0, district: 'downtown' }).state;
  return st.phase === 'peek' ? run(st, { t: 'peekPick', p: 0, uid }).state : st; // Recon looks first
}

describe('new powers', () => {
  it('Optic Blast adds 2 only against Level 10 or higher', () => {
    const gain = (villain: string) => {
      const s = fight(withPowers('p_optic'), villain);
      const before = fighterStrength(s, 0);
      s.players[0].powers = [];
      return before - fighterStrength(s, 0);
    };
    expect(gain('v_preman')).toBe(1);
    expect(gain('v_null')).toBe(3);
  });

  it('Elemental Control adds 2 more where there is Chaos', () => {
    const s = fight(withPowers('p_elemental'), 'v_preman');
    s.districts.find((d) => d.id === 'downtown')!.chaos = 0;
    const calm = fighterStrength(s, 0);
    s.districts.find((d) => d.id === 'downtown')!.chaos = 1;
    expect(fighterStrength(s, 0) - calm).toBe(2);
  });

  it('Power Absorption adds the strongest rival power', () => {
    const s = withPowers('p_absorb');
    const alone = fighterStrength(s, 0);
    s.players[1].powers = [take(s, 'p_kilat')];
    expect(fighterStrength(s, 0)).toBe(alone + 1);
    s.players[1].rank = 4;
    s.players[2].rank = 4;
    s.players[2].powers = [take(s, 'p_ledakan')];
    expect(fighterStrength(s, 0)).toBe(alone + 2);
  });

  it('Healing Factor softens one Rank loss per turn', () => {
    let s = withPowers('p_healing');
    for (const rank of [8, 7]) {
      const uid = give(s, 1, 't_bocor');
      s = run(s, { t: 'trap', p: 0, uid: (s.players[0].hand.push(s.players[1].hand.pop()!), uid), target: 0 }).state;
      expect(s.players[0].rank).toBe(rank);
    }
    checkInvariants(s);
  });

  it('Heightened Senses cancels a rival’s trap on 4+', () => {
    for (const [die, rank] of [[4, 8], [3, 7]]) {
      const s = withPowers('p_senses');
      s.active = 1;
      const uid = give(s, 1, 't_bocor');
      s.rng = rngForDie(die);
      expect(run(s, { t: 'trap', p: 1, uid, target: 0 }).state.players[0].rank).toBe(rank);
    }
  });

  it('Flight ignores the villain’s escape penalty', () => {
    const roll = (...powers: string[]) => {
      const s = fight(withPowers(...powers), 'v_stalker'); // escape rolls -2
      s.combat!.stage = 'flee';
      s.combat!.fleeQueue = [{ player: 0, villainIdx: 0 }];
      s.players[0].side = 'hero';
      s.rng = rngForDie(5);
      return run(s, { t: 'flee', p: 0, method: 'roll' }).events.find((e) => e.type === 'dice');
    };
    expect(roll('p_flight')).toMatchObject({ success: true });
    expect(roll('p_kuat')).toMatchObject({ success: false });
  });

  it('Telepathy reads one card a turn', () => {
    const s = withPowers('p_telepathy');
    const seen = give(s, 1, 't_emp');
    const r = run(s, acts(s, 'scan')[0]);
    expect(r.events).toContainEqual({ type: 'reveal', player: 0, target: 1, uid: seen });
    expect(acts(r.state, 'scan')).toEqual([]);
  });
});

describe('Team-Up', () => {
  function teamed(...units: string[]): GameState {
    const s = cleanGame();
    const uids = units.map((u) => give(s, 0, u));
    const uid = give(s, 0, 'm_teamup');
    expect(acts(s, 'playTeamUp')).toEqual([]); // needs a unit first
    const [first, ...rest] = uids;
    return run(s, { t: 'playUnit', p: 0, uid: first }, { t: 'playTeamUp', p: 0, uid }, ...rest.map((u): Action => ({ t: 'playUnit', p: 0, uid: u }))).state;
  }

  it('lets two different units work together', () => {
    const s = teamed('u_support', 'u_rescue');
    checkInvariants(s);
    expect(s.players[0].unit2).not.toBeNull();
    expect(handLimitFor(s, s.players[0])).toBe(s.config.handLimit + 2);
    const c = fight(s, 'v_preman');
    const both = fighterStrength(c, 0);
    c.players[0].unit2 = null;
    expect(both).toBeGreaterThan(fighterStrength(c, 0));
  });

  it('never takes two of the same unit, and a third replaces one', () => {
    const s = teamed('u_support', 'u_rescue');
    give(s, 0, 'u_support');
    expect(acts(s, 'playUnit')).toEqual([]);
    const uid = give(s, 0, 'u_strike');
    const { unit, unit2 } = s.players[0];
    expect(acts(s, 'playUnit')).toEqual([unit, unit2].map((replace) => ({ t: 'playUnit', p: 0, uid, replace })));
    for (const a of acts(s, 'playUnit')) checkInvariants(run(s, a).state);
  });

  it('with one unit, cancels its drawbacks', () => {
    const s = fight(teamed('u_recon'), 'v_preman');
    const free = fighterStrength(s, 0);
    const card = s.players[0].teamUp;
    s.players[0].teamUp = null;
    expect(free - fighterStrength(s, 0)).toBe(1);
    const n = fight(teamed('u_support'), 'v_null'); // +2 vs Support Unit
    expect(villainAbility(n)).toBe(0);
    n.players[0].teamUp = null;
    expect(villainAbility(n)).toBe(2);
    expect(card).not.toBeNull();
  });

  it('is discarded with the last unit', () => {
    let s = teamed('u_support', 'u_rescue');
    const { unit, unit2, teamUp } = s.players[0];
    s = run(s, { t: 'drop', p: 0, uid: unit! }).state;
    expect([s.players[0].unit, s.players[0].unit2, s.players[0].teamUp]).toEqual([unit2, null, teamUp]);
    s = run(s, { t: 'drop', p: 0, uid: unit2! }).state;
    expect(s.players[0].teamUp).toBeNull();
    checkInvariants(s);
  });
});
