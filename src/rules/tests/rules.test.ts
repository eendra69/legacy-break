import { describe, expect, it } from 'vitest';
import { checkInvariants, combatTreasures, createGame, districtChaos, heroTotal, legalActions, villainTotal, whoActs } from '../engine';
import { cleanGame, give, passAll, rngForDie, run, stackAlarm } from './helpers';

const kick = { t: 'kick', p: 0, district: 'harbor' } as const;

describe('setup', () => {
  it('deals 4 Alarm + 4 Arsenal to each of 3-4 players', () => {
    const s = createGame({ seed: 7, players: [1, 2, 3, 4].map((i) => ({ name: `P${i}`, isBot: true })) });
    expect(s.players.every((p) => p.hand.length === 8 && p.rank === 1)).toBe(true);
    checkInvariants(s);
    expect(() => createGame({ seed: 1, players: [{ name: 'a', isBot: true }, { name: 'b', isBot: true }] })).toThrow();
  });
});

describe('combat', () => {
  it('a kill gives a Rank and the villain treasure', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_preman'); // level 1 vs hero 1 + Mode Hero 1 = 2
    const { state } = passAll(run(s, kick).state);
    expect(state.players[0].rank).toBe(2);
    expect(state.players[0].hand).toHaveLength(1);
    expect(state.phase).toBe('postTurn');
    checkInvariants(state);
  });

  it('a tie is a loss and starts the flee step', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_penyelundup'); // level 2 vs 2
    const { state } = passAll(run(s, kick).state);
    expect(state.combat?.stage).toBe('flee');
    expect(state.players[0].rank).toBe(1);
  });

  it('the response window lets every player act and reopens after a card', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_preman');
    give(s, 1, 'e_bersenjata');
    let st = run(s, kick).state;
    expect(st.combat!.priority).toBe(0);
    st = run(st, { t: 'pass', p: 0 }).state;
    expect(st.combat!.priority).toBe(1);
    const enh = legalActions(st, 1).find((a) => a.t === 'enhance')!;
    st = run(st, enh).state;
    expect(st.combat!.passes).toBe(0);
    expect(st.combat!.priority).toBe(2);
    expect(villainTotal(st)).toBe(6);
    st = passAll(st).state;
    expect(st.combat?.stage).toBe('flee');
  });

  it('Sorotan Media makes enhancers stronger against the leader', () => {
    const s = cleanGame();
    s.players[0].rank = 7;
    stackAlarm(s, 'v_preman');
    give(s, 1, 'e_bersenjata');
    let st = run(s, kick, { t: 'pass', p: 0 }).state;
    st = run(st, legalActions(st, 1).find((a) => a.t === 'enhance')!).state;
    expect(villainTotal(st)).toBe(1 + 5 + 2);
  });

  it('a helper adds strength and takes the promised treasure first', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_fixer'); // level 3 at the harbor vs 2 alone, 2 loot
    let st = run(s, kick, { t: 'askHelp', p: 0, target: 1, share: 1 }, { t: 'answerHelp', p: 1, accept: true }).state;
    expect(heroTotal(st)).toBe(4);
    st = passAll(st).state;
    expect(st.players[0].rank).toBe(2);
    expect(st.players[1].rank).toBe(1);
    expect(st.players[1].hand).toHaveLength(1);
    expect(st.players[0].hand).toHaveLength(1);
  });

  it('a wandering villain joins the fight', () => {
    const s = cleanGame();
    give(s, 1, 'w_bala');
    give(s, 1, 'v_preman');
    stackAlarm(s, 'v_preman');
    let st = run(s, kick, { t: 'pass', p: 0 }).state;
    st = run(st, legalActions(st, 1).find((a) => a.t === 'wandering')!).state;
    expect(st.combat!.villains).toHaveLength(2);
    expect(villainTotal(st)).toBe(1 + 1 + 4); // each Redline thug adds 2 for the other
  });
});

describe('fleeing', () => {
  it('a failed roll applies the bad stuff', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_penembak'); // level 3, bad stuff: lose head
    give(s, 0, 'i_topeng');
    let st = run(s, { t: 'playItem', p: 0, uid: s.players[0].hand[0] }, kick).state; // 1+1+1 = 3, tie
    st = passAll(st).state;
    st.rng = rngForDie(1);
    st = run(st, { t: 'flee', p: 0, method: 'roll' }).state;
    expect(st.players[0].items).toHaveLength(0);
    expect(st.phase).toBe('postTurn');
    checkInvariants(st);
  });

  it('a smoke bomb escapes without rolling', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_penyelundup');
    const bomb = give(s, 0, 'o_asap');
    let st = passAll(run(s, kick).state).state;
    st = run(st, { t: 'flee', p: 0, method: 'bomb', uid: bomb }).state;
    expect(st.phase).toBe('postTurn');
    expect(st.players[0].hand).toHaveLength(0);
  });

  it('Ghostline escapes Tech villains automatically', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_ironclad');
    const g = give(s, 0, 'a_ghost');
    const st = passAll(run(s, { t: 'playAlly', p: 0, uid: g }, kick).state).state;
    expect(st.phase).toBe('postTurn');
    expect(st.players[0].ally).toBe(g);
  });

  it('KO keeps Rank, unit, powers and Talia; others loot the rest', () => {
    const s = cleanGame();
    s.players[0].rank = 3;
    s.players[1].rank = 2;
    stackAlarm(s, 'v_kaiju');
    const unit = give(s, 0, 'u_strike');
    const pow = give(s, 0, 'p_kuat');
    const talia = give(s, 0, 'a_talia');
    const helm = give(s, 0, 'i_helm');
    let st = run(
      s,
      { t: 'playUnit', p: 0, uid: unit },
      { t: 'playPower', p: 0, uid: pow },
      { t: 'playAlly', p: 0, uid: talia },
      { t: 'playItem', p: 0, uid: helm },
      kick,
    ).state;
    st = passAll(st).state;
    expect(legalActions(st, 0).some((a) => a.t === 'flee' && a.method === 'sacrifice')).toBe(false);
    st.rng = rngForDie(1);
    st = run(st, { t: 'flee', p: 0, method: 'roll' }).state;
    const p0 = st.players[0];
    expect([p0.rank, p0.unit, p0.powers, p0.ally, p0.items.length]).toEqual([3, unit, [pow], talia, 0]);
    expect(p0.needsRedeal).toBe(true);
    // The pile is open: the highest-Rank survivor picks first.
    expect(st.phase).toBe('looting');
    expect(whoActs(st)).toBe(1);
    expect(legalActions(st, 1)).toEqual([{ t: 'lootPick', p: 1, uid: helm }]);
    checkInvariants(st);
    st = run(st, { t: 'lootPick', p: 1, uid: helm }).state;
    expect(st.players[1].hand).toContain(helm);
    expect(st.phase).not.toBe('looting');
    expect(st.active).toBe(1); // KO ends the turn
    checkInvariants(st);
  });
});

describe('districts', () => {
  it('Ruins add +2 to villains and +2 treasure', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_preman');
    const st = run(s, { t: 'kick', p: 0, district: 'ruins' }).state;
    expect(villainTotal(st)).toBe(3);
    expect(combatTreasures(st)).toBe(3);
  });

  it('a lost fight raises district chaos, which strengthens later villains', () => {
    const s = cleanGame();
    stackAlarm(s, 'v_penyelundup');
    let st = passAll(run(s, { t: 'kick', p: 0, district: 'downtown' }).state).state;
    expect(districtChaos(st, 'downtown')).toBe(1);
    st.rng = rngForDie(6);
    st = run(st, { t: 'flee', p: 0, method: 'roll' }, { t: 'endTurn', p: 0 }).state;
    stackAlarm(st, 'v_preman');
    st = run(st, { t: 'kick', p: 1, district: 'downtown' }).state;
    expect(villainTotal(st)).toBe(1 + 1);
  });

  it('the Final Showdown ignores districts', () => {
    const s = cleanGame();
    s.players[0].rank = 10;
    s.players[0].finalist = true;
    expect(legalActions(s, 0).filter((a) => a.t === 'kick')).toEqual([{ t: 'kick', p: 0 }]);
  });
});

describe('ranks and economy', () => {
  it('losing Rank drops powers above the new Rank', () => {
    const s = cleanGame();
    s.players[0].rank = 2;
    const pow = give(s, 0, 'p_phase');
    const trap = give(s, 0, 't_bocor');
    const st = run(s, { t: 'playPower', p: 0, uid: pow }, { t: 'trap', p: 0, uid: trap, target: 0 }).state;
    expect(st.players[0].rank).toBe(1);
    expect(st.players[0].powers).toHaveLength(0);
  });

  it('selling 1000 gold gives a Rank, but never Rank 10', () => {
    const s = cleanGame();
    s.players[0].rank = 8;
    for (const id of ['i_ion', 'i_helm', 'i_helm']) give(s, 0, id);
    let st = run(s, legalActions(s, 0).find((a) => a.t === 'sell')!).state;
    expect(st.players[0].rank).toBe(9);
    give(st, 0, 'i_exo');
    give(st, 0, 'i_ion');
    expect(legalActions(st, 0).some((a) => a.t === 'sell')).toBe(false);
  });

  it('a level-up card cannot give the winning Rank', () => {
    const s = cleanGame();
    s.players[0].rank = 9;
    give(s, 0, 'l_liputan');
    expect(legalActions(s, 0).some((a) => a.t === 'levelUp' && a.target === 0)).toBe(false);
    expect(legalActions(s, 0).some((a) => a.t === 'levelUp' && a.target === 1)).toBe(true);
  });

  it('charity gives excess cards to the lowest Rank', () => {
    const s = cleanGame();
    s.players[0].rank = 3;
    s.players[3].rank = 2;
    for (const id of ['i_topeng', 'i_topeng', 'i_helm', 'i_helm', 'i_kevlar', 'i_kevlar', 'i_gauntlet']) give(s, 0, id);
    s.phase = 'postTurn';
    let st = run(s, { t: 'endTurn', p: 0 }).state;
    expect(st.phase).toBe('charity');
    expect(legalActions(st, 0)).toHaveLength(7); // the player chooses which cards go
    const gauntlet = st.players[0].hand[6];
    const kevlar = st.players[0].hand[5];
    st = run(st, { t: 'giveAway', p: 0, uid: gauntlet }, { t: 'giveAway', p: 0, uid: kevlar }).state;
    expect(st.players[0].hand).toHaveLength(5);
    expect(st.players[1].hand).toEqual([gauntlet]);
    expect(st.players[2].hand).toEqual([kevlar]);
    expect(st.players[3].hand).toHaveLength(0);
    expect(st.active).toBe(1);
    checkInvariants(st);
  });

  it('charity by the lowest Rank discards the chosen cards', () => {
    const s = cleanGame();
    for (const id of ['i_topeng', 'i_topeng', 'i_helm', 'i_helm', 'i_kevlar', 'i_kevlar']) give(s, 0, id);
    s.phase = 'postTurn';
    let st = run(s, { t: 'endTurn', p: 0 }).state;
    const pick = st.players[0].hand[0];
    st = run(st, { t: 'giveAway', p: 0, uid: pick }).state;
    expect(st.discards.arsenal).toContain(pick);
    expect(st.players.slice(1).every((o) => !o.hand.includes(pick))).toBe(true);
  });
});

describe('winning', () => {
  it('Rank 10 by a kill makes a finalist who must win the Final Showdown', () => {
    const s = cleanGame(1, { bossLevel: 18 });
    s.players[0].rank = 9;
    stackAlarm(s, 'v_preman');
    let st = passAll(run(s, kick).state).state;
    expect(st.players[0].rank).toBe(10);
    expect(st.players[0].finalist).toBe(true);
    expect(st.winner).toBeNull();
    // Next own turn: equip and challenge Colonel Rift (Level 18 in this test).
    st.phase = 'main';
    for (const id of ['i_ion', 'i_exo', 'i_helm']) {
      const uid = give(st, 0, id);
      st = run(st, { t: 'playItem', p: 0, uid }).state;
    }
    st = run(st, { t: 'kick', p: 0 }).state;
    expect(st.combat!.isShowdown).toBe(true);
    expect(heroTotal(st)).toBe(10 + 1 + 4 + 2 + 2);
    st = passAll(st).state;
    expect(st.winner).toBe(0);
    expect(st.phase).toBe('gameOver');
  });

  it('without the Final Showdown rule, Rank 10 by a kill wins at once', () => {
    const s = cleanGame(1, { finalShowdown: false });
    s.players[0].rank = 9;
    stackAlarm(s, 'v_preman');
    const st = passAll(run(s, kick).state).state;
    expect(st.winner).toBe(0);
  });
});
