import { describe, expect, it } from 'vitest';
import { CARD_DEFS } from '../cards';
import { apply, combatTreasures, spotlightHolder, villainAbility, villainTotal } from '../engine';
import type { DistrictId, GameState } from '../types';
import { villainText } from '../../view/cardArt';
import { cleanGame, give, passAll, rngForDie, run, stackAlarm, take } from './helpers';

const fight = (s: GameState, id: string, district: DistrictId = 'downtown'): GameState => {
  stackAlarm(s, id);
  return run(s, { t: 'kick', p: 0, district }).state;
};
const wear = (s: GameState, id: string, p = 0, equipped = true) => s.players[p].items.push({ uid: take(s, id), equipped });
const helped = (s: GameState) => ({ ...s, combat: { ...s.combat!, helper: 1 } });

describe('villain abilities', () => {
  it('every villain has one, on the card and in the rules', () => {
    for (const d of CARD_DEFS.filter((c) => c.kind === 'villain' && c.copies > 0)) {
      expect(villainText(d.text).ability, d.name).not.toBe('');
      expect(!!(d.edge || d.districtLoot || d.districtMod || d.vsUnit || d.fleeMod || d.ranksGranted), d.name).toBe(true);
    }
  });

  it('Redline Sniper and Faultline punish a bare head and bare feet; carried gear does not count', () => {
    for (const [id, gear, mod] of [['v_penembak', 'i_helm', 2], ['v_fault', 'i_boots', 3]] as const) {
      expect(villainAbility(fight(cleanGame(), id))).toBe(mod);
      const on = cleanGame();
      wear(on, gear);
      expect(villainAbility(fight(on, id))).toBe(0);
      const off = cleanGame();
      wear(off, gear, 0, false);
      expect(villainAbility(fight(off, id))).toBe(mod);
    }
  });

  it('HOC Enforcer Drone counts your powers, Lodestone your equipped hand gadgets, not the helper\'s', () => {
    const s = cleanGame();
    s.players[0].powers.push(take(s, 'p_kilat'));
    expect(villainAbility(fight(s, 'v_drone'))).toBe(1);
    const g = cleanGame();
    wear(g, 'i_gauntlet');
    wear(g, 'i_helm');
    wear(g, 'i_shield', 1);
    expect(villainAbility(helped(fight(g, 'v_magnet')))).toBe(2);
  });

  it('HOC Wrecker Mech loses its bonus once someone helps', () => {
    const s = fight(cleanGame(), 'v_mesin');
    expect(villainTotal(s) - villainTotal(helped(s))).toBe(2);
  });

  it('Neon Vandal grows with the Chaos of the district', () => {
    const s = cleanGame();
    s.districts.find((d) => d.id === 'harbor')!.chaos = 2;
    expect(villainAbility(fight(structuredClone(s), 'v_vandal', 'harbor'))).toBe(2);
    expect(villainAbility(fight(s, 'v_vandal'))).toBe(0);
  });

  it('Blackout Hacker targets the Spotlight holder only', () => {
    const s = cleanGame();
    s.players[0].rank = s.config.spotlightMinRank;
    expect(spotlightHolder(s)).toBe(0);
    expect(villainAbility(fight(structuredClone(s), 'v_hacker'))).toBe(3);
    s.players[1].rank = s.config.spotlightMinRank; // a shared lead has no Spotlight
    expect(villainAbility(fight(s, 'v_hacker'))).toBe(0);
  });

  it('Harbor Smuggler carries extra loot at the harbor', () => {
    const at = (d: DistrictId) => combatTreasures(fight(cleanGame(), 'v_penyelundup', d));
    expect(at('harbor')).toBe(2);
    expect(at('downtown')).toBe(2); // 1 + Downtown's own extra loot
  });

  it('Ironclad storms in through a Wandering card; Redline thugs back each other up', () => {
    const wandering = CARD_DEFS.find((d) => d.kind === 'wandering')!.id;
    const s = cleanGame();
    const uid = give(s, 1, wandering);
    const iron = give(s, 1, 'v_ironclad');
    let st = fight(s, 'v_preman');
    expect(villainAbility(st)).toBe(0);
    st = apply(st, { t: 'pass', p: 0 }).state;
    st = apply(st, { t: 'wandering', p: 1, uid, villainUid: iron }).state;
    expect(villainAbility(st)).toBe(5);

    const g = cleanGame();
    const w = give(g, 1, wandering);
    const mate = give(g, 1, 'v_preman');
    let gt = apply(fight(g, 'v_preman'), { t: 'pass', p: 0 }).state;
    gt = apply(gt, { t: 'wandering', p: 1, uid: w, villainUid: mate }).state;
    expect(villainAbility(gt)).toBe(4); // each thug counts the other
    expect(villainAbility(fight(cleanGame(), 'v_ironclad'))).toBe(0);
  });

  it('Ironclad is harder to escape', () => {
    const s = passAll(fight(cleanGame(), 'v_ironclad')).state;
    expect(s.combat!.stage).toBe('flee');
    s.rng = rngForDie(5);
    const r = run(s, { t: 'flee', p: 0, method: 'roll' });
    expect(r.events.find((e) => e.type === 'dice')).toMatchObject({ value: 5, success: false });
  });
});
