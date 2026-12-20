import { describe, expect, it } from 'vitest';
import { checkInvariants, fighterStrength, legalActions } from '../engine';
import type { GameState } from '../types';
import { cleanGame, give, passAll, rngForDie, run, stackAlarm, take } from './helpers';

/** Player 0 meets this villain downtown, with these traps already hanging over them. */
function fight(villain: string, ...jinx: string[]): GameState {
  const s = cleanGame();
  s.players[0].rank = 6;
  s.players[0].jinx = jinx.map((id) => take(s, id));
  stackAlarm(s, villain);
  return run(s, { t: 'kick', p: 0, district: 'downtown' }).state;
}

describe('Secret Identity', () => {
  const trapTargets = (s: GameState) => legalActions(s, 0).flatMap((a) => (a.t === 'trap' ? [a.target] : []));

  it('keeps rivals from playing traps on you, also in the middle of your fight', () => {
    const s = cleanGame();
    give(s, 0, 't_bocor');
    s.players[2].side = 'civilian';
    expect(trapTargets(s)).toEqual([0, 1, 3]);
    s.players[0].side = 'civilian';
    expect(trapTargets(s)).toEqual([0, 1, 3]); // your own trap still works on yourself
    const f = cleanGame();
    const uid = give(f, 1, 't_blackout');
    f.players[0].side = 'civilian';
    stackAlarm(f, 'v_preman');
    const at = run(f, { t: 'kick', p: 0, district: 'downtown' }, { t: 'pass', p: 0 }).state;
    expect(at.combat!.priority).toBe(1);
    expect(legalActions(at, 1).some((a) => a.t === 'trap' && a.target === 0)).toBe(false);
    expect(() => run(at, { t: 'trap', p: 1, uid, target: 0 })).toThrow(/Illegal/);
  });

  it('does not stop a trap that the Alarm deck turns up', () => {
    const s = cleanGame();
    s.players[0].side = 'civilian';
    s.players[0].rank = 4;
    stackAlarm(s, 't_bocor');
    expect(run(s, { t: 'kick', p: 0, district: 'downtown' }).state.players[0].rank).toBe(3);
  });

  it('leaves you open again once you are back in Hero Mode', () => {
    const s = cleanGame();
    s.players[0].side = 'civilian';
    give(s, 1, 't_bocor');
    const open = run(s, { t: 'flipSide', p: 0 }).state;
    open.active = 1;
    open.phase = 'main';
    expect(legalActions(open, 1).some((a) => a.t === 'trap' && a.target === 0)).toBe(true);
  });
});

describe('lingering traps', () => {
  it('stay in front of the victim and leave after their next combat', () => {
    let s = cleanGame();
    const uid = give(s, 1, 't_blackout');
    s.players[0].hand.push(s.players[1].hand.pop()!);
    s = run(s, { t: 'trap', p: 0, uid, target: 0 }).state;
    expect(s.players[0].jinx).toEqual([uid]);
    checkInvariants(s);
    s.players[0].rank = 9; // beats a Level 1 villain even so
    stackAlarm(s, 'v_preman');
    s = passAll(run(s, { t: 'kick', p: 0, district: 'downtown' }).state).state;
    expect(s.combat).toBeNull();
    expect(s.players[0].jinx).toEqual([]);
    expect(s.discards.alarm).toContain(uid);
    checkInvariants(s);
  });

  it('City Blackout is -3, and -5 where there is Chaos', () => {
    const s = fight('v_preman', 't_blackout');
    const loss = (chaos: number) => {
      const t = structuredClone(s);
      t.districts.find((d) => d.id === 'downtown')!.chaos = chaos;
      const jinxed = fighterStrength(t, 0);
      t.players[0].jinx = [];
      return jinxed - fighterStrength(t, 0);
    };
    expect([loss(0), loss(1)]).toEqual([-3, -5]);
  });

  it('Crisis of Faith takes the Rank out of the fight', () => {
    const s = fight('v_preman', 't_faith');
    const jinxed = fighterStrength(s, 0);
    s.players[0].jinx = [];
    expect(fighterStrength(s, 0) - jinxed).toBe(6);
  });

  it('do not touch a bystander', () => {
    const s = fight('v_preman');
    const before = fighterStrength(s, 1);
    s.players[1].jinx = [take(s, 't_blackout')];
    expect(fighterStrength(s, 1)).toBe(before);
  });

  it('Total Collapse takes the unit, the ally, one item and the weakest power', () => {
    let s = cleanGame();
    const p = s.players[0];
    p.rank = 8;
    p.unit = take(s, 'u_strike');
    p.ally = take(s, 'a_rook');
    p.items = [{ uid: take(s, 'i_boots'), equipped: true }, { uid: take(s, 'i_helm'), equipped: true }];
    p.powers = [take(s, 'p_kilat'), take(s, 'p_ledakan')];
    const strong = p.powers[1];
    const uid = give(s, 0, 't_collapse');
    s = run(s, { t: 'trap', p: 0, uid, target: 0 }).state;
    const q = s.players[0];
    expect([q.unit, q.ally, q.items.length, q.powers]).toEqual([null, null, 1, [strong]]);
    checkInvariants(s);
  });
});

describe('escaping several villains', () => {
  function caught(): GameState {
    const s = fight('v_mesin');
    const extra = take(s, 'v_preman');
    s.combat!.villains.push({ uid: extra, enhancers: [], wandered: true });
    s.players[0].rank = 1;
    return passAll(s).state;
  }

  it('lets the victim pick the order', () => {
    const s = caught();
    const rolls = legalActions(s, 0).filter((a) => a.t === 'flee' && a.method === 'roll');
    expect(rolls).toEqual([0, 1].map((villain) => ({ t: 'flee', p: 0, method: 'roll', villain })));
    s.rng = rngForDie(6);
    const r = run(s, { t: 'flee', p: 0, method: 'roll', villain: 1 });
    expect(r.state.combat!.fleeQueue).toEqual([{ player: 0, villainIdx: 0 }]);
    expect(legalActions(r.state, 0)).toContainEqual({ t: 'flee', p: 0, method: 'roll' }); // one left: nothing to pick
    checkInvariants(r.state);
  });
});
