import { describe, expect, it } from 'vitest';
import { STEPS, Tutorial, tutorialBot, tutorialGame } from '../../systems/tutorial';
import { findBannedNames } from '../bannedNames';
import { apply, checkInvariants, heroTotal, legalActions, villainTotal, whoActs } from '../engine';
import type { DistrictId, GameEvent, GameState } from '../types';

/** Play the lesson the only way it allows, with every step checked on arrival. */
function playThrough(last: DistrictId) {
  const t = new Tutorial();
  let s = tutorialGame();
  const events: GameEvent[] = [];
  const seen: Record<string, GameState> = {};
  for (let i = 0; i < 200 && t.step; i++) {
    seen[t.step.id] ??= s;
    if (t.reading) {
      t.next();
      continue;
    }
    const pid = whoActs(s)!;
    let a = null;
    if (pid !== 0) a = tutorialBot(s, pid);
    else {
      const open = t.open(s, legalActions(s, 0));
      a = open.find((x) => x.t === 'kick' && x.district === last) ?? open[0];
      // outside the player's steps the game passes for them once nothing is playable
      if (!a && s.active !== 0) a = legalActions(s, 0).find((x) => x.t === 'pass');
    }
    if (!a) throw new Error(`Stuck at ${t.step.id}`);
    const r = apply(s, a);
    s = r.state;
    events.push(...r.events);
    checkInvariants(s);
    t.follow(s);
  }
  return { t, s, events, seen };
}

describe('Training Day', () => {
  it.each(['harbor', 'downtown', 'ruins'] as DistrictId[])('can be finished, ending in %s', (district) => {
    const { t, s, seen } = playThrough(district);
    expect(t.step).toBeNull();
    expect(Object.keys(seen)).toEqual(STEPS.map((x) => x.id));
    expect(s.players[0].rank).toBe(3);
    expect(s.players[0].ko).toBe(false);
  });

  it('uses no reserved names', () => {
    const { seen } = playThrough('harbor');
    for (const x of STEPS) expect(findBannedNames(`${x.title} ${typeof x.text === 'string' ? x.text : x.text(seen[x.id])}`)).toEqual([]);
  });

  it('the table matches what the notes say', () => {
    const { seen, events } = playThrough('harbor');
    const totals = (id: string) => [heroTotal(seen[id]), villainTotal(seen[id])];
    expect(totals('totals')).toEqual([5, 6]);
    expect(totals('help')).toEqual([7, 9]);
    expect(totals('win')).toEqual([11, 9]);
    expect(totals('sabotage')).toEqual([4, 2]);
    expect(totals('kaiju')[1]).toBeGreaterThan(totals('kaiju')[0] + 5);
    expect(seen.again.districts.find((d) => d.id === 'harbor')!.chaos).toBe(1);
    expect(events.filter((e) => e.type === 'dice')).toEqual([expect.objectContaining({ player: 1, success: false })]);
  });
});
