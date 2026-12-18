import { describe, expect, it } from 'vitest';
import { checkInvariants, combatTreasures, heroTotal, villainTotal } from '../engine';
import type { GameState } from '../types';
import { cleanGame, give, passAll, rngForDie, run, stackAlarm } from './helpers';

const kick = (district: 'harbor' | 'downtown' | 'ruins' = 'downtown') => ({ t: 'kick', p: 0, district }) as const;

/** Kick into a combat player 0 loses, then roll the escape with a fixed die face. */
function loseAndRoll(s: GameState, villain: string, face: number, district: 'harbor' | 'downtown' | 'ruins' = 'downtown'): GameState {
  stackAlarm(s, villain);
  let st = run(s, kick(district)).state;
  if (st.phase === 'peek') st = run(st, { t: 'peekPick', p: 0, uid: st.peek!.find((u) => st.cards[u] === villain)! }).state; // Scout Ahead
  st = passAll(st).state;
  st.rng = rngForDie(face);
  st = run(st, { t: 'flee', p: 0, method: 'roll' }).state;
  checkInvariants(st);
  return st;
}

function trapOn0(s: GameState, trapId: string): GameState {
  const uid = give(s, 1, trapId);
  s.active = 1; // traps are played on your own turn
  const st = run(s, { t: 'trap', p: 1, uid, target: 0 }).state;
  checkInvariants(st);
  return st;
}

describe('M3 card effects', () => {
  it('fleeMod: Redline Getaway Driver makes escape rolls 1 harder', () => {
    const caught = loseAndRoll(cleanGame(), 'v_driver', 5);
    const free = loseAndRoll(cleanGame(), 'v_driver', 6);
    expect(caught.log.some((l) => l.includes('rolled 5 (-1) — caught'))).toBe(true);
    expect(free.log.some((l) => l.includes('rolled 6 (-1) — escaped'))).toBe(true);
  });

  it('districtMod: Dockyard Brute is +3 only in Harbor District', () => {
    const h = cleanGame();
    stackAlarm(h, 'v_brute');
    const d = cleanGame();
    stackAlarm(d, 'v_brute');
    expect(villainTotal(run(h, kick('harbor')).state)).toBe(10);
    expect(villainTotal(run(d, kick('downtown')).state)).toBe(7);
  });

  it('Recon Unit: -1 in combat (light gear), +2 to escape', () => {
    const s = cleanGame();
    const unit = give(s, 0, 'u_recon');
    const st = loseAndRoll(run(s, { t: 'playUnit', p: 0, uid: unit }).state, 'v_drone', 3);
    expect(st.log.some((l) => l.includes('rolled 3 (+2) — escaped'))).toBe(true);
    const f = cleanGame();
    const u = give(f, 0, 'u_recon');
    stackAlarm(f, 'v_preman');
    let ft = run(f, { t: 'playUnit', p: 0, uid: u }, kick('harbor')).state;
    ft = run(ft, { t: 'peekPick', p: 0, uid: ft.peek!.find((x) => ft.cards[x] === 'v_preman')! }).state;
    expect(heroTotal(ft)).toBe(1 + 1 - 1);
  });

  it('loseAlly: Night Market Fixer takes your ally, but not Talia', () => {
    const s = cleanGame();
    const torque = give(s, 0, 'a_torque');
    const st = loseAndRoll(run(s, { t: 'playAlly', p: 0, uid: torque }).state, 'v_fixer', 1, 'harbor');
    expect(st.players[0].ally).toBeNull();

    const t = cleanGame();
    const talia = give(t, 0, 'a_talia');
    const kept = loseAndRoll(run(t, { t: 'playAlly', p: 0, uid: talia }).state, 'v_fixer', 1, 'ruins');
    expect(kept.players[0].ally).toBe(talia);
  });

  it('traps: Caught on Camera forces the Secret Identity; Unit Disbanded removes the unit', () => {
    expect(trapOn0(cleanGame(), 't_unmask').players[0].side).toBe('civilian');
    const s = cleanGame();
    const unit = give(s, 0, 'u_strike');
    const st = trapOn0(run(s, { t: 'playUnit', p: 0, uid: unit }).state, 't_disband');
    expect(st.players[0].unit).toBeNull();
  });

  it('Blackout Hacker: failed escape exposes your identity', () => {
    expect(loseAndRoll(cleanGame(), 'v_hacker', 1).players[0].side).toBe('civilian');
  });

  it('Notoriety: villains gain floor(1.5 × (Rank − 1)), at most +9, never in the Final Showdown', () => {
    for (const [rank, bonus] of [[1, 0], [2, 1], [5, 6], [7, 9], [9, 9]] as const) {
      const s = cleanGame(1, { notoriety: 1.5, notorietyCap: 9 });
      s.players[0].rank = rank;
      stackAlarm(s, 'v_null');
      const st = run(s, kick('downtown')).state;
      expect(villainTotal(st)).toBe(10 + bonus);
    }
    const sd = cleanGame(1, { notoriety: 1.5, notorietyCap: 9 });
    sd.players[0].rank = 10;
    sd.players[0].finalist = true;
    expect(villainTotal(run(sd, { t: 'kick', p: 0 }).state)).toBe(sd.config.bossLevel);
  });

  it('Clean Sweep: Strike Team takes 1 extra loot card for a win without help', () => {
    const plain = cleanGame();
    stackAlarm(plain, 'v_preman');
    const base = combatTreasures(run(plain, kick('harbor')).state);
    const s = cleanGame();
    const unit = give(s, 0, 'u_strike');
    stackAlarm(s, 'v_preman');
    const st = run(s, { t: 'playUnit', p: 0, uid: unit }, kick('harbor')).state;
    expect(combatTreasures(st)).toBe(base + 1);
    const won = passAll(st).state;
    expect(won.players[0].hand).toHaveLength(base + 1);
  });

  it('Supply Line: Support Unit keeps 7 cards without charity, 8 is over the limit', () => {
    for (const [cards, charity] of [[7, false], [8, true]] as const) {
      const s = cleanGame();
      const unit = give(s, 0, 'u_support');
      let st = run(s, { t: 'playUnit', p: 0, uid: unit }).state;
      for (let i = 0; i < cards; i++) st.players[0].hand.push(st.decks.arsenal.pop()!);
      st.phase = 'postTurn';
      st.flippedThisTurn = true;
      st = run(st, { t: 'endTurn', p: 0 }).state;
      expect(st.phase === 'charity').toBe(charity);
    }
  });

  it('Scout Ahead: Recon Unit sees 2 Alarm cards, 3 together with Relay', () => {
    const s = cleanGame();
    const unit = give(s, 0, 'u_recon');
    const st = run(s, { t: 'playUnit', p: 0, uid: unit }, kick('harbor')).state;
    expect(st.phase).toBe('peek');
    expect(st.peek).toHaveLength(2);
    const r = cleanGame();
    const relay = give(r, 0, 'a_relay');
    const recon = give(r, 0, 'u_recon');
    const rt = run(r, { t: 'playAlly', p: 0, uid: relay }, { t: 'playUnit', p: 0, uid: recon }, kick('harbor')).state;
    expect(rt.peek).toHaveLength(3);
    checkInvariants(rt);
  });

  it('Rescue Squad: +1, or +3 where there is Chaos, and a win there lowers Chaos by 2', () => {
    const s = cleanGame();
    const unit = give(s, 0, 'u_rescue');
    s.districts.find((d) => d.id === 'harbor')!.chaos = 2;
    stackAlarm(s, 'v_preman');
    let st = run(s, { t: 'playUnit', p: 0, uid: unit }, kick('harbor')).state;
    expect(heroTotal(st)).toBe(1 + 1 + 3);
    st = passAll(st).state;
    expect(st.districts.find((d) => d.id === 'harbor')!.chaos).toBe(0);
    const calm = cleanGame();
    const u2 = give(calm, 0, 'u_rescue');
    stackAlarm(calm, 'v_preman');
    expect(heroTotal(run(calm, { t: 'playUnit', p: 0, uid: u2 }, kick('harbor')).state)).toBe(3); // Chaos 0: +1 only
  });
});

