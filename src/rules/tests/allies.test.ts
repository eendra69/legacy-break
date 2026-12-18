import { describe, expect, it } from 'vitest';
import { checkInvariants, combatTreasures, fighterStrength, heroTotal, legalActions, spotlightHolder, villainTotal } from '../engine';
import type { GameState } from '../types';
import { cleanGame, give, passAll, rngForDie, run, stackAlarm } from './helpers';

const kick = (district: 'harbor' | 'downtown' | 'ruins' = 'downtown') => ({ t: 'kick', p: 0, district }) as const;

function withAlly(s: GameState, pid: number, defId: string): { state: GameState; uid: number } {
  const uid = give(s, pid, defId);
  return { state: run(s, { t: 'playAlly', p: pid, uid }).state, uid };
}

function discardAlly(s: GameState, pid: number): void {
  s.discards.arsenal.push(s.players[pid].ally!);
  s.players[pid].ally = null;
}

function withItem(s: GameState, pid: number, defId: string): GameState {
  const uid = give(s, pid, defId);
  return run(s, { t: 'playItem', p: pid, uid }).state;
}

describe('allies from the full roster', () => {
  it('Relay: +2 more with an equipped Drone item', () => {
    let { state: st } = withAlly(cleanGame(), 0, 'a_relay');
    expect(fighterStrength(st, 0)).toBe(1 + 1 + 1); // rank + Relay + Mode Hero
    st = withItem(st, 0, 'i_drone');
    expect(fighterStrength(st, 0)).toBe(1 + 1 + 1 + 1 + 2);
  });

  it('Undertow: +4 more only in a Harbor District combat', () => {
    const harbor = withAlly(cleanGame(), 0, 'a_undertow').state;
    stackAlarm(harbor, 'v_null');
    const down = withAlly(cleanGame(), 0, 'a_undertow').state;
    stackAlarm(down, 'v_null');
    const h = run(harbor, kick('harbor')).state;
    const d = run(down, kick('downtown')).state;
    expect(heroTotal(h) - heroTotal(d)).toBe(4);
  });

  it('Keystone: ignores the strongest villain enhancer of +5 or less', () => {
    const s = withAlly(cleanGame(), 0, 'a_keystone').state;
    stackAlarm(s, 'v_ironclad');
    give(s, 1, 'e_bersenjata');
    let st = run(s, kick(), { t: 'pass', p: 0 }).state;
    st = run(st, legalActions(st, 1).find((a) => a.t === 'enhance')!).state;
    expect(villainTotal(st)).toBe(8); // +5 enhancer ignored
  });

  it('Rivet: +3 with a vehicle, one extra hand gadget, given back when Rivet goes', () => {
    let st = withAlly(cleanGame(), 0, 'a_rivet').state;
    st = withItem(st, 0, 'i_bike');
    expect(fighterStrength(st, 0)).toBe(1 + 1 + 3 + 1 + 1); // rank + Rivet + vehicle + bike + Hero Mode
    for (let i = 0; i < 3; i++) st = withItem(st, 0, 'i_gauntlet');
    expect(st.players[0].items.filter((i) => i.equipped)).toHaveLength(4);
    checkInvariants(st);
    discardAlly(st, 0);
    st = run(st, { t: 'flipSide', p: 0 }).state;
    expect(st.players[0].items.filter((i) => i.equipped && st.cards[i.uid] === 'i_gauntlet')).toHaveLength(2);
    checkInvariants(st);
  });

  it('ECHO-9: a won combat loots one extra Arsenal card', () => {
    const s = withAlly(cleanGame(), 0, 'a_echo9').state;
    stackAlarm(s, 'v_preman');
    let st = run(s, kick('harbor')).state;
    expect(combatTreasures(st)).toBe(2);
    st = passAll(st).state;
    expect(st.players[0].hand).toHaveLength(2);
    checkInvariants(st);
  });

  it('Patch: absorbs an equipment loss on a failed escape, then leaves', () => {
    let st = withAlly(cleanGame(), 0, 'a_patch').state;
    st = withItem(st, 0, 'i_topeng');
    stackAlarm(st, 'v_drone'); // level 4 vs 1+1+1+1 = tie, bad stuff: lose 1 item
    st = passAll(run(st, kick()).state).state;
    st.rng = rngForDie(1);
    st = run(st, { t: 'flee', p: 0, method: 'roll' }).state;
    expect(st.players[0].items).toHaveLength(1);
    expect(st.players[0].ally).toBeNull();
    checkInvariants(st);
  });

  it('Det. Hale: cancels another player’s trap on 4+, not on 3 or lower', () => {
    for (const [face, kept] of [[4, true], [3, false]] as const) {
      const s = withAlly(cleanGame(), 0, 'a_hale').state;
      s.players[0].rank = 3;
      const trap = give(s, 1, 't_bocor');
      s.active = 1; // traps are played on your own turn
      s.rng = rngForDie(face);
      const st = run(s, { t: 'trap', p: 1, uid: trap, target: 0 }).state;
      expect(st.players[0].rank).toBe(kept ? 3 : 2);
    }
  });

  it('Vox: passes the Media Spotlight to a rival within 1 Rank, once per turn; Hale blocks it', () => {
    const s = withAlly(cleanGame(), 0, 'a_vox').state;
    s.players[0].rank = 7;
    s.players[1].rank = 6;
    s.players[2].rank = 6;
    s.players[3].rank = 3;
    expect(spotlightHolder(s)).toBe(0);
    const hale = give(s, 2, 'a_hale');
    s.players[2].hand = s.players[2].hand.filter((u) => u !== hale);
    s.players[2].ally = hale;
    const passes = legalActions(s, 0).filter((a) => a.t === 'passSpotlight');
    expect(passes.map((a) => (a as { target: number }).target)).toEqual([1]); // 2 has Hale, 3 is too far
    const st = run(s, passes[0]).state;
    expect(spotlightHolder(st)).toBe(1);
    expect(legalActions(st, 0).some((a) => a.t === 'passSpotlight')).toBe(false);
    checkInvariants(st);
  });

  it('Rook: returns to hand after a sacrifice on 5+, is lost on 4 or lower', () => {
    for (const [face, back] of [[5, true], [4, false]] as const) {
      const { state: s, uid } = withAlly(cleanGame(), 0, 'a_rook');
      stackAlarm(s, 'v_drone'); // 4 vs 1+2+1 = tie
      let st = passAll(run(s, kick()).state).state;
      st.rng = rngForDie(face);
      st = run(st, { t: 'flee', p: 0, method: 'sacrifice' }).state;
      expect(st.players[0].ally).toBeNull();
      expect(st.players[0].hand.includes(uid)).toBe(back);
      checkInvariants(st);
    }
  });

  it('Kade: +2 more against Redline; may leave under the Media Spotlight', () => {
    const calm = withAlly(cleanGame(), 0, 'a_kade').state;
    stackAlarm(calm, 'v_preman');
    expect(heroTotal(run(calm, kick()).state)).toBe(1 + 3 + 2 + 1);

    for (const [face, stays] of [[2, false], [3, true]] as const) {
      const s = withAlly(cleanGame(), 0, 'a_kade').state;
      s.players[0].rank = 7;
      stackAlarm(s, 'v_preman');
      s.rng = rngForDie(face);
      const st = run(s, kick()).state;
      expect(st.players[0].ally !== null).toBe(stays);
      checkInvariants(st);
    }
  });

  it('Relay: peeks at the top 2 Alarm cards and answers the chosen one', () => {
    const s = withAlly(cleanGame(), 0, 'a_relay').state;
    const thug = stackAlarm(s, 'v_preman');
    const kaiju = stackAlarm(s, 'v_kaiju');
    let st = run(s, kick()).state;
    expect(st.phase).toBe('peek');
    expect([...st.peek!].sort()).toEqual([thug, kaiju].sort());
    checkInvariants(st);
    st = run(st, { t: 'peekPick', p: 0, uid: thug }).state;
    expect(st.combat!.villains[0].uid).toBe(thug);
    expect(st.decks.alarm[0]).toBe(kaiju); // the other card went to the bottom
    checkInvariants(st);
  });

  it('ECHO-9: once per turn, privately sees a card in another hand', () => {
    const s = withAlly(cleanGame(), 0, 'a_echo9').state;
    const card = give(s, 2, 'i_helm');
    const scans = legalActions(s, 0).filter((a) => a.t === 'scan');
    expect(scans.map((a) => (a as { target: number }).target)).toEqual([2]);
    const r = run(s, scans[0]);
    expect(r.events).toContainEqual({ type: 'reveal', player: 0, target: 2, uid: card });
    expect(legalActions(r.state, 0).some((a) => a.t === 'scan')).toBe(false);
  });

  it('power synergies: Talia and Rook with Super Strength, Torque with Lightning Speed, Keystone with Force Field', () => {
    const withPower = (ally: string, power: string) => {
      const st = withAlly(cleanGame(), 0, ally).state;
      st.players[0].rank = 3;
      const uid = give(st, 0, power);
      return run(st, { t: 'playPower', p: 0, uid }).state;
    };
    expect(fighterStrength(withPower('a_talia', 'p_kuat'), 0)).toBe(3 + 3 + 1 + 1 + 1);
    expect(fighterStrength(withPower('a_rook', 'p_kuat'), 0)).toBe(3 + 2 + 1 + 1 + 1);

    const torque = withPower('a_torque', 'p_kilat');
    stackAlarm(torque, 'v_kaiju');
    let st = passAll(run(torque, kick('downtown')).state).state;
    st.rng = rngForDie(1);
    st = run(st, { t: 'flee', p: 0, method: 'roll' }).state;
    expect(st.log.some((l) => l.includes('rolled 1 (+5)'))).toBe(true); // Torque 2 + synergy 2 + speed 1

    const key = withPower('a_keystone', 'p_field');
    stackAlarm(key, 'v_ironclad');
    const serum = give(key, 1, 'e_overdrive'); // +10: only cancelled thanks to Force Field
    let k = run(key, kick(), { t: 'pass', p: 0 }).state;
    k = run(k, { t: 'enhance', p: 1, uid: serum, villainIdx: 0 }).state;
    expect(villainTotal(k)).toBe(8);
    const plain = withAlly(cleanGame(), 0, 'a_keystone').state;
    stackAlarm(plain, 'v_ironclad');
    const serum2 = give(plain, 1, 'e_overdrive');
    let q = run(plain, kick(), { t: 'pass', p: 0 }).state;
    q = run(q, { t: 'enhance', p: 1, uid: serum2, villainIdx: 0 }).state;
    expect(villainTotal(q)).toBe(18);
  });

  it('bond: Undertow and Patch each get +1 when fighting together', () => {
    const s = withAlly(cleanGame(), 0, 'a_undertow').state;
    const patch = give(s, 1, 'a_patch');
    s.players[1].hand = s.players[1].hand.filter((u) => u !== patch);
    s.players[1].ally = patch;
    stackAlarm(s, 'v_kaiju');
    let st = run(s, kick()).state;
    st = run(st, legalActions(st, 0).find((a) => a.t === 'askHelp' && a.target === 1)!).state;
    st = run(st, { t: 'answerHelp', p: 1, accept: true }).state;
    expect(fighterStrength(st, 0)).toBe(1 + 2 + 1 + 1);
    expect(fighterStrength(st, 1)).toBe(1 + 1 + 1 + 1);
  });
});
